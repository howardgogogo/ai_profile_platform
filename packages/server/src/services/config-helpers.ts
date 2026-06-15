import { readFile, writeFile, copyFile, chmod } from 'fs/promises'
import { readdir, stat } from 'fs/promises'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import YAML from 'js-yaml'
import { getActiveProfileDir, getActiveConfigPath, getActiveEnvPath, getActiveAuthPath, getProfileEnvPath, getGlobalConfigPath, getHermesBase, getAllProfileConfigs, getProfileDir } from './hermes/hermes-profile'
import { logger } from './logger'

// --- Provider env var mapping (from hermes providers.py HERMES_OVERLAYS + config.py) ---
export const PROVIDER_ENV_MAP: Record<string, { api_key_env: string; base_url_env: string }> = {
  openrouter: { api_key_env: 'OPENROUTER_API_KEY', base_url_env: '' },
  'glm-coding-plan': { api_key_env: '', base_url_env: '' },
  zai: { api_key_env: 'GLM_API_KEY', base_url_env: '' },
  'kimi-coding-cn': { api_key_env: 'KIMI_CN_API_KEY', base_url_env: '' },
  moonshot: { api_key_env: 'MOONSHOT_API_KEY', base_url_env: '' },
  minimax: { api_key_env: 'MINIMAX_API_KEY', base_url_env: '' },
  'minimax-cn': { api_key_env: 'MINIMAX_CN_API_KEY', base_url_env: '' },
  deepseek: { api_key_env: 'DEEPSEEK_API_KEY', base_url_env: '' },
  alibaba: { api_key_env: 'DASHSCOPE_API_KEY', base_url_env: '' },
  'alibaba-coding-plan': { api_key_env: 'ALIBABA_CODING_PLAN_API_KEY', base_url_env: 'ALIBABA_CODING_PLAN_BASE_URL' },
  anthropic: { api_key_env: 'ANTHROPIC_API_KEY', base_url_env: '' },
  xai: { api_key_env: 'XAI_API_KEY', base_url_env: '' },
  xiaomi: { api_key_env: 'XIAOMI_API_KEY', base_url_env: '' },
  'xiaomi-token-plan': { api_key_env: '', base_url_env: '' },
  gemini: { api_key_env: 'GEMINI_API_KEY', base_url_env: '' },
  kilocode: { api_key_env: 'KILO_API_KEY', base_url_env: '' },
  'ai-gateway': { api_key_env: 'AI_GATEWAY_API_KEY', base_url_env: '' },
  cliproxyapi: { api_key_env: '', base_url_env: '' },
  'opencode-zen': { api_key_env: 'OPENCODE_API_KEY', base_url_env: '' },
  'opencode-go': { api_key_env: 'OPENCODE_API_KEY', base_url_env: '' },
  huggingface: { api_key_env: 'HF_TOKEN', base_url_env: '' },
  arcee: { api_key_env: 'ARCEE_API_KEY', base_url_env: '' },
  stepfun: { api_key_env: 'STEPFUN_API_KEY', base_url_env: '' },
  nous: { api_key_env: '', base_url_env: '' },
  'openai-codex': { api_key_env: '', base_url_env: '' },
  copilot: { api_key_env: '', base_url_env: '' },
  longcat: { api_key_env: 'LONGCAT_API_KEY', base_url_env: 'LONGCAT_BASE_URL' },
}

// --- Types ---

export type SkillSource = 'builtin' | 'hub' | 'local'

export interface SkillInfo {
  name: string
  description: string
  enabled: boolean
  source?: SkillSource
}

export interface SkillCategory {
  name: string
  description: string
  skills: SkillInfo[]
}

export interface ModelInfo {
  id: string
  label: string
}

export interface ModelGroup {
  provider: string
  models: ModelInfo[]
}

// --- Config YAML helpers ---

const configPath = () => getActiveConfigPath()

export async function readConfigYaml(): Promise<Record<string, any>> {
  const raw = await safeReadFile(configPath())
  if (!raw) return {}
  return (YAML.load(raw) as Record<string, any>) || {}
}

export async function writeConfigYaml(config: Record<string, any>): Promise<void> {
  const cp = configPath()
  await copyFile(cp, cp + '.bak')
  const yamlStr = YAML.dump(config, {
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
  })
  await writeFile(cp, yamlStr, 'utf-8')
}

// Global config (~/.hermes/config.yaml) — used for shared config like model providers
// that all profiles/roles consume. Distinct from readConfigYaml which targets the
// active profile's config.
export async function readGlobalConfigYaml(): Promise<Record<string, any>> {
  const cp = getGlobalConfigPath()
  try {
    const raw = await readFile(cp, 'utf-8')
    return (YAML.load(raw) as Record<string, any>) || {}
  } catch {
    return {}
  }
}

export async function writeGlobalConfigYaml(config: Record<string, any>): Promise<void> {
  const cp = getGlobalConfigPath()
  try {
    await copyFile(cp, cp + '.bak')
  } catch { /* backup may fail if file doesn't exist */ }
  const yamlStr = YAML.dump(config, {
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
  })
  await writeFile(cp, yamlStr, 'utf-8')
}

// --- .env helpers ---

export async function saveEnvValue(key: string, value: string): Promise<void> {
  const envPath = getActiveEnvPath()
  let raw: string
  try {
    raw = await readFile(envPath, 'utf-8')
  } catch {
    raw = ''
  }
  const remove = !value
  const lines = raw.split('\n')
  let found = false
  const result: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('#') && trimmed.startsWith(`# ${key}=`)) {
      if (!remove) result.push(`${key}=${value}`)
      found = true
    } else {
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx !== -1 && trimmed.slice(0, eqIdx).trim() === key) {
        if (!remove) result.push(`${key}=${value}`)
        found = true
      } else {
        result.push(line)
      }
    }
  }
  if (!found && !remove) {
    result.push(`${key}=${value}`)
  }
  let output = result.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '') + '\n'
  await writeFile(envPath, output, 'utf-8')
  try { await chmod(envPath, 0o600) } catch { /* ignore */ }
}

/**
 * Save an environment variable for a specific profile (per-employee channel config).
 */
export async function saveProfileEnvValue(profileName: string, key: string, value: string): Promise<void> {
  const envPath = getProfileEnvPath(profileName)
  let raw: string
  try {
    raw = await readFile(envPath, 'utf-8')
  } catch {
    raw = ''
  }
  const remove = !value
  const lines = raw.split('\n')
  let found = false
  const result: string[] = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('#') && trimmed.startsWith(`# ${key}=`)) {
      if (!remove) result.push(`${key}=${value}`)
      found = true
    } else {
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx !== -1 && trimmed.slice(0, eqIdx).trim() === key) {
        if (!remove) result.push(`${key}=${value}`)
        found = true
      } else {
        result.push(line)
      }
    }
  }
  if (!found && !remove) {
    result.push(`${key}=${value}`)
  }
  let output = result.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '') + '\n'
  await writeFile(envPath, output, 'utf-8')
  try { await chmod(envPath, 0o600) } catch { /* ignore */ }
}

// --- File helpers ---

export async function safeReadFile(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, 'utf-8')
  } catch {
    return null
  }
}

export async function safeStat(filePath: string): Promise<{ mtime: number } | null> {
  try {
    const s = await stat(filePath)
    return { mtime: Math.round(s.mtimeMs) }
  } catch {
    return null
  }
}

// --- Skill helpers ---

export function extractDescription(content: string): string {
  const lines = content.split('\n')
  let inFrontmatter = false
  let bodyStarted = false

  for (const line of lines) {
    if (!bodyStarted && line.trim() === '---') {
      if (!inFrontmatter) {
        inFrontmatter = true
        continue
      } else {
        inFrontmatter = false
        bodyStarted = true
        continue
      }
    }
    if (inFrontmatter) continue
    if (line.trim() === '') continue
    if (line.startsWith('#')) continue
    return line.trim().slice(0, 80)
  }
  return ''
}

export async function listFilesRecursive(dir: string, prefix: string): Promise<{ path: string; name: string }[]> {
  const result: { path: string; name: string }[] = []
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return result
  }
  for (const entry of entries) {
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      result.push(...await listFilesRecursive(join(dir, entry.name), relPath))
    } else {
      result.push({ path: relPath, name: entry.name })
    }
  }
  return result
}

// --- Provider model helpers ---

export async function fetchProviderModels(baseUrl: string, apiKey: string, freeOnly = false): Promise<string[]> {
  const base = baseUrl.replace(/\/+$/, '')
  const modelsUrl = /\/v\d+\/?$/.test(base) ? `${base}/models` : `${base}/v1/models`
  try {
    const res = await fetch(modelsUrl, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) {
      logger.warn('available-models %s returned %d', modelsUrl, res.status)
      return []
    }
    const data = await res.json() as { data?: Array<{ id: string }> }
    if (!Array.isArray(data.data)) {
      logger.warn('available-models %s returned unexpected format', modelsUrl)
      return []
    }
    let models = data.data.map(m => m.id)
    if (freeOnly) models = models.filter(m => m.endsWith(':free'))
    return models.sort()
  } catch (err: any) {
    logger.error(err, 'available-models %s failed', modelsUrl)
    return []
  }
}

export function buildModelGroups(config: Record<string, any>): { default: string; groups: ModelGroup[] } {
  let defaultModel = ''
  const groups: ModelGroup[] = []

  // 1. Extract current model
  const modelSection = config.model
  if (typeof modelSection === 'object' && modelSection !== null) {
    defaultModel = String(modelSection.default || '').trim()
  } else if (typeof modelSection === 'string') {
    defaultModel = modelSection.trim()
  }

  // 2. Extract custom_providers section — one group per provider so the
  //    `provider` field stays specific (e.g. "custom:minimaxm3.0"). A
  //    generic "Custom" group would lose the dispatch hint the upstream
  //    gateway needs to route the request to the right custom provider.
  const customProviders = config.custom_providers
  if (Array.isArray(customProviders)) {
    for (const entry of customProviders) {
      if (entry && typeof entry === 'object') {
        const cName = String(entry.name || '').trim()
        const cModel = String(entry.model || '').trim()
        if (cName && cModel) {
          const normalized = cName.toLowerCase().replace(/ /g, '-')
          groups.push({
            provider: 'custom:' + normalized,
            models: [{ id: cModel, label: `${cName}: ${cModel}` }],
          })
        }
      }
    }
  }

  return { default: defaultModel, groups }
}

// --- Hermes directory helper ---
//
// getHermesDir() returns the Hermes root directory
// (`~/.hermes/`) and is intended for GLOBAL config lookups
// (global skills, global MCP, global model catalog, etc.).
//
// Per-role state lives under `profiles/{name}/` and should
// be reached via getProfileDir(name). The currently-active
// role's directory (read from `~/.hermes/active_profile`)
// is exposed by getActiveProfileDir().
export const getHermesDir = () => getHermesBase()

/**
 * Sync global custom_providers and model.base_url to all profile configs.
 *
 * When the admin updates model providers via the AI Models page, the changes are
 * written to the global ~/.hermes/config.yaml only. Each profile has its own
 * config.yaml that was snapshotted at creation time — this function pushes the
 * latest global custom_providers and base_url into every profile.
 *
 * Call this after any global model config change (setConfigModel, adapter model PUT).
 */
export async function syncCustomProvidersToProfiles(globalConfig?: Record<string, any>): Promise<void> {
  if (!globalConfig) {
    try { globalConfig = await readGlobalConfigYaml() }
    catch { return }
  }

  const globalProviders = Array.isArray(globalConfig.custom_providers)
    ? globalConfig.custom_providers as any[]
    : []

  const profiles = getAllProfileConfigs()

  for (const { name, path: profileConfigPath } of profiles) {
    // Skip profiles that don't have a dedicated directory (legacy xiaoya at root)
    const profileDir = getProfileDir(name)
    if (profileDir === getHermesBase()) continue

    try {
      const raw = await readFile(profileConfigPath, 'utf-8')
      const config = (YAML.load(raw) as Record<string, any>) || {}

      // Sync custom_providers — use global list as source of truth
      config.custom_providers = globalProviders.map((cp: any) => ({ ...cp }))

      // Sync model.base_url from the matching custom provider
      if (config.model && typeof config.model === 'object') {
        const providerName = String(config.model.provider || '').trim()
        if (providerName.startsWith('custom:')) {
          const bareName = providerName.slice('custom:'.length)
          const matched = globalProviders.find(
            (cp: any) => cp?.name?.trim().toLowerCase().replace(/ /g, '-') === bareName,
          )
          if (matched?.base_url) {
            config.model.base_url = matched.base_url
          }
        }
      }

      // Write back
      const yamlStr = YAML.dump(config, {
        lineWidth: -1,
        noRefs: true,
        quotingType: '"',
      })
      await writeFile(profileConfigPath, yamlStr, 'utf-8')
    } catch (err: any) {
      logger.error(err, 'Failed to sync custom_providers to profile "%s"', name)
    }
  }
}
