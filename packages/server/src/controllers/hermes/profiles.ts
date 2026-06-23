import { createReadStream, existsSync, unlinkSync, writeFileSync } from 'fs'
import { mkdir, readdir, writeFile } from 'fs/promises'
import { basename, join } from 'path'
import { tmpdir } from 'os'
import * as hermesCli from '../../services/hermes/hermes-cli'
import { SessionDeleter } from '../../services/hermes/session-deleter'
import { getGatewayManagerInstance } from '../../services/gateway-bootstrap'
import { logger } from '../../services/logger'
import { smartCloneCleanup } from '../../services/hermes/profile-credentials'
import { getEmployeeMetadata, getAvatarRelativePath, saveEmployeeMetadata } from '../../services/hermes/employee-service'
import { getProfileDir, readProfileConfig, writeProfileConfig } from '../../services/hermes/hermes-profile'
import { getHermesDir, readConfigYaml, safeReadFile } from '../../services/config-helpers'
import YAML from 'js-yaml'

function getAvatarUrl(profileName: string, token?: string): string | undefined {
  const avatarPath = getAvatarRelativePath(profileName)
  if (!avatarPath) return undefined
  const tokenParam = token ? `?token=${token}` : ''
  return `/api/employee/employees/${encodeURIComponent(profileName)}/avatar${tokenParam}`
}

async function collectSkillNames(skillsDir: string): Promise<string[]> {
  const skillNames: string[] = []
  if (!existsSync(skillsDir)) return skillNames

  const scanDir = async (dir: string) => {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const fullPath = join(dir, entry.name)
      if (!entry.isDirectory()) continue
      const skillMdPath = join(fullPath, 'SKILL.md')
      if (existsSync(skillMdPath)) {
        skillNames.push(entry.name)
      } else {
        await scanDir(fullPath)
      }
    }
  }

  await scanDir(skillsDir)
  return skillNames
}

async function getDefaultEnabledSkillNames(): Promise<string[]> {
  const templateConfigPath = join(getProfileDir('employee_template'), 'config.yaml')
  const templateConfigRaw = await safeReadFile(templateConfigPath)
  const templateConfig = templateConfigRaw ? (YAML.load(templateConfigRaw) as Record<string, any>) : {}
  const templateDisabled = new Set<string>(templateConfig?.skills?.disabled || [])
  const templateSkillNames = await collectSkillNames(join(getProfileDir('employee_template'), 'skills'))

  const globalConfig = await readConfigYaml()
  const globalDisabled = new Set<string>(globalConfig?.skills?.disabled || [])
  const globalSkillNames = await collectSkillNames(join(getHermesDir(), 'skills'))

  const templateSkillNameSet = new Set(templateSkillNames)
  return [...new Set([
    ...templateSkillNames.filter(skillName => !templateDisabled.has(skillName)),
    ...globalSkillNames.filter(skillName => !templateSkillNameSet.has(skillName) && !globalDisabled.has(skillName)),
  ])]
}

export async function list(ctx: any) {
  try {
    const profiles = await hermesCli.listProfiles()

    // Get auth token from header or query param
    const authHeader = ctx.get('authorization') || ''
    let token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : undefined
    if (!token) {
      token = ctx.query.token as string | undefined
    }

    // Override active flag from the authoritative source (active_profile file)
    // CLI output may be stale, but the file is written by hermes profile use
    const { getActiveProfileName } = await import('../../services/hermes/hermes-profile')
    const activeProfileName = getActiveProfileName()

    // Check if CLI's active flag matches the file (warn if inconsistent)
    const cliActive = profiles.find(p => p.active)
    if (cliActive?.name !== activeProfileName) {
      logger.warn('[listProfiles] CLI active flag (%s) differs from active_profile file (%s) - using file as authoritative source',
        cliActive?.name || 'none', activeProfileName)
    }

    // Merge with employee metadata
    const enrichedProfiles = await Promise.all(
      profiles
        .filter(p => p.name !== 'default' && p.name !== 'employee_template')  // Don't expose CLI's default profile in UI
        .map(async profile => {
        const profileName = profile.name
        const metadata = getEmployeeMetadata(profileName)
        const avatarUrl = getAvatarUrl(profileName, token)
        // Read skills_preferences from config.yaml (source of truth for skill enable/disable)
        const profileConfig = await readProfileConfig(profileName)
        const configDisabled: string[] = profileConfig?.skills?.disabled || []
        const metaEnabled = metadata?.skills_preferences?.enabled || []
        return {
          ...profile,
          active: profileName === activeProfileName,
          avatar: avatarUrl || metadata?.avatar || '',
          alias: metadata?.alias || '',
          role: metadata?.role || '',
          description: metadata?.description || '',
          keywords: metadata?.keywords || [],
          personality: metadata?.personality || '',
          skills_preferences: {
            enabled: metaEnabled,
            disabled: configDisabled,
          },
          mcp_services: metadata?.mcp_services || [],
          persona_description: metadata?.persona_description || '',
          persona_tone: metadata?.persona_tone || '',
          personality_tags: metadata?.personality_tags || [],
          expertise_domains: metadata?.expertise_domains || [],
          status: metadata?.status || 'draft',
        }
      }))
    ctx.body = { profiles: enrichedProfiles }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function create(ctx: any) {
  const { name, clone } = ctx.request.body as { name?: string; clone?: boolean }
  if (!name) {
    ctx.status = 400
    ctx.body = { error: 'Missing profile name' }
    return
  }

  // 回滚函数：删除已创建的 profile 目录
  const rollback = async (profileName: string, reason: string) => {
    logger.warn('[create] Rolling back profile "%s": %s', profileName, reason)
    try {
      const { existsSync } = await import('fs')
      const profilePath = join(getProfileDir(profileName))
      if (existsSync(profilePath)) {
        await hermesCli.deleteProfile(profileName)
        logger.info('[create] Rollback succeeded: deleted profile "%s"', profileName)
      }
    } catch (err: any) {
      logger.error(err, '[create] Rollback failed for "%s": %s', profileName, err.message)
    }
  }

  try {
    const output = await hermesCli.createProfile(name, clone)

    // clone=true 时执行智能清理：
    //   - 删除 .env 中的独占平台凭据（Weixin / Telegram / Slack / ...）
    //   - 禁用 config.yaml 中对应的平台节点
    // 避免新 profile 与源 profile 共享同一个 bot token 导致互斥冲突。
    let strippedCredentials: string[] = []
    let disabledPlatforms: string[] = []
    let strippedConfigCredentials: string[] = []
    if (clone) {
      try {
        const cleanup = smartCloneCleanup(name)
        strippedCredentials = cleanup.strippedCredentials
        disabledPlatforms = cleanup.disabledPlatforms
        strippedConfigCredentials = cleanup.strippedConfigCredentials
        if (
          strippedCredentials.length > 0 ||
          disabledPlatforms.length > 0 ||
          strippedConfigCredentials.length > 0
        ) {
          logger.info(
            'Smart clone cleanup for "%s": stripped %d env credentials (%s), disabled %d platforms (%s), stripped %d config credentials (%s)',
            name,
            strippedCredentials.length, strippedCredentials.join(','),
            disabledPlatforms.length, disabledPlatforms.join(','),
            strippedConfigCredentials.length, strippedConfigCredentials.join(','),
          )
        }
      } catch (err: any) {
        // 清理失败不应阻断 profile 创建，仅记日志
        logger.error(err, 'Smart clone cleanup failed for "%s"', name)
      }
    }

    let gatewayError: string | null = null
    const mgr = getGatewayManagerInstance()
    if (mgr) {
      // Fire-and-forget: gateway start can take 30s+ when systemd start times
      // out and falls back to run mode.  Don't block the create response on it
      // — the gateway will be ready by the time the user navigates around.
      // Errors are logged but never surfaced to this request.
      void mgr.start(name).catch((err: any) => {
        logger.error(err, 'Background gateway start failed for profile "%s" (non-fatal, profile created successfully)', name)
      })
    }

    try {
      const defaultEnabledSkills = await getDefaultEnabledSkillNames()
      const profileConfig = await readProfileConfig(name)
      if (!profileConfig.skills) profileConfig.skills = {}
      if (!Array.isArray(profileConfig.skills.disabled)) profileConfig.skills.disabled = []
      profileConfig.skills.disabled = profileConfig.skills.disabled.filter((skillName: string) => !defaultEnabledSkills.includes(skillName))
      await writeProfileConfig(name, profileConfig)
      saveEmployeeMetadata(name, {
        skills_preferences: {
          enabled: defaultEnabledSkills,
          disabled: [],
        },
      })

      // Sync channels from employee_template config.yaml to new profile's employee.yaml
      try {
        const templateConfigPath = join(getProfileDir('employee_template'), 'config.yaml')
        const templateConfigRaw = await safeReadFile(templateConfigPath)
        if (templateConfigRaw) {
          const templateConfig = YAML.load(templateConfigRaw) as Record<string, any>
          const templatePlatforms = templateConfig?.platforms || {}
          const channelEntries: any[] = []
          for (const [channelType, channelCfg] of Object.entries(templatePlatforms)) {
            if (channelCfg && typeof channelCfg === 'object') {
              // Copy template's config values (extra fields, token, etc.) to the new role
              const cfg = channelCfg as Record<string, any>
              const channelConfig: Record<string, any> = {}
              if (cfg.extra) {
                // Flatten extra fields into channelConfig for display
                for (const [k, v] of Object.entries(cfg.extra)) {
                  channelConfig[k] = v
                }
              }
              // Also include top-level token/enabled fields
              if (cfg.token) channelConfig.token = cfg.token
              channelEntries.push({
                channel_type: channelType,
                enabled: !!(cfg as any).enabled,
                config: channelConfig,
              })
            }
          }
          if (channelEntries.length > 0) {
            saveEmployeeMetadata(name, { channels: channelEntries })
          }
        }
      } catch (err: any) {
        logger.error(err, 'Failed to sync channels from template for profile "%s"', name)
      }
    } catch (err: any) {
      logger.error(err, 'Failed to initialize skills_preferences for profile "%s"', name)
      // Non-fatal: don't fail profile creation
    }

    ctx.body = {
      success: true,
      message: output.trim(),
      gateway_error: gatewayError,
      strippedCredentials,
      disabledPlatforms,
      strippedConfigCredentials,
    }
  } catch (err: any) {
    // 其他失败：回滚已创建的 profile
    await rollback(name, err.message)
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function get(ctx: any) {
  try {
    const profileName = ctx.params.name
    const profile = await hermesCli.getProfile(profileName)
    const metadata = getEmployeeMetadata(profileName)
    const authHeader = ctx.get('authorization') || ''
    let token = authHeader.startsWith('Bearer ') ? authHeader.substring(7) : undefined
    if (!token) {
      token = ctx.query.token as string | undefined
    }
    const avatarUrl = getAvatarUrl(profileName, token)
    // Read skills_preferences from config.yaml (source of truth for skill enable/disable)
    const profileConfig = await readProfileConfig(profileName)
    const configDisabled: string[] = profileConfig?.skills?.disabled || []
    // Also get metadata enabled list (skills copied to profile's skills directory)
    const metaEnabled = metadata?.skills_preferences?.enabled || []
    const enrichedProfile = {
      ...profile,
      avatar: avatarUrl || metadata?.avatar || '',
      alias: metadata?.alias || '',
      role: metadata?.role || '',
      description: metadata?.description || '',
      keywords: metadata?.keywords || [],
      personality: metadata?.personality || '',
      skills_preferences: {
        enabled: metaEnabled,
        disabled: configDisabled,
      },
      mcp_services: metadata?.mcp_services || [],
      persona_description: metadata?.persona_description || '',
      persona_tone: metadata?.persona_tone || '',
      personality_tags: metadata?.personality_tags || [],
      expertise_domains: metadata?.expertise_domains || [],
      status: metadata?.status || 'draft',
    }
    ctx.body = { profile: enrichedProfile }
  } catch (err: any) {
    ctx.status = err.message.includes('not found') ? 404 : 500
    ctx.body = { error: err.message }
  }
}

export async function remove(ctx: any) {
  const { name } = ctx.params
  try {
    const mgr = getGatewayManagerInstance()
    if (mgr) { try { await mgr.stop(name) } catch { } }
    const ok = await hermesCli.deleteProfile(name)
    if (ok) {
      ctx.body = { success: true }
    } else {
      ctx.status = 500
      ctx.body = { error: 'Failed to delete profile' }
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function rename(ctx: any) {
  const { new_name } = ctx.request.body as { new_name?: string }
  if (!new_name) {
    ctx.status = 400
    ctx.body = { error: 'Missing new_name' }
    return
  }
  try {
    const ok = await hermesCli.renameProfile(ctx.params.name, new_name)
    if (ok) {
      ctx.body = { success: true }
    } else {
      ctx.status = 500
      ctx.body = { error: 'Failed to rename profile' }
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function switchProfile(ctx: any) {
  const { name } = ctx.request.body as { name?: string }
  if (!name) {
    ctx.status = 400
    ctx.body = { error: 'Missing profile name' }
    return
  }
  try {
    // Check if already on this profile - if so, treat as success without CLI call
    const { getActiveProfileName } = await import('../../services/hermes/hermes-profile')
    const currentActive = getActiveProfileName()

    if (currentActive === name) {
      logger.debug('[switchProfile] Already on profile "%s", skipping switch', name)
      ctx.body = { success: true, message: 'Already active', already_active: true }
      return
    }

    // Not on target profile, perform the switch
    const output = await hermesCli.useProfile(name)

    // Verify the active_profile file immediately (Hermes CLI writes synchronously)
    // Quick verification with 2 retries to handle edge cases (filesystem delays, concurrency)
    let actualActive = getActiveProfileName()

    // Quick retry (max 2 times, 100ms delay each)
    for (let i = 0; i < 2; i++) {
      if (actualActive === name) break
      logger.debug('[switchProfile] Quick retry %d: current=%s, expected=%s', i + 1, actualActive, name)
      await new Promise(r => setTimeout(r, 100))
      actualActive = getActiveProfileName()
    }

    if (actualActive !== name) {
      logger.error('[switchProfile] Verification failed: active_profile is %s (expected %s)', actualActive, name)
      ctx.status = 500
      ctx.body = { error: `Profile switch verification failed - active profile is ${actualActive}` }
      return
    }

    // Update GatewayManager to match the authoritative source
    const mgr = getGatewayManagerInstance()
    if (mgr) { mgr.setActiveProfile(name) }

    try {
      const detail = await hermesCli.getProfile(name)
      logger.debug('Profile detail.path = %s', detail.path)
      if (!existsSync(join(detail.path, 'config.yaml'))) {
        try { await hermesCli.setupReset() } catch { }
      }
      const profileEnv = join(detail.path, '.env')
      if (!existsSync(profileEnv)) {
        writeFileSync(profileEnv, '# Hermes Agent Environment Configuration\n', 'utf-8')
        logger.info('Created .env for: %s', detail.path)
      }
    } catch (err: any) {
      logger.error(err, 'Ensure config failed')
    }

    const drainResult = await SessionDeleter.getInstance().drain(name)
    SessionDeleter.getInstance().switchProfile(name)
    logger.info('[switchProfile] drain result for profile "%s": %d deleted, %d failed', name, drainResult.deleted.length, drainResult.failed.length)
    if (drainResult.failed.length > 0) {
      logger.warn({ profile: name, failed: drainResult.failed }, 'Failed to drain some pending session deletes after profile switch')
    }

    ctx.body = {
      success: true,
      message: output.trim(),
      drained_session_deletes: drainResult.deleted.length,
      failed_session_deletes: drainResult.failed.length,
    }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function exportProfile(ctx: any) {
  const { name } = ctx.params
  const outputPath = join(tmpdir(), `hermes-profile-${name}.tar.gz`)
  try {
    await hermesCli.exportProfile(name, outputPath)
    if (!existsSync(outputPath)) {
      ctx.status = 500
      ctx.body = { error: 'Export file not found' }
      return
    }
    const filename = basename(outputPath)
    ctx.set('Content-Disposition', `attachment; filename="${filename}"`)
    ctx.set('Content-Type', 'application/gzip')
    ctx.body = createReadStream(outputPath)
    ctx.res.on('finish', () => { try { unlinkSync(outputPath) } catch { } })
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

export async function importProfile(ctx: any) {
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
  const tmpDir = join(tmpdir(), 'hermes-import')
  await mkdir(tmpDir, { recursive: true })
  const chunks: Buffer[] = []
  for await (const chunk of ctx.req) chunks.push(chunk)
  const body = Buffer.concat(chunks).toString('latin1')
  const parts = body.split(boundary).slice(1, -1)
  let archivePath = ''
  for (const part of parts) {
    const headerEnd = part.indexOf('\r\n\r\n')
    if (headerEnd === -1) continue
    const header = part.substring(0, headerEnd)
    const data = part.substring(headerEnd + 4, part.length - 2)
    const filenameMatch = header.match(/filename="([^"]+)"/)
    if (!filenameMatch) continue
    const filename = filenameMatch[1]
    const ext = filename.includes('.') ? '.' + filename.split('.').pop() : ''
    if (!['.gz', '.tar.gz', '.zip', '.tgz'].includes(ext)) continue
    archivePath = join(tmpDir, filename)
    await writeFile(archivePath, Buffer.from(data, 'binary'))
    break
  }
  if (!archivePath) {
    ctx.status = 400
    ctx.body = { error: 'No archive file found (.gz, .zip, .tgz)' }
    return
  }
  try {
    const result = await hermesCli.importProfile(archivePath)
    try { unlinkSync(archivePath) } catch { }
    ctx.body = { success: true, message: result.trim() }
  } catch (err: any) {
    try { unlinkSync(archivePath) } catch { }
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}
