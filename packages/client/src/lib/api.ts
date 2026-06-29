// API client for Hermes Koa Gateway

// Always use relative URL to go through Vite proxy, avoiding CORS preflight
const API_URL = ''

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TokenResponse {
  access_token?: string
  refresh_token?: string
  token_type?: string
}

export interface AuthUser {
  id: string
  username: string
  email: string
  role: string
  created_at: number
  // 个人资料字段（用户中心可编辑，本地注册用户才有；LDAP/调试用户为空）
  name?: string
  dingtalk?: string
  organization?: string
  department?: string
  position?: string
  phone?: string
}

export interface AgentInfo {
  id: string
  name: string
  identity?: {
    name?: string
    emoji?: string
    avatar?: string
    theme?: string
    avatarUrl?: string
  }
}

export interface AgentListResult {
  defaultId: string
  mainKey: string
  scope: string
  agents: AgentInfo[]
}

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; name: string; path: string; media_type: string }
  | { type: 'file'; name: string; path: string; media_type?: string }

export interface AgentFileEntry {
  name: string
  path: string
  missing: boolean
  size: number
  updatedAtMs: number
}

export interface AgentFilesResult {
  agentId: string
  workspace: string
  files: AgentFileEntry[]
}

export interface AgentFileContent {
  agentId: string
  workspace: string
  file: { name: string; content: string }
}

export interface Session {
  key: string
  title?: string
  created_at: string | null
  updated_at: string | null
  preview?: string
  employeeId?: string
}

export interface ChatHistoryMessage {
  id?: string | number
  session_id?: string
  role: string
  content: string
  displayContent?: string
  attachments?: ContentBlock[]
  timestamp: string | number | null
  tool_call_id?: string | null
  tool_calls?: unknown
  tool_name?: string | null
  tool_input?: unknown
  finish_reason?: string | null
  reasoning?: string | null
  reasoning_details?: string | null
  reasoning_content?: string | null
  codex_reasoning_items?: string | null
}

export interface SessionDetail {
  id: string
  messages: ChatHistoryMessage[]
  created_at: string | null
  updated_at: string | null
}

export interface Skill {
  name: string
  description: string
  source?: string
  disabled?: boolean
  defaultEnabled?: boolean
  templateSkill?: boolean
}

export interface SlashCommandInfo {
  name: string
  description: string
  argument_hint: string | null
  aliases: string[]
  category: string
  scope: 'text' | 'native' | 'both'
  source: 'builtin' | 'skill'
  skill_name: string | null
}

export interface SlashCommandsResult {
  agentId: string
  commands: SlashCommandInfo[]
}

export interface AgentRunWaitResult {
  runId: string
  status: 'ok' | 'error' | 'timeout'
  startedAt: number | null
  endedAt: number | null
  error: unknown
}

// ---------------------------------------------------------------------------
// Session management
// ---------------------------------------------------------------------------
// Auth tokens are now stored in an HttpOnly cookie set by the server.
// The browser auto-attaches it on requests to the same origin (or per CORS
// `credentials: include` for cross-origin). The JS layer can no longer read
// the token directly — XSS cannot exfiltrate it.
//
// `isLoggedIn()` checks a non-HttpOnly "presence" cookie that the server
// sets alongside the HttpOnly one. It's a 1-byte marker, not a secret.

const SESSION_PRESENT_COOKIE = 'hermes_session_present'

export function getAccessToken(): string | null {
  // Retained for callers that just need *some* signal of an active session.
  // The real token is not visible to JS; this returns the presence marker.
  return hasSessionPresent() ? 'cookie-session' : null
}

function hasSessionPresent(): boolean {
  if (typeof document === 'undefined') return false
  return document.cookie.split('; ').some(c => c === `${SESSION_PRESENT_COOKIE}=1`)
}

export function isLoggedIn(): boolean {
  return hasSessionPresent()
}

function clearSessionPresent(): void {
  if (typeof document === 'undefined') return
  document.cookie = `${SESSION_PRESENT_COOKIE}=; max-age=0; path=/`
}

// ---------------------------------------------------------------------------
// Socket.IO Chat
// ---------------------------------------------------------------------------

import { io, Socket } from 'socket.io-client'

let chatSocket: Socket | null = null
let currentSocketProfile: string | null = null

export function getChatSocket(): Socket | null {
  return chatSocket
}

export function getCurrentSocketProfile(): string | null {
  return currentSocketProfile
}

export function connectChatSocket(profile?: string, sessionId?: string): Socket | null {
  if (!isLoggedIn()) return null

  // If profile changed, disconnect old socket and reconnect with new profile
  if (chatSocket && profile !== currentSocketProfile) {
    chatSocket.disconnect()
    chatSocket = null
    currentSocketProfile = null
  }

  if (!chatSocket) {
    currentSocketProfile = profile || null
    chatSocket = io('/', {
      // withCredentials lets the browser send the HttpOnly session cookie
      // on the Socket.IO handshake. The auth/query token is no longer needed
      // but is kept as a fallback for non-cookie deployments.
      withCredentials: true,
      path: '/socket.io',
      transports: ['polling', 'websocket'],
      query: {
        ...(profile ? { profile } : {}),
      },
    })
    chatSocket.on('connect', () => {
      if (sessionId) {
        chatSocket?.emit('resume', { session_id: sessionId })
      }
    })

    chatSocket.on('connect_error', (err: Error) => {
      console.error('[chat-socket] connect_error:', err.message)
      // Store the error so callers can check it
      ;(chatSocket as any).__connectError = err.message
    })

    chatSocket.on('reconnect_error', (err: Error) => {
      console.error('[chat-socket] reconnect_error:', err.message)
      ;(chatSocket as any).__connectError = err.message
    })
  }
  return chatSocket
}

export function disconnectChatSocket(): void {
  if (chatSocket) {
    chatSocket.disconnect()
    chatSocket = null
    currentSocketProfile = null
  }
}

// ---------------------------------------------------------------------------
// Core HTTP helper
// ---------------------------------------------------------------------------

async function parseErrorMessage(res: Response): Promise<string> {
  const text = await res.text()
  try {
    const data = JSON.parse(text) as { detail?: string; message?: string }
    return data.detail || data.message || `请求失败 (${res.status})`
  } catch {
    return text || `请求失败 (${res.status})`
  }
}

export async function fetchJSON<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  })

  if (res.status === 401) {
    clearSessionPresent()
    window.location.href = '/login'
    throw new Error('Session expired')
  }

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res))
  }

  return res.json() as Promise<T>
}

// ---------------------------------------------------------------------------
// Auth functions
// ---------------------------------------------------------------------------

export async function register(
  username: string,
  email: string,
  password: string,
): Promise<TokenResponse> {
  // Server sets the HttpOnly session cookie + presence cookie via Set-Cookie.
  // The response body still carries access_token for backward compat; we
  // intentionally do not write it to localStorage.
  return fetchJSON<TokenResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, email, password }),
  })
}

export async function login(
  username: string,
  password: string,
): Promise<TokenResponse> {
  return fetchJSON<TokenResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })
}

export async function ssoLogin(infoxToken: string): Promise<TokenResponse> {
  return fetchJSON<TokenResponse>('/api/auth/sso', {
    method: 'POST',
    body: JSON.stringify({ infox_token: infoxToken }),
  })
}

export async function logout(): Promise<void> {
  // Server revokes the token and clears the cookies; we additionally clear
  // the local presence marker in case the server request fails.
  try {
    await fetch(`${API_URL}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    })
  } catch (err) {
    console.error('Logout request failed:', err)
  }
  clearSessionPresent()
  window.location.href = '/login'
}

export async function getMe(): Promise<AuthUser> {
  const response = await fetchJSON<{ user: AuthUser }>('/api/auth/me')
  return response.user
}

export async function generateApiToken(): Promise<{ api_token: string; expires_in_days: number }> {
  return fetchJSON<{ api_token: string; expires_in_days: number }>('/api/auth/api-token', {
    method: 'POST',
  })
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<{ message: string }> {
  return fetchJSON<{ message: string }>('/api/auth/change-password', {
    method: 'PUT',
    body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
  })
}

export interface UserProfilePatch {
  name: string
  email: string
  dingtalk: string
  organization?: string
  department?: string
  position?: string
  phone?: string
}

/** 更新当前用户个人资料，返回更新后的用户对象。 */
export async function updateProfile(patch: UserProfilePatch): Promise<AuthUser> {
  const response = await fetchJSON<{ user: AuthUser }>('/api/auth/profile', {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
  return response.user
}

// ---------------------------------------------------------------------------
// Agent functions
// ---------------------------------------------------------------------------

export async function listAgents(): Promise<AgentListResult> {
  return fetchJSON<AgentListResult>('/api/employee/profiles')
}

export async function createAgent(
  name: string,
  workspace?: string,
): Promise<AgentInfo> {
  return fetchJSON<AgentInfo>('/api/employee/profiles', {
    method: 'POST',
    body: JSON.stringify({ name, workspace }),
  })
}

export async function updateAgent(
  agentId: string,
  updates: { name?: string; workspace?: string; model?: string; avatar?: string },
): Promise<Record<string, unknown>> {
  return fetchJSON<Record<string, unknown>>(`/api/employee/profiles/${encodeURIComponent(agentId)}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  })
}

export async function deleteAgent(
  agentId: string,
  deleteFiles?: boolean,
): Promise<void> {
  const params = deleteFiles ? '?delete_files=true' : ''
  await fetchJSON<unknown>(`/api/employee/profiles/${encodeURIComponent(agentId)}${params}`, {
    method: 'DELETE',
  })
}

export async function listAgentFiles(
  agentId: string,
): Promise<AgentFilesResult> {
  return fetchJSON<AgentFilesResult>(`/api/employee/profiles/${encodeURIComponent(agentId)}/files`)
}

export async function getAgentFile(
  agentId: string,
  name: string,
): Promise<AgentFileContent> {
  return fetchJSON<AgentFileContent>(`/api/employee/profiles/${encodeURIComponent(agentId)}/files/${encodeURIComponent(name)}`)
}

export async function setAgentFile(
  agentId: string,
  name: string,
  content: string,
): Promise<void> {
  await fetchJSON<unknown>(
    `/api/employee/profiles/${encodeURIComponent(agentId)}/files/${encodeURIComponent(name)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ content }),
    },
  )
}

// ---------------------------------------------------------------------------
// Session functions
// ---------------------------------------------------------------------------

export async function listSessions(): Promise<Session[]> {
  const res = await fetchJSON<{ sessions: any[] }>('/api/employee/sessions')
  return (res.sessions || []).map((s: any) => ({
    key: s.id,
    title: s.title || null,
    created_at: s.started_at ? new Date(s.started_at * 1000).toISOString() : null,
    updated_at: s.last_active ? new Date(s.last_active * 1000).toISOString() : null,
    preview: s.preview || null,
    employeeId: (s.profile && s.profile !== 'default') ? s.profile : undefined,
  }))
}

export async function listRecentSessions(limit = 5): Promise<Session[]> {
  const res = await fetchJSON<{ sessions: any[] }>(`/api/employee/sessions?limit=${limit}`)
  return (res.sessions || []).map((s: any) => ({
    key: s.id,
    title: s.title || null,
    created_at: s.started_at ? new Date(s.started_at * 1000).toISOString() : null,
    updated_at: s.last_active ? new Date(s.last_active * 1000).toISOString() : null,
  }))
}

function parseContentBlocks(content: string): unknown[] | null {
  const trimmed = content.trim()
  const looksLikeBlocks = (value: string) => value.startsWith('[') && value.endsWith(']')
  if (!looksLikeBlocks(trimmed) && !(trimmed.startsWith('"') && trimmed.endsWith('"'))) return null

  const candidates = [trimmed]
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    candidates.push(trimmed.slice(1, -1))
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate)
      if (Array.isArray(parsed)) return parsed
      if (typeof parsed === 'string' && looksLikeBlocks(parsed.trim())) candidates.push(parsed.trim())
    } catch {
      try {
        const normalized = candidate
          .replace(/'/g, '"')
          .replace(/\bTrue\b/g, 'true')
          .replace(/\bFalse\b/g, 'false')
          .replace(/\bNone\b/g, 'null')
        const parsed = JSON.parse(normalized)
        if (Array.isArray(parsed)) return parsed
        if (typeof parsed === 'string' && looksLikeBlocks(parsed.trim())) candidates.push(parsed.trim())
      } catch {
      }
    }
  }

  return null
}

function normalizeMessageContent(content: unknown): string {
  if (typeof content === 'string') {
    const parsedBlocks = parseContentBlocks(content)
    if (parsedBlocks) return normalizeMessageContent(parsedBlocks)
    return content
  }
  if (typeof content === 'number' || typeof content === 'boolean') return String(content)
  if (Array.isArray(content)) {
    return content
      .map(item => {
        if (item && typeof item === 'object') {
          const record = item as Record<string, unknown>
          if (record.type === 'thinking' || record.type === 'tool_use') return ''
          if (record.type === 'text') return normalizeMessageContent(record.text)
        }
        return normalizeMessageContent(item)
      })
      .map(text => text.trim())
      .filter(Boolean)
      .join('\n')
  }
  if (!content || typeof content !== 'object') return ''

  const record = content as Record<string, unknown>
  const direct = record.text ?? record.content ?? record.value
  if (direct !== undefined) return normalizeMessageContent(direct)
  return ''
}

function stripThinkingBlocks(content: string, streaming = false): string {
  let result = ''
  let index = 0
  const tagPattern = /<\/?(?:think|thinking|reasoning)\b[^>]*>/gi
  let openTag: RegExpExecArray | null

  while ((openTag = tagPattern.exec(content)) !== null) {
    if (openTag[0].startsWith('</')) continue
    const before = content.slice(index, openTag.index)
    const name = openTag[0].match(/^<\s*(think|thinking|reasoning)\b/i)?.[1]
    if (!name) continue
    const closePattern = new RegExp(`<\\/\\s*${name}\\s*>`, 'i')
    closePattern.lastIndex = 0
    const afterOpen = content.slice(tagPattern.lastIndex)
    const closeMatch = closePattern.exec(afterOpen)
    result += before
    if (!closeMatch) {
      if (streaming) {
        index = content.length
        break
      }
      continue
    }
    index = tagPattern.lastIndex + closeMatch.index + closeMatch[0].length
    tagPattern.lastIndex = index
  }

  return (result + content.slice(index)).trim()
}

function hasToolCalls(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed || trimmed === 'null' || trimmed === '[]') return false
  try {
    const parsed = JSON.parse(trimmed)
    return Array.isArray(parsed) ? parsed.length > 0 : Boolean(parsed)
  } catch {
    return true
  }
}

export function visibleAssistantContent(content: unknown, options: { streaming?: boolean } = {}): string {
  return stripThinkingBlocks(normalizeMessageContent(content), options.streaming === true)
}

function visibleMessageContent(msg: ChatHistoryMessage): string {
  return msg.role === 'assistant' ? visibleAssistantContent(msg.content) : normalizeMessageContent(msg.content)
}

function isVisibleSessionMessage(msg: ChatHistoryMessage): boolean {
  if (msg.role !== 'user' && msg.role !== 'assistant') return false
  if (
    msg.role === 'assistant' &&
    (msg.finish_reason === 'tool_calls' ||
      msg.tool_call_id ||
      msg.tool_name ||
      hasToolCalls(msg.tool_calls))
  ) {
    return false
  }
  // If message has attachments (image/file blocks), it's always visible even if text is empty
  if (extractAttachments(msg.content)) return true
  return visibleMessageContent(msg).length > 0
}

function isImageOrFileBlock(b: unknown): b is ContentBlock {
  return b && typeof b === 'object' && 'type' in b && ((b as ContentBlock).type === 'image' || (b as ContentBlock).type === 'file')
}

function parseAttachmentFromText(content: string): ContentBlock[] | undefined {
  const blocks: ContentBlock[] = []
  const imageRegex = /\[Image:\s*([^\]]+)\]/g
  const fileRegex = /\[File:\s*([^\]]+)\]/g

  let match
  while ((match = imageRegex.exec(content)) !== null) {
    const path = match[1].trim()
    const name = path.split('/').pop() || path
    blocks.push({ type: 'image', name, path, media_type: '' })
  }
  while ((match = fileRegex.exec(content)) !== null) {
    const path = match[1].trim()
    const name = path.split('/').pop() || path
    blocks.push({ type: 'file', name, path, media_type: '' })
  }

  return blocks.length > 0 ? blocks : undefined
}

function extractAttachments(content: unknown): ContentBlock[] | undefined {
  if (Array.isArray(content)) {
    const attachments = (content as unknown[]).filter(isImageOrFileBlock)
    return attachments.length > 0 ? attachments as ContentBlock[] : undefined
  }

  if (typeof content === 'string') {
    // Try JSON format first
    const parsed = parseContentBlocks(content)
    if (parsed && Array.isArray(parsed)) {
      const attachments = parsed.filter(isImageOrFileBlock)
      if (attachments.length > 0) return attachments as ContentBlock[]
    }
    // Try text format [Image: path] or [File: path]
    return parseAttachmentFromText(content)
  }

  return undefined
}

export function visibleSessionMessages(messages: ChatHistoryMessage[] = []): ChatHistoryMessage[] {
  return messages
    .filter(isVisibleSessionMessage)
    .map(msg => {
      const attachments = extractAttachments(msg.content)
      let content = visibleMessageContent(msg)
      // Remove [File: ...] and [Image: ...] patterns from text since they appear as attachments
      content = content.replace(/\[(?:File|Image):\s*[^\]]+\]/g, '').trim()
      return {
        ...msg,
        content,
        ...(attachments ? { attachments } : {}),
      }
    })
}

export async function getSession(key: string): Promise<SessionDetail> {
  return fetchJSON<SessionDetail>(`/api/employee/sessions/${encodeURIComponent(key)}`)
}

export async function deleteSession(key: string): Promise<void> {
  await fetchJSON<unknown>(`/api/employee/sessions/${encodeURIComponent(key)}`, {
    method: 'DELETE',
  })
}

export async function updateSessionTitle(
  key: string,
  title: string,
): Promise<{ ok: boolean; key: string; title: string | null }> {
  return fetchJSON<{ ok: boolean; key: string; title: string | null }>(
    `/api/employee/sessions/${encodeURIComponent(key)}/rename`,
    {
      method: 'PUT',
      body: JSON.stringify({ title }),
    },
  )
}

// ---------------------------------------------------------------------------
// Chat functions (Socket.IO)
// ---------------------------------------------------------------------------

export type ChatInput = string | ContentBlock[]

export async function sendChatMessage(
  sessionKey: string,
  message: ChatInput,
  profile?: string,
  options?: { waitForCompletion?: boolean },
): Promise<{ ok: boolean; runId: string | null }> {
  return new Promise((resolve, reject) => {
    const socket = connectChatSocket(profile)
    if (!socket) {
      reject(new Error('Not connected to chat server'))
      return
    }

    // Check for a stored connection error (set by connect_error handler)
    const connectError = (socket as any).__connectError
    if (connectError && !socket.connected) {
      reject(new Error(`网关连接失败，请检查 gateway 是否正在运行: ${connectError}`))
      return
    }

    // If socket is not connected and has no pending connection, reject early
    // instead of waiting 30s for timeout (gateway is likely down)
    if (!socket.connected && !socket.active) {
      reject(new Error('网关未连接，请检查 gateway 服务是否正常'))
      return
    }

    let resolved = false

    let runId: string | null = null

    const onStarted = (data: any) => {
      runId = data.run_id || null
      if (!options?.waitForCompletion && !resolved) {
        resolved = true
        cleanup()
        resolve({ ok: true, runId })
      }
    }

    const onCompleted = (data: any) => {
      if (data.session_id !== sessionKey) return
      if (!resolved) {
        resolved = true
        cleanup()
        resolve({ ok: true, runId: data.run_id || runId })
      }
    }

    const onError = (err: any) => {
      if (err?.session_id && err.session_id !== sessionKey) return
      if (!resolved) {
        resolved = true
        cleanup()
        const message = err?.message || (typeof err?.error === 'string' ? err.error : err?.error?.message) || 'Chat error'
        reject(new Error(message))
      }
    }

    const cleanup = () => {
      socket.off('run.started', onStarted)
      socket.off('run.completed', onCompleted)
      socket.off('run.error', onError)
      socket.off('run.failed', onError)
    }

    socket.emit('run', {
      input: message,
      session_id: sessionKey,
    })

    socket.on('run.started', onStarted)
    socket.on('run.completed', onCompleted)
    socket.on('run.error', onError)
    socket.on('run.failed', onError)

    const timeoutMs = options?.waitForCompletion ? 120000 : 30000
    setTimeout(() => {
      if (!resolved) {
        resolved = true
        cleanup()
        reject(new Error('Chat timeout'))
      }
    }, timeoutMs)
  })
}

export async function waitForAgentRun(..._args: any[]): Promise<AgentRunWaitResult> {
  // Hermes doesn't have a waitForAgentRun HTTP endpoint
  // The run status comes through Socket.IO events
  return {
    runId: '',
    status: 'ok',
    startedAt: null,
    endedAt: null,
    error: null,
  }
}

export async function uploadFileToWorkspace(
  file: File,
  targetDir = 'workspace/uploads',
  employeeId?: string,
): Promise<{ name: string; path: string }> {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('path', targetDir)

  // Use local BFF handler which writes to Hermes workspace via file-provider
  const endpoint = employeeId
    ? `/api/employee/employees/${encodeURIComponent(employeeId)}/filemanager/upload`
    : `/api/employee/files/upload?path=${encodeURIComponent(targetDir)}`

  const res = await fetch(`${API_URL}${endpoint}`, {
    method: 'POST',
    credentials: 'include',
    body: formData,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    throw new Error(err.detail || 'Upload failed')
  }
  const data = await res.json()
  // BFF returns { files: [{ name, path }] }
  const fileInfo = Array.isArray(data.files) ? data.files[0] : data
  return { name: fileInfo.name, path: fileInfo.path }
}

// ---------------------------------------------------------------------------
// Network blacklist
// ---------------------------------------------------------------------------

export type NetworkBlacklistRuleType = 'domain' | 'url' | 'keyword' | 'ip' | 'filetype'
export type NetworkBlacklistRuleStatus = 'enabled' | 'disabled'

export interface NetworkBlacklistRule {
  id: string
  name: string
  type: NetworkBlacklistRuleType
  content: string
  description: string
  status: NetworkBlacklistRuleStatus
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface NetworkBlacklistConfig {
  enabled: boolean
  policy: 'block' | 'log'
  rules: NetworkBlacklistRule[]
}

export async function getNetworkBlacklist(): Promise<NetworkBlacklistConfig> {
  return fetchJSON<NetworkBlacklistConfig>('/api/hermes/network-blacklist')
}

export async function updateNetworkBlacklist(params: Partial<Pick<NetworkBlacklistConfig, 'enabled' | 'policy'>>): Promise<void> {
  await fetchJSON<{ success: boolean }>('/api/hermes/network-blacklist', {
    method: 'PUT',
    body: JSON.stringify(params),
  })
}

export async function createNetworkBlacklistRule(params: Omit<NetworkBlacklistRule, 'id' | 'createdAt' | 'updatedAt'>): Promise<NetworkBlacklistRule> {
  return fetchJSON<NetworkBlacklistRule>('/api/hermes/network-blacklist/rules', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export async function updateNetworkBlacklistRule(id: string, params: Partial<Omit<NetworkBlacklistRule, 'id' | 'createdAt' | 'updatedAt' | 'createdBy'>>): Promise<NetworkBlacklistRule> {
  return fetchJSON<NetworkBlacklistRule>(`/api/hermes/network-blacklist/rules/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(params),
  })
}

export async function deleteNetworkBlacklistRule(id: string): Promise<void> {
  await fetchJSON<{ success: boolean }>(`/api/hermes/network-blacklist/rules/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

// ---------------------------------------------------------------------------
// Other
// ---------------------------------------------------------------------------

export async function listSlashCommands(agentId?: string): Promise<SlashCommandsResult> {
  const params = agentId ? `?agentId=${encodeURIComponent(agentId)}` : ''
  return fetchJSON<SlashCommandsResult>(`/api/employee/commands${params}`)
}

export async function listSkills(): Promise<Skill[]> {
  const data = await fetchJSON<{ categories: Array<{ skills: Skill[] }>; archived: Skill[] }>('/api/employee/skills')
  // Flatten skills from all categories
  const allSkills: Skill[] = []
  for (const cat of (data.categories || [])) {
    for (const skill of (cat.skills || [])) {
      allSkills.push(skill)
    }
  }
  return allSkills
}

export async function listAvailableSkills(employeeId: string): Promise<Skill[]> {
  const data = await fetchJSON<{ categories: Array<{ skills: Skill[] }>; archived: Skill[] }>(
    `/api/employees/${encodeURIComponent(employeeId)}/available-skills`
  )
  const allSkills: Skill[] = []
  for (const cat of (data.categories || [])) {
    for (const skill of (cat.skills || [])) {
      allSkills.push(skill)
    }
  }
  return allSkills
}

export async function deleteSkill(name: string): Promise<void> {
  await fetchJSON(`/api/employee/skills/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  })
}

export async function toggleSkill(name: string, enabled: boolean): Promise<void> {
  await fetchJSON('/api/employee/skills/toggle', {
    method: 'PUT',
    body: JSON.stringify({ name, enabled }),
  })
}

export async function uploadSkillZip(file: File): Promise<Skill> {
  const formData = new FormData()
  formData.append('file', file)

  const res = await fetch(`${API_URL}/api/employee/skills/upload`, {
    method: 'POST',
    credentials: 'include',
    body: formData,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    throw new Error(err.detail || 'Upload failed')
  }
  return res.json()
}

export function downloadSkillUrl(name: string): string {
  return `${API_URL}/api/employee/skills/${encodeURIComponent(name)}/download`
}

// ---------------------------------------------------------------------------
// Container Info & Maintenance
// ---------------------------------------------------------------------------

export interface ContainerPort {
  container_port: string
  host_port: string | null
}

export interface ContainerInfo {
  container_name: string | null
  status: string
  docker_id: string | null
  created_at: string | null
  ports?: ContainerPort[]
}

export async function getContainerInfo(): Promise<ContainerInfo> {
  return fetchJSON<ContainerInfo>('/api/employee/container/info')
}

export interface DoctorFixResult {
  exit_code: number
  stdout: string
  stderr: string
  restarted?: boolean
}

export async function runDoctorFix(): Promise<DoctorFixResult> {
  return fetchJSON<DoctorFixResult>('/api/employee/container/doctor-fix', {
    method: 'POST',
  })
}

// ---------------------------------------------------------------------------
// Cron Jobs
// ---------------------------------------------------------------------------

export interface CronJob {
  id: string
  name: string
  enabled: boolean
  schedule_kind: string
  schedule_display: string
  schedule_expr: string | null
  schedule_every_ms: number | null
  message: string
  deliver: boolean
  channel: string | null
  to: string | null
  next_run_at_ms: number | null
  last_run_at_ms: number | null
  last_status: string | null
  last_error: string | null
  created_at_ms: number
  profile?: string
}

function normalizeCronJob(j: any): CronJob {
  // Handle nested message fields from various API response shapes
  let message = ''
  if (j.message != null && j.message !== '') message = j.message
  else if (j.prompt != null && j.prompt !== '') message = j.prompt
  else if (j.text != null && j.text !== '') message = j.text
  else if (j.content != null && j.content !== '') message = j.content
  else if (j.description != null && j.description !== '') message = j.description
  else if (j.schedule?.prompt) message = j.schedule.prompt
  else if (j.schedule?.message) message = j.schedule.message
  else if (j.schedule?.text) message = j.schedule.text

  return {
    id: j.id || j.job_id || '',
    name: j.name || '',
    enabled: j.enabled ?? true,
    schedule_kind: j.schedule?.kind || '',
    schedule_display: j.schedule_display || j.schedule?.display || '',
    schedule_expr: j.schedule?.expr || null,
    schedule_every_ms: j.schedule?.minutes ? j.schedule.minutes * 60000 : null,
    message,
    deliver: !!j.deliver && j.deliver !== 'local',
    channel: j.deliver && j.deliver !== 'local' ? j.deliver : null,
    to: j.origin?.chat_id || null,
    next_run_at_ms: j.next_run_at ? new Date(j.next_run_at).getTime() : null,
    last_run_at_ms: j.last_run_at ? new Date(j.last_run_at).getTime() : null,
    last_status: j.last_status || null,
    last_error: j.last_error || j.last_delivery_error || null,
    created_at_ms: j.created_at ? new Date(j.created_at).getTime() : 0,
  }
}

export async function listCronJobs(includeDisabled = true, profile?: string): Promise<CronJob[]> {
  let params = ''
  if (profile) params += `profile=${encodeURIComponent(profile)}&`
  if (includeDisabled) params += 'include_disabled=true'
  const data = await fetchJSON<any>(`/api/employee/cron/jobs${params ? '?' + params : ''}`)
  const jobs: any[] = Array.isArray(data) ? data : (data.jobs || [])
  return jobs.map(normalizeCronJob)
}

export async function createCronJob(params: {
  name: string
  message: string
  every_seconds?: number
  cron_expr?: string
  at_iso?: string
  deliver?: boolean
  channel?: string
  to?: string
  profile?: string
}): Promise<CronJob> {
  const { profile, ...body } = params
  const headers: Record<string, string> = {}
  if (profile) headers['x-hermes-profile'] = profile
  const data = await fetchJSON<any>('/api/employee/cron/jobs', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  const job = normalizeCronJob(data.job || data)
  if (profile) job.profile = profile
  return job
}

export async function deleteCronJob(jobId: string, profile?: string): Promise<void> {
  const headers: Record<string, string> = {}
  if (profile) headers['x-hermes-profile'] = profile
  const res = await fetch(`${API_URL}/api/employee/cron/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers,
  })
  if (!res.ok && res.status !== 204) {
    throw new Error(`Delete failed: ${res.status}`)
  }
}

export async function toggleCronJob(jobId: string, enabled: boolean, profile?: string): Promise<CronJob> {
  const headers: Record<string, string> = {}
  if (profile) headers['x-hermes-profile'] = profile
  const data = await fetchJSON<any>(
    `/api/employee/cron/jobs/${encodeURIComponent(jobId)}/toggle`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify({ enabled }),
    },
  )
  if (data && data.id) return data as CronJob
  return { id: jobId, enabled } as unknown as CronJob
}

export async function runCronJob(jobId: string, profile?: string): Promise<void> {
  const headers: Record<string, string> = {}
  if (profile) headers['x-hermes-profile'] = profile
  await fetchJSON<unknown>(
    `/api/employee/cron/jobs/${encodeURIComponent(jobId)}/run`,
    { method: 'POST', headers },
  )
}

export async function updateCronJob(jobId: string, params: {
  name?: string
  message?: string
  every_seconds?: number
  cron_expr?: string
  at_iso?: string
  deliver?: boolean
  channel?: string
  to?: string
  profile?: string
}): Promise<CronJob> {
  const { profile, ...body } = params
  const headers: Record<string, string> = {}
  if (profile) headers['x-hermes-profile'] = profile
  const data = await fetchJSON<any>(
    `/api/employee/cron/jobs/${encodeURIComponent(jobId)}`,
    {
      method: 'PATCH',
      headers,
      body: JSON.stringify(body),
    },
  )
  const result = normalizeCronJob(data.job || data)
  if (profile) result.profile = profile
  return result
}

export async function getCronJob(jobId: string, profile?: string): Promise<CronJob> {
  const headers: Record<string, string> = {}
  if (profile) headers['x-hermes-profile'] = profile
  const data = await fetchJSON<any>(
    `/api/employee/cron/jobs/${encodeURIComponent(jobId)}`,
    { headers },
  )
  const job = data.job || data
  return normalizeCronJob(job)
}

// ---------------------------------------------------------------------------
// Cron Run History
// ---------------------------------------------------------------------------

export interface RunEntry {
  jobId: string
  fileName: string
  runTime: string
  size: number
  hasOutput?: boolean
  status?: string | null
  error?: string | null
  // 任务元数据（后端从 jobs.json 关联填充）
  jobName?: string | null
  profile?: string | null
  channel?: string | null
  // 推送状态：仅非本地渠道有值
  deliveryStatus?: 'ok' | 'error' | null
  deliveryError?: string | null
}

export interface RunDetail {
  jobId: string
  fileName: string
  runTime: string
  content: string
}

export async function listCronRuns(jobId?: string): Promise<RunEntry[]> {
  const params = jobId ? `?jobId=${encodeURIComponent(jobId)}` : ''
  const data = await fetchJSON<{ runs: RunEntry[] }>(`/api/cron-history${params}`)
  return data?.runs ?? []
}

export async function readCronRun(jobId: string, fileName: string): Promise<RunDetail> {
  return fetchJSON<RunDetail>(
    `/api/cron-history/${encodeURIComponent(jobId)}/${encodeURIComponent(fileName)}`,
  )
}

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

export interface ModelChoice {
  id: string
  name: string
  provider: string
  contextWindow?: number
  reasoning?: boolean
}

export interface ProfileModel {
  name: string
  provider: string
  model: string
}

export interface ModelsResult {
  models: ModelChoice[]
  configuredModel: string
  configuredProviders: Record<string, unknown>
  builtinProviders?: Record<string, { base_url?: string; api_key?: string }>
  profileModels: ProfileModel[]
}

export async function listModels(): Promise<ModelsResult> {
  // Get providers and available models from config endpoint
  // /api/employee/models/config returns models from PROVIDER_PRESETS as fallback when no API keys configured
  try {
    const config = await fetchJSON<{
      default_model: string;
      configured_providers: Record<string, any>;
      builtin_providers?: Record<string, { base_url?: string; api_key?: string }>;
      models: ModelChoice[];
      profile_models?: ProfileModel[]
    }>('/api/employee/models/config')
    return {
      models: config.models || [],
      configuredModel: config.default_model || '',
      configuredProviders: config.configured_providers || {},
      builtinProviders: config.builtin_providers || {},
      profileModels: config.profile_models || [],
    }
  } catch {
    return {
      models: [],
      configuredModel: '',
      configuredProviders: {},
      builtinProviders: {},
      profileModels: [],
    }
  }
}

export async function updateModelsConfig(params: {
  providers?: Record<string, unknown>
  defaultModel?: string
}): Promise<void> {
  await fetchJSON<unknown>('/api/employee/models/config', {
    method: 'PUT',
    body: JSON.stringify(params),
  })
}

export async function getModelOptions(): Promise<Record<string, { id: string; name: string; label: string }[]>> {
  return fetchJSON('/api/employee/models/options')
}

// ---------------------------------------------------------------------------
// File manager (~/.openclaw)
// ---------------------------------------------------------------------------

export interface FileEntry {
  name: string
  path: string
  type: 'file' | 'directory'
  size: number | null
  content_type?: string | null
  modified: string
}

export interface BrowseResult {
  type: 'directory'
  path: string
  root: string
  items: FileEntry[]
}

export interface FileContentResult {
  type: 'file'
  path: string
  name: string
  size: number
  content_type: string
  modified: string
  content?: string
}

export async function browseFiles(dirPath = ''): Promise<BrowseResult> {
  const params = dirPath ? `?path=${encodeURIComponent(dirPath)}` : ''
  return fetchJSON<BrowseResult>(`/api/employee/files/list${params}`)
}

export async function downloadFileUrl(filePath: string): Promise<string> {
  const params = `?path=${encodeURIComponent(filePath)}`
  // Browser auto-attaches the HttpOnly session cookie — no need to append
  // ?token= explicitly. CORS `credentials: include` is set on the request.
  return `${API_URL}/api/employee/filemanager/download${params}`
}

export async function uploadFile(file: File, dirPath = '', employeeId?: string): Promise<FileEntry> {
  const formData = new FormData()
  formData.append('file', file)
  if (dirPath) formData.append('path', dirPath)

  // If employeeId is provided, proxy to the employee's container
  const endpoint = employeeId
    ? `/api/employee/employees/${encodeURIComponent(employeeId)}/filemanager/upload`
    : `/api/employee/filemanager/upload`

  const res = await fetch(`${API_URL}${endpoint}`, {
    method: 'POST',
    credentials: 'include',
    body: formData,
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Upload failed: ${body}`)
  }
  return res.json()
}

export async function deleteFile(filePath: string): Promise<void> {
  await fetchJSON<unknown>(
    `/api/employee/files/delete?path=${encodeURIComponent(filePath)}`,
    { method: 'DELETE' },
  )
}

export async function createDirectory(dirPath: string): Promise<void> {
  await fetchJSON<unknown>(
    `/api/employee/files/mkdir?path=${encodeURIComponent(dirPath)}`,
    { method: 'POST' },
  )
}

// ---------------------------------------------------------------------------
// Skills marketplace (skills.sh)
// ---------------------------------------------------------------------------

export interface SkillSearchResult {
  slug: string
  url: string
  installs: string
}

export async function searchSkills(
  query: string,
  limit = 10,
): Promise<{ results: SkillSearchResult[] }> {
  return fetchJSON<{ results: SkillSearchResult[] }>(
    '/api/employee/marketplaces/skills/search',
    {
      method: 'POST',
      body: JSON.stringify({ query, limit }),
    },
  )
}

export async function installSkill(
  slug: string,
): Promise<{ ok: boolean; output: string }> {
  return fetchJSON<{ ok: boolean; output: string }>(
    '/api/employee/marketplaces/skills/install',
    {
      method: 'POST',
      body: JSON.stringify({ slug }),
    },
  )
}

// ---------------------------------------------------------------------------
// Git repo skill scanning & installation
// ---------------------------------------------------------------------------

export interface GitSkillInfo {
  name: string
  description: string
  relativePath: string
}

export interface GitScanResult {
  repo: string
  repoName: string
  skills: GitSkillInfo[]
  cacheKey: string
}

export async function scanGitSkills(url: string): Promise<GitScanResult> {
  return fetchJSON<GitScanResult>(
    '/api/employee/marketplaces/git/scan-skills',
    {
      method: 'POST',
      body: JSON.stringify({ url }),
    },
  )
}

export async function installGitSkills(
  cacheKey: string,
  skillNames: string[],
): Promise<{ ok: boolean; installed: string[]; errors: string[] }> {
  return fetchJSON<{ ok: boolean; installed: string[]; errors: string[] }>(
    '/api/employee/marketplaces/git/install-skills',
    {
      method: 'POST',
      body: JSON.stringify({ cacheKey, skillNames }),
    },
  )
}

// ---------------------------------------------------------------------------
// Gateway control
// ---------------------------------------------------------------------------

export async function restartGateway(): Promise<{ success: boolean; message: string }> {
  return fetchJSON<{ success: boolean; message: string }>('/api/employee/settings/gateway/restart', {
    method: 'POST',
  })
}

export async function startGateway(name: string): Promise<void> {
  await fetchJSON(`/api/employee/gateways/${encodeURIComponent(name)}/start`, { method: 'POST' })
}

export async function stopGateway(name: string): Promise<void> {
  await fetchJSON(`/api/employee/gateways/${encodeURIComponent(name)}/stop`, { method: 'POST' })
}

export interface GatewayStatus {
  profile: string
  port: number
  host: string
  url: string
  running: boolean
  pid?: number
}

export async function listGateways(): Promise<{ gateways: GatewayStatus[] }> {
  return fetchJSON<{ gateways: GatewayStatus[] }>('/api/employee/gateways')
}

// ---------------------------------------------------------------------------
// Plugins / Extensions
// ---------------------------------------------------------------------------

export interface PluginInfo {
  name: string
  description: string
  source: string
  version?: string
  installedAt?: string
  enabled?: boolean
  agents: Array<{ name: string; description: string; model: string | null }>
  commands: Array<{ name: string; description: string; argument_hint: string | null }>
  skills: string[]
}

export async function listPlugins(): Promise<PluginInfo[]> {
  return fetchJSON<PluginInfo[]>('/api/employee/plugins')
}

export async function installPlugin(spec: string): Promise<{ ok: boolean; output: string }> {
  return fetchJSON<{ ok: boolean; output: string }>('/api/employee/plugins/install', {
    method: 'POST',
    body: JSON.stringify({ spec }),
  })
}

export async function uninstallPlugin(name: string): Promise<{ ok: boolean }> {
  return fetchJSON<{ ok: boolean }>(`/api/employee/plugins/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  })
}

export async function logoutChannel(
  channelType: string,
  accountId?: string,
): Promise<Record<string, unknown>> {
  return fetchJSON<Record<string, unknown>>(
    `/api/employee/channels/${encodeURIComponent(channelType)}/logout`,
    {
      method: 'POST',
      body: JSON.stringify({ accountId }),
    },
  )
}

// ---------------------------------------------------------------------------
// AI Employee APIs
// ---------------------------------------------------------------------------

export interface AIEmployee {
  id: string
  name: string
  role: string
  avatar: string
  emoji: string
  bio: string
  persona: {
    description: string
    personality: string[]
    tone: string
    expertise: string[]
  }
  // Flat fields for EmployeeForm (persona tab)
  persona_description?: string
  persona_tone?: string
  personality_tags?: string[]
  expertise_domains?: string[]
  status: string
  is_core: boolean
  skills_preferences?: { enabled: string[]; disabled: string[] }
  skills?: Array<{ name: string; enabled: boolean }>
}

export async function listEmployees(): Promise<{ employees: AIEmployee[] }> {
  const data = await fetchJSON<{ profiles: HermesProfile[] }>('/api/employee/profiles', {
    headers: { 'Cache-Control': 'no-cache' },
  })
  return {
    employees: (data.profiles || []).map(profileToEmployee)
  }
}

interface HermesProfile {
  name: string
  alias: string
  role: string
  model: string
  provider: string
  gateway: string
  avatar: string
  description: string
  keywords: string[]
  personality: string
  skills_preferences: { enabled: string[]; disabled: string[] }
  mcp_services: Array<{ name: string; endpoint: string; enabled: boolean; auth_token: string }>
  active: boolean
  persona_description?: string
  persona_tone?: string
  personality_tags?: string[]
  expertise_domains?: string[]
  status?: 'draft' | 'published' | 'paused'
}

function profileToEmployee(p: HermesProfile): AIEmployee {
  return {
    id: p.name,
    name: p.alias || p.name,
    role: p.role || '',
    avatar: p.avatar || '',
    emoji: '',
    bio: p.description || '',
    gateway: p.gateway,
    // Flat fields for EmployeeForm.setFormData (persona tab)
    persona_description: p.persona_description || p.description || '',
    persona_tone: p.persona_tone || '',
    // Nested persona object for other consumers
    persona: {
      description: p.persona_description || p.description || '',
      personality: p.personality_tags || (p.personality ? [p.personality] : []),
      tone: p.persona_tone || '',
      expertise: p.expertise_domains || [],
    },
    status: p.status || 'draft',
    is_core: false,
    skills_preferences: p.skills_preferences || { enabled: [], disabled: [] },
    skills: [
      ...(p.skills_preferences?.enabled.map(name => ({ name, enabled: true })) || []),
      ...(p.skills_preferences?.disabled.map(name => ({ name, enabled: false })) || []),
    ],
  }
}

export async function getEmployee(employeeId: string): Promise<AIEmployee> {
  const data = await fetchJSON<{ profile: HermesProfile }>(`/api/employee/profiles/${encodeURIComponent(employeeId)}`)
  return profileToEmployee(data.profile)
}

export async function createEmployee(data: {
  id: string
  name: string
  role: string
  avatar?: string
  emoji?: string
  bio?: string
  persona_description?: string
  persona_tone?: string
  persona_personality?: string[]
  persona_expertise?: string[]
  status?: string
  is_core?: boolean
}): Promise<{ id: string; name: string; message: string; gateway_error: string | null }> {
  const created = await fetchJSON<{ id?: string; name?: string; message?: string; gateway_error?: string | null }>('/api/employee/profiles', {
    method: 'POST',
    body: JSON.stringify({ name: data.id }),
  })

  await updateEmployee(data.id, {
    name: data.name,
    role: data.role,
    avatar: data.avatar,
    emoji: data.emoji,
    bio: data.bio,
    persona_description: data.persona_description,
    persona_tone: data.persona_tone,
    persona_personality: data.persona_personality,
    persona_expertise: data.persona_expertise,
    status: data.status,
    is_core: data.is_core,
  })

  return {
    id: data.id,
    name: data.name,
    message: created.message || 'Employee created successfully',
    gateway_error: created.gateway_error || null,
  }
}

export async function updateEmployee(employeeId: string, data: {
  name?: string
  role?: string
  avatar?: string
  emoji?: string
  bio?: string
  persona_description?: string
  persona_tone?: string
  persona_personality?: string[]
  persona_expertise?: string[]
  status?: string
  is_core?: boolean
}): Promise<{ id: string; name: string; message: string }> {
  return fetchJSON<{ id: string; name: string; message: string }>(
    `/api/employee/employees/${encodeURIComponent(employeeId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    },
  )
}

export async function deleteEmployee(employeeId: string): Promise<{ id: string; message: string }> {
  return fetchJSON<{ id: string; message: string }>(
    `/api/employee/employees/${encodeURIComponent(employeeId)}`,
    { method: 'DELETE', headers: { 'Cache-Control': 'no-cache' } },
  )
}

export async function deleteProfile(name: string): Promise<{ success: boolean }> {
  return fetchJSON<{ success: boolean }>(
    `/api/employee/profiles/${encodeURIComponent(name)}`,
    { method: 'DELETE' },
  )
}

// ---------------------------------------------------------------------------
// Employee Container Management
// ---------------------------------------------------------------------------

export interface EmployeeContainerInfo {
  container_name: string | null
  status: string | null  // "none" | "creating" | "running" | "paused" | "archived"
  docker_id: string | null
  created_at: string | null
  ports?: { container_port: string; host_port: string | null }[]
}

export async function getEmployeeContainerInfo(employeeId: string): Promise<EmployeeContainerInfo> {
  return fetchJSON<EmployeeContainerInfo>(
    `/api/employee/employees/${encodeURIComponent(employeeId)}/container/info`
  )
}

export async function startEmployeeContainer(employeeId: string): Promise<{ ok: boolean; container_id?: string; status?: string }> {
  return fetchJSON<{ ok: boolean; container_id?: string; status?: string }>(
    `/api/admin/employees/${encodeURIComponent(employeeId)}/container/start`,
    { method: 'POST' }
  )
}

export async function pauseEmployeeContainer(employeeId: string): Promise<{ ok: boolean }> {
  return fetchJSON<{ ok: boolean }>(
    `/api/admin/employees/${encodeURIComponent(employeeId)}/container/pause`,
    { method: 'POST' }
  )
}

export async function deleteEmployeeContainer(employeeId: string): Promise<{ ok: boolean }> {
  return fetchJSON<{ ok: boolean }>(
    `/api/admin/employees/${encodeURIComponent(employeeId)}/container`,
    { method: 'DELETE' }
  )
}

export async function assignSkill(employeeId: string, skillName: string, enabled = true): Promise<{ message: string }> {
  return fetchJSON<{ message: string }>(
    `/api/employees/${encodeURIComponent(employeeId)}/skills`,
    {
      method: 'POST',
      body: JSON.stringify({ skill_name: skillName, enabled }),
    },
  )
}

export async function removeSkill(employeeId: string, skillName: string): Promise<{ message: string }> {
  return fetchJSON<{ message: string }>(
    `/api/employees/${encodeURIComponent(employeeId)}/skills/${encodeURIComponent(skillName)}`,
    { method: 'DELETE' },
  )
}

// ---------------------------------------------------------------------------
// Employee Channel Configuration
// ---------------------------------------------------------------------------

export interface EmployeeChannelConfig {
  id?: string
  channel_type: string
  enabled: boolean
  config: Record<string, any>
}

export interface ChannelDefinition {
  name: string
  fields: Array<{
    key: string
    label: string
    type: 'text' | 'password' | 'email' | 'number'
    required: boolean
    hint?: string
  }>
}

export async function getEmployeeChannelDefinitions(employeeId: string): Promise<{ channels: Record<string, ChannelDefinition> }> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/channels/definitions`)
}

export async function getEmployeeChannels(employeeId: string): Promise<{ channels: EmployeeChannelConfig[] }> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/channels`)
}

export async function getEmployeeChannelConfig(employeeId: string, channelType: string): Promise<EmployeeChannelConfig> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/channels/${encodeURIComponent(channelType)}`)
}

export async function saveEmployeeChannelConfig(
  employeeId: string,
  channelType: string,
  config: { enabled: boolean; config: Record<string, any> }
): Promise<{ id: string; message: string }> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/channels/${encodeURIComponent(channelType)}`, {
    method: 'POST',
    body: JSON.stringify(config),
  })
}

export async function deleteEmployeeChannelConfig(
  employeeId: string,
  channelType: string,
): Promise<{ message: string }> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/channels/${encodeURIComponent(channelType)}`, {
    method: 'DELETE',
  })
}

// ---------------------------------------------------------------------------
// Employee Sessions
// ---------------------------------------------------------------------------

export interface UserSession {
  id: string
  user_id: string
  employee_id: string
  session_key: string
  title: string | null
  status: 'active' | 'archived' | 'closed'
  session_metadata: Record<string, any>
  created_at: string
  updated_at: string
  archived_at: string | null
}

export interface SessionMessage {
  id: number
  user_id: string
  employee_id: string
  session_key: string
  message: string
  reply: string
  created_at: string
}

export async function listEmployeeSessions(
  employeeId: string,
  status?: 'active' | 'archived' | 'all',
): Promise<{ sessions: UserSession[] }> {
  const params = status && status !== 'all' ? `?status=${status}` : ''
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/sessions${params}`)
}

export async function createEmployeeSession(
  employeeId: string,
  title?: string,
): Promise<UserSession> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/sessions`, {
    method: 'POST',
    body: JSON.stringify({ title }),
  })
}

export async function getEmployeeSession(
  employeeId: string,
  sessionKey: string,
): Promise<{ session: UserSession; messages: SessionMessage[] }> {
  const result = await fetchJSON<{ session: UserSession; messages: any[] }>(`/api/employees/${encodeURIComponent(employeeId)}/sessions/${encodeURIComponent(sessionKey)}`)
  // Transform backend messages to frontend format
  if (result.messages) {
    result.messages = result.messages.map((msg: any) => ({
      role: 'user',
      content: msg.message,
      timestamp: msg.created_at,
      reply: msg.reply,
    }))
  }
  return result as any
}

export async function updateEmployeeSession(
  employeeId: string,
  sessionKey: string,
  updates: { title?: string; session_metadata?: Record<string, any> },
): Promise<UserSession> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/sessions/${encodeURIComponent(sessionKey)}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  })
}

export async function archiveEmployeeSession(
  employeeId: string,
  sessionKey: string,
): Promise<{ message: string }> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/sessions/${encodeURIComponent(sessionKey)}/archive`, {
    method: 'POST',
  })
}

export async function deleteEmployeeSession(
  employeeId: string,
  sessionKey: string,
): Promise<{ message: string }> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/sessions/${encodeURIComponent(sessionKey)}`, {
    method: 'DELETE',
  })
}

// ---------------------------------------------------------------------------
// Employee Memories
// ---------------------------------------------------------------------------

export interface EmployeeMemory {
  id: string
  employee_id: string
  user_id: string
  session_key: string | null
  content: string
  summary: string | null
  embedding: number[] | null
  embedding_model: string | null
  memory_type: 'semantic' | 'episodic' | 'procedural'
  importance_score: number | null
  event_at: string | null
  created_at: string
}

export async function listEmployeeMemories(
  employeeId: string,
  userId?: string,
): Promise<{ memories: EmployeeMemory[] }> {
  const params = userId ? `?user_id=${encodeURIComponent(userId)}` : ''
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/memories${params}`)
}

export async function createEmployeeMemory(
  employeeId: string,
  data: {
    user_id: string
    content: string
    memory_type?: 'semantic' | 'episodic' | 'procedural'
    importance_score?: number
    session_key?: string
  },
): Promise<EmployeeMemory> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/memories`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function getEmployeeMemory(
  employeeId: string,
  memoryId: string,
): Promise<EmployeeMemory> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/memories/${encodeURIComponent(memoryId)}`)
}

export async function deleteEmployeeMemory(
  employeeId: string,
  memoryId: string,
): Promise<{ message: string }> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/memories/${encodeURIComponent(memoryId)}`, {
    method: 'DELETE',
  })
}

export async function searchEmployeeMemories(
  employeeId: string,
  query: string,
  userId?: string,
  limit?: number,
): Promise<{ memories: EmployeeMemory[] }> {
  const params = new URLSearchParams()
  params.set('q', query)
  if (userId) params.set('user_id', userId)
  if (limit) params.set('limit', limit.toString())
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/memories/search?${params.toString()}`)
}

// ---------------------------------------------------------------------------
// Employee Model Binding
// ---------------------------------------------------------------------------

export interface EmployeeModelConfig {
  employee_id: string
  provider_name: string | null
  model_id: string | null
  token_budget: number | null
  created_at?: string
  updated_at?: string
}

export async function getEmployeeModelConfig(employeeId: string): Promise<EmployeeModelConfig> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/model`)
}

export async function setEmployeeModelConfig(
  employeeId: string,
  config: {
    provider_name: string
    model_id: string
    token_budget?: number
  },
): Promise<{ employee_id: string; message: string }> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/model`, {
    method: 'PUT',
    body: JSON.stringify(config),
  })
}

export async function deleteEmployeeModelConfig(employeeId: string): Promise<{ employee_id: string; message: string }> {
  return fetchJSON(`/api/employees/${encodeURIComponent(employeeId)}/model`, {
    method: 'DELETE',
  })
}

// ---------------------------------------------------------------------------
// Employee MCP Binding
// ---------------------------------------------------------------------------

export interface MCPServer {
  id: string
  name: string
  type: 'http' | 'ws' | 'stdio'
  endpoint?: string
  description?: string
  enabled?: boolean
}

export interface EmployeeMCPBinding {
  id: string
  employee_id: string
  server_id: string
  created_at?: string
}

export async function listMCPServers(): Promise<{ servers: MCPServer[] }> {
  return fetchJSON('/api/mcp/servers')
}

export async function getEmployeeMCPServers(employeeId: string): Promise<{ servers: MCPServer[] }> {
  return fetchJSON(`/api/mcp/employees/${encodeURIComponent(employeeId)}/servers`)
}

export async function getEmployeeMCPBindings(employeeId: string): Promise<{ bindings: EmployeeMCPBinding[] }> {
  return fetchJSON(`/api/mcp/employees/${encodeURIComponent(employeeId)}/bindings`)
}

export async function bindEmployeeToMCP(
  employeeId: string,
  serverId: string,
): Promise<{ id: string; message: string }> {
  return fetchJSON(`/api/mcp/employees/${encodeURIComponent(employeeId)}/bindings`, {
    method: 'POST',
    body: JSON.stringify({ server_id: serverId }),
  })
}

export async function unbindEmployeeFromMCP(
  employeeId: string,
  bindingId: string,
): Promise<{ message: string }> {
  return fetchJSON(`/api/mcp/employees/${encodeURIComponent(employeeId)}/bindings/${encodeURIComponent(bindingId)}`, {
    method: 'DELETE',
  })
}
