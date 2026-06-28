import type { Context } from 'koa'
import { registerUser, verifyLogin, getUserById, changeUserPassword, hasUsers, updateUserEmail } from '../services/credentials'
import { getUserProfile, upsertUserProfile } from '../db/hermes/user-profile-store'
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
 * Build the public user object returned by auth endpoints.
 * 资料字段从 user_profiles 表读取（所有用户类型通用）；email 优先用 credentials
 * 的登录邮箱（本地用户），否则用资料表里的展示邮箱（debug/LDAP）。
 */
function publicUser(user: { id: string; username: string; email: string; role?: string; created_at: number }) {
  const profile = getUserProfile(user.id)
  return {
    id: user.id,
    username: user.username,
    email: user.email || profile.email,
    role: user.role || 'user',
    created_at: user.created_at,
    name: profile.name,
    dingtalk: profile.dingtalk,
    organization: profile.organization,
    department: profile.department,
    position: profile.position,
    phone: profile.phone,
  }
}

/**
 * GET /api/auth/status
 * Check auth status (public).
 */
export async function authStatus(ctx: Context) {
  const hasAnyUsers = await hasUsers()
  ctx.body = {
    hasPasswordLogin: hasAnyUsers && config.localLogin.enabled,
    hasRegistration: config.localLogin.enabled,
    sso: {
      enabled: config.sso.enabled,
      // 前端据此决定入口：enabled=true 时点登录直接 302 到 /api/auth/sso
      beginUrl: '/api/auth/sso',
    },
    localLogin: {
      enabled: config.localLogin.enabled,
    },
  }
}

// ──────────────────────────────────────────────────────────────────────────
// SSO — AI Portal 单点登录
//
// 协议待定，此处只预留接入点和签名/会话发放逻辑。Portal 对接方式确定后，
// 只需在 ssoBegin / ssoCallback / ssoVerify 三个函数里填充与 Portal 的交互
// （跳转授权 / 用 code 换用户信息 / 校验 Portal 签发的 token），其余链路
// （upsertSsoUser → createAccessToken → setSessionCookies）无需改动。
//
// 用户身份统一用 `sso:<subject>` 作为本地 userId，复用 user_profiles 存资料、
// roles.json 判定 admin，与现有 LDAP (`ldap:<username>`) 模式一致。
// ──────────────────────────────────────────────────────────────────────────

/** Portal 返回的标准化用户信息（接入时按 Portal 实际字段映射）。 */
interface PortalUser {
  /** Portal 内唯一标识（sub / userId 等） */
  subject: string
  username: string
  email?: string
  name?: string
}

/**
 * 根据 Portal 返回的身份 upsert 本地用户并返回统一的 user 对象。
 * 首次登录时把展示资料写入 user_profiles；admin 判定复用 roles.json。
 */
async function upsertSsoUser(portal: PortalUser): Promise<{
  id: string
  username: string
  email: string
  role: string
  created_at: number
}> {
  const userId = `sso:${portal.subject}`
  const isAdmin = config.adminList.includes(portal.username)
  if (portal.email || portal.name) {
    upsertUserProfile(userId, {
      email: portal.email || '',
      name: portal.name || '',
    })
  }
  return {
    id: userId,
    username: portal.username,
    email: portal.email || '',
    role: isAdmin ? 'admin' : 'user',
    created_at: Date.now(),
  }
}

/**
 * 用 Portal 身份签发本地会话并下发 cookie。SSO 三条入口最终都汇聚到这里。
 */
async function issueSsoSession(ctx: Context, portal: PortalUser): Promise<void> {
  const user = await upsertSsoUser(portal)
  const token = await createAccessToken(user.id)
  setSessionCookies(ctx, token)
  // 记录响应体供 JSON 入口使用；302 入口忽略 body。
  ctx.body = {
    user: publicUser(user),
    access_token: token,
  }
}

/**
 * GET /api/auth/sso
 * 跳转到 AI Portal 登录页（OAuth authorize）。前端"使用 AI Portal 登录"按钮指向此地址。
 *
 * TODO(portal): 协议定下后拼接真实 authorize URL，例如：
 *   302 → `${portalUrl}/oauth/authorize?client_id=...&redirect_uri=${callbackUrl}&response_type=code`
 */
export async function ssoBegin(ctx: Context) {
  if (!config.sso.enabled) {
    ctx.status = 404
    ctx.body = { error: 'SSO 未启用' }
    return
  }
  if (!config.sso.portalUrl) {
    ctx.status = 500
    ctx.body = { error: 'SSO 未配置 Portal 地址（SSO_PORTAL_URL）' }
    return
  }
  // TODO(portal): 拼接 Portal 授权地址并 302。先回 501 占位。
  ctx.status = 501
  ctx.body = {
    error: 'SSO 跳转尚未实现，待 Portal 协议确定后填充',
    portalUrl: config.sso.portalUrl,
    callbackUrl: config.sso.callbackUrl,
  }
}

/**
 * GET /api/auth/sso/callback
 * Portal 登录后回跳本站，带 code/ticket。用 code 向 Portal 换用户信息后签发本地会话，
 * 然后 302 回首页。
 *
 * TODO(portal): 用 code 调 `${portalUrl}/oauth/token` 换 access_token，再调
 *   `${portalUrl}/api/userinfo` 取用户信息，映射成 PortalUser 后调 issueSsoSession。
 */
export async function ssoCallback(ctx: Context) {
  if (!config.sso.enabled) {
    ctx.status = 404
    ctx.body = { error: 'SSO 未启用' }
    return
  }
  const code = (ctx.query.code as string) || (ctx.query.ticket as string) || ''
  if (!code) {
    ctx.status = 400
    ctx.body = { error: '缺少 code/ticket 参数' }
    return
  }

  // TODO(portal): 用 code 向 Portal 换取用户信息，去掉下方占位逻辑。
  ctx.status = 501
  ctx.body = {
    error: 'SSO 回调尚未实现，待 Portal 协议确定后填充',
    receivedCode: code,
  }
  return

  // 实现后的预期形态（占位，便于对接时参照）：
  //
  // const portalUser = await fetchPortalUserByCode(code)
  // await issueSsoSession(ctx, portalUser)
  // ctx.redirect('/')
}

/**
 * POST /api/auth/sso
 * 客户端直传 Portal 签发的 token（对应 api.ts 的 ssoLogin(infoxToken)）。
 * 适用于 Portal 直接把 token 带回前端、由前端 POST 给本站校验的场景。
 *
 * TODO(portal): 用 infox_token 调 Portal 校验接口换取用户信息。
 */
export async function ssoVerify(ctx: Context) {
  if (!config.sso.enabled) {
    ctx.status = 404
    ctx.body = { error: 'SSO 未启用' }
    return
  }
  const { infox_token } = ctx.request.body as { infox_token?: string }
  if (!infox_token) {
    ctx.status = 400
    ctx.body = { error: '缺少 infox_token' }
    return
  }

  // TODO(portal): 用 infox_token 向 Portal 校验并换取用户信息，去掉下方占位逻辑。
  ctx.status = 501
  ctx.body = {
    error: 'SSO token 校验尚未实现，待 Portal 协议确定后填充',
  }
  return

  // 实现后的预期形态（占位，便于对接时参照）：
  //
  // const portalUser = await fetchPortalUserByToken(infox_token)
  // await issueSsoSession(ctx, portalUser)
}

/**
 * POST /api/auth/register
 * Register a new user (public).
 */
export async function register(ctx: Context) {
  const { username, email, password } = ctx.request.body as { username?: string; email?: string; password?: string }

  if (!config.localLogin.enabled) {
    ctx.status = 403
    ctx.body = { error: '本地注册未启用，请通过 AI Portal 登录' }
    return
  }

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
      user: publicUser(user),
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

  // 本地账号密码登录默认关闭（SSO 接管）；LOCAL_LOGIN_ENABLED=true 可临时开启。
  // LDAP 不受此开关影响，由 ldap.enabled 单独控制。
  if (!config.localLogin.enabled) {
    ctx.status = 403
    ctx.body = { error: '本地登录未启用，请通过 AI Portal 登录' }
    return
  }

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
    user: publicUser(user),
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
    // SPA doesn't see a 401 and bounce back to /login. 资料字段走 publicUser
    // 从 user_profiles 读取，使 debug 用户在用户中心保存的资料可回显。
    if (process.env.AUTH_DISABLED === '1' || process.env.AUTH_DISABLED === 'true') {
      ctx.body = {
        user: publicUser({ id: 'debug', username: 'debug', email: '', role: 'admin', created_at: Date.now() }),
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
      user: publicUser({ id: userId, username, email: '', role: isAdmin ? 'admin' : 'user', created_at: Date.now() }),
    }
    return
  }

  const user = await getUserById(userId)
  if (!user) {
    ctx.status = 401
    ctx.body = { error: 'User not found' }
    return
  }

  ctx.body = { user: publicUser(user) }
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

/**
 * PUT /api/auth/profile
 * Update current user's profile (name/email/dingtalk/organization/department/position/phone).
 * 所有用户类型通用：资料存 SQLite user_profiles 表。本地注册用户额外同步登录邮箱
 * （保持邮箱登录可用）。AUTH_DISABLED 下无 ctx.state.userId，按 debug 桩用户处理。
 */
export async function updateProfile(ctx: Context) {
  let userId = ctx.state.userId as string | undefined
  if (!userId) {
    // AUTH_DISABLED：requireAuth 放行但未设 userId，对应 getMe 返回的 debug 桩用户。
    if (process.env.AUTH_DISABLED === '1' || process.env.AUTH_DISABLED === 'true') {
      userId = 'debug'
    } else {
      ctx.status = 401
      ctx.body = { error: 'Unauthorized' }
      return
    }
  }

  const body = ctx.request.body as {
    name?: string
    email?: string
    dingtalk?: string
    organization?: string
    department?: string
    position?: string
    phone?: string
  }

  // 必填校验：姓名 / 邮箱 / 钉钉号
  const name = (body.name ?? '').trim()
  const email = (body.email ?? '').trim()
  const dingtalk = (body.dingtalk ?? '').trim()
  if (!name || !email || !dingtalk) {
    ctx.status = 400
    ctx.body = { error: '姓名、邮箱、钉钉号为必填项' }
    return
  }

  try {
    // 本地注册用户：同步登录邮箱（带格式 + 唯一性校验）。找不到记录则跳过（debug/LDAP）。
    const localUser = await getUserById(userId)
    if (localUser && email.toLowerCase() !== (localUser.email || '').toLowerCase()) {
      await updateUserEmail(userId, email)
    }

    upsertUserProfile(userId, {
      name,
      email,
      dingtalk,
      organization: (body.organization ?? '').trim(),
      department: (body.department ?? '').trim(),
      position: (body.position ?? '').trim(),
      phone: (body.phone ?? '').trim(),
    })

    // 返回更新后的用户对象（publicUser 会从 user_profiles 读取最新资料）。
    // debug/LDAP 用户的 role 与 getMe 保持一致，避免前端短暂显示错误角色。
    let base: { id: string; username: string; email: string; role: string; created_at: number }
    if (localUser) {
      base = { id: localUser.id, username: localUser.username, email: localUser.email, role: localUser.role, created_at: localUser.created_at }
    } else if (userId === 'debug') {
      base = { id: userId, username: userId, email, role: 'admin', created_at: Date.now() }
    } else {
      // LDAP 用户
      const username = userId.startsWith('ldap:') ? userId.slice(5) : userId
      base = { id: userId, username, email, role: config.adminList.includes(username) ? 'admin' : 'user', created_at: Date.now() }
    }
    ctx.body = { user: publicUser(base) }
  } catch (err: any) {
    ctx.status = 400
    ctx.body = { error: err.message }
  }
}
