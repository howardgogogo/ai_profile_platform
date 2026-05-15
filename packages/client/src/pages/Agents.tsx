import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bot, Plus, Search, Loader2, Grid, List, SlidersHorizontal } from 'lucide-react'
import { fetchAgents } from '../store/agents'
import type { BackendAgent } from '../types/agent'
import AgentCreateModal from '../components/AgentCreateModal'

// Stat pill component
function StatPill({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`flex items-center gap-2 px-4 py-2 rounded-2xl ${accent ? 'gradient-primary' : 'bg-bg-tertiary'}`}>
      <span className={`text-lg font-bold ${accent ? 'text-white' : 'text-primary'}`}>{value}</span>
      <span className={`text-xs font-medium ${accent ? 'text-white/80' : 'text-text-tertiary'}`}>{label}</span>
    </div>
  )
}

export default function Agents() {
  const navigate = useNavigate()
  const [agents, setAgents] = useState<BackendAgent[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')

  useEffect(() => {
    fetchAgents()
      .then(setAgents)
      .finally(() => setLoading(false))
  }, [])

  const refreshAgents = async () => {
    const refreshed = await fetchAgents()
    setAgents(refreshed)
  }

  const filtered = agents.filter(a => {
    const term = search.toLowerCase()
    const name = a.name || a.identity?.name || a.id || ''
    return name.toLowerCase().includes(term) || (a.id || '').toLowerCase().includes(term)
  })

  if (loading) return (
    <div className="flex items-center justify-center h-full">
      <Loader2 className="animate-spin text-primary" size={32} />
    </div>
  )

  const activeCount = agents.filter(a => a.status === 'active' || !a.status || a.status === 'running').length
  const coreCount = agents.filter(a => a.isCore).length

  return (
    <div className="h-full w-full overflow-y-auto">
      <div className="max-w-6xl mx-auto px-6 py-8">

        {/* Header */}
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-text-primary mb-1">AI 员工</h1>
            <p className="text-sm text-text-tertiary">管理和配置您的智能团队</p>
          </div>
          <button
            onClick={() => setShowCreateModal(true)}
            className="btn-3d flex items-center gap-2 px-5 py-2.5 text-sm font-semibold cursor-pointer"
          >
            <Plus size={18} />
            新建员工
          </button>
        </div>

        {/* Stats Row */}
        <div className="flex items-center gap-3 mb-6">
          <StatPill label="全部" value={String(agents.length)} />
          <StatPill label="在线" value={String(activeCount)} accent />
          <StatPill label="核心" value={String(coreCount)} />
          <div className="flex-1" />
          {/* View toggle */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-bg-secondary border border-border-subtle">
            <button
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded-lg transition-all duration-200 cursor-pointer ${viewMode === 'grid' ? 'gradient-primary text-white shadow-md' : 'text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary/50'}`}
            >
              <Grid size={16} />
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`p-2 rounded-lg transition-all duration-200 cursor-pointer ${viewMode === 'list' ? 'gradient-primary text-white shadow-md' : 'text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary/50'}`}
            >
              <List size={16} />
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative mb-6">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-text-tertiary" />
          <input
            type="text"
            placeholder="搜索员工名称或 ID..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-11 pr-4 py-3 rounded-2xl bg-bg-secondary/80 border border-border-subtle
              text-sm text-text-primary placeholder:text-text-tertiary
              shadow-[0_2px_12px_rgba(0,0,0,0.04)]
              focus:outline-none focus:border-primary/40 focus:shadow-[0_2px_16px_rgba(249,115,22,0.1)]
              transition-all duration-200"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary cursor-pointer"
            >
              ×
            </button>
          )}
        </div>

        {/* Agent Cards */}
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 mb-4 rounded-2xl bg-bg-tertiary flex items-center justify-center">
              <Bot size={28} className="text-text-tertiary" />
            </div>
            <h3 className="text-lg font-semibold text-text-primary mb-2">暂无 AI 员工</h3>
            <p className="text-sm text-text-tertiary mb-6">创建您的第一个 AI 员工开始智能协作</p>
            <button
              onClick={() => setShowCreateModal(true)}
              className="btn-3d flex items-center gap-2 px-5 py-2.5 text-sm font-semibold cursor-pointer"
            >
              <Plus size={16} />
              创建员工
            </button>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filtered.map(agent => (
              <div
                key={agent.id}
                className="block-3d flex flex-col p-5 rounded-2xl cursor-pointer group"
                onClick={() => navigate(`/agents/${agent.id}`)}
              >
                {/* Avatar + Status */}
                <div className="flex items-start justify-between mb-4">
                  <div className="relative">
                    <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-orange-100 to-amber-50 border border-orange-200/50 flex items-center justify-center text-2xl shadow-md group-hover:shadow-lg group-hover:scale-105 transition-all duration-200">
                      {agent.identity?.emoji ? (
                        <span>{agent.identity.emoji}</span>
                      ) : (
                        <Bot size={24} className="text-orange-500" />
                      )}
                    </div>
                    {/* Online indicator */}
                    <div className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-green-400 border-2 border-bg-primary shadow-sm" />
                  </div>
                  {/* Core badge */}
                  {agent.isCore && (
                    <div className="px-2 py-1 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 text-white text-xs font-bold shadow-md">
                      核心
                    </div>
                  )}
                </div>

                {/* Name + Role */}
                <div className="mb-1">
                  <h3 className="text-sm font-bold text-text-primary truncate group-hover:text-primary transition-colors duration-200">
                    {agent.name || agent.identity?.name || agent.id}
                  </h3>
                  <p className="text-xs text-text-tertiary truncate">{agent.role || 'AI 员工'}</p>
                </div>

                {/* ID */}
                <div className="mt-auto pt-3 border-t border-border-subtle">
                  <p className="text-xs text-text-muted font-mono truncate">{agent.id}</p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {filtered.map(agent => (
              <div
                key={agent.id}
                className="card-3d flex items-center gap-4 p-4 rounded-2xl cursor-pointer group"
                onClick={() => navigate(`/agents/${agent.id}`)}
              >
                {/* Avatar */}
                <div className="relative shrink-0">
                  <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-orange-100 to-amber-50 border border-orange-200/50 flex items-center justify-center text-xl shadow-md group-hover:shadow-lg group-hover:scale-105 transition-all duration-200">
                    {agent.identity?.emoji ? (
                      <span>{agent.identity.emoji}</span>
                    ) : (
                      <Bot size={22} className="text-orange-500" />
                    )}
                  </div>
                  <div className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-green-400 border-2 border-bg-primary shadow-sm" />
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-text-primary truncate group-hover:text-primary transition-colors duration-200">
                      {agent.name || agent.identity?.name || agent.id}
                    </h3>
                    {agent.isCore && (
                      <span className="px-1.5 py-0.5 rounded text-xs font-bold text-white gradient-primary">核心</span>
                    )}
                  </div>
                  <p className="text-xs text-text-tertiary truncate">{agent.role || 'AI 员工'}</p>
                </div>

                {/* ID */}
                <div className="shrink-0 text-right">
                  <p className="text-xs text-text-muted font-mono">{agent.id.slice(0, 12)}...</p>
                </div>

                {/* Arrow */}
                <SlidersHorizontal size={16} className="text-text-muted group-hover:text-primary group-hover:translate-x-1 transition-all duration-200 shrink-0" />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create Modal */}
      <AgentCreateModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSuccess={refreshAgents}
      />
    </div>
  )
}
