import { resolve, join } from 'path'
import { homedir } from 'os'
import { readFileSync, existsSync, readdirSync, statSync } from 'fs'
import { readFile, writeFile, copyFile } from 'fs/promises'
import YAML from 'js-yaml'

const HERMES_BASE = process.env.HERMES_HOME || resolve(homedir(), '.hermes')

/** Get the Hermes root directory (`~/.hermes/`). */
export function getHermesBase(): string {
  return HERMES_BASE
}

/**
 * Get the "active" profile's home directory, as recorded in
 * `~/.hermes/active_profile`.
 *
 * NOTE: every role runs its own independent gateway and owns
 * its own config files in `~/.hermes/profiles/{name}/` — see
 * getProfileDir. The `active_profile` file is a legacy single-
 * profile artifact (used by the upstream Hermes CLI to pick
 * a default when no profile is given). Web UI calls that
 * need a specific role's files should go through getProfileDir,
 * not this helper.
 *
 * Falls back to `~/.hermes/` (the global root) when the file
 * is missing or the recorded name is 'xiaoya' — 'xiaoya' is
 * short-circuited to the root for backward compat with the
 * legacy single-profile layout (see getProfileDir).
 */
export function getActiveProfileDir(): string {
  const activeFile = join(HERMES_BASE, 'active_profile')
  try {
    const name = readFileSync(activeFile, 'utf-8').trim()
    if (name) {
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
 * Get the global `config.yaml` path at `~/.hermes/config.yaml`.
 *
 * The root config holds system-wide / global config only — e.g.
 * global skills, global MCP servers, global model catalog. It is
 * NOT shared with per-role configs; each role has its own
 * `config.yaml` under `profiles/{name}/` (see getProfileDir).
 */
export function getGlobalConfigPath(): string {
  return join(HERMES_BASE, 'config.yaml')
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
 * Get a specific profile's .env path.
 */
export function getProfileEnvPath(name: string): string {
  return join(getProfileDir(name), '.env')
}

/**
 * Read config.yaml for a specific profile.
 */
export async function readProfileConfig(profileName: string): Promise<Record<string, any>> {
  const configPath = join(getProfileDir(profileName), 'config.yaml')
  try {
    const raw = await readFile(configPath, 'utf-8')
    return (YAML.load(raw) as Record<string, any>) || {}
  } catch {
    return {}
  }
}

/**
 * Write config.yaml for a specific profile.
 */
export async function writeProfileConfig(profileName: string, config: Record<string, any>): Promise<void> {
  const configPath = join(getProfileDir(profileName), 'config.yaml')
  await copyFile(configPath, configPath + '.bak')
  const yamlStr = YAML.dump(config, {
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
  })
  await writeFile(configPath, yamlStr, 'utf-8')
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
 * Get a role's (employee's) home directory.
 *
 * Architecture: every role owns its own config files in
 * `~/.hermes/profiles/{name}/` — `config.yaml`, `auth.json`,
 * `.env`, `employee.yaml`, `SOUL.md`, etc. Per-role edits
 * (persona tags, .env, channel config, skills) must write
 * here, never to the root.
 *
 * The root `~/.hermes/` is reserved for system-wide / global
 * config only: global skills, global MCP servers, global model
 * catalog, and the `active_profile` legacy pointer.
 *
 * TODO (legacy deviation): 'xiaoya' (and empty name) currently
 * short-circuits to the root for backward compat with the
 * old single-profile layout. On current installs xiaoya
 * actually lives at `profiles/xiaoya/` — remove the
 * short-circuit so its `employee.yaml` / `SOUL.md` / etc.
 * land in the right place, and migrate any existing root-
 * level xiaoya data.
 */
export function getProfileDir(name: string): string {
  if (!name) return HERMES_BASE
  return join(HERMES_BASE, 'profiles', name)
}

/**
 * Get all role names found under `~/.hermes/profiles/`.
 *
 * Each subdirectory of `profiles/` is treated as a role and
 * owns its own config files. xiaoya is included like any
 * other role once the legacy short-circuit in getProfileDir
 * is removed (today it may also exist at the root as a
 * legacy leftover — that one is not returned here).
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
 * Get all role `config.yaml` paths.
 *
 * Each role has its own `config.yaml` at
 * `profiles/{name}/config.yaml`. The root `config.yaml`
 * (returned by getGlobalConfigPath) is NOT included here —
 * it holds global / system-wide config, not per-role state.
 *
 * TODO (legacy deviation): the root `config.yaml`, when
 * present, is still surfaced as the xiaoya config for
 * backward compat with the old single-profile layout. Drop
 * that branch once getProfileDir's xiaoya short-circuit is
 * removed.
 */
export function getAllProfileConfigs(): Array<{ name: string; path: string }> {
  const result: Array<{ name: string; path: string }> = []
  // NOTE (legacy): root config.yaml is reported as 'xiaoya'
  // for backward compat. Remove once the xiaoya short-circuit
  // in getProfileDir is gone.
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
