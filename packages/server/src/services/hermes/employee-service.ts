import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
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

export interface EmployeeChannelEntry {
  channel_type: string
  enabled: boolean
  config: Record<string, any>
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
  persona_description?: string
  persona_tone?: string
  personality_tags?: string[]
  expertise_domains?: string[]
  status?: 'draft' | 'published' | 'paused'
  channels?: EmployeeChannelEntry[]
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
 * Update skills_preferences in employee.yaml
 */
export function updateEmployeeSkills(profileName: string, skillName: string, enabled: boolean): boolean {
  try {
    const metadata = getEmployeeMetadata(profileName) || { name: profileName }
    const prefs = metadata.skills_preferences || { enabled: [], disabled: [] }

    if (enabled) {
      if (!prefs.enabled.includes(skillName)) {
        prefs.enabled.push(skillName)
      }
      prefs.disabled = prefs.disabled.filter(s => s !== skillName)
    } else {
      if (!prefs.disabled.includes(skillName)) {
        prefs.disabled.push(skillName)
      }
      prefs.enabled = prefs.enabled.filter(s => s !== skillName)
    }

    metadata.skills_preferences = prefs
    return saveEmployeeMetadata(profileName, metadata)
  } catch (err) {
    logger.error(err, 'Failed to update employee skills for profile: %s', profileName)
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
  let inChannels = false

  for (const line of lines) {
    const trimmed = line.trim()
    const indent = line.length - line.trimStart().length

    // Skip empty lines and comments
    if (!trimmed || trimmed.startsWith('#')) continue

    // End of multiline
    if (inMultiline) {
      if (trimmed.startsWith('|') || trimmed === 'skills_preferences:' || trimmed === 'mcp_services:' || trimmed === 'persona_description:') {
        if (multilineKey) {
          result[multilineKey] = multilineValue.trim()
        }
        inMultiline = false
        multilineKey = ''
        multilineValue = ''
        // Don't continue - fall through to parse this line as a new top-level key
      } else if (indent === 0 && trimmed.includes(':')) {
        if (multilineKey) {
          result[multilineKey] = multilineValue.trim()
        }
        inMultiline = false
        multilineKey = ''
        multilineValue = ''
        // Don't continue - fall through to parse this line as a new top-level key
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
      inChannels = false
      currentObj = null
      result['mcp_services'] = []
      continue
    }

    // Channels array
    if (trimmed === 'channels:') {
      inChannels = true
      inSkillsPrefs = false
      inMcpServices = false
      currentObj = null
      result['channels'] = []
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

    // Array item under channels
    if (inChannels && trimmed.startsWith('-')) {
      const channelsArray = result['channels'] as any[]
      const channelEntry: EmployeeChannelEntry = { channel_type: '', enabled: false, config: {} }
      channelsArray.push(channelEntry)
      currentObj = channelEntry

      // Extract channel_type from same line if present
      const ctMatch = trimmed.match(/^\s*-\s*channel_type:\s*["']?(.*?)["']?\s*$/)
      if (ctMatch) {
        channelEntry.channel_type = ctMatch[1]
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

    // Key-value under current channel entry
    if (inChannels && currentObj) {
      if (trimmed.startsWith('channel_type:')) {
        const match = trimmed.match(/channel_type:\s*["']?(.*?)["']?\s*$/)
        if (match) currentObj.channel_type = match[1]
        continue
      }
      if (trimmed.startsWith('enabled:')) {
        const match = trimmed.match(/enabled:\s*(true|false)/)
        if (match) currentObj.enabled = match[1] === 'true'
        continue
      }
      if (trimmed.startsWith('config:')) {
        const match = trimmed.match(/config:\s*(.+?)\s*$/)
        if (match) {
          const val = match[1].trim()
          if (val === '{}' || val === '{' || val.startsWith('{')) {
            // It's a JSON object
            try { currentObj.config = JSON.parse(val) }
            catch { currentObj.config = {} }
          } else if (val === '[]' || val.startsWith('[')) {
            try { currentObj.config = JSON.parse(val) }
            catch { currentObj.config = {} }
          } else {
            currentObj.config = val.replace(/['"]/g, '')
          }
        }
        continue
      }
    }

    // Top-level key-value pairs
    if (trimmed.includes(':')) {
      const colonIndex = trimmed.indexOf(':')
      const key = trimmed.substring(0, colonIndex).trim()
      let value = trimmed.substring(colonIndex + 1).trim()

      // Skip if we're in a nested context
      if (inSkillsPrefs || inMcpServices || inChannels) {
        // Check if this might be a new top-level key (not indented under the current context)
        // If the key is at the same level as the context start, reset the context
        if (indent === 0 && !trimmed.startsWith('-')) {
          inSkillsPrefs = false
          inMcpServices = false
          inChannels = false
          currentObj = null
        } else {
          continue
        }
      }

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
  if (data.avatar) lines.push(`avatar: "${data.avatar}"`)
  if (data.keywords && data.keywords.length > 0) lines.push(`keywords: [${data.keywords.map(k => `"${k}"`).join(', ')}]`)

  if (data.personality) {
    lines.push(`personality: |`)
    for (const line of data.personality.split('\n')) {
      lines.push(`  ${line}`)
    }
  }

  if (data.persona_description) {
    lines.push(`persona_description: |`)
    for (const line of data.persona_description.split('\n')) {
      lines.push(`  ${line}`)
    }
  }

  if (data.persona_tone) lines.push(`persona_tone: "${data.persona_tone}"`)

  if (data.personality_tags && data.personality_tags.length > 0) {
    lines.push(`personality_tags: [${data.personality_tags.map(k => `"${k}"`).join(', ')}]`)
  }

  if (data.expertise_domains && data.expertise_domains.length > 0) {
    lines.push(`expertise_domains: [${data.expertise_domains.map(k => `"${k}"`).join(', ')}]`)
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

  if (data.status) lines.push(`status: "${data.status}"`)

  if (data.channels && data.channels.length > 0) {
    lines.push(`channels:`)
    for (const ch of data.channels) {
      lines.push(`  - channel_type: "${ch.channel_type}"`)
      lines.push(`    enabled: ${ch.enabled}`)
      if (ch.config && Object.keys(ch.config).length > 0) {
        lines.push(`    config: ${JSON.stringify(ch.config)}`)
      } else {
        lines.push(`    config: {}`)
      }
    }
  }

  return lines.join('\n')
}

/**
 * Get the SOUL.md path for a profile
 */
export function getSoulMdPath(profileName: string): string {
  const profileDir = getProfileDir(profileName)
  return join(profileDir, 'SOUL.md')
}

/**
 * Generate SOUL.md content from employee metadata
 */
function generateSoulMdContent(metadata: EmployeeMetadata): string {
  const sections: string[] = []

  sections.push(`# AI Employee - ${metadata.alias || metadata.name}`)

  if (metadata.role) {
    sections.push(`\n## 角色\n${metadata.role}`)
  }

  if (metadata.description) {
    sections.push(`\n## 简介\n${metadata.description}`)
  }

  if (metadata.personality) {
    sections.push(`\n## 人格描述\n${metadata.personality}`)
  }

  if (metadata.persona_description) {
    sections.push(`\n## 人格详细描述\n${metadata.persona_description}`)
  }

  if (metadata.persona_tone) {
    sections.push(`\n## 沟通风格\n${metadata.persona_tone}`)
  }

  if (metadata.personality_tags && metadata.personality_tags.length > 0) {
    sections.push(`\n## 性格标签\n${metadata.personality_tags.join('、')}`)
  }

  if (metadata.expertise_domains && metadata.expertise_domains.length > 0) {
    sections.push(`\n## 擅长领域\n${metadata.expertise_domains.join('、')}`)
  }

  if (metadata.skills_preferences?.enabled && metadata.skills_preferences.enabled.length > 0) {
    sections.push(`\n## 技能偏好\n${metadata.skills_preferences.enabled.join('、')}`)
  }

  return sections.join('\n')
}

/**
 * Sync employee metadata to SOUL.md for Hermes Agent to read
 */
export function syncSoulMd(profileName: string): boolean {
  try {
    const metadata = getEmployeeMetadata(profileName)
    if (!metadata) {
      logger.warn('No employee metadata found for profile: %s, skipping SOUL.md sync', profileName)
      return false
    }

    const soulMdPath = getSoulMdPath(profileName)
    const content = generateSoulMdContent(metadata)
    writeFileSync(soulMdPath, content, 'utf-8')
    logger.info('Synced employee metadata to SOUL.md for profile: %s', profileName)
    return true
  } catch (err) {
    logger.error(err, 'Failed to sync SOUL.md for profile: %s', profileName)
    return false
  }
}

// ---------------------------------------------------------------------------
// Skill management - copy skills to profile skills directory
// ---------------------------------------------------------------------------

const SKILLS_DIR = join(homedir(), '.hermes', 'skills')

function copyDirSync(src: string, dest: string): void {
  const fs = require('fs')
  fs.mkdirSync(dest, { recursive: true })
  const entries = fs.readdirSync(src, { withFileTypes: true })
  for (const entry of entries) {
    const srcPath = join(src, entry.name)
    const destPath = join(dest, entry.name)
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath)
    } else {
      fs.copyFileSync(srcPath, destPath)
    }
  }
}

function removeDirSync(dir: string): void {
  const fs = require('fs')
  if (!fs.existsSync(dir)) return
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const entryPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      removeDirSync(entryPath)
    } else {
      fs.unlinkSync(entryPath)
    }
  }
  fs.rmdirSync(dir)
}

/**
 * Copy a skill from global skills directory to profile's skills directory
 */
export function copySkillToProfile(profileName: string, skillName: string): boolean {
  try {
    const profileDir = getProfileDir(profileName)
    const destDir = join(profileDir, 'skills', skillName)

    // If skill already exists in profile, skip copying
    if (existsSync(destDir)) {
      logger.info('Skill "%s" already exists in profile "%s", skipping copy', skillName, profileName)
      return true
    }

    let srcDir = join(SKILLS_DIR, skillName)

    // Handle sub-skills: apple-notes is under apple/ directory
    // If skillName is not a direct directory, check if it's a subdirectory of a parent skill
    if (!existsSync(srcDir)) {
      // Check if this is a sub-skill (e.g., apple-notes under apple/)
      // skillName = "apple-notes" → parent = "apple", subSkill = "apple-notes"
      const dashIdx = skillName.indexOf('-')
      const skillParent = dashIdx > 0 ? skillName.substring(0, dashIdx) : ''
      const parentSrc = join(SKILLS_DIR, skillParent)

      if (skillParent && existsSync(parentSrc)) {
        // The sub-skill path is parentSrc/skillName (e.g., /root/.hermes/skills/apple/apple-notes)
        const subSkillDir = join(parentSrc, skillName)

        if (existsSync(subSkillDir)) {
          // Copy the parent skill directory (which contains the sub-skill)
          srcDir = parentSrc
          logger.info('Copying parent skill "%s" (includes sub-skill "%s")', skillParent, skillName)
        } else {
          logger.warn('Skill not found in global skills dir: %s', skillName)
          return false
        }
      } else {
        // Try to find the skill as a subdirectory of any parent
        const entries = require('fs').readdirSync(SKILLS_DIR)
        for (const entry of entries) {
          const parentPath = join(SKILLS_DIR, entry)
          const subSkillPath = join(parentPath, skillName)
          if (existsSync(subSkillPath)) {
            srcDir = parentPath
            logger.info('Found skill "%s" as subdirectory of "%s"', skillName, entry)
            break
          }
        }

        if (!existsSync(srcDir) || srcDir === join(SKILLS_DIR, skillName)) {
          // srcDir wasn't updated - skill not found
          logger.warn('Skill not found in global skills dir: %s', skillName)
          return false
        }
      }
    }

    copyDirSync(srcDir, destDir)
    logger.info('Copied skill "%s" to profile "%s"', skillName, profileName)
    return true
  } catch (err) {
    logger.error(err, 'Failed to copy skill to profile: %s / %s', profileName, skillName)
    return false
  }
}

/**
 * Remove a skill from profile's skills directory
 */
export function removeSkillFromProfile(profileName: string, skillName: string): boolean {
  try {
    const profileDir = getProfileDir(profileName)
    const skillDir = join(profileDir, 'skills', skillName)

    if (existsSync(skillDir)) {
      removeDirSync(skillDir)
      logger.info('Removed skill "%s" from profile "%s"', skillName, profileName)
    }
    return true
  } catch (err) {
    logger.error(err, 'Failed to remove skill from profile: %s / %s', profileName, skillName)
    return false
  }
}
