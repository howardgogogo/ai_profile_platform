import { useState } from 'react'
import { X, Bot, Loader2 } from 'lucide-react'
import { createNewAgent } from '../store/agents'

// Convert display name to a valid agent ID (ASCII only, lowercase)
function toAgentId(name: string): string {
  const id = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
    .slice(0, 64)
  return id || ''
}

interface AgentCreateModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

export default function AgentCreateModal({ isOpen, onClose, onSuccess }: AgentCreateModalProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const WORKSPACE_PREFIX = '~/.openclaw/workspace_'
  const [form, setForm] = useState({
    displayName: '',
    agentId: '',
    agentIdManual: false,
    workspaceSuffix: '',
  })

  const effectiveId = form.agentId || toAgentId(form.displayName)
  const hasValidId = /^[a-z0-9][a-z0-9_-]*$/.test(effectiveId)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!effectiveId || !hasValidId) return

    setLoading(true)
    setError('')

    try {
      const suffix = form.workspaceSuffix.trim()
      const workspace = suffix ? `${WORKSPACE_PREFIX}${suffix}` : undefined
      await createNewAgent(effectiveId, workspace)
      onSuccess()
      onClose()
    } catch (err: any) {
      setError(err?.message || '创建失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/20 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="relative z-10 w-full max-w-2xl rounded-2xl border border-border-subtle bg-bg-secondary p-6 shadow-xl">
        {/* Header */}
        <div className="mb-6 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl gradient-primary">
              <Bot size={20} className="text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-text-primary">新建 Agent</h2>
              <p className="text-sm text-text-tertiary">配置并创建新的 AI Agent</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-tertiary hover:bg-bg-tertiary hover:text-text-primary transition-all"
          >
            <X size={20} />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-error/10 p-3 text-sm text-error">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Display Name */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-text-primary">显示名称 *</label>
            <input
              type="text"
              required
              value={form.displayName}
              onChange={e => {
                const val = e.target.value
                setForm(f => ({
                  ...f,
                  displayName: val,
                  ...(f.agentIdManual ? {} : { agentId: '' }),
                }))
              }}
              placeholder="例如：保险智能体、Customer Support"
              className="w-full rounded-xl border border-border-subtle bg-bg-primary px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:shadow-sm placeholder:text-text-tertiary"
            />
          </div>

          {/* Agent ID */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-text-primary">Agent ID *</label>
            <input
              type="text"
              value={form.agentId || (form.agentIdManual ? '' : toAgentId(form.displayName))}
              onChange={e => setForm(f => ({ ...f, agentId: e.target.value, agentIdManual: true }))}
              placeholder="insurance-agent"
              className={`w-full rounded-xl px-4 py-2.5 text-sm outline-none placeholder:text-text-tertiary ${
                effectiveId && !hasValidId
                  ? 'border-error focus:border-error'
                  : 'border-border-subtle focus:border-primary'
              } bg-bg-primary text-text-primary`}
            />
            <p className="mt-1 text-xs text-text-tertiary">
              仅支持小写字母、数字、下划线和连字符（a-z, 0-9, _, -）
              {form.displayName && !form.agentIdManual && !toAgentId(form.displayName) && (
                <span className="text-warning ml-1">— 请手动输入英文 ID</span>
              )}
            </p>
          </div>

          {/* Workspace */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-text-primary">工作区路径</label>
            <div className="flex items-center rounded-xl border border-border-subtle bg-bg-primary overflow-hidden focus-within:border-primary focus-within:shadow-sm">
              <span className="shrink-0 px-3 py-2.5 text-sm text-text-tertiary select-none border-r border-border-subtle bg-bg-tertiary">
                {WORKSPACE_PREFIX}
              </span>
              <input
                type="text"
                value={form.workspaceSuffix}
                onChange={e => setForm(f => ({ ...f, workspaceSuffix: e.target.value }))}
                placeholder={effectiveId || '<agent-id>'}
                className="flex-1 bg-transparent px-3 py-2.5 text-sm text-text-primary outline-none placeholder:text-text-tertiary"
              />
            </div>
            <p className="mt-1 text-xs text-text-tertiary">留空则自动生成</p>
          </div>

          {/* Info box */}
          <div className="rounded-xl bg-info/10 p-4 text-sm text-info">
            创建后将调用：<code className="rounded bg-bg-primary px-1.5 py-0.5 text-xs">
              agents.create(name: "{effectiveId || '<agent-id>'}"
              {form.workspaceSuffix.trim() ? `, workspace: "${WORKSPACE_PREFIX}${form.workspaceSuffix.trim()}"` : ''})
            </code>
          </div>

          {/* Submit */}
          <div className="flex gap-3 pt-2">
            <button
              type="submit"
              disabled={loading || !effectiveId || !hasValidId}
              className="flex items-center gap-2 rounded-xl gradient-primary px-6 py-2.5 text-sm font-semibold text-white shadow-md hover:shadow-lg hover:shadow-primary/25 disabled:opacity-50 transition-all"
            >
              {loading && <Loader2 size={16} className="animate-spin" />}
              创建 Agent
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border-subtle bg-bg-tertiary px-6 py-2.5 text-sm text-text-secondary hover:bg-bg-secondary hover:text-text-primary transition-all"
            >
              取消
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
