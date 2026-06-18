import { useState, useEffect } from 'react'
import { Loader2, Plus, Trash2, X, Star, Edit2, Key, AlertCircle } from 'lucide-react'
import { listModels, updateModelsConfig } from '../lib/api'
import type { ModelChoice } from '../lib/api'
import ConfirmModal from '../components/ConfirmModal'
import { useToast } from '../components/ToastProvider'

const PROVIDER_CATALOG = [
  { id: 'anthropic', name: 'Anthropic', icon: '🤖', placeholder: 'sk-ant-api03-...', defaultApi: 'anthropic-messages', defaultModel: 'claude-sonnet-4-20250514', requiresApiKey: true, category: 'official', apiKeyUrl: 'https://console.anthropic.com/' },
  { id: 'openai', name: 'OpenAI', icon: '💚', placeholder: 'sk-proj-...', defaultApi: 'openai-completions', defaultModel: 'gpt-4o', requiresApiKey: true, category: 'official', apiKeyUrl: 'https://platform.openai.com/api-keys' },
  { id: 'google', name: 'Google Gemini', icon: '🔷', placeholder: 'AIza...', defaultApi: 'google-generative-ai', defaultModel: 'gemini-2.5-flash', requiresApiKey: true, category: 'official', apiKeyUrl: 'https://aistudio.google.com/app/apikey' },
  { id: 'deepseek', name: 'DeepSeek', icon: '🐋', placeholder: 'sk-...', defaultApi: 'openai-completions', defaultModel: 'deepseek-chat', requiresApiKey: true, category: 'cn' },
  { id: 'moonshot', name: 'Moonshot / Kimi', icon: '🌙', placeholder: 'sk-...', defaultApi: 'openai-completions', defaultModel: 'kimi-k2.5', requiresApiKey: true, category: 'cn' },
  { id: 'minimax', name: 'MiniMax', icon: '✨', placeholder: 'sk-...', defaultApi: 'anthropic-messages', defaultModel: 'MiniMax-M2.5', requiresApiKey: true, category: 'cn' },
  { id: 'minimax-cn', name: 'MiniMax (China)', icon: '✨', placeholder: 'sk-...', defaultApi: 'openai-completions', defaultModel: 'MiniMax-M2.5', requiresApiKey: true, category: 'cn' },
  { id: 'dashscope', name: '通义千问 / Qwen', icon: '☁️', placeholder: 'sk-...', defaultApi: 'openai-completions', defaultModel: 'qwen-max', requiresApiKey: true, category: 'cn' },
  { id: 'ollama', name: 'Ollama (本地)', icon: '🦙', placeholder: '', defaultApi: 'openai-completions', requiresApiKey: false, category: 'local' },
  { id: 'custom', name: '自定义 API', icon: '⚙️', placeholder: 'API key...', defaultApi: 'openai-completions', requiresApiKey: true, category: 'custom' },
]

const API_TYPES = [
  { value: 'openai-completions', label: 'OpenAI Completions' },
  { value: 'anthropic-messages', label: 'Anthropic Messages' },
  { value: 'google-generative-ai', label: 'Google Generative AI' },
  { value: 'ollama', label: 'Ollama' },
]

const CATEGORY_LABELS: Record<string, string> = {
  official: '国际服务',
  cn: '国内服务',
  local: '本地部署',
  custom: '自定义',
}

const PROVIDER_KEY_ALIASES: Record<string, string> = {
  MiniMax: 'minimax',
  'MiniMax (China)': 'minimax-cn',
}

function normalizeProviderKey(provider: string): string {
  return PROVIDER_KEY_ALIASES[provider] || provider
}

interface ProviderFormData {
  name: string
  baseUrl: string
  api: string
  apiKey: string
  models: { id: string; name: string }[]
}

export default function AIModels() {
  const { showToast } = useToast()
  const [configuredModel, setConfiguredModel] = useState('')
  const [configuredProviders, setConfiguredProviders] = useState<Record<string, any>>({})
  const [builtinProviders, setBuiltinProviders] = useState<Record<string, any>>({})
  const [availableModels, setAvailableModels] = useState<ModelChoice[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [showPicker, setShowPicker] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [editingProvider, setEditingProvider] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [form, setForm] = useState<ProviderFormData>({
    name: '',
    baseUrl: '',
    api: 'openai-completions',
    apiKey: '',
    models: [{ id: '', name: '' }],
  })
  const [error, setError] = useState<string | null>(null)

  const reload = async () => {
    setLoading(true)
    try {
      const result = await listModels()
      setConfiguredModel(result.configuredModel || '')
      setConfiguredProviders(result.configuredProviders || {})
      setBuiltinProviders(result.builtinProviders || {})
      setAvailableModels(result.models || [])
    } catch (err: any) {
      showToast({ message: err?.message || '获取模型配置失败', type: 'error' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { reload() }, [])


  const openAddPicker = () => {
    setEditingProvider(null)
    setForm({ name: '', baseUrl: '', api: 'openai-completions', apiKey: '', models: [{ id: '', name: '' }] })
    setShowPicker(true)
  }

  const selectProvider = (provider: typeof PROVIDER_CATALOG[0]) => {
    setForm({
      name: provider.id,
      baseUrl: (provider as any).defaultBaseUrl || '',
      api: provider.defaultApi,
      apiKey: '',
      models: provider.defaultModel ? [{ id: provider.defaultModel, name: provider.defaultModel }] : [{ id: '', name: '' }],
    })
    setEditingProvider('custom:' + provider.id)
    setShowPicker(false)
    setShowForm(true)
  }

  const handleSave = async () => {
    if (!form.name.trim()) { showToast({ message: '提供商名称不能为空', type: 'error' }); return }
    const validModels = form.models.filter(m => m.id.trim())
    if (validModels.length === 0) { showToast({ message: '至少添加一个模型', type: 'error' }); return }

    setSaving(true)
    try {
      // All providers are saved as "custom:name" entries. For builtin providers
      // this creates an override; for custom providers it updates the entry.
      // The backend stores everything under custom_providers in config.yaml.
      const cleanName = form.name.trim().replace(/^custom:/, '').trim()
      const newKey = 'custom:' + cleanName
      const newProviders = { ...configuredProviders }
      if (editingProvider && editingProvider !== newKey) {
        delete newProviders[editingProvider]
      }
      newProviders[newKey] = {
        baseUrl: form.baseUrl.trim() || undefined,
        api: form.api,
        apiKey: form.apiKey.trim() || undefined,
        models: validModels.map(m => ({ id: m.id.trim(), name: m.name.trim() || m.id.trim() })),
      }
      await updateModelsConfig({ providers: newProviders })
      setShowForm(false)
      showToast({ message: '配置已保存', type: 'success' })
      reload()
    } catch (err: any) {
      showToast({ message: err?.message || '保存失败', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteProvider = (providerName: string) => {
    setDeleteTarget(providerName)
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const newProviders = { ...configuredProviders }
      delete newProviders[deleteTarget]
      await updateModelsConfig({ providers: newProviders })
      showToast({ message: `已删除 ${deleteTarget}`, type: 'success' })
      setDeleteTarget(null)
      reload()
    } catch (err: any) {
      showToast({ message: err?.message || '删除失败', type: 'error' })
    } finally {
      setDeleting(false)
    }
  }

  const addModelRow = () => setForm(f => ({ ...f, models: [...f.models, { id: '', name: '' }] }))
  const removeModelRow = (i: number) => setForm(f => ({ ...f, models: f.models.filter((_, j) => j !== i) }))
  const updateModelRow = (i: number, field: 'id' | 'name', value: string) => {
    setForm(f => ({ ...f, models: f.models.map((m, j) => j === i ? { ...m, [field]: value } : m) }))
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={28} className="animate-spin text-primary" />
      </div>
    )
  }

  // Merge builtin and custom providers into a single card per name.
  // Cards are driven by configuredProviders (custom:* entries); builtin info is
  // layered on top when a custom entry matches a known builtin key.
  const providersForCards: Record<string, any> = {}

  // 1. Add custom providers (configuredProviders has keys like "custom:anthropic")
  for (const [key, cp] of Object.entries(configuredProviders)) {
    if (!key.startsWith('custom:')) continue
    const bareKey = key.slice('custom:'.length)
    const builtinInfo = builtinProviders[bareKey]
    const catalog = PROVIDER_CATALOG.find(p => p.id === bareKey)
    const models: { id: string; name: string }[] =
      cp.models && Array.isArray(cp.models)
        ? cp.models
        : (cp.model ? [{ id: cp.model, name: cp.model }] : [])

    const isBuiltin = !!builtinInfo
    const displayName = (builtinInfo as any)?.label || catalog?.name || cp.name || bareKey

    providersForCards[key] = {
      _builtin: isBuiltin,
      _overridden: true,
      _customKey: key,
      _bareKey: bareKey,
      name: displayName,
      category: catalog?.category || 'custom',
      base_url: cp.baseUrl ?? cp.base_url ?? (builtinInfo as any)?.base_url ?? '',
      api_key: cp.apiKey ?? cp.api_key ?? (builtinInfo as any)?.api_key ?? '',
      api: cp.api || catalog?.defaultApi || 'openai-completions',
      models: models.length > 0 ? models : ((builtinInfo as any)?.models || []),
      catalog: catalog || undefined,
      _raw: cp,
    }
  }

  // 2. Default model fallback: if the configured default model isn't in any card, add a
  //    read-only builtin card for its provider so it's visible on the page.
  if (configuredModel) {
    const hasDefaultModelCard = Object.values(providersForCards).some((provider: any) =>
      Array.isArray(provider?.models) && provider.models.some((model: any) => model.id === configuredModel),
    )
    if (!hasDefaultModelCard) {
      const defaultModel = availableModels.find(model => model.id === configuredModel) || {
        id: configuredModel,
        name: configuredModel,
        provider: 'default',
      }
      const providerKey = normalizeProviderKey(defaultModel.provider)
      const existingProvider = providersForCards[providerKey]
      if (existingProvider) {
        const existingModels = Array.isArray(existingProvider.models) ? existingProvider.models : []
        existingProvider.models = existingModels.some((model: any) => model.id === defaultModel.id)
          ? existingModels
          : [...existingModels, { id: defaultModel.id, name: defaultModel.name || defaultModel.id }]
      } else {
        // Provider not in configuredProviders — create a read-only builtin card
        const builtinInfo = builtinProviders[providerKey]
        const catalog = PROVIDER_CATALOG.find(p => p.id === providerKey)
        providersForCards[providerKey] = {
          _builtin: true,
          _overridden: false,
          _bareKey: providerKey,
          name: (builtinInfo as any)?.label || catalog?.name || providerKey,
          category: catalog?.category || 'custom',
          base_url: (builtinInfo as any)?.base_url || '',
          api_key: (builtinInfo as any)?.api_key,
          api_key_env: (builtinInfo as any)?.api_key_env,
          base_url_env: (builtinInfo as any)?.base_url_env,
          api: catalog?.defaultApi || 'openai-completions',
          models: [{ id: defaultModel.id, name: defaultModel.name || defaultModel.id }],
          catalog,
        }
      }
    }
  }

  const providerNames = Object.keys(providersForCards)
  console.log('providerNames==>', providerNames)
  console.log('providersForCards==>', providersForCards)
  const hasProviders = providerNames.length > 0

  return (
    <div className="p-8">
      {/* Header */}
      <div className="mb-10 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">AI 模型</h1>
          <p className="mt-1 text-sm text-text-tertiary">
            配置 AI 模型提供商
            {configuredModel && (
              <span className="ml-2">
                · 默认：<code className="rounded-xl bg-bg-tertiary px-2 py-0.5 text-xs text-primary">{configuredModel}</code>
              </span>
            )}
          </p>
        </div>
        <button
          onClick={openAddPicker}
          className="flex items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all"
        >
          <Plus size={16} />
          添加提供商
        </button>
      </div>

      {/* Configured Providers */}
      {hasProviders ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {providerNames.map(name => {
            const provider = providersForCards[name]
            const catalog = provider.catalog || PROVIDER_CATALOG.find(p => p.id === (provider._bareKey || name))
            const isOverridden = provider._overridden
            const isBuiltin = provider._builtin
            const editKey = provider._customKey || ('custom:' + (provider._bareKey || name))
            const deleteKey = provider._customKey
            return (
              <div key={name} className="rounded-2xl border border-border-subtle bg-bg-secondary p-6 hover:border-primary/30 hover:shadow-lg hover:shadow-primary/10 transition-all">
                <div className="flex items-start justify-between gap-3 mb-5">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl bg-bg-tertiary shadow-md text-xl">
                      {catalog?.icon || '⚙️'}
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-text-primary" title={provider.name || name}>{provider.name || name}</h3>
                      <p className="truncate text-xs text-text-tertiary">
                        {catalog ? CATEGORY_LABELS[catalog.category] : '自定义提供商'}
                        {isBuiltin && !isOverridden && <span className="ml-1 text-[10px] text-text-tertiary/60">(内置)</span>}
                        {isOverridden && <span className="ml-1 text-[10px] text-primary/70">(已自定义)</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-1">
                    <button
                      onClick={() => {
                        setEditingProvider(editKey)
                        const cleanName = (provider._bareKey || name).replace(/^custom:/, '')
                        setForm({
                          name: cleanName,
                          baseUrl: provider.base_url || '',
                          api: provider.api || 'openai-completions',
                          apiKey: provider.api_key || '',
                          models: Array.isArray(provider.models) && provider.models.length
                            ? provider.models
                            : [{ id: '', name: '' }],
                        })
                        setShowForm(true)
                      }}
                      className="rounded-xl p-2 text-text-tertiary hover:text-primary hover:bg-primary/10 transition-colors"
                      title="编辑"
                    >
                      <Edit2 size={15} />
                    </button>
                    {isOverridden && (
                    <button
                      onClick={() => handleDeleteProvider(deleteKey)}
                      className="rounded-xl p-2 text-text-tertiary hover:text-error hover:bg-error-bg transition-colors"
                      title="删除自定义配置"
                    >
                      <Trash2 size={15} />
                    </button>
                    )}
                  </div>
                </div>

                {provider.models?.length > 0 && (
                  <div className="rounded-xl bg-bg-tertiary p-4 space-y-3">
                    {provider.models.map((m: { id: string; name: string }, i: number) => (
                      <div key={i} className="flex items-center gap-2 text-sm">
                        <Star size={12} className="text-primary" />
                        <span className="text-text-primary">{m.name || m.id}</span>
                        {configuredModel === m.id && (
                          <span className="rounded-lg bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">默认</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-border-subtle bg-bg-secondary p-16 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-bg-tertiary mx-auto mb-6">
            <Key size={24} className="text-text-tertiary" />
          </div>
          <h3 className="text-base font-semibold text-text-primary mb-3">暂无 AI 模型配置</h3>
          <p className="text-sm text-text-tertiary mb-6">点击上方"添加提供商"按钮开始配置</p>
          <button onClick={openAddPicker} className="inline-flex items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all">
            <Plus size={16} />
            添加第一个提供商
          </button>
        </div>
      )}

      {/* Provider Picker */}
      {showPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-text-primary">选择提供商</h3>
              <button onClick={() => setShowPicker(false)} className="text-text-tertiary hover:text-text-primary"><X size={18} /></button>
            </div>

            <div className="space-y-4">
              {Object.entries(CATEGORY_LABELS).map(([cat, label]) => {
                const providers = PROVIDER_CATALOG.filter(p => p.category === cat)
                if (providers.length === 0) return null
                return (
                  <div key={cat}>
                    <h4 className="text-xs font-semibold text-text-tertiary uppercase tracking-wider mb-2">{label}</h4>
                    <div className="grid grid-cols-2 gap-3">
                      {providers.map(p => (
                        <button
                          key={p.id}
                          onClick={() => selectProvider(p)}
                          className="flex items-center gap-3 rounded-xl border border-border-subtle bg-bg-secondary p-3 text-left hover:border-primary/30 hover:shadow-md transition-all group"
                        >
                          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-bg-tertiary text-lg group-hover:scale-110 transition-transform">
                            {p.icon}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-semibold text-text-primary truncate">{p.name}</div>
                            <div className="text-xs text-text-tertiary truncate">{p.defaultModel || '自定义模型'}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Edit/Add Form */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-text-primary">{editingProvider ? '编辑' : '添加'}提供商</h3>
              <button onClick={() => setShowForm(false)} className="text-text-tertiary hover:text-text-primary"><X size={18} /></button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">提供商名称</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={e => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  placeholder="如 anthropic, openai"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">API 类型</label>
                <select
                  value={form.api}
                  onChange={e => setForm(f => ({ ...f, api: e.target.value, models: [{ id: '', name: '' }] }))}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                >
                  {API_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">Base URL (可选)</label>
                <input
                  type="text"
                  value={form.baseUrl}
                  onChange={e => setForm({ ...form, baseUrl: e.target.value })}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  placeholder="https://api.example.com/v1"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">API Key</label>
                <input
                  type="text"
                  value={form.apiKey}
                  onChange={e => setForm({ ...form, apiKey: e.target.value })}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  placeholder="sk-..."
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">模型</label>
                <input
                  type="text"
                  value={form.models[0]?.id || ''}
                  onChange={e => setForm(f => ({ ...f, models: [{ id: e.target.value, name: e.target.value }] }))}
                  placeholder="模型 ID"
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              {error && (
                <div className="rounded-xl bg-error-bg p-3 text-sm text-error border border-error/20">{error}</div>
              )}

              <div className="flex gap-3 pt-2">
                <button onClick={() => setShowForm(false)} className="flex-1 rounded-xl bg-bg-tertiary px-4 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-all">
                  取消
                </button>
                <button onClick={handleSave} disabled={saving} className="flex-1 rounded-xl gradient-primary px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50">
                  {saving ? '保存中...' : '保存'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleteTarget}
        title="提示"
        message="确定删除该提供商吗？"
        confirmLabel="确认删除"
        cancelLabel="取消"
        variant="warning"
        loading={deleting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
