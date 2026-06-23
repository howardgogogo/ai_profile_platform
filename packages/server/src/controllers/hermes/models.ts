import { readFile } from 'fs/promises'
import { existsSync, readFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { getActiveEnvPath, getActiveAuthPath, getAllProfileConfigs, getProfileDir } from '../../services/hermes/hermes-profile'
import { readConfigYaml, writeConfigYaml, readGlobalConfigYaml, writeGlobalConfigYaml, fetchProviderModels, buildModelGroups, PROVIDER_ENV_MAP, syncCustomProvidersToProfiles } from '../../services/config-helpers'
import { buildProviderModelMap, PROVIDER_PRESETS } from '../../shared/providers'
import { getCopilotModelsDetailed, resolveCopilotOAuthToken, type CopilotModelMeta } from '../../services/hermes/copilot-models'
import { readAppConfig } from '../../services/app-config'
import YAML from 'js-yaml'

const PROVIDER_MODEL_CATALOG = buildProviderModelMap()

// Read profile's config.yaml
function readProfileConfig(profileName: string): Record<string, any> {
  const configPath = join(getProfileDir(profileName.toLowerCase()), 'config.yaml')
  if (!existsSync(configPath)) return {}
  try {
    const raw = readFileSync(configPath, 'utf-8')
    return (YAML.load(raw) as Record<string, any>) || {}
  } catch { return {} }
}

// Get profile models from all employee profiles
function getProfileModels(): Array<{ name: string; provider: string; model: string }> {
  const profiles: Array<{ name: string; provider: string; model: string }> = []
  const configs = getAllProfileConfigs()
  for (const { name, path } of configs) {
    if (name === 'xiaoya') continue // Skip default xiaoya profile
    try {
      const config = readProfileConfig(name)
      if (config.model && typeof config.model === 'object') {
        const model = config.model as Record<string, any>
        if (model.default) {
          profiles.push({
            name,
            provider: model.provider || '',
            model: model.default,
          })
        }
      }
    } catch { /* skip invalid profiles */ }
  }
  return profiles
}

async function isCopilotAuthorized(envContent: string): Promise<boolean> {
  return !!(await resolveCopilotOAuthToken(envContent))
}

export async function getAvailable(ctx: any) {
  try {
    const config = await readConfigYaml()
    const modelSection = config.model
    let currentDefault = ''
    let currentDefaultProvider = ''
    if (typeof modelSection === 'object' && modelSection !== null) {
      currentDefault = String(modelSection.default || '').trim()
      currentDefaultProvider = String(modelSection.provider || '').trim()
      if (currentDefaultProvider === 'custom' && currentDefault) {
        const cps = Array.isArray(config.custom_providers) ? config.custom_providers as any[] : []
        const match = cps.find(
          (cp: any) => cp.base_url?.replace(/\/+$/, '') === String(modelSection.base_url || '').replace(/\/+$/, '')
            && cp.model === currentDefault,
        )
        if (match) {
          currentDefaultProvider = 'custom:' + match.name.trim().toLowerCase().replace(/ /g, '-')
        }
      }
    } else if (typeof modelSection === 'string') {
      currentDefault = modelSection.trim()
    }

    const groups: Array<{ provider: string; label: string; base_url: string; models: string[]; api_key: string; model_meta?: Record<string, { preview?: boolean; disabled?: boolean }> }> = []
    const seenProviders = new Set<string>()

    let envContent = ''
    try { envContent = await readFile(getActiveEnvPath(), 'utf-8') } catch { }

    const envHasValue = (key: string): boolean => {
      if (!key) return false
      const match = envContent.match(new RegExp('^' + key + '\\s*=\\s*(.+)', 'm'))
      return !!match && match[1].trim() !== '' && !match[1].trim().startsWith('#')
    }
    const envGetValue = (key: string): string => {
      if (!key) return ''
      const match = envContent.match(new RegExp('^' + key + '\\s*=\\s*(.+)', 'm'))
      return match?.[1]?.trim() || ''
    }
    const addGroup = (provider: string, label: string, base_url: string, models: string[], api_key: string, model_meta?: Record<string, { preview?: boolean; disabled?: boolean }>) => {
      if (seenProviders.has(provider)) return
      seenProviders.add(provider)
      groups.push({ provider, label, base_url, models: [...models], api_key, ...(model_meta ? { model_meta } : {}) })
    }

    const isOAuthAuthorized = (providerKey: string): boolean => {
      try {
        const authPath = getActiveAuthPath()
        if (!existsSync(authPath)) return false
        const auth = JSON.parse(readFileSync(authPath, 'utf-8'))
        const provider = auth.providers?.[providerKey]
        if (!provider) return false
        return !!(
          provider.tokens?.access_token ||
          provider.access_token
        )
      } catch { return false }
    }

    let copilotLiveModels: CopilotModelMeta[] | null = null
    const getCopilotLive = async (): Promise<CopilotModelMeta[]> => {
      if (copilotLiveModels !== null) return copilotLiveModels
      try { copilotLiveModels = await getCopilotModelsDetailed(envContent) }
      catch { copilotLiveModels = [] }
      return copilotLiveModels
    }

    const appConfig = await readAppConfig()
    const copilotEnabled = appConfig.copilotEnabled === true

    if (!copilotEnabled && currentDefaultProvider.toLowerCase() === 'copilot') {
      currentDefault = ''
      currentDefaultProvider = ''
    }

    for (const [providerKey, envMapping] of Object.entries(PROVIDER_ENV_MAP)) {
      if (envMapping.api_key_env && !envHasValue(envMapping.api_key_env)) continue
      if (!envMapping.api_key_env) {
        if (providerKey === 'copilot') {
          if (!copilotEnabled) continue
          if (!(await isCopilotAuthorized(envContent))) continue
        } else if (!isOAuthAuthorized(providerKey)) {
          continue
        }
      }
      const preset = PROVIDER_PRESETS.find((p: any) => p.value === providerKey)
      const label = preset?.label || providerKey.replace(/^custom:/, '')
      let baseUrl = preset?.base_url || ''
      if (envMapping.base_url_env && envHasValue(envMapping.base_url_env)) {
        baseUrl = envGetValue(envMapping.base_url_env) || baseUrl
      }
      const catalogModels = PROVIDER_MODEL_CATALOG[providerKey]
      let modelsList: string[] = catalogModels && catalogModels.length > 0 ? [...catalogModels] : []
      let modelMeta: Record<string, { preview?: boolean; disabled?: boolean }> | undefined
      if (providerKey === 'copilot') {
        const live = await getCopilotLive()
        if (live.length > 0) {
          modelsList = live.map((m) => m.id)
          modelMeta = {}
          for (const m of live) {
            if (m.preview || m.disabled) {
              modelMeta[m.id] = {
                ...(m.preview ? { preview: true } : {}),
                ...(m.disabled ? { disabled: true } : {}),
              }
            }
          }
          if (Object.keys(modelMeta).length === 0) modelMeta = undefined
        }
      } else if (providerKey === 'openrouter' || providerKey === 'cliproxyapi') {
        if (envMapping.api_key_env) {
          const apiKey = envGetValue(envMapping.api_key_env)
          if (apiKey) {
            try {
              const fetched = await fetchProviderModels(baseUrl, apiKey, providerKey === 'openrouter')
              if (fetched.length > 0) modelsList = fetched
            } catch { /* ignore */ }
          }
        }
      }
      if (modelsList.length > 0) {
        const apiKey = envMapping.api_key_env ? envGetValue(envMapping.api_key_env) : ''
        addGroup(providerKey, label, baseUrl, modelsList, apiKey, modelMeta)
      }
    }

    const customProviders = Array.isArray(config.custom_providers)
      ? config.custom_providers as Array<{ name: string; base_url: string; model: string; api_key?: string }>
      : []

    const customFetches = await Promise.allSettled(
      customProviders.map(async cp => {
        if (!cp.base_url) return null
        const providerKey = 'custom:' + cp.name.trim().toLowerCase().replace(/ /g, '-')
        const baseUrl = cp.base_url.replace(/\/+$/, '')
        const bareKey = cp.name.trim().toLowerCase().replace(/ /g, '-')
        const builtinPreset = PROVIDER_PRESETS.find(p => p.value === bareKey)
        let models = builtinPreset?.models?.length ? [...builtinPreset.models] : [cp.model]
        if (cp.api_key) {
          try { const fetched = await fetchProviderModels(baseUrl, cp.api_key); if (fetched.length > 0) models = [...new Set([cp.model, ...fetched])] } catch { }
        }
        const label = builtinPreset?.label || cp.name
        const presetBaseUrl = builtinPreset?.base_url || ''
        return { providerKey, label, base_url: presetBaseUrl || baseUrl, models, api_key: cp.api_key || '' }
      }),
    )

    for (const result of customFetches) {
      if (result.status === 'fulfilled' && result.value) {
        const { providerKey, label, base_url, models, api_key: cpApiKey } = result.value
        addGroup(providerKey, label, base_url, models, cpApiKey)
      }
    }

    for (const g of groups) { g.models = Array.from(new Set(g.models)) }

    const liveCopilotModels = copilotEnabled ? await getCopilotLive() : []
    const liveCopilotIds = liveCopilotModels.map((m) => m.id)

    const allProvidersBase = PROVIDER_PRESETS.map((p: any) => ({
      provider: p.value,
      label: p.label,
      base_url: p.base_url,
      models: p.value === 'copilot' && liveCopilotIds.length > 0 ? liveCopilotIds : p.models,
    }))

    if (groups.length === 0) {
      const fallback = buildModelGroups(config)
      ctx.body = { ...fallback, allProviders: allProvidersBase }
      return
    }

    ctx.body = { default: currentDefault, default_provider: currentDefaultProvider, groups, allProviders: allProvidersBase }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function getConfigModels(ctx: any) {
  try {
    // Model config is GLOBAL (shared by all roles/profiles), not per-profile.
    // Read from ~/.hermes/config.yaml instead of the active profile.
    const config = await readGlobalConfigYaml()
    const { default: defaultModel, groups } = buildModelGroups(config)

    const customProviders = config.custom_providers || []
    const providers: Record<string, any> = {}
    for (const cp of customProviders) {
      if (cp && cp.name) {
        // Convert singular model + api fields to the array/object shape the frontend expects
        const models: { id: string; name: string }[] = []
        if (cp.model) {
          models.push({ id: cp.model, name: cp.model })
        }
        providers['custom:' + cp.name] = {
          ...cp,
          models,
          // Also expose singular fields in camelCase for the edit form
          baseUrl: cp.base_url,
          apiKey: cp.api_key,
        }
      }
    }

    // Build builtin providers info: base_url from env/PROVIDER_PRESETS, api_key masked
    // Used by the client to echo config in the edit form for builtin providers.
    // Env is read from the GLOBAL ~/.hermes/.env (model config is shared by all
    // roles/profiles, so per-profile env is not the right place for these keys).
    const parseEnvFile = (content: string): Record<string, string> => {
      const result: Record<string, string> = {}
      for (const line of content.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) continue
        const cleaned = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed
        const eqIdx = cleaned.indexOf('=')
        if (eqIdx === -1) continue
        const key = cleaned.slice(0, eqIdx).trim()
        let val = cleaned.slice(eqIdx + 1).trim()
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1)
        }
        if (val) result[key] = val
      }
      return result
    }
    const hermesBase = process.env.HERMES_HOME || join(homedir(), '.hermes')
    const mergedEnv: Record<string, string> = {}
    try { Object.assign(mergedEnv, parseEnvFile(await readFile(join(hermesBase, '.env'), 'utf-8'))) } catch { /* global env may not exist */ }

    const builtinProviders: Record<string, any> = {}
    for (const [providerKey, envMapping] of Object.entries(PROVIDER_ENV_MAP)) {
      const apiKey = envMapping.api_key_env ? mergedEnv[envMapping.api_key_env] || '' : ''
      const baseUrlEnv = envMapping.base_url_env ? mergedEnv[envMapping.base_url_env] || '' : ''
      const preset = PROVIDER_PRESETS.find((p: any) => p.value === providerKey)
      const defaultBaseUrl = preset?.base_url || ''
      const baseUrl = baseUrlEnv || defaultBaseUrl
      const catalogModels = PROVIDER_MODEL_CATALOG[providerKey] || []
      if (baseUrl) {
        builtinProviders[providerKey] = {
          base_url: baseUrl,
          api_key: apiKey ? '****' : undefined,
          api_key_env: envMapping.api_key_env || undefined,
          base_url_env: envMapping.base_url_env || undefined,
          models: catalogModels.map((m: string) => ({ id: m, name: m })),
          label: preset?.label,
        }
      }
    }

    const profileModels = getProfileModels()

    // Flatten models from groups
    let models = groups.flatMap((g: any) => (g.models || []).map((m: any) => ({
      id: m.id,
      name: m.label || m.id,
      provider: g.provider,
    })))

    // If no custom providers configured, include PROVIDER_PRESETS as available options
    if (models.length === 0) {
      const allModels: { id: string; name: string; provider: string }[] = []
      for (const [providerKey, modelList] of Object.entries(PROVIDER_MODEL_CATALOG)) {
        if (modelList.length > 0) {
          allModels.push(...modelList.map(m => ({
            id: m,
            name: m,
            provider: providerKey,
          })))
        }
      }
      models = allModels
    }

    if (defaultModel && !models.some((model: any) => model.id === defaultModel)) {
      const modelSection = typeof config.model === 'object' && config.model !== null ? config.model : {}
      const configuredProvider = String(modelSection.provider || '').trim()
      const configuredProviderPreset = PROVIDER_PRESETS.find(p =>
        p.value === configuredProvider || p.label === configuredProvider,
      )
      const modelProviderPreset = PROVIDER_PRESETS.find(p => p.models.includes(defaultModel))
      const resolvedProvider = configuredProviderPreset?.value || modelProviderPreset?.value || configuredProvider || 'default'

      models = [
        ...models,
        {
          id: defaultModel,
          name: defaultModel,
          provider: resolvedProvider,
        },
      ]
    }

    ctx.body = {
      models,
      configured_providers: providers,
      builtin_providers: builtinProviders,
      default_model: defaultModel,
      profile_models: profileModels,
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function setConfigModel(ctx: any) {
  const body = ctx.request.body as { default?: string; provider?: string; providers?: Record<string, any> }
  const { default: defaultModel, provider: reqProvider, providers } = body

  try {
    // Model config is GLOBAL — read/write ~/.hermes/config.yaml, not the active profile.
    // Each role (profile) reads from this global config, so no per-profile sync needed.
    const config = await readGlobalConfigYaml()

    if (defaultModel !== undefined) {
      if (typeof config.model !== 'object' || config.model === null) { config.model = {} }
      config.model.default = defaultModel
      if (reqProvider) { config.model.provider = reqProvider }
    }

    if (providers && typeof providers === 'object') {
      if (!Array.isArray(config.custom_providers)) { config.custom_providers = [] }
      const validNames = new Set<string>()
      for (const poolKey of Object.keys(providers)) {
        if (poolKey in PROVIDER_ENV_MAP) continue
        const cleanKey = poolKey.startsWith('custom:') ? poolKey.slice('custom:'.length) : poolKey
        validNames.add(cleanKey.trim().toLowerCase().replace(/ /g, '-'))
      }
      // The client always sends the full set of custom providers it wants to
      // keep (with deleted entries already removed), so an empty payload
      // correctly means "delete all custom providers". Filtering unconditionally
      // is the only way the last-remaining custom provider can be removed.
      config.custom_providers = (config.custom_providers as any[]).filter(
        (cp: any) => cp?.name && validNames.has(cp.name.trim().toLowerCase().replace(/ /g, '-'))
      )
      for (const [poolKey, providerData] of Object.entries(providers)) {
        const p = providerData as any
        if (!p) continue
        const isBuiltin = poolKey in PROVIDER_ENV_MAP
        if (isBuiltin) continue

        // poolKey is the provider name (e.g. "deepseek"), not p.name
        const cleanKey = poolKey.startsWith('custom:') ? poolKey.slice('custom:'.length) : poolKey
        const nameKey = cleanKey.trim().toLowerCase().replace(/ /g, '-')
        const existing = (config.custom_providers as any[]).find(
          (e: any) => e.name.trim().toLowerCase().replace(/ /g, '-') === nameKey
        )
        if (existing) {
          // Update existing — map camelCase from frontend to snake_case in config
          if (p.baseUrl !== undefined) existing.base_url = p.baseUrl || undefined
          if (p.apiKey !== undefined) existing.api_key = p.apiKey || undefined
          if (p.api !== undefined) existing.api = p.api
          if (p.models && Array.isArray(p.models) && p.models.length > 0) {
            existing.model = p.models[0].id?.trim() || existing.model
          }
        } else {
          // Create new provider
          config.custom_providers.push({
            name: nameKey,
            base_url: p.baseUrl?.trim() || undefined,
            api_key: p.apiKey?.trim() || undefined,
            api: p.api || undefined,
            model: (p.models && Array.isArray(p.models) && p.models[0]?.id?.trim()) || undefined,
          })
        }
      }
    }

    await writeGlobalConfigYaml(config)

    // Sync custom_providers to all profile configs so roles don't use stale data
    syncCustomProvidersToProfiles(config).catch(err =>
      console.error('[models] Failed to sync custom_providers to profiles:', err.message),
    )

    ctx.body = { success: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function getModelContext(ctx: any) {
  ctx.body = { data: null }
}

// GET /api/employee/models/options
// Returns available model options grouped by API type, from PROVIDER_PRESETS.
// Used by the frontend AIModels dropdown when editing a custom provider.
export async function getModelOptions(ctx: any) {
  // Map API type → list of PROVIDER_PRESETS values that use that API
  const API_TYPE_PROVIDERS: Record<string, string[]> = {
    'anthropic-messages': ['anthropic'],
    'google-generative-ai': ['gemini'],
    // openai-completions: all OpenAI-API-compatible providers
    'openai-completions': [
      'deepseek', 'moonshot', 'alibaba', 'minimax', 'minimax-cn',
      'kilocode', 'ai-gateway', 'opencode-zen', 'opencode-go',
      'longcat', 'stepfun', 'arcee', 'nous', 'huggingface',
    ],
    'ollama': [],
  }

  const options: Record<string, { id: string; name: string; label: string }[]> = {}

  for (const [apiType, providerValues] of Object.entries(API_TYPE_PROVIDERS)) {
    const seen = new Set<string>()
    const models: { id: string; name: string; label: string }[] = []
    for (const pv of providerValues) {
      const preset = PROVIDER_PRESETS.find((p: any) => p.value === pv)
      if (preset?.models) {
        for (const modelId of preset.models) {
          if (!seen.has(modelId)) {
            seen.add(modelId)
            models.push({ id: modelId, name: modelId, label: `${preset.label}: ${modelId}` })
          }
        }
      }
    }
    options[apiType] = models
  }

  ctx.body = options
}

export async function updateModelContext(ctx: any) {
  ctx.body = { success: true }
}