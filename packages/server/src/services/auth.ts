import { readFile, writeFile, mkdir } from 'fs/promises'
import { join } from 'path'
import { randomBytes } from 'crypto'
import { homedir } from 'os'
import { validateAccessToken } from './auth-tokens'

const APP_HOME = join(homedir(), '.hermes-web-ui')
const TOKEN_FILE = join(APP_HOME, '.token')

export const SESSION_COOKIE = 'hermes_session'
export const SESSION_PRESENT_COOKIE = 'hermes_session_present'

function generateToken(): string {
  return randomBytes(32).toString('hex')
}

/**
 * Parse a single cookie value by name from a raw Cookie header string.
 * Used by Socket.IO / raw WebSocket middlewares where Koa's ctx.cookies
 * is not directly available — only the raw header is.
 */
export function parseCookieHeader(header: string | undefined, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const trimmed = part.trim()
    const eq = trimmed.indexOf('=')
    if (eq < 0) continue
    if (trimmed.slice(0, eq) === name) {
      try {
        return decodeURIComponent(trimmed.slice(eq + 1))
      } catch {
        return trimmed.slice(eq + 1)
      }
    }
  }
  return null
}

/**
 * Get or create the static server token (legacy, for internal use only).
 * Returns null if auth is disabled.
 */
export async function getToken(): Promise<string | null> {
  if (process.env.AUTH_DISABLED === '1' || process.env.AUTH_DISABLED === 'true') {
    return null
  }

  if (process.env.AUTH_TOKEN) {
    return process.env.AUTH_TOKEN
  }

  try {
    const token = await readFile(TOKEN_FILE, 'utf-8')
    return token.trim()
  } catch {
    const token = generateToken()
    await mkdir(APP_HOME, { recursive: true })
    await writeFile(TOKEN_FILE, token + '\n', { mode: 0o600 })
    return token
  }
}

/**
 * Get userId from Bearer token (for routes that need userId).
 * Returns null if invalid or missing.
 */
export async function getUserIdFromToken(authHeader: string): Promise<string | null> {
  if (!authHeader.startsWith('Bearer ')) return null
  const token = authHeader.slice(7)
  return validateAccessToken(token)
}

/**
 * Koa middleware: check Authorization header, query token, or HttpOnly cookie.
 * Supports both legacy static token and new user access tokens.
 * No path whitelisting — applied globally after public routes.
 */
export function requireAuth(staticToken: string | null) {
  return async (ctx: any, next: () => Promise<void>) => {
    // If auth is disabled, proceed
    if (!staticToken) {
      await next()
      return
    }

    const auth = ctx.headers.authorization || ''
    const headerToken = auth.startsWith('Bearer ') ? auth.slice(7) : ''
    const queryToken = (ctx.query.token as string) || ''
    const cookieToken = ctx.cookies.get(SESSION_COOKIE) || ''
    const provided = cookieToken || headerToken || queryToken

    if (!provided) {
      const lowerPath = ctx.path.toLowerCase()
      if (!lowerPath.startsWith('/api') && !lowerPath.startsWith('/v1') && !lowerPath.startsWith('/upload')) {
        await next()
        return
      }
      ctx.status = 401
      ctx.set('Content-Type', 'application/json')
      ctx.body = { error: 'Unauthorized' }
      return
    }

    // Check if it's a legacy static token first
    if (provided === staticToken) {
      await next()
      return
    }

    // Otherwise, validate as user access token
    const userId = await getUserIdFromToken(`Bearer ${provided}`)
    if (userId) {
      ctx.state.userId = userId
      await next()
      return
    }

    ctx.status = 401
    ctx.set('Content-Type', 'application/json')
    ctx.body = { error: 'Unauthorized' }
  }
}
