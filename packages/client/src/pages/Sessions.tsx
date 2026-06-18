import { useState, useEffect } from 'react'
import { listSessions, deleteSession, getSession, listEmployees, visibleSessionMessages } from '../lib/api'
import type { Session, SessionDetail } from '../lib/api'
import { Clock, Loader2, Trash2, Eye, X, RefreshCw, MessageSquare, User, Bot } from 'lucide-react'
import ConfirmModal from '../components/ConfirmModal'

export default function Sessions() {
  const [sessions, setSessions] = useState<Session[]>([])
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState<SessionDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [employeeMap, setEmployeeMap] = useState<Record<string, { avatar: string; emoji: string; name: string }>>({})
  const [employeesLoaded, setEmployeesLoaded] = useState(false)

  // Load employees for avatar mapping
  useEffect(() => {
    listEmployees().then(result => {
      const map: Record<string, { avatar: string; emoji: string; name: string }> = {}
      result.employees.forEach((emp: any) => {
        map[emp.id] = {
          avatar: emp.avatar || '',
          emoji: emp.emoji || '🤖',
          name: emp.name,
        }
      })
      setEmployeeMap(map)
    }).catch(() => {})
    .finally(() => setEmployeesLoaded(true))
  }, [])

  const fetchSessionList = () => {
    setLoading(true)
    listSessions()
      .then(setSessions)
      .catch(() => setSessions([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => { fetchSessionList() }, [])

  const handleDelete = (key: string) => {
    setDeleteTarget(key)
  }

  const doDelete = async () => {
    if (!deleteTarget) return
    try {
      await deleteSession(deleteTarget)
      if (selectedKey === deleteTarget) { setSelectedKey(null); setDetail(null) }
      fetchSessionList()
    } catch { /* ignore */ }
    finally { setDeleteTarget(null) }
  }

  const handleView = async (key: string) => {
    if (selectedKey === key) { setSelectedKey(null); setDetail(null); return }
    setSelectedKey(key)
    setDetailLoading(true)
    try {
      const d = await getSession(key)
      setDetail({ ...d, messages: visibleSessionMessages(d.messages || []) })
    } catch { setDetail(null) }
    finally { setDetailLoading(false) }
  }

  return (
    <div className="flex flex-col gap-4 h-full p-3 sm:p-0 lg:flex-row lg:gap-6">
      {/* Left: session list */}
      <div className={`flex-1 min-w-0 ${selectedKey ? 'lg:max-w-[55%]' : ''}`}>
        <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-text-primary">会话历史</h1>
            <p className="mt-1 text-sm text-text-tertiary">查看所有 Agent 的对话记录</p>
          </div>
          <button
            onClick={fetchSessionList}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-br from-bg-secondary to-bg-secondary/80 px-4 py-2.5 text-sm text-text-secondary hover:text-primary hover:border-primary/30 border border-border-subtle shadow-md hover:shadow-lg hover:shadow-primary/10 transition-all duration-200"
          >
            <RefreshCw size={16} />
            刷新
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 size={32} className="animate-spin text-primary" />
          </div>
        ) : sessions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-text-tertiary">
            <MessageSquare size={32} className="mb-3 opacity-40" />
            暂无会话记录
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {sessions.map(s => {
              const employeeId = s.employeeId || getAgentIdFromKey(s.key)
              const emp = employeeMap[employeeId]
              const isSelected = selectedKey === s.key
              return (
                <div
                  key={s.key}
                  onClick={() => handleView(s.key)}
                  className={`rounded-2xl border border-border-subtle bg-bg-secondary p-5 transition-all cursor-pointer ${
                    isSelected
                      ? 'border-primary/50 shadow-lg shadow-primary/10'
                      : 'hover:border-primary/30 hover:shadow-md'
                  }`}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      {/* Employee avatar */}
                      {!employeesLoaded ? (
                        <div className="h-10 w-10 rounded-full bg-bg-tertiary animate-pulse shrink-0" />
                      ) : emp?.avatar ? (
                        <img
                          src={emp.avatar}
                          alt={emp.name}
                          className="h-10 w-10 rounded-full object-cover shrink-0 shadow-md"
                        />
                      ) : (
                        <div className="h-10 w-10 rounded-full bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20 flex items-center justify-center text-lg shrink-0">
                          {emp?.emoji || '🤖'}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        {!employeesLoaded ? (
                          <div className="h-4 w-32 bg-bg-tertiary animate-pulse rounded mb-1 shrink-0" />
                        ) : (
                          <h3 className="text-sm font-semibold text-text-primary truncate">
                            {s.title || s.key.split(':').pop() || '未命名会话'}
                          </h3>
                        )}
                        <p className="text-xs text-text-tertiary mt-0.5">
                          {s.key}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 mb-4 text-xs text-text-tertiary">
                    <span className="flex items-center gap-1">
                      <Clock size={12} />
                      创建：{formatTime(s.created_at)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock size={12} />
                      更新：{formatTime(s.updated_at)}
                    </span>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-border-subtle">
                    <button
                      onClick={e => { e.stopPropagation(); handleView(s.key) }}
                      className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-all ${
                        isSelected
                          ? 'bg-primary/10 text-primary'
                          : 'bg-bg-tertiary text-text-secondary hover:bg-primary/10 hover:text-primary'
                      }`}
                    >
                      <Eye size={14} />
                      {isSelected ? '查看详情' : '查看'}
                    </button>
                    <button
                      onClick={e => { e.stopPropagation(); handleDelete(s.key) }}
                      className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-error-bg hover:text-error transition-all"
                    >
                      <Trash2 size={14} />
                      删除
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Right: detail panel */}
      {selectedKey && (
        <div className="w-full min-h-[360px] flex flex-col rounded-2xl border border-border-subtle bg-bg-secondary overflow-hidden lg:w-[45%] lg:min-w-[360px]">
          {/* Header */}
          <div className="px-5 py-3 border-b border-border-subtle flex items-center justify-between shrink-0">
            <div className="min-w-0 flex items-center gap-3">
              {/* Employee avatar */}
              {(() => {
                const session = sessions.find(s => s.key === selectedKey)
                const employeeId = session?.employeeId || getAgentIdFromKey(selectedKey)
                const emp = employeeMap[employeeId]
                if (!employeesLoaded) {
                  return <div className="h-8 w-8 rounded-full bg-bg-tertiary animate-pulse shrink-0" />
                }
                return emp?.avatar ? (
                  <img
                    src={emp.avatar}
                    alt={emp.name}
                    className="h-8 w-8 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-sm shrink-0">
                    {emp?.emoji || '🤖'}
                  </div>
                )
              })()}
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-text-primary truncate">
                  {sessions.find(s => s.key === selectedKey)?.title || selectedKey.split(':').pop() || '未命名会话'}
                </h2>
                {detail && (
                  <p className="text-xs text-text-tertiary mt-0.5">
                    {detail.messages.length} 条消息
                    {detail.created_at && ` · 创建于 ${formatTime(detail.created_at)}`}
                  </p>
                )}
              </div>
            </div>
            <button
              onClick={() => { setSelectedKey(null); setDetail(null) }}
              className="text-text-tertiary hover:text-text-primary transition-colors shrink-0 ml-3"
            >
              <X size={16} />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {detailLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 size={20} className="animate-spin text-primary" />
              </div>
            ) : !detail || detail.messages.length === 0 ? (
              <div className="text-center text-sm text-text-tertiary py-12">
                暂无消息记录
              </div>
            ) : (
              detail.messages.map((msg, i) => (
                <div key={i} className="flex gap-3">
                  <div className={`shrink-0 flex h-8 w-8 items-center justify-center rounded-full text-white ${
                    msg.role === 'user' ? 'gradient-blue' : 'gradient-primary'
                  }`}>
                    {msg.role === 'user' ? <User size={16} /> : <Bot size={16} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-medium text-text-primary">
                        {msg.role === 'user' ? '用户' : 'Agent'}
                      </span>
                      {msg.timestamp && (
                        <span className="text-xs text-text-tertiary">
                          {formatTime(msg.timestamp)}
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-text-primary whitespace-pre-wrap break-words leading-relaxed bg-bg-tertiary rounded-xl px-3 py-2">
                      {msg.content || '(空消息)'}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function formatTime(t: string | null | undefined): string {
  if (!t) return '-'
  try {
    const d = new Date(t)
    if (isNaN(d.getTime())) return t
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  } catch {
    return t
  }
}

function getAgentIdFromKey(key: string): string {
  const parts = key.split(':')
  if (parts.length >= 2 && parts[0] === 'agent') return parts[1]
  return 'main'
}
