import { useState, useEffect } from 'react'
import {
  Loader2,
  Save,
  RefreshCw,
  Server,
  Shield,
  Globe,
  AlertCircle,
  CheckCircle,
  X,
  RotateCcw,
} from 'lucide-react'
import { getStatus, fetchJSON, restartGateway } from '../lib/api'

interface GatewayConfig {
  gateway?: {
    mode?: string
    port?: number
    bind?: string
    auth?: { mode?: string }
    controlUi?: {
      allowedOrigins?: string[]
    }
  }
  [key: string]: unknown
}

export default function SystemSettings() {
  const [status, setStatus] = useState<Record<string, unknown> | null>(null)
  const [config, setConfig] = useState<GatewayConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  // Editable fields
  const [gatewayBind, setGatewayBind] = useState('')
  const [gatewayPort, setGatewayPort] = useState('')
  const [allowedOrigins, setAllowedOrigins] = useState('')

  const loadData = async () => {
    setLoading(true)
    setError('')
    try {
      const [statusData, configData] = await Promise.all([
        getStatus().catch(() => null),
        fetchJSON<{ config: GatewayConfig }>('/api/openclaw/settings/config').catch(() => ({ config: null })),
      ])
      setStatus(statusData)
      if (configData.config) {
        const cfg = configData.config
        setConfig(cfg)
        setGatewayBind(cfg.gateway?.bind || 'loopback')
        setGatewayPort(String(cfg.gateway?.port || '18789'))
        setAllowedOrigins(
          (cfg.gateway?.controlUi?.allowedOrigins || []).join('\n')
        )
      }
    } catch (err: any) {
      setError(err?.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadData() }, [])

  const flash = (msg: string) => {
    setSuccessMsg(msg)
    setTimeout(() => setSuccessMsg(''), 3000)
  }

  const handleSave = async () => {
    setSaving(true)
    setError('')
    try {
      const updates: GatewayConfig = {
        gateway: {
          bind: gatewayBind || 'loopback',
          port: parseInt(gatewayPort, 10) || 18789,
          controlUi: {
            allowedOrigins: allowedOrigins
              .split('\n')
              .map(s => s.trim())
              .filter(Boolean),
          },
        },
      }

      await fetchJSON('/api/openclaw/settings/config', {
        method: 'PUT',
        body: JSON.stringify(updates),
      })
      flash('设置已保存，请点击「重启网关」使配置生效')
    } catch (err: any) {
      setError(err?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const [configError, setConfigError] = useState('')

  const handleRestart = async () => {
    if (!confirm('确定要重启网关？重启期间服务将短暂不可用。')) return
    setRestarting(true)
    setError('')
    setConfigError('')
    try {
      await restartGateway()
      flash('网关已重启')
      // Reload status after restart
      setTimeout(() => loadData(), 1000)
    } catch (err: any) {
      const msg = err?.message || '重启失败'
      if (msg.includes('Invalid config')) {
        setConfigError(msg)
      } else {
        setError(msg)
      }
    } finally {
      setRestarting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={28} className="animate-spin text-primary" />
      </div>
    )
  }

  const gatewayConnected = status?.gateway_connected === true

  return (
    <div className="px-6 py-4">
      {/* Header */}
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">系统设置</h1>
          <p className="mt-1 text-sm text-text-tertiary">
            管理网关配置
          </p>
        </div>
        <button
          onClick={loadData}
          className="flex items-center gap-2 rounded-xl bg-bg-secondary border border-border-subtle px-4 py-2 text-sm text-text-secondary hover:text-primary transition-colors"
        >
          <RefreshCw size={16} />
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
      {configError && (
        <div className="mb-4 rounded-xl bg-error-bg p-4 border border-error/20">
          <div className="flex items-center gap-2 mb-2 font-medium">
            <AlertCircle size={16} className="text-error" />
            <span className="text-error">配置检查未通过，请修正后再重启网关</span>
            <button onClick={() => setConfigError('')} className="text-error hover:text-error/80 ml-auto"><X size={14} /></button>
          </div>
          <pre className="text-xs font-mono whitespace-pre-wrap text-error/80 bg-error-bg/50 rounded-xl p-3 mt-2">
            {configError}
          </pre>
        </div>
      )}
      {successMsg && (
        <div className="mb-4 rounded-xl bg-success-bg p-3 text-sm text-success flex items-center gap-2 border border-success/20">
          <CheckCircle size={16} />
          {successMsg}
        </div>
      )}

      <div className="space-y-6 max-w-2xl">
        {/* Gateway Status */}
        <section className="rounded-2xl border border-border-subtle bg-bg-secondary overflow-hidden">
          <div className="px-5 py-3 border-b border-border-subtle flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-bg-tertiary">
                <Server size={16} className="text-text-tertiary" />
              </div>
              <h2 className="text-sm font-semibold text-text-primary">网关状态</h2>
            </div>
            <button
              onClick={handleRestart}
              disabled={restarting}
              className="flex items-center gap-1.5 rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-1.5 text-xs text-text-secondary hover:text-primary transition-colors disabled:opacity-50"
              title="重启网关"
            >
              <RotateCcw size={13} className={restarting ? 'animate-spin' : ''} />
              {restarting ? '重启中...' : '重启网关'}
            </button>
          </div>
          <div className="px-5 py-4">
            <div className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2.5 text-sm">
              <span className="text-text-tertiary">连接状态</span>
              <span className="flex items-center gap-1.5">
                <span className={`inline-block w-2 h-2 rounded-full ${gatewayConnected ? 'bg-success' : 'bg-error'}`} />
                <span className={gatewayConnected ? 'text-success font-medium' : 'text-error font-medium'}>
                  {gatewayConnected ? '已连接' : '未连接'}
                </span>
              </span>

              <span className="text-text-tertiary">配置文件</span>
              <span className="text-text-primary font-mono text-xs">{String(status?.config_path || '-')}</span>

              <span className="text-text-tertiary">工作区</span>
              <span className="text-text-primary font-mono text-xs">{String(status?.workspace || '-')}</span>

              <span className="text-text-tertiary">当前模型</span>
              <span className="text-text-primary font-mono text-xs">{String(status?.model || '-')}</span>
            </div>
          </div>
        </section>

        {/* Gateway Config */}
        <section className="rounded-2xl border border-border-subtle bg-bg-secondary overflow-hidden">
          <div className="px-5 py-3 border-b border-border-subtle flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-bg-tertiary">
              <Globe size={16} className="text-text-tertiary" />
            </div>
            <h2 className="text-sm font-semibold text-text-primary">网关配置</h2>
          </div>
          <div className="px-5 py-4 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                  绑定地址
                </label>
                <select
                  value={gatewayBind}
                  onChange={e => setGatewayBind(e.target.value)}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                >
                  <option value="loopback">loopback (仅本机)</option>
                  <option value="all">all (所有接口)</option>
                  <option value="tailscale">tailscale</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                  端口
                </label>
                <input
                  type="number"
                  value={gatewayPort}
                  onChange={e => setGatewayPort(e.target.value)}
                  placeholder="18789"
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                允许的来源（CORS）
              </label>
              <textarea
                value={allowedOrigins}
                onChange={e => setAllowedOrigins(e.target.value)}
                rows={4}
                placeholder={"http://localhost:3090\nhttp://127.0.0.1:38081"}
                className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary font-mono resize-none"
              />
              <p className="mt-1.5 text-[11px] text-text-tertiary">
                每行一个 URL，用于 Control UI 的跨域访问控制
              </p>
            </div>
          </div>
        </section>

        {/* About */}
        <section className="rounded-2xl border border-border-subtle bg-bg-secondary overflow-hidden">
          <div className="px-5 py-3 border-b border-border-subtle flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-bg-tertiary">
              <Shield size={16} className="text-text-tertiary" />
            </div>
            <h2 className="text-sm font-semibold text-text-primary">关于</h2>
          </div>
          <div className="px-5 py-4">
            <div className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2.5 text-sm">
              <span className="text-text-tertiary">平台版本</span>
              <span className="text-text-primary">v2026.3</span>

              <span className="text-text-tertiary">认证模式</span>
              <span className="text-text-primary">{config?.gateway?.auth?.mode || 'none'}</span>

              <span className="text-text-tertiary">数据目录</span>
              <span className="text-text-primary font-mono text-xs">{String(status?.config_path || '').replace('/openclaw.json', '') || '~/.hermes'}</span>
            </div>
          </div>
        </section>

        {/* Save button */}
        <div className="flex gap-3 pb-6">
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            保存设置
          </button>
          <p className="text-xs text-text-tertiary self-center">
            保存后请点击上方「重启网关」使配置生效
          </p>
        </div>
      </div>
    </div>
  )
}