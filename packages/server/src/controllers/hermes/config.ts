import { readFile, writeFile, copyFile } from 'fs/promises'
import YAML from 'js-yaml'
import { restartGateway } from '../../services/hermes/hermes-cli'
import { getActiveConfigPath, getActiveEnvPath, getGlobalConfigPath } from '../../services/hermes/hermes-profile'
import { saveEnvValue } from '../../services/config-helpers'

const PLATFORM_SECTIONS = new Set([
  'telegram', 'discord', 'slack', 'whatsapp', 'matrix',
  'weixin', 'wecom', 'feishu', 'dingtalk',
  'approvals',
])

// Sections that are global (shared by all profiles)
const GLOBAL_SECTIONS = new Set([
  'context', 'sensitive', 'networkBlacklist',
  'session_reset', 'realtime_monitor',
])

const configPath = () => getActiveConfigPath()
const globalConfigPath = () => getGlobalConfigPath()
const envPath = () => getActiveEnvPath()

const envPlatformMap: Record<string, [string, string]> = {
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

const platformEnvMap: Record<string, Record<string, string>> = {}
for (const [envVar, [platform, cfgPath]] of Object.entries(envPlatformMap)) {
  if (!platformEnvMap[platform]) platformEnvMap[platform] = {}
  platformEnvMap[platform][cfgPath] = envVar
}

function parseEnv(raw: string): Record<string, string> {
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

function setNested(obj: Record<string, any>, path: string, value: any) {
  const parts = path.split('.')
  let cur = obj
  for (let i = 0; i < parts.length - 1; i++) { if (!cur[parts[i]]) cur[parts[i]] = {}; cur = cur[parts[i]] }
  cur[parts[parts.length - 1]] = value
}

function deepMerge(target: Record<string, any>, source: Record<string, any>): Record<string, any> {
  for (const key of Object.keys(source)) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key]) &&
        target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
      target[key] = deepMerge(target[key], source[key])
    } else {
      target[key] = source[key]
    }
  }
  return target
}

async function readEnvPlatforms(): Promise<Record<string, any>> {
  try {
    const raw = await readFile(envPath(), 'utf-8')
    const env = parseEnv(raw)
    const platforms: Record<string, any> = {}
    for (const [envKey, [platform, cfgPath]] of Object.entries(envPlatformMap)) {
      const val = env[envKey]
      if (val === undefined || val === '') continue
      if (!platforms[platform]) platforms[platform] = {}
      let finalVal: any = val
      if (cfgPath === 'enabled') finalVal = val === 'true'
      setNested(platforms[platform], cfgPath, finalVal)
    }
    return platforms
  } catch { return {} }
}

async function readConfig(): Promise<Record<string, any>> {
  const raw = await readFile(configPath(), 'utf-8')
  return (YAML.load(raw) as Record<string, any>) || {}
}

async function readGlobalConfig(): Promise<Record<string, any>> {
  const raw = await readFile(globalConfigPath(), 'utf-8')
  return (YAML.load(raw) as Record<string, any>) || {}
}

async function writeConfig(data: Record<string, any>): Promise<void> {
  const cp = configPath()
  await copyFile(cp, cp + '.bak')
  const yamlStr = YAML.dump(data, {
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
    forceQuotes: true, // Force quotes on all string values
  })
  await writeFile(cp, yamlStr, 'utf-8')
}

async function writeGlobalConfig(data: Record<string, any>): Promise<void> {
  const cp = globalConfigPath()
  await copyFile(cp, cp + '.bak')
  const yamlStr = YAML.dump(data, {
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
    forceQuotes: true,
  })
  await writeFile(cp, yamlStr, 'utf-8')
}

function resolveConfigPath(section: string): { read: () => Promise<Record<string, any>>; write: (data: Record<string, any>) => Promise<void> } {
  if (GLOBAL_SECTIONS.has(section)) {
    return { read: readGlobalConfig, write: writeGlobalConfig }
  }
  return { read: readConfig, write: writeConfig }
}

export async function getConfig(ctx: any) {
  try {
    const { section, sections } = ctx.query

    if (section) {
      // Single section: use global for global sections
      if (GLOBAL_SECTIONS.has(section as string)) {
        const config = await readGlobalConfig()
        ctx.body = { [section as string]: config[section as string] || {} }
      } else {
        const config = await readConfig()
        ctx.body = { [section as string]: config[section as string] || {} }
      }
      return
    }

    if (sections) {
      const keys = (sections as string).split(',')
      const result: Record<string, any> = {}
      // For global sections, read from global config; otherwise from active profile
      const globalKeys: string[] = []
      const profileKeys: string[] = []
      for (const key of keys) {
        const k = key.trim()
        if (GLOBAL_SECTIONS.has(k)) globalKeys.push(k)
        else profileKeys.push(k)
      }
      if (globalKeys.length > 0) {
        const globalConfig = await readGlobalConfig()
        for (const k of globalKeys) { result[k] = globalConfig[k] || {} }
      }
      if (profileKeys.length > 0) {
        const profileConfig = await readConfig()
        for (const k of profileKeys) { result[k] = profileConfig[k] || {} }
      }
      ctx.body = result
      return
    }

    // No section specified: merge both global and profile configs
    const [globalConfig, profileConfig] = await Promise.all([readGlobalConfig(), readConfig()])
    ctx.body = { ...globalConfig, ...profileConfig }
  } catch (err: any) {
    ctx.status = 500; ctx.body = { error: err.message }
  }
}

export async function updateConfig(ctx: any) {
  const { section, values } = ctx.request.body as { section: string; values: Record<string, any> }
  if (!section || !values) {
    ctx.status = 400; ctx.body = { error: 'Missing section or values' }; return
  }
  try {
    const resolver = resolveConfigPath(section)
    const config = await resolver.read()
    if (section === 'session_reset' || section === 'realtime_monitor') {
      // Handle these as top-level replacements (avoids deepMerge issues with 0 values)
      Object.assign(config, { [section]: values })
    } else {
      config[section] = deepMerge(config[section] || {}, values)
    }
    await resolver.write(config)
    // Clear sensitive config cache when sensitive section is updated
    if (section === 'sensitive') {
      const { clearSensitiveConfigCache } = await import('../../services/hermes/sensitive-config')
      clearSensitiveConfigCache()
    }
    if (PLATFORM_SECTIONS.has(section)) { await restartGateway() }
    ctx.body = { success: true }
  } catch (err: any) {
    ctx.status = 500; ctx.body = { error: err.message }
  }
}

export async function updateCredentials(ctx: any) {
  const { platform, values } = ctx.request.body as { platform: string; values: Record<string, any> }
  if (!platform || !values) {
    ctx.status = 400; ctx.body = { error: 'Missing platform or values' }; return
  }
  try {
    const envMap = platformEnvMap[platform]
    if (!envMap) {
      ctx.status = 400; ctx.body = { error: `Unknown platform: ${platform}` }; return
    }
    const config = await readConfig()
    let configChanged = false
    const flatValues: Record<string, any> = {}
    for (const [key, val] of Object.entries(values)) {
      if (key === 'extra' && val && typeof val === 'object') {
        for (const [subKey, subVal] of Object.entries(val as Record<string, any>)) { flatValues[`extra.${subKey}`] = subVal }
      } else { flatValues[key] = val }
    }
    for (const [cfgPath, val] of Object.entries(flatValues)) {
      const envVar = envMap[cfgPath]
      if (val === undefined || val === null || val === '') {
        // 删除值：先处理 env，再处理 config
        if (envVar) {
          await saveEnvValue(envVar, '')
        }
        const parts = cfgPath.split('.')
        let obj: any = config.platforms?.[platform]
        if (obj) {
          if (parts.length === 1) { delete obj[parts[0]] }
          else {
            let cur = obj
            for (let i = 0; i < parts.length - 1; i++) { if (!cur[parts[i]]) break; cur = cur[parts[i]] }
            delete cur[parts[parts.length - 1]]
            if (obj.extra && Object.keys(obj.extra).length === 0) delete obj.extra
          }
          if (Object.keys(obj).length === 0) { if (!config.platforms) config.platforms = {}; delete config.platforms[platform] }
          configChanged = true
        }
      } else {
        // 设置值：更新 env（如果有映射），同时始终更新 config.yaml
        if (envVar) {
          await saveEnvValue(envVar, String(val))
        }
        // 直接写入 config.yaml（处理不在 envMap 中的字段）
        if (!config.platforms) config.platforms = {}
        if (!config.platforms[platform]) config.platforms[platform] = {}
        const parts = cfgPath.split('.')
        let cur: any = config.platforms[platform]
        for (let i = 0; i < parts.length - 1; i++) {
          if (!cur[parts[i]]) cur[parts[i]] = {}
          cur = cur[parts[i]]
        }
        cur[parts[parts.length - 1]] = val
        configChanged = true
      }
    }
    if (configChanged) { await writeConfig(config) }
    await restartGateway()
    ctx.body = { success: true }
  } catch (err: any) {
    ctx.status = 500; ctx.body = { error: err.message }
  }
}