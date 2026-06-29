/**
 * 用户中心资料存储——所有用户类型（本地注册 / LDAP / AUTH_DISABLED 调试用户）通用。
 * 复用主 SQLite 库（hermes-web-ui.db），与 sessions/usage 同库，容器部署时随
 * ~/.hermes-web-ui/ 一起挂载持久化，无需额外卷。
 *
 * 与 credentials.ts 的关系：登录凭据（username/password/email/role）仍在 credentials；
 * 本表只存用户中心可编辑的展示资料。本地注册用户改邮箱时，由控制器额外调用
 * credentials.updateUserEmail 同步登录邮箱；debug/LDAP 用户无 credentials 记录，
 * 邮箱仅作展示存于此表。
 */
import { isSqliteAvailable, getDb } from '../index'
import { USER_PROFILES_TABLE } from './schemas'

export interface UserProfile {
  name: string
  email: string
  dingtalk: string
  organization: string
  department: string
  position: string
  phone: string
}

export interface UserProfilePatch {
  name?: string
  email?: string
  dingtalk?: string
  organization?: string
  department?: string
  position?: string
  phone?: string
}

const EMPTY_PROFILE: UserProfile = {
  name: '',
  email: '',
  dingtalk: '',
  organization: '',
  department: '',
  position: '',
  phone: '',
}

function mapRow(row: Record<string, unknown> | undefined): UserProfile {
  if (!row) return { ...EMPTY_PROFILE }
  return {
    name: String(row.name ?? ''),
    email: String(row.email ?? ''),
    dingtalk: String(row.dingtalk ?? ''),
    organization: String(row.organization ?? ''),
    department: String(row.department ?? ''),
    position: String(row.position ?? ''),
    phone: String(row.phone ?? ''),
  }
}

/** 读取某用户的资料；不存在则返回空资料（各字段为空串）。 */
export function getUserProfile(userId: string): UserProfile {
  if (!isSqliteAvailable()) return { ...EMPTY_PROFILE }
  const db = getDb()!
  const row = db.prepare(
    `SELECT * FROM ${USER_PROFILES_TABLE} WHERE user_id = ?`,
  ).get(userId) as Record<string, unknown> | undefined
  return mapRow(row)
}

/** 写入（upsert）某用户资料。返回写入后的完整资料。 */
export function upsertUserProfile(userId: string, patch: UserProfilePatch): UserProfile {
  const merged: UserProfile = { ...getUserProfile(userId), ...stripEmpty(patch) }
  if (!isSqliteAvailable()) return merged
  const db = getDb()!
  const now = Math.floor(Date.now() / 1000)
  db.prepare(
    `INSERT INTO ${USER_PROFILES_TABLE}
       (user_id, name, email, dingtalk, organization, department, position, phone, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       name = excluded.name,
       email = excluded.email,
       dingtalk = excluded.dingtalk,
       organization = excluded.organization,
       department = excluded.department,
       position = excluded.position,
       phone = excluded.phone,
       updated_at = excluded.updated_at`,
  ).run(
    userId,
    merged.name, merged.email, merged.dingtalk,
    merged.organization, merged.department, merged.position, merged.phone,
    now,
  )
  return merged
}

function stripEmpty(patch: UserProfilePatch): UserProfilePatch {
  const out: UserProfilePatch = {}
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) (out as Record<string, string>)[k] = String(v)
  }
  return out
}
