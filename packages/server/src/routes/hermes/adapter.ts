import Router from '@koa/router'
import { copySkillToProfile, removeSkillFromProfile, updateEmployeeSkills, getEmployeeMetadata, saveEmployeeMetadata, MCPService, EmployeeChannelEntry } from '../../services/hermes/employee-service'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { readFile, writeFile, copyFile } from 'fs/promises'
import { join } from 'path'
import YAML from 'js-yaml'
import { restartGateway } from '../../services/hermes/hermes-cli'
import { getActiveConfigPath, getActiveEnvPath, getProfileDir, getAllProfileConfigs } from '../../services/hermes/hermes-profile'
import { saveEnvValue, getHermesDir } from '../../services/config-helpers'
import { logger } from '../../services/logger'
import { randomBytes } from 'crypto'
import { listSessions as localListSessions } from '../../db/hermes/session-store'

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
      serverConfig.env = { AUTH_TOKEN: server.auth_token }
    }
  } else {
    serverConfig.url = server.endpoint || ''
    if (server.auth_token) {
      serverConfig.headers = { Authorization: `Bearer ${server.auth_token}` }
    }
  }
  serverConfig.enabled = server.enabled !== false

  config.mcp_servers[server.name] = serverConfig
  writeProfileConfig(profileName, config)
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
mcpRoutes.post('/api/mcp/employees/:employeeId/bindings', ctx => {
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

  // Restart gateway to apply MCP changes
  restartGateway().catch(err => logger.error(err, 'Failed to restart gateway after MCP bind'))

  ctx.body = { id: globalServer.name, message: 'MCP server bound successfully' }
})

// Unbind an employee from an MCP server (remove from employee.yaml mcp_services)
mcpRoutes.delete('/api/mcp/employees/:employeeId/bindings/:bindingId', ctx => {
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

  // Restart gateway to apply MCP changes
  restartGateway().catch(err => logger.error(err, 'Failed to restart gateway after MCP unbind'))

  ctx.body = { success: true }
})

// Employee skills
mcpRoutes.get('/api/employees/:employeeId/skills', ctx => {
  ctx.body = { skills: [] }
})

mcpRoutes.post('/api/employees/:employeeId/skills', ctx => {
  const { employeeId } = ctx.params
  const body = ctx.request.body as { skill_name: string; enabled?: boolean }
  if (!body.skill_name) {
    ctx.status = 400
    ctx.body = { error: 'Missing skill_name' }
    return
  }
  try {
    if (body.enabled !== false) {
      const copied = copySkillToProfile(employeeId, body.skill_name)
      if (!copied) {
        ctx.status = 400
        ctx.body = { error: `Skill "${body.skill_name}" not found in global skills directory` }
        return
      }
      updateEmployeeSkills(employeeId, body.skill_name, true)
    } else {
      removeSkillFromProfile(employeeId, body.skill_name)
      updateEmployeeSkills(employeeId, body.skill_name, false)
    }
    ctx.body = { message: 'Skill assigned successfully' }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

mcpRoutes.delete('/api/employees/:employeeId/skills/:skillName', ctx => {
  const { employeeId, skillName } = ctx.params
  try {
    removeSkillFromProfile(employeeId, skillName)
    updateEmployeeSkills(employeeId, skillName, false)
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

    // Filter channel definitions to only configured channels
    const filtered: Record<string, any> = {}
    for (const channelId of configuredChannels) {
      if (CHANNEL_DEFINITIONS[channelId]) {
        filtered[channelId] = CHANNEL_DEFINITIONS[channelId]
      }
    }
    ctx.body = { channels: filtered }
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
mcpRoutes.get('/api/hermes/employees/:name/container/info', ctx => {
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
mcpRoutes.get('/api/hermes/profiles/:name/knowledge', ctx => {
  ctx.body = { files: [] }
})

// Slash commands (Hermes gateway does not expose this endpoint)
mcpRoutes.get('/api/hermes/commands', ctx => {
  ctx.body = { commands: [] }
})

// ============================================================
// Hermes Channels API - for frontend Channels.tsx
// ============================================================

// Map platform credential fields to .env variables
const channelEnvMap: Record<string, Record<string, string>> = {
  dingtalk: {
    'clientId': 'DINGTALK_CLIENT_ID',
    'clientSecret': 'DINGTALK_CLIENT_SECRET',
    'webhookEnabled': 'DINGTALK_WEBHOOK_ENABLED',
    'webhookHost': 'DINGTALK_WEBHOOK_HOST',
    'webhookPort': 'DINGTALK_WEBHOOK_PORT',
    'webhookToken': 'DINGTALK_WEBHOOK_TOKEN',
    'webhookSecret': 'DINGTALK_WEBHOOK_SECRET',
  },
  telegram: {
    'botToken': 'TELEGRAM_BOT_TOKEN',
  },
  discord: {
    'botToken': 'DISCORD_BOT_TOKEN',
  },
  feishu: {
    'appId': 'FEISHU_APP_ID',
    'appSecret': 'FEISHU_APP_SECRET',
  },
  wechat: {
    'token': 'WEIXIN_TOKEN',
    'accountId': 'WEIXIN_ACCOUNT_ID',
  },
}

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
      { key: 'allowedUsers', label: '允许的用户', type: 'text', hint: '逗号分隔，* 表示所有人' },
    ],
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    description: '通过 Discord Bot 接入',
    icon: '🎮',
    fields: [
      { key: 'allowedGuilds', label: '允许的服务器', type: 'text' },
    ],
  },
  feishu: {
    id: 'feishu',
    name: '飞书',
    description: '通过飞书机器人接入',
    icon: '📘',
    fields: [],
  },
  wechat: {
    id: 'wechat',
    name: '企业微信',
    description: '通过企业微信应用接入',
    icon: '💼',
    fields: [],
  },
  dingtalk: {
    id: 'dingtalk',
    name: '钉钉',
    description: '通过钉钉机器人接入',
    icon: '💙',
    fields: [],
  },
  matrix: {
    id: 'matrix',
    name: 'Matrix',
    description: '通过 Matrix 协议接入',
    icon: '🔷',
    fields: [],
  },
  slack: {
    id: 'slack',
    name: 'Slack',
    description: '通过 Slack Bot 接入',
    icon: '💜',
    fields: [],
  },
  mattermost: {
    id: 'mattermost',
    name: 'Mattermost',
    description: '通过 Mattermost Bot 接入',
    icon: '🔵',
    fields: [],
  },
  msteams: {
    id: 'msteams',
    name: 'Microsoft Teams',
    description: '通过 Azure Bot 接入',
    icon: '🟦',
    fields: [],
  },
  qqbot: {
    id: 'qqbot',
    name: 'QQ',
    description: '通过 QQ 机器人接入',
    icon: '🐧',
    fields: [],
  },
  wecom: {
    id: 'wecom',
    name: '企业微信',
    description: '通过企业微信 Bot 接入',
    icon: '💼',
    fields: [],
  },
  whatsapp: {
    id: 'whatsapp',
    name: 'WhatsApp',
    description: '通过 WhatsApp Web 接入',
    icon: '📱',
    fields: [],
  },
}

function parseEnvFile(raw: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    const key = trimmed.slice(0, eqIdx).trim()
    const val = trimmed.slice(eqIdx + 1).trim()
    if (val) env[key] = val
  }
  return env
}

async function readChannelConfig(channelType: string): Promise<Record<string, any>> {
  try {
    // Read from config.yaml
    const configFile = getActiveConfigPath()
    const raw = await readFile(configFile, 'utf-8')
    const config = (YAML.load(raw) as Record<string, any>) || {}
    const platformConfig = config.platforms?.[channelType] || {}

    // Also check .env for credentials
    const envFile = getActiveEnvPath()
    const envRaw = await readFile(envFile, 'utf-8')
    const envVars = parseEnvFile(envRaw)

    const result: Record<string, any> = { ...platformConfig }

    // Map .env values to config fields
    const envMap = channelEnvMap[channelType]
    if (envMap) {
      for (const [field, envVar] of Object.entries(envMap)) {
        if (envVars[envVar] !== undefined) {
          if (envVar.includes('ENABLED') && envVars[envVar] === 'true') {
            result[field] = true
          } else if (envVar.includes('PORT')) {
            result[field] = parseInt(envVars[envVar]) || 0
          } else {
            result[field] = envVars[envVar]
          }
        }
      }
    }

    return result
  } catch {
    return {}
  }
}

async function saveChannelConfig(channelType: string, config: Record<string, any>): Promise<void> {
  try {
    logger.info(`[saveChannelConfig] Starting for channelType=${channelType}, config=${JSON.stringify(config)}`)
    // Read current config
    const configFile = getActiveConfigPath()
    logger.info(`[saveChannelConfig] configFile=${configFile}`)
    const raw = await readFile(configFile, 'utf-8')
    const currentConfig = (YAML.load(raw) as Record<string, any>) || {}

    // Initialize platforms if not exists
    if (!currentConfig.platforms) currentConfig.platforms = {}
    if (!currentConfig.platforms[channelType]) currentConfig.platforms[channelType] = {}

    // Handle DingTalk special case - write credentials to config.yaml
    if (channelType === 'dingtalk') {
      logger.info('[saveChannelConfig] DingTalk branch - will update config.yaml')
      const platformConfig = currentConfig.platforms[channelType]

      // Write to config.yaml (extra section)
      if (!platformConfig.extra) platformConfig.extra = {}

      // Handle enabled flag
      if ('enabled' in config) {
        platformConfig.enabled = config.enabled
      }

      // Handle client_id and client_secret
      if ('clientId' in config) {
        platformConfig.extra.client_id = config.clientId
        await saveEnvValue('DINGTALK_CLIENT_ID', config.clientId || '')
      }
      if ('clientSecret' in config) {
        platformConfig.extra.client_secret = config.clientSecret
        await saveEnvValue('DINGTALK_CLIENT_SECRET', config.clientSecret || '')
      }

      // Handle webhook settings
      if ('webhookEnabled' in config) {
        platformConfig.extra.webhook_enabled = config.webhookEnabled
        await saveEnvValue('DINGTALK_WEBHOOK_ENABLED', config.webhookEnabled ? 'true' : 'false')
      }
      if ('webhookHost' in config) {
        platformConfig.extra.webhook_host = config.webhookHost
        await saveEnvValue('DINGTALK_WEBHOOK_HOST', config.webhookHost || '')
      }
      if ('webhookPort' in config) {
        platformConfig.extra.webhook_port = config.webhookPort
        await saveEnvValue('DINGTALK_WEBHOOK_PORT', String(config.webhookPort || 8644))
      }
      if ('webhookToken' in config) {
        platformConfig.extra.webhook_token = config.webhookToken
        await saveEnvValue('DINGTALK_WEBHOOK_TOKEN', config.webhookToken || '')
      }
      if ('webhookSecret' in config) {
        platformConfig.extra.webhook_secret = config.webhookSecret
        await saveEnvValue('DINGTALK_WEBHOOK_SECRET', config.webhookSecret || '')
      }
    } else {
      // For other platforms, write credentials to .env
      const envMap = channelEnvMap[channelType]
      if (envMap) {
        for (const [field, envVar] of Object.entries(envMap)) {
          if (field in config) {
            await saveEnvValue(envVar, config[field] || '')
          }
        }
      }

      // Merge remaining config fields
      for (const [key, value] of Object.entries(config)) {
        if (key !== 'clientId' && key !== 'clientSecret') {
          currentConfig.platforms[channelType][key] = value
        }
      }
    }

    // Write config.yaml
    logger.info(`[saveChannelConfig] Writing config.yaml with dingtalk config: ${JSON.stringify(currentConfig.platforms?.dingtalk)}`)
    await copyFile(configFile, configFile + '.bak')
    const yamlStr = YAML.dump(currentConfig, {
      lineWidth: -1,
      noRefs: true,
      quotingType: '"',
      forceQuotes: true,
    })
    logger.info(`[saveChannelConfig] YAML string length: ${yamlStr.length}`)
    await writeFile(configFile, yamlStr, 'utf-8')
    logger.info(`[saveChannelConfig] config.yaml written successfully`)

    // Restart gateway to apply changes
    await restartGateway()
  } catch (err) {
    logger.error(`[saveChannelConfig] Error: ${err}`)
    throw err
  }
}

// Hermes Channels routes
mcpRoutes.get('/api/hermes/channels/configured', async ctx => {
  try {
    // Aggregate configured channels from ALL profiles
    const allConfigs = getAllProfileConfigs()
    const allChannels = new Set<string>()
    for (const { path } of allConfigs) {
      try {
        const raw = await readFile(path, 'utf-8')
        const config = (YAML.load(raw) as Record<string, any>) || {}
        const platforms = config.platforms || {}
        for (const [channelId, p] of Object.entries(platforms)) {
          if (p && (Object.keys(p).length > 0 || (p as any).extra || (p as any).enabled)) {
            allChannels.add(channelId)
          }
        }
      } catch { /* skip profiles without config.yaml */ }
    }
    ctx.body = { success: true, channels: Array.from(allChannels).sort() }
  } catch {
    ctx.body = { success: false, channels: [] }
  }
})

mcpRoutes.get('/api/hermes/channels/:channelType/config', async ctx => {
  try {
    const { channelType } = ctx.params
    const config = await readChannelConfig(channelType)
    ctx.body = { config }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

mcpRoutes.put('/api/hermes/channels/:channelType/config', async ctx => {
  try {
    const { channelType } = ctx.params
    const config = ctx.request.body as Record<string, any>
    await saveChannelConfig(channelType, config)
    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})

mcpRoutes.delete('/api/hermes/channels/:channelType/config', async ctx => {
  try {
    const { channelType } = ctx.params
    // Read config and remove platform section
    const configFile = getActiveConfigPath()
    const raw = await readFile(configFile, 'utf-8')
    const currentConfig = (YAML.load(raw) as Record<string, any>) || {}

    if (currentConfig.platforms?.[channelType]) {
      delete currentConfig.platforms[channelType]
      if (Object.keys(currentConfig.platforms).length === 0) {
        delete currentConfig.platforms
      }

      await copyFile(configFile, configFile + '.bak')
      const yamlStr = YAML.dump(currentConfig, {
        lineWidth: -1,
        noRefs: true,
        quotingType: '"',
        forceQuotes: true,
      })
      await writeFile(configFile, yamlStr, 'utf-8')
      await restartGateway()
    }

    ctx.body = { ok: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
})