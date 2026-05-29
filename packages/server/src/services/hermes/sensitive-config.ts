/**
 * Sensitive content desensitization configuration and utilities
 */
import { readFile } from 'fs/promises'
import { getActiveConfigPath } from './hermes-profile'

let sensitiveConfigCache: { enabled: boolean; loadedAt: number } | null = null
const CACHE_TTL_MS = 5000 // 5 second cache

/**
 * Read sensitive config from config.yaml
 */
async function readSensitiveConfig(): Promise<{ enabled: boolean }> {
  const raw = await readFile(getActiveConfigPath(), 'utf-8')
  const YAML = await import('js-yaml')
  const config = (YAML.load(raw) as Record<string, any>) || {}
  return {
    enabled: config.sensitive?.enabled === true,
  }
}

/**
 * Get sensitive config with caching
 */
export async function getSensitiveConfig(): Promise<{ enabled: boolean }> {
  const now = Date.now()
  if (sensitiveConfigCache && (now - sensitiveConfigCache.loadedAt) < CACHE_TTL_MS) {
    return { enabled: sensitiveConfigCache.enabled }
  }
  try {
    const config = await readSensitiveConfig()
    sensitiveConfigCache = { enabled: config.enabled, loadedAt: now }
    return config
  } catch {
    return { enabled: false }
  }
}

/**
 * Clear config cache (call after config updates)
 */
export function clearSensitiveConfigCache(): void {
  sensitiveConfigCache = null
}