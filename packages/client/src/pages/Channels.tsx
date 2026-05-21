import { useState, useEffect, useCallback } from 'react'
import { RefreshCw, Trash2, AlertCircle, Settings, Loader2, Plus, ChevronDown, ChevronUp, X, CheckCircle } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { ChannelsStatusResult } from '../lib/api'
import {
  getChannelsStatus,
  getConfiguredChannels,
  getChannelConfig,
  saveChannelConfig,
  deleteChannelConfig,
} from '../lib/api'

const CHANNEL_CATALOG: Array<{ id: string; label: string; description: string; icon: string }> = [
  { id: 'telegram', label: 'Telegram', description: '通过 Telegram Bot 接入', icon: '✈️' },
  { id: 'discord', label: 'Discord', description: '通过 Discord Bot 接入', icon: '🎮' },
  { id: 'whatsapp', label: 'WhatsApp', description: '通过 WhatsApp Web 接入', icon: '📱' },
  { id: 'slack', label: 'Slack', description: '通过 Slack Bot 接入', icon: '💜' },
  { id: 'feishu', label: '飞书 / Lark', description: '通过飞书机器人接入', icon: '📘' },
  { id: 'matrix', label: 'Matrix', description: '通过 Matrix 协议接入', icon: '🔷' },
  { id: 'msteams', label: 'Microsoft Teams', description: '通过 Azure Bot 接入', icon: '🟦' },
  { id: 'mattermost', label: 'Mattermost', description: '通过 Mattermost Bot 接入', icon: '🔵' },
  { id: 'qqbot', label: 'QQ', description: '通过 QQ 机器人接入', icon: '🐧' },
  { id: 'wecom', label: '企业微信', description: '通过企业微信 Bot 接入', icon: '💼' },
  { id: 'dingtalk', label: '钉钉', description: '通过钉钉机器人接入', icon: '💙' },
]

const CHANNEL_ICONS: Record<string, string> = Object.fromEntries(CHANNEL_CATALOG.map(c => [c.id, c.icon]))

interface FieldDef {
  key: string
  label: string
  type: 'text' | 'password' | 'boolean' | 'select' | 'number'
  required?: boolean
  hint?: string
  options?: Array<{ value: string; label: string }>
}

const CHANNEL_FIELDS: Record<string, FieldDef[]> = {
  telegram: [
    { key: 'botToken', label: 'Bot Token', type: 'password', required: true, hint: '从 @BotFather 获取' },
    { key: 'allowedUsers', label: '允许的用户', type: 'text', hint: '逗号分隔，* 表示所有人' },
    { key: 'enabled', label: '启用', type: 'boolean' },
  ],
  discord: [
    { key: 'botToken', label: 'Bot Token', type: 'password', required: true },
    { key: 'allowedGuilds', label: '允许的服务器', type: 'text' },
    { key: 'enabled', label: '启用', type: 'boolean' },
  ],
  feishu: [
    { key: 'appId', label: 'App ID', type: 'text', required: true },
    { key: 'appSecret', label: 'App Secret', type: 'password', required: true },
    { key: 'enabled', label: '启用', type: 'boolean' },
  ],
  matrix: [
    { key: 'homeserver', label: 'Homeserver', type: 'text', required: true },
    { key: 'userId', label: '用户 ID', type: 'text', required: true },
    { key: 'accessToken', label: 'Access Token', type: 'password' },
    { key: 'password', label: '密码', type: 'password' },
    { key: 'enabled', label: '启用', type: 'boolean' },
  ],
  slack: [
    { key: 'botToken', label: 'Bot Token', type: 'password', required: true },
    { key: 'enabled', label: '启用', type: 'boolean' },
  ],
  msteams: [
    { key: 'appId', label: 'App ID', type: 'text', required: true },
    { key: 'appSecret', label: 'App Secret', type: 'password', required: true },
    { key: 'tenantId', label: 'Tenant ID', type: 'text', required: true },
    { key: 'enabled', label: '启用', type: 'boolean' },
  ],
  mattermost: [
    { key: 'botToken', label: 'Bot Token', type: 'password', required: true },
    { key: 'baseUrl', label: '服务器地址', type: 'text', required: true },
    { key: 'enabled', label: '启用', type: 'boolean' },
  ],
  qqbot: [
    { key: 'appId', label: 'App ID', type: 'text', required: true },
    { key: 'clientSecret', label: 'Client Secret', type: 'password', required: true },
    { key: 'enabled', label: '启用', type: 'boolean' },
  ],
  wecom: [
    { key: 'corpId', label: '企业 ID', type: 'text', required: true },
    { key: 'agentId', label: 'Agent ID', type: 'text', required: true },
    { key: 'secret', label: 'Secret', type: 'password', required: true },
    { key: 'enabled', label: '启用', type: 'boolean' },
  ],
  dingtalk: [
    { key: 'clientId', label: 'Client ID (AppKey)', type: 'text', required: true, hint: '钉钉应用的 AppKey' },
    { key: 'clientSecret', label: 'Client Secret (AppSecret)', type: 'password', required: true, hint: '钉钉应用的 AppSecret' },
    { key: 'enabled', label: '启用', type: 'boolean' },
    { key: 'webhookEnabled', label: '使用 Webhook 模式', type: 'boolean', hint: '关闭则使用 Stream 模式' },
    { key: 'webhookHost', label: 'Webhook 监听地址', type: 'text', hint: '默认 0.0.0.0' },
    { key: 'webhookPort', label: 'Webhook 端口', type: 'number', hint: '默认 8644' },
    { key: 'webhookToken', label: '签名 Token', type: 'password', hint: '钉钉后台的签名密钥' },
    { key: 'webhookSecret', label: '加密 AES Key', type: 'password', hint: '钉钉后台的 EncodingAESKey' },
  ],
}

export default function Channels() {
  const [status, setStatus] = useState<ChannelsStatusResult | null>(null)
  const [configuredTypes, setConfiguredTypes] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [configChannel, setConfigChannel] = useState<string | null>(null)
  const [configData, setConfigData] = useState<Record<string, unknown>>({})
  const [configLoading, setConfigLoading] = useState(false)
  const [configSaving, setConfigSaving] = useState(false)
  const [expandedChannel, setExpandedChannel] = useState<string | null>(null)
  const [showRestartHint, setShowRestartHint] = useState(false)
  const navigate = useNavigate()

  const fetchStatus = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true)
    setError('')
    try {
      const [statusResult, configuredResult] = await Promise.all([
        getChannelsStatus(true),
        getConfiguredChannels(),
      ])
      setStatus(statusResult)
      if (configuredResult.success && configuredResult.channels) {
        setConfiguredTypes(configuredResult.channels)
      }
    } catch (err: any) {
      setError(err?.message || '获取渠道状态失败')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { fetchStatus(true) }, [fetchStatus])

  const handleRefresh = () => { setRefreshing(true); fetchStatus() }

  const openConfig = async (channelType: string) => {
    setConfigChannel(channelType)
    setConfigLoading(true)
    try {
      const result = await getChannelConfig(channelType)
      setConfigData(result.config || {})
    } catch { setConfigData({}) }
    finally { setConfigLoading(false) }
  }

  const handleSaveConfig = async () => {
    if (!configChannel) return
    setConfigSaving(true)
    try {
      console.log('[Channels] Saving config:', configChannel, configData)
      await saveChannelConfig(configChannel, configData)
      console.log('[Channels] Config saved successfully')
      setConfigChannel(null)
      setShowRestartHint(true)
      await fetchStatus()
    } catch (err: any) {
      console.error('[Channels] Save config failed:', err)
      setError(err?.message || '保存配置失败')
    } finally {
      setConfigSaving(false)
    }
  }

  const handleDeleteChannel = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteChannelConfig(deleteTarget)
      setConfiguredTypes(prev => prev.filter(t => t !== deleteTarget))
      setDeleteTarget(null)
      await fetchStatus()
    } catch (err: any) {
      setError(err?.message || '删除渠道失败')
    } finally {
      setDeleting(false)
    }
  }

  const updateConfigField = (key: string, value: unknown) => {
    setConfigData(prev => ({ ...prev, [key]: value }))
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={28} className="animate-spin text-primary" />
      </div>
    )
  }

  const channelAccounts = status?.channelAccounts || {}
  const channelLabels = status?.channelLabels || {}
  const gatewayChannels = (status?.channelOrder || []).filter(ch => channelAccounts[ch]?.length > 0)
  const allConfiguredIds = new Set([...gatewayChannels, ...configuredTypes])
  const configuredChannels = Array.from(allConfiguredIds)
  const availableChannels = CHANNEL_CATALOG.filter(ch => !allConfiguredIds.has(ch.id))

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="shrink-0 mb-6 flex items-start justify-between p-8 pb-0">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">渠道管理</h1>
          <p className="mt-1 text-sm text-text-tertiary">管理 AI Agent 的消息接入渠道</p>
        </div>
        <div className="flex items-center gap-2 pr-8">
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center gap-2 rounded-xl bg-bg-secondary px-4 py-2.5 text-sm text-text-secondary hover:text-primary hover:border-primary/30 border border-border-subtle shadow-md hover:shadow-lg hover:shadow-primary/10 transition-all"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            刷新
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-4 rounded-xl bg-error-bg p-3 text-sm text-error flex items-center gap-2 border border-error/20">
          <AlertCircle size={16} />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError('')} className="text-error hover:text-error/80"><X size={14} /></button>
        </div>
      )}

      {/* Restart Hint */}
      {showRestartHint && (
        <div className="mb-4 rounded-xl bg-success-bg p-3 text-sm text-success flex items-center justify-between border border-success/20">
          <div className="flex items-center gap-2">
            <CheckCircle size={16} />
            <span>渠道配置已保存，需要重启网关才能生效</span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => navigate('/settings')} className="rounded-xl gradient-green px-3 py-1.5 text-xs font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all">
              前往系统设置
            </button>
            <button onClick={() => setShowRestartHint(false)} className="text-success/60 hover:text-success"><X size={14} /></button>
          </div>
        </div>
      )}

      {/* Configured Channels */}
      {configuredChannels.length > 0 && (
        <div className="flex-1 px-8 mb-6">
          <h2 className="text-sm font-semibold text-text-tertiary uppercase tracking-wider mb-3">
            已接入渠道
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {configuredChannels.map(channelId => {
              const accounts = channelAccounts[channelId] || []
              const catalogEntry = CHANNEL_CATALOG.find(c => c.id === channelId)
              const label = channelLabels[channelId] || catalogEntry?.label || channelId
              const icon = CHANNEL_ICONS[channelId] || catalogEntry?.icon || '💬'
              const isExpanded = expandedChannel === channelId

              return (
                <div key={channelId} className="rounded-2xl border border-border-subtle bg-bg-secondary overflow-hidden hover:border-primary/30 hover:shadow-md transition-all">
                  <div className="flex items-center justify-between p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-tertiary text-xl">
                        {icon}
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-text-primary">{label}</div>
                        <div className="flex items-center gap-2 mt-0.5">
                          {accounts.length > 0 ? (
                            accounts.map(acc => (
                              <span key={acc.accountId} className="flex items-center gap-1 text-xs text-success">
                                <span className="inline-block w-1.5 h-1.5 rounded-full bg-success" />
                                运行中
                              </span>
                            ))
                          ) : (
                            <span className="flex items-center gap-1 text-xs text-text-tertiary">
                              <span className="inline-block w-1.5 h-1.5 rounded-full bg-gray-400" />
                              已配置
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => openConfig(channelId)} className="rounded-lg p-1.5 text-text-tertiary hover:text-primary hover:bg-primary/10 transition-colors" title="配置">
                        <Settings size={15} />
                      </button>
                      <button onClick={() => setExpandedChannel(isExpanded ? null : channelId)} className="rounded-lg p-1.5 text-text-tertiary hover:text-primary hover:bg-primary/10 transition-colors" title="详情">
                        {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                      <button onClick={() => setDeleteTarget(channelId)} className="rounded-lg p-1.5 text-text-tertiary hover:text-error hover:bg-error-bg transition-colors" title="删除">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  {isExpanded && accounts.length > 0 && (
                    <div className="border-t border-border-subtle bg-bg-tertiary px-4 py-3">
                      {accounts.map(acc => (
                        <div key={acc.accountId} className="text-xs text-text-tertiary py-1">
                          账户：{String(acc.accountId)} · 状态：{String(acc.status)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Available Channels */}
      {availableChannels.length > 0 && (
        <div className="flex-1 px-8 pb-8">
          <h2 className="text-sm font-semibold text-text-tertiary uppercase tracking-wider mb-3">
            可用渠道
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {availableChannels.map(ch => (
              <button
                key={ch.id}
                onClick={() => openConfig(ch.id)}
                className="flex items-center gap-3 rounded-2xl border border-border-subtle bg-bg-secondary p-4 text-left hover:border-primary/30 hover:shadow-md transition-all group"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-tertiary text-xl group-hover:scale-110 transition-transform">
                  {ch.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-text-primary">{ch.label}</div>
                  <div className="text-xs text-text-tertiary mt-0.5 truncate">{ch.description}</div>
                </div>
                <Plus size={16} className="text-text-tertiary opacity-0 group-hover:opacity-100 transition-opacity" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Config Modal */}
      {configChannel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-text-primary">
                配置 {CHANNEL_CATALOG.find(c => c.id === configChannel)?.label || configChannel}
              </h3>
              <button onClick={() => setConfigChannel(null)} className="text-text-tertiary hover:text-text-primary">
                <X size={18} />
              </button>
            </div>

            {configLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 size={24} className="animate-spin text-primary" />
              </div>
            ) : (
              <div className="space-y-4">
                {(CHANNEL_FIELDS[configChannel] || []).map(field => (
                  <div key={field.key}>
                    <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                      {field.label} {field.required && <span className="text-error">*</span>}
                    </label>
                    {field.type === 'boolean' ? (
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!!configData[field.key]}
                          onChange={e => updateConfigField(field.key, e.target.checked)}
                          className="rounded border-border-subtle text-primary focus:ring-primary/20"
                        />
                        <span className="text-sm text-text-secondary">启用</span>
                      </label>
                    ) : field.type === 'select' ? (
                      <select
                        value={String(configData[field.key] || '')}
                        onChange={e => updateConfigField(field.key, e.target.value)}
                        className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                      >
                        {field.options?.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'}
                        value={String(configData[field.key] || '')}
                        onChange={e => updateConfigField(field.key, field.type === 'number' ? Number(e.target.value) : e.target.value)}
                        className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                        placeholder={field.hint}
                      />
                    )}
                    {field.hint && <p className="mt-1 text-xs text-text-tertiary">{field.hint}</p>}
                  </div>
                ))}

                <div className="flex gap-3 pt-4">
                  <button onClick={() => setConfigChannel(null)} className="flex-1 rounded-xl bg-bg-tertiary px-4 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-all">
                    取消
                  </button>
                  <button onClick={handleSaveConfig} disabled={configSaving} className="flex-1 rounded-xl gradient-primary px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50">
                    {configSaving ? '保存中...' : '保存'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl">
            <h3 className="text-base font-semibold text-text-primary mb-2">确认删除</h3>
            <p className="text-sm text-text-tertiary mb-4">确定要删除渠道 "{CHANNEL_CATALOG.find(c => c.id === deleteTarget)?.label || deleteTarget}" 吗？</p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteTarget(null)} className="flex-1 rounded-xl bg-bg-tertiary px-4 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-all">
                取消
              </button>
              <button onClick={handleDeleteChannel} disabled={deleting} className="flex-1 rounded-xl gradient-red px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50">
                {deleting ? '删除中...' : '删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
