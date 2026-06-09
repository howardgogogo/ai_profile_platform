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
  /** Admin user list loaded from ~/.hermes-web-ui/roles.json */
  adminList: loadAdminList(),
}
