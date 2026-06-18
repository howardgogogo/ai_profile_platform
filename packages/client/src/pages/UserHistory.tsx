import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageSquare, Search, User, Loader2, Clock } from 'lucide-react'
import { fetchJSON } from '../lib/api'

interface ConversationItem {
  id: number
  employee_id: string
  session_key: string
  message: string
  reply: string
  created_at: string
}

interface ConversationsResult {
  items: ConversationItem[]
  total: number
}

interface EmployeeInfo {
  id: string
  name: string
  emoji: string
}

const PRESET_EMPLOYEES: EmployeeInfo[] = [
  { id: 'xiaoya', name: '小娅', emoji: '🤖' },
  { id: 'xiaodong', name: '小东', emoji: '🛡️' },
  { id: 'monica', name: 'Monica', emoji: '👩‍💼' },
]

export default function UserHistory() {
  const navigate = useNavigate()
  const [conversations, setConversations] = useState<ConversationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [employeeFilter, setEmployeeFilter] = useState<string>('')
  const [searching, setSearching] = useState(false)

  const fetchHistory = async (employeeId?: string) => {
    try {
      const params = new URLSearchParams()
      if (employeeId) params.append('employee_id', employeeId)
      params.append('limit', '100')

      const data = await fetchJSON<ConversationsResult>(`/api/user/history?${params}`)
      setConversations(data.items)
    } catch (err) {
      console.error('Failed to fetch conversation history:', err)
    } finally {
      setLoading(false)
    }
  }

  const handleSearch = async () => {
    if (!searchQuery.trim()) {
      fetchHistory(employeeFilter || undefined)
      return
    }

    setSearching(true)
    try {
      const data = await fetchJSON<ConversationsResult>(
        `/api/user/history/search?query=${encodeURIComponent(searchQuery)}&limit=100`
      )
      setConversations(data.items)
    } catch (err) {
      console.error('Search failed:', err)
    } finally {
      setSearching(false)
    }
  }

  useEffect(() => {
    fetchHistory()
  }, [])

  const handleEmployeeFilterChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const employeeId = e.target.value
    setEmployeeFilter(employeeId)
    fetchHistory(employeeId || undefined)
  }

  const handleContinueChat = (conversation: ConversationItem) => {
    navigate(`/chat?session=${conversation.session_key}`)
  }

  const formatTime = (isoString: string) => {
    const date = new Date(isoString)
    const now = new Date()
    const diff = now.getTime() - date.getTime()
    const hours = diff / (1000 * 60 * 60)
    const days = hours / 24

    if (hours < 1) return '刚刚'
    if (hours < 24) return `${Math.floor(hours)}小时前`
    if (days < 7) return `${Math.floor(days)}天前`
    return date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }

  const getEmployeeInfo = (employeeId: string) => {
    return PRESET_EMPLOYEES.find(e => e.id === employeeId) || { name: employeeId, emoji: '🤖' }
  }

  // Group by time
  const groupedConversations = conversations.reduce((acc, conv) => {
    const date = new Date(conv.created_at)
    const now = new Date()
    const isToday = date.toDateString() === now.toDateString()
    const yesterday = new Date(now)
    yesterday.setDate(yesterday.getDate() - 1)
    const isYesterday = date.toDateString() === yesterday.toDateString()

    let group = '更早'
    if (isToday) group = '今天'
    else if (isYesterday) group = '昨天'

    if (!acc[group]) acc[group] = []
    acc[group].push(conv)
    return acc
  }, {} as Record<string, ConversationItem[]>)

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="animate-spin text-primary" size={32} />
      </div>
    )
  }

  return (
    <div className="pb-8">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-text-primary">对话历史</h1>
        <p className="text-sm text-text-secondary mt-1">
          查看与所有 AI 员工的历史对话记录
        </p>
      </div>

      {/* Search & Filter */}
      <div className="mb-6 flex gap-3">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" size={18} />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSearch()}
            placeholder="搜索对话内容..."
            className="w-full pl-10 pr-4 py-2.5 bg-bg-secondary border border-border-subtle rounded-xl text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20 shadow-sm hover:shadow-md transition-all"
          />
        </div>
        <select
          value={employeeFilter}
          onChange={handleEmployeeFilterChange}
          className="px-4 py-2.5 bg-bg-secondary border border-border-subtle rounded-xl text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20 min-w-[140px] shadow-sm hover:shadow-md transition-all"
        >
          <option value="">全部员工</option>
          {PRESET_EMPLOYEES.map(emp => (
            <option key={emp.id} value={emp.id}>{emp.emoji} {emp.name}</option>
          ))}
        </select>
        <button
          onClick={handleSearch}
          disabled={searching}
          className="px-5 py-2.5 gradient-primary text-white rounded-xl text-sm font-semibold shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50"
        >
          {searching ? '搜索中...' : '搜索'}
        </button>
      </div>

      {/* Conversation List */}
      <div className="space-y-6">
        {conversations.length === 0 ? (
          <div className="text-center py-20">
            <MessageSquare className="mx-auto text-text-tertiary mb-4" size={48} />
            <p className="text-text-secondary">暂无对话记录</p>
            <button
              onClick={() => navigate('/')}
              className="mt-4 px-6 py-2 gradient-primary text-white rounded-xl text-sm font-semibold shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all"
            >
              去对话
            </button>
          </div>
        ) : (
          Object.entries(groupedConversations).map(([group, convs]) => (
            <div key={group}>
              <div className="flex items-center gap-2 mb-3">
                <Clock size={14} className="text-text-tertiary" />
                <span className="text-xs font-medium text-text-tertiary uppercase tracking-wider">{group}</span>
              </div>
              <div className="space-y-3">
                {convs.map(conv => {
                  const emp = getEmployeeInfo(conv.employee_id)
                  return (
                    <div
                      key={conv.id}
                      className="rounded-2xl bg-bg-secondary border border-border-subtle p-4 hover:border-primary/30 transition-all cursor-pointer"
                      onClick={() => handleContinueChat(conv)}
                    >
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-bg-tertiary flex items-center justify-center text-lg">
                            {emp.emoji}
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-text-primary">{emp.name}</div>
                            <div className="text-xs text-text-tertiary">{formatTime(conv.created_at)}</div>
                          </div>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            handleContinueChat(conv)
                          }}
                          className="px-3 py-1.5 bg-bg-tertiary text-text-secondary rounded-lg text-xs hover:bg-primary/10 hover:text-primary transition-all shadow-sm hover:shadow-md"
                        >
                          继续对话
                        </button>
                      </div>
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-2.5">
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10">
                            <User size={12} className="text-primary" />
                          </div>
                          <div className="flex-1 rounded-xl bg-bg-tertiary px-3 py-2 text-sm text-text-secondary">
                            {conv.message}
                          </div>
                        </div>
                        <div className="flex items-start gap-2.5">
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-bg-tertiary">
                            <MessageSquare size={12} className="text-text-tertiary" />
                          </div>
                          <div className="flex-1 rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2 text-sm text-text-primary">
                            {conv.reply}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
