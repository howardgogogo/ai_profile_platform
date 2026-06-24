import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Plus,
  Send,
  Square,
  Loader2,
  MessageSquare,
  Bot,
  User,
  ChevronRight,
  ChevronDown,
  Paperclip,
  X,
  FileText,
  Copy,
  Check,
  Trash2,
  Pencil,
  Clock,
  Search,
} from 'lucide-react'
import MarkdownContent from '../components/MarkdownContent'
import { useNotifications } from '../components/NotificationProvider'
import { useToast } from '../components/ToastProvider'
import {
  getSession,
  sendChatMessage,
  listSlashCommands,
  uploadFileToWorkspace,
  isLoggedIn,
  listSessions,
  deleteSession,
  updateSessionTitle,
  fetchJSON,
  listEmployees,
  connectChatSocket,
  getChatSocket,
  visibleAssistantContent,
  visibleSessionMessages,
} from '../lib/api'
import type { SessionDetail, Session, ChatHistoryMessage } from '../lib/api'
import {
  buildSlashCommandItems,
  CATEGORY_LABELS,
  filterSlashCommands,
  getSlashQuery,
  type SlashCommandItem,
} from '../lib/slashCommands'
import type { AIEmployee } from '../types/aistaff'
import ConfirmModal from '../components/ConfirmModal'

interface EmployeeInfo {
  id: string
  name: string
  emoji: string
}

/** 带橙色光线的发光灯泡图标 */
function GlowingBulb({ size = 12, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      {/* 放射的橙色光线 */}
      <g stroke="#f97316" strokeWidth={1.6} className="origin-center [animation:bulb-pulse_1.8s_ease-in-out_infinite]">
        <line x1="12" y1="1.5" x2="12" y2="4" />
        <line x1="4.5" y1="4.5" x2="6.2" y2="6.2" />
        <line x1="1.5" y1="12" x2="4" y2="12" />
        <line x1="4.5" y1="19.5" x2="6.2" y2="17.8" />
        <line x1="19.5" y1="4.5" x2="17.8" y2="6.2" />
        <line x1="22.5" y1="12" x2="20" y2="12" />
        <line x1="19.5" y1="19.5" x2="17.8" y2="17.8" />
      </g>
      {/* 灯泡本体 */}
      <path
        d="M9 18h6M10 21h4"
        stroke="#f97316"
        strokeWidth={1.6}
      />
      <path
        d="M12 3a6 6 0 0 0-4 10.5c.7.7 1.2 1.5 1.4 2.5h5.2c.2-1 .7-1.8 1.4-2.5A6 6 0 0 0 12 3Z"
        fill="#fde68a"
        fillOpacity={0.55}
        stroke="#f97316"
        strokeWidth={1.6}
      />
    </svg>
  )
}

const PRESET_EMPLOYEES: EmployeeInfo[] = [
  { id: 'xiaoya', name: '小娅', emoji: '🤖' },
  { id: 'xiaodong', name: '小东', emoji: '🛡️' },
  { id: 'monica', name: 'Monica', emoji: '👩‍💼' },
]

interface PendingFile {
  id: string
  file: File
  name: string
  isImage: boolean
  previewUrl?: string
}

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; name: string; path: string; media_type: string }
  | { type: 'file'; name: string; path: string; media_type?: string }

interface ConversationItem {
  id: string
  source: string
  model: string
  title: string | null
  started_at: number
  ended_at: number | null
  last_active: number
  message_count: number
  tool_call_count: number
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_write_tokens: number
  reasoning_tokens: number
  billing_provider: string | null
  estimated_cost_usd: number
  actual_cost_usd: number | null
  cost_status: string
  preview: string
  snippet?: string
  matched_message_id?: number | null
  is_active: boolean
  thread_session_count: number
  // Legacy compatibility fields (may not exist in actual response)
  employee_id?: string
  session_key?: string
  message?: string
  reply?: string
  created_at?: string
}

interface ConversationsResult {
  sessions: ConversationItem[]
  total: number
}

interface EarlierItem {
  id: string
  preview?: string | null
  title?: string | null
  updated_at?: string | null
  last_active?: number
  started_at?: number
  isSession: boolean
  sessionData?: Session
  convData?: ConversationItem
}

function normalizeSearchText(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase() : ''
}

/**
 * 从 run.failed / run.error 事件里稳健提取可读的错误文案。
 *
 * 后端 chat-run-socket 在不同失败路径下，error 字段形态不一：
 *   - 字符串：`error: "Upstream 429: ..."` / `error: err.message`
 *   - 对象：上游透传的 `{ error: { message, type, code } }`
 *   - 顶层 message：`{ message: "..." }`
 * 只取 `data.error?.message` 会漏掉字符串形态，导致真实原因（如额度超限）
 * 被笼统的 "Chat error" 吞掉。这里按优先级逐一尝试。
 */
function extractRunErrorMessage(data: any): string {
  const err = data?.error
  if (typeof err === 'string' && err.trim()) return err.trim()
  if (err && typeof err === 'object') {
    if (typeof err.message === 'string' && err.message.trim()) return err.message.trim()
    // 上游可能再嵌一层 error.error.message
    if (typeof err.error?.message === 'string' && err.error.message.trim()) return err.error.message.trim()
  }
  if (typeof data?.message === 'string' && data.message.trim()) return data.message.trim()
  return 'Chat error'
}

function itemMatchesSearch(item: EarlierItem, query: string): boolean {
  const normalizedQuery = query.trim().toLowerCase()
  if (!normalizedQuery) return true

  const fields = [
    item.id,
    item.title,
    item.preview,
    item.sessionData?.key,
    item.sessionData?.title,
    item.sessionData?.preview,
    item.convData?.title,
    item.convData?.preview,
    item.convData?.snippet,
  ]

  return fields.some(field => normalizeSearchText(field).includes(normalizedQuery))
}

function isItemForEmployee(item: EarlierItem, employeeId: string): boolean {
  if (!employeeId) return true
  return getAgentIdFromKey(item.id) === employeeId
}

function isWorkingItem(item: EarlierItem, workingSessions: Set<string>): boolean {
  return item.isSession && item.sessionData ? workingSessions.has(item.sessionData.key) : workingSessions.has(item.id)
}

function sortEarlierItems(a: EarlierItem, b: EarlierItem): number {
  const aTime = a.updated_at ? new Date(a.updated_at).getTime() : (a.last_active ? a.last_active * 1000 : 0)
  const bTime = b.updated_at ? new Date(b.updated_at).getTime() : (b.last_active ? b.last_active * 1000 : 0)
  return bTime - aTime
}

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/')
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function getAgentIdFromKey(key: string): string {
  const parts = key.split(':')
  if (parts.length >= 2 && parts[0] === 'agent') return parts[1]
  return 'main'
}

function getEmployeeIdForSession(key: string, sessions: { key: string; employeeId?: string }[]): string {
  const session = sessions.find(s => s.key === key)
  return session?.employeeId || getAgentIdFromKey(key)
}

function getUploadDir(agentId: string): string {
  if (agentId === 'main') return 'workspace/uploads'
  return `workspace-${agentId}/uploads`
}

function formatTime(isoOrTimestamp: string | number | null): string {
  if (!isoOrTimestamp) return ''
  const num = Number(isoOrTimestamp)
  const isSeconds = num > 1e9 && num < 1e13
  const d = isSeconds ? new Date(num * 1000) : new Date(isoOrTimestamp)
  if (isNaN(d.getTime())) return ''
  const now = new Date()
  const isToday = d.toDateString() === now.toDateString()
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (isToday) return time
  return `${d.getMonth() + 1}/${d.getDate()} ${time}`
}

function formatToolInput(input: unknown): string {
  if (typeof input === 'string') return input
  if (input && typeof input === 'object') {
    try {
      return JSON.stringify(input, null, 2)
    } catch {
      return String(input)
    }
  }
  return String(input)
}

/**
 * 从 message.delta 累积的原始流式文本中提取 <thinking>/<think>/<reasoning> 块内的
 * 内容。某些上游模型不发独立的 reasoning.delta 事件，而是把推理内嵌在 message.delta
 * 的 text 里，用 `<thinking>...</thinking>` 包起来。这里把这些块拼起来给思考气泡，
 * 剩下的可见内容由 visibleAssistantContent(streaming) 走剥离逻辑。
 */
function extractStreamingThinking(raw: string): string {
  if (!raw) return ''
  const out: string[] = []
  const pattern = /<\s*(think|thinking|reasoning)\b[^>]*>([\s\S]*?)(?:<\s*\/\s*\1\s*>|$)/gi
  let match: RegExpExecArray | null
  while ((match = pattern.exec(raw)) !== null) {
    out.push(match[2])
  }
  return out.join('').trim()
}

async function copyToClipboard(text: string): Promise<boolean> {
  // Prefer the async Clipboard API, but fall back to execCommand for
  // insecure contexts (http://, non-localhost) where navigator.clipboard
  // is undefined or writeText() rejects.
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // fall through to legacy path
    }
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '0'
    textarea.style.left = '0'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

async function loadSessionMessages(key: string): Promise<SessionDetail['messages']> {
  // All messages are stored in Hermes sessions, regardless of session type
  try {
    const detail = await getSession(key)
    return visibleSessionMessages(detail.messages || [])
  } catch {
    return []
  }
}

export default function Chat() {
  const { registerPendingSession, clearPendingSession } = useNotifications()
  const { showToast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()

  // Session list state
  const [sessions, setSessions] = useState<Session[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [renamingSessionKey, setRenamingSessionKey] = useState<string | null>(null)
  const [renameInput, setRenameInput] = useState('')

  // Chat
  const [messages, setMessages] = useState<SessionDetail['messages']>([])
  const [chatLoading, setChatLoading] = useState(false)
  const [input, setInput] = useState('')
  const [inputVersion, setInputVersion] = useState(0) // 用于触发input更新
  const [sending, setSending] = useState(false)
  const inputUpdateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [error, setError] = useState('')
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value
    // 立即更新本地状态，保持输入响应
    setInput(value)
    // 防抖处理，避免频繁触发重渲染
    if (inputUpdateTimerRef.current) {
      clearTimeout(inputUpdateTimerRef.current)
    }
    inputUpdateTimerRef.current = setTimeout(() => {
      setInputVersion(v => v + 1)
    }, 150)
  }
  const [transientToolName, setTransientToolName] = useState('')
  const [transientToolInput, setTransientToolInput] = useState<unknown>(null)
  const [workingSessions, setWorkingSessions] = useState<Set<string>>(new Set())
  const [streamingText, setStreamingTextState] = useState('')
  const rawStreamTextRef = useRef('')
  const targetTextRef = useRef('')
  const typewriterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // 正文打字机：displayedAnswer 始终落后于已到达的 streamingText（targetTextRef），
  // 按固定节奏追赶，让回答气泡与思考气泡一样逐字铺开，而非随 delta 突进。
  const [displayedAnswer, setDisplayedAnswer] = useState('')
  const displayedAnswerRef = useRef('')
  const [answerTyping, setAnswerTyping] = useState(false)

  const setStreamingText = useCallback((text: string) => {
    setStreamingTextState(text)
    rawStreamTextRef.current = ''
    targetTextRef.current = ''
    displayedAnswerRef.current = ''
    setDisplayedAnswer('')
    setAnswerTyping(false)
    if (typewriterTimerRef.current) {
      clearInterval(typewriterTimerRef.current)
      typewriterTimerRef.current = null
    }
  }, [])

  // 启动正文打字机：固定节奏逐字推进，积压较多时小幅加速追赶（封顶 3 字/拍）。
  const startAnswerTyper = useCallback(() => {
    if (typewriterTimerRef.current) return
    setAnswerTyping(true)
    typewriterTimerRef.current = setInterval(() => {
      const full = targetTextRef.current
      const cur = displayedAnswerRef.current
      if (cur.length >= full.length) return
      const lag = full.length - cur.length
      const step = lag > 240 ? 3 : lag > 80 ? 2 : 1
      const next = full.slice(0, cur.length + step)
      displayedAnswerRef.current = next
      setDisplayedAnswer(next)
    }, 28)
  }, [])

  // 一次性补齐剩余正文并停止定时器：run 结束时调用，避免最后一段滞后。
  const flushAnswerTyper = useCallback(() => {
    setAnswerTyping(false)
    if (typewriterTimerRef.current) {
      clearInterval(typewriterTimerRef.current)
      typewriterTimerRef.current = null
    }
    const full = targetTextRef.current
    if (displayedAnswerRef.current !== full) {
      displayedAnswerRef.current = full
      setDisplayedAnswer(full)
    }
  }, [])

  // 仅更新可见正文，不清空原始累积器（rawStreamTextRef）。
  // handleMessageDelta 需要跨多个 delta 累积原始文本，才能正确剥离内嵌的
  // <thinking> 标签；若用 setStreamingText 会把累积器清掉，导致被切分的标签
  // 片段泄漏进正文气泡、出现「思考时下面闪现文字」的抖动。
  // 同时更新打字机目标并启动逐字推进。
  const patchStreamingText = useCallback((text: string) => {
    setStreamingTextState(text)
    targetTextRef.current = text
    startAnswerTyper()
  }, [startAnswerTyper])

  // Thinking / reasoning state
  const [thinkingContent, setThinkingContent] = useState('')
  const thinkingContentRef = useRef('')
  const [thinkingCollapsed, setThinkingCollapsed] = useState(true)
  const [expandedThinkingMsgIdx, setExpandedThinkingMsgIdx] = useState<number | null>(null)
  // 打字机显示游标：displayedThinking 始终落后于 thinkingContent，按固定节奏追赶，
  // 让思考气泡呈现稳定的逐字效果。节奏由前端控制，不受网络/服务端定时器抖动影响。
  const [displayedThinking, setDisplayedThinking] = useState('')
  const displayedThinkingRef = useRef('')
  const thinkingTyperRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // 打字机是否正在逐字推进——用于控制打字光标显隐
  const [thinkingTyping, setThinkingTyping] = useState(false)
  // 正文（最终回答）是否已开始流式。打字机追上全文后，若已开始正文则折叠思考气泡；
  // 若尚未开始则保持展开继续铺，避免思考被提前截断。
  const answerStartedRef = useRef(false)
  const clearThinking = useCallback(() => {
    setThinkingContent('')
    thinkingContentRef.current = ''
    setDisplayedThinking('')
    displayedThinkingRef.current = ''
    setThinkingCollapsed(false)
    setThinkingTyping(false)
    answerStartedRef.current = false
    if (thinkingTyperRef.current) {
      clearInterval(thinkingTyperRef.current)
      thinkingTyperRef.current = null
    }
  }, [])

  // 一次性补齐剩余文本并停止定时器：最终回答开始 / 结束时调用
  const flushThinkingTyper = useCallback(() => {
    setThinkingTyping(false)
    if (thinkingTyperRef.current) {
      clearInterval(thinkingTyperRef.current)
      thinkingTyperRef.current = null
    }
    const full = thinkingContentRef.current
    if (displayedThinkingRef.current !== full) {
      displayedThinkingRef.current = full
      setDisplayedThinking(full)
    }
  }, [])

  // 启动打字机：固定节奏逐字推进，让思考内容稳定地「打」出来，而不是整段瞬间闪现。
  // 积压较多时小幅加速追赶（封顶 3 字/拍），既避免超长思考等太久，又保留可见的逐字感。
  // 追上全文后保持空转等后续 delta；折叠只由 run 结束/手动触发，避免与正文流式拉锯抖动。
  const startThinkingTyper = useCallback(() => {
    if (thinkingTyperRef.current) return
    setThinkingTyping(true)
    thinkingTyperRef.current = setInterval(() => {
      const full = thinkingContentRef.current
      const cur = displayedThinkingRef.current
      if (cur.length >= full.length) return
      const lag = full.length - cur.length
      const step = lag > 240 ? 3 : lag > 80 ? 2 : 1
      const next = full.slice(0, cur.length + step)
      displayedThinkingRef.current = next
      setDisplayedThinking(next)
    }, 28)
  }, [])

  // 正文（最终回答）已开始流式。思考气泡保持展开（与回答气泡并存），
  // 不再折叠——折叠统一交给 run 结束，彻底消除展开/折叠拉锯导致的闪烁抖动。
  const markAnswerStarted = useCallback(() => {
    answerStartedRef.current = true
  }, [])

  // Files
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)

  // New session
  const [showNewSession, setShowNewSession] = useState(false)
  const [sessionEmployees, setSessionEmployees] = useState<AIEmployee[]>([])
  const [sessionEmployeesLoading, setSessionEmployeesLoading] = useState(false)
  const [defaultEmployeeId, setDefaultEmployeeId] = useState('')
  const [showAgentDropdown, setShowAgentDropdown] = useState(false)
  const agentDropdownRef = useRef<HTMLDivElement>(null)
  const [slashCommands, setSlashCommands] = useState<SlashCommandItem[]>(buildSlashCommandItems([]))
  const [slashActiveIndex, setSlashActiveIndex] = useState(0)

  // AI Employee selection (for avatar map in session list)
  const [employeeAvatarMap, setEmployeeAvatarMap] = useState<Record<string, { avatar: string; emoji: string; name: string }>>({})
  const [employeesLoaded, setEmployeesLoaded] = useState(false)

  // History view
  const [conversations, setConversations] = useState<ConversationItem[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [historyOffset, setHistoryOffset] = useState(0)
  const [hasMoreHistory, setHasMoreHistory] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [employeeFilter, setEmployeeFilter] = useState<string>('')
  const [employeeDropdownOpen, setEmployeeDropdownOpen] = useState(false)
  const employeeDropdownRef = useRef<HTMLDivElement>(null)
  const historyListRef = useRef<HTMLDivElement>(null)
  const [, setSearching] = useState(false)
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [deleteSessionTarget, setDeleteSessionTarget] = useState<string | null>(null)
  const [deletingSession, setDeletingSession] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [activeSessionKey, setActiveSessionKey] = useState<string | null>(null)
  const activeSessionKeyRef = useRef<string | null>(null)
  const slashMenuRef = useRef<HTMLDivElement>(null)
  const historyRequestIdRef = useRef(0)

  const loadEmployees = useCallback(async () => {
    try {
      const result = await listEmployees()
      // Build avatar map for session list
      const avatarMap: Record<string, { avatar: string; emoji: string; name: string }> = {}
      result.employees.forEach((emp: any) => {
        avatarMap[emp.id] = {
          avatar: emp.avatar || '/aistaff/default.png',
          emoji: emp.emoji || '🤖',
          name: emp.name,
        }
      })
      setEmployeeAvatarMap(avatarMap)
    } catch (err) {
      console.error('Failed to load employees:', err)
    } finally {
      setEmployeesLoaded(true)
    }
  }, [])

  const scrollRafRef = useRef<ReturnType<typeof requestAnimationFrame> | null>(null)
  const scrollToBottom = useCallback(() => {
    // 用 rAF 合并同一帧内的多次滚动请求，避免流式高频更新时卡顿。
    if (scrollRafRef.current) return
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
    })
  }, [])

  // Load sessions
  const loadSessions = useCallback(async () => {
    setSessionsLoading(true)
    try {
      const result = await listSessions()
      // Sort by updated_at descending (most recent first)
      const sorted = [...result].sort((a, b) => {
        const aTime = a.updated_at ? new Date(a.updated_at).getTime() : 0
        const bTime = b.updated_at ? new Date(b.updated_at).getTime() : 0
        return bTime - aTime
      })
      setSessions(sorted)
    } catch {
      setSessions([])
    } finally {
      setSessionsLoading(false)
    }
  }, [])

  const loadEmployeesCatalog = useCallback(async () => {
    try {
      const result = await listEmployees()
      // Only show published employees for new sessions
      const publishedEmployees = result.employees.filter((emp: any) => emp.status === 'published')
      // Transform API response to AIEmployee format (same as loadEmployees)
      const employeeList = publishedEmployees.map((emp: any) => ({
        id: emp.id,
        name: emp.name,
        role: emp.role,
        avatar: emp.avatar || '/aistaff/default.png',
        emoji: emp.emoji || '🤖',
        bio: emp.bio || '',
        persona: {
          description: emp.persona?.description || '',
          personality: emp.persona?.personality || [],
          tone: emp.persona?.tone || '',
          expertise: emp.persona?.expertise || [],
        },
        status: 'active' as const,
        isCore: emp.is_core || false,
        capabilities: {
          skills: [],
          knowledgeBase: false,
          channels: [],
        },
      }))
      setSessionEmployees(employeeList)
      if (employeeList.length > 0) {
        setDefaultEmployeeId(employeeList[0].id)
      }
    } catch {
      setSessionEmployees([])
    }
  }, [])

  useEffect(() => {
    scrollToBottom()
  }, [messages, scrollToBottom])

  // 流式输出（思考气泡逐字 / 正文逐字）期间持续滚动到底部，避免新内容被输入框遮住。
  // messages 不变，所以上面的 effect 不会触发；这里单独监听流式 state。
  // 正文监听 displayedAnswer（打字机当前铺到的位置），而非 streamingText（已到达全文），
  // 这样滚动节奏与逐字铺开一致。
  useEffect(() => {
    if (displayedAnswer || displayedThinking || thinkingContent) {
      scrollToBottom()
    }
  }, [displayedAnswer, displayedThinking, thinkingContent, scrollToBottom])

  useEffect(() => {
    loadEmployeesCatalog()
    loadSessions()
    loadEmployees()
  }, [loadEmployeesCatalog, loadSessions, loadEmployees])


  useEffect(() => {
    if (!showAgentDropdown) return
    const handler = (e: MouseEvent) => {
      if (agentDropdownRef.current && !agentDropdownRef.current.contains(e.target as Node)) {
        setShowAgentDropdown(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showAgentDropdown])

  useEffect(() => {
    if (!employeeDropdownOpen) return
    const handler = (e: MouseEvent) => {
      if (employeeDropdownRef.current && !employeeDropdownRef.current.contains(e.target as Node)) {
        setEmployeeDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [employeeDropdownOpen])

  useEffect(() => {
    let cancelled = false
    const agentId = activeSessionKey ? getEmployeeIdForSession(activeSessionKey, sessions) : undefined

    const fetchSlashCommands = async () => {
      try {
        const result = await listSlashCommands(agentId)
        if (!cancelled) {
          const commands = buildSlashCommandItems(result.commands || [])
          setSlashCommands(commands)
        }
      } catch (err) {
        console.error('Failed to load slash commands:', err)
        if (!cancelled) {
          setSlashCommands([])
        }
      }
    }

    fetchSlashCommands()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    // Always load history on page load (for unified sidebar view)
    // If employeeFilter is set (from startNewSession), use it; otherwise load all
    fetchHistory(employeeFilter || undefined)
  }, [employeeFilter])

  useEffect(() => {
    const sessionKey = searchParams.get('session')
    if (sessionKey) {
      // If the session from URL is not in conversations, add it to the front
      if (!conversations.some(c => c.id === sessionKey)) {
        // Create a placeholder conversation item for the newly created session
        const newConversation: ConversationItem = {
          id: sessionKey,
          source: 'api_server',
          model: '',
          title: null,
          started_at: Math.floor(Date.now() / 1000),
          ended_at: null,
          last_active: Math.floor(Date.now() / 1000),
          message_count: 0,
          tool_call_count: 0,
          input_tokens: 0,
          output_tokens: 0,
          cache_read_tokens: 0,
          cache_write_tokens: 0,
          reasoning_tokens: 0,
          billing_provider: null,
          estimated_cost_usd: 0,
          actual_cost_usd: null,
          cost_status: '',
          preview: '',
          is_active: false,
          thread_session_count: 1,
        }
        setConversations(prev => [newConversation, ...prev])
      }
      loadSession(sessionKey)
    } else if (!loadingHistory && conversations.length > 0) {
      // Auto-select the most recent conversation if no session specified
      const sorted = [...conversations].sort((a, b) => b.last_active - a.last_active)
      if (sorted.length > 0) {
        const mostRecent = sorted[0]
        setSearchParams({ session: mostRecent.id })
        loadSession(mostRecent.id)
      }
    }
  }, [searchParams, loadingHistory])

  // Infinite scroll for history
  useEffect(() => {
    const container = historyListRef.current
    if (!container) return

    const handleScroll = () => {
      if (!loadingMore && hasMoreHistory && searchQuery.trim() === '') {
        const { scrollTop, scrollHeight, clientHeight } = container
        if (scrollTop + clientHeight >= scrollHeight - 50) {
          fetchHistory(employeeFilter || undefined, true)
        }
      }
    }

    container.addEventListener('scroll', handleScroll)
    return () => container.removeEventListener('scroll', handleScroll)
  }, [loadingMore, hasMoreHistory, searchQuery, employeeFilter])

  // History view functions
  const fetchHistory = async (employeeId?: string, append = false) => {
    const requestId = ++historyRequestIdRef.current
    if (append) {
      setLoadingMore(true)
    } else {
      setLoadingHistory(true)
      setHistoryOffset(0)
    }
    try {
      const offset = append ? historyOffset : 0
      const params = new URLSearchParams()
      if (employeeId) params.append('employee_id', employeeId)
      params.append('limit', '20')
      params.append('offset', String(offset))

      const data = await fetchJSON<ConversationsResult>(`/api/employee/sessions/conversations?${params}`)
      // Ignore stale responses from outdated requests
      if (requestId !== historyRequestIdRef.current) {
        return
      }
      if (append) {
        setConversations(prev => [...prev, ...data.sessions])
        setHistoryOffset(prev => prev + data.sessions.length)
      } else {
        setConversations(data.sessions)
        setHistoryOffset(data.sessions.length)
        // Auto-select first conversation when not appending and employeeFilter is set
        if (data.sessions.length > 0 && employeeFilter) {
          const firstSession = data.sessions[0]
          setSearchParams({ session: firstSession.id })
          loadSession(firstSession.id)
        }
      }
      setHasMoreHistory(data.sessions.length === 20)
    } catch (err) {
      console.error('Failed to fetch conversation history:', err)
    } finally {
      setLoadingHistory(false)
      setLoadingMore(false)
    }
  }

  const handleSearch = async (query?: string) => {
    const q = query !== undefined ? query : searchQuery
    const searchRequestId = ++historyRequestIdRef.current
    if (!q.trim()) {
      fetchHistory(employeeFilter || undefined)
      return
    }

    setSearching(true)
    try {
      const params = new URLSearchParams({
        query: q,
        limit: '20',
      })
      if (employeeFilter) params.append('employee_id', employeeFilter)
      const data = await fetchJSON<{ results: ConversationItem[] }>(
        `/api/employee/sessions/search?${params}`,
        { method: 'GET' }
      )
      if (searchRequestId !== historyRequestIdRef.current) return
      setConversations(data.results)
    } catch (err) {
      console.error('Search failed:', err)
    } finally {
      setSearching(false)
    }
  }

  const handleEmployeeFilterChange = (employeeId: string) => {
    setEmployeeFilter(employeeId)
    // Clear current session and sessions when changing filter
    // (fetchHistory is called by useEffect([employeeFilter]) below)
    setSearchParams({})
    setMessages([])
    setSessions([])
    activeSessionKeyRef.current = ''
    setActiveSessionKey('')
  }

  const handleContinueChat = (conversation: ConversationItem) => {
    setSearchParams({ session: conversation.id })
    loadSession(conversation.id)
  }

  const formatTimeRelative = (isoString: string) => {
    const date = new Date(isoString)
    if (isNaN(date.getTime())) return ''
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

  const loadSession = async (key: string) => {
    // Clear all streaming state when switching sessions to prevent stale thinking bubble
    clearThinking()
    setStreamingText('')
    setTransientToolName('')
    setSending(false)
    sseCompletedRef.current = false
    activeSessionKeyRef.current = key
    setActiveSessionKey(key)
    setChatLoading(true)
    setError('')
    // Revoke blob URLs before clearing pendingFiles to prevent ERR_FILE_NOT_FOUND
    pendingFiles.forEach(pf => {
      if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl)
    })
    setPendingFiles([])

    // Check if this is an AI employee session (format: "agent:{employeeId}:session-{timestamp}")
    const isEmployeeSession = key.startsWith('agent:')

    if (isEmployeeSession) {
      // Messages are stored in Hermes sessions, not employee sessions API
      try {
        const detail = await getSession(key)
        setMessages(visibleSessionMessages(detail.messages || []))
      } catch (err: any) {
        console.error('Failed to load employee session:', err)
        setMessages([])
      }
    } else {
      // Load from OpenClaw sessions API
      try {
        const detail = await getSession(key)
        setMessages(visibleSessionMessages(detail.messages || []))
      } catch (err: any) {
        setMessages([])
        setError(err?.message || '加载会话失败')
      }
    }

    setChatLoading(false)
  }

  const handleNewSession = async () => {
    setShowNewSession(true)
    setSessionEmployeesLoading(true)
    try {
      await loadEmployeesCatalog()
    } catch {
      setSessionEmployees([])
    } finally {
      setSessionEmployeesLoading(false)
    }
  }

  const startNewSession = (employeeId: string) => {
    const key = `agent:${employeeId}:session-${Date.now()}`
    activeSessionKeyRef.current = key
    // Revoke blob URLs before clearing pendingFiles to prevent ERR_FILE_NOT_FOUND
    pendingFiles.forEach(pf => {
      if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl)
    })
    setMessages([])
    setPendingFiles([])
    setShowNewSession(false)
    setError('')
    setSearchParams({ session: key })
    setConversations([])
    setEmployeeFilter(employeeId)
    setTimeout(() => inputRef.current?.focus(), 100)
    loadSessions()
  }

  const handleDeleteSession = async (key: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setDeleteSessionTarget(key)
  }

  const confirmDeleteSession = async () => {
    if (!deleteSessionTarget) return
    setDeletingSession(true)
    try {
      await deleteSession(deleteSessionTarget)
      loadSessions()
      if (activeSessionKeyRef.current === deleteSessionTarget) {
        setMessages([])
        setSearchParams({})
        activeSessionKeyRef.current = null
        setActiveSessionKey(null)
      }
    } catch (err: any) {
      showToast({ message: err?.message || '删除失败', type: 'error' })
    } finally {
      setDeletingSession(false)
      setDeleteSessionTarget(null)
    }
  }

  const handleStartRename = (session: Session, e: React.MouseEvent) => {
    e.stopPropagation()
    setRenamingSessionKey(session.key)
    setRenameInput(session.title || session.key.split(':').pop() || '')
  }

  const handleRenameSubmit = async (key: string) => {
    try {
      await updateSessionTitle(key, renameInput.trim())
      setRenamingSessionKey(null)
      loadSessions()
    } catch (err: any) {
      showToast({ message: err?.message || '重命名失败', type: 'error' })
    }
  }

  // File handling
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files) return
    addFiles(Array.from(files))
    e.target.value = ''
  }

  const addFiles = (files: File[]) => {
    const newPending: PendingFile[] = files.map(file => {
      const isImg = isImageFile(file)
      const pf: PendingFile = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        name: file.name,
        isImage: isImg,
      }
      if (isImg) {
        pf.previewUrl = URL.createObjectURL(file)
      }
      return pf
    })
    setPendingFiles(prev => [...prev, ...newPending])
  }

  const removePendingFile = (id: string) => {
    setPendingFiles(prev => {
      const removed = prev.find(f => f.id === id)
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl)
      return prev.filter(f => f.id !== id)
    })
  }

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return
    const imageFiles: File[] = []
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile()
        if (file) imageFiles.push(file)
      }
    }
    if (imageFiles.length > 0) {
      addFiles(imageFiles)
    }
  }

  const handleStop = () => {
    const sessionKey = activeSessionKey || activeSessionKeyRef.current
    if (!sessionKey || !sending) return
    const socket = getChatSocket()
    if (!socket) return
    socket.emit('abort', { session_id: sessionKey })
    // Immediately unlock the UI — don't wait for server's upstream stop +
    // syncFromHermes round-trip (which can take 5–15s). The server keeps
    // running the cleanup in the background and will emit `abort.completed`
    // once messages are synced; that handler refreshes the message list.
    if (sseFinalTimerRef.current) clearTimeout(sseFinalTimerRef.current)
    setStreamingText('')
    clearThinking()
    setTransientToolName('')
    setSending(false)
    sseCompletedRef.current = true
    setWorkingSessions(prev => {
      const next = new Set(prev)
      next.delete(sessionKey)
      return next
    })
  }

  const handleSend = async () => {
    const text = input.trim()
    if ((!text && pendingFiles.length === 0) || !activeSessionKey || sending) return

    setSending(true)
    setError('')
    sseCompletedRef.current = false

    try {
      const agentId = getEmployeeIdForSession(activeSessionKey || activeSessionKeyRef.current!, sessions)
      const uploadDir = getUploadDir(agentId)

      // Build ContentBlock[] for files
      const contentBlocks: ContentBlock[] = []
      if (text) {
        contentBlocks.push({ type: 'text', text })
      }
      for (const pf of pendingFiles) {
        const result = await uploadFileToWorkspace(pf.file, uploadDir, agentId)
        if (pf.isImage) {
          contentBlocks.push({ type: 'image', name: pf.name, path: result.path, media_type: pf.file.type })
        } else {
          contentBlocks.push({ type: 'file', name: pf.name, path: result.path, media_type: pf.file.type })
        }
      }

      // Display: show text in message bubble (attachments shown separately)
      const displayParts: string[] = []
      if (text) displayParts.push(text)

      const userMsg: typeof messages[0] = {
        role: 'user',
        content: displayParts.join('\n'),
        displayContent: displayParts.join('\n'),
        attachments: contentBlocks.filter(b => b.type === 'image' || b.type === 'file'),
        timestamp: new Date().toISOString(),
      }
      setMessages(prev => [...prev, userMsg])
      setInput('')
      pendingFiles.forEach(pf => {
        if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl)
      })
      setPendingFiles([])

      setStreamingText('')

      const sessionKey = activeSessionKey || activeSessionKeyRef.current

      const baselineAssistantCount = messages.filter(msg => msg.role === 'assistant').length
      if (sessionKey) baselineAssistantCountRef.current.set(sessionKey, baselineAssistantCount)
      if (sessionKey) registerPendingSession(sessionKey, baselineAssistantCount)

      if (sessionKey) {
        const agentId = getEmployeeIdForSession(sessionKey, sessions)
        const profile = agentId === 'main' ? undefined : agentId
        // Send as ContentBlock[] with file/image references
        const hasFiles = contentBlocks.some(b => b.type === 'image' || b.type === 'file')
        await sendChatMessage(sessionKey, hasFiles ? contentBlocks : text, profile)
      }
    } catch (err: any) {
      const sessionKey = activeSessionKey || activeSessionKeyRef.current
      if (sessionKey) clearPendingSession(sessionKey)
      setError(err?.message || '发送失败')
      setSending(false)
    }
  }

  const sseCompletedRef = useRef(false)
  const sseFinalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // 记录每个会话本轮发送前的可见 assistant 消息数，供 run.completed 判断服务端
  // 是否已持久化新回复（避免把尚未落库的回复用旧列表覆盖掉）。
  const baselineAssistantCountRef = useRef<Map<string, number>>(new Map())

  useEffect(() => {
    if (!isLoggedIn()) return

    // Extract profile (employeeId) from active session for multi-gateway routing
    const agentId = activeSessionKey ? getEmployeeIdForSession(activeSessionKey, sessions) : 'main'
    const profile = agentId === 'main' ? undefined : agentId
    const sessionId = activeSessionKey || activeSessionKeyRef.current
    const socket = connectChatSocket(profile, sessionId)
    if (!socket) return

    const handleResumed = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return

      if (data.messages && data.messages.length > 0) {
        setMessages(visibleSessionMessages(data.messages))
      }

      sseCompletedRef.current = !data.isWorking
      if (data.isWorking) {
        setSending(true)
        setWorkingSessions(prev => new Set(prev).add(data.session_id))
      } else {
        setWorkingSessions(prev => {
          const next = new Set(prev)
          next.delete(data.session_id)
          return next
        })
      }
    }

    const handleRunStarted = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id === currentKey || !currentKey) {
        clearThinking()
        setStreamingText('')
        setTransientToolName('')
        setTransientToolInput(null)
        setSending(true)
        // run 真正开始：清掉 sendChatMessage 30s 超时抛出的误报 "Chat timeout"
        setError('')
      }
      // Track all working sessions regardless of current view
      setWorkingSessions(prev => new Set(prev).add(data.session_id))
    }

    const handleThinkingDelta = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return
      if (sseCompletedRef.current) return
      const text = data.delta || data.text || ''
      if (text) {
        thinkingContentRef.current += text
        setThinkingContent(thinkingContentRef.current)
        // 始终保持展开并启动打字机；不再因正文开始而折叠，避免展开/折叠拉锯抖动。
        setThinkingCollapsed(false)
        startThinkingTyper()
      }
    }

    // reasoning.available（整段思考，非流式增量）——兜底直填。
    // 正常情况下网关已将其转成逐字 reasoning.delta，此 handler 仅作兜底。
    // 某些模型（如 GLM 系）会重复发送 reasoning.available，多次到达改为累加
    // （换行分隔）而非覆盖，避免互相冲掉。始终展开 + 启动打字机；不折叠。
    const handleReasoningAvailable = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return
      if (sseCompletedRef.current) return
      const text = data.text || data.delta || ''
      if (!text) return
      const prev = thinkingContentRef.current
      const next = prev ? `${prev}\n${text}` : text
      thinkingContentRef.current = next
      setThinkingContent(next)
      // 始终保持展开并启动打字机；不再因正文开始而折叠。
      setThinkingCollapsed(false)
      startThinkingTyper()
    }

    // 网关逐字推完 reasoning.delta 后发送。注意：GLM 等模型把整段思考作为
    // reasoning.available 一次性发出，服务器立刻转成 reasoning.delta + reasoning.done，
    // 两条事件间隔仅几毫秒。若在这里立刻 flush + 折叠，气泡刚展开就被塌回，打字机
    // 根本来不及逐字铺开（表现为思考内容只在一个小折叠条里闪一下）。
    // 因此这里不再 flush/折叠：保持展开，让前端打字机按自己的节奏把思考逐字铺完。
    // 折叠交给「正文开始流式」(handleMessageDelta) 或「run 结束」(clearThinking) 兜底。
    const handleReasoningDone = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return
      // 只确保打字机在跑（整段到达时可能尚未启动），不补齐、不折叠。
      if (thinkingContentRef.current) {
        startThinkingTyper()
      }
    }

    const handleMessageDelta = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return
      if (sseCompletedRef.current) return
      const delta = typeof data.delta === 'string' ? data.delta : data.delta?.content
      if (delta) {
        const nextText = (rawStreamTextRef.current || '') + delta
        const visibleText = visibleAssistantContent(nextText, { streaming: true })
        rawStreamTextRef.current = nextText

        // 上游可能把 reasoning 内嵌在 message.delta 里（<thinking>...</thinking>），
        // 提取出来喂给思考气泡。同时仍由 visibleAssistantContent 剥离最终展示文本。
        const inlineThinking = extractStreamingThinking(nextText)
        if (inlineThinking) {
          thinkingContentRef.current = inlineThinking
          setThinkingContent(inlineThinking)
          // 思考过程中：思考气泡展开；最终回答开始（visibleText 非空）则标记，
          // 让打字机把思考逐字铺完再折叠，而非立刻截断。
          if (visibleText) {
            markAnswerStarted()
          } else {
            setThinkingCollapsed(false)
            startThinkingTyper()
          }
        } else if (thinkingContentRef.current && visibleText) {
          // 单独的 reasoning.delta 事件累积过 thinking，现在最终回答开始：
          // 同样让打字机铺完再折叠。
          markAnswerStarted()
        }

        setTransientToolName('')
        setTransientToolInput(null)
        patchStreamingText(visibleText)
      }
    }

    const handleRunCompleted = (data: any) => {
      // Remove from working sessions regardless of current view
      setWorkingSessions(prev => {
        const next = new Set(prev)
        next.delete(data.session_id)
        return next
      })

      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (!currentKey || data.session_id !== currentKey) return
      if (sseCompletedRef.current) return
      if (sseFinalTimerRef.current) clearTimeout(sseFinalTimerRef.current)
      // run 结束：先把正文打字机一次性补齐。
      flushAnswerTyper()

      // 兜底：流式期间的 assistant 回复只存在于 streamingText / thinkingContent
      // 临时状态里，并未写入 messages。若直接清空再依赖 loadSessionMessages 重新
      // 拉取，一旦服务端尚未持久化新回复（或拉取失败），就会把刚显示的回复和思考
      // 一起清掉——表现为「思考闪一下就没、回复全消失」。这里先把本地累积落成一条
      // assistant 消息追加进 messages，再清临时状态，确保内容不丢。
      // 注意：setStreamingText('') / clearThinking() 会清空 rawStreamTextRef 与
      // thinkingContentRef，必须在调用二者之前读取。
      const finalText = visibleAssistantContent(rawStreamTextRef.current, { streaming: false })
      const finalReasoning = thinkingContentRef.current || ''
      const hasLocalReply = finalText.trim().length > 0 || finalReasoning.trim().length > 0
      if (hasLocalReply) {
        const localMsg: ChatHistoryMessage = {
          role: 'assistant',
          content: finalText,
          displayContent: finalText,
          reasoning: finalReasoning || null,
          timestamp: new Date().toISOString(),
        }
        setMessages(prev => [...prev, localMsg])
      }

      // 本地兜底已展示完整回复，立即结束流式 UI。
      setStreamingText('')
      clearThinking()
      setTransientToolName('')
      setSending(false)
      sseCompletedRef.current = true

      // 后台用服务端权威列表校准：仅当新回复确实已持久化（可见 assistant 消息数
      // 超过本轮发送前的基线）才替换本地兜底，拿到带 tool_calls 等完整结构的权威
      // 版本；否则保留本地兜底，等下次进入会话时自然刷新，避免回复丢失。
      const baseline = baselineAssistantCountRef.current.get(currentKey) ?? 0
      loadSessionMessages(currentKey).then((messages) => {
        const serverAssistantCount = messages.filter(msg => msg.role === 'assistant').length
        if (serverAssistantCount > baseline) {
          setMessages(messages)
        }
      }).catch(() => { /* 保留本地兜底 */ })
    }

    const handleRunError = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return

      setWorkingSessions(prev => {
        const next = new Set(prev)
        next.delete(data.session_id)
        return next
      })

      if (sseFinalTimerRef.current) clearTimeout(sseFinalTimerRef.current)
      setStreamingText('')
      clearThinking()
      setTransientToolName('')
      setSending(false)
      sseCompletedRef.current = true
      setError(extractRunErrorMessage(data))
    }

    const handleToolStarted = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return
      setStreamingText('')
      // 工具调用开始时：把思考打字机一次性补齐并保持展开，
      // 让思考全文可见，工具调用气泡显示在其下方，而非把思考折叠掉。
      if (thinkingContentRef.current) {
        flushThinkingTyper()
        setThinkingCollapsed(false)
      }
      const toolName = data.tool || data.name || '调用工具'
      const toolInput = data.input ?? data.arguments ?? data.args ?? null
      setTransientToolName(toolName)
      setTransientToolInput(toolInput)
      setSending(true)
    }

    const handleToolCompleted = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return
      const toolName = data.tool || data.name
      if (toolName) setTransientToolName(toolName)
    }

    const handleRunQueued = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return
      setSending(true)
      // Track all working sessions regardless of current view
      setWorkingSessions(prev => new Set(prev).add(data.session_id))
    }

    const handleAbortCompleted = (data: any) => {
      const currentKey = activeSessionKey || activeSessionKeyRef.current
      if (data.session_id !== currentKey) return

      setWorkingSessions(prev => {
        const next = new Set(prev)
        next.delete(data.session_id)
        return next
      })

      if (sseFinalTimerRef.current) clearTimeout(sseFinalTimerRef.current)
      setStreamingText('')
      clearThinking()
      setTransientToolName('')
      setSending(false)
      sseCompletedRef.current = true

      loadSessionMessages(currentKey).then(setMessages).catch(() => {})
    }

    socket.on('resumed', handleResumed)
    socket.on('run.started', handleRunStarted)
    socket.on('message.delta', handleMessageDelta)
    socket.on('reasoning.delta', handleThinkingDelta)
    socket.on('thinking.delta', handleThinkingDelta)
    socket.on('reasoning.available', handleReasoningAvailable)
    socket.on('reasoning.done', handleReasoningDone)
    socket.on('tool.started', handleToolStarted)
    socket.on('tool.completed', handleToolCompleted)
    socket.on('run.completed', handleRunCompleted)
    socket.on('run.error', handleRunError)
    socket.on('run.failed', handleRunError)
    socket.on('run.queued', handleRunQueued)
    socket.on('abort.completed', handleAbortCompleted)

    return () => {
      if (sseFinalTimerRef.current) clearTimeout(sseFinalTimerRef.current)
      if (typewriterTimerRef.current) clearInterval(typewriterTimerRef.current)
      if (thinkingTyperRef.current) clearInterval(thinkingTyperRef.current)
      socket.off('resumed', handleResumed)
      socket.off('run.started', handleRunStarted)
      socket.off('message.delta', handleMessageDelta)
      socket.off('reasoning.delta', handleThinkingDelta)
      socket.off('thinking.delta', handleThinkingDelta)
      socket.off('reasoning.available', handleReasoningAvailable)
      socket.off('reasoning.done', handleReasoningDone)
      socket.off('tool.started', handleToolStarted)
      socket.off('tool.completed', handleToolCompleted)
      socket.off('run.completed', handleRunCompleted)
      socket.off('run.error', handleRunError)
      socket.off('run.failed', handleRunError)
      socket.off('run.queued', handleRunQueued)
      socket.off('abort.completed', handleAbortCompleted)
    }
  }, [activeSessionKey])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (showSlashMenu && filteredSlashCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSlashActiveIndex(prev => (prev + 1) % filteredSlashCommands.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSlashActiveIndex(prev => (prev - 1 + filteredSlashCommands.length) % filteredSlashCommands.length)
        return
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing) {
        e.preventDefault()
        applySlashCommand(filteredSlashCommands[slashActiveIndex] || filteredSlashCommands[0])
        return
      }
    }
    if (showSlashMenu && e.key === 'Escape') {
      e.preventDefault()
      setSlashActiveIndex(0)
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      handleSend()
    }
  }

  const hasContent = input.trim() || pendingFiles.length > 0
  const slashQuery = getSlashQuery(input)
  const filteredSlashCommands = filterSlashCommands(slashCommands, slashQuery || '')
  const showSlashMenu = Boolean(activeSessionKeyRef.current && slashQuery !== null)
  const groupedSlashCommands = filteredSlashCommands.reduce<Record<string, SlashCommandItem[]>>((acc, command) => {
    const key = command.category
    if (!acc[key]) acc[key] = []
    acc[key].push(command)
    return acc
  }, {})

  useEffect(() => {
    setSlashActiveIndex(0)
  }, [slashQuery])

  useEffect(() => {
    if (!showSlashMenu || filteredSlashCommands.length === 0) return
    if (slashActiveIndex >= filteredSlashCommands.length) {
      setSlashActiveIndex(0)
    }
  }, [showSlashMenu, filteredSlashCommands, slashActiveIndex])

  useEffect(() => {
    if (!showSlashMenu) return
    const activeButton = slashMenuRef.current?.querySelector<HTMLButtonElement>('[data-active="true"]')
    activeButton?.scrollIntoView({ block: 'nearest' })
  }, [showSlashMenu, slashActiveIndex])

  const applySlashCommand = (command: SlashCommandItem) => {
    setInput(`/${command.name} `)
    setSlashActiveIndex(0)
    setTimeout(() => {
      inputRef.current?.focus()
    }, 0)
  }

  return (
    <div className="flex h-full flex-col gap-3 p-2 sm:gap-4 sm:p-4 lg:flex-row">
      {/* Left sidebar - Unified: New Chat + Search + History */}
      <div className={`${activeSessionKey ? 'hidden' : 'flex'} w-full bg-glass backdrop-blur-xl rounded-2xl border border-border-highlight flex-col shrink-0 overflow-hidden shadow-[0_8px_32px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] lg:flex lg:w-64`}>
        {/* Header - New Chat Button */}
        <div className="p-3 border-b border-border-subtle">
          <button
            onClick={handleNewSession}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-primary to-primary-dark text-white shadow-lg shadow-primary-shadow hover:shadow-xl hover:shadow-primary/25 py-2.5 text-sm font-semibold transition-all"
          >
            <Plus size={16} />
            新建对话
          </button>
        </div>

        {/* Search */}
        <div className="p-3 border-b border-border-subtle">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-tertiary" size={14} />
            <input
              type="text"
              value={searchQuery}
              onChange={e => {
                const val = e.target.value
                setSearchQuery(val)
                if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
                searchTimerRef.current = setTimeout(() => {
                  if (!val.trim()) {
                    fetchHistory(employeeFilter || undefined)
                  } else {
                    handleSearch(val)
                  }
                }, 300)
              }}
              placeholder="搜索对话..."
              className="w-full pl-8 pr-3 py-2 bg-bg-tertiary border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
            />
          </div>
          {/* Custom Employee Filter Dropdown */}
          <div ref={employeeDropdownRef} className="relative mt-2">
            <button
              type="button"
              onClick={() => setEmployeeDropdownOpen(!employeeDropdownOpen)}
              className="w-full flex items-center justify-between px-3 py-2 bg-glass backdrop-blur-sm border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:ring-2 focus:ring-primary/20 transition-all hover:border-border-medium"
            >
              <span className="flex items-center gap-2 truncate">
                {employeeFilter && employeeAvatarMap[employeeFilter] ? (
                  <>
                    {employeeAvatarMap[employeeFilter].avatar ? (
                      <img src={employeeAvatarMap[employeeFilter].avatar} alt={employeeAvatarMap[employeeFilter].name} className="h-5 w-5 rounded-full object-cover shrink-0" />
                    ) : (
                      <span className="text-sm">{employeeAvatarMap[employeeFilter].emoji}</span>
                    )}
                    <span className="truncate">{employeeAvatarMap[employeeFilter].name}</span>
                  </>
                ) : '全部员工'}
              </span>
              <ChevronDown
                size={14}
                className={`text-text-tertiary shrink-0 transition-transform duration-200 ${employeeDropdownOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {employeeDropdownOpen && (
              <div className="absolute z-50 w-full mt-1.5 py-1.5 bg-glass backdrop-blur-xl border border-border-highlight rounded-xl shadow-lg animate-slide-down overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    handleEmployeeFilterChange('')
                    setEmployeeDropdownOpen(false)
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-all ${
                    employeeFilter === ''
                      ? 'bg-primary/10 text-primary'
                      : 'text-text-primary hover:bg-bg-tertiary'
                  }`}
                >
                  {employeeFilter === '' && (
                    <span className="w-1 h-4 rounded-full bg-primary shrink-0" />
                  )}
                  {employeeFilter !== '' && <span className="w-1" />}
                  <span className="truncate">全部员工</span>
                </button>
                {Object.entries(employeeAvatarMap).map(([id, emp]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      handleEmployeeFilterChange(id)
                      setEmployeeDropdownOpen(false)
                    }}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-all ${
                      employeeFilter === id
                        ? 'bg-primary/10 text-primary'
                        : 'text-text-primary hover:bg-bg-tertiary'
                    }`}
                  >
                    {employeeFilter === id ? (
                      <span className="w-1 h-4 rounded-full bg-primary shrink-0" />
                    ) : (
                      <span className="w-1" />
                    )}
                    {emp.avatar ? (
                      <img src={emp.avatar} alt={emp.name} className="h-5 w-5 rounded-full object-cover shrink-0" />
                    ) : (
                      <span className="text-sm">{emp.emoji}</span>
                    )}
                    <span className="truncate">{emp.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Conversation / Session List */}
        <div ref={historyListRef} className="flex-1 overflow-y-auto p-2">
          {loadingHistory || sessionsLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 size={20} className="animate-spin text-primary" />
            </div>
          ) : (
            <>
              {/* Current Working Sessions - only show sessions that are currently being worked on */}
              {workingSessions.size > 0 && employeeFilter === '' && searchQuery.trim() === '' && (
                <div className="mb-4">
                  <div className="flex items-center gap-2 mb-2 px-2">
                    <Clock size={12} className="text-text-tertiary" />
                    <span className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider">当前会话</span>
                  </div>
                  <div className="space-y-1">
                    {sessions.filter(s => workingSessions.has(s.key)).map(session => {
                      const isActive = activeSessionKey === session.key
                      const isRenaming = renamingSessionKey === session.key

                      return (
                        <div
                          key={session.key}
                          className={`group relative rounded-xl transition-all ${
                            isActive ? 'bg-primary/10 ring-1 ring-primary/20' : 'hover:bg-bg-tertiary'
                          }`}
                        >
                          {isRenaming ? (
                            <input
                              type="text"
                              value={renameInput}
                              onChange={e => setRenameInput(e.target.value)}
                              onBlur={() => handleRenameSubmit(session.key)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') handleRenameSubmit(session.key)
                                if (e.key === 'Escape') setRenamingSessionKey(null)
                              }}
                              autoFocus
                              className="w-full rounded-lg bg-bg-tertiary px-2 py-1.5 text-sm text-text-primary outline-none ring-2 ring-primary/20"
                            />
                          ) : (
                            <div className="flex items-center">
                              <Loader2 size={16} className="animate-spin text-orange-500 shrink-0 ml-2" />
                              <button
                                onClick={() => {
                                  loadSession(session.key)
                                  setSearchParams({ session: session.key })
                                }}
                                className="flex-1 text-left p-2 pr-8"
                              >
                                {(() => {
                                  const employeeId = getAgentIdFromKey(session.key)
                                  const emp = employeeAvatarMap[employeeId]
                                  return (
                                    <>
                                      <div className="flex items-center gap-2 mb-1">
                                        {!employeesLoaded ? (
                                          <div className="h-5 w-5 rounded-full bg-bg-tertiary animate-pulse shrink-0" />
                                        ) : emp?.avatar ? (
                                          <img
                                            src={emp.avatar}
                                            alt={emp.name}
                                            className="h-5 w-5 rounded-full object-cover"
                                          />
                                        ) : (
                                          <span className="text-xs">{emp?.emoji || '🤖'}</span>
                                        )}
                                        {!employeesLoaded ? (
                                          <div className="h-4 w-16 bg-bg-tertiary animate-pulse rounded shrink-0" />
                                        ) : (
                                          <span className="text-xs font-medium text-text-primary truncate">{emp?.name || employeeId}</span>
                                        )}
                                      </div>
                                      <div className="text-[10px] text-text-tertiary truncate">
                                        {session.preview || session.title || '未命名会话'}
                                      </div>
                                      <div className="text-[9px] text-text-tertiary mt-1">
                                        {formatTime(session.updated_at)}
                                      </div>
                                    </>
                                  )
                                })()}
                              </button>
                            </div>
                          )}

                          {/* Actions */}
                          <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              onClick={e => handleDeleteSession(session.key, e)}
                              className="p-1 rounded hover:bg-error/10 text-text-tertiary hover:text-error"
                              title="删除"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Earlier Sessions - all other sessions (not currently working) */}
              {(() => {
                const earlierItemsById = new Map<string, EarlierItem>()

                sessions.forEach(s => {
                  earlierItemsById.set(s.key, {
                    id: s.key,
                    preview: s.preview,
                    title: s.title,
                    updated_at: s.updated_at,
                    isSession: true,
                    sessionData: s,
                  })
                })

                conversations.forEach(conv => {
                  const existingItem = earlierItemsById.get(conv.id)
                  if (existingItem) {
                    earlierItemsById.set(conv.id, {
                      ...existingItem,
                      preview: conv.snippet || conv.preview || existingItem.preview,
                      title: conv.title || existingItem.title,
                      last_active: conv.last_active || existingItem.last_active,
                      started_at: conv.started_at || existingItem.started_at,
                      convData: conv,
                    })
                    return
                  }
                  earlierItemsById.set(conv.id, {
                    id: conv.id,
                    preview: conv.snippet || conv.preview,
                    title: conv.title,
                    updated_at: conv.last_active ? new Date(conv.last_active * 1000).toISOString() : null,
                    last_active: conv.last_active,
                    started_at: conv.started_at,
                    isSession: false,
                    convData: conv,
                  })
                })

                const earlierItems = Array.from(earlierItemsById.values())
                  .filter(item => !isWorkingItem(item, workingSessions))
                  .filter(item => isItemForEmployee(item, employeeFilter))
                  .filter(item => itemMatchesSearch(item, searchQuery))
                  .sort(sortEarlierItems)

                if (earlierItems.length === 0) return null

                return (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 mb-2 px-2">
                      <Clock size={12} className="text-text-tertiary" />
                      <span className="text-[10px] font-medium text-text-tertiary uppercase tracking-wider">更早</span>
                    </div>
                    <div className="space-y-1">
                      {earlierItems.map(item => {
                        if (item.isSession && item.sessionData) {
                          const session = item.sessionData
                          const isActive = activeSessionKey === session.key
                          const isRenaming = renamingSessionKey === session.key

                          return (
                            <div
                              key={session.key}
                              className={`group relative rounded-xl transition-all ${
                                isActive ? 'bg-primary/10 ring-1 ring-primary/20' : 'hover:bg-bg-tertiary'
                              }`}
                            >
                              {isRenaming ? (
                                <input
                                  type="text"
                                  value={renameInput}
                                  onChange={e => setRenameInput(e.target.value)}
                                  onBlur={() => handleRenameSubmit(session.key)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') handleRenameSubmit(session.key)
                                    if (e.key === 'Escape') setRenamingSessionKey(null)
                                  }}
                                  autoFocus
                                  className="w-full rounded-lg bg-bg-tertiary px-2 py-1.5 text-sm text-text-primary outline-none ring-2 ring-primary/20"
                                />
                              ) : (
                                <button
                                  onClick={() => {
                                    loadSession(session.key)
                                    setSearchParams({ session: session.key })
                                  }}
                                  className="w-full text-left p-2 pr-8"
                                >
                                  <div className="flex items-center gap-2 mb-1">
                                    {(() => {
                                      const employeeId = getAgentIdFromKey(session.key)
                                      const emp = employeeAvatarMap[employeeId]
                                      return emp?.avatar ? (
                                        <img src={emp.avatar} alt={emp.name} className="h-5 w-5 rounded-full object-cover" />
                                      ) : (
                                        <span className="text-xs">{emp?.emoji || '🤖'}</span>
                                      )
                                    })()}
                                    <span className="text-xs font-medium text-text-primary truncate">{(() => {
                                      const employeeId = getAgentIdFromKey(session.key)
                                      const emp = employeeAvatarMap[employeeId]
                                      return emp?.name || employeeId
                                    })()}</span>
                                  </div>
                                  <div className="text-[10px] text-text-tertiary truncate">
                                    {session.preview || session.title || '未命名会话'}
                                  </div>
                                  <div className="text-[9px] text-text-tertiary mt-1">
                                    {formatTime(session.updated_at)}
                                  </div>
                                </button>
                              )}
                              <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  onClick={e => handleDeleteSession(session.key, e)}
                                  className="p-1 rounded hover:bg-error/10 text-text-tertiary hover:text-error"
                                  title="删除"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          )
                        } else if (!item.isSession && item.convData) {
                          const conv = item.convData
                          const empSource = conv.id || ''
                          const empId = empSource.startsWith('agent:') ? empSource.split(':')[1] : empSource
                          const emp = employeeAvatarMap[empId] || getEmployeeInfo(empId)
                          const isActive = activeSessionKey === conv.id
                          return (
                            <div
                              key={conv.id}
                              className={`group relative rounded-xl transition-all ${
                                isActive ? 'bg-primary/10 ring-1 ring-primary/20' : 'hover:bg-bg-tertiary'
                              }`}
                            >
                              <button
                                onClick={() => handleContinueChat(conv)}
                                className="w-full text-left p-2 pr-8"
                              >
                                <div className="flex items-center gap-2 mb-1">
                                  {emp.avatar ? (
                                    <img src={emp.avatar} alt={emp.name} className="h-5 w-5 rounded-full object-cover" />
                                  ) : (
                                    <span className="text-xs">{emp.emoji}</span>
                                  )}
                                  <span className="text-xs font-medium text-text-primary truncate">{emp.name}</span>
                                </div>
                                <div className="text-[10px] text-text-tertiary truncate">
                                  {conv.preview}
                                </div>
                                <div className="text-[9px] text-text-tertiary mt-1">
                                  {(() => {
                                    const ts = conv.last_active || conv.started_at
                                    if (!ts || ts <= 0) return ''
                                    const d = new Date(ts * 1000)
                                    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
                                  })()}
                                </div>
                              </button>
                              <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  onClick={e => handleDeleteSession(conv.id, e)}
                                  className="p-1 rounded hover:bg-error/10 text-text-tertiary hover:text-error"
                                  title="删除"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          )
                        }
                        return null
                      })}
                    </div>
                  </div>
                )
              })()}

              {/* Loading more indicator */}
              {loadingMore && (
                <div className="flex items-center justify-center py-4">
                  <Loader2 size={16} className="animate-spin text-primary" />
                </div>
              )}

              {/* Empty state */}
              {sessions.length === 0 && conversations.length === 0 && (
                <div className="text-center py-8 text-xs text-text-tertiary">
                  <MessageSquare size={24} className="mx-auto mb-2 opacity-30" />
                  暂无对话记录
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Chat area - Glass style consistent with sidebar */}
      <div className={`${activeSessionKey ? 'flex' : 'hidden'} flex-1 flex-col min-w-0 bg-glass backdrop-blur-xl rounded-2xl border border-border-highlight overflow-hidden shadow-[0_8px_32px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] lg:flex`}>
        {activeSessionKey && (
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3 py-2 lg:hidden">
            <button
              onClick={() => {
                setActiveSessionKey(null)
                setSearchParams({})
              }}
              className="flex items-center gap-2 rounded-xl bg-bg-secondary px-3 py-2 text-xs font-semibold text-text-secondary border border-border-subtle"
            >
              <ChevronRight size={14} className="rotate-180" />
              历史
            </button>
            <button
              onClick={handleNewSession}
              className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-primary to-primary-dark px-3 py-2 text-xs font-semibold text-white shadow-md shadow-primary-shadow"
            >
              <Plus size={14} />
              新建对话
            </button>
          </div>
        )}
        {activeSessionKey ? (
          <>
            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-3 py-3 sm:px-5 sm:py-4">
              {chatLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 size={24} className="animate-spin text-primary" />
                </div>
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-text-tertiary">
                  <MessageSquare size={40} className="mb-3 opacity-30" />
                  <p className="text-sm">发送消息开始对话</p>
                  <p className="text-xs mt-1 opacity-60">支持上传图片和文件附件</p>
                </div>
              ) : (
                <div className="space-y-4 max-w-3xl mx-auto">
                  {messages.map((msg, i) => {
                    const employeeId = activeSessionKey ? getEmployeeIdForSession(activeSessionKey, sessions) : null
                    const emp = employeeId ? employeeAvatarMap[employeeId] : null

                    return (
                    <div
                      key={i}
                      className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : ''}`}
                    >
                      {msg.role !== 'user' && (
                        emp?.avatar ? (
                          <img
                            src={emp.avatar}
                            alt={emp.name}
                            className="h-8 w-8 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                            {emp?.emoji || <Bot size={16} />}
                          </div>
                        )
                      )}
                      <div className="flex flex-col items-start max-w-[88%] sm:max-w-[75%] gap-2">
                        <div
                          className={`rounded-2xl overflow-hidden w-full ${
                            msg.role === 'user'
                              ? 'gradient-primary text-white shadow-lg shadow-primary-shadow'
                              : 'bg-bg-tertiary border border-border-subtle text-text-primary'
                          }`}
                        >
                          {msg.role === 'assistant' && msg.reasoning && (
                            <>
                              <button
                                type="button"
                                onClick={() => setExpandedThinkingMsgIdx(prev => prev === i ? null : i)}
                                className="w-full flex items-center gap-2 px-4 py-2.5 text-xs text-text-secondary hover:bg-bg-secondary/40 transition-colors"
                              >
                                {expandedThinkingMsgIdx === i ? (
                                  <ChevronDown size={12} className="shrink-0" />
                                ) : (
                                  <ChevronRight size={12} className="shrink-0" />
                                )}
                                <GlowingBulb size={12} className="text-primary" />
                                <span className="font-medium">思考过程</span>
                              </button>
                              {expandedThinkingMsgIdx === i && (
                                <div className="ml-3 border-l-4 border-border-subtle pl-4 pr-4 pb-3 pt-1 text-sm italic text-text-secondary whitespace-pre-wrap break-words border-t border-border-subtle/50 leading-[1.65]">
                                  {msg.reasoning}
                                </div>
                              )}
                            </>
                          )}
                          <div className={`px-4 py-3 ${msg.role === 'assistant' && msg.reasoning ? 'border-t border-border-subtle/50' : ''}`}>
                            {msg.role === 'user' ? (
                              <>
                                {(msg.displayContent || msg.content).split('\n').map((line, li) => (
                                  <div key={li} className="text-sm whitespace-pre-wrap break-words">{line}</div>
                                ))}
                                {msg.attachments && msg.attachments.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    {msg.attachments.map((att, ai) => (
                                      att.type === 'image' ? (
                                        <img
                                          key={ai}
                                          src={`/api/employee/download?path=${encodeURIComponent(att.path)}`}
                                          alt={att.name}
                                          className="max-w-[200px] max-h-[200px] rounded-lg object-cover cursor-pointer"
                                          onClick={() => window.open(`/api/employee/download?path=${encodeURIComponent(att.path)}`, '_blank')}
                                        />
                                      ) : (
                                        <a
                                          key={ai}
                                          href={`/api/employee/download?path=${encodeURIComponent(att.path)}`}
                                          download={att.name}
                                          className="flex items-center gap-1.5 bg-white/10 rounded-lg px-2 py-1 hover:bg-white/20 transition-colors"
                                        >
                                          <FileText size={14} />
                                          <span className="text-xs truncate max-w-[120px]">{att.name}</span>
                                        </a>
                                      )
                                    ))}
                                  </div>
                                )}
                              </>
                            ) : (
                              <MarkdownContent content={msg.displayContent || msg.content} />
                            )}
                            {msg.timestamp && (
                              <div className={`text-[10px] mt-1 ${
                                msg.role === 'user' ? 'text-white/60' : 'text-text-tertiary'
                              }`}>
                                {formatTime(msg.timestamp)}
                              </div>
                            )}
                          </div>
                        </div>
                        {msg.role !== 'user' && (
                          <button
                            onClick={async () => {
                              const text = msg.displayContent || msg.content
                              const ok = await copyToClipboard(text)
                              if (ok) {
                                setCopiedIdx(i)
                                setTimeout(() => setCopiedIdx(null), 2000)
                              } else {
                                showToast({ message: '复制失败，请手动选择文本', type: 'error' })
                              }
                            }}
                            className="flex items-center gap-1 mt-1 px-2 py-0.5 text-[11px] text-text-tertiary hover:text-text-primary rounded transition-colors"
                          >
                            {copiedIdx === i ? <><Check size={12} /> 已复制</> : <><Copy size={12} /> 复制</>}
                          </button>
                        )}
                      </div>
                      {msg.role === 'user' && (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <User size={16} />
                        </div>
                      )}
                    </div>
                  )})}
                  {sending && (
                    <div className="flex gap-3">
                      {(() => {
                        const employeeId = activeSessionKey ? getEmployeeIdForSession(activeSessionKey, sessions) : null
                        const emp = employeeId ? employeeAvatarMap[employeeId] : null
                        return emp?.avatar ? (
                          <img
                            src={emp.avatar}
                            alt={emp.name}
                            className="h-8 w-8 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                            {emp?.emoji || <Bot size={16} />}
                          </div>
                        )
                      })()}
                      <div className="flex flex-col gap-2 w-full min-w-0">
                        {(() => {
                          const showThinking = thinkingContent || (!transientToolName && !streamingText)
                          const showAnswer = transientToolName || streamingText
                          if (!showThinking && !showAnswer) return null
                          return (
                            <div className="w-[28rem] max-w-full shrink-0 rounded-2xl bg-bg-tertiary border border-border-subtle text-text-primary overflow-hidden">
                              {showThinking && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => thinkingContent && setThinkingCollapsed(prev => !prev)}
                                    className="w-full flex items-center gap-2 px-4 py-2.5 text-xs text-text-secondary hover:bg-bg-secondary/40 transition-colors"
                                  >
                                    {thinkingCollapsed ? (
                                      <ChevronRight size={12} className="shrink-0" />
                                    ) : (
                                      <ChevronDown size={12} className="shrink-0" />
                                    )}
                                    <GlowingBulb size={12} className="text-primary" />
                                    <span className="font-medium whitespace-nowrap">
                                      {thinkingContent && (streamingText || sseCompletedRef.current) ? '思考过程' : '思考中...'}
                                    </span>
                                    {!streamingText && !sseCompletedRef.current && (
                                      <Loader2 size={10} className="animate-spin shrink-0" />
                                    )}
                                  </button>
                                  {!thinkingCollapsed && thinkingContent && (
                                    <div className="ml-3 w-full min-w-0 border-l-4 border-border-subtle pl-6 pr-6 pb-6 pt-4 text-sm italic text-text-secondary whitespace-pre-wrap break-words border-t border-border-subtle/50 leading-[1.65] min-h-[260px] bg-bg-secondary/30">
                                      {displayedThinking}
                                      {thinkingTyping && (
                                        <span className="inline-block w-[2px] h-[1.05em] -mb-[0.15em] ml-[1px] bg-primary animate-pulse align-middle" />
                                      )}
                                    </div>
                                  )}
                                </>
                              )}
                              {showAnswer && (
                                <div className={`px-4 py-3 ${showThinking ? 'border-t border-border-subtle/50' : ''}`}>
                                  {transientToolName ? (
                                    <div className="text-sm text-text-tertiary break-all">
                                      <div className="flex items-center gap-2">
                                        <Loader2 size={14} className="animate-spin shrink-0" />
                                        <span>正在调用 {transientToolName}</span>
                                      </div>
                                      {streamingText && (
                                        <div className="mt-2 text-xs text-text-secondary whitespace-pre-wrap break-all">
                                          {streamingText}
                                        </div>
                                      )}
                                      {transientToolInput != null && (
                                        <div className="mt-2 text-xs text-text-tertiary/70 bg-bg-secondary/50 rounded-lg px-3 py-2 font-mono whitespace-pre-wrap break-all max-h-32 overflow-y-auto">
                                          {formatToolInput(transientToolInput)}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="text-sm leading-[1.65] text-text-secondary whitespace-pre-wrap break-all">
                                      {displayedAnswer}
                                      {answerTyping && (
                                        <span className="inline-block w-[2px] h-[1.05em] -mb-[0.15em] ml-[1px] bg-primary animate-pulse align-middle" />
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* Error */}
            {error && (
              <div className="px-5 py-2">
                <div className="flex items-start gap-2 rounded-xl bg-error-bg px-3 py-2.5 text-xs text-error max-w-3xl mx-auto border border-error/20">
                  <span className="flex-1 break-words">{error}</span>
                  <button
                    type="button"
                    onClick={() => setError('')}
                    className="shrink-0 -mt-0.5 rounded p-0.5 text-error/70 hover:text-error hover:bg-error/10 transition-colors"
                    aria-label="关闭提示"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Pending files preview */}
            {pendingFiles.length > 0 && (
              <div className="px-3 pt-2 shrink-0 sm:px-5">
                <div className="max-w-3xl mx-auto flex flex-wrap gap-2">
                  {pendingFiles.map(pf => (
                    <div
                      key={pf.id}
                      className="relative group rounded-xl bg-glass backdrop-blur-sm border border-border-highlight overflow-hidden shadow-sm"
                    >
                      {pf.isImage && pf.previewUrl ? (
                        <div className="relative">
                          <img
                            src={pf.previewUrl}
                            alt={pf.name}
                            className="h-16 w-16 object-cover"
                          />
                          <div className="absolute bottom-0 left-0 right-0 bg-black/50 px-1 py-0.5">
                            <div className="text-[9px] text-white truncate">{pf.name}</div>
                          </div>
                        </div>
                      ) : (
                        <div className="h-16 w-auto flex items-center gap-2 px-3">
                          <FileText size={16} className="text-primary shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs text-text-primary truncate max-w-[120px]">{pf.name}</div>
                            <div className="text-[10px] text-text-tertiary">{formatFileSize(pf.file.size)}</div>
                          </div>
                        </div>
                      )}
                      <button
                        onClick={() => removePendingFile(pf.id)}
                        className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Input */}
            <div className="px-3 py-3 bg-glass backdrop-blur-sm border-t border-border-subtle sm:px-5 sm:py-4">
              <div className="max-w-3xl mx-auto flex items-center gap-2 sm:gap-3">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-glass backdrop-blur-sm border border-border-highlight text-text-tertiary hover:text-primary hover:bg-primary/10 transition-all disabled:opacity-50"
                  title="上传附件（图片/文件）"
                >
                  <Paperclip size={18} />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  onChange={handleFileSelect}
                  className="sr-only"
                />
                <div className="relative flex-1">
                  {showSlashMenu && (
                    <div
                      ref={slashMenuRef}
                      className="absolute bottom-full left-0 right-0 mb-2 max-h-72 overflow-y-auto rounded-2xl bg-glass backdrop-blur-xl border border-border-highlight shadow-2xl z-50"
                    >
                      {filteredSlashCommands.length === 0 ? (
                        <div className="px-4 py-3 text-sm text-text-tertiary">
                          没有匹配的斜杠命令
                        </div>
                      ) : (
                        Object.entries(groupedSlashCommands).map(([category, commands]) => (
                          <div key={category} className="pb-2">
                            <div className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
                              {CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS]}
                            </div>
                            <div className="pb-2">
                              {commands.map(command => {
                                const index = filteredSlashCommands.findIndex(item => item.name === command.name)
                                const isActive = index === slashActiveIndex
                                return (
                                  <button
                                    key={`${command.source}-${command.name}`}
                                    type="button"
                                    data-active={isActive ? 'true' : 'false'}
                                    onMouseEnter={() => setSlashActiveIndex(index)}
                                    onClick={() => applySlashCommand(command)}
                                    className={`flex w-full items-start gap-3 px-4 py-2.5 text-left transition-all ${
                                      isActive ? 'bg-primary-light' : 'hover:bg-bg-tertiary'
                                    }`}
                                  >
                                    <div className={`mt-0.5 rounded-lg px-2 py-1 text-[11px] font-semibold ${
                                        command.source === 'skill'
                                          ? 'bg-primary/10 text-primary'
                                          : 'bg-primary/10 text-primary'
                                    }`}>
                                      /
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-2">
                                        <span className={`text-sm font-medium ${isActive ? 'text-primary' : 'text-text-primary'}`}>
                                          /{command.name}
                                        </span>
                                        {command.argsHint && (
                                          <span className="truncate text-xs text-text-tertiary">
                                            {command.argsHint}
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-0.5 text-xs text-text-tertiary">
                                        {command.description}
                                      </div>
                                    </div>
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={handleInputChange}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    placeholder={pendingFiles.length > 0 ? '添加说明（可选）...' : '输入消息，可粘贴图片，输入 / 可选命令...'}
                    rows={1}
                    className="w-full rounded-xl bg-glass backdrop-blur-sm border border-border-highlight px-4 py-2 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary resize-none max-h-32 shadow-md"
                    style={{ height: '44px' }}
                    disabled={sending}
                  />
                </div>
                {sending ? (
                  <button
                    onClick={handleStop}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/25 hover:from-orange-600 hover:to-amber-600 hover:shadow-xl hover:shadow-orange-500/30 transition-all"
                    title="停止生成"
                  >
                    <Square size={16} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    onClick={handleSend}
                    disabled={!hasContent}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl gradient-primary text-white shadow-lg shadow-primary-shadow hover:shadow-xl hover:shadow-primary/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Send size={18} />
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Empty state - select a session from the left */}
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center">
                <MessageSquare size={48} className="mx-auto text-text-tertiary mb-4 opacity-30" />
                <p className="text-text-secondary">从左侧选择会话或开始新对话</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* New session modal */}
      {showNewSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg-primary/60 backdrop-blur-sm">
          <div className="rounded-2xl bg-glass backdrop-blur-xl border border-border-highlight max-w-md w-full mx-4 shadow-2xl animate-slide-up shadow-[0_8px_32px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle">
              <h3 className="text-base font-semibold text-text-primary">选择 AI 员工</h3>
              <button
                onClick={() => setShowNewSession(false)}
                className="text-text-tertiary hover:text-text-primary transition-colors text-lg"
              >
                ×
              </button>
            </div>
            <div className="px-5 py-4">
              {sessionEmployeesLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 size={24} className="animate-spin text-primary" />
                </div>
              ) : sessionEmployees.length === 0 ? (
                <div className="text-center py-8 text-sm text-text-tertiary">
                  暂无可用 AI 员工
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {sessionEmployees.map(employee => (
                    <button
                      key={employee.id}
                      onClick={() => startNewSession(employee.id)}
                      className="w-full flex items-center gap-3 rounded-xl p-3 text-left hover:bg-primary/5 transition-all group"
                    >
                      {employee.avatar ? (
                        <img
                          src={employee.avatar}
                          alt={employee.name}
                          className="h-10 w-10 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-lg">
                          {employee.emoji || '🤖'}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-text-primary truncate">
                            {employee.name}
                          </span>
                          {employee.id === defaultEmployeeId && (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary font-medium shrink-0">
                              默认
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-text-tertiary truncate mt-0.5">
                          {employee.role}
                        </div>
                      </div>
                      <ChevronRight size={14} className="text-text-tertiary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleteSessionTarget}
        title="提示"
        message="确定删除该条对话记录吗？此操作不可撤销。"
        confirmLabel="确认删除"
        variant="warning"
        loading={deletingSession}
        onConfirm={confirmDeleteSession}
        onCancel={() => setDeleteSessionTarget(null)}
      />
    </div>
  )
}
