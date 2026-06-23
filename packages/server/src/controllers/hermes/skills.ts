import { readdir, readFile, stat } from 'fs/promises'
import { join, resolve, basename } from 'path'
import { createHash } from 'crypto'
import { execSync } from 'child_process'
import { createReadStream, createWriteStream, writeFileSync, mkdirSync } from 'fs'
import { pipeline } from 'stream/promises'
import { createGunzip } from 'zlib'
import { randomBytes } from 'crypto'
import {
  readConfigYaml, writeConfigYaml,
  safeReadFile, extractDescription, listFilesRecursive, getHermesDir,
} from '../../services/config-helpers'
import { pinSkill } from '../../services/hermes/hermes-cli'
import { getProfileDir } from '../../services/hermes/hermes-profile'
import YAML from 'js-yaml'

/** Read bundled manifest as a name→hash map from ~/.hermes/skills/.bundled_manifest */
function readBundledManifest(manifestContent: string | null): Map<string, string> {
  const map = new Map<string, string>()
  if (!manifestContent) return map
  for (const line of manifestContent.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const idx = trimmed.indexOf(':')
    if (idx === -1) continue
    const name = trimmed.slice(0, idx).trim()
    const hash = trimmed.slice(idx + 1).trim()
    if (name && hash) map.set(name, hash)
  }
  return map
}

/** Read hub-installed skill names from ~/.hermes/skills/.hub/lock.json */
function readHubInstalledNames(lockContent: string | null): Set<string> {
  if (!lockContent) return new Set()
  try {
    const data = JSON.parse(lockContent)
    if (data?.installed && typeof data.installed === 'object') {
      return new Set(Object.keys(data.installed))
    }
  } catch { /* ignore */ }
  return new Set()
}

/** Compute md5 hash of all files in a directory (mirrors Hermes _dir_hash), with in-memory cache */
const hashCache = new Map<string, { hash: string; mtime: number }>()
const HASH_CACHE_TTL = 60_000 // 1 minute

async function dirHash(directory: string): Promise<string> {
  const cached = hashCache.get(directory)
  if (cached && Date.now() - cached.mtime < HASH_CACHE_TTL) return cached.hash

  const hasher = createHash('md5')
  const files = await listFilesRecursive(directory, '')
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  for (const f of files) {
    hasher.update(f.path)
    const content = await readFile(join(directory, f.path))
    hasher.update(content)
  }
  const hash = hasher.digest('hex')
  hashCache.set(directory, { hash, mtime: Date.now() })
  return hash
}

/** Determine the source type of a skill */
function getSkillSource(
  dirName: string,
  bundledManifest: Map<string, string>,
  hubNames: Set<string>,
): 'builtin' | 'hub' | 'local' {
  if (bundledManifest.has(dirName)) return 'builtin'
  if (hubNames.has(dirName)) return 'hub'
  return 'local'
}

/** Read .usage.json as a name→stats map */
interface UsageStats { patch_count: number; use_count: number; view_count: number; pinned: boolean }
function readUsageStats(usageContent: string | null): Map<string, UsageStats> {
  const map = new Map<string, UsageStats>()
  if (!usageContent) return map
  try {
    const data = JSON.parse(usageContent)
    for (const [name, stats] of Object.entries(data)) {
      const s = stats as any
      map.set(name, { patch_count: s.patch_count ?? 0, use_count: s.use_count ?? 0, view_count: s.view_count ?? 0, pinned: !!s.pinned })
    }
  } catch { /* ignore */ }
  return map
}

/**
 * Scan for skills at different directory depths.
 *
 * Supports both:
 *   - Three-level: skills/<category>/<skill-name>/SKILL.md  (category is a container)
 *   - Two-level:   skills/<skill-name>/SKILL.md            (flat skill under "misc" category)
 *
 * Categories are identified by having a DESCRIPTION.md at the category level
 * or by containing subdirectories with SKILL.md (three-level pattern).
 * Skills without a parent category (flat skills) are grouped under the "misc" category.
 */
async function scanSkillsDir(skillsDir: string, bundledManifest: Map<string, string>, hubNames: Set<string>, disabledList: string[], usageStats: Map<string, UsageStats>) {
  // 目录可能不存在（例如可选的 employee_template profile 未创建），
  // 视为空目录而非抛错，避免整个技能列表接口 500。
  const allEntries = await readdir(skillsDir, { withFileTypes: true })
    .catch(() => [] as import('fs').Dirent[])
  const dirNames = allEntries
    .filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .map(e => e.name)

  // Classify directories: categories vs. flat skills
  const categoryDirs: { name: string; description: string }[] = []
  const flatSkills: { name: string; skillMd: string; source: string }[] = []

  for (const dirName of dirNames) {
    const catDir = join(skillsDir, dirName)
    const hasDesc = await safeReadFile(join(catDir, 'DESCRIPTION.md'))
    const hasSkillMd = await safeReadFile(join(catDir, 'SKILL.md'))
    const subEntries = await readdir(catDir, { withFileTypes: true })
    const subDirs = subEntries.filter(se => se.isDirectory())

    // Priority: SKILL.md at top level → skill (independent of whether it has subdirs)
    //           subdirs with SKILL.md inside (and no SKILL.md at top level) → category
    //           DESCRIPTION.md only → category
    if (hasSkillMd) {
      // This directory IS a skill, regardless of subdirs (dogfood has references/, templates/)
      flatSkills.push({
        name: dirName,
        skillMd: hasSkillMd,
        source: getSkillSource(dirName, bundledManifest, hubNames),
      })
    } else if (!!hasDesc || subDirs.length > 0) {
      // True category: has DESCRIPTION.md or subdirs with SKILL.md inside
      const catDescription = hasDesc ? hasDesc.trim().split('\n')[0].replace(/^#+\s*/, '').slice(0, 100) : ''
      categoryDirs.push({ name: dirName, description: catDescription })
    }
  }
  const categories: any[] = []

  // Recursively find all SKILL.md files under a category directory at any depth
  const findSkillsInCategory = async (dir: string): Promise<string[]> => {
    const skillPaths: string[] = []
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const fullPath = join(dir, entry.name)
      const skillMdPath = join(fullPath, 'SKILL.md')
      try {
        await stat(skillMdPath)
        skillPaths.push(fullPath) // found a skill directory
      } catch {
        // Not a skill at this level, recurse
        const deeper = await findSkillsInCategory(fullPath)
        skillPaths.push(...deeper)
      }
    }
    return skillPaths
  }

  for (const cat of categoryDirs) {
    const catDir = join(skillsDir, cat.name)
    const skillDirs = await findSkillsInCategory(catDir)
    const skills: any[] = []
    for (const skillDir of skillDirs) {
      const skillName = basename(skillDir)
      const skillMd = await safeReadFile(join(skillDir, 'SKILL.md'))
      if (!skillMd) continue
      const source = getSkillSource(skillName, bundledManifest, hubNames)
      let modified = false
      if (source === 'builtin') {
        const manifestHash = bundledManifest.get(skillName)
        if (manifestHash) {
          const currentHash = await dirHash(skillDir)
          modified = currentHash !== manifestHash
        }
      }
      const usage = usageStats.get(skillName)
      skills.push({
        name: skillName,
        description: extractDescription(skillMd),
        enabled: !disabledList.includes(skillName),
        source,
        modified: modified || undefined,
        patchCount: usage?.patch_count,
        useCount: usage?.use_count,
        viewCount: usage?.view_count,
        pinned: usage?.pinned || undefined,
      })
    }
    if (skills.length > 0) {
      categories.push({ name: cat.name, description: cat.description, skills })
    }
  }

  // Group flat skills into a "misc" (雜項) category
  if (flatSkills.length > 0) {
    const miscSkills: any[] = []
    for (const fs of flatSkills) {
      const usage = usageStats.get(fs.name)
      miscSkills.push({
        name: fs.name,
        description: extractDescription(fs.skillMd),
        enabled: !disabledList.includes(fs.name),
        source: fs.source,
        modified: undefined,
        patchCount: usage?.patch_count,
        useCount: usage?.use_count,
        viewCount: usage?.view_count,
        pinned: usage?.pinned || undefined,
      })
    }
    miscSkills.sort((a: any, b: any) => a.name.localeCompare(b.name))
    categories.push({
      name: 'misc',
      description: '雜項',
      skills: miscSkills,
    })
  }

  categories.sort((a, b) => a.name.localeCompare(b.name))
  for (const cat of categories) { cat.skills.sort((a: any, b: any) => a.name.localeCompare(b.name)) }
  return categories
}

export async function list(ctx: any) {
  const globalSkillsDir = join(getHermesDir(), 'skills')
  const templateSkillsDir = join(getProfileDir('employee_template'), 'skills')
  try {
    const config = await readConfigYaml()
    const disabledList: string[] = config.skills?.disabled || []
    const templateConfigRaw = await safeReadFile(join(getProfileDir('employee_template'), 'config.yaml'))
    const templateConfig = templateConfigRaw ? (YAML.load(templateConfigRaw) as Record<string, any>) : {}
    const templateDisabledList: string[] = templateConfig?.skills?.disabled || []

    // Read provenance sources from global directory
    const bundledManifest = readBundledManifest(await safeReadFile(join(globalSkillsDir, '.bundled_manifest')))
    const hubNames = readHubInstalledNames(await safeReadFile(join(globalSkillsDir, '.hub', 'lock.json')))
    const usageStats = readUsageStats(await safeReadFile(join(globalSkillsDir, '.usage.json')))

    // Scan both global and employee_template skill directories
    const [globalCategories, templateCategories] = await Promise.all([
      scanSkillsDir(globalSkillsDir, bundledManifest, hubNames, disabledList, usageStats),
      scanSkillsDir(templateSkillsDir, bundledManifest, hubNames, templateDisabledList, usageStats),
    ])

    const templateEnabledSkillNames = new Set<string>()
    const templateSkillNames = new Set<string>()
    for (const cat of templateCategories) {
      for (const skill of cat.skills) {
        templateSkillNames.add(skill.name)
        if (skill.enabled) templateEnabledSkillNames.add(skill.name)
      }
    }
    const globalEnabledSkillNames = new Set<string>()
    for (const cat of globalCategories) {
      for (const skill of cat.skills) {
        if (skill.enabled) globalEnabledSkillNames.add(skill.name)
      }
    }

    // Merge categories: template skills take priority over global skills with the same name
    const categoryMap = new Map<string, any>()
    for (const cat of globalCategories) {
      const skills = cat.skills.filter((s: any) => !templateSkillNames.has(s.name))
      if (skills.length > 0) categoryMap.set(cat.name, { ...cat, skills })
    }
    for (const tcat of templateCategories) {
      if (categoryMap.has(tcat.name)) {
        categoryMap.get(tcat.name).skills.push(...tcat.skills)
      } else {
        categoryMap.set(tcat.name, { ...tcat, skills: [...tcat.skills] })
      }
    }
    const categories = Array.from(categoryMap.values())

    // Read archived skills from .archive/ (global only)
    const archived: any[] = []
    const archiveDir = join(globalSkillsDir, '.archive')
    const archiveEntries = await readdir(archiveDir, { withFileTypes: true }).catch(() => [] as import('fs').Dirent[])
    for (const entry of archiveEntries) {
      if (!entry.isDirectory()) continue
      const skillMd = await safeReadFile(join(archiveDir, entry.name, 'SKILL.md'))
      if (skillMd) {
        const usage = usageStats.get(entry.name)
        archived.push({
          name: entry.name,
          description: extractDescription(skillMd),
          source: getSkillSource(entry.name, bundledManifest, hubNames),
          patchCount: usage?.patch_count,
          useCount: usage?.use_count,
          viewCount: usage?.view_count,
          pinned: usage?.pinned || undefined,
        })
      }
    }
    archived.sort((a: any, b: any) => a.name.localeCompare(b.name))

    // Transform: enabled → disabled (inverted boolean for frontend compatibility)
    const transformSkill = (skill: any) => {
      const { enabled, ...rest } = skill
      return {
        ...rest,
        disabled: enabled === false ? true : undefined,
        defaultEnabled: templateEnabledSkillNames.has(skill.name) || (!templateSkillNames.has(skill.name) && globalEnabledSkillNames.has(skill.name)),
        templateSkill: templateSkillNames.has(skill.name),
      }
    }
    for (const cat of categories) {
      cat.skills = cat.skills.map(transformSkill)
    }
    for (const s of archived) { transformSkill(s) }

    ctx.body = { categories, archived }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: `Failed to read skills directory: ${err.message}` }
  }
}

/**
 * List available skills for a specific employee (profile).
 *
 * Reads the profile's config.yaml to determine:
 * 1. `skills.external_dirs` — directories that contain a `skills/` subdirectory
 *    with skill definitions.  Falls back to `~/.hermes/` (i.e. `~/.hermes/skills/`)
 *    when the list is empty.
 * 2. `skills.disabled` — skill names that should be unchecked by default.
 *    All other skills are checked.
 */
export async function listAvailable(ctx: any) {
  const { employeeId } = ctx.params
  const profileName = employeeId.toLowerCase()

  // Read the employee's profile config.yaml
  let profileDisabledList: string[] = []
  let externalDirs: string[] = []
  try {
    const configPath = join(getProfileDir(profileName), 'config.yaml')
    const raw = await safeReadFile(configPath)
    if (raw) {
      const config = YAML.load(raw) as Record<string, any>
      profileDisabledList = config?.skills?.disabled || []
      externalDirs = config?.skills?.external_dirs || []
    }
  } catch { /* ignore */ }

  // Fall back to the global ~/.hermes directory when external_dirs is empty
  if (externalDirs.length === 0) {
    externalDirs = [getHermesDir()]
  }

  // Skills listed in the **global** ~/.hermes/config.yaml's `skills.disabled`
  // are filtered out entirely below — they should never appear under any role.
  let globalDisabledList: string[] = []
  try {
    const globalConfig = await readConfigYaml()
    globalDisabledList = (globalConfig as any)?.skills?.disabled || []
  } catch { /* ignore */ }

  const globalSkillsDir = join(getHermesDir(), 'skills')
  try {
    // Read provenance sources from the global skills directory
    const bundledManifest = readBundledManifest(await safeReadFile(join(globalSkillsDir, '.bundled_manifest')))
    const hubNames = readHubInstalledNames(await safeReadFile(join(globalSkillsDir, '.hub', 'lock.json')))
    const usageStats = readUsageStats(await safeReadFile(join(globalSkillsDir, '.usage.json')))

    // Skills in the global disabled list are hidden entirely (not just unchecked)
    const globalVisibleFilter = new Set(globalDisabledList)

    // Scan skills from each external_dir's skills/ subdirectory
    const categoryMap = new Map<string, any>()
    const seenSkillNames = new Set<string>()

    for (const dir of externalDirs) {
      // external_dirs may point either at a parent containing a `skills/`
      // subdirectory, or directly at the skills directory itself (hermes
      // writes e.g. `/root/.hermes/skills/` into config.yaml). Resolve to
      // whichever actually exists and is a directory.
      const candidateChild = join(dir, 'skills')
      let skillsDir = dir
      try {
        const childStat = await stat(candidateChild)
        if (childStat.isDirectory()) skillsDir = candidateChild
      } catch { /* child doesn't exist — use dir itself */ }
      const categories = await scanSkillsDir(skillsDir, bundledManifest, hubNames, profileDisabledList, usageStats)
      for (const cat of categories) {
        // Filter out skills that are globally disabled — they should never
        // appear under any role.
        const visibleSkills = cat.skills.filter((s: any) => !globalVisibleFilter.has(s.name))
        if (visibleSkills.length === 0) continue
        const existing = categoryMap.get(cat.name)
        if (existing) {
          // Merge skills into existing category, deduplicate by name
          for (const skill of visibleSkills) {
            if (!seenSkillNames.has(skill.name)) {
              seenSkillNames.add(skill.name)
              existing.skills.push(skill)
            }
          }
        } else {
          const filtered = visibleSkills.filter((s: any) => {
            if (seenSkillNames.has(s.name)) return false
            seenSkillNames.add(s.name)
            return true
          })
          if (filtered.length > 0) {
            categoryMap.set(cat.name, { ...cat, skills: filtered })
          }
        }
      }
    }
    const categories = Array.from(categoryMap.values())

    // Archived skills (from global .archive only)
    const archived: any[] = []
    const archiveDir = join(globalSkillsDir, '.archive')
    const archiveEntries = await readdir(archiveDir, { withFileTypes: true }).catch(() => [] as import('fs').Dirent[])
    for (const entry of archiveEntries) {
      if (!entry.isDirectory()) continue
      const skillMd = await safeReadFile(join(archiveDir, entry.name, 'SKILL.md'))
      if (skillMd) {
        const usage = usageStats.get(entry.name)
        archived.push({
          name: entry.name,
          description: extractDescription(skillMd),
          source: getSkillSource(entry.name, bundledManifest, hubNames),
          patchCount: usage?.patch_count,
          useCount: usage?.use_count,
          viewCount: usage?.view_count,
          pinned: usage?.pinned || undefined,
        })
      }
    }
    archived.sort((a: any, b: any) => a.name.localeCompare(b.name))

    // Transform: enabled → disabled (inverted boolean for frontend)
    const transformSkill = (skill: any) => {
      const { enabled, ...rest } = skill
      return { ...rest, disabled: enabled === false ? true : undefined }
    }
    for (const cat of categories) {
      cat.skills = cat.skills.map(transformSkill)
    }
    for (const s of archived) { transformSkill(s) }

    ctx.body = { categories, archived }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: `Failed to read skills directory: ${err.message}` }
  }
}

export async function toggle(ctx: any) {
  const { name, enabled } = ctx.request.body as { name?: string; enabled?: boolean }
  if (!name || typeof enabled !== 'boolean') {
    ctx.status = 400
    ctx.body = { error: 'Missing name or enabled flag' }
    return
  }
  try {
    const config = await readConfigYaml()
    if (!config.skills) config.skills = {}
    if (!Array.isArray(config.skills.disabled)) config.skills.disabled = []
    const disabled = config.skills.disabled as string[]
    const idx = disabled.indexOf(name)
    if (enabled) { if (idx !== -1) disabled.splice(idx, 1) }
    else { if (idx === -1) disabled.push(name) }
    await writeConfigYaml(config)
    ctx.body = { success: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function listFiles(ctx: any) {
  const { category, skill } = ctx.params
  const hd = getHermesDir()
  // Handle "misc" category: real skill dir is skills/<skill>, not skills/misc/<skill>
  const realDir = category === 'misc' ? skill : join(category, skill)
  const skillDir = join(hd, 'skills', realDir)
  try {
    const allFiles = await listFilesRecursive(skillDir, '')
    const files = allFiles.filter(f => f.path !== 'SKILL.md')
    ctx.body = { files }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function download(ctx: any) {
  const { name } = ctx.params
  const hd = getHermesDir()
  const skillsDir = join(hd, 'skills')

  // Try to find the skill directory (could be flat or nested under a category)
  let skillDir = join(skillsDir, name)
  try {
    await stat(skillDir)
  } catch {
    // Search in category subdirectories
    const entries = await readdir(skillsDir, { withFileTypes: true })
    let found = false
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const nested = join(skillsDir, entry.name, name)
      try {
        await stat(nested)
        skillDir = nested
        found = true
        break
      } catch { /* continue */ }
    }
    if (!found) {
      ctx.status = 404
      ctx.body = { error: 'Skill not found' }
      return
    }
  }

  try {
    const zipBuffer = execSync(`cd "${skillDir}" && zip -r - .`, { maxBuffer: 50 * 1024 * 1024 })
    ctx.set('Content-Type', 'application/zip')
    ctx.set('Content-Disposition', `attachment; filename="${name}.zip"`)
    ctx.body = zipBuffer
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function readFile_(ctx: any) {
  const filePath = (ctx.params as any).path
  const hd = getHermesDir()
  // Handle "misc" category: real skill dir is skills/<skill>, not skills/misc/<skill>
  let realPath = filePath
  if (filePath.startsWith('misc/')) {
    realPath = filePath.slice(5)
  }
  const fullPath = resolve(join(hd, 'skills', realPath))
  if (!fullPath.startsWith(join(hd, 'skills'))) {
    ctx.status = 403
    ctx.body = { error: 'Access denied' }
    return
  }
  const content = await safeReadFile(fullPath)
  if (content === null) {
    ctx.status = 404
    ctx.body = { error: 'File not found' }
    return
  }
  ctx.body = { content }
}

export async function pin_(ctx: any) {
  const { name, pinned } = ctx.request.body as { name?: string; pinned?: boolean }
  if (!name || typeof pinned !== 'boolean') {
    ctx.status = 400
    ctx.body = { error: 'Missing name or pinned flag' }
    return
  }
  try {
    await pinSkill(name, pinned)
    ctx.body = { success: true }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

function transformSkill(skill: any): any {
  const { enabled, ...rest } = skill
  return { ...rest, disabled: enabled === false ? true : undefined }
}

function transformSkillsResponse(data: any): any {
  const categories = (data.categories || []).map((cat: any) => ({
    ...cat,
    skills: (cat.skills || []).map(transformSkill),
  }))
  const archived = (data.archived || []).map(transformSkill)
  return { categories, archived }
}

export async function listUpstream(ctx: any) {
  const { config } = await import('../../config')
  const { getGatewayManagerInstance } = await import('../../services/gateway-bootstrap')

  const mgr = getGatewayManagerInstance()
  const upstream = mgr?.getUpstream() || config.upstream
  const token = ctx.query.token

  const url = `${upstream}/api/hermes/skills${token ? `?token=${token}` : ''}`
  try {
    const res = await fetch(url)
    const data = await res.json() as any
    ctx.body = transformSkillsResponse(data)
  } catch (err: any) {
    ctx.status = 502
    ctx.body = { error: `Failed to fetch skills from upstream: ${err.message}` }
  }
}

const MAX_UPLOAD_SIZE = 50 * 1024 * 1024 // 50MB

export async function uploadSkill(ctx: any) {
  const contentType = ctx.get('content-type') || ''
  if (!contentType.startsWith('multipart/form-data')) {
    ctx.status = 400
    ctx.body = { error: 'Expected multipart/form-data' }
    return
  }
  const boundary = '--' + contentType.split('boundary=')[1]
  if (!boundary || boundary === '--undefined') {
    ctx.status = 400
    ctx.body = { error: 'Missing boundary' }
    return
  }
  const chunks: Buffer[] = []
  let totalSize = 0
  for await (const chunk of ctx.req) {
    totalSize += chunk.length
    if (totalSize > MAX_UPLOAD_SIZE) {
      ctx.status = 413
      ctx.body = { error: `File too large (max ${MAX_UPLOAD_SIZE / 1024 / 1024}MB)` }
      return
    }
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks)
  const boundaryBuf = Buffer.from(boundary)
  const parts = splitMultipart(raw, boundaryBuf)

  let fileData: Buffer | null = null
  let filename = ''

  for (const part of parts) {
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'))
    if (headerEnd === -1) continue
    const headerBuf = part.subarray(0, headerEnd)
    const header = headerBuf.toString('utf-8')
    const data = part.subarray(headerEnd + 4, part.length - 2)
    let fn = ''
    const filenameStarMatch = header.match(/filename\*=UTF-8''(.+)/i)
    if (filenameStarMatch) { fn = decodeURIComponent(filenameStarMatch[1]) }
    else {
      const filenameMatch = header.match(/filename="([^"]+)"/)
      if (!filenameMatch) continue
      fn = filenameMatch[1]
    }
    filename = fn
    fileData = data
    break // only process first file
  }

  if (!fileData) {
    ctx.status = 400
    ctx.body = { error: 'No file found in request' }
    return
  }

  if (!filename.endsWith('.zip') && !filename.endsWith('.tar.gz') && !filename.endsWith('.tgz')) {
    ctx.status = 400
    ctx.body = { error: 'Only .zip, .tar.gz, and .tgz files are supported' }
    return
  }

  const hd = getHermesDir()
  const skillsDir = join(hd, 'skills')
  const tmpDir = join(hd, 'tmp')
  mkdirSync(tmpDir, { recursive: true })

  const tmpName = randomBytes(8).toString('hex') + '-' + filename
  const tmpPath = join(tmpDir, tmpName)

  let extractDir = ''
  try {
    writeFileSync(tmpPath, fileData)

    const isGzip = filename.endsWith('.tar.gz') || filename.endsWith('.tgz')
    extractDir = join(tmpDir, randomBytes(8).toString('hex'))
    mkdirSync(extractDir, { recursive: true })

    if (isGzip) {
      await pipeline(createReadStream(tmpPath), createGunzip(), createWriteStream(join(extractDir, 'archive.tar')))
    } else {
      // Extract zip file
      const { execSync: execSyncFn } = await import('child_process')
      execSyncFn(`/usr/bin/unzip -o "${tmpPath}" -d "${extractDir}"`, { stdio: 'pipe' })
    }

    // Find the skill directory inside the archive
    const archiveEntries = await readdir(extractDir)
    let skillEntry: string | null = null

    for (const entry of archiveEntries) {
      if (entry === 'archive.tar') continue
      const entryPath = join(extractDir, entry)
      const entryStat = await stat(entryPath)
      if (entryStat.isDirectory()) {
        const skillMdPath = join(entryPath, 'SKILL.md')
        if (await stat(skillMdPath).catch(() => null)) {
          skillEntry = entry
          break
        }
      } else {
        if (entry === 'SKILL.md') {
          skillEntry = '.'
          break
        }
        const skillMdPath = join(extractDir, 'SKILL.md')
        if (await stat(skillMdPath).catch(() => null)) {
          skillEntry = '.'
          break
        }
      }
    }

    // Handle "flat" case where SKILL.md is at archive root (skillEntry = '.')
    if (!skillEntry) {
      const rootSkillMd = join(extractDir, 'SKILL.md')
      if (await stat(rootSkillMd).catch(() => null)) {
        skillEntry = '.'
      }
    }

    // Check top-level archive.tar (gzip case)
    if (!skillEntry) {
      const tarPath = join(extractDir, 'archive.tar')
      try {
        await stat(tarPath)
        // Use tar to extract and find skill
        const { execSync: execSyncFn } = await import('child_process')
        execSyncFn(`cd "${extractDir}" && tar -xf archive.tar`, { stdio: 'pipe' })
        const extractedEntries = await readdir(extractDir)
        for (const entry of extractedEntries) {
          if (entry === 'archive.tar') continue
          const skillMdPath = join(extractDir, entry, 'SKILL.md')
          try {
            await stat(skillMdPath)
            skillEntry = entry
            break
          } catch { /* not a skill */ }
        }
      } catch { /* no archive.tar */ }
    }

    if (!skillEntry) {
      ctx.status = 400
      ctx.body = { error: 'Invalid skill archive: no SKILL.md found' }
      return
    }

    const skillSourceDir = join(extractDir, skillEntry)
    let skillName = skillEntry
    const isFlat = skillEntry === '.'

    // For flat structure (SKILL.md at archive root), derive name from zip filename
    if (isFlat) {
      skillName = filename.replace(/\.(zip|tar\.gz|tgz)$/i, '')
      // Find a reasonable skill name — use the first meaningful directory or file
      const entries = await readdir(extractDir)
      for (const e of entries) {
        if (e === 'SKILL.md' || e === 'archive.tar') continue
        const ePath = join(extractDir, e)
        const eStat = await stat(ePath)
        if (eStat.isDirectory()) { skillName = e; break }
      }
    }

    // Check if skill already exists
    const existingSkillPath = join(skillsDir, skillName)
    let targetDir = existingSkillPath

    if (await stat(existingSkillPath).catch(() => null)) {
      // Backup existing skill
      const backupDir = join(skillsDir, '.archive', skillName)
      mkdirSync(join(skillsDir, '.archive'), { recursive: true })
      const { execSync: execSyncFn } = await import('child_process')
      execSyncFn(`/bin/mv "${existingSkillPath}" "${backupDir}"`, { stdio: 'pipe' })
    }

    // Move extracted skill to skills directory
    const { execSync: execSyncFn } = await import('child_process')
    if (isFlat) {
      // Move all contents from extractDir into skillsDir/skillName
      execSyncFn(`/bin/mv "${extractDir}" "${join(skillsDir, skillName)}"`, { stdio: 'pipe' })
    } else {
      execSyncFn(`/bin/mv "${skillSourceDir}" "${skillsDir}/"`, { stdio: 'pipe' })
    }

    // Read SKILL.md to get skill info
    const skillMd = await safeReadFile(join(skillsDir, skillName, 'SKILL.md'))
    const description = skillMd ? extractDescription(skillMd) : ''

    ctx.body = {
      name: skillName,
      description,
      source: 'local',
      disabled: false,
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: `Failed to upload skill: ${err.message}` }
  } finally {
    // Cleanup tmp files
    try {
      const { execSync: execSyncFn } = await import('child_process')
      execSyncFn(`rm -rf "${tmpPath}" "${extractDir}"`, { stdio: 'pipe' })
    } catch { /* ignore cleanup errors */ }
  }
}

function splitMultipart(raw: Buffer, boundary: Buffer): Buffer[] {
  const parts: Buffer[] = []
  let start = 0
  while (true) {
    const idx = raw.indexOf(boundary, start)
    if (idx === -1) break
    if (start > 0) { parts.push(raw.subarray(start + 2, idx)) }
    start = idx + boundary.length
  }
  return parts
}
