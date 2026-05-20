import { resolve, join } from 'path'
import { homedir } from 'os'
import { readFileSync, existsSync, readdirSync, statSync } from 'fs'

const HERMES_BASE = process.env.HERMES_HOME || resolve(homedir(), '.hermes')

/**
 * Get the active profile's home directory.
 * xiaoya → ~/.hermes/
 * other   → ~/.hermes/profiles/{name}/
 */
export function getActiveProfileDir(): string {
  const activeFile = join(HERMES_BASE, 'active_profile')
  try {
    const name = readFileSync(activeFile, 'utf-8').trim()
    if (name && name !== 'xiaoya') {
      const dir = join(HERMES_BASE, 'profiles', name)
      if (existsSync(dir)) return dir
    }
  } catch { }
  return HERMES_BASE
}

/**
 * Get the active profile's config.yaml path.
 */
export function getActiveConfigPath(): string {
  return join(getActiveProfileDir(), 'config.yaml')
}

/**
 * Get the active profile's auth.json path.
 */
export function getActiveAuthPath(): string {
  return join(getActiveProfileDir(), 'auth.json')
}

/**
 * Get the active profile's .env path.
 */
export function getActiveEnvPath(): string {
  return join(getActiveProfileDir(), '.env')
}

/**
 * Get the active profile name.
 */
export function getActiveProfileName(): string {
  const activeFile = join(HERMES_BASE, 'active_profile')
  try {
    const name = readFileSync(activeFile, 'utf-8').trim()
    return name || 'xiaoya'
  } catch {
    return 'xiaoya'
  }
}

/**
 * Get profile directory by name.
 * All profiles → ~/.hermes/profiles/{name}/
 */
export function getProfileDir(name: string): string {
  const dir = join(HERMES_BASE, 'profiles', name)
  return existsSync(dir) ? dir : HERMES_BASE
}

/**
 * Get all profile names (excluding xiaoya which is the default at root).
 */
export function getAllProfileNames(): string[] {
  const profilesDir = join(HERMES_BASE, 'profiles')
  if (!existsSync(profilesDir)) return []
  return readdirSync(profilesDir).filter(f => {
    try {
      return statSync(join(profilesDir, f)).isDirectory()
    } catch { return false }
  })
}

/**
 * Get all profile config paths (including xiaoya at root).
 */
export function getAllProfileConfigs(): Array<{ name: string; path: string }> {
  const result: Array<{ name: string; path: string }> = []
  // xiaoya is the default profile at root
  const xiaoyaConfig = join(HERMES_BASE, 'config.yaml')
  if (existsSync(xiaoyaConfig)) {
    result.push({ name: 'xiaoya', path: xiaoyaConfig })
  }
  // other profiles under profiles/
  const profilesDir = join(HERMES_BASE, 'profiles')
  if (existsSync(profilesDir)) {
    for (const name of readdirSync(profilesDir)) {
      const profilePath = join(profilesDir, name)
      if (!statSync(profilePath).isDirectory()) continue
      const configPath = join(profilePath, 'config.yaml')
      if (existsSync(configPath)) {
        result.push({ name, path: configPath })
      }
    }
  }
  return result
}
