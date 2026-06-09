import { useState, useEffect, useCallback } from 'react'
import { RefreshCw, Trash2, AlertCircle, Loader2, Download, CheckCircle, Package, X } from 'lucide-react'
import { listPlugins, installPlugin, uninstallPlugin } from '../lib/api'
import type { PluginInfo } from '../lib/api'

const EXTENSION_CATALOG = [
  { spec: '@openclaw/feishu', name: 'feishu', label: '飞书 / Lark', description: '飞书和 Lark 消息渠道接入', icon: '📘' },
  { spec: '@openclaw/matrix', name: 'matrix', label: 'Matrix', description: 'Matrix 协议接入（支持 E2EE）', icon: '🔷' },
  { spec: '@openclaw/msteams', name: 'msteams', label: 'Microsoft Teams', description: 'Azure Bot 接入 Teams', icon: '🟦' },
  { spec: '@openclaw/mattermost', name: 'mattermost', label: 'Mattermost', description: 'Mattermost Bot 接入', icon: '🔵' },
  { spec: '@openclaw/qqbot', name: 'qqbot', label: 'QQ Bot', description: 'QQ 机器人接入', icon: '🐧' },
  { spec: '@openclaw/wecom', name: 'wecom', label: '企业微信', description: '企业微信 AI Bot 接入', icon: '💼' },
  { spec: '@openclaw/dingtalk', name: 'dingtalk', label: '钉钉', description: '钉钉企业机器人接入', icon: '💙' },
]

export default function Plugins() {
  const [plugins, setPlugins] = useState<PluginInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [installing, setInstalling] = useState<string | null>(null)
  const [customSpec, setCustomSpec] = useState('')
  const [customInstalling, setCustomInstalling] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const fetchPlugins = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true)
    setError('')
    try {
      const result = await listPlugins()
      setPlugins(result)
    } catch (err: any) {
      setError(err?.message || '获取插件列表失败')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { fetchPlugins(true) }, [fetchPlugins])

  const flash = (msg: string) => {
    setSuccessMsg(msg)
    setTimeout(() => setSuccessMsg(''), 5000)
  }

  const handleInstall = async (spec: string) => {
    setInstalling(spec)
    setError('')
    try {
      const result = await installPlugin(spec)
      if (result.ok) {
        flash(`插件 ${spec} 安装成功，请重启网关生效`)
        await fetchPlugins()
      }
    } catch (err: any) {
      setError(err?.message || `安装 ${spec} 失败`)
    } finally {
      setInstalling(null)
    }
  }

  const handleCustomInstall = async () => {
    if (!customSpec.trim()) return
    setCustomInstalling(true)
    setError('')
    try {
      const result = await installPlugin(customSpec.trim())
      if (result.ok) {
        flash(`插件 ${customSpec} 安装成功`)
        setCustomSpec('')
        await fetchPlugins()
      }
    } catch (err: any) {
      setError(err?.message || `安装 ${customSpec} 失败`)
    } finally {
      setCustomInstalling(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await uninstallPlugin(deleteTarget)
      flash(`插件 ${deleteTarget} 已卸载，请重启网关生效`)
      setDeleteTarget(null)
      await fetchPlugins()
    } catch (err: any) {
      setError(err?.message || '卸载失败')
    } finally {
      setDeleting(false)
    }
  }

  const installedNames = new Set(plugins.filter(p => p.source === 'openclaw-extension').map(p => p.name))
  const availableExtensions = EXTENSION_CATALOG.filter(e => !installedNames.has(e.name))

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={28} className="animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">插件管理</h1>
          <p className="mt-1 text-sm text-text-tertiary">管理 OpenClaw 扩展插件（渠道、工具等）</p>
        </div>
        <button
          onClick={() => { setRefreshing(true); fetchPlugins() }}
          disabled={refreshing}
          className="flex items-center gap-2 rounded-xl bg-bg-secondary px-4 py-2.5 text-sm text-text-secondary hover:text-primary hover:border-primary/30 border border-border-subtle transition-all"
        >
          <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          刷新
        </button>
      </div>

      {/* Messages */}
      {error && (
        <div className="mb-4 rounded-xl bg-error-bg p-3 text-sm text-error flex items-center gap-2 border border-error/20">
          <AlertCircle size={16} />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError('')} className="text-error hover:text-error/80"><X size={14} /></button>
        </div>
      )}

      {successMsg && (
        <div className="mb-4 rounded-xl bg-success-bg p-3 text-sm text-success flex items-center gap-2 border border-success/20">
          <CheckCircle size={16} />
          {successMsg}
        </div>
      )}

      {/* Custom Install */}
      <div className="mb-6 block-3d rounded-2xl border border-border-subtle bg-bg-secondary p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary">
          <Package size={16} className="text-primary" />
          安装自定义插件
        </h2>
        <div className="flex gap-3">
          <input
            type="text"
            value={customSpec}
            onChange={e => setCustomSpec(e.target.value)}
            placeholder="输入 npm 包名，如 @openclaw/xxx 或 git 地址"
            className="flex-1 rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          <button
            onClick={handleCustomInstall}
            disabled={customInstalling || !customSpec.trim()}
            className="flex items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 disabled:opacity-50 transition-all"
          >
            {customInstalling ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            {customInstalling ? '安装中...' : '安装'}
          </button>
        </div>
      </div>

      {/* Installed Plugins */}
      {plugins.length > 0 && (
        <div className="mb-8">
          <h2 className="text-sm font-semibold text-text-tertiary uppercase tracking-wider mb-3">
            已安装插件
          </h2>
          <div className="space-y-2">
            {plugins.map(p => (
              <div
                key={`${p.source}:${p.name}`}
                className="block-3d flex items-center justify-between rounded-2xl border border-border-subtle bg-bg-secondary px-5 py-4 transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-tertiary">
                    <Package size={18} className="text-primary" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-text-primary">
                      {p.name}
                      {p.version && <span className="ml-2 text-xs text-text-tertiary font-mono">v{p.version}</span>}
                    </div>
                    <div className="text-xs text-text-tertiary mt-0.5">
                      {p.description || p.source}
                      {p.source === 'openclaw-extension' && (
                        <span className="ml-2 inline-block rounded-xl bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                          OpenClaw 扩展
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setDeleteTarget(p.name)}
                  className="rounded-xl p-2 text-text-tertiary hover:text-error hover:bg-error-bg transition-colors"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Available Extensions */}
      {availableExtensions.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold text-text-tertiary uppercase tracking-wider mb-3">
            可用扩展
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {availableExtensions.map(ext => (
              <button
                key={ext.spec}
                onClick={() => handleInstall(ext.spec)}
                className="block-3d flex items-center gap-3 rounded-2xl border border-border-subtle bg-bg-secondary p-4 text-left group"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-tertiary text-xl group-hover:scale-110 transition-transform">
                  {ext.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-text-primary">{ext.label}</div>
                  <div className="text-xs text-text-tertiary mt-0.5 truncate">{ext.description}</div>
                </div>
                <div className="shrink-0">
                  {installing === ext.spec ? (
                    <Loader2 size={16} className="animate-spin text-primary" />
                  ) : (
                    <Download size={16} className="text-text-tertiary group-hover:text-primary transition-colors" />
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl">
            <h3 className="text-base font-semibold text-text-primary mb-2">确认删除</h3>
            <p className="text-sm text-text-tertiary mb-4">确定要删除插件 "{deleteTarget}" 吗？</p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteTarget(null)} className="flex-1 rounded-xl bg-bg-tertiary px-4 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-all">
                取消
              </button>
              <button onClick={handleDelete} disabled={deleting} className="flex-1 rounded-xl gradient-red px-4 py-2.5 text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all disabled:opacity-50">
                {deleting ? '删除中...' : '删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
