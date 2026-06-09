import type { Context } from 'koa'
import { registerUser, verifyLogin, getUserById, changeUserPassword, hasUsers } from '../services/credentials'
import { createAccessToken, revokeAccessToken } from '../services/auth-tokens'
import { SESSION_COOKIE, SESSION_PRESENT_COOKIE } from '../services/auth'
import { config } from '../config'
import { authenticate } from 'ldap-authentication'

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Decide whether the session cookies should carry the `Secure` flag.
 *
 * A `Secure` cookie is silently dropped by the browser over plain HTTP, which
 * would leave the client without its presence marker and bounce it straight
 * back to /login after a successful login. So instead of keying off NODE_ENV
 * (which is hard-coded to "production" in our Docker/CLI launchers), we follow
 * the actual request protocol — `https` requests get Secure cookies, plain
 * HTTP does not. `COOKIE_SECURE=1|0` forces the flag on/off explicitly.
 *
 * Following ctx.protocol behind a reverse proxy requires app.proxy = true so
 * Koa trusts the X-Forwarded-Proto header (set in bootstrap()).
 */
function shouldUseSecureCookie(ctx: Context): boolean {
  const override = process.env.COOKIE_SECURE
  if (override === '1' || override === 'true') return true
  if (override === '0' || override === 'false') return false
  return ctx.protocol === 'https'
}

function getCookieOptions(ctx: Context) {
  return {
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
    sameSite: 'lax' as const,
    secure: shouldUseSecureCookie(ctx),
  }
}

/**
 * Issue the HttpOnly session cookie and a non-HttpOnly "presence" cookie.
 * The presence cookie is a 1-byte marker used by the client isLoggedIn() check;
 * the real token never leaves the HttpOnly cookie.
 */
function setSessionCookies(ctx: Context, token: string): void {
  const opts = getCookieOptions(ctx)
  ctx.cookies.set(SESSION_COOKIE, token, { ...opts, httpOnly: true })
  ctx.cookies.set(SESSION_PRESENT_COOKIE, '1', { ...opts, httpOnly: false })
}

function clearSessionCookies(ctx: Context): void {
  ctx.cookies.set(SESSION_COOKIE, '', { maxAge: 0, path: '/' })
  ctx.cookies.set(SESSION_PRESENT_COOKIE, '', { maxAge: 0, path: '/' })
}

/**
 * Extract Bearer token from Authorization header.
 */
function getBearerToken(ctx: Context): string | null {
  const auth = ctx.headers.authorization || ''
  if (!auth.startsWith('Bearer ')) return null
  return auth.slice(7)
}

/**
 * Build UPN (User Principal Name) from username.
 */
function buildUpn(username: string, upnDomain: string): string {
  if (username.includes('@')) return username
  return `${username}@${upnDomain}`
}

/**
 * GET /api/auth/status
 * Check auth status (public).
 */
export async function authStatus(ctx: Context) {
  const hasAnyUsers = await hasUsers()
  ctx.body = {
    hasPasswordLogin: hasAnyUsers,
    hasRegistration: true,
  }
}

/**
 * POST /api/auth/register
 * Register a new user (public).
 */
export async function register(ctx: Context) {
  const { username, email, password } = ctx.request.body as { username?: string; email?: string; password?: string }

  if (!username || !email || !password) {
    ctx.status = 400
    ctx.body = { error: 'Username, email and password are required' }
    return
  }

  try {
    const user = await registerUser(username, email, password)
    const token = await createAccessToken(user.id)
    setSessionCookies(ctx, token)
    ctx.body = {
      user: { id: user.id, username: user.username, email: user.email, created_at: user.created_at },
      access_token: token,
    }
  } catch (err: any) {
    ctx.status = 400
    ctx.body = { error: err.message }
  }
}

/**
 * POST /api/auth/login
 * Authenticate with username/email + password (public).
 * Supports LDAP authentication when enabled, falls back to local credentials.
 */
export async function login(ctx: Context) {
  const { username, password } = ctx.request.body as { username?: string; password?: string }

  if (!username || !password) {
    ctx.status = 400
    ctx.body = { error: 'Username and password are required' }
    return
  }

  // Try LDAP authentication first if enabled
  if (config.ldap.enabled) {
    try {
      await authenticate({
        ldapOpts: {
          url: config.ldap.url,
        },
        userDn: buildUpn(username, config.ldap.upnDomain),
        userPassword: password,
      })

      // LDAP authentication successful
      const isAdmin = config.adminList.includes(username)
      const role = isAdmin ? 'admin' : 'user'
      const token = await createAccessToken(`ldap:${username}`)
      setSessionCookies(ctx, token)

      ctx.body = {
        user: {
          id: `ldap:${username}`,
          username: username,
          email: '',
          role: role,
          created_at: Date.now(),
        },
        access_token: token,
      }
      return
    } catch (ldapErr) {
      console.error('LDAP authentication failed, falling back to local credentials:', ldapErr)
      // LDAP failed, fall through to local credentials check
    }
  }

  // Fall back to local credentials
  const userId = await verifyLogin(username, password)
  if (!userId) {
    ctx.status = 401
    ctx.body = { error: 'Invalid username or password' }
    return
  }

  const user = await getUserById(userId)
  if (!user) {
    ctx.status = 401
    ctx.body = { error: 'User not found' }
    return
  }

  const token = await createAccessToken(userId)
  setSessionCookies(ctx, token)
  ctx.body = {
    user: { id: user.id, username: user.username, email: user.email, role: user.role || 'user', created_at: user.created_at },
    access_token: token,
  }
}

/**
 * GET /api/auth/me
 * Get current user info (protected).
 */
export async function getMe(ctx: Context) {
  const userId = ctx.state.userId as string | undefined
  if (!userId) {
    // When auth is disabled (debug mode) requireAuth lets requests through
    // without ever setting ctx.state.userId. Return a stub admin user so the
    // SPA doesn't see a 401 and bounce back to /login.
    if (process.env.AUTH_DISABLED === '1' || process.env.AUTH_DISABLED === 'true') {
      ctx.body = {
        user: { id: 'debug', username: 'debug', email: '', role: 'admin', created_at: Date.now() },
      }
      return
    }
    ctx.status = 401
    ctx.body = { error: 'Unauthorized' }
    return
  }

  // Handle LDAP users
  if (userId.startsWith('ldap:')) {
    const username = userId.slice(5)
    const isAdmin = config.adminList.includes(username)
    ctx.body = {
      user: {
        id: userId,
        username: username,
        email: '',
        role: isAdmin ? 'admin' : 'user',
        created_at: Date.now(),
      },
    }
    return
  }

  const user = await getUserById(userId)
  if (!user) {
    ctx.status = 401
    ctx.body = { error: 'User not found' }
    return
  }

  ctx.body = {
    user: { id: user.id, username: user.username, email: user.email, role: user.role || 'user', created_at: user.created_at },
  }
}

/**
 * POST /api/auth/logout
 * Revoke current token (protected).
 */
export async function logout(ctx: Context) {
  const token = ctx.cookies.get(SESSION_COOKIE) || getBearerToken(ctx)
  if (token) {
    await revokeAccessToken(token)
  }
  clearSessionCookies(ctx)
  ctx.body = { success: true }
}

/**
 * PUT /api/auth/change-password
 * Change password (protected).
 */
export async function changePassword(ctx: Context) {
  const userId = ctx.state.userId as string | undefined
  if (!userId) {
    ctx.status = 401
    ctx.body = { error: 'Unauthorized' }
    return
  }

  const { old_password, new_password } = ctx.request.body as { old_password?: string; new_password?: string }
  if (!old_password || !new_password) {
    ctx.status = 400
    ctx.body = { error: 'Current password and new password are required' }
    return
  }

  try {
    await changeUserPassword(userId, old_password, new_password)
    ctx.body = { success: true }
  } catch (err: any) {
    ctx.status = 400
    ctx.body = { error: err.message }
  }
}
