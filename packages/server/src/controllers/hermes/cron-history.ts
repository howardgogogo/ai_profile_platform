import type { Context } from 'koa'
import { readdir, stat, readFile } from 'fs/promises'
import { join } from 'path'
import { existsSync } from 'fs'
import { getHermesBase, getProfileDir, getAllProfileNames } from '../../services/hermes/hermes-profile'

const SYNTHETIC_RUN_FILE = '__scheduler_metadata__.md'

function cronOutputDir(profileDir: string): string {
  return join(profileDir, 'cron', 'output')
}

function cronJobsFile(profileDir: string): string {
  return join(profileDir, 'cron', 'jobs.json')
}

/**
 * 运行历史需覆盖所有角色：每个角色在自己的 `profiles/{name}/cron/` 下
 * 独立存放 jobs.json 与 output。_legacy 根目录 `~/.hermes/cron/` 视作
 * xiaoya 的历史布局。返回 [{name, dir}]，name 即该任务实际归属的角色
 * （运行历史的「AI员工」列据此展示，而不是当前激活 profile）。
 */
function getProfileSources(): Array<{ name: string; dir: string }> {
  const base = getHermesBase()
  const sources: Array<{ name: string; dir: string }> = []
  // 兼容旧的单 profile 布局：根目录 cron/ 归属 xiaoya
  if (existsSync(join(base, 'cron'))) {
    sources.push({ name: 'xiaoya', dir: base })
  }
  // 每个 profiles/{name}/ 独立角色
  for (const name of getAllProfileNames()) {
    const dir = getProfileDir(name)
    if (existsSync(join(dir, 'cron'))) sources.push({ name, dir })
  }
  return sources
}

export interface RunEntry {
  jobId: string
  fileName: string
  runTime: string
  size: number
  hasOutput?: boolean
  synthetic?: boolean
  runCount?: number
  status?: string | null
  error?: string | null
  // 任务元数据（从 jobs.json 关联填充，供运行历史表格展示，避免前端跨 profile 关联失败）
  jobName?: string | null
  profile?: string | null
  channel?: string | null
  // 推送状态：仅非本地渠道有值。'ok'=已推送，'error'=推送失败，null=无渠道/未知
  deliveryStatus?: 'ok' | 'error' | null
  deliveryError?: string | null
}

export interface RunDetail {
  jobId: string
  fileName: string
  runTime: string
  content: string
}

interface CronJobMetadata {
  id?: string
  job_id?: string
  name?: string
  last_run_at?: string | null
  last_status?: string | null
  last_error?: string | null
  last_delivery_error?: string | null
  deliver?: string | null
  run_count?: number | string | null
  no_agent?: boolean
  script?: string | null
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function getJobId(job: CronJobMetadata): string | null {
  return stringOrNull(job.job_id) || stringOrNull(job.id)
}

function isCronJobMetadata(value: unknown): value is CronJobMetadata {
  return Boolean(value && typeof value === 'object')
}

function normaliseJobsPayload(payload: unknown): CronJobMetadata[] {
  if (Array.isArray(payload)) return payload.filter(isCronJobMetadata)
  if (payload && typeof payload === 'object') {
    const maybeJobs = (payload as { jobs?: unknown }).jobs
    if (Array.isArray(maybeJobs)) return maybeJobs.filter(isCronJobMetadata)
  }
  return []
}

async function readCronJobsIn(profileDir: string): Promise<CronJobMetadata[]> {
  const jobsFile = cronJobsFile(profileDir)
  if (!existsSync(jobsFile)) return []

  try {
    const raw = await readFile(jobsFile, 'utf-8')
    return normaliseJobsPayload(JSON.parse(raw))
  } catch {
    return []
  }
}

function coerceRunCount(value: CronJobMetadata['run_count']): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function toDisplayTime(value: string): string {
  const isoLike = value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/)
  if (isoLike) return `${isoLike[1]} ${isoLike[2]}:${isoLike[3]}:${isoLike[4]}`

  const legacy = value.match(/^(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2}-\d{2})$/)
  if (legacy) return `${legacy[1]} ${legacy[2].replace(/-/g, ':')}`

  const parsed = Date.parse(value)
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().replace('T', ' ').slice(0, 19)
  }

  return value
}

function parseRunTimeFromFileName(fileName: string): string {
  const base = fileName.endsWith('.md') ? fileName.slice(0, -3) : fileName
  return toDisplayTime(base)
}

function syntheticRunEntry(job: CronJobMetadata): RunEntry | null {
  const jobId = getJobId(job)
  const lastRunAt = stringOrNull(job.last_run_at)
  if (!jobId || !lastRunAt) return null

  return {
    jobId,
    fileName: SYNTHETIC_RUN_FILE,
    runTime: toDisplayTime(lastRunAt),
    size: 0,
    hasOutput: false,
    synthetic: true,
    runCount: coerceRunCount(job.run_count),
    status: stringOrNull(job.last_status),
    error: stringOrNull(job.last_error),
  }
}

function hasRunForJobAtOrAfter(runs: RunEntry[], jobId: string, runTime: string): boolean {
  return runs.some(run => run.jobId === jobId && run.runTime >= runTime)
}

function inlineCode(value: unknown): string {
  const text = String(value)
  let longestBacktickRun = 0
  let currentBacktickRun = 0

  for (const char of text) {
    if (char === '`') {
      currentBacktickRun += 1
      if (currentBacktickRun > longestBacktickRun) longestBacktickRun = currentBacktickRun
    } else {
      currentBacktickRun = 0
    }
  }

  const delimiter = '`'.repeat(longestBacktickRun + 1)
  return `${delimiter} ${text} ${delimiter}`
}

function buildSyntheticContent(job: CronJobMetadata, runTime: string): string {
  const explanation = job.no_agent || stringOrNull(job.script)
    ? 'This is expected for script-only/no-agent watchdog jobs when the script exits successfully with empty stdout: Hermes treats the run as silent, so there is nothing to deliver and no output file to display.'
    : 'This can happen when a cron run updates scheduler metadata but does not produce a markdown output artifact to display.'

  const lines = [
    '# Scheduler run recorded',
    '',
    'Hermes recorded this cron job as having run, but no markdown output artifact was written for this job.',
    '',
    explanation,
    '',
    `- Job: ${inlineCode(job.name || getJobId(job) || 'unknown')}`,
    `- Last run: ${inlineCode(runTime)}`,
  ]

  const runCount = coerceRunCount(job.run_count)
  const lastStatus = stringOrNull(job.last_status)
  const lastError = stringOrNull(job.last_error)
  const script = stringOrNull(job.script)
  if (runCount !== undefined) lines.push(`- Recorded runs: ${inlineCode(runCount)}`)
  if (lastStatus) lines.push(`- Last status: ${inlineCode(lastStatus)}`)
  if (lastError) lines.push(`- Last error: ${inlineCode(lastError)}`)
  if (script) lines.push(`- Script: ${inlineCode(script)}`)
  if (job.no_agent) lines.push('- Mode: `no-agent/script-only`')

  return `${lines.join('\n')}\n`
}

/** List all run output files, optionally filtered by job ID */
export async function listRuns(ctx: Context) {
  const jobId = ctx.query.jobId as string | undefined

  try {
    const runs: RunEntry[] = []

    // 遍历所有角色的 cron 目录：运行历史的「AI员工」列取该任务实际归属的
    // 角色（目录对应的 profile），而不是当前激活 profile。
    for (const { name: profileName, dir: profileDir } of getProfileSources()) {
      const jobs = await readCronJobsIn(profileDir)
      const jobMetaById = new Map<string, { name: string | null; deliver: string | null; lastStatus: string | null; lastDeliveryError: string | null }>()
      for (const job of jobs) {
        const id = getJobId(job)
        if (id) jobMetaById.set(id, {
          name: stringOrNull(job.name),
          deliver: stringOrNull(job.deliver),
          lastStatus: stringOrNull(job.last_status),
          lastDeliveryError: stringOrNull(job.last_delivery_error),
        })
      }
      const metaFor = (id: string) => {
        const m = jobMetaById.get(id)
        const channel = m && m.deliver && m.deliver !== 'local' ? m.deliver : null
        // 推送状态仅对非本地渠道有意义。last_delivery_error 有值即推送失败；
        // 无值且 last_status=ok 视为已推送；其余（无渠道 / 状态未知）为 null。
        let deliveryStatus: 'ok' | 'error' | null = null
        if (channel) {
          if (m?.lastDeliveryError) deliveryStatus = 'error'
          else if (m?.lastStatus && /^(ok|success|succeeded|done)$/i.test(m.lastStatus)) deliveryStatus = 'ok'
        }
        return {
          jobName: m?.name ?? null,
          profile: profileName,
          channel,
          deliveryStatus,
          deliveryError: deliveryStatus === 'error' ? m?.lastDeliveryError ?? null : null,
        }
      }

      // 本角色的运行记录单独收集，供 synthetic 去重判断使用（避免跨角色
      // 同 jobId 误抑制）。
      const sourceRuns: RunEntry[] = []
      const cronOutput = cronOutputDir(profileDir)
      if (existsSync(cronOutput)) {
        const dirs = await readdir(cronOutput)
        const targetDirs = jobId ? dirs.filter(d => d === jobId) : dirs

        for (const dir of targetDirs) {
          const dirPath = join(cronOutput, dir)
          try {
            const dirStat = await stat(dirPath)
            if (!dirStat.isDirectory()) continue

            const files = await readdir(dirPath)
            // Sort by filename descending (newest first, since filenames are timestamps)
            const sorted = files.sort().reverse()

            for (const file of sorted) {
              if (!file.endsWith('.md')) continue
              const filePath = join(dirPath, file)
              try {
                const fileStat = await stat(filePath)

                sourceRuns.push({
                  jobId: dir,
                  fileName: file,
                  runTime: parseRunTimeFromFileName(file),
                  size: fileStat.size,
                  hasOutput: true,
                  ...metaFor(dir),
                })
              } catch { /* skip unreadable files */ }
            }
          } catch { /* skip unreadable dirs */ }
        }
      }

      const targetJobs = jobId ? jobs.filter(job => getJobId(job) === jobId) : jobs
      for (const job of targetJobs) {
        const id = getJobId(job)
        if (!id) continue
        const synthetic = syntheticRunEntry(job)
        if (synthetic && !hasRunForJobAtOrAfter(sourceRuns, id, synthetic.runTime)) {
          sourceRuns.push({ ...synthetic, ...metaFor(id) })
        }
      }

      runs.push(...sourceRuns)
    }

    // Sort all runs by runTime descending
    runs.sort((a, b) => b.runTime.localeCompare(a.runTime))

    ctx.body = { runs }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err.message }
  }
}

/** Read a specific run output file */
export async function readRun(ctx: Context) {
  const { jobId, fileName } = ctx.params

  if (!jobId || !fileName) {
    ctx.status = 400
    ctx.body = { error: 'jobId and fileName are required' }
    return
  }

  // Prevent path traversal
  if (jobId.includes('..') || fileName.includes('..') || jobId.includes('/') || fileName.includes('/')) {
    ctx.status = 400
    ctx.body = { error: 'Invalid path' }
    return
  }

  if (fileName === SYNTHETIC_RUN_FILE) {
    // 跨角色查找该 job 的元数据（synthetic 记录可能来自任一 profile）
    for (const { dir: profileDir } of getProfileSources()) {
      const jobs = await readCronJobsIn(profileDir)
      const job = jobs.find(candidate => getJobId(candidate) === jobId)
      const synthetic = job ? syntheticRunEntry(job) : null
      if (job && synthetic) {
        ctx.body = {
          jobId,
          fileName,
          runTime: synthetic.runTime,
          content: buildSyntheticContent(job, synthetic.runTime),
        } satisfies RunDetail
        return
      }
    }
    ctx.status = 404
    ctx.body = { error: 'Run output not found' }
    return
  }

  // 跨角色查找输出文件（运行记录可能落在任一 profile 的 cron/output 下）
  for (const { dir: profileDir } of getProfileSources()) {
    const filePath = join(cronOutputDir(profileDir), jobId, fileName)
    if (!existsSync(filePath)) continue
    try {
      const content = await readFile(filePath, 'utf-8')
      const runTime = parseRunTimeFromFileName(fileName)
      ctx.body = { jobId, fileName, runTime, content } satisfies RunDetail
      return
    } catch (err: any) {
      ctx.status = 500
      ctx.body = { error: err.message }
      return
    }
  }

  ctx.status = 404
  ctx.body = { error: 'Run output not found' }
}
