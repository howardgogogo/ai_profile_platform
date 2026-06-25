import type { Context } from 'koa'
import { getGatewayManagerInstance } from '../../services/gateway-bootstrap'
import { config } from '../../config'

function getUpstream(profile: string): string {
  const mgr = getGatewayManagerInstance()
  return mgr ? mgr.getUpstream(profile) : config.upstream.replace(/\/$/, '')
}

function getApiKey(profile: string): string | null {
  const mgr = getGatewayManagerInstance()
  return mgr?.getApiKey(profile) ?? null
}

function resolveProfile(ctx: Context): string {
  // Use header/query from request first, then fall back to authoritative source
  const requestedProfile = ctx.get('x-hermes-profile') || (ctx.query.profile as string)

  if (requestedProfile) {
    return requestedProfile
  }

  // Fallback: read from authoritative source (active_profile file)
  try {
    const { getActiveProfileName } = require('../../services/hermes/hermes-profile')
    return getActiveProfileName()
  } catch {
    return 'xiaoya'
  }
}

function buildHeaders(profile: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const apiKey = getApiKey(profile)
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`
  return headers
}

const TIMEOUT_MS = 30_000

async function readUpstreamError(res: Response): Promise<unknown> {
  const contentType = res.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    try {
      return await res.json()
    } catch {
      // Fall through to a stable error shape below.
    }
  }

  const text = await res.text().catch(() => '')
  return { error: { message: text || `Upstream error: ${res.status} ${res.statusText}` } }
}

async function proxyRequest(ctx: Context, upstreamPath: string, method?: string): Promise<void> {
  const profile = resolveProfile(ctx)
  const upstream = getUpstream(profile)
  const params = new URLSearchParams(ctx.search || '')
  params.delete('token')
  const search = params.toString()
  const url = `${upstream}${upstreamPath}${search ? `?${search}` : ''}`

  const headers = buildHeaders(profile)
  const body = ctx.req.method !== 'GET' && ctx.req.method !== 'HEAD'
    ? JSON.stringify(ctx.request.body || {})
    : undefined

  let res: Response
  try {
    res = await fetch(url, {
      method: method || ctx.req.method,
      headers,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (e: any) {
    ctx.status = 502
    ctx.set('Content-Type', 'application/json')
    ctx.body = { error: { message: `Proxy error: ${e.message}` } }
    return
  }

  if (!res.ok) {
    // 上游网关返回 401/403 是网关侧 API key 鉴权失败，不是 web 用户会话过期。
    // 绝不能原样透传 401——前端 fetchJSON 见到 401 会强制跳转 /login，把用户
    // 错误地登出（表现为「点定时任务就跳登录页」）。统一转成 502 + 结构化错误，
    // 让页面展示「获取失败」而非踢回登录。BFF 自身会话过期的 401 由 requireAuth
    // 中间件在代理之前处理，不会走到这里。
    if (res.status === 401 || res.status === 403) {
      ctx.status = 502
      ctx.set('Content-Type', 'application/json')
      ctx.body = { error: { message: `网关鉴权失败（HTTP ${res.status}）：请检查该 profile 的 API_SERVER_KEY 配置` } }
      return
    }
    ctx.status = res.status
    ctx.set('Content-Type', 'application/json')
    ctx.body = await readUpstreamError(res)
    return
  }

  ctx.status = res.status
  // 204 / empty responses have no body to parse — don't call res.json() or it throws.
  if (res.status === 204 || res.headers.get('content-length') === '0') {
    ctx.body = null
    return
  }
  ctx.set('Content-Type', res.headers.get('content-type') || 'application/json')
  ctx.body = await res.json()
}

export async function list(ctx: Context) {
  await proxyRequest(ctx, '/api/jobs')
}

export async function get(ctx: Context) {
  await proxyRequest(ctx, `/api/jobs/${ctx.params.id}`)
}

function formatDuration(seconds: number): string {
  if (seconds >= 86400 && seconds % 86400 === 0) return `${seconds / 86400}d`
  if (seconds >= 3600 && seconds % 3600 === 0) return `${seconds / 3600}h`
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60}m`
  return `${seconds}s`
}

export async function create(ctx: Context) {
  const body = ctx.request.body as Record<string, any>
  const transformed: Record<string, any> = { ...body }

  // 将 message 转换为 prompt (Hermes API 字段名)
  if (body.message && !body.prompt) {
    transformed.prompt = body.message
    delete transformed.message
  }

  if (body.every_seconds && !body.schedule) {
    transformed.schedule = `every ${formatDuration(Number(body.every_seconds))}`
    delete transformed.every_seconds
  } else if (body.cron_expr && !body.schedule) {
    transformed.schedule = body.cron_expr
    delete transformed.cron_expr
  } else if (body.at_iso && !body.schedule) {
    transformed.schedule = body.at_iso
    delete transformed.at_iso
  }

  ctx.request.body = transformed
  await proxyRequest(ctx, '/api/jobs')
}

export async function update(ctx: Context) {
  const body = ctx.request.body as Record<string, any>
  const transformed: Record<string, any> = { ...body }

  // 将 message 转换为 prompt (Hermes API 字段名)
  if (body.message && !body.prompt) {
    transformed.prompt = body.message
    delete transformed.message
  }

  if (body.every_seconds && !body.schedule) {
    transformed.schedule = `every ${formatDuration(Number(body.every_seconds))}`
    delete transformed.every_seconds
  } else if (body.cron_expr && !body.schedule) {
    transformed.schedule = body.cron_expr
    delete transformed.cron_expr
  } else if (body.at_iso && !body.schedule) {
    // Hermes expects just the ISO timestamp directly for once-schedule
    transformed.schedule = body.at_iso
    delete transformed.at_iso
  }

  ctx.request.body = transformed
  await proxyRequest(ctx, `/api/jobs/${ctx.params.id}`)
}

export async function remove(ctx: Context) {
  // Delete via the upstream gateway (proxied with x-hermes-profile) so the
  // job is removed from the same store the list/create endpoints read from.
  // The previous implementation called the local `hermes cron remove` CLI,
  // which always targeted the CLI's default profile — deleting a job shown
  // for profile A actually deleted from profile B, so the card reappeared
  // after refresh.
  await proxyRequest(ctx, `/api/jobs/${ctx.params.id}`)
}

export async function pause(ctx: Context) {
  await proxyRequest(ctx, `/api/jobs/${ctx.params.id}/pause`)
}

export async function resume(ctx: Context) {
  await proxyRequest(ctx, `/api/jobs/${ctx.params.id}/resume`)
}

export async function run(ctx: Context) {
  await proxyRequest(ctx, `/api/jobs/${ctx.params.id}/run`)
}

export async function toggle(ctx: Context) {
  const { enabled } = ctx.request.body as { enabled?: boolean }
  if (enabled) {
    await proxyRequest(ctx, `/api/jobs/${ctx.params.id}/resume`, 'POST')
  } else {
    await proxyRequest(ctx, `/api/jobs/${ctx.params.id}/pause`, 'POST')
  }
}
