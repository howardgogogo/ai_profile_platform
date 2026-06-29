/**
 * Chat run via Socket.IO — namespace /chat-run.
 *
 * Replaces HTTP POST + SSE. Socket.IO decouples message handling
 * from connection lifecycle: the server continues streaming upstream
 * events even after the client disconnects or refreshes.
 *
 * Uses Socket.IO rooms keyed by session_id. On client reconnect,
 * the client emits 'resume' to rejoin its session room.
 */
import type { Server, Socket } from 'socket.io'
import { EventSource } from 'eventsource'
import { setRunSession } from '../../routes/hermes/proxy-handler'
import { updateUsage } from '../../db/hermes/usage-store'
import { getSystemPrompt } from '../../lib/llm-prompt'
import {
  getSession,
  getSessionDetail,
  getSessionDetailPaginated,
  createSession,
  addMessage,
  addMessages,
  updateSessionStats,
  useLocalSessionStore,
} from '../../db/hermes/session-store'
import { getDb } from '../../db/index'
import { getSessionDetailFromDb, getSessionDetailFromDbWithProfile } from '../../db/hermes/sessions-db'
import { getModelContextLength } from './model-context'
import { ChatContextCompressor, countTokens, SUMMARY_PREFIX } from '../../lib/context-compressor'
import { getCompressionSnapshot } from '../../db/hermes/compression-snapshot'
import { parseLLMJSON, parseToolArguments, parseAnthropicContentArray } from '../../lib/llm-json'
import { desensitize } from '../../lib/desensitize'
import { getSensitiveConfig } from './sensitive-config'
import { logger } from '../logger'

/**
 * Content block types for Anthropic-compatible message format
 */
export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; name: string; path: string; media_type: string }
  | { type: 'file'; name: string; path: string; media_type?: string }

/**
 * Convert ContentBlock[] to string for display/storage
 * - string → 直接返回
 * - ContentBlock[] → 返回 JSON 字符串
 */
function contentBlocksToString(input: string | ContentBlock[]): string {
  if (typeof input === 'string') return input
  return JSON.stringify(input)
}

/**
 * Extract text content from ContentBlock[] for title preview
 */
function extractTextForPreview(input: string | ContentBlock[]): string {
  if (typeof input === 'string') return input

  return input
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('\n')
}

/**
 * Check if input is ContentBlock array
 */
function isContentBlockArray(input: any): input is ContentBlock[] {
  return Array.isArray(input) && input.length > 0 && ('type' in input[0])
}

/**
 * Convert file/image blocks with path to base64 format for upstream API
 *
 * Converts images to base64 data URLs for Anthropic/OpenAI API compatibility.
 * File attachments are converted to text mentions.
 */
async function convertContentBlocks(blocks: ContentBlock[]): Promise<string> {
  let contentStr = ''

  for (const block of blocks) {
    if (block.type === 'text') {
      contentStr += block.text
    } else if (block.type === 'image') {
      contentStr += `[Image: ${block.path}]`
    } else if (block.type === 'file') {
      contentStr += `[File: ${block.path}]`
    }
  }

  return contentStr
}

const compressor = new ChatContextCompressor()

// --- Helper: Convert OpenAI format to Anthropic format ---
function convertHistoryFormat(messages: any[]): any[] {
  const result: any[] = []

  for (const m of messages) {
    const role = m.role
    const content = m.content || ''
    delete m.reasoning_content
    if (role === 'tool') {
      // Convert tool message to tool_result in user message
      // Follow Hermes official format: content is a string (not array)
      let pushItem = { ...m }
      pushItem.role = 'user'
      pushItem.content = `[Tool result: ${content}]`
      result.push(pushItem)
      continue
    }

    // Regular user message
    if (role === 'user') {
      // Format: { role: 'user', content: [{ type: 'text', text: '...' }] }
      if (typeof content === 'string') {
        result.push({ role: 'user', content: content })
      } else if (Array.isArray(content)) {
        // Already in array format, assume it's correct
        result.push({ role: 'user', content: convertContentBlocks(content) })
      }
      continue
    }
    if (role === 'assistant') {
      result.push({ ...m })
      continue
    }
  }
  return result
}

// --- Session state tracking ---

interface SessionMessage {
  id: number | string
  session_id: string
  role: string
  content: string
  /** Desensitized content for display (when sensitiveEnabled) */
  displayContent?: string
  hermesSessionId?: string
  tool_call_id?: string | null
  tool_calls?: any[] | null
  tool_name?: string | null
  tool_input?: any
  timestamp: number
  token_count?: number | null
  finish_reason?: string | null
  reasoning?: string | null
  reasoning_details?: string | null
  reasoning_content?: string | null
  codex_reasoning_items?: string | null
}

interface QueuedRun {
  queue_id: string
  input: string | ContentBlock[]
  model?: string
  instructions?: string
  profile: string
}

interface SessionState {
  messages: SessionMessage[]
  isWorking: boolean
  events: Array<{ event: string; data: any }>
  abortController?: AbortController
  eventSource?: EventSource
  runId?: string
  profile?: string
  inputTokens?: number
  outputTokens?: number
  isAborting?: boolean
  queue: QueuedRun[]
}

// --- ChatRunSocket ---

export class ChatRunSocket {
  private nsp: any
  private gatewayManager: any
  /** sessionId → session state (messages, working status, events, run tracking) */
  private sessionMap = new Map<string, SessionState>()
  private hermesSessionIds = new Map<string, any>()
  /** Cached sensitive enabled flag */
  private sensitiveEnabled: boolean = false
  private sensitiveCacheTime: number = 0
  private static readonly SENSITIVE_CACHE_TTL = 5000

  constructor(io: Server, gatewayManager: any) {
    this.nsp = io
    this.gatewayManager = gatewayManager
  }

  init() {
    this.nsp.use(this.authMiddleware.bind(this))
    this.nsp.on('connection', this.onConnection.bind(this))
    logger.info('[chat-run-socket] Socket.IO ready at default namespace /')
  }

  // --- Auth middleware ---

  private async authMiddleware(socket: Socket, next: (err?: Error) => void) {
    const headerToken = (socket.handshake.auth?.token as string | undefined)
      || (socket.handshake.query?.token as string | undefined)
    const cookieHeader = socket.handshake.headers?.cookie
    const { getToken, getUserIdFromToken, parseCookieHeader, SESSION_COOKIE } = await import('../auth')
    const cookieToken = parseCookieHeader(cookieHeader, SESSION_COOKIE) || undefined
    const token = cookieToken || headerToken
    if (!process.env.AUTH_DISABLED && process.env.AUTH_DISABLED !== '1') {
      const serverToken = await getToken()

      // First check static server token
      if (serverToken && token === serverToken) {
        return next()
      }

      // Also accept user API key (Bearer token validation)
      if (token) {
        const userId = await getUserIdFromToken(`Bearer ${token}`)
        if (userId) {
          socket.data.userId = userId
          return next()
        }
      }

      return next(new Error('Authentication failed'))
    }
    next()
  }

  // --- Check if sensitive mode is enabled ---
  private async isSensitiveEnabled(): Promise<boolean> {
    const now = Date.now()
    if (now - this.sensitiveCacheTime < ChatRunSocket.SENSITIVE_CACHE_TTL) {
      return this.sensitiveEnabled
    }
    try {
      const config = await getSensitiveConfig()
      this.sensitiveEnabled = config.enabled
      this.sensitiveCacheTime = now
      return this.sensitiveEnabled
    } catch {
      return false
    }
  }

  // --- Connection handler ---

  private onConnection(socket: Socket) {
    const profile = (socket.handshake.query?.profile as string) || 'xiaoya'

    socket.on('run', async (data: {
      input: string | ContentBlock[]
      session_id?: string
      model?: string
      instructions?: string
      queue_id?: string
    }) => {
      logger.info('[chat-run-socket] received run event, session_id=%s, profile=%s', data.session_id, profile)
      if (data.session_id) {
        const state = this.getOrCreateSession(data.session_id)
        if (state.isWorking) {
          state.queue.push({
            queue_id: data.queue_id || `queue_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
            input: data.input,
            model: data.model,
            instructions: data.instructions,
            profile,
          })
          this.nsp.to(`session:${data.session_id}`).emit('run.queued', {
            event: 'run.queued',
            session_id: data.session_id,
            queue_length: state.queue.length,
          })
          logger.info('[chat-run-socket] queued run for session %s (queue: %d)', data.session_id, state.queue.length)
          return
        }
      }
      await this.handleRun(socket, data, profile)
    })

    socket.on('cancel_queued_run', (data: { session_id?: string; queue_id?: string }) => {
      if (!data.session_id || !data.queue_id) return
      const state = this.sessionMap.get(data.session_id)
      if (!state?.queue.length) return
      const before = state.queue.length
      state.queue = state.queue.filter(item => item.queue_id !== data.queue_id)
      if (state.queue.length === before) return
      this.nsp.to(`session:${data.session_id}`).emit('run.queued', {
        event: 'run.queued',
        session_id: data.session_id,
        queue_length: state.queue.length,
      })
      logger.info('[chat-run-socket] cancelled queued run %s for session %s (queue: %d)',
        data.queue_id, data.session_id, state.queue.length)
    })

    socket.on('resume', async (data: { session_id?: string }) => {
      if (!data.session_id) return
      const sid = data.session_id
      const room = `session:${sid}`
      socket.join(room)
      this.resumeSession(socket, sid)
    })

    socket.on('abort', (data: { session_id?: string }) => {
      if (data.session_id) {
        void this.handleAbort(socket, data.session_id)
      }
    })
  }
  private handleMessage(messages: SessionMessage[], sid: string): any[] {
    let _messages = []
    try {
      _messages = messages
        .filter(m => (m.role === 'user' || m.role === 'assistant' || m.role === 'tool') && m.content !== undefined)
        .map((m, idx, arr) => {
          const msg: any = {
            id: m.id,
            session_id: sid,
            role: m.role,
            content: m.content || '',
            reasoning: m.reasoning || '',
            timestamp: m.timestamp,
          }
          // Convert Anthropic format content to OpenAI format
          // Check if content is a stringified array (Hermes Gateway behavior) - only for assistant messages
          if (m.role === 'assistant' && typeof m.content === 'string') {
            // Handle double-serialized content: "[{'type': 'text', ...}]" -> "[{'type': 'text', ...}]"
            let contentToParse = m.content
            const trimmed = m.content.trim()
            if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
              contentToParse = trimmed.slice(1, -1)
              logger.info('[chat-run-socket] resume message %s: double-serialized, removed outer quotes', m.id)
            }

            if (contentToParse.startsWith('[') && contentToParse.endsWith(']')) {
              try {
                // Use robust LLM JSON parser
                const parsedContent = parseAnthropicContentArray(contentToParse)
                const textBlocks: string[] = []
                const toolCalls: any[] = []
                let reasoningContent: string | null = null

                for (const block of parsedContent) {
                  if (block.type === 'thinking') {
                    reasoningContent = block.thinking || null
                  } else if (block.type === 'text') {
                    textBlocks.push(block.text || '')
                  } else if (block.type === 'tool_use') {
                    toolCalls.push({
                      id: block.id,
                      type: 'function',
                      function: {
                        name: block.name,
                        arguments: typeof block.input === 'object' ? JSON.stringify(block.input) : (block.input ?? '{}')
                      }
                    })
                  }
                }

                msg.content = textBlocks.join('') || ''
                if (toolCalls.length > 0) {
                  msg.tool_calls = toolCalls
                }
                if (reasoningContent) {
                  msg.reasoning = reasoningContent
                }
              } catch (e) {
                logger.warn(e, '[chat-run-socket] failed to parse array content for message %s, keeping original', m.id)
                // Parsing failed, keep original content
                msg.content = m.content
              }
            }
          } else if (Array.isArray(m.content)) {
            const textBlocks: string[] = []
            const toolCalls: any[] = []
            let reasoningContent: string | null = null

            for (const block of m.content) {
              if (block.type === 'thinking') {
                reasoningContent = block.thinking
              } else if (block.type === 'text') {
                textBlocks.push(block.text)
              } else if (block.type === 'tool_use') {
                toolCalls.push({
                  id: block.id,
                  type: 'function',
                  function: {
                    name: block.name,
                    arguments: JSON.stringify(block.input ?? {})
                  }
                })
              }
            }

            msg.content = textBlocks.join('') || ''
            if (toolCalls.length > 0) {
              msg.tool_calls = toolCalls
            }
            if (reasoningContent) {
              msg.reasoning = reasoningContent
            }
          }

          if (m.tool_calls?.length) {
            // Filter out tool_calls with empty/invalid id and remove internal fields
            const cleanedToolCalls = m.tool_calls
              .filter((tc: any) => tc.id && tc.id.length > 0)
              .map((tc: any) => ({
                id: tc.id,
                type: tc.type,
                function: tc.function
              }))
            if (cleanedToolCalls.length > 0) {
              msg.tool_calls = cleanedToolCalls
            }
          }

          // For tool messages, ensure tool_call_id exists
          if (m.role === 'tool') {
            let callId = m.tool_call_id
            if (!callId || callId.length === 0) {
              // Try to reconstruct tool_call_id from previous assistant message
              const prevMsg = arr[idx - 1]
              if (prevMsg?.role === 'assistant' && prevMsg.tool_calls?.length) {
                // Find matching tool_call by tool_name
                const tc = prevMsg.tool_calls.find((t: any) => t.function?.name === m.tool_name)
                if (tc?.id) {
                  callId = tc.id
                }
              }
            }
            // Skip tool message if no valid tool_call_id
            if (!callId || callId.length === 0) {
              return null
            }
            msg.tool_call_id = callId
          }

          if (m.tool_name) msg.tool_name = m.tool_name
          if (m.reasoning) msg.reasoning = m.reasoning
          return msg
        })
        .filter(m => m !== null)
    } catch (error) {

    }
    return _messages
  }
  private async resumeSession(socket: Socket, sid: string) {
    let state = this.sessionMap.get(sid)
    if (!state) {
      state = await this.loadSessionStateFromDb(sid)
      this.sessionMap.set(sid, state)
    }
    socket.emit('resumed', {
      session_id: sid,
      messages: state.messages,
      isWorking: state.isWorking,
      isAborting: state.isAborting || false,
      events: state.isWorking ? state.events : [],
      inputTokens: state.inputTokens,
      outputTokens: state.outputTokens,
      queueLength: state.queue?.length || 0,
    })

    logger.info('[chat-run-socket] socket %s resumed session %s (working: %s, messages: %d)',
      socket.id, sid, state.isWorking, state.messages.length)
  }

  private async loadSessionStateFromDb(sid: string): Promise<SessionState> {
    try {
      const detail = useLocalSessionStore()
        ? getSessionDetailPaginated(sid)
        : await getSessionDetailFromDb(sid)
      const messages = detail?.messages ? this.handleMessage(detail.messages, sid) : []

      let inputTokens: number
      let outputTokens: number
      const snapshot = getCompressionSnapshot(sid)
      if (snapshot) {
        const newMessages = messages.slice(snapshot.lastMessageIndex + 1)
        inputTokens = countTokens(SUMMARY_PREFIX + snapshot.summary) +
          newMessages.filter(m => m.role === 'user').reduce((sum, m) => sum + countTokens(m.content || ''), 0)
        outputTokens = newMessages
          .filter(m => m.role === 'assistant' || m.role === 'tool')
          .reduce((sum, m) => sum + countTokens(m.content || '') + countTokens(m.tool_calls + '' || ''), 0)
      } else {
        inputTokens = messages.filter(m => m.role === 'user').reduce((sum, m) => sum + countTokens(m.content || ''), 0)
        outputTokens = messages
          .filter(m => m.role === 'assistant' || m.role === 'tool')
          .reduce((sum, m) => sum + countTokens(m.content || '') + countTokens(m.tool_calls + '' || ''), 0)
      }

      logger.info('[chat-run-socket] loaded session %s from DB (%d messages)', sid, messages.length)
      return {
        messages,
        isWorking: false,
        events: [],
        inputTokens,
        outputTokens,
        queue: [],
      }
    } catch (err) {
      logger.warn(err, '[chat-run-socket] failed to load session %s from DB', sid)
      return { messages: [], isWorking: false, events: [], queue: [] }
    }
  }
  // --- Run handler ---

  private async handleRun(
    socket: Socket,
    data: { input: string | ContentBlock[]; session_id?: string; model?: string; instructions?: string },
    profile: string,
    skipUserMessage = false,
  ) {
    const { input, session_id, model, instructions } = data
    const upstream = this.gatewayManager.getUpstream(profile).replace(/\/$/, '')
    const apiKey = this.gatewayManager.getApiKey(profile) || undefined

    // Check sensitive mode for this run
    const sensitiveEnabled = await this.isSensitiveEnabled()

    // Generate ephemeral session ID for Hermes (fresh session per run)
    const hermesSessionId = session_id
      ? `eph_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
      : undefined

    const now = Math.floor(Date.now() / 1000)
    // Mark working immediately on run start, and append user message
    if (session_id) {
      let state = this.sessionMap.get(session_id)
      if (!state) {
        state = getSession(session_id)
          ? await this.loadSessionStateFromDb(session_id)
          : { messages: [], isWorking: false, events: [], queue: [] }
        this.sessionMap.set(session_id, state)
      }
      this.hermesSessionIds.set(session_id, hermesSessionId)
      state.isWorking = true
      state.profile = profile

      if (!skipUserMessage) {
        // Convert ContentBlock[] to string for storage
        // 存储原始内容（AI需要），脱敏仅用于显示
        const inputStr = contentBlocksToString(input)
        state.messages.push({
          id: state.messages.length + 1,
          session_id,
          hermesSessionId,
          role: 'user',
          content: inputStr,
          timestamp: now,
        })

        // Create session in local DB if it doesn't exist
        if (!getSession(session_id)) {
          const previewText = extractTextForPreview(input)
          const preview = previewText.replace(/[\r\n]/g, ' ').substring(0, 100)
          createSession({ id: session_id, profile, model, title: preview, preview })
        }

        // Write user message to local DB immediately (original content for AI)
        addMessage({
          session_id,
          role: 'user',
          content: inputStr,
          timestamp: now,
        })
      } else {
        // Dequeued: write the user message into both memory and DB
        const inputStr = contentBlocksToString(input)
        state.messages.push({
          id: state.messages.length + 1,
          session_id,
          hermesSessionId,
          role: 'user',
          content: inputStr,
          timestamp: now,
        })
        if (!getSession(session_id)) {
          const previewText = extractTextForPreview(input)
          const preview = previewText.replace(/[\r\n]/g, ' ').substring(0, 100)
          createSession({ id: session_id, profile, model, title: preview, preview })
        }
        addMessage({
          session_id,
          role: 'user',
          content: inputStr,
          timestamp: now,
        })
      }

      socket.join(`session:${session_id}`)
    }

    // Emit helper: tag every payload with session_id
    const emit = (event: string, payload: any) => {
      const tagged = session_id ? { ...payload, session_id } : payload
      if (session_id) {
        this.nsp.to(`session:${session_id}`).emit(event, tagged)
      } else if (socket.connected) {
        socket.emit(event, tagged)
      }
    }
    try {
      // Build upstream request body
      const body: Record<string, any> = { input }
      if (hermesSessionId) body.session_id = hermesSessionId
      if (model) body.model = model
      if (instructions) {
        body.instructions = `${getSystemPrompt()}\n${instructions}`
      } else {
        body.instructions = getSystemPrompt()
      }
      // Inject workspace context if set for this session
      if (session_id) {
        const sessionRow = getSession(session_id)
        if (sessionRow?.workspace) {
          const workspaceCtx = `[Current working directory: ${sessionRow.workspace}]`
          body.instructions = body.instructions
            ? `\n${workspaceCtx}\n${body.instructions}`
            : `\n${workspaceCtx}`
        }
      }
      // Build conversation_history from DB if session_id is provided
      if (session_id) {
        try {
          const detail = useLocalSessionStore()
            ? getSessionDetail(session_id)
            : await getSessionDetailFromDb(session_id)
          if (detail?.messages?.length) {
            // Filter valid messages
            const validMessages = detail.messages.filter(m =>
              (m.role === 'user' || m.role === 'assistant' || m.role === 'tool') && m.content !== undefined
            )

            // Exclude the last user message (just added in handleRun)
            const lastUserMsgIndex = [...validMessages].reverse().findIndex(m => m.role === 'user')
            let history: Array<{
              role: string
              content: string
              tool_calls?: any[]
              tool_call_id?: string
              name?: string
              reasoning_content?: string | null
            }> = (lastUserMsgIndex >= 0
              ? validMessages.slice(0, validMessages.length - lastUserMsgIndex - 1)
              : validMessages
            ).map((m, idx, arr) => {
              const msg: any = { role: m.role, content: m.content || '' }
              if (m.reasoning_content) msg.reasoning_content = m.reasoning_content
              if (m.tool_calls?.length) {
                // Filter out tool_calls with empty/invalid id and remove internal fields
                const cleanedToolCalls = m.tool_calls
                  .filter((tc: any) => tc.id && tc.id.length > 0)
                  .map((tc: any) => ({
                    id: tc.id,
                    type: tc.type,
                    function: tc.function
                  }))
                if (cleanedToolCalls.length > 0) {
                  msg.tool_calls = cleanedToolCalls
                }
              }

              // For tool messages, ensure tool_call_id exists
              if (m.role === 'tool') {
                let callId = m.tool_call_id
                if (!callId || callId.length === 0) {
                  // Try to reconstruct tool_call_id from previous assistant message
                  const prevMsg = arr[idx - 1]
                  if (prevMsg?.role === 'assistant' && prevMsg.tool_calls?.length) {
                    const tc = prevMsg.tool_calls.find((t: any) => t.function?.name === m.tool_name)
                    if (tc?.id) {
                      callId = tc.id
                    }
                  }
                }
                // Skip tool message if no valid tool_call_id
                if (!callId || callId.length === 0) {
                  return null
                }
                msg.tool_call_id = callId
              }

              if (m.tool_name) msg.name = m.tool_name
              return msg
            })
              .filter(m => m !== null)
            // Context compression with snapshot awareness
            const contextLength = getModelContextLength(profile)
            const triggerTokens = Math.floor(contextLength / 2)
            const cState = this.getOrCreateSession(session_id)

            // Calculate inputTokens + outputTokens from DB (unified method)
            const assembledTokens = await this.calcAndUpdateUsage(session_id, cState, emit)
            const totalTokens = assembledTokens.inputTokens + assembledTokens.outputTokens
            // Step 1: Check existing snapshot — if present, assemble summary + new messages
            const snapshot = session_id ? getCompressionSnapshot(session_id) : null
            if (snapshot) {
              const newMessages = history.slice(snapshot.lastMessageIndex + 1)
              logger.info('[context-compress] session=%s: snapshot at %d, %d new messages, assembled ~%d tokens (threshold %d)',
                session_id, snapshot.lastMessageIndex, newMessages.length, totalTokens, triggerTokens)
              // triggerTokens
              if (totalTokens <= triggerTokens && newMessages.length <= 200) {
                // Under threshold — use assembled context directly, no LLM call needed
                history = [
                  { role: 'user', content: SUMMARY_PREFIX + '\n\n' + snapshot.summary },
                  ...newMessages,
                ]
              } else {
                this.pushState(session_id, 'compression.started', {
                  event: 'compression.started',
                  message_count: newMessages.length,
                  token_count: totalTokens,
                })
                emit('compression.started', {
                  event: 'compression.started',
                  message_count: newMessages.length,
                  token_count: totalTokens,
                })

                try {
                  const result = await compressor.compress(
                    history, upstream, apiKey, session_id,
                  )
                  const afterTokens = await this.calcAndUpdateUsage(session_id, cState, emit)
                  this.replaceState(session_id, 'compression.completed', {
                    event: 'compression.completed',
                    compressed: result.meta.compressed,
                    llmCompressed: result.meta.llmCompressed,
                    totalMessages: result.meta.totalMessages,
                    resultMessages: result.messages.length,
                    beforeTokens: totalTokens,
                    afterTokens: afterTokens.inputTokens + afterTokens.outputTokens,
                    summaryTokens: result.meta.summaryTokenEstimate,
                    verbatimCount: result.meta.verbatimCount,
                    compressedStartIndex: result.meta.compressedStartIndex,
                  })
                  logger.info('[context-compress] AFTER  session=%s: %d messages, ~%d tokens (was %d)', session_id, result.messages.length, afterTokens.inputTokens + afterTokens.outputTokens, totalTokens)

                  emit('compression.completed', {
                    event: 'compression.completed',
                    compressed: result.meta.compressed,
                    llmCompressed: result.meta.llmCompressed,
                    totalMessages: result.meta.totalMessages,
                    resultMessages: result.messages.length,
                    beforeTokens: totalTokens,
                    afterTokens: afterTokens.inputTokens + afterTokens.outputTokens,
                    summaryTokens: result.meta.summaryTokenEstimate,
                    verbatimCount: result.meta.verbatimCount,
                    compressedStartIndex: result.meta.compressedStartIndex,
                  })

                  history = result.messages.map(m => {
                    const msg: any = {
                      role: m.role,
                      content: m.content,
                      tool_call_id: m.tool_call_id,
                      name: m.name,
                    }
                    if (m.reasoning_content) msg.reasoning_content = m.reasoning_content
                    // Filter tool_calls if present, remove internal fields
                    if (m.tool_calls?.length) {
                      const cleanedToolCalls = m.tool_calls
                        .filter((tc: any) => tc.id && tc.id.length > 0)
                        .map((tc: any) => ({
                          id: tc.id,
                          type: tc.type,
                          function: tc.function
                        }))
                      if (cleanedToolCalls.length > 0) {
                        msg.tool_calls = cleanedToolCalls
                      }
                    }
                    return msg
                  })
                  // Update usage from DB (snapshot now updated by compressor)
                  await this.calcAndUpdateUsage(session_id, cState, emit)
                } catch (err: any) {
                  this.replaceState(session_id, 'compression.completed', {
                    event: 'compression.completed',
                    compressed: false,
                    totalMessages: newMessages.length,
                    resultMessages: newMessages.length,
                    beforeTokens: totalTokens,
                    afterTokens: totalTokens,
                    summaryTokens: 0,
                    verbatimCount: newMessages.length,
                    compressedStartIndex: -1,
                    error: err.message,
                  })
                  logger.warn(err, '[chat-run-socket] compression failed for session %s, using assembled context', session_id)
                  emit('compression.completed', {
                    event: 'compression.completed',
                    compressed: false,
                    totalMessages: newMessages.length,
                    resultMessages: newMessages.length,
                    beforeTokens: totalTokens,
                    afterTokens: totalTokens,
                    summaryTokens: 0,
                    verbatimCount: newMessages.length,
                    compressedStartIndex: -1,
                    error: err.message,
                  })
                }
              }
            } else if (history.length > 4) {
              // No snapshot — check if raw history exceeds threshold

              if (totalTokens <= triggerTokens && history.length <= 200) {
                // Under threshold — use raw history as-is
                logger.info('[context-compress] session=%s: %d messages, ~%d tokens — under threshold, skip', session_id, history.length, totalTokens)
              } else {
                // Over threshold — full LLM compression
                logger.info('[context-compress] BEFORE session=%s: %d messages, ~%d tokens (threshold %d)', session_id, history.length, totalTokens, triggerTokens)

                this.pushState(session_id, 'compression.started', {
                  event: 'compression.started',
                  message_count: history.length,
                  token_count: totalTokens,
                })
                emit('compression.started', {
                  event: 'compression.started',
                  message_count: history.length,
                  token_count: totalTokens,
                })

                try {
                  const result = await compressor.compress(
                    history, upstream, apiKey, session_id,
                  )
                  const cState = this.getOrCreateSession(session_id)
                  const afterTokens = await this.calcAndUpdateUsage(session_id, cState, emit)
                  this.replaceState(session_id, 'compression.completed', {
                    event: 'compression.completed',
                    compressed: result.meta.compressed,
                    llmCompressed: result.meta.llmCompressed,
                    totalMessages: result.meta.totalMessages,
                    resultMessages: result.messages.length,
                    beforeTokens: totalTokens,
                    afterTokens: afterTokens.inputTokens + afterTokens.outputTokens,
                    summaryTokens: result.meta.summaryTokenEstimate,
                    verbatimCount: result.meta.verbatimCount,
                    compressedStartIndex: result.meta.compressedStartIndex,
                  })
                  logger.info('[context-compress] AFTER  session=%s: %d messages, ~%d tokens (was %d)', session_id, result.messages.length, afterTokens.inputTokens + afterTokens.outputTokens, totalTokens)

                  emit('compression.completed', {
                    event: 'compression.completed',
                    compressed: result.meta.compressed,
                    llmCompressed: result.meta.llmCompressed,
                    totalMessages: result.meta.totalMessages,
                    resultMessages: result.messages.length,
                    beforeTokens: totalTokens,
                    afterTokens: afterTokens.inputTokens + afterTokens.outputTokens,
                    summaryTokens: result.meta.summaryTokenEstimate,
                    verbatimCount: result.meta.verbatimCount,
                    compressedStartIndex: result.meta.compressedStartIndex,
                  })

                  history = result.messages.map(m => {
                    const msg: any = {
                      role: m.role,
                      content: m.content,
                      tool_call_id: m.tool_call_id,
                      name: m.name,
                    }
                    if (m.reasoning_content) msg.reasoning_content = m.reasoning_content
                    // Filter tool_calls if present, remove internal fields
                    if (m.tool_calls?.length) {
                      const cleanedToolCalls = m.tool_calls
                        .filter((tc: any) => tc.id && tc.id.length > 0)
                        .map((tc: any) => ({
                          id: tc.id,
                          type: tc.type,
                          function: tc.function
                        }))
                      if (cleanedToolCalls.length > 0) {
                        msg.tool_calls = cleanedToolCalls
                      }
                    }
                    return msg
                  })
                  await this.calcAndUpdateUsage(session_id, cState, emit)
                } catch (err: any) {
                  this.replaceState(session_id, 'compression.completed', {
                    event: 'compression.completed',
                    compressed: false,
                    totalMessages: history.length,
                    resultMessages: history.length,
                    beforeTokens: totalTokens,
                    afterTokens: totalTokens,
                    summaryTokens: 0,
                    verbatimCount: history.length,
                    compressedStartIndex: -1,
                    error: err.message,
                  })
                  logger.warn(err, '[chat-run-socket] compression failed for session %s, using raw history', session_id)
                  emit('compression.completed', {
                    event: 'compression.completed',
                    compressed: false,
                    totalMessages: history.length,
                    resultMessages: history.length,
                    beforeTokens: totalTokens,
                    afterTokens: totalTokens,
                    summaryTokens: 0,
                    verbatimCount: history.length,
                    compressedStartIndex: -1,
                    error: err.message,
                  })
                }
              }
            }

            body.conversation_history = history
          }
        } catch (err) {
          logger.warn(err, '[chat-run-socket] failed to load conversation history for session %s', session_id)
        }
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`
      // Convert input from ContentBlock[] to Anthropic format (with base64 images)
      if (isContentBlockArray(input)) {
        body.input = await convertContentBlocks(input)
      }

      // Debug: write history to JSON file for analysis (before conversion)

      // Convert conversation_history from OpenAI format to Anthropic format
      if (body.conversation_history && Array.isArray(body.conversation_history)) {
        body.conversation_history = convertHistoryFormat(body.conversation_history)
      }
      const res = await fetch(`${upstream}/v1/runs`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        const queueLen = session_id ? this.sessionMap.get(session_id)?.queue?.length ?? 0 : 0
        if (session_id) await this.markCompleted(socket, session_id, { event: 'run.failed' })
        emit('run.failed', { event: 'run.failed', error: `Upstream ${res.status}: ${text}`, queue_remaining: queueLen })
        if (session_id && queueLen > 0) this.dequeueNextQueuedRun(socket, session_id)
        return
      }

      const runData = await res.json() as any
      const runId = runData.run_id
      if (!runId) {
        const queueLen = session_id ? this.sessionMap.get(session_id)?.queue?.length ?? 0 : 0
        if (session_id) await this.markCompleted(socket, session_id, { event: 'run.failed' })
        emit('run.failed', { event: 'run.failed', error: 'No run_id in upstream response', queue_remaining: queueLen })
        if (session_id && queueLen > 0) this.dequeueNextQueuedRun(socket, session_id)
        return
      }

      if (session_id) {
        setRunSession(runId, session_id)
      }

      const abortController = new AbortController()
      if (session_id) {
        const state = this.getOrCreateSession(session_id)
        state.isWorking = true
        state.runId = runId
        state.abortController = abortController
      }

      emit('run.started', {
        event: 'run.started',
        run_id: runId,
        status: runData.status,
        queue_length: session_id ? this.sessionMap.get(session_id)?.queue.length || 0 : 0,
      })

      // Stream upstream events via EventSource — survives socket disconnect
      const eventsUrl = new URL(`${upstream}/v1/runs/${runId}/events`)

      // Use Authorization header instead of query parameter for better compatibility
      const eventSourceInit: any = apiKey ? {
        fetch: (url: string, init: any = {}) => fetch(url, {
          ...init,
          headers: {
            ...(init.headers || {}),
            Authorization: `Bearer ${apiKey}`,
          },
        }),
      } : {}

      // @ts-ignore - eventsource library types are too strict
      const source = new EventSource(eventsUrl.toString(), eventSourceInit)
      if (session_id) {
        const state = this.getOrCreateSession(session_id)
        state.eventSource = source
      }

      source.onmessage = async (event: MessageEvent) => {
        try {
          const parsed = JSON.parse(event.data as string)
          // Debug: log all events from upstream
          if (parsed.event?.includes('reasoning') || parsed.event?.includes('thinking')) {
            logger.info('[chat-run-socket] upstream event: %s, data: %j', parsed.event, parsed)
          } else if (parsed.event === 'message.delta') {
            logger.info('[chat-run-socket] upstream event: message.delta, data: %j', parsed)
          } else {
            logger.info('[chat-run-socket] upstream event: %s', parsed.event)
          }

          // Desensitize for display only (NOT for storage or AI)
          const applyDesensitize = (text: string): string => {
            return sensitiveEnabled ? (desensitize(text) as string) : text
          }

          // Track messages into sessionMap (storage keeps original for AI)
          if (session_id) {
            const state = this.sessionMap.get(session_id)
            if (state) {
              const msgs = state.messages
              const last = [...msgs].reverse().find(m => m.hermesSessionId === hermesSessionId)

              switch (parsed.event) {
                case 'message.delta': {
                  let deltaText = parsed.delta || ''

                  // Try to extract text from JSON delta (e.g., "[{\"type\":\"text\",\"text\":\"hello\"}]")
                  if (deltaText.trim().startsWith('[') && deltaText.trim().endsWith(']')) {
                    try {
                      const parsedDelta = parseAnthropicContentArray(deltaText)
                      const textParts = parsedDelta
                        .filter((b: any) => b.type === 'text')
                        .map((b: any) => b.text || '')
                      deltaText = textParts.join('')
                    } catch {
                      // If parsing fails, use delta as-is
                    }
                  }

                  // Store original for AI, desensitize only for display
                  const displayText = applyDesensitize(deltaText)

                  if (last?.role === 'assistant' && last.finish_reason == null) {
                    last.content += deltaText  // Original for AI
                    last.displayContent = (last.displayContent || last.content) + displayText  // Desensitized for display
                  } else {
                    msgs.push({
                      id: msgs.length + 1,
                      session_id,
                      hermesSessionId,
                      role: 'assistant',
                      content: deltaText,  // Original for AI
                      displayContent: displayText,  // Desensitized for display
                      timestamp: Math.floor(Date.now() / 1000),
                    })
                  }
                  break
                }
                case 'reasoning.delta':
                case 'thinking.delta': {
                  const text = parsed.text || parsed.delta || ''
                  if (!text) break
                  if (last?.role === 'assistant' && last.finish_reason == null) {
                    last.reasoning = (last.reasoning || '') + text
                  } else {
                    msgs.push({
                      id: msgs.length + 1,
                      session_id,
                      role: 'assistant',
                      hermesSessionId,
                      content: '',
                      reasoning: text,
                      timestamp: Math.floor(Date.now() / 1000),
                    })
                  }
                  break
                }
                case 'tool.started': {
                  if (last?.role === 'assistant' && last.finish_reason == null) {
                    last.finish_reason = 'tool_calls'
                  }
                  const toolInput = parsed.input ?? parsed.arguments ?? parsed.args ?? null
                  msgs.push({
                    id: msgs.length + 1,
                    session_id,
                    role: 'tool',
                    hermesSessionId,
                    content: '',
                    tool_call_id: parsed.tool_call_id || null,
                    tool_name: parsed.tool || parsed.name || null,
                    tool_input: toolInput,
                    timestamp: Math.floor(Date.now() / 1000),
                  })
                  break
                }
                case 'tool.completed': {
                  const toolMsg = [...msgs].reverse().find(m =>
                    m.hermesSessionId === hermesSessionId && m.role === 'tool' && !m.content
                  )
                  if (toolMsg && parsed.output) {
                    const output = typeof parsed.output === 'string' ? parsed.output : JSON.stringify(parsed.output)
                    // Store original for AI, desensitize for display
                    toolMsg.content = output  // Original for AI
                    toolMsg.displayContent = applyDesensitize(output)  // Desensitized for display
                  }
                  break
                }
                case 'run.completed': {
                  logger.info('[chat-run-socket] ENTER run.completed case, session_id: %s, messages: %d',
                    session_id, msgs.length)

                  if (last?.role === 'assistant' && last.finish_reason == null) {
                    last.finish_reason = parsed.finish_reason || 'stop'
                  }

                  // Debug: log run.completed to check if reasoning is included
                  logger.info('[chat-run-socket] run.completed keys: %s', Object.keys(parsed))
                  // Finalize assistant message — if no content was streamed, use output
                  if (parsed.output && !runProducedAssistantText(msgs, hermesSessionId)) {
                    let outputContent = parsed.output

                    // Parse output if it's a stringified array
                    if (typeof outputContent === 'string' &&
                      outputContent.trim().startsWith('[') &&
                      outputContent.trim().endsWith(']')) {
                      try {
                        const parsedOutput = parseAnthropicContentArray(outputContent)
                        const textParts = parsedOutput
                          .filter((b: any) => b.type === 'text')
                          .map((b: any) => b.text || '')
                        outputContent = textParts.join('')
                      } catch {
                        // If parsing fails, use output as-is
                      }
                    }

                    // Store original for AI, desensitize for display
                    const displayContent = applyDesensitize(outputContent)

                    if (last?.role === 'assistant') {
                      last.content = outputContent  // Original for AI
                      last.displayContent = displayContent  // Desensitized for display
                    } else {
                      msgs.push({
                        id: msgs.length + 1,
                        session_id,
                        hermesSessionId,
                        role: 'assistant',
                        content: outputContent,  // Original for AI
                        displayContent,  // Desensitized for display
                        timestamp: Math.floor(Date.now() / 1000),
                      })
                    }
                  }

                  // Always parse output if it's an array format (for parsed_content field)
                  // Only extract text content (tool_calls and reasoning are already sent via other events)
                  if (parsed.output && typeof parsed.output === 'string' &&
                    parsed.output.trim().startsWith('[') && parsed.output.trim().endsWith(']')) {
                    try {
                      const parsedOutput = parseAnthropicContentArray(parsed.output)
                      const textParts = parsedOutput
                        .filter((b: any) => b.type === 'text')
                        .map((b: any) => b.text || '')

                      // Set parsed_content for frontend (only text content)
                      parsed.parsed_content = textParts.join('') || ''
                      logger.info('[chat-run-socket] parsed output from run.completed event')
                    } catch (e) {
                      logger.error(e, '[chat-run-socket] failed to parse output from run.completed')
                    }
                  }

                  // Parse stringified array content for all assistant messages
                  // Only extract text content (tool_calls and reasoning are already in message fields)
                  let parsedCount = 0
                  for (const msg of msgs) {
                    if (msg.hermesSessionId === hermesSessionId &&
                      msg.role === 'assistant' && typeof msg.content === 'string' &&
                      msg.content.trim().startsWith('[') && msg.content.trim().endsWith(']')) {
                      try {
                        logger.info('[chat-run-socket] parsing array content for message %s, content preview: %s',
                          msg.id, msg.content.slice(0, 100))
                        const parsedContent = parseAnthropicContentArray(msg.content)
                        const textBlocks = parsedContent
                          .filter((b: any) => b.type === 'text')
                          .map((b: any) => b.text || '')

                        msg.content = textBlocks.join('') || ''
                        parsedCount++
                      } catch (e) {
                        logger.error(e, '[chat-run-socket] failed to parse array content for message %s', msg.id)
                      }
                    }
                  }

                  logger.info('[chat-run-socket] EXIT run.completed case, parsed %d messages', parsedCount)

                  // Attach the last assistant message's parsed content to fix stringified array format
                  const lastAssistantMsg = msgs.filter((m: any) =>
                    m.hermesSessionId === hermesSessionId && m.role === 'assistant'
                  ).pop()
                  if (lastAssistantMsg && parsedCount > 0) {
                    parsed.parsed_content = lastAssistantMsg.content || ''
                    parsed.parsed_tool_calls = lastAssistantMsg.tool_calls || null
                    parsed.parsed_reasoning = lastAssistantMsg.reasoning || null
                    logger.info('[chat-run-socket] attached parsed content to run.completed event for message %s', lastAssistantMsg.id)
                  }

                  break
                }
              }
            }
          }

          if (parsed.event === 'run.completed' || parsed.event === 'run.failed') {
            source.close()
            if (session_id && this.sessionMap.get(session_id)?.isAborting) {
              logger.info({
                sessionId: session_id,
                runId: parsed.run_id,
                event: parsed.event,
              }, '[chat-run-socket][abort] suppressing upstream terminal event during abort')
              return
            }
            const queueLen = session_id ? this.sessionMap.get(session_id)?.queue?.length ?? 0 : 0
            if (session_id) await this.markCompleted(socket, session_id, { event: parsed.event, run_id: parsed.run_id })
            // Tag the event with queue_remaining so frontend knows more runs are pending
            parsed.queue_remaining = queueLen
            emit(parsed.event || 'message', parsed)
            if (session_id && queueLen > 0) {
              this.dequeueNextQueuedRun(socket, session_id)
            }
            return
          }

          // Usage will be calculated after syncFromHermes completes (in markCompleted)

          // 将 reasoning.available（整段思考）转成逐字流式的 reasoning.delta，
          // 让前端思考气泡呈现打字机效果。任何模型只要上游发了 reasoning.available
          // 都能受益。
          //
          // 去重：某些上游（如 GLM 系）会把【最终回答】错装进 reasoning.available，
          // 且时序在 message.delta 之后才到，内容与正文重叠。此时若仍当思考转发，
          // 思考气泡会闪现一遍回答、又被后续正文/run.completed 冲掉，造成
          // 「一会儿内容一会儿思考中」的抖动。因此当 reasoning 文本与已收到的正文
          // 高度重叠时，视为非真正思考，不转发、不存储。
          if (parsed.event === 'reasoning.available' && session_id) {
            const reasoningText = parsed.text || parsed.delta || ''
            if (reasoningText) {
              const st = this.sessionMap.get(session_id)
              let last: any = null
              if (st) {
                last = [...st.messages].reverse().find(m => m.hermesSessionId === hermesSessionId && m.role === 'assistant')
              }

              const reasoningTrim = reasoningText.trim()
              // 重叠判定：一方为另一方的子串，或二者高度相似（shorter 中 > 60% 字符出现在 longer）
              const overlaps = (a: string, b: string): boolean => {
                if (!a || !b) return false
                if (a.includes(b) || b.includes(a)) {
                  return a.length >= 4 && b.length >= 4
                }
                const shorter = a.length <= b.length ? a : b
                const longer = a.length <= b.length ? b : a
                let hit = 0
                for (const ch of shorter) if (longer.includes(ch)) hit++
                return hit / shorter.length > 0.6 && shorter.length >= 8
              }

              // 已累积的正文（message.delta 拼接而来）
              const answerText = (last?.content || '').trim()
              // 已累积的思考（reasoning.delta 逐字拼接而来）
              const existingReasoning = (last?.reasoning || '').trim()

              // 两种重复都要跳过：
              // 1) 思考与正文重叠 —— 上游把【最终回答】错装进 reasoning.available（GLM 系常见）
              // 2) 思考与已有思考重叠 —— 上游先逐字 reasoning.delta 发完整段，
              //    正文出来后又补一个内容相同的 reasoning.available（volces 等）。
              //    不去重会导致 last.reasoning 重复存储、再 emit 一遍 reasoning.delta，
              //    思考气泡在正文出现后又闪一遍。
              const isOverlap = overlaps(reasoningTrim, answerText) || overlaps(reasoningTrim, existingReasoning)

              if (isOverlap) {
                logger.info({ sessionId: session_id, len: reasoningTrim.length }, '[chat-run-socket] reasoning.available overlaps existing reasoning/answer, skipping (duplicate)')
              } else {
                // 真正的思考：累积进 state.messages 的 reasoning 字段（持久化用）
                if (st) {
                  if (last) {
                    last.reasoning = (last.reasoning || '') + reasoningText
                  } else {
                    st.messages.push({
                      id: st.messages.length + 1,
                      session_id,
                      role: 'assistant',
                      hermesSessionId,
                      content: '',
                      reasoning: reasoningText,
                      timestamp: Math.floor(Date.now() / 1000),
                    })
                  }
                }
                // 整段思考直接作为单条 reasoning.delta 转发，打字机节奏由前端控制
                // （前端 displayedThinking 游标按固定节奏追赶，流式 delta 与整段 available 统一）。
                emit('reasoning.delta', { event: 'reasoning.delta', run_id: parsed.run_id, delta: reasoningText })
                emit('reasoning.done', { event: 'reasoning.done', run_id: parsed.run_id })
              }
            }
            return // 不再透传 reasoning.available 原事件
          }

          emit(parsed.event || 'message', parsed)
        } catch { /* not JSON, skip */ }
      }

      source.onerror = () => {
        source.close()
        if (session_id && this.sessionMap.get(session_id)?.isAborting) {
          logger.info({ sessionId: session_id }, '[chat-run-socket][abort] event source closed during abort')
          return
        }
        const queueLen = session_id ? this.sessionMap.get(session_id)?.queue?.length ?? 0 : 0
        if (session_id) {
          void this.markCompleted(socket, session_id, { event: 'run.failed' }).then(() => {
            emit('run.failed', { event: 'run.failed', error: 'EventSource connection lost', queue_remaining: queueLen })
            if (queueLen > 0) this.dequeueNextQueuedRun(socket, session_id)
          })
        } else {
          emit('run.failed', { event: 'run.failed', error: 'EventSource connection lost' })
        }
      }
    } catch (err: any) {
      const queueLen = session_id ? this.sessionMap.get(session_id)?.queue?.length ?? 0 : 0
      // Distinguish gateway unreachable from other errors
      const isConnectionError = err?.cause?.code === 'ECONNREFUSED' || err?.code === 'ECONNREFUSED' || String(err?.message || '').includes('ECONNREFUSED')
      const errorMessage = isConnectionError
        ? `Gateway 不可达，请检查 gateway 服务是否正在运行（${upstream}）`
        : err.message
      if (session_id) {
        void this.markCompleted(socket, session_id, { event: 'run.failed' }).then(() => {
          emit('run.failed', { event: 'run.failed', error: errorMessage, queue_remaining: queueLen })
          if (queueLen > 0) this.dequeueNextQueuedRun(socket, session_id)
        })
      } else {
        emit('run.failed', { event: 'run.failed', error: errorMessage })
      }
    }
  }

  // --- Abort handler ---

  private async handleAbort(socket: Socket, sessionId: string) {
    const state = this.sessionMap.get(sessionId)
    if (!state?.isWorking || !state.runId) {
      logger.info({ sessionId }, '[chat-run-socket][abort] ignored: no active run')
      if (state) {
        state.isWorking = false
        state.isAborting = false
        state.abortController = undefined
        state.eventSource = undefined
        state.runId = undefined
        state.events = []
      }
      this.emitToSession(socket, sessionId, 'abort.completed', {
        event: 'abort.completed',
        synced: false,
        ignored: true,
      })
      return
    }

    const runId = state.runId
    state.isAborting = true
    this.replaceState(sessionId, 'abort.started', {
      event: 'abort.started',
      run_id: runId,
      graceMs: 5000,
    })
    this.emitToSession(socket, sessionId, 'abort.started', {
      event: 'abort.started',
      run_id: runId,
      graceMs: 5000,
    })
    logger.info({ sessionId, runId }, '[chat-run-socket][abort] started')

    // Call upstream stop endpoint
    const profile = state.profile || 'xiaoya'
    const upstream = this.gatewayManager.getUpstream(profile).replace(/\/$/, '')
    const apiKey = this.gatewayManager.getApiKey(profile) || undefined

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`

      logger.info({ sessionId, runId, upstream }, '[chat-run-socket][abort] calling upstream stop')
      await fetch(`${upstream}/v1/runs/${runId}/stop`, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(10_000),
      })
      logger.info('[chat-run-socket] called upstream stop for run %s (session: %s)', runId, sessionId)
      logger.info({ sessionId, runId }, '[chat-run-socket][abort] upstream stop accepted, closing local stream')
    } catch (err: any) {
      logger.warn(err, '[chat-run-socket] failed to call upstream stop for run %s (session: %s)', runId, sessionId)
      logger.warn({ sessionId, runId, error: err?.message }, '[chat-run-socket][abort] upstream stop failed, continuing local completion')
    }

    // Close local EventSource connection after the upstream grace period.
    if (state.eventSource) {
      state.eventSource.close()
      state.eventSource = undefined
      logger.info({ sessionId, runId }, '[chat-run-socket][abort] event source closed')
    }
    if (state.abortController) {
      state.abortController.abort()
    }

    await this.markAbortCompleted(socket, sessionId, runId)
  }

  /** Mark a session run as completed/failed so reconnecting clients get notified */
  private async markCompleted(socket: Socket, sessionId: string, _info: { event: string; run_id?: string }) {
    const state = this.sessionMap.get(sessionId)
    if (state) {
      if (state.isAborting) {
        logger.info({
          sessionId,
          runId: state.runId,
        }, '[chat-run-socket][abort] terminal upstream event observed; abort handler will finish cleanup')
        return
      }
      state.isWorking = false
      state.abortController = undefined
      state.eventSource = undefined
      state.runId = undefined
      state.events = []
      // Sync messages from Hermes ephemeral session to local DB
      if (useLocalSessionStore() && this.hermesSessionIds.get(sessionId)) {
        const hermesId = this.hermesSessionIds.get(sessionId)
        const prof = state.profile
        this.hermesSessionIds.delete(sessionId)
        state.profile = undefined
        const synced = await this.syncFromHermes(socket, sessionId, hermesId, prof)
        this.persistStateMessagesFallback(sessionId, hermesId)
        if (!synced) {
          this.enqueueEphemeralDelete(hermesId, prof)
        }
      }

    }
  }

  private dequeueNextQueuedRun(socket: Socket, sessionId: string, fallbackProfile = 'xiaoya') {
    const state = this.sessionMap.get(sessionId)
    if (!state?.queue.length) return false

    const next = state.queue.shift()!
    logger.info('[chat-run-socket] dequeuing queued run for session %s (remaining: %d)', sessionId, state.queue.length)
    this.nsp.to(`session:${sessionId}`).emit('run.queued', {
      event: 'run.queued',
      session_id: sessionId,
      queue_length: state.queue.length,
    })
    void this.handleRun(socket, {
      input: next.input,
      session_id: sessionId,
      model: next.model,
      instructions: next.instructions,
    }, next.profile || fallbackProfile, true)
    return true
  }

  private async markAbortCompleted(socket: Socket, sessionId: string, runId: string) {
    const state = this.sessionMap.get(sessionId)
    if (!state) return

    const hermesId = this.hermesSessionIds.get(sessionId)
    const profile = state.profile
    let synced = false
    if (useLocalSessionStore() && hermesId) {
      this.hermesSessionIds.delete(sessionId)
      // 关键：在 syncFromHermes 之前快照本次 run 在内存里累积的实质内容。
      // syncFromHermes 末尾会调用 replaceByHermesSessionId，把 state.messages 里
      // hermesSessionId === hermesId 的消息替换成 Hermes DB 的版本——而 Hermes 在
      // 被中止时往往没持久化部分输出（assistant 内容为空），这会把内存里实际已生成
      // 的正文覆盖成空值。先快照，sync 后若 DB 末尾没有实质 assistant 内容再用快照补。
      const memSnapshot = state.messages
        .filter(m => m.hermesSessionId === hermesId && m.role !== 'user')
        .filter(m => m.content?.trim() || m.reasoning?.trim() || m.tool_name || m.tool_calls?.length)
        .map(m => ({ ...m }))
      // sync 前 DB 中 assistant/tool 消息数，用于 sync 后判断本次 run 是否真的落库
      const dbBeforeCount = (getSessionDetail(sessionId)?.messages || [])
        .filter(m => m.role === 'assistant' || m.role === 'tool').length
      logger.info({ sessionId, hermesId, profile: profile || 'default', memCount: memSnapshot.length }, '[chat-run-socket][abort] syncing stopped run from Hermes')
      synced = await this.syncFromHermes(socket, sessionId, hermesId, profile, {
        maxAttempts: 10,
        delayMs: 1000,
      })
      // 用 sync 前后 DB 中 assistant/tool 消息数的变化判断本次 run 是否已落库。
      // 不能用"DB 末尾 assistant 是否有内容"判断——历史轮次的 assistant 会让它恒真，
      // 从而漏掉本次中止内容。只有 sync 没新增实质 assistant/tool（Hermes 没存或只存
      // 空消息）且内存快照非空时，才用快照兜底落库。
      const dbAfter = getSessionDetail(sessionId)?.messages || []
      const dbAfterCount = dbAfter.filter(m => m.role === 'assistant' || m.role === 'tool').length
      // sync 新增的末尾 assistant；若它有实质内容则本次 run 已正确落库，无需兜底
      let runPersisted = dbAfterCount > dbBeforeCount
      if (runPersisted) {
        const lastDbAssistant = [...dbAfter].reverse().find(m => m.role === 'assistant')
        const lastHasContent = !!lastDbAssistant &&
          ((lastDbAssistant.content || '').trim().length > 0 || (lastDbAssistant.reasoning || '').trim().length > 0)
        if (!lastHasContent) runPersisted = false  // Hermes 只存了空 assistant，仍需兜底
      }
      if (memSnapshot.length > 0 && !runPersisted) {
        addMessages(memSnapshot.map(msg => ({
          session_id: sessionId,
          role: msg.role,
          content: msg.content || '',
          tool_call_id: msg.tool_call_id || null,
          tool_calls: msg.tool_calls || null,
          tool_name: msg.tool_name || null,
          timestamp: msg.timestamp || Math.floor(Date.now() / 1000),
          token_count: msg.token_count || null,
          finish_reason: msg.finish_reason || 'abort',
          reasoning: msg.reasoning || null,
          reasoning_details: msg.reasoning_details || null,
          reasoning_content: msg.reasoning_content || null,
          codex_reasoning_items: msg.codex_reasoning_items || null,
        })))
        updateSessionStats(sessionId)
        logger.info({ sessionId, hermesId, synced, count: memSnapshot.length }, '[chat-run-socket][abort] persisted in-memory partial reply')
      }
      if (!synced) {
        this.enqueueEphemeralDelete(hermesId, profile)
      }
    }

    state.isWorking = false
    state.isAborting = false
    state.profile = undefined
    state.abortController = undefined
    state.eventSource = undefined
    state.runId = undefined

    // Process queued messages after abort completes
    if (state.queue.length > 0) {
      const next = state.queue.shift()!
      logger.info('[chat-run-socket][abort] dequeuing queued run for session %s (remaining: %d)', sessionId, state.queue.length)
      this.replaceState(sessionId, 'abort.completed', {
        event: 'abort.completed',
        run_id: runId,
        synced,
        queue_length: state.queue.length + 1,
      })
      this.emitToSession(socket, sessionId, 'abort.completed', {
        event: 'abort.completed',
        run_id: runId,
        synced,
        queue_length: state.queue.length + 1,
      })
      this.emitToSession(socket, sessionId, 'run.queued', {
        event: 'run.queued',
        queue_length: state.queue.length,
      })
      state.events = []
      void this.handleRun(socket, {
        input: next.input,
        session_id: sessionId,
        model: next.model,
        instructions: next.instructions,
      }, next.profile || profile || 'xiaoya', true)
      return
    }

    state.events = []
    this.replaceState(sessionId, 'abort.completed', {
      event: 'abort.completed',
      run_id: runId,
      synced,
    })
    this.emitToSession(socket, sessionId, 'abort.completed', {
      event: 'abort.completed',
      run_id: runId,
      synced,
    })
    logger.info({ sessionId, runId, synced }, '[chat-run-socket][abort] completed')
  }

  /**
   * Calculate usage from DB and update state + emit to clients.
   * @returns { inputTokens, outputTokens } for the caller to use
   */
  private async calcAndUpdateUsage(
    sid: string, state: SessionState, emit: (event: string, payload: any) => void,
  ): Promise<{ inputTokens: number; outputTokens: number }> {
    try {
      const detail = useLocalSessionStore()
        ? getSessionDetail(sid)
        : await getSessionDetailFromDb(sid)
      const msgs = detail?.messages
        ?.filter(m => m.role === 'user' || m.role === 'assistant' || m.role === 'tool') || []

      const snapshot = getCompressionSnapshot(sid)
      let inputTokens: number
      let outputTokens: number
      if (snapshot && msgs.length) {
        const newMessages = msgs.slice(snapshot.lastMessageIndex + 1)
        inputTokens = countTokens(SUMMARY_PREFIX + snapshot.summary) +
          newMessages.filter(m => m.role === 'user').reduce((sum, m) => sum + countTokens(m.content || ''), 0)
        outputTokens = newMessages
          .filter(m => m.role === 'assistant' || m.role === 'tool')
          .reduce((sum, m) => sum + countTokens(m.content || '') + countTokens(m.tool_calls + '' || ''), 0)
      } else {
        inputTokens = msgs.filter(m => m.role === 'user').reduce((sum, m) => sum + countTokens(m.content || ''), 0)
        outputTokens = msgs
          .filter(m => m.role === 'assistant' || m.role === 'tool')
          .reduce((sum, m) => sum + countTokens(m.content || '') + countTokens(m.tool_calls + '' || ''), 0)
      }
      state.inputTokens = inputTokens
      state.outputTokens = outputTokens
      emit('usage.updated', {
        event: 'usage.updated',
        session_id: sid,
        inputTokens,
        outputTokens,
      })
      return { inputTokens, outputTokens }
    } catch (err: any) {
      logger.warn(err, '[chat-run-socket] failed to calculate usage for session %s', sid)
      return { inputTokens: 0, outputTokens: 0 }
    }
  }

  /**
   * Read complete messages from Hermes state.db for the ephemeral session
   * and write to local DB. This gives us tool results that SSE events don't include.
   * After sync, enqueues the ephemeral session for deletion.
   */
  private async syncFromHermes(
    socket: Socket,
    localSessionId: string,
    hermesSessionId: string,
    profile?: string,
    options?: { maxAttempts?: number; delayMs?: number },
  ): Promise<boolean> {
    const maxAttempts = options?.maxAttempts || 1
    const delayMs = options?.delayMs || 0
    try {
      let detail: Awaited<ReturnType<typeof getSessionDetailFromDb>> | null = null
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        detail = profile && profile !== 'xiaoya'
          ? await getSessionDetailFromDbWithProfile(hermesSessionId, profile)
          : await getSessionDetailFromDb(hermesSessionId)
        if (!detail || !detail.messages?.length) {
          logger.warn('[chat-run-socket] syncFromHermes: no data for Hermes session %s (attempt %d/%d)', hermesSessionId, attempt, maxAttempts)
          logger.info({ localSessionId, hermesSessionId, attempt, maxAttempts }, '[chat-run-socket][abort] sync waiting for Hermes data')
          if (attempt < maxAttempts && delayMs > 0) {
            await new Promise(resolve => setTimeout(resolve, delayMs))
            continue
          }
          this.enqueueEphemeralDelete(hermesSessionId, profile)
          return false
        }
        break
      }
      if (!detail) return false

      // Skip user messages for DB insert; they are already written in handleRun.
      // Keep them in memory replacement so replacing an ephemeral run does not
      // delete the queued user message from state.messages.
      const toInsert = detail.messages.filter(m => m.role !== 'user')
      const toReplaceInMemory = detail.messages

      // Build tool_call_id → function.name lookup from assistant messages
      // (Hermes stores tool_name as NULL, name lives inside tool_calls JSON)
      const toolNameMap = new Map<string, string>()
      for (const msg of detail.messages) {
        if (msg.role === 'assistant' && Array.isArray(msg.tool_calls)) {
          for (const tc of msg.tool_calls) {
            const id = tc.id || tc.call_id || tc.tool_call_id
            const name = tc.function?.name || tc.name
            if (id && name) toolNameMap.set(id, name)
          }
        }
      }

      if (toInsert.length > 0) {
        // Get in-memory messages to preserve reasoning that was streamed via SSE
        const state = this.sessionMap.get(localSessionId)
        const memoryMessages = state?.messages || []
        logger.info('[chat-run-socket] syncFromHermes: memory has %d messages, DB has %d messages',
          memoryMessages.length, toInsert.length)

        // Match messages by order since Hermes DB and memory should have same sequence
        let memoryIdx = 0
        let mergedCount = 0
        for (let i = 0; i < toInsert.length && memoryIdx < memoryMessages.length; i++) {
          const dbMsg = toInsert[i]
          // Skip user messages in memory when matching
          while (memoryIdx < memoryMessages.length && memoryMessages[memoryIdx].role === 'user') {
            memoryIdx++
          }
          if (memoryIdx >= memoryMessages.length) break
          const memoryMsg = memoryMessages[memoryIdx]
          // Only merge if roles match
          if (dbMsg.role === memoryMsg.role) {
            // Merge reasoning from memory if DB doesn't have it
            if (!dbMsg.reasoning && memoryMsg.reasoning) {
              dbMsg.reasoning = memoryMsg.reasoning
              mergedCount++
              logger.info('[chat-run-socket] syncFromHermes: merged reasoning from memory to DB for %s message at index %d',
                dbMsg.role, i)
            }
          }
          memoryIdx++
        }

        if (mergedCount > 0) {
          logger.info('[chat-run-socket] syncFromHermes: merged reasoning for %d messages', mergedCount)
        }

        // Batch insert with transaction for atomicity
        addMessages(toInsert.map(msg => {
          // Resolve tool_name from assistant's tool_calls if missing
          let toolName = msg.tool_name || null
          if (!toolName && msg.tool_call_id) {
            toolName = toolNameMap.get(msg.tool_call_id) || null
          }
          return {
            session_id: localSessionId,
            role: msg.role,
            content: msg.content || '',
            tool_call_id: msg.tool_call_id || null,
            tool_calls: msg.tool_calls || null,
            tool_name: toolName,
            timestamp: msg.timestamp || Math.floor(Date.now() / 1000),
            token_count: msg.token_count || null,
            finish_reason: msg.finish_reason || null,
            reasoning: msg.reasoning || null,
            reasoning_details: msg.reasoning_details || null,
            reasoning_content: msg.reasoning_content || null,
            codex_reasoning_items: msg.codex_reasoning_items || null,
          }
        }))

        logger.info('[chat-run-socket] syncFromHermes: synced %d messages to local session %s', toInsert.length, localSessionId)
      }

      updateSessionStats(localSessionId)

      // Record usage from Hermes session
      updateUsage(localSessionId, {
        inputTokens: detail.input_tokens,
        outputTokens: detail.output_tokens,
        cacheReadTokens: detail.cache_read_tokens,
        cacheWriteTokens: detail.cache_write_tokens,
        reasoningTokens: detail.reasoning_tokens,
        model: detail.model,
        profile: profile || 'xiaoya',
      })

      // Calculate usage from DB now that data is complete
      // Use inputTokens already set by compression path if available
      const state = this.sessionMap.get(localSessionId)
      if (state) {
        const messages = this.handleMessage(toReplaceInMemory, localSessionId)
        if (messages.length > 0) {
          this.replaceByHermesSessionId(localSessionId, hermesSessionId, messages)
        }
        const emit = (event: string, payload: any) => {
          const tagged = localSessionId ? { ...payload, localSessionId } : payload
          if (localSessionId) {
            this.nsp.to(`session:${localSessionId}`).emit(event, tagged)
          } else if (socket.connected) {
            socket.emit(event, tagged)
          }
        }
        this.calcAndUpdateUsage(localSessionId, state, emit)
      }

      // Enqueue ephemeral session for deferred deletion
      this.enqueueEphemeralDelete(hermesSessionId, profile)
      return true
    } catch (err: any) {
      logger.warn(err, '[chat-run-socket] syncFromHermes failed for session %s (hermesId: %s, profile: %s)', localSessionId, hermesSessionId, profile || 'default')
      return false
    }
  }

  private persistStateMessagesFallback(localSessionId: string, hermesSessionId: string): boolean {
    const state = this.sessionMap.get(localSessionId)
    if (!state) return false

    const existing = getSessionDetail(localSessionId)?.messages || []
    const existingAssistantCount = existing.filter(m => m.role === 'assistant' || m.role === 'tool').length

    const toInsert = state.messages
      .filter(m => m.hermesSessionId === hermesSessionId && m.role !== 'user')
      .filter(m => m.content?.trim() || m.reasoning?.trim() || m.tool_name || m.tool_calls?.length)
      .slice(existingAssistantCount)

    if (toInsert.length === 0) return false

    addMessages(toInsert.map(msg => ({
      session_id: localSessionId,
      role: msg.role,
      content: msg.content || '',
      tool_call_id: msg.tool_call_id || null,
      tool_calls: msg.tool_calls || null,
      tool_name: msg.tool_name || null,
      timestamp: msg.timestamp || Math.floor(Date.now() / 1000),
      token_count: msg.token_count || null,
      finish_reason: msg.finish_reason || null,
      reasoning: msg.reasoning || null,
      reasoning_details: msg.reasoning_details || null,
      reasoning_content: msg.reasoning_content || null,
      codex_reasoning_items: msg.codex_reasoning_items || null,
    })))
    updateSessionStats(localSessionId)
    logger.info('[chat-run-socket] persisted %d in-memory messages to local session %s as fallback', toInsert.length, localSessionId)
    return true
  }

  private replaceByHermesSessionId(session_id: string, hermesSessionId: string, newItems: SessionMessage[]) {
    let start = -1
    let end = -1
    const state = this.sessionMap.get(session_id)
    const msg = state?.messages || []
    // 找区间
    for (let i = 0; i < msg.length; i++) {
      if (msg[i].hermesSessionId === hermesSessionId) {
        if (start === -1) start = i
        end = i
      } else if (start !== -1) {
        // 已经找到一段，后面断了就可以结束
        break
      }
    }

    // 没找到
    if (start === -1) return
    if (!newItems.some(item => item.role === 'user')) {
      const existingUsers = msg.slice(start, end + 1).filter(item => item.role === 'user')
      newItems = [...existingUsers, ...newItems]
    }
    // 替换
    msg.splice(start, end - start + 1, ...newItems)
  }
  /** Enqueue an ephemeral Hermes session for deferred deletion */
  private enqueueEphemeralDelete(hermesSessionId: string, profile?: string) {
    try {
      const db = getDb()
      if (!db) return
      const now = Date.now()
      db.prepare(
        `INSERT INTO gc_pending_session_deletes (session_id, profile_name, status, attempt_count, last_error, created_at, updated_at, next_attempt_at)
         VALUES (?, ?, 'pending', 0, NULL, ?, ?, ?)
         ON CONFLICT(session_id) DO NOTHING`,
      ).run(hermesSessionId, profile || 'xiaoya', now, now, now)
      logger.info('[chat-run-socket] enqueued ephemeral session %s for deletion', hermesSessionId)
    } catch { /* best-effort */ }
  }


  /** Get or create session state in sessionMap */
  private getOrCreateSession(sessionId: string): SessionState {
    let state = this.sessionMap.get(sessionId)
    if (!state) {
      state = { messages: [], isWorking: false, events: [], queue: [] }
      this.sessionMap.set(sessionId, state)
    }
    return state
  }

  /** Append a state event for a session (used for replay on reconnect) */
  private pushState(sessionId: string, event: string, data: any) {
    const state = this.getOrCreateSession(sessionId)
    state.events.push({ event, data })
  }

  /** Replace the last state with the same event name, or append if different */
  private replaceState(sessionId: string, event: string, data: any) {
    const state = this.sessionMap.get(sessionId)
    if (state) {
      const idx = state.events.findIndex(s => s.event === event)
      if (idx >= 0) {
        state.events[idx] = { event, data }
        return
      }
    }
    this.pushState(sessionId, event, data)
  }

  private emitToSession(socket: Socket, sessionId: string, event: string, payload: any) {
    const tagged = { ...payload, session_id: sessionId }
    this.nsp.to(`session:${sessionId}`).emit(event, tagged)
    // `this.nsp` is the Socket.IO Server, whose `.adapter` is undefined — only
    // namespaces carry an adapter. Read room membership from the default `/`
    // namespace (which is what `nsp.to(...)` implicitly broadcasts on).
    const roomSize = this.nsp?.sockets?.adapter?.rooms?.get(`session:${sessionId}`)?.size ?? 0
    if (!roomSize && socket.connected) {
      socket.emit(event, tagged)
    }
  }

  /** Close all active EventSource connections and abort controllers */
  close() {
    for (const [sessionId, state] of this.sessionMap.entries()) {
      if (state.abortController) {
        try {
          state.abortController.abort()
        } catch (e) {
          logger.warn(e, '[chat-run-socket] failed to abort controller for session %s', sessionId)
        }
      }
    }
    this.sessionMap.clear()
    this.hermesSessionIds.clear()
    logger.info('[chat-run-socket] closed all connections and cleared state')
  }
}

/** Check if the current ephemeral run has already produced assistant text. */
function runProducedAssistantText(messages: SessionMessage[], hermesSessionId?: string): boolean {
  return messages.some(m =>
    m.hermesSessionId === hermesSessionId &&
    m.role === 'assistant' &&
    !!m.content?.trim()
  )
}
