import { readFile } from 'fs/promises'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { getActiveEnvPath, getActiveAuthPath, getAllProfileConfigs, getProfileDir } from '../../services/hermes/hermes-profile'
import { readConfigYaml, writeConfigYaml, fetchProviderModels, buildModelGroups, PROVIDER_ENV_MAP } from '../../services/config-helpers'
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
    const config = await readConfigYaml()
    const { default: defaultModel, groups } = buildModelGroups(config)

    const customProviders = config.custom_providers || []
    const providers: Record<string, any> = {}
    for (const cp of customProviders) {
      if (cp && cp.name) {
        providers['custom:' + cp.name] = cp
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
    const config = await readConfigYaml()

    if (defaultModel !== undefined) {
      if (typeof config.model !== 'object' || config.model === null) { config.model = {} }
      config.model.default = defaultModel
      if (reqProvider) { config.model.provider = reqProvider }
    }

    if (providers && typeof providers === 'object') {
      if (!Array.isArray(config.custom_providers)) { config.custom_providers = [] }
      for (const [poolKey, providerData] of Object.entries(providers)) {
        const p = providerData as any
        if (!p) continue
        const isBuiltin = poolKey in PROVIDER_ENV_MAP
        if (isBuiltin) continue

        // poolKey is the provider name (e.g. "deepseek"), not p.name
        const nameKey = 'custom:' + poolKey.trim().toLowerCase().replace(/ /g, '-')
        const existing = (config.custom_providers as any[]).find(e => 'custom:' + e.name === nameKey)
        if (existing) {
          // Update existing — map camelCase from frontend to snake_case in config
          if (p.baseUrl !== undefined) existing.base_url = p.baseUrl || undefined
          if (p.apiKey !== undefined) existing.api_key = p.apiKey || undefined
          if (p.models && Array.isArray(p.models) && p.models.length > 0) {
            existing.model = p.models[0].id?.trim() || existing.model
          }
        } else {
          // Create new provider
          config.custom_providers.push({
            name: poolKey.trim().toLowerCase().replace(/ /g, '-'),
            base_url: p.baseUrl?.trim() || undefined,
            api_key: p.apiKey?.trim() || undefined,
            model: (p.models && Array.isArray(p.models) && p.models[0]?.id?.trim()) || undefined,
          })
        }
      }
    }

    await writeConfigYaml(config)

    // Sync model and custom_providers to all profiles
    const syncModel = config.model ? { ...config.model } : undefined
    const syncCustomProviders = config.custom_providers ? [...config.custom_providers] : undefined
    if (syncModel || syncCustomProviders) {
      const allConfigs = getAllProfileConfigs()
      for (const { path } of allConfigs) {
        try {
          const raw = readFileSync(path, 'utf-8')
          const profileConfig = (YAML.load(raw) as Record<string, any>) || {}

          if (syncModel) {
            profileConfig.model = { ...(profileConfig.model || {}), ...syncModel }
          }
          if (syncCustomProviders) {
            profileConfig.custom_providers = [...syncCustomProviders]
          }

          const yamlStr = YAML.dump(profileConfig, { lineWidth: -1, noRefs: true, quotingType: '"', forceQuotes: true })
          readFileSync(path, 'utf-8') // verify we can read
          // Use writeFileSync to avoid changing readFile to async
          const { writeFileSync: wfs } = require('fs')
          wfs(path, yamlStr, 'utf-8')
        } catch (err) {
          // Skip profiles that fail to update
          console.error(`Failed to sync config to ${path}:`, err)
        }
      }
    }

    ctx.body = { success: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function getModelContext(ctx: any) {
  ctx.body = { data: null }
}

export async function updateModelContext(ctx: any) {
  ctx.body = { success: true }
}