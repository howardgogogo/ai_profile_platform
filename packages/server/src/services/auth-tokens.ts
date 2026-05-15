import { readFile, writeFile, mkdir } from 'fs/promises'
import { join } from 'path'
import { homedir } from 'os'
import { randomBytes } from 'node:crypto'

const APP_HOME = join(homedir(), '.hermes-web-ui')
const TOKENS_FILE = join(APP_HOME, '.auth_tokens')

interface TokenEntry {
  userId: string
  expiresAt: number
}

interface TokenStore {
  tokens: Record<string, TokenEntry>
}

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

async function loadStore(): Promise<TokenStore> {
  try {
    const data = await readFile(TOKENS_FILE, 'utf-8')
    return JSON.parse(data)
  } catch {
    return { tokens: {} }
  }
}

async function saveStore(store: TokenStore): Promise<void> {
  await mkdir(APP_HOME, { recursive: true })
  await writeFile(TOKENS_FILE, JSON.stringify(store, null, 2), { mode: 0o600 })
}

export function generateAccessToken(): string {
  return randomBytes(32).toString('hex')
}

/**
 * Create an access token for a user. Returns the token string.
 */
export async function createAccessToken(userId: string): Promise<string> {
  const store = await loadStore()
  const token = generateAccessToken()
  store.tokens[token] = {
    userId,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  }
  await saveStore(store)
  return token
}

/**
 * Validate an access token. Returns userId if valid, null if not found or expired.
 */
export async function validateAccessToken(token: string): Promise<string | null> {
  const store = await loadStore()
  const entry = store.tokens[token]
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    delete store.tokens[token]
    await saveStore(store)
    return null
  }
  return entry.userId
}

/**
 * Revoke an access token (logout).
 */
export async function revokeAccessToken(token: string): Promise<void> {
  const store = await loadStore()
  delete store.tokens[token]
  await saveStore(store)
}

/**
 * Revoke all tokens for a user.
 */
export async function revokeAllUserTokens(userId: string): Promise<void> {
  const store = await loadStore()
  for (const token of Object.keys(store.tokens)) {
    if (store.tokens[token].userId === userId) {
      delete store.tokens[token]
    }
  }
  await saveStore(store)
}

/**
 * Clean up expired tokens.
 */
export async function cleanupExpiredTokens(): Promise<void> {
  const store = await loadStore()
  const now = Date.now()
  for (const token of Object.keys(store.tokens)) {
    if (now > store.tokens[token].expiresAt) {
      delete store.tokens[token]
    }
  }
  await saveStore(store)
}
