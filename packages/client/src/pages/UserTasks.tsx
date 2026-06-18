import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Clock, Play, Pause, Trash2, Plus, Loader2, Calendar, CheckCircle, AlertCircle } from 'lucide-react'
import { fetchJSON } from '../lib/api'
import { useToast } from '../components/ToastProvider'
import ConfirmModal from '../components/ConfirmModal'

interface CronJob {
  id: string
  name: string
  enabled: boolean
  schedule_kind: string
  schedule_display: string
  message: string
  employee_id?: string
  last_status?: string
  last_error?: string | null
  next_run_at_ms?: number | null
  last_run_at_ms?: number | null
}

export default function UserTasks() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [tasks, setTasks] = useState<CronJob[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'all' | 'active' | 'paused'>('all')
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

  const fetchTasks = async () => {
    try {
      const data = await fetchJSON<CronJob[]>('/api/openclaw/cron/jobs?include_disabled=true')
      setTasks(data)
    } catch (err) {
      console.error('Failed to fetch tasks:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchTasks()
  }, [])

  const handleToggle = async (jobId: string, enabled: boolean) => {
    try {
      await fetchJSON(`/api/openclaw/cron/jobs/${encodeURIComponent(jobId)}/toggle`, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      })
      fetchTasks()
    } catch (err) {
      console.error('Failed to toggle task:', err)
      showToast({ message: '操作失败，请稍后重试', type: 'error' })
    }
  }

  const handleRun = async (jobId: string) => {
    try {
      await fetchJSON(`/api/openclaw/cron/jobs/${encodeURIComponent(jobId)}/run`, {
        method: 'POST',
      })
      showToast({ message: '任务已触发执行', type: 'success' })
      fetchTasks()
    } catch (err) {
      console.error('Failed to run task:', err)
      showToast({ message: '执行失败，请稍后重试', type: 'error' })
    }
  }

  const handleDelete = (jobId: string) => {
    setDeleteTarget(jobId)
  }

  const doDelete = async () => {
    if (!deleteTarget) return
    try {
      await fetchJSON(`/api/openclaw/cron/jobs/${encodeURIComponent(deleteTarget)}`, {
        method: 'DELETE',
      })
      fetchTasks()
    } catch (err) {
      console.error('Failed to delete task:', err)
      showToast({ message: '删除失败，请稍后重试', type: 'error' })
    } finally {
      setDeleteTarget(null)
    }
  }

  const formatTime = (ms?: number | null) => {
    if (!ms) return '-'
    const date = new Date(ms)
    return date.toLocaleString('zh-CN')
  }

  const getStatusIcon = (status?: string) => {
    if (status === 'ok') return <CheckCircle size={16} className="text-emerald-500" />
    if (status === 'error') return <AlertCircle size={16} className="text-red-500" />
    return <Clock size={16} className="text-text-tertiary" />
  }

  const filteredTasks = tasks.filter(task => {
    if (filter === 'active') return task.enabled
    if (filter === 'paused') return !task.enabled
    return true
  })

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="animate-spin text-primary" size={32} />
      </div>
    )
  }

  return (
    <div className="pb-8">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-text-primary">定时任务</h1>
        <p className="text-sm text-text-secondary mt-1">
          管理和查看定时任务的执行状态
        </p>
      </div>

      {/* Create Button & Filter */}
      <div className="mb-6 flex items-center justify-between">
        <div className="flex gap-2">
          <button
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-sm font-medium transition-all ${
              filter === 'all'
                ? 'gradient-primary text-white shadow-md shadow-primary-shadow'
                : 'bg-bg-secondary text-text-secondary hover:bg-bg-tertiary border border-border-subtle'
            }`}
          >
            全部
          </button>
          <button
            onClick={() => setFilter('active')}
            className={`px-3 py-1.5 rounded-xl text-sm font-medium transition-all ${
              filter === 'active'
                ? 'gradient-primary text-white shadow-md shadow-primary-shadow'
                : 'bg-bg-secondary text-text-secondary hover:bg-bg-tertiary border border-border-subtle'
            }`}
          >
            运行中
          </button>
          <button
            onClick={() => setFilter('paused')}
            className={`px-3 py-1.5 rounded-xl text-sm font-medium transition-all ${
              filter === 'paused'
                ? 'gradient-primary text-white shadow-md shadow-primary-shadow'
                : 'bg-bg-secondary text-text-secondary hover:bg-bg-tertiary border border-border-subtle'
            }`}
          >
            已暂停
          </button>
        </div>
        <button
          onClick={() => navigate('/cron')}
          className="flex items-center gap-2 px-4 py-2 gradient-primary text-white rounded-xl text-sm font-semibold shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all"
        >
          <Plus size={16} />
          新建任务
        </button>
      </div>

      {/* Task List */}
      <div className="space-y-3">
        {filteredTasks.length === 0 ? (
          <div className="text-center py-20">
            <Clock className="mx-auto text-text-tertiary mb-4" size={48} />
            <p className="text-text-secondary">暂无定时任务</p>
            <button
              onClick={() => navigate('/cron')}
              className="mt-4 px-6 py-2 gradient-primary text-white rounded-xl text-sm font-semibold shadow-lg shadow-primary-shadow hover:shadow-xl transition-all"
            >
              创建第一个任务
            </button>
          </div>
        ) : (
          filteredTasks.map(task => (
            <div
              key={task.id}
              className="rounded-2xl bg-bg-secondary border border-border-subtle p-4 hover:border-primary/30 hover:shadow-lg hover:shadow-primary/10 transition-all"
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="text-base font-semibold text-text-primary">{task.name}</h3>
                    <span className={`px-2 py-0.5 rounded-xl text-xs font-medium ${
                      task.enabled
                        ? 'bg-success-bg text-success'
                        : 'bg-bg-tertiary text-text-tertiary'
                    }`}>
                      {task.enabled ? '运行中' : '已暂停'}
                    </span>
                    {task.schedule_display && (
                      <span className="flex items-center gap-1 text-xs text-text-tertiary">
                        <Calendar size={12} />
                        {task.schedule_display}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-text-secondary mb-2 line-clamp-2">{task.message}</p>
                  <div className="flex items-center gap-4 text-xs text-text-tertiary">
                    <div>
                      <span className="text-text-secondary">上次运行：</span>
                      {formatTime(task.last_run_at_ms)}
                    </div>
                    <div>
                      <span className="text-text-secondary">下次运行：</span>
                      {formatTime(task.next_run_at_ms)}
                    </div>
                    {task.last_status && (
                      <div className="flex items-center gap-1">
                        {getStatusIcon(task.last_status)}
                        <span className={task.last_status === 'error' ? 'text-red-500' : 'text-emerald-500'}>
                          {task.last_status === 'ok' ? '成功' : task.last_status === 'error' ? '失败' : task.last_status}
                        </span>
                      </div>
                    )}
                  </div>
                  {task.last_error && (
                    <div className="mt-2 p-2 bg-red-500/10 border border-red-500/20 rounded-lg text-xs text-red-500">
                      {task.last_error}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex gap-1.5">
                    <button
                      onClick={() => handleToggle(task.id, !task.enabled)}
                      className="p-2 rounded-xl bg-bg-tertiary text-text-secondary hover:bg-primary/10 hover:text-primary transition-all shadow-sm hover:shadow-md"
                      title={task.enabled ? '暂停' : '启用'}
                    >
                      {task.enabled ? <Pause size={16} /> : <Play size={16} />}
                    </button>
                    <button
                      onClick={() => handleRun(task.id)}
                      className="p-2 rounded-xl bg-bg-tertiary text-text-secondary hover:bg-primary/10 hover:text-primary transition-all shadow-sm hover:shadow-md"
                      title="立即执行"
                    >
                      <Play size={16} />
                    </button>
                    <button
                      onClick={() => handleDelete(task.id)}
                      className="p-2 rounded-xl bg-bg-tertiary text-text-secondary hover:bg-error-bg hover:text-error transition-all shadow-sm hover:shadow-md"
                      title="删除"
                    >
                      <Trash2 size={16} />
                    </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <ConfirmModal
        open={deleteTarget !== null}
        title="确认删除"
        message="确定要删除这个定时任务吗？"
        variant="danger"
        onConfirm={doDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
