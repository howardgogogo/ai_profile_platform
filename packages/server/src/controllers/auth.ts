import type { Context } from 'koa'
import { registerUser, verifyLogin, getUserById, changeUserPassword, hasUsers } from '../services/credentials'
import { createAccessToken, validateAccessToken, revokeAccessToken } from '../services/auth-tokens'

/**
 * Extract Bearer token from Authorization header.
 */
function getBearerToken(ctx: Context): string | null {
  const auth = ctx.headers.authorization || ''
  if (!auth.startsWith('Bearer ')) return null
  return auth.slice(7)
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
 */
export async function login(ctx: Context) {
  const { username, password } = ctx.request.body as { username?: string; password?: string }

  if (!username || !password) {
    ctx.status = 400
    ctx.body = { error: 'Username and password are required' }
    return
  }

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
  const token = getBearerToken(ctx)
  if (!token) {
    ctx.status = 401
    ctx.body = { error: 'Unauthorized' }
    return
  }

  const userId = await validateAccessToken(token)
  if (!userId) {
    ctx.status = 401
    ctx.body = { error: 'Invalid or expired token' }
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
  const token = getBearerToken(ctx)
  if (token) {
    await revokeAccessToken(token)
  }
  ctx.body = { success: true }
}

/**
 * PUT /api/auth/change-password
 * Change password (protected).
 */
export async function changePassword(ctx: Context) {
  const token = getBearerToken(ctx)
  if (!token) {
    ctx.status = 401
    ctx.body = { error: 'Unauthorized' }
    return
  }

  const userId = await validateAccessToken(token)
  if (!userId) {
    ctx.status = 401
    ctx.body = { error: 'Invalid or expired token' }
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
