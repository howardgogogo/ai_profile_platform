import { readFile, writeFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import { scryptSync, randomBytes } from 'node:crypto'

const APP_HOME = join(homedir(), '.hermes-web-ui')
const CREDENTIALS_FILE = join(APP_HOME, '.credentials')

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export interface User {
  id: string
  username: string
  email: string
  password_hash: string
  salt: string
  role: 'admin' | 'user'
  created_at: number
}

interface CredentialsStore {
  users: Record<string, User>
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64, SCRYPT_OPTIONS).toString('hex')
}

async function loadStore(): Promise<CredentialsStore> {
  try {
    const data = await readFile(CREDENTIALS_FILE, 'utf-8')
    return JSON.parse(data)
  } catch {
    return { users: {} }
  }
}

async function saveStore(store: CredentialsStore): Promise<void> {
  await mkdir(APP_HOME, { recursive: true })
  await writeFile(CREDENTIALS_FILE, JSON.stringify(store, null, 2), { mode: 0o600 })
}

export function generateUserId(): string {
  return randomBytes(16).toString('hex')
}

/**
 * Register a new user. Returns the user on success, throws on failure.
 */
export async function registerUser(username: string, email: string, password: string): Promise<User> {
  const store = await loadStore()

  // Check username uniqueness
  for (const user of Object.values(store.users)) {
    if (user.username.toLowerCase() === username.toLowerCase()) {
      throw new Error('Username already exists')
    }
    if (user.email.toLowerCase() === email.toLowerCase()) {
      throw new Error('Email already registered')
    }
  }

  if (username.length < 2) throw new Error('Username must be at least 2 characters')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid email format')
  if (password.length < 6) throw new Error('Password must be at least 6 characters')

  const salt = randomBytes(16).toString('hex')
  const password_hash = hashPassword(password, salt)
  const hasUsers = Object.keys(store.users).length > 0
  const user: User = {
    id: generateUserId(),
    username,
    email,
    password_hash,
    salt,
    role: hasUsers ? 'user' : 'admin',
    created_at: Date.now(),
  }

  store.users[user.id] = user
  await saveStore(store)
  return user
}

/**
 * Verify username (or email) + password. Returns userId on success.
 */
export async function verifyLogin(loginName: string, password: string): Promise<string | null> {
  const store = await loadStore()
  for (const user of Object.values(store.users)) {
    if (
      (user.username.toLowerCase() === loginName.toLowerCase() ||
        user.email.toLowerCase() === loginName.toLowerCase()) &&
      user.password_hash === hashPassword(password, user.salt)
    ) {
      return user.id
    }
  }
  return null
}

/**
 * Get user by ID.
 */
export async function getUserById(userId: string): Promise<User | null> {
  const store = await loadStore()
  return store.users[userId] || null
}

/**
 * Change password for a user.
 */
export async function changeUserPassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
  const store = await loadStore()
  const user = store.users[userId]
  if (!user) throw new Error('User not found')
  if (user.password_hash !== hashPassword(currentPassword, user.salt)) throw new Error('Current password is incorrect')
  if (newPassword.length < 6) throw new Error('New password must be at least 6 characters')

  const salt = randomBytes(16).toString('hex')
  user.salt = salt
  user.password_hash = hashPassword(newPassword, salt)
  await saveStore(store)
}

/**
 * Check if any users exist.
 */
export async function hasUsers(): Promise<boolean> {
  const store = await loadStore()
  return Object.keys(store.users).length > 0
}

/**
 * 仅同步本地注册用户的登录邮箱（用户中心改邮箱时调用）。
 * 做格式 + 唯一性校验（排除自身）。非本地用户（debug/LDAP）无 credentials 记录，
 * 其资料（含邮箱展示值）统一存 SQLite user_profiles 表，不走这里。
 */
export async function updateUserEmail(userId: string, newEmail: string): Promise<void> {
  const store = await loadStore()
  const user = store.users[userId]
  if (!user) throw new Error('User not found')
  const email = newEmail.trim()
  if (email.toLowerCase() === user.email.toLowerCase()) return
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid email format')
  for (const other of Object.values(store.users)) {
    if (other.id !== userId && other.email.toLowerCase() === email.toLowerCase()) {
      throw new Error('Email already registered')
    }
  }
  user.email = email
  await saveStore(store)
}

/**
 * Delete user.
 */
export async function deleteUser(userId: string): Promise<void> {
  const store = await loadStore()
  delete store.users[userId]
  await saveStore(store)
}
