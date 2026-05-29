/**
 * Sensitive content desensitization utilities
 *
 * 只用于界面显示脱敏和日志脱敏
 * AI 收到的数据保持原始不变
 *
 * 脱敏规则:
 * 1. 凭证类(密码/API Key/Token/密钥/Cookie/Session): [凭证已脱敏]
 * 2. 手机号: 138****5678 (前3后4)
 * 3. 身份证: 110101********1234 (前6后4)
 * 4. 银行卡: 6222************2020 (前4后4)
 * 5. 客户号/员工号/内部编号: 保留前缀，其余*遮蔽；无法识别时 [内部编号已脱敏]
 */

/**
 * 凭证类关键词
 */
const CREDENTIAL_KEYWORDS = [
  'password', 'passwd', 'pwd', 'secret', 'token', 'api_key', 'apikey',
  'access_token', 'auth_token', 'bearer_token', 'refresh_token',
  'client_secret', 'private_key', 'secret_key', 'session', 'cookie',
  'credentials', 'credential', 'auth', 'authorization',
]

/**
 * 内部编号前缀关键词
 */
const INTERNAL_ID_PREFIXES = [
  'customer_id', 'user_id', 'account_no', 'order_id', 'employee_id',
  'customerid', 'userid', 'accountno', 'orderno', 'employee_no',
  'client_id', 'member_id', 'member_no', 'agent_id',
]

/**
 * Regex patterns
 */
const PATTERNS = {
  jwt: /\b(eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)\b/g,
  token: /\b(sk-[a-zA-Z0-9]{4,64}|ghp_[a-zA-Z0-9]{36}|gho_[a-zA-Z0-9]{36}|ghu_[a-zA-Z0-9]{36}|ghs_[a-zA-Z0-9]{36}|ghr_[a-zA-Z0-9]{36}|Bearer\s+[a-zA-Z0-9_-]{4,})\b/gi,
  phone: /\b(1[3-9]\d{9})\b/g,
  idCard18: /\b([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])\b/g,
  bankCard: /\b([4569]\d{15,21})\b/g,
  credentialKv: new RegExp(
    `(${CREDENTIAL_KEYWORDS.join('|')})\\s*[=:]\\s*[^\\s]{4,64}`,'gi'
  ),
  credentialJson: new RegExp(
    `"(${CREDENTIAL_KEYWORDS.join('|')})"\\s*:\\s*"[^"]{4,64}"`,'gi'
  ),
  internalIdKv: new RegExp(
    `(${INTERNAL_ID_PREFIXES.join('|')})\\s*[=:]\\s*(\\d{8,20})`,'gi'
  ),
  internalIdJson: new RegExp(
    `"(${INTERNAL_ID_PREFIXES.join('|')})"\\s*:\\s*"(\\d{8,20})"`,'gi'
  ),
  pureId: /\b(\d{8,20})\b/g,
}

function maskPhone(text: string): string {
  return text.replace(/\b(1[3-9]\d{9})\b/g, (_m, phone: string) => {
    return phone.slice(0, 3) + '****' + phone.slice(-4)
  })
}

function maskIdCard(text: string): string {
  // 18位标准格式: 前6后4，中间8位遮蔽
  text = text.replace(PATTERNS.idCard18, (_m, id: string) => {
    return id.slice(0, 6) + '********' + id.slice(-4)
  })
  // 15位旧格式: 前6后4 (月份01-12且日期01-31才脱敏，否则保留原样让maskPendingIdCard处理)
  text = text.replace(/\b([1-9]\d{5})(\d{2})(\d{2})(\d{3})\b/g, (_m, region, month, day, seq) => {
    const monthNum = parseInt(month, 10)
    const dayNum = parseInt(day, 10)
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return region + '********' + seq
    }
    return _m
  })
  return text
}

function maskPendingIdCard(text: string): string {
  // 处理挂起的身份证占位符
  // 只有当月份是01-12时才认为是有效身份证格式（部分脱敏）
  // 月份00或>12都认为是内部编号（全脱敏）
  return text.replace(/\[PENDING_ID_CARD_(\d{15})\]/g, (_m, num: string) => {
    const month = parseInt(num.slice(6, 8), 10)
    if (month >= 1 && month <= 12) {
      // 有效月份，身份证格式脱敏
      return num.slice(0, 6) + '********' + num.slice(-4)
    }
    // 月份00或>12，不是有效身份证格式，当作内部编号全脱敏
    return '[内部编号已脱敏]'
  })
}

function maskBankCard(text: string): string {
  return text.replace(PATTERNS.bankCard, (_m, card: string) => {
    return card.slice(0, 4) + '*'.repeat(card.length - 8) + card.slice(-4)
  })
}

function maskCredential(text: string): string {
  text = text.replace(PATTERNS.credentialJson, '[凭证已脱敏]')
  text = text.replace(PATTERNS.credentialKv, '[凭证已脱敏]')
  return text
}

function maskToken(text: string): string {
  return text.replace(PATTERNS.token, '[凭证已脱敏]')
}

function maskJwt(text: string): string {
  return text.replace(PATTERNS.jwt, '[凭证已脱敏]')
}

function maskInternalId(text: string): string {
  text = text.replace(PATTERNS.internalIdJson, (_m, prefix: string) => {
    return `"${prefix}":"[内部编号已脱敏]"`
  })
  text = text.replace(PATTERNS.internalIdKv, (_m, prefix: string, id: string) => {
    return `${prefix}=${id.slice(0, 2)}${'*'.repeat(id.length - 4)}${id.slice(-2)}`
  })
  return text
}

function maskPureId(text: string): string {
  return text.replace(/\b(\d{8,20})\b/g, (_m, num: string) => {
    // 排除以4/5/6/9开头的（可能是银行卡）
    if (/^[4569]/.test(num)) return _m
    // 15位数字，第一位非0
    if (num.length === 15 && /^[1-9]/.test(num)) {
      const month = parseInt(num.slice(6, 8), 10)
      // 月份是00，不是有效身份证格式 → 全脱敏
      if (month === 0) {
        return '[内部编号已脱敏]'
      }
      // 月份01-12或>12（91等），只要不是00，都看起来像身份证格式，交由maskIdCard处理
      return `[PENDING_ID_CARD_${num}]`
    }
    // 20位数字，第一位非0，不以4/5/6/9开头 → 全脱敏
    if (num.length === 20 && /^[1-9]/.test(num)) return '[内部编号已脱敏]'
    // 其他纯数字ID，部分脱敏
    if (num.length <= 6) return num.slice(0, 2) + '**' + num.slice(-2)
    return num.slice(0, 2) + '*'.repeat(num.length - 4) + num.slice(-2)
  })
}

export function desensitize(text: string): string {
  if (!text || typeof text !== 'string') return text

  let result = text

  result = maskJwt(result)
  result = maskToken(result)
  result = maskCredential(result)
  result = maskInternalId(result)
  result = maskBankCard(result)
  result = maskIdCard(result)
  result = maskPhone(result)
  result = maskPureId(result)
  result = maskPendingIdCard(result)

  return result
}

export function containsSensitive(text: string): boolean {
  if (!text || typeof text !== 'string') return false

  const patterns: RegExp[] = [
    /\b(eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)\b/g,
    /\b(sk-[a-zA-Z0-9]{4,64}|ghp_[a-zA-Z0-9]{36}|gho_[a-zA-Z0-9]{36}|ghu_[a-zA-Z0-9]{36}|ghs_[a-zA-Z0-9]{36}|ghr_[a-zA-Z0-9]{36}|Bearer\s+[a-zA-Z0-9_-]{4,})\b/gi,
    /\b(1[3-9]\d{9})\b/g,
    /\b([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])\b/g,
    /\b([4569]\d{15,21})\b/g,
    new RegExp(`(${CREDENTIAL_KEYWORDS.join('|')})\\s*[=:]\\s*[^\\s]{4,64}`,'gi'),
    new RegExp(`"(${CREDENTIAL_KEYWORDS.join('|')})"\\s*:\\s*"[^"]{4,64}"`,'gi'),
    new RegExp(`(${INTERNAL_ID_PREFIXES.join('|')})\\s*[=:]\\s*(\\d{8,20})`,'gi'),
    new RegExp(`"(${INTERNAL_ID_PREFIXES.join('|')})"\\s*:\\s*"(\\d{8,20})"`,'gi'),
    /\b(\d{8,20})\b/g,
  ]

  for (const pattern of patterns) {
    if (pattern.test(text)) return true
  }

  return false
}

export function desensitizeObject(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj
  if (typeof obj === 'string') return desensitize(obj)
  if (typeof obj === 'number') return obj
  if (typeof obj === 'boolean') return obj
  if (Array.isArray(obj)) return obj.map(item => desensitizeObject(item))
  if (typeof obj === 'object') {
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(obj as object)) {
      result[key] = desensitizeObject((obj as Record<string, unknown>)[key])
    }
    return result
  }
  return obj
}