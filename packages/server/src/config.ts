import { resolve } from 'path'
import { homedir } from 'os'
import fs from 'fs'

export function getListenHost(env: Record<string, string | undefined> = process.env): string | undefined {
  const host = env.BIND_HOST?.trim()
  return host || undefined
}

function loadAdminList(): string[] {
  const configPath = resolve(homedir(), '.hermes-web-ui', 'roles.json')
  try {
    if (fs.existsSync(configPath)) {
      const data = JSON.parse(fs.readFileSync(configPath, 'utf-8'))
      return data.admins || []
    }
  } catch (err) {
    console.error('Failed to load roles.json:', err)
  }
  return []
}

export const config = {
  port: parseInt(process.env.PORT || '9000', 10),
  // Leave host undefined by default so Node binds to IPv6 when available,
  // falling back to IPv4 on systems without IPv6 support.
  host: getListenHost() ?? '0.0.0.0',
  upstream: process.env.UPSTREAM || 'http://127.0.0.1:8653',
  uploadDir: process.env.UPLOAD_DIR || resolve(homedir(), '.hermes-web-ui', 'upload'),
  dataDir: process.env.DATA_DIR || resolve(__dirname, '..', 'data'),
  // NOTE: CORS is configured with `credentials: true` so the HttpOnly session
  // cookie is sent on cross-origin requests. The CORS spec forbids wildcard
  // origins in this mode — when deploying the client on a different origin
  // from the server, you MUST set CORS_ORIGINS to an explicit list, e.g.
  //   CORS_ORIGINS=https://app.example.com
  // In dev the Vite proxy serves client and server on the same origin
  // (no CORS preflight needed), so '*' continues to work for local use only.
  corsOrigins: process.env.CORS_ORIGINS || '*',
  /** Session store: 'local' (self-built SQLite) or 'remote' (Hermes CLI) */
  sessionStore: (process.env.SESSION_STORE || 'local') as 'local' | 'remote',
  /** LDAP configuration */
  ldap: {
    enabled: process.env.LDAP_ENABLED === 'true',
    url: process.env.LDAP_URL || 'ldap://10.192.67.83:389',
    upnDomain: process.env.LDAP_UPN_DOMAIN || 'beacn.hkbea.com',
  },
  /**
   * SSO configuration — 对接外部 AI Portal 的单点登录。
   * 协议待定，先预留接入点；SSO_ENABLED=true 时前端只显示 Portal 登录入口，
   * 本地用户名/密码登录默认关闭（见 localLogin.enabled）。
   *
   * 部署形态：本站与 Hermes agent 容器在同一 docker network，UPSTREAM 用服务名。
   * Portal 回调地址需在部署时通过 SSO_CALLBACK_URL 指向本站可达入口。
   */
  sso: {
    enabled: process.env.SSO_ENABLED === 'true',
    /** Portal 基址（跳转登录 / 校验 ticket 用） */
    portalUrl: process.env.SSO_PORTAL_URL || '',
    /** OAuth 类接入：本站 client id / secret */
    clientId: process.env.SSO_CLIENT_ID || '',
    clientSecret: process.env.SSO_CLIENT_SECRET || '',
    /** Portal 登录后回跳本站的地址，如 https://hermes-web.example.com/api/auth/sso/callback */
    callbackUrl: process.env.SSO_CALLBACK_URL || '',
    /**
     * 对接方式：'callback' = OAuth 授权码回调（默认预留）；
     * 'proxy' = 本站受 Portal 网关保护，靠信任头透传已登录身份。
     * 协议定下后据此分支实现。
     */
    mode: (process.env.SSO_MODE || 'callback') as 'callback' | 'proxy',
  },
  /**
   * 本地用户名/密码登录开关。SSO 接管后默认关闭，保留代码作后备/调试。
   * LOCAL_LOGIN_ENABLED=true 可临时重新开启。
   */
  localLogin: {
    enabled: process.env.LOCAL_LOGIN_ENABLED === 'true',
  },
  /** Admin user list loaded from ~/.hermes-web-ui/roles.json */
  adminList: loadAdminList(),
}
