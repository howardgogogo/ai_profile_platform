import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { getProfileDir } from './hermes-profile'
import { logger } from '../logger'

const EMPLOYEE_YAML = 'employee.yaml'
const MEDIA_DIR = 'media'

export interface MCPService {
  name: string
  endpoint: string
  auth_token?: string
  enabled: boolean
}

export interface SkillsPreferences {
  enabled: string[]
  disabled: string[]
}

export interface EmployeeMetadata {
  name: string
  alias?: string
  role?: string
  avatar?: string
  description?: string
  keywords?: string[]
  personality?: string
  skills_preferences?: SkillsPreferences
  mcp_services?: MCPService[]
}

function getEmployeeYamlPath(profileName: string): string {
  const profileDir = getProfileDir(profileName)
  return join(profileDir, EMPLOYEE_YAML)
}

function getMediaDir(profileName: string): string {
  const profileDir = getProfileDir(profileName)
  return join(profileDir, MEDIA_DIR)
}

function ensureMediaDir(profileName: string): string {
  const mediaDir = getMediaDir(profileName)
  if (!existsSync(mediaDir)) {
    mkdirSync(mediaDir, { recursive: true })
  }
  return mediaDir
}

/**
 * Load employee metadata from employee.yaml
 */
export function getEmployeeMetadata(profileName: string): EmployeeMetadata | null {
  const yamlPath = getEmployeeYamlPath(profileName)
  if (!existsSync(yamlPath)) {
    return null
  }
  try {
    const content = readFileSync(yamlPath, 'utf-8')
    const data = parseEmployeeYaml(content)
    return {
      name: profileName,
      ...data,
    }
  } catch (err) {
    logger.error(err, 'Failed to read employee metadata for profile: %s', profileName)
    return null
  }
}

/**
 * Save employee metadata to employee.yaml
 */
export function saveEmployeeMetadata(profileName: string, metadata: Partial<EmployeeMetadata>): boolean {
  const yamlPath = getEmployeeYamlPath(profileName)
  try {
    const existing = getEmployeeMetadata(profileName) || { name: profileName }
    const merged = { ...existing, ...metadata, name: profileName }
    const yamlContent = stringifyEmployeeYaml(merged)
    writeFileSync(yamlPath, yamlContent, 'utf-8')
    return true
  } catch (err) {
    logger.error(err, 'Failed to save employee metadata for profile: %s', profileName)
    return false
  }
}

/**
 * Delete employee metadata (employee.yaml)
 */
export function deleteEmployeeMetadata(profileName: string): boolean {
  const yamlPath = getEmployeeYamlPath(profileName)
  if (!existsSync(yamlPath)) {
    return true
  }
  try {
    const fs = require('fs')
    fs.unlinkSync(yamlPath)
    return true
  } catch (err) {
    logger.error(err, 'Failed to delete employee metadata for profile: %s', profileName)
    return false
  }
}

/**
 * Get avatar path for a profile
 */
export function getAvatarPath(profileName: string): string | null {
  const mediaDir = getMediaDir(profileName)
  if (!existsSync(mediaDir)) {
    return null
  }
  try {
    const fs = require('fs')
    const files = fs.readdirSync(mediaDir)
    const avatarFile = files.find((f: string) => f.startsWith('avatar.') && ['.png', '.jpg', '.jpeg', '.webp', '.gif'].some(ext => f.endsWith(ext)))
    if (avatarFile) {
      return join(mediaDir, avatarFile)
    }
  } catch (err) {
    logger.error(err, 'Failed to list media dir for profile: %s', profileName)
  }
  return null
}

/**
 * Get the relative avatar path for API response
 */
export function getAvatarRelativePath(profileName: string): string | null {
  const mediaDir = getMediaDir(profileName)
  if (!existsSync(mediaDir)) {
    return null
  }
  try {
    const fs = require('fs')
    const files = fs.readdirSync(mediaDir)
    const avatarFile = files.find((f: string) => f.startsWith('avatar.') && ['.png', '.jpg', '.jpeg', '.webp', '.gif'].some(ext => f.endsWith(ext)))
    if (avatarFile) {
      return `${MEDIA_DIR}/${avatarFile}`
    }
  } catch (err) {
    logger.error(err, 'Failed to list media dir for profile: %s', profileName)
  }
  return null
}

/**
 * Save avatar file and update employee.yaml
 */
export function saveAvatar(profileName: string, fileBuffer: Buffer, filename: string): string | null {
  try {
    // Determine extension
    const ext = filename.split('.').pop()?.toLowerCase() || 'png'
    const validExts = ['png', 'jpg', 'jpeg', 'webp', 'gif']
    const finalExt = validExts.includes(ext) ? ext : 'png'

    const mediaDir = ensureMediaDir(profileName)

    // Remove existing avatar files
    const fs = require('fs')
    const existingFiles = fs.readdirSync(mediaDir)
    for (const file of existingFiles) {
      if (file.startsWith('avatar.')) {
        fs.unlinkSync(join(mediaDir, file))
      }
    }

    // Save new avatar
    const avatarPath = join(mediaDir, `avatar.${finalExt}`)
    fs.writeFileSync(avatarPath, fileBuffer)

    // Update employee.yaml
    const relativePath = `${MEDIA_DIR}/avatar.${finalExt}`
    saveEmployeeMetadata(profileName, { avatar: relativePath })

    return relativePath
  } catch (err) {
    logger.error(err, 'Failed to save avatar for profile: %s', profileName)
    return null
  }
}

// Simple YAML parser/stringifier for employee.yaml
// Using simple implementation to avoid adding yaml dependency

function parseEmployeeYaml(content: string): Partial<EmployeeMetadata> {
  const result: Record<string, any> = {}
  const lines = content.split('\n')
  let currentKey = ''
  let inMultiline = false
  let multilineKey = ''
  let multilineValue = ''

  // Track current object context for nested parsing
  let currentObj: Record<string, any> | null = null
  let inSkillsPrefs = false
  let inMcpServices = false

  for (const line of lines) {
    const trimmed = line.trim()
    const indent = line.length - line.trimStart().length

    // Skip empty lines and comments
    if (!trimmed || trimmed.startsWith('#')) continue

    // End of multiline
    if (inMultiline) {
      if (trimmed.startsWith('|') || trimmed === 'skills_preferences:' || trimmed === 'mcp_services:') {
        if (multilineKey) {
          result[multilineKey] = multilineValue.trim()
        }
        inMultiline = false
        multilineKey = ''
        multilineValue = ''
      } else if (indent === 0 && trimmed.includes(':')) {
        if (multilineKey) {
          result[multilineKey] = multilineValue.trim()
        }
        inMultiline = false
        multilineKey = ''
        multilineValue = ''
      } else {
        multilineValue += ' ' + trimmed
        continue
      }
    }

    // Multiline string (|)
    if (trimmed.endsWith('|')) {
      multilineKey = trimmed.replace('|', '').trim().split(':')[0]
      inMultiline = true
      continue
    }

    // Skills preferences object
    if (trimmed === 'skills_preferences:') {
      inSkillsPrefs = true
      inMcpServices = false
      currentObj = { enabled: [], disabled: [] }
      result['skills_preferences'] = currentObj
      continue
    }

    // MCP services array
    if (trimmed === 'mcp_services:') {
      inMcpServices = true
      inSkillsPrefs = false
      currentObj = null
      result['mcp_services'] = []
      continue
    }

    // Nested key under skills_preferences
    if (inSkillsPrefs && currentObj && trimmed.startsWith('enabled:')) {
      const match = trimmed.match(/enabled:\s*\[(.*)\]/)
      if (match && match[1]) {
        currentObj.enabled = match[1].split(',').map(s => s.trim().replace(/['"]/g, ''))
      }
      continue
    }
    if (inSkillsPrefs && currentObj && trimmed.startsWith('disabled:')) {
      const match = trimmed.match(/disabled:\s*\[(.*)\]/)
      if (match && match[1]) {
        currentObj.disabled = match[1].split(',').map(s => s.trim().replace(/['"]/g, ''))
      }
      continue
    }

    // Array item under mcp_services (could be on same line as first key like "- name: xxx")
    if (inMcpServices && trimmed.startsWith('-')) {
      const mcpArray = result['mcp_services'] as any[]
      const service: MCPService = { name: '', endpoint: '', enabled: false }
      mcpArray.push(service)
      currentObj = service

      // Extract values from same line if present (e.g., "- name: filesystem")
      const nameMatch = trimmed.match(/^\s*-\s*name:\s*["']?(.*?)["']?\s*$/)
      if (nameMatch) {
        service.name = nameMatch[1]
      }
      continue
    }

    // Key-value under current MCP service object
    if (inMcpServices && currentObj) {
      if (trimmed.startsWith('name:')) {
        const match = trimmed.match(/name:\s*["']?(.*?)["']?\s*$/)
        if (match) currentObj.name = match[1]
        continue
      }
      if (trimmed.startsWith('endpoint:')) {
        const match = trimmed.match(/endpoint:\s*["']?(.*?)["']?\s*$/)
        if (match) currentObj.endpoint = match[1]
        continue
      }
      if (trimmed.startsWith('auth_token:')) {
        const match = trimmed.match(/auth_token:\s*["']?(.*?)["']?\s*$/)
        if (match) currentObj.auth_token = match[1]
        continue
      }
      if (trimmed.startsWith('enabled:')) {
        const match = trimmed.match(/enabled:\s*(true|false)/)
        if (match) currentObj.enabled = match[1] === 'true'
        continue
      }
    }

    // Top-level key-value pairs
    if (trimmed.includes(':')) {
      const colonIndex = trimmed.indexOf(':')
      const key = trimmed.substring(0, colonIndex).trim()
      let value = trimmed.substring(colonIndex + 1).trim()

      // Skip if we're in a nested context
      if (inSkillsPrefs || inMcpServices) continue

      if (value === '') {
        currentKey = key
        result[key] = ''
      } else if (value.startsWith('[')) {
        const arrayContent = value.replace(/[[\]]/g, '')
        if (arrayContent) {
          result[key] = arrayContent.split(',').map(s => s.trim().replace(/['"]/g, ''))
        } else {
          result[key] = []
        }
      } else {
        result[key] = value.replace(/['"]/g, '')
      }
    }
  }

  // Handle remaining multiline
  if (inMultiline && multilineKey) {
    result[multilineKey] = multilineValue.trim()
  }

  // Ensure skills_preferences has proper structure
  if (!result.skills_preferences || typeof result.skills_preferences !== 'object') {
    result.skills_preferences = { enabled: [], disabled: [] }
  }

  // Ensure mcp_services is an array
  if (!Array.isArray(result.mcp_services)) {
    result.mcp_services = []
  }

  return result
}

function stringifyEmployeeYaml(data: EmployeeMetadata): string {
  const lines: string[] = []

  lines.push(`# AI Employee Configuration`)
  lines.push(`# Generated by Hermes Web UI`)

  if (data.alias) lines.push(`alias: "${data.alias}"`)
  if (data.role) lines.push(`role: "${data.role}"`)
  if (data.description) lines.push(`description: "${data.description}"`)
  if (data.keywords && data.keywords.length > 0) lines.push(`keywords: [${data.keywords.map(k => `"${k}"`).join(', ')}]`)

  if (data.personality) {
    lines.push(`personality: |`)
    for (const line of data.personality.split('\n')) {
      lines.push(`  ${line}`)
    }
  }

  if (data.skills_preferences) {
    lines.push(`skills_preferences:`)
    if (data.skills_preferences.enabled && data.skills_preferences.enabled.length > 0) {
      lines.push(`  enabled: [${data.skills_preferences.enabled.map(s => `"${s}"`).join(', ')}]`)
    } else {
      lines.push(`  enabled: []`)
    }
    if (data.skills_preferences.disabled && data.skills_preferences.disabled.length > 0) {
      lines.push(`  disabled: [${data.skills_preferences.disabled.map(s => `"${s}"`).join(', ')}]`)
    } else {
      lines.push(`  disabled: []`)
    }
  } else {
    lines.push(`skills_preferences:`)
    lines.push(`  enabled: []`)
    lines.push(`  disabled: []`)
  }

  if (data.mcp_services && data.mcp_services.length > 0) {
    lines.push(`mcp_services:`)
    for (const service of data.mcp_services) {
      lines.push(`  - name: "${service.name}"`)
      lines.push(`    endpoint: "${service.endpoint}"`)
      if (service.auth_token) lines.push(`    auth_token: "${service.auth_token}"`)
      lines.push(`    enabled: ${service.enabled}`)
    }
  }

  return lines.join('\n')
}
