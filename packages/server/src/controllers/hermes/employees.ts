import { getEmployeeMetadata, saveEmployeeMetadata, deleteEmployeeMetadata, getAvatarRelativePath, saveAvatar, syncSoulMd, EmployeeMetadata, MCPService } from '../../services/hermes/employee-service'
import { getProfileDir } from '../../services/hermes/hermes-profile'
import { getGatewayManagerInstance } from '../../services/gateway-bootstrap'
import { existsSync, createReadStream } from 'fs'
import { join } from 'path'
import { logger } from '../../services/logger'

function getAvatarUrl(profileName: string, token?: string): string | undefined {
  const avatarPath = getAvatarRelativePath(profileName)
  if (!avatarPath) return undefined
  const tokenParam = token ? `?token=${token}` : ''
  return `/api/employee/employees/${encodeURIComponent(profileName)}/avatar${tokenParam}`
}

/**
 * List all employees (profiles with employee.yaml metadata)
 */
export async function list(ctx: any) {
  try {
    const { listProfiles } = await import('../../services/hermes/hermes-cli')
    const profiles = await listProfiles()

    const authHeader = ctx.get('authorization') || ''
    let token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : undefined
    if (!token) {
      token = ctx.query.token as string | undefined
    }

    const employees = profiles
      .map(profile => {
        const metadata = getEmployeeMetadata(profile.name)
        const avatarUrl = getAvatarUrl(profile.name, token)
        return {
          ...profile,
          avatar: avatarUrl || metadata?.avatar || '',
          alias: metadata?.alias || '',
          role: metadata?.role || '',
          description: metadata?.description || '',
          keywords: metadata?.keywords || [],
          personality: metadata?.personality || '',
          skills_preferences: metadata?.skills_preferences || { enabled: [], disabled: [] },
          mcp_services: metadata?.mcp_services || [],
          persona_description: metadata?.persona_description || '',
          persona_tone: metadata?.persona_tone || '',
          personality_tags: metadata?.personality_tags || [],
          expertise_domains: metadata?.expertise_domains || [],
          status: metadata?.status || 'draft',
        }
      })
      .filter(employee => employee.alias) // Only show profiles that have been configured as employees

    ctx.body = { employees }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/**
 * Get a single employee by name
 */
export async function get(ctx: any) {
  const { name } = ctx.params
  try {
    const { getProfile } = await import('../../services/hermes/hermes-cli')
    const profile = await getProfile(name)
    const metadata = getEmployeeMetadata(name)
    const authHeader = ctx.get('authorization') || ''
    let token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : undefined
    if (!token) {
      token = ctx.query.token as string | undefined
    }
    const avatarUrl = getAvatarUrl(name, token)

    ctx.body = {
      employee: {
        ...profile,
        avatar: avatarUrl || metadata?.avatar || '',
        alias: metadata?.alias || '',
        role: metadata?.role || '',
        description: metadata?.description || '',
        keywords: metadata?.keywords || [],
        personality: metadata?.personality || '',
        skills_preferences: metadata?.skills_preferences || { enabled: [], disabled: [] },
        mcp_services: metadata?.mcp_services || [],
        persona_description: metadata?.persona_description || '',
        persona_tone: metadata?.persona_tone || '',
        personality_tags: metadata?.personality_tags || [],
        expertise_domains: metadata?.expertise_domains || [],
        status: metadata?.status || 'draft',
      },
    }
  } catch (err: any) {
    ctx.status = err.message.includes('not found') ? 404 : 500
    ctx.body = { error: err.message }
  }
}

/**
 * Update employee metadata
 */
export async function update(ctx: any) {
  const { name } = ctx.params
  const body = ctx.request.body as Partial<EmployeeMetadata>

  try {
    // Verify profile exists
    const profileDir = getProfileDir(name)
    if (!existsSync(profileDir)) {
      ctx.status = 404
      ctx.body = { error: 'Profile not found' }
      return
    }

    // Build metadata object
    const metadata: Partial<EmployeeMetadata> = {}
    if (body.alias !== undefined) metadata.alias = body.alias
    if (body.name !== undefined) metadata.alias = body.name  // name from client -> alias in metadata
    if (body.role !== undefined) metadata.role = body.role  // save role if provided
    if (body.avatar !== undefined) metadata.avatar = body.avatar
    if (body.description !== undefined) metadata.description = body.description
    if (body.keywords !== undefined) metadata.keywords = body.keywords
    if (body.personality !== undefined) metadata.personality = body.personality
    if (body.persona_description !== undefined) metadata.persona_description = body.persona_description
    if (body.persona_tone !== undefined) metadata.persona_tone = body.persona_tone
    if (body.personality_tags !== undefined) metadata.personality_tags = Array.isArray(body.personality_tags) ? body.personality_tags : String(body.personality_tags).split(',').map((s: string) => s.trim()).filter(Boolean)
    if (body.expertise_domains !== undefined) metadata.expertise_domains = Array.isArray(body.expertise_domains) ? body.expertise_domains : String(body.expertise_domains).split(',').map((s: string) => s.trim()).filter(Boolean)
    // Handle frontend field names (persona_personality, persona_expertise split from comma-separated strings)
    const bodyAny = body as any
    if (bodyAny.bio !== undefined) metadata.description = bodyAny.bio  // bio from client -> description in metadata
    if (bodyAny.persona_personality !== undefined) metadata.personality_tags = Array.isArray(bodyAny.persona_personality) ? bodyAny.persona_personality : String(bodyAny.persona_personality).split(',').map((s: string) => s.trim()).filter(Boolean)
    if (bodyAny.persona_expertise !== undefined) metadata.expertise_domains = Array.isArray(bodyAny.persona_expertise) ? bodyAny.persona_expertise : String(bodyAny.persona_expertise).split(',').map((s: string) => s.trim()).filter(Boolean)
    if (body.skills_preferences !== undefined) metadata.skills_preferences = body.skills_preferences
    if (body.mcp_services !== undefined) metadata.mcp_services = body.mcp_services
    if (body.status !== undefined) metadata.status = body.status

    const ok = saveEmployeeMetadata(name, metadata)
    if (ok) {
      // Sync to SOUL.md so Hermes Agent can read the persona configuration
      syncSoulMd(name)
      ctx.body = { success: true }
    } else {
      ctx.status = 500
      ctx.body = { error: 'Failed to save employee metadata' }
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/**
 * Delete employee metadata and the profile directory
 */
export async function remove(ctx: any) {
  const { name } = ctx.params
  try {
    const { deleteProfile } = await import('../../services/hermes/hermes-cli')

    // Delete profile directory (this also stops the gateway and removes the profile)
    const profileDeleted = await deleteProfile(name)
    if (!profileDeleted) {
      // Profile directory may not exist (e.g., manually deleted), still try to remove metadata
      logger.warn('[remove] Profile "%s" may not exist, removing metadata only', name)
    }

    // Always try to delete employee metadata (harmless if already gone)
    const ok = deleteEmployeeMetadata(name)
    if (ok) {
      ctx.body = { success: true }
    } else {
      ctx.status = 500
      ctx.body = { error: 'Failed to delete employee metadata' }
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/**
 * Upload employee avatar
 */
export async function uploadAvatar(ctx: any) {
  const { name } = ctx.params

  try {
    // Verify profile exists
    const profileDir = getProfileDir(name)
    if (!existsSync(profileDir)) {
      ctx.status = 404
      ctx.body = { error: 'Profile not found' }
      return
    }

    // Parse multipart form data
    const contentType = ctx.get('content-type') || ''
    if (!contentType.startsWith('multipart/form-data')) {
      ctx.status = 400
      ctx.body = { error: 'Expected multipart/form-data' }
      return
    }

    const boundary = '--' + contentType.split('boundary=')[1]
    if (!boundary || boundary === '--undefined') {
      ctx.status = 400
      ctx.body = { error: 'Missing boundary' }
      return
    }

    const { tmpdir } = await import('os')
    const { mkdir, writeFile } = await import('fs/promises')
    const { createReadStream } = await import('fs')

    const tmpDir = join(tmpdir(), 'hermes-upload')
    await mkdir(tmpDir, { recursive: true })

    const chunks: Buffer[] = []
    for await (const chunk of ctx.req) chunks.push(chunk)
    const body = Buffer.concat(chunks).toString('binary')
    const parts = body.split(boundary).slice(1, -1)

    let fileBuffer: Buffer | null = null
    let filename = 'avatar.png'

    for (const part of parts) {
      const headerEnd = part.indexOf('\r\n\r\n')
      if (headerEnd === -1) continue
      const header = part.substring(0, headerEnd)
      const data = part.substring(headerEnd + 4, part.length - 2)

      const filenameMatch = header.match(/filename="([^"]+)"/)
      if (filenameMatch) {
        filename = filenameMatch[1]
        fileBuffer = Buffer.from(data, 'binary')
        break
      }
    }

    if (!fileBuffer) {
      ctx.status = 400
      ctx.body = { error: 'No file uploaded' }
      return
    }

    // Validate file size (5MB max)
    if (fileBuffer.length > 5 * 1024 * 1024) {
      ctx.status = 400
      ctx.body = { error: 'File too large (max 5MB)' }
      return
    }

    // Validate file type
    const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']
    const ext = filename.split('.').pop()?.toLowerCase() || ''
    const validExts = ['png', 'jpg', 'jpeg', 'webp', 'gif']
    if (!validExts.includes(ext)) {
      ctx.status = 400
      ctx.body = { error: 'Invalid file type. Supported: png, jpg, jpeg, webp, gif' }
      return
    }

    const avatarPath = saveAvatar(name, fileBuffer, filename)
    if (avatarPath) {
      ctx.body = { success: true, avatar: avatarPath }
    } else {
      ctx.status = 500
      ctx.body = { error: 'Failed to save avatar' }
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/**
 * Get employee avatar
 */
export async function getAvatar(ctx: any) {
  const { name } = ctx.params
  try {
    const { getAvatarPath } = await import('../../services/hermes/employee-service')
    const avatarPath = getAvatarPath(name)

    if (!avatarPath || !existsSync(avatarPath)) {
      ctx.status = 404
      ctx.body = { error: 'Avatar not found' }
      return
    }

    const ext = avatarPath.split('.').pop()?.toLowerCase() || 'png'
    const contentTypes: Record<string, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
    }

    ctx.set('Content-Type', contentTypes[ext] || 'image/png')
    ctx.body = createReadStream(avatarPath)
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/**
 * Add MCP service to employee
 */
export async function addMcpService(ctx: any) {
  const { name } = ctx.params
  const body = ctx.request.body as MCPService

  if (!body.name || !body.endpoint) {
    ctx.status = 400
    ctx.body = { error: 'Missing name or endpoint' }
    return
  }

  try {
    const metadata = getEmployeeMetadata(name)
    const mcpServices = metadata?.mcp_services || []

    // Check if service already exists
    const existingIndex = mcpServices.findIndex(s => s.name === body.name)
    if (existingIndex >= 0) {
      mcpServices[existingIndex] = body
    } else {
      mcpServices.push(body)
    }

    const ok = saveEmployeeMetadata(name, { mcp_services: mcpServices })
    if (ok) {
      ctx.body = { success: true }
    } else {
      ctx.status = 500
      ctx.body = { error: 'Failed to save MCP service' }
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/**
 * Remove MCP service from employee
 */
export async function removeMcpService(ctx: any) {
  const { name, serviceName } = ctx.params

  try {
    const metadata = getEmployeeMetadata(name)
    const mcpServices = metadata?.mcp_services || []

    const filtered = mcpServices.filter(s => s.name !== serviceName)
    if (filtered.length === mcpServices.length) {
      ctx.status = 404
      ctx.body = { error: 'MCP service not found' }
      return
    }

    const ok = saveEmployeeMetadata(name, { mcp_services: filtered })
    if (ok) {
      ctx.body = { success: true }
    } else {
      ctx.status = 500
      ctx.body = { error: 'Failed to remove MCP service' }
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}
