import { useState, useEffect, useCallback, useRef, Fragment } from 'react'
import { Plus, Trash2, Play, Pause, RefreshCw, Loader2, AlertCircle, Clock, X, Search, ChevronDown, ChevronUp, Pencil } from 'lucide-react'
import type { CronJob, AIEmployee, RunEntry } from '../lib/api'
import { listCronJobs, createCronJob, deleteCronJob, toggleCronJob, runCronJob, listEmployees, listGateways, listCronRuns, readCronRun, getCronJob, updateCronJob, getEmployeeChannels } from '../lib/api'
import MarkdownContent from '../components/MarkdownContent'

export default function CronJobs() {
  const [jobs, setJobs] = useState<CronJob[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<CronJob | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [runningId, setRunningId] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [employees, setEmployees] = useState<AIEmployee[]>([])
  const [selectedRole, setSelectedRole] = useState<string>('')
  const [runHistory, setRunHistory] = useState<RunEntry[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [expandedRuns, setExpandedRuns] = useState<Record<string, string>>({})
  const [loadingRuns, setLoadingRuns] = useState<Record<string, boolean>>({})
  const [editTarget, setEditTarget] = useState<CronJob | null>(null)

  const fetchJobs = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true)
    setError('')
    try {
      const { gateways } = await listGateways()
      const runningGateways = gateways.filter((g: any) => g.running)

      // Fetch jobs from all running gateways in parallel
      const results = await Promise.allSettled(
        runningGateways.map(async (gw: any) => {
          const jobs = await listCronJobs(true, gw.profile)
          return jobs.map((j: any) => ({ ...j, profile: gw.profile }))
        })
      )

      // Aggregate successful results
      const allJobs: CronJob[] = []
      for (const result of results) {
        if (result.status === 'fulfilled') {
          allJobs.push(...result.value)
        }
      }
      setJobs(allJobs)
    } catch (err: any) {
      setError(err?.message || '获取定时任务失败')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { fetchJobs(true) }, [fetchJobs])

  // Fetch employees for role filter
  useEffect(() => {
    listEmployees().then(data => {
      setEmployees(data.employees)
    }).catch(() => {})
  }, [])

  // Filter jobs by selected role (profile name)
  const filteredJobs = selectedRole
    ? jobs.filter(j => j.profile === selectedRole)
    : jobs

  // 运行历史按 jobId 关联任务元数据（任务名 / AI员工 / 渠道）
  const jobsById: Record<string, CronJob> = {}
  jobs.forEach(j => { jobsById[j.id] = j })

  // 执行状态文案 + 配色。run.status 仅最近一次运行有值；产出 .md 输出的运行视为成功。
  function runStatusLabel(run: RunEntry): { text: string; cls: string } | null {
    const status = run.status
    if (status) {
      if (/^(success|ok|succeeded|done)$/i.test(status)) return { text: '成功', cls: 'text-success bg-success-bg' }
      if (/^(error|failed|failure)$/i.test(status)) return { text: '失败', cls: 'text-error bg-error-bg' }
      return { text: status, cls: 'text-text-secondary bg-bg-tertiary' }
    }
    if (run.hasOutput) return { text: '成功', cls: 'text-success bg-success-bg' }
    return null
  }

  const handleRefresh = () => { setRefreshing(true); fetchJobs() }

  const handleToggle = async (job: CronJob) => {
    setTogglingId(job.id)
    try {
      const updated = await toggleCronJob(job.id, !job.enabled, job.profile)
      setJobs(prev => prev.map(j => j.id === job.id ? { ...j, ...updated } : j))
    } catch (err: any) {
      setError(err?.message || '切换状态失败')
    } finally {
      setTogglingId(null)
    }
  }

  const handleRun = async (job: CronJob) => {
    setRunningId(job.id)
    try {
      await runCronJob(job.id, job.profile)
      await fetchJobs()
    } catch (err: any) {
      setError(err?.message || '执行失败')
    } finally {
      setRunningId(null)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteCronJob(deleteTarget.id, deleteTarget.profile)
      setJobs(prev => prev.filter(j => j.id !== deleteTarget.id))
      setDeleteTarget(null)
    } catch (err: any) {
      setError(err?.message || '删除失败')
    } finally {
      setDeleting(false)
    }
  }

  const handleCreated = (job: CronJob) => {
    setJobs(prev => [...prev, job])
    setShowCreate(false)
  }

  const handleEdited = (updated: CronJob) => {
    setJobs(prev => prev.map(j => j.id === updated.id ? updated : j))
    setEditTarget(null)
  }

  // Fetch run history when footer panel is opened
  useEffect(() => {
    if (historyOpen) {
      setHistoryLoading(true)
      listCronRuns()
        .then(setRunHistory)
        .catch(() => setRunHistory([]))
        .finally(() => setHistoryLoading(false))
    }
  }, [historyOpen])

  const handleExpandRun = async (run: RunEntry) => {
    const key = `${run.jobId}/${run.fileName}`
    if (loadingRuns[key]) return

    if (expandedRuns[key]) {
      // Collapse: remove from expanded state
      setExpandedRuns(prev => {
        const next = { ...prev }
        delete next[key]
        return next
      })
      return
    }

    setLoadingRuns(prev => ({ ...prev, [key]: true }))
    try {
      const detail = await readCronRun(run.jobId, run.fileName)
      setExpandedRuns(prev => ({ ...prev, [key]: detail.content }))
    } catch {
      setExpandedRuns(prev => ({ ...prev, [key]: '[Error loading content]' }))
    } finally {
      setLoadingRuns(prev => ({ ...prev, [key]: false }))
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={28} className="animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div className="p-8 flex flex-col h-[calc(100vh-32px)]">
      {/* Header */}
      <div className="mb-10 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">定时任务</h1>
          <p className="mt-2 text-sm text-text-tertiary">管理 Agent 的定时执行任务</p>
        </div>
        <div className="flex items-start gap-3">
          {employees.length > 0 && (
            <RoleSelect employees={employees} value={selectedRole} onChange={setSelectedRole} showAll />
          )}
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center justify-center gap-2 rounded-xl bg-bg-secondary px-4 py-2.5 text-sm text-text-secondary hover:text-primary hover:border-primary/30 border border-border-subtle shadow-md hover:shadow-lg hover:shadow-primary/10 transition-all whitespace-nowrap"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            <span>刷新</span>
          </button>
          <button
            onClick={() => setShowCreate(true)}
            className="flex items-center justify-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all whitespace-nowrap"
          >
            <Plus size={16} />
            <span>新建任务</span>
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-6 rounded-xl bg-error-bg p-4 text-sm text-error flex items-center gap-3 border border-error/20">
          <AlertCircle size={16} />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError('')} className="text-error hover:text-error/80"><X size={16} /></button>
        </div>
      )}

      {/* Content Area */}
      <div className="flex-1 bg-glass backdrop-blur-xl rounded-2xl border border-border-highlight shadow-[0_8px_32px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] p-6 pb-[228px]">
        {/* Empty State */}
        {filteredJobs.length === 0 ? (
          <div className="rounded-2xl border border-border-subtle bg-transparent px-4 py-16 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-bg-tertiary mx-auto mb-4">
              <Clock size={32} className="text-text-tertiary" />
            </div>
            <p className="text-sm text-text-tertiary mb-4">暂无定时任务</p>
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all"
            >
              <Plus size={16} />
              创建第一个定时任务
            </button>
          </div>
        ) : (
          /* Jobs List - Card Layout */
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {filteredJobs.map(job => (
            <div key={job.id} className="rounded-2xl border border-border-subtle bg-bg-secondary p-6 shadow-[0_4px_16px_rgba(20,10,5,0.08)] hover:border-primary/30 hover:shadow-[0_8px_32px_rgba(249,115,22,0.15)] transition-all">
              {/* Header */}
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${job.enabled ? 'bg-primary/20' : 'bg-bg-tertiary'}`}>
                    <Clock size={20} className={job.enabled ? 'text-primary' : 'text-text-tertiary'} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-text-primary">{job.name || '未命名'}</h3>
                      {!job.enabled && (
                        <span className="rounded-lg bg-bg-tertiary px-2 py-0.5 text-[10px] font-medium text-text-tertiary">
                          已禁用
                        </span>
                      )}
                      {job.last_status === 'error' && (
                        <span className="rounded-lg bg-error-bg px-2 py-0.5 text-[10px] font-medium text-error">
                          错误
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-text-tertiary mt-1">
                      {job.channel ? `${getChannelIcon(job.channel)} ${getChannelName(job.channel)}` : '本地'}
                    </p>
                  </div>
                </div>
                {job.profile && (
                  <span className="h-12 rounded-lg bg-primary/10 px-2.5 text-xs font-medium text-primary flex items-center">
                    {job.profile}
                  </span>
                )}
              </div>

              {/* Schedule Info */}
              <div className="rounded-xl bg-bg-tertiary p-4 mb-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-tertiary">调度方式</span>
                  <span className="text-text-primary font-medium">{job.schedule_display || job.schedule_expr || formatEveryMs(job.schedule_every_ms)}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-tertiary">上次执行</span>
                  <span className="text-text-primary">{job.last_run_at_ms ? formatTime(job.last_run_at_ms) : '-'}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-tertiary">下次执行</span>
                  <span className="text-text-primary">{job.next_run_at_ms ? formatTime(job.next_run_at_ms) : '-'}</span>
                </div>
              </div>

              {/* Last Error */}
              {job.last_error && (
                <div className="rounded-xl bg-error-bg border border-error/20 p-3 mb-4">
                  <p className="text-[11px] text-error">{job.last_error}</p>
                </div>
              )}

              {/* Actions */}
              <div className="flex items-center justify-between gap-2 pt-4 border-t border-border-subtle">
                <button
                  onClick={() => setEditTarget(job)}
                  className="flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium bg-primary/10 text-primary hover:bg-primary/20 transition-all"
                >
                  <Pencil size={14} /> 编辑
                </button>
                <button
                  onClick={() => handleToggle(job)}
                  disabled={togglingId === job.id}
                  className={`flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium transition-all disabled:opacity-50 ${
                    job.enabled
                      ? 'bg-warning-bg text-warning hover:bg-warning/20'
                      : 'bg-success-bg text-success hover:bg-success/20'
                  }`}
                >
                  {togglingId === job.id ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : job.enabled ? (
                    <><Pause size={14} /> 暂停</>
                  ) : (
                    <><Play size={14} /> 执行</>
                  )}
                </button>
                <button
                  onClick={() => setDeleteTarget(job)}
                  className="flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium text-text-tertiary hover:bg-error-bg hover:text-error transition-all"
                >
                  <Trash2 size={14} /> 删除
                </button>
              </div>
            </div>
          ))}
          </div>
        )}
      </div>

      {/* Footer - Collapse Panel */}
      <div className={`flex-none mt-6 rounded-2xl border border-border-subtle bg-bg-secondary overflow-hidden transition-all duration-300 ${historyOpen ? 'h-[calc(100vh-32px)]' : 'h-16'}`}>
        <div className="flex items-center justify-between px-6 py-4">
          <span className="text-base font-bold text-text-primary">运行历史</span>
          <button
            onClick={() => setHistoryOpen(!historyOpen)}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-bold text-primary bg-[#FFF1E9] hover:opacity-80 transition-all"
          >
            <span>{historyOpen ? '收起' : '展开'}</span>
            {historyOpen ? (
              <ChevronUp size={16} className="text-primary" />
            ) : (
              <ChevronDown size={16} className="text-primary" />
            )}
          </button>
        </div>
        {historyOpen && (
          <div className="px-6 py-4 border-t border-border-subtle overflow-y-auto" style={{ maxHeight: 'calc(100vh - 200px)' }}>
            {historyLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 size={24} className="animate-spin text-primary" />
              </div>
            ) : runHistory.length === 0 ? (
              <p className="text-sm text-text-tertiary text-center">暂无运行记录</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-bg-tertiary text-text-secondary">
                      <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">任务名称</th>
                      <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">AI员工</th>
                      <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">渠道</th>
                      <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">执行时间</th>
                      <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">执行状态</th>
                      <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">推送状态</th>
                      <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">耗时</th>
                      <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runHistory.map(run => {
                      const key = `${run.jobId}/${run.fileName}`
                      const job = jobsById[run.jobId]
                      // 优先用后端返回的任务元数据；关联不到再回退前端 jobs 状态
                      const jobName = run.jobName || job?.name || run.jobId
                      const profile = run.profile || job?.profile || ''
                      const channel = run.channel ?? job?.channel ?? null
                      const isExpanded = !!expandedRuns[key]
                      const isLoading = loadingRuns[key]
                      const status = runStatusLabel(run)
                      return (
                        <Fragment key={key}>
                          <tr className="border-t border-border-subtle hover:bg-bg-tertiary/50 transition-colors">
                            <td className="px-3 py-2.5 text-text-primary font-medium align-top">
                              <div className="max-w-[180px] truncate" title={jobName}>{jobName}</div>
                            </td>
                            <td className="px-3 py-2.5 text-text-secondary align-top whitespace-nowrap">{profile || '-'}</td>
                            <td className="px-3 py-2.5 text-text-secondary align-top whitespace-nowrap">
                              {channel ? `${getChannelIcon(channel)} ${getChannelName(channel)}` : '本地'}
                            </td>
                            <td className="px-3 py-2.5 text-text-secondary align-top whitespace-nowrap">{run.runTime}</td>
                            <td className="px-3 py-2.5 align-top whitespace-nowrap">
                              {status ? (
                                <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${status.cls}`}>{status.text}</span>
                              ) : (
                                <span className="text-text-tertiary">-</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 align-top whitespace-nowrap">
                              {channel ? (
                                run.deliveryStatus === 'error' ? (
                                  <span
                                    className="inline-block rounded-md px-2 py-0.5 text-xs font-medium text-error bg-error-bg cursor-help"
                                    title={run.deliveryError || '推送失败'}
                                  >
                                    推送失败
                                  </span>
                                ) : run.deliveryStatus === 'ok' ? (
                                  <span className="inline-block rounded-md px-2 py-0.5 text-xs font-medium text-success bg-success-bg">已推送</span>
                                ) : (
                                  <span className="text-text-tertiary">-</span>
                                )
                              ) : (
                                <span className="text-text-tertiary">-</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-text-tertiary align-top whitespace-nowrap">-</td>
                            <td className="px-3 py-2.5 align-top whitespace-nowrap">
                              <button
                                onClick={() => handleExpandRun(run)}
                                className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-primary bg-primary/10 hover:bg-primary/20 transition-all"
                              >
                                {isLoading ? (
                                  <Loader2 size={13} className="animate-spin" />
                                ) : (
                                  <ChevronDown size={13} className={`transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                                )}
                                {isExpanded ? '收起' : '展开'}
                              </button>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr>
                              <td colSpan={8} className="px-4 py-3 bg-bg-tertiary border-t border-border-subtle">
                                <MarkdownContent content={expandedRuns[key]} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create modal */}
      {showCreate && (
        <CreateCronModal onCreated={handleCreated} onClose={() => setShowCreate(false)} />
      )}

      {/* Edit modal */}
      {editTarget && (
        <EditCronModal job={editTarget} onEdited={handleEdited} onClose={() => setEditTarget(null)} />
      )}

      {/* Delete confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl max-w-sm w-full mx-4">
            <h3 className="text-base font-semibold text-text-primary mb-2">提示</h3>
            <p className="text-sm text-text-tertiary mb-4">
              确定要删除定时任务 <span className="font-medium text-text-primary">{deleteTarget.name || deleteTarget.id}</span>？
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteTarget(null)}
                className="flex-1 rounded-xl bg-bg-tertiary px-4 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-all"
              >
                取消
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2.5 text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all disabled:opacity-50"
              >
                {deleting ? <Loader2 size={14} className="animate-spin" /> : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// --- Create Modal ---

type ScheduleType = 'every' | 'cron' | 'once'

function CreateCronModal({ onCreated, onClose }: { onCreated: (job: CronJob) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [scheduleType, setScheduleType] = useState<ScheduleType>('every')
  const [everySeconds, setEverySeconds] = useState('3600')
  const [cronExpr, setCronExpr] = useState('')
  const [atIso, setAtIso] = useState('')
  const [deliver, setDeliver] = useState(false)
  const [channel, setChannel] = useState('')
  const [to, setTo] = useState('')
  const [selectedRole, setSelectedRole] = useState('')
  const [employees, setEmployees] = useState<AIEmployee[]>([])
  const [availableChannels, setAvailableChannels] = useState<{ id: string; name: string; icon: string }[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    listEmployees().then(data => {
      setEmployees(data.employees)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    if (selectedRole) {
      getEmployeeChannels(selectedRole).then(data => {
        const enabledChannels = data.channels.filter((ch: any) => ch.enabled)
        setAvailableChannels(enabledChannels.map((ch: any) => ({ id: ch.channel_type, name: getChannelName(ch.channel_type), icon: getChannelIcon(ch.channel_type) })))
        setChannel('')
      }).catch(() => setAvailableChannels([]))
    } else {
      setAvailableChannels([])
    }
  }, [selectedRole])

  const handleSubmit = async () => {
    if (!name.trim()) { setError('请输入任务名称'); return }
    if (!message.trim()) { setError('请输入任务消息'); return }

    setSaving(true)
    setError('')
    try {
      const params: Parameters<typeof createCronJob>[0] = { name: name.trim(), message: message.trim() }

      if (scheduleType === 'every') {
        const secs = parseInt(everySeconds, 10)
        if (!secs || secs < 1) { setError('间隔秒数必须大于 0'); setSaving(false); return }
        params.every_seconds = secs
      } else if (scheduleType === 'cron') {
        if (!cronExpr.trim()) { setError('请输入 Cron 表达式'); setSaving(false); return }
        params.cron_expr = cronExpr.trim()
      } else {
        if (!atIso.trim()) { setError('请选择执行时间'); setSaving(false); return }
        params.at_iso = new Date(atIso).toISOString()
      }

      if (deliver) {
        params.deliver = true
        if (channel.trim()) params.channel = channel.trim()
        if (to.trim()) params.to = to.trim()
      }

      if (selectedRole) params.profile = selectedRole

      const job = await createCronJob(params)
      onCreated(job)
    } catch (err: any) {
      setError(err?.message || '创建失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="rounded-2xl bg-bg-secondary border border-border-medium max-w-lg w-full mx-4 shadow-2xl max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle shrink-0">
          <h3 className="text-base font-semibold text-text-primary">新建定时任务</h3>
          <button onClick={onClose} className="rounded-xl p-2 text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {error && (
            <div className="rounded-xl bg-error-bg p-3 text-sm text-error flex items-center gap-2 border border-error/20">
              <AlertCircle size={14} />
              {error}
            </div>
          )}

          <div className="relative">
            <label className="block text-xs font-medium text-text-tertiary mb-1.5">执行角色 <span className="text-red-500">*</span></label>
            <RoleSelect employees={employees} value={selectedRole} onChange={setSelectedRole} />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-tertiary mb-1.5">任务名称 <span className="text-red-500">*</span></label>
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="例：每日报告"
              className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-tertiary mb-1.5">任务消息 <span className="text-red-500">*</span></label>
            <textarea
              value={message}
              onChange={e => setMessage(e.target.value)}
              rows={3}
              placeholder="Agent 将收到的消息内容..."
              className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-tertiary mb-2">调度方式</label>
            <div className="flex gap-2">
              {([['every', '固定间隔'], ['cron', 'Cron 表达式'], ['once', '单次执行']] as const).map(([type, label]) => (
                <button
                  key={type}
                  onClick={() => setScheduleType(type as ScheduleType)}
                  className={`rounded-xl px-4 py-2 text-sm font-medium transition-all ${
                    scheduleType === type
                      ? 'gradient-primary text-white shadow-md'
                      : 'bg-bg-tertiary text-text-secondary hover:text-text-primary border border-border-subtle'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {scheduleType === 'every' && (
            <div>
              <label className="block text-xs font-medium text-text-tertiary mb-1.5">间隔（秒）</label>
              <input
                type="number"
                value={everySeconds}
                onChange={e => setEverySeconds(e.target.value)}
                min={1}
                placeholder="3600"
                className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary"
              />
              <p className="mt-1 text-xs text-text-tertiary">{formatEveryMs(parseInt(everySeconds, 10) * 1000 || null)}</p>
            </div>
          )}

          {scheduleType === 'cron' && (
            <div>
              <label className="block text-xs font-medium text-text-tertiary mb-1.5">Cron 表达式</label>
              <input
                type="text"
                value={cronExpr}
                onChange={e => setCronExpr(e.target.value)}
                placeholder="0 9 * * *"
                className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary font-mono outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary"
              />
              <p className="mt-1 text-xs text-text-tertiary">格式：分 时 日 月 周（例：0 9 * * * 表示每天 9:00）</p>
            </div>
          )}

          {scheduleType === 'once' && (
            <div>
              <label className="block text-xs font-medium text-text-tertiary mb-1.5">执行时间</label>
              <input
                type="datetime-local"
                value={atIso}
                onChange={e => setAtIso(e.target.value)}
                className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="flex justify-end gap-3 px-6 py-4 border-t border-border-subtle shrink-0">
          <button onClick={onClose} className="rounded-xl bg-bg-tertiary px-5 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-all">
            取消
          </button>
          <button
            onClick={handleSubmit}
            disabled={saving}
            className="flex items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all disabled:opacity-50"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            创建
          </button>
        </div>
      </div>
    </div>
  )
}

// --- Edit Modal ---

function EditCronModal({ job, onEdited, onClose }: { job: CronJob; onEdited: (job: CronJob) => void; onClose: () => void }) {
  const [name, setName] = useState(job.name || '')
  const [message, setMessage] = useState('')
  const [scheduleType, setScheduleType] = useState<ScheduleType>(job.schedule_expr ? 'cron' : 'every')
  const [everySeconds, setEverySeconds] = useState(job.schedule_every_ms ? String(job.schedule_every_ms / 1000) : '3600')
  const [cronExpr, setCronExpr] = useState(job.schedule_expr || '')
  const [atIso, setAtIso] = useState('')
  const [deliver, setDeliver] = useState(!!job.deliver)
  const [channel, setChannel] = useState(job.channel || '')
  const [to, setTo] = useState(job.to || '')
  const [selectedRole, setSelectedRole] = useState(job.profile || '')
  const [employees, setEmployees] = useState<AIEmployee[]>([])
  const [availableChannels, setAvailableChannels] = useState<{ id: string; name: string; icon: string }[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    listEmployees().then(data => {
      setEmployees(data.employees)
    }).catch(() => {})
    // Fetch full job details to get message (may fail if upstream is unavailable)
    getCronJob(job.id, job.profile).then(fullJob => {
      setName(fullJob.name || job.name || '')
      setMessage(fullJob.message || job.message || '')
      setScheduleType(fullJob.schedule_expr ? 'cron' : fullJob.schedule_every_ms ? 'every' : 'every')
      setEverySeconds(fullJob.schedule_every_ms ? String(fullJob.schedule_every_ms / 1000) : '3600')
      setCronExpr(fullJob.schedule_expr || '')
      setDeliver(!!fullJob.deliver)
      setChannel(fullJob.channel || job.channel || '')
      setTo(fullJob.to || job.to || '')
      setSelectedRole(fullJob.profile || job.profile || '')
    }).catch(() => {
      // Use job props directly when API fails
      setMessage(job.message || '')
      setScheduleType(job.schedule_expr ? 'cron' : job.schedule_every_ms ? 'every' : 'every')
      setEverySeconds(job.schedule_every_ms ? String(job.schedule_every_ms / 1000) : '3600')
      setCronExpr(job.schedule_expr || '')
      setDeliver(!!job.deliver)
      setChannel(job.channel || '')
      setTo(job.to || '')
      setSelectedRole(job.profile || '')
    })
  }, [])

  useEffect(() => {
    if (selectedRole) {
      getEmployeeChannels(selectedRole).then(data => {
        const enabledChannels = data.channels.filter((ch: any) => ch.enabled)
        setAvailableChannels(enabledChannels.map((ch: any) => ({ id: ch.channel_type, name: getChannelName(ch.channel_type), icon: getChannelIcon(ch.channel_type) })))
        if (!availableChannels.find(ch => ch.id === channel)) {
          setChannel('')
        }
      }).catch(() => setAvailableChannels([]))
    } else {
      setAvailableChannels([])
    }
  }, [selectedRole])

  const handleSubmit = async () => {
    if (!name.trim()) { setError('请输入任务名称'); return }
    if (!message.trim()) { setError('请输入任务消息'); return }

    setSaving(true)
    setError('')
    try {
      const params: Parameters<typeof updateCronJob>[1] = { name: name.trim(), message: message.trim() }

      if (scheduleType === 'every') {
        const secs = parseInt(everySeconds, 10)
        if (!secs || secs < 1) { setError('间隔秒数必须大于 0'); setSaving(false); return }
        params.every_seconds = secs
      } else if (scheduleType === 'cron') {
        if (!cronExpr.trim()) { setError('请输入 Cron 表达式'); setSaving(false); return }
        params.cron_expr = cronExpr.trim()
      } else {
        if (!atIso.trim()) { setError('请选择执行时间'); setSaving(false); return }
        params.at_iso = new Date(atIso).toISOString()
      }

      if (deliver) {
        params.deliver = true
        if (channel.trim()) params.channel = channel.trim()
        if (to.trim()) params.to = to.trim()
      }

      if (selectedRole) params.profile = selectedRole

      const updated = await updateCronJob(job.id, params)
      onEdited(updated)
    } catch (err: any) {
      setError(err?.message || '更新失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="rounded-2xl bg-bg-secondary border border-border-medium max-w-lg w-full mx-4 shadow-2xl max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle shrink-0">
          <h3 className="text-base font-semibold text-text-primary">编辑定时任务</h3>
          <button onClick={onClose} className="rounded-xl p-2 text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {error && (
            <div className="rounded-xl bg-error-bg p-3 text-sm text-error flex items-center gap-2 border border-error/20">
              <AlertCircle size={14} />
              {error}
            </div>
          )}

          <div className="relative">
            <label className="block text-xs font-medium text-text-tertiary mb-1.5">执行角色 <span className="text-red-500">*</span></label>
            <RoleSelect employees={employees} value={selectedRole} onChange={setSelectedRole} />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-tertiary mb-1.5">任务名称 <span className="text-red-500">*</span></label>
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="例：每日报告"
              className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-tertiary mb-1.5">任务消息 <span className="text-red-500">*</span></label>
            <textarea
              value={message}
              onChange={e => setMessage(e.target.value)}
              rows={3}
              placeholder="Agent 将收到的消息内容..."
              className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-text-tertiary mb-2">调度方式</label>
            <div className="flex gap-2">
              {([['every', '固定间隔'], ['cron', 'Cron 表达式'], ['once', '单次执行']] as const).map(([type, label]) => (
                <button
                  key={type}
                  onClick={() => setScheduleType(type as ScheduleType)}
                  className={`rounded-xl px-4 py-2 text-sm font-medium transition-all ${
                    scheduleType === type
                      ? 'gradient-primary text-white shadow-md'
                      : 'bg-bg-tertiary text-text-secondary hover:text-text-primary border border-border-subtle'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {scheduleType === 'every' && (
            <div>
              <label className="block text-xs font-medium text-text-tertiary mb-1.5">间隔（秒）</label>
              <input
                type="number"
                value={everySeconds}
                onChange={e => setEverySeconds(e.target.value)}
                min={1}
                placeholder="3600"
                className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary"
              />
              <p className="mt-1 text-xs text-text-tertiary">{formatEveryMs(parseInt(everySeconds, 10) * 1000 || null)}</p>
            </div>
          )}

          {scheduleType === 'cron' && (
            <div>
              <label className="block text-xs font-medium text-text-tertiary mb-1.5">Cron 表达式</label>
              <input
                type="text"
                value={cronExpr}
                onChange={e => setCronExpr(e.target.value)}
                placeholder="0 9 * * *"
                className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary font-mono outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary"
              />
              <p className="mt-1 text-xs text-text-tertiary">格式：分 时 日 月 周（例：0 9 * * * 表示每天 9:00）</p>
            </div>
          )}

          {scheduleType === 'once' && (
            <div>
              <label className="block text-xs font-medium text-text-tertiary mb-1.5">执行时间</label>
              <input
                type="datetime-local"
                value={atIso}
                onChange={e => setAtIso(e.target.value)}
                className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          )}

          <div className="border-t border-border-subtle pt-4">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={deliver}
                onChange={e => setDeliver(e.target.checked)}
                className="rounded border-border-subtle text-primary focus:ring-primary/20"
              />
              <span className="text-sm text-text-secondary">发送到渠道</span>
            </label>
            <p className="mt-1 text-xs text-text-tertiary">勾选后，Agent 的回复将发送到指定渠道</p>
          </div>

          {deliver && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">渠道</label>
                <ChannelSelect value={channel} onChange={setChannel} channels={availableChannels} disabled={!selectedRole} />
              </div>
              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">发送目标</label>
                <input
                  type="text"
                  value={to}
                  onChange={e => setTo(e.target.value)}
                  placeholder="用户 ID 或群组 ID"
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-3 px-6 py-4 border-t border-border-subtle shrink-0">
          <button onClick={onClose} className="rounded-xl bg-bg-tertiary px-5 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-all">
            取消
          </button>
          <button
            onClick={handleSubmit}
            disabled={saving}
            className="flex items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all disabled:opacity-50"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            保存
          </button>
        </div>
      </div>
    </div>
  )
}

// --- Role Select ---

function RoleSelect({ employees, value, onChange, showAll }: { employees: AIEmployee[]; value: string; onChange: (id: string) => void; showAll?: boolean }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const selectedEmp = employees.find(emp => emp.id === value)

  const filtered = employees.filter(emp =>
    (emp.name || emp.alias || '').toLowerCase().includes(search.toLowerCase())
  )

  useEffect(() => {
    if (open && inputRef.current) inputRef.current.focus()
  }, [open])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setSearch('')
      }
    }
    if (open) document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => { setOpen(!open); if (!open) setSearch('') }}
        className="w-full flex items-center gap-2 rounded-xl bg-bg-secondary border border-border-subtle px-4 py-2.5 text-sm text-text-secondary hover:text-primary hover:border-primary/30 shadow-md hover:shadow-lg hover:shadow-primary/10 transition-all"
      >
        <span className={`flex-1 text-left truncate ${selectedEmp ? 'text-text-primary' : 'text-text-tertiary'}`}>
          {showAll && value === '' ? '全部角色' : (selectedEmp ? `${selectedEmp.name || selectedEmp.alias}${selectedEmp.role ? ' · ' + selectedEmp.role : ''}` : (value || '选择角色'))}
        </span>
        <ChevronDown size={16} className={`text-text-tertiary transition-transform ${open ? 'rotate-180' : ''} shrink-0`} />
      </button>

      {open && (
        <div className="absolute z-[100] mt-2 left-0 rounded-xl bg-bg-secondary border border-border-medium shadow-xl overflow-visible" style={{ minWidth: '200px' }}>
          <div className="p-2 border-b border-border-subtle">
            <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-bg-tertiary">
              <Search size={14} className="text-text-tertiary flex-shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={search}
                onChange={e => { e.stopPropagation(); setSearch(e.target.value) }}
                placeholder="搜索角色..."
                className="flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-tertiary"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
          </div>

          <div className="max-h-52 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-text-tertiary">暂无可用角色</div>
            ) : (
              filtered.map(emp => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => { onChange(emp.id); setOpen(false); setSearch('') }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-left hover:bg-primary/5 transition-colors"
                >
                  <div className="flex flex-col flex-1 min-w-0">
                    <span className="text-text-primary font-medium truncate">{emp.name || emp.alias}</span>
                    {emp.role && <span className="text-xs text-text-tertiary truncate mt-0.5">{emp.role}</span>}
                  </div>
                  {emp.id === value && (
                    <span className="rounded-lg bg-primary px-2 py-0.5 text-[10px] font-medium text-white shrink-0">已选</span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// --- Channel Select ---

const CHANNEL_LIST = [
  { id: 'telegram', name: 'Telegram', icon: '✈️' },
  { id: 'discord', name: 'Discord', icon: '🎮' },
  { id: 'feishu', name: '飞书', icon: '📘' },
  { id: 'wechat', name: '企业微信', icon: '💼' },
  { id: 'dingtalk', name: '钉钉', icon: '💙' },
  { id: 'matrix', name: 'Matrix', icon: '🔷' },
  { id: 'slack', name: 'Slack', icon: '💜' },
  { id: 'mattermost', name: 'Mattermost', icon: '🔵' },
  { id: 'msteams', name: 'Microsoft Teams', icon: '🟦' },
  { id: 'qqbot', name: 'QQ', icon: '🐧' },
  { id: 'wecom', name: '企业微信', icon: '💼' },
  { id: 'whatsapp', name: 'WhatsApp', icon: '📱' },
]

function getChannelName(id: string): string {
  return CHANNEL_LIST.find(ch => ch.id === id)?.name || id
}

function getChannelIcon(id: string): string {
  return CHANNEL_LIST.find(ch => ch.id === id)?.icon || '📢'
}

function ChannelSelect({ value, onChange, channels, disabled }: { value: string; onChange: (id: string) => void; channels?: { id: string; name: string; icon: string }[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const channelList = Array.isArray(channels) ? channels : []
  const selectedChannel = channelList.find(ch => ch.id === value)

  useEffect(() => {
    if (open && inputRef.current) inputRef.current.focus()
  }, [open])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    if (open) document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => !disabled && setOpen(!open)}
        disabled={disabled}
        className="w-full flex items-center gap-2 rounded-xl border border-border-subtle px-4 py-2.5 text-sm text-left transition-all min-w-[120px]"
      >
        <span className={`flex-1 text-left truncate ${selectedChannel ? 'text-text-primary' : 'text-text-tertiary'}`}>
          {selectedChannel ? `${selectedChannel.icon} ${selectedChannel.name}` : '选择渠道'}
        </span>
        <ChevronDown size={16} className={`text-text-tertiary transition-transform ${open ? 'rotate-180' : ''} shrink-0`} />
      </button>

      {open && (
        <div className="absolute z-50 mt-2 left-0 right-0 w-full rounded-xl bg-bg-secondary border border-border-medium shadow-xl overflow-hidden min-w-[180px]">
          <div className="max-h-52 overflow-y-auto py-1">
            {channelList.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-text-tertiary">暂无可用渠道</div>
            ) : (
              channelList.map(ch => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => { onChange(ch.id); setOpen(false) }}
                  className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-left hover:bg-primary/5 transition-colors"
                >
                  <span className="text-text-primary">{ch.icon}</span>
                  <span className="text-text-primary truncate">{ch.name}</span>
                  {ch.id === value && (
                    <span className="ml-auto rounded-lg bg-primary px-2 py-0.5 text-[10px] font-medium text-white">已选</span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// --- Helpers ---

function formatTime(ms: number): string {
  const d = new Date(ms)
  const now = new Date()
  const isToday = d.toDateString() === now.toDateString()
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (isToday) return `今天 ${time}`
  return `${d.getMonth() + 1}/${d.getDate()} ${time}`
}

function formatEveryMs(ms: number | null): string {
  if (!ms || ms <= 0) return '-'
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `每 ${seconds} 秒`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `每 ${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  const remainMinutes = minutes % 60
  if (hours < 24) return remainMinutes > 0 ? `每 ${hours} 小时 ${remainMinutes} 分钟` : `每 ${hours} 小时`
  const days = Math.floor(hours / 24)
  const remainHours = hours % 24
  return remainHours > 0 ? `每 ${days} 天 ${remainHours} 小时` : `每 ${days} 天`
}
