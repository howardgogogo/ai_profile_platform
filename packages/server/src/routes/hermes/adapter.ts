import Router from '@koa/router'
import { copySkillToProfile, removeSkillFromProfile, updateEmployeeSkills, getEmployeeMetadata, saveEmployeeMetadata, MCPService, EmployeeChannelEntry } from '../../services/hermes/employee-service'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { readFile, writeFile, copyFile } from 'fs/promises'
import { join } from 'path'
import YAML from 'js-yaml'
import { restartGateway } from '../../services/hermes/hermes-cli'
import { getActiveConfigPath, getActiveEnvPath, getProfileDir, getAllProfileConfigs, getProfileEnvPath, readProfileConfig as readProfileConfigAsync, writeProfileConfig as writeProfileConfigAsync } from '../../services/hermes/hermes-profile'
import { saveEnvValue, saveProfileEnvValue, getHermesDir, syncCustomProvidersToProfiles } from '../../services/config-helpers'
import { getGatewayManagerInstance } from '../../services/gateway-bootstrap'
import { logger } from '../../services/logger'
import { randomBytes } from 'crypto'
import { listSessions as localListSessions } from '../../db/hermes/session-store'

const GATEWAY_HEALTH_TIMEOUT_MS = 60_000
const GATEWAY_HEALTH_POLL_MS = 2000

/** Poll gateway /health until it returns 200, or timeout */
async function waitForGatewayHealthy(profile?: string): Promise<boolean> {
  const mgr = getGatewayManagerInstance()
  const upstream = mgr ? mgr.getUpstream(profile) : 'http://127.0.0.1:8653'
  const healthUrl = `${upstream.replace(/\/$/, '')}/health`
  const deadline = Date.now() + GATEWAY_HEALTH_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      const res = await fetch(healthUrl, { signal: AbortSignal.timeout(5000) })
      if (res.ok) return true
    } catch { /* ignore, keep polling */ }
    await new Promise(r => setTimeout(r, GATEWAY_HEALTH_POLL_MS))
  }
  return false
}

/** Restart gateway and wait for it to be healthy */
async function safeRestartGateway(profile?: string): Promise<{ ok: boolean; message: string }> {
  try {
    const result = await restartGateway()
    const healthy = await waitForGatewayHealthy(profile)
    if (!healthy) {
      logger.warn('Gateway restarted but health check did not recover in time')
      return { ok: false, message: '网关重启成功但健康检查未恢复' }
    }
    return { ok: true, message: result }
  } catch (err: any) {
    logger.error(err, 'Gateway restart failed')
    return { ok: false, message: err.message }
  }
}

export const mcpRoutes = new Router()

// Global MCP servers storage
interface GlobalMCPServer {
  id: string
  name: string
  type: 'http' | 'ws' | 'stdio'
  endpoint?: string
  description?: string
  enabled: boolean
  auth_token?: string
}

function getMCPServersPath(): string {
  return join(getHermesDir(), 'mcp-servers.json')
}

function loadGlobalMCPServers(): GlobalMCPServer[] {
  const path = getMCPServersPath()
  if (!existsSync(path)) return []
  try {
    const raw = readFileSync(path, 'utf-8')
    return JSON.parse(raw)
  } catch { return [] }
}

function saveGlobalMCPServers(servers: GlobalMCPServer[]): void {
  const path = getMCPServersPath()
  writeFileSync(path, JSON.stringify(servers, null, 2), 'utf-8')
}

// Read profile's config.yaml
function readProfileConfig(profileName: string): Record<string, any> {
  // getProfileDir is case-sensitive, normalize to lowercase
  const configPath = join(getProfileDir(profileName.toLowerCase()), 'config.yaml')
  if (!existsSync(configPath)) return {}
  try {
    const raw = readFileSync(configPath, 'utf-8')
    return (YAML.load(raw) as Record<string, any>) || {}
  } catch { return {} }
}

// Write profile's config.yaml
function writeProfileConfig(profileName: string, config: Record<string, any>): void {
  // getProfileDir is case-sensitive, normalize to lowercase
  const configPath = join(getProfileDir(profileName.toLowerCase()), 'config.yaml')
  const yamlStr = YAML.dump(config, { lineWidth: -1, noRefs: true, quotingType: '"' })
  writeFileSync(configPath, yamlStr, 'utf-8')
}

// Add MCP server to profile's config.yaml and restart gateway
function addMcpToProfileConfig(profileName: string, server: GlobalMCPServer): void {
  const config = readProfileConfig(profileName)
  if (!config.mcp_servers) config.mcp_servers = {}

  const serverConfig: Record<string, any> = {}
  if (server.type === 'stdio') {
    serverConfig.command = server.endpoint || ''
    serverConfig.args = []
    if (server.auth_token) {
      // stdio: write token to .env, reference with ${} in config
      const envKey = `${toSnakeCase(server.name).toUpperCase()}_AUTH_TOKEN`
      serverConfig.env = { [envKey]: `\${${envKey}}` }
      writeEnvValue(profileName, envKey, server.auth_token)
    }
  } else {
    // HTTP: write token to .env, reference with ${VAR_NAME} in URL query param
    serverConfig.url = server.endpoint || ''
    if (server.auth_token) {
      const envKey = `${toSnakeCase(server.name).toUpperCase()}_API_KEY`
      const separator = serverConfig.url.includes('?') ? '&' : '?'
      serverConfig.url = `${serverConfig.url}${separator}key=\${${envKey}}`
      writeEnvValue(profileName, envKey, server.auth_token)
    }
  }
  serverConfig.enabled = server.enabled !== false

  config.mcp_servers[server.name] = serverConfig
  writeProfileConfig(profileName, config)
}

/** Synchronously write a key=value line to profile's .env file (append or update) */
function writeEnvValue(profileName: string, key: string, value: string): void {
  const envPath = getProfileEnvPath(profileName)
  let raw = ''
  try {
    raw = readFileSync(envPath, 'utf-8')
  } catch { /* file doesn't exist yet */ }

  const lines = raw.split('\n')
  const filtered = lines.filter(line => {
    const trimmed = line.trim()
    const eqIdx = trimmed.indexOf('=')
    return eqIdx === -1 || trimmed.slice(0, eqIdx).trim() !== key
  })
  filtered.push(`${key}=${value}`)
  writeFileSync(envPath, filtered.join('\n'), 'utf-8')
}

// Remove MCP server from profile's config.yaml
function removeMcpFromProfileConfig(profileName: string, serverName: string): void {
  const config = readProfileConfig(profileName)
  if (config.mcp_servers) {
    delete config.mcp_servers[serverName]
  }
  writeProfileConfig(profileName, config)
}

// List all global MCP servers
mcpRoutes.get('/api/mcp/servers', ctx => {
  const servers = loadGlobalMCPServers()
  ctx.body = { servers }
})

// Create a global MCP server
mcpRoutes.post('/api/mcp/servers', ctx => {
  const body = ctx.request.body as Partial<GlobalMCPServer>
  if (!body.name || !body.type) {
    ctx.status = 400
    ctx.body = { error: 'Missing name or type' }
    return
  }
  if (!['http', 'ws', 'stdio'].includes(body.type)) {
    ctx.status = 400
    ctx.body = { error: 'Invalid type: must be http, ws, or stdio' }
    return
  }

  const servers = loadGlobalMCPServers()
  const existing = servers.find(s => s.name === body.name)
  if (existing) {
    ctx.status = 400
    ctx.body = { error: `MCP server "${body.name}" already exists` }
    return
  }

  const server: GlobalMCPServer = {
    id: randomBytes(4).toString('hex'),
    name: body.name,
    type: body.type,
    endpoint: body.endpoint || '',
    description: body.description || '',
    enabled: body.enabled !== false,
    auth_token: body.auth_token,
  }
  servers.push(server)
  saveGlobalMCPServers(servers)
  ctx.body = { server }
})

// Update a global MCP server
mcpRoutes.put('/api/mcp/servers/:serverId', ctx => {
  const { serverId } = ctx.params
  const body = ctx.request.body as Partial<GlobalMCPServer>
  const servers = loadGlobalMCPServers()
  const idx = servers.findIndex(s => s.id === serverId)
  if (idx === -1) {
    ctx.status = 404
    ctx.body = { error: 'MCP server not found' }
    return
  }
  servers[idx] = { ...servers[idx], ...body, id: serverId }
  saveGlobalMCPServers(servers)
  ctx.body = { server: servers[idx] }
})

// Delete a global MCP server
mcpRoutes.delete('/api/mcp/servers/:serverId', ctx => {
  const { serverId } = ctx.params
  const servers = loadGlobalMCPServers()
  const filtered = servers.filter(s => s.id !== serverId)
  if (filtered.length === servers.length) {
    ctx.status = 404
    ctx.body = { error: 'MCP server not found' }
    return
  }
  saveGlobalMCPServers(filtered)
  ctx.body = { success: true }
})

// Get MCP servers bound to an employee (from employee.yaml mcp_services)
mcpRoutes.get('/api/mcp/employees/:employeeId/servers', ctx => {
  const { employeeId } = ctx.params
  const metadata = getEmployeeMetadata(employeeId)
  const mcpServices: MCPService[] = metadata?.mcp_services || []
  // Map mcp_services to server format
  const servers = mcpServices.map(svc => ({
    id: svc.name,  // use name as id for compatibility
    name: svc.name,
    type: 'http' as const,  // stored format doesn't have type, default to http
    endpoint: svc.endpoint,
    enabled: svc.enabled,
  }))
  ctx.body = { servers }
})

// Get MCP bindings for an employee (synthetic bindings from employee.yaml)
mcpRoutes.get('/api/mcp/employees/:employeeId/bindings', ctx => {
  const { employeeId } = ctx.params
  // Normalize to lowercase since profile directory names are lowercase
  const normalizedEmployeeId = employeeId.toLowerCase()
  const metadata = getEmployeeMetadata(normalizedEmployeeId)
  const mcpServices: MCPService[] = metadata?.mcp_services || []
  const bindings = mcpServices.map(svc => ({
    id: svc.name,  // use name as binding id
    employee_id: normalizedEmployeeId,
    server_id: svc.name,
    created_at: undefined,
  }))
  ctx.body = { bindings }
})

// Bind an employee to an MCP server (add to employee.yaml mcp_services)
mcpRoutes.post('/api/mcp/employees/:employeeId/bindings', async ctx => {
  const { employeeId } = ctx.params
  // Normalize to lowercase since profile directory names are lowercase
  const normalizedEmployeeId = employeeId.toLowerCase()
  const body = ctx.request.body as { server_id: string }
  if (!body.server_id) {
    ctx.status = 400
    ctx.body = { error: 'Missing server_id' }
    return
  }

  // Find the global server
  const globalServers = loadGlobalMCPServers()
  const globalServer = globalServers.find(s => s.id === body.server_id || s.name === body.server_id)
  if (!globalServer) {
    ctx.status = 404
    ctx.body = { error: 'MCP server not found' }
    return
  }

  // Get current employee mcp_services
  const metadata = getEmployeeMetadata(normalizedEmployeeId)
  const mcpServices: MCPService[] = metadata?.mcp_services || []

  // Check if already bound
  if (mcpServices.some(s => s.name === globalServer.name)) {
    ctx.status = 400
    ctx.body = { error: 'MCP server already bound to this employee' }
    return
  }

  // Add to mcp_services
  const newService: MCPService = {
    name: globalServer.name,
    endpoint: globalServer.endpoint || '',
    enabled: globalServer.enabled,
    auth_token: globalServer.auth_token,
  }
  mcpServices.push(newService)
  saveEmployeeMetadata(normalizedEmployeeId, { mcp_services: mcpServices })

  // Also add to profile's config.yaml so Hermes Agent can use it
  addMcpToProfileConfig(normalizedEmployeeId, globalServer)

  // Restart gateway and wait for it to be healthy
  const restart = await safeRestartGateway(normalizedEmployeeId)
  if (!restart.ok) {
    ctx.status = 500
    ctx.body = { error: restart.message }
    return
  }

  ctx.body = { id: globalServer.name, message: 'MCP server bound and gateway restarted' }
})

// Unbind an employee from an MCP server (remove from employee.yaml mcp_services)
mcpRoutes.delete('/api/mcp/employees/:employeeId/bindings/:bindingId', async ctx => {
  const { employeeId, bindingId } = ctx.params
  // Normalize to lowercase since profile directory names are lowercase
  const normalizedEmployeeId = employeeId.toLowerCase()
  const metadata = getEmployeeMetadata(normalizedEmployeeId)
  const mcpServices: MCPService[] = metadata?.mcp_services || []
  const filtered = mcpServices.filter(s => s.name !== bindingId)
  if (filtered.length === mcpServices.length) {
    ctx.status = 404
    ctx.body = { error: 'MCP binding not found' }
    return
  }
  saveEmployeeMetadata(normalizedEmployeeId, { mcp_services: filtered })

  // Also remove from profile's config.yaml
  removeMcpFromProfileConfig(normalizedEmployeeId, bindingId)

  // Restart gateway and wait for it to be healthy
  const restart = await safeRestartGateway(normalizedEmployeeId)
  if (!restart.ok) {
    ctx.status = 500
    ctx.body = { error: restart.message }
    return
  }

  ctx.body = { success: true }
})

// Employee skills
mcpRoutes.get('/api/employees/:employeeId/skills', ctx => {
  ctx.body = { skills: [] }
})

mcpRoutes.post('/api/employees/:employeeId/skills', async ctx => {
  const { employeeId } = ctx.params
  const body = ctx.request.body as { skill_name: string; enabled?: boolean }
  if (!body.skill_name) {
    ctx.status = 400
    ctx.body = { error: 'Missing skill_name' }
    return
  }
  try {
    const config = await readProfileConfigAsync(employeeId)
    if (!config.skills) config.skills = {}
    if (!Array.isArray(config.skills.disabled)) config.skills.disabled = []
    const disabled = config.skills.disabled as string[]
    const idx = disabled.indexOf(body.skill_name)
    if (body.enabled !== false) {
      // Enable: remove from disabled list
      if (idx !== -1) disabled.splice(idx, 1)
    } else {
      // Disable: add to disabled list
      if (idx === -1) disabled.push(body.skill_name)
    }
    await writeProfileConfigAsync(employeeId, config)

    // Also update skills_preferences in employee.yaml so page reload reflects the change
    const metadata = getEmployeeMetadata(employeeId) || { name: employeeId }
    const prefs = metadata.skills_preferences || { enabled: [], disabled: [] }
    if (body.enabled !== false) {
      // Enable: add to enabled list, remove from disabled list
      if (!prefs.enabled.includes(body.skill_name)) prefs.enabled.push(body.skill_name)
      prefs.disabled = prefs.disabled.filter(s => s !== body.skill_name)
    } else {
      // Disable: remove from enabled list, add to disabled list
      prefs.enabled = prefs.enabled.filter(s => s !== body.skill_name)
      if (!prefs.disabled.includes(body.skill_name)) prefs.disabled.push(body.skill_name)
    }
    metadata.skills_preferences = prefs
    saveEmployeeMetadata(employeeId, metadata)

    ctx.body = { message: 'Skill updated successfully' }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

mcpRoutes.delete('/api/employees/:employeeId/skills/:skillName', async ctx => {
  const { employeeId, skillName } = ctx.params
  try {
    const config = await readProfileConfigAsync(employeeId)
    if (!config.skills) config.skills = {}
    if (!Array.isArray(config.skills.disabled)) config.skills.disabled = []
    const disabled = config.skills.disabled as string[]
    if (!disabled.includes(skillName)) {
      disabled.push(skillName)
    }
    await writeProfileConfigAsync(employeeId, config)

    // Also update skills_preferences in employee.yaml so page reload reflects the change
    const metadata = getEmployeeMetadata(employeeId) || { name: employeeId }
    const prefs = metadata.skills_preferences || { enabled: [], disabled: [] }
    // Remove from enabled list and add to disabled list
    prefs.enabled = prefs.enabled.filter(s => s !== skillName)
    if (!prefs.disabled.includes(skillName)) prefs.disabled.push(skillName)
    metadata.skills_preferences = prefs
    saveEmployeeMetadata(employeeId, metadata)

    ctx.body = { message: 'Skill removed successfully' }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

// Employee channel definitions - return globally configured channels for this employee
mcpRoutes.get('/api/employees/:employeeId/channels/definitions', async ctx => {
  try {
    const { employeeId } = ctx.params
    const profileName = employeeId.toLowerCase()
    const configPath = join(getProfileDir(profileName), 'config.yaml')
    if (!existsSync(configPath)) {
      ctx.body = { channels: {} }
      return
    }
    const raw = await readFile(configPath, 'utf-8')
    const config = (YAML.load(raw) as Record<string, any>) || {}
    const platforms = config.platforms || {}
    const configuredChannels = Object.keys(platforms).filter(k => {
      const p = platforms[k]
      return p && (Object.keys(p).length > 0 || p.extra || p.enabled)
    })

    // Employee channel definitions - return all available channel definitions
    // The channel tab shows all channels, and employee can enable/configure them
    ctx.body = { channels: CHANNEL_DEFINITIONS }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

// Employee channels - return per-employee channel config from employee.yaml
mcpRoutes.get('/api/employees/:employeeId/channels', ctx => {
  const { employeeId } = ctx.params
  const profileName = employeeId.toLowerCase()
  const metadata = getEmployeeMetadata(profileName)
  const channels = metadata?.channels || []
  ctx.body = { channels }
})

mcpRoutes.get('/api/employees/:employeeId/channels/:channelType/config', ctx => {
  const { employeeId, channelType } = ctx.params
  const profileName = employeeId.toLowerCase()
  const metadata = getEmployeeMetadata(profileName)
  const channelConfig = metadata?.channels?.find(c => c.channel_type === channelType)
  if (channelConfig) {
    ctx.body = channelConfig
  } else {
    ctx.body = { channel_type: channelType, enabled: false, config: {} }
  }
})

// Map of .env var name -> [platform, configPath] for channel credentials
const channelEnvMap: Record<string, [string, string]> = {
  TELEGRAM_BOT_TOKEN: ['telegram', 'token'],
  DISCORD_BOT_TOKEN: ['discord', 'token'],
  SLACK_BOT_TOKEN: ['slack', 'token'],
  MATRIX_ACCESS_TOKEN: ['matrix', 'token'],
  MATRIX_HOMESERVER: ['matrix', 'extra.homeserver'],
  FEISHU_APP_ID: ['feishu', 'extra.app_id'],
  FEISHU_APP_SECRET: ['feishu', 'extra.app_secret'],
  DINGTALK_CLIENT_ID: ['dingtalk', 'extra.client_id'],
  DINGTALK_CLIENT_SECRET: ['dingtalk', 'extra.client_secret'],
  DINGTALK_APP_KEY: ['dingtalk', 'extra.app_key'],
  DINGTALK_WEBHOOK_TOKEN: ['dingtalk', 'extra.webhook_token'],
  DINGTALK_WEBHOOK_SECRET: ['dingtalk', 'extra.webhook_secret'],
  DINGTALK_WEBHOOK_ENABLED: ['dingtalk', 'extra.webhook_enabled'],
  DINGTALK_WEBHOOK_HOST: ['dingtalk', 'extra.webhook_host'],
  DINGTALK_WEBHOOK_PORT: ['dingtalk', 'extra.webhook_port'],
  WECOM_BOT_ID: ['wecom', 'extra.bot_id'],
  WECOM_SECRET: ['wecom', 'extra.secret'],
  WEIXIN_TOKEN: ['weixin', 'token'],
  WEIXIN_ACCOUNT_ID: ['weixin', 'extra.account_id'],
  WEIXIN_BASE_URL: ['weixin', 'extra.base_url'],
  WHATSAPP_ENABLED: ['whatsapp', 'enabled'],
}

function setNested(obj: Record<string, any>, path: string, value: any): void {
  const parts = path.split('.')
  let cur = obj
  for (let i = 0; i < parts.length - 1; i++) { if (!cur[parts[i]]) cur[parts[i]] = {}; cur = cur[parts[i]] }
  cur[parts[parts.length - 1]] = value
}

function toSnakeCase(str: string): string {
  return str.replace(/[A-Z]/g, c => '_' + c.toLowerCase())
}

mcpRoutes.post('/api/employees/:employeeId/channels/:channelType', ctx => {
  const { employeeId, channelType } = ctx.params
  const profileName = employeeId.toLowerCase()
  const body = ctx.request.body as { enabled?: boolean; config?: Record<string, any> }

  try {
    const metadata = getEmployeeMetadata(profileName) || { name: profileName }
    if (!metadata.channels) metadata.channels = []

    const existingIdx = metadata.channels.findIndex(c => c.channel_type === channelType)
    const channelEntry: EmployeeChannelEntry = {
      channel_type: channelType,
      enabled: body.enabled ?? true,
      config: body.config || {},
    }

    if (existingIdx >= 0) {
      metadata.channels[existingIdx] = channelEntry
    } else {
      metadata.channels.push(channelEntry)
    }

    saveEmployeeMetadata(profileName, { channels: metadata.channels })

    // Write channel config to employee's profile config.yaml for Hermes to use
    const writeChannelToProfile = async () => {
      const config = await readProfileConfigAsync(profileName)
      if (!config.platforms) config.platforms = {}

      if (body.enabled) {
        if (!config.platforms[channelType]) config.platforms[channelType] = {}

        // If body.config is empty but channel existed before (disabled), preserve existing config
        // Copy extra fields from existing config to preserve credentials
        const existingConfig = config.platforms[channelType]
        if (existingConfig?.extra) {
          config.platforms[channelType].extra = { ...existingConfig.extra }
        }

        const configData = Object.keys(body.config || {}).length > 0 ? body.config : (existingConfig || {})
        for (const [fieldKey, fieldVal] of Object.entries(configData)) {
          if (fieldKey === 'enabled') continue  // skip enabled, set it after loop
          if (fieldKey === 'extra') continue    // skip extra, handled separately
          if (fieldVal === undefined || fieldVal === null || fieldVal === '') continue
          const fieldKeySnake = toSnakeCase(fieldKey)

          // Check if this field maps to an env var (.env for secrets)
          let envVarName: string | null = null
          for (const [envVar, [platform, cfgPath]] of Object.entries(channelEnvMap)) {
            if (platform === channelType) {
              const cfgPathField = cfgPath.split('.').pop()
              if (cfgPathField === fieldKeySnake || cfgPathField === fieldKey) {
                envVarName = envVar
                break
              }
            }
          }

          if (envVarName) {
            // Write secret to .env
            await saveProfileEnvValue(profileName, envVarName, String(fieldVal))
          }

          // Write to config.yaml platforms section (nested path like 'extra.client_id')
          for (const [envVar, [platform, cfgPath]] of Object.entries(channelEnvMap)) {
            if (platform === channelType && cfgPath.startsWith('extra.')) {
              const extraField = cfgPath.split('.')[1]
              if (extraField === fieldKeySnake || extraField === fieldKey) {
                if (!config.platforms[channelType].extra) config.platforms[channelType].extra = {}
                config.platforms[channelType].extra[extraField] = fieldVal
              }
            }
          }

          // Direct fields (not in extra)
          const directFields = ['token', 'enabled', 'allowedUsers', 'allowedGuilds', 'baseUrl', 'tenantId']
          if (directFields.includes(fieldKey)) {
            config.platforms[channelType][fieldKey] = fieldVal
          }

          // Webhook fields go into extra section
          const webhookFields = ['webhookEnabled', 'webhookHost', 'webhookPort', 'webhookToken', 'webhookSecret']
          if (webhookFields.includes(fieldKey)) {
            if (!config.platforms[channelType].extra) config.platforms[channelType].extra = {}
            config.platforms[channelType].extra[toSnakeCase(fieldKey)] = fieldVal
          }
        }
        // Set enabled AFTER processing all fields to avoid being overwritten
        config.platforms[channelType].enabled = !!body.enabled
        logger.info(`[channel] POST: setting enabled=${!!body.enabled} for ${channelType}, configData has ${Object.keys(configData).length} keys`)
      } else {
        // Disable channel - set enabled=false to preserve credentials for re-enabling later
        if (config.platforms?.[channelType]) {
          config.platforms[channelType].enabled = false
        }
      }

      await writeProfileConfigAsync(profileName, config)
    }

    // Write config then stop+start the employee's gateway to apply channel changes
    writeChannelToProfile().then(async () => {
      try {
        const mgr = getGatewayManagerInstance()
        if (mgr) {
          try { await mgr.stop(profileName) } catch { /* ignore if not running */ }
          await mgr.start(profileName)
        }
      } catch (err) {
        logger.error(err, '[channel] failed to restart gateway for profile: %s', profileName)
      }
    }).catch(err => {
      logger.error(err, '[channel] failed to write channel config for profile: %s', profileName)
    })

    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

mcpRoutes.delete('/api/employees/:employeeId/channels/:channelType', ctx => {
  const { employeeId, channelType } = ctx.params
  const profileName = employeeId.toLowerCase()

  try {
    const metadata = getEmployeeMetadata(profileName)
    if (metadata?.channels) {
      metadata.channels = metadata.channels.filter(c => c.channel_type !== channelType)
      saveEmployeeMetadata(profileName, { channels: metadata.channels })
    }

    // Remove channel from employee's profile config.yaml
    const cleanupChannelConfig = async () => {
      const config = await readProfileConfigAsync(profileName)
      if (config.platforms?.[channelType]) {
        // Just set enabled=false to preserve credentials for re-enabling later
        config.platforms[channelType].enabled = false
        await writeProfileConfigAsync(profileName, config)
        logger.info(`[channel] DELETE: set enabled=false for ${channelType}`)
      }

      try {
        const mgr = getGatewayManagerInstance()
        if (mgr) {
          try { await mgr.stop(profileName) } catch { /* ignore if not running */ }
          await mgr.start(profileName)
        }
      } catch (err) {
        logger.error(err, '[channel] failed to restart gateway after delete for profile: %s', profileName)
      }
    }
    cleanupChannelConfig().catch(err => {
      logger.error(err, '[channel] failed to cleanup channel config for profile: %s', profileName)
    })

    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

// Employee sessions
mcpRoutes.get('/api/employees/:employeeId/sessions', ctx => {
  const { employeeId } = ctx.params
  const status = (ctx.query.status as string) || 'all'

  // Sessions are stored with profile = employeeId (lowercase)
  const profile = employeeId.toLowerCase()
  let sessions = localListSessions(profile)

  // Filter by status
  if (status !== 'all') {
    sessions = sessions.filter(s => {
      if (status === 'active') return s.ended_at == null
      if (status === 'archived') return s.ended_at != null
      return true
    })
  }

  // Sort by last_active descending
  sessions.sort((a, b) => b.last_active - a.last_active)

  ctx.body = {
    sessions: sessions.map(s => ({
      id: s.id,
      user_id: s.user_id,
      employee_id: employeeId,
      session_key: s.id,
      title: s.title,
      status: s.ended_at == null ? 'active' : 'archived',
      session_metadata: {},
      created_at: new Date(s.started_at * 1000).toISOString(),
      updated_at: new Date(s.last_active * 1000).toISOString(),
      archived_at: s.ended_at ? new Date(s.ended_at * 1000).toISOString() : null,
    }))
  }
})

mcpRoutes.post('/api/employees/:employeeId/sessions', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee sessions not implemented in Hermes adapter' }
})

mcpRoutes.get('/api/employees/:employeeId/sessions/:sessionKey', ctx => {
  ctx.status = 404
  ctx.body = { error: 'Session not found' }
})

mcpRoutes.put('/api/employees/:employeeId/sessions/:sessionKey', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee sessions not implemented in Hermes adapter' }
})

mcpRoutes.post('/api/employees/:employeeId/sessions/:sessionKey/archive', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee sessions not implemented in Hermes adapter' }
})

mcpRoutes.delete('/api/employees/:employeeId/sessions/:sessionKey', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee sessions not implemented in Hermes adapter' }
})

// Employee memories
mcpRoutes.get('/api/employees/:employeeId/memories', ctx => {
  ctx.body = { memories: [] }
})

mcpRoutes.post('/api/employees/:employeeId/memories', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee memories not implemented in Hermes adapter' }
})

mcpRoutes.get('/api/employees/:employeeId/memories/:memoryId', ctx => {
  ctx.status = 404
  ctx.body = { error: 'Memory not found' }
})

mcpRoutes.delete('/api/employees/:employeeId/memories/:memoryId', ctx => {
  ctx.status = 400
  ctx.body = { error: 'Employee memories not implemented in Hermes adapter' }
})

mcpRoutes.get('/api/employees/:employeeId/memories/search', ctx => {
  ctx.body = { memories: [] }
})

// Employee model config
mcpRoutes.get('/api/employees/:employeeId/model', ctx => {
  const { employeeId } = ctx.params
  const config = readProfileConfig(employeeId.toLowerCase())
  const model = config.model || {}
  ctx.body = {
    employee_id: employeeId,
    provider_name: model.provider || null,
    model_id: model.default || null,
    token_budget: model.token_budget || null,
  }
})

mcpRoutes.put('/api/employees/:employeeId/model', ctx => {
  const { employeeId } = ctx.params
  const body = ctx.request.body as { provider_name: string; model_id: string; token_budget?: number }
  const config = readProfileConfig(employeeId.toLowerCase())

  if (!config.model) config.model = {}
  config.model.provider = body.provider_name
  config.model.default = body.model_id
  if (body.token_budget !== undefined) {
    config.model.token_budget = body.token_budget
  }

  writeProfileConfig(employeeId.toLowerCase(), config)

  // Sync the matching custom_providers entry from global config so the
  // profile has the latest base_url, api_key, and provider metadata.
  syncCustomProvidersToProfiles().catch(err =>
    logger.error(err, 'Failed to sync custom_providers after model config for "%s"', employeeId),
  )

  restartGateway().catch(err => logger.error(err, 'Failed to restart gateway after model config'))

  ctx.body = { employee_id: employeeId, message: 'Model config updated' }
})

mcpRoutes.delete('/api/employees/:employeeId/model', ctx => {
  const { employeeId } = ctx.params
  const config = readProfileConfig(employeeId.toLowerCase())
  if (config.model) {
    delete config.model.provider
    delete config.model.default
    delete config.model.token_budget
  }
  writeProfileConfig(employeeId.toLowerCase(), config)

  restartGateway().catch(err => logger.error(err, 'Failed to restart gateway after model config'))

  ctx.body = { employee_id: employeeId, message: 'Model config cleared' }
})

// Employee container info
mcpRoutes.get('/api/employee/employees/:name/container/info', ctx => {
  ctx.body = { container_name: null, status: 'none', docker_id: null, created_at: null }
})

mcpRoutes.post('/api/admin/employees/:employeeId/container/start', ctx => {
  ctx.body = { ok: false, error: 'Containers not available in Hermes' }
})

mcpRoutes.post('/api/admin/employees/:employeeId/container/pause', ctx => {
  ctx.body = { ok: false, error: 'Containers not available in Hermes' }
})

mcpRoutes.delete('/api/admin/employees/:employeeId/container', ctx => {
  ctx.body = { ok: false, error: 'Containers not available in Hermes' }
})

// Knowledge files for a profile
mcpRoutes.get('/api/employee/profiles/:name/knowledge', ctx => {
  ctx.body = { files: [] }
})

// Slash commands (Hermes gateway does not expose this endpoint)
mcpRoutes.get('/api/employee/commands', ctx => {
  ctx.body = { commands: [] }
})

// Channel definitions for employee channel tab
const CHANNEL_DEFINITIONS: Record<string, {
  id: string
  name: string
  description: string
  icon: string
  fields: Array<{ key: string; label: string; type: string; required?: boolean; hint?: string }>
}> = {
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    description: '通过 Telegram Bot 接入',
    icon: '✈️',
    fields: [
      { key: 'botToken', label: 'Bot Token', type: 'password', required: true, hint: '从 @BotFather 获取' },
      { key: 'allowedUsers', label: '允许的用户', type: 'text', hint: '逗号分隔，* 表示所有人' },
    ],
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    description: '通过 Discord Bot 接入',
    icon: '🎮',
    fields: [
      { key: 'botToken', label: 'Bot Token', type: 'password', required: true },
      { key: 'allowedGuilds', label: '允许的服务器', type: 'text' },
    ],
  },
  feishu: {
    id: 'feishu',
    name: '飞书',
    description: '通过飞书机器人接入',
    icon: '📘',
    fields: [
      { key: 'appId', label: 'App ID', type: 'text', required: true },
      { key: 'appSecret', label: 'App Secret', type: 'password', required: true },
    ],
  },
  wechat: {
    id: 'wechat',
    name: '企业微信',
    description: '通过企业微信应用接入',
    icon: '💼',
    fields: [
      { key: 'token', label: 'Token', type: 'text', required: true },
      { key: 'accountId', label: 'Account ID', type: 'text', required: true },
    ],
  },
  dingtalk: {
    id: 'dingtalk',
    name: '钉钉',
    description: '通过钉钉机器人接入',
    icon: '💙',
    fields: [
      { key: 'clientId', label: 'Client ID (AppKey)', type: 'text', required: true, hint: '钉钉应用的 AppKey' },
      { key: 'clientSecret', label: 'Client Secret (AppSecret)', type: 'password', required: true, hint: '钉钉应用的 AppSecret' },
      { key: 'webhookEnabled', label: '使用 Webhook 模式', type: 'boolean', hint: '关闭则使用 Stream 模式' },
      { key: 'webhookHost', label: 'Webhook 监听地址', type: 'text', hint: '默认 0.0.0.0' },
      { key: 'webhookPort', label: 'Webhook 端口', type: 'number', hint: '默认 8644' },
      { key: 'webhookToken', label: '签名 Token', type: 'password', hint: '钉钉后台的签名密钥' },
      { key: 'webhookSecret', label: '加密 AES Key', type: 'password', hint: '钉钉后台的 EncodingAESKey' },
    ],
  },
  matrix: {
    id: 'matrix',
    name: 'Matrix',
    description: '通过 Matrix 协议接入',
    icon: '🔷',
    fields: [
      { key: 'homeserver', label: 'Homeserver', type: 'text', required: true },
      { key: 'userId', label: '用户 ID', type: 'text', required: true },
      { key: 'accessToken', label: 'Access Token', type: 'password' },
      { key: 'password', label: '密码', type: 'password' },
    ],
  },
  slack: {
    id: 'slack',
    name: 'Slack',
    description: '通过 Slack Bot 接入',
    icon: '💜',
    fields: [
      { key: 'botToken', label: 'Bot Token', type: 'password', required: true },
    ],
  },
  mattermost: {
    id: 'mattermost',
    name: 'Mattermost',
    description: '通过 Mattermost Bot 接入',
    icon: '🔵',
    fields: [
      { key: 'botToken', label: 'Bot Token', type: 'password', required: true },
      { key: 'baseUrl', label: '服务器地址', type: 'text', required: true },
    ],
  },
  msteams: {
    id: 'msteams',
    name: 'Microsoft Teams',
    description: '通过 Azure Bot 接入',
    icon: '🟦',
    fields: [
      { key: 'appId', label: 'App ID', type: 'text', required: true },
      { key: 'appSecret', label: 'App Secret', type: 'password', required: true },
      { key: 'tenantId', label: 'Tenant ID', type: 'text', required: true },
    ],
  },
  qqbot: {
    id: 'qqbot',
    name: 'QQ',
    description: '通过 QQ 机器人接入',
    icon: '🐧',
    fields: [
      { key: 'appId', label: 'App ID', type: 'text', required: true },
      { key: 'clientSecret', label: 'Client Secret', type: 'password', required: true },
    ],
  },
  wecom: {
    id: 'wecom',
    name: '企业微信',
    description: '通过企业微信 Bot 接入',
    icon: '💼',
    fields: [
      { key: 'corpId', label: '企业 ID', type: 'text', required: true },
      { key: 'agentId', label: 'Agent ID', type: 'text', required: true },
      { key: 'secret', label: 'Secret', type: 'password', required: true },
    ],
  },
  whatsapp: {
    id: 'whatsapp',
    name: 'WhatsApp',
    description: '通过 WhatsApp Web 接入',
    icon: '📱',
    fields: [],
  },
}