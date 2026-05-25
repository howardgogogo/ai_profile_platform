import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Edit, Loader2, Play, Pause, Trash2, Bot } from 'lucide-react'
import { listEmployees, getEmployeeContainerInfo, startEmployeeContainer, pauseEmployeeContainer, deleteEmployeeContainer, deleteEmployee, updateEmployee, connectChatSocket, startGateway } from '../lib/api'
import type { EmployeeContainerInfo } from '../lib/api'
import ConfirmModal from '../components/ConfirmModal'
import { useToast } from '../components/ToastProvider'

interface AIEmployee {
  id: string  // Actually comes from API as 'name' field
  name: string
  role: string
  avatar: string
  emoji: string
  bio: string
  status: string
  is_core: boolean
  gateway?: string
}

interface EmployeeWithContainer extends AIEmployee {
  containerInfo?: EmployeeContainerInfo
  containerLoading?: boolean
}

export default function EmployeeList() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [employees, setEmployees] = useState<EmployeeWithContainer[]>([])
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [containerDeleteTarget, setContainerDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const fetchEmployees = async () => {
    console.log('[EmployeeList] fetchEmployees starting')
    try {
      const data = await listEmployees()
      console.log('[EmployeeList] listEmployees returned', data?.employees?.length, 'employees')
      // 先显示员工列表，不含容器信息
      const initialEmployees = data.employees.map((emp: AIEmployee) => ({
        ...emp,
        id: emp.id,  // Use profile name (emp.id) as unique identifier, not emp.name (which is alias)
        containerInfo: undefined,
        containerLoading: true,
      }))
      setEmployees(initialEmployees)

      // Hermes doesn't have Docker containers - skip container info loading
      // Just mark all as not loading
      const updatedEmployees = initialEmployees.map(emp => ({
        ...emp,
        containerInfo: { container_name: null, status: 'none', docker_id: null, created_at: null },
        containerLoading: false
      }))
      setEmployees(updatedEmployees)
    } catch (err) {
      console.error('[EmployeeList] Failed to fetch employees:', err)
      showToast({ message: '加载员工列表失败', type: 'error' })
    } finally {
      console.log('[EmployeeList] finally block, setting loading to false')
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchEmployees()
  }, [])

  // Real-time gateway status updates via Socket.IO
  useEffect(() => {
    const socket = connectChatSocket()
    if (!socket) return

    const handler = (data: { profile: string; running: boolean; port?: number; host?: string }) => {
      setEmployees(prev => prev.map(emp =>
        emp.id === data.profile
          ? { ...emp, gateway: data.running ? 'running' : 'stopped' }
          : emp
      ))
    }

    socket.on('gateway.status', handler)
    return () => { socket.off('gateway.status', handler) }
  }, [])

  const handleContainerAction = async (employeeId: string, action: 'start' | 'pause' | 'delete') => {
    setActionLoading(employeeId)
    try {
      if (action === 'start') {
        await startEmployeeContainer(employeeId)
      } else if (action === 'pause') {
        await pauseEmployeeContainer(employeeId)
      } else if (action === 'delete') {
        await deleteEmployeeContainer(employeeId)
        setContainerDeleteTarget(null)
      }
      const containerInfo = await getEmployeeContainerInfo(employeeId)
      setEmployees(prev => prev.map(emp =>
        emp.id === employeeId ? { ...emp, containerInfo } : emp
      ))
    } catch (err) {
      console.error(`Failed to ${action} container:`, err)
      showToast({ message: `操作失败：${err}`, type: 'error' })
    } finally {
      setActionLoading(null)
    }
  }

  const handleDeleteEmployee = async (employeeId: string) => {
    setDeleting(true)
    try {
      try {
        await deleteEmployeeContainer(employeeId)
      } catch (e) {
        console.warn('Failed to delete container:', e)
      }
      await deleteEmployee(employeeId)
      setEmployees(prev => prev.filter(emp => emp.id !== employeeId))
    } catch (err) {
      console.error('Failed to delete employee:', err)
      showToast({ message: `删除失败：${err}`, type: 'error' })
    } finally {
      setDeleting(false)
      setDeleteTarget(null)
    }
  }

  const getEmployeeStatusBadge = (status: string) => {
    switch (status) {
      case 'draft':
        return <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-xs font-medium">待上架</span>
      case 'published':
        return <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-medium">已发布</span>
      case 'paused':
        return <span className="px-2 py-0.5 rounded-full bg-slate-500/20 text-slate-400 text-xs font-medium">已暂停</span>
      default:
        return <span className="px-2 py-0.5 rounded-full bg-slate-500/20 text-slate-400 text-xs font-medium">{status}</span>
    }
  }

  const getNextStatus = (currentStatus: string): string => {
    switch (currentStatus) {
      case 'draft':
        return 'published'
      case 'published':
        return 'paused'
      case 'paused':
        return 'published'
      default:
        return 'published'
    }
  }


  const getStatusToggleTooltip = (status: string) => {
    switch (status) {
      case 'draft':
        return '发布AI员工'
      case 'published':
        return '暂停AI员工'
      case 'paused':
        return '恢复AI员工'
      default:
        return '切换状态'
    }
  }

  const handleStatusToggle = async (emp: EmployeeWithContainer) => {
    const nextStatus = getNextStatus(emp.status)
    setActionLoading(emp.id)
    try {
      // If publishing (draft → published or stopped → published), check and start gateway if needed
      if (nextStatus === 'published' && emp.gateway !== 'running') {
        try {
          await startGateway(emp.id)
          setEmployees(prev => prev.map(e =>
            e.id === emp.id ? { ...e, gateway: 'running' } : e
          ))
        } catch (err) {
          console.warn('Failed to start gateway:', err)
        }
      }

      await updateEmployee(emp.id, { status: nextStatus })
      setEmployees(prev => prev.map(e =>
        e.id === emp.id ? { ...e, status: nextStatus } : e
      ))
    } catch (err) {
      console.error('Failed to update employee status:', err)
      showToast({ message: `状态更新失败：${err}`, type: 'error' })
    } finally {
      setActionLoading(null)
    }
  }

  const getStatusBadge = (status: string | null) => {
    if (!status || status === 'none') {
      return <span className="px-2.5 py-1 rounded-full bg-bg-tertiary text-text-tertiary text-xs font-medium">未创建</span>
    }
    switch (status) {
      case 'running':
        return <span className="px-2.5 py-1 rounded-full bg-success-bg text-success text-xs font-medium">运行中</span>
      case 'paused':
        return <span className="px-2.5 py-1 rounded-full bg-warning-bg text-warning text-xs font-medium">已暂停</span>
      case 'creating':
        return <span className="px-2.5 py-1 rounded-full bg-info-bg text-info text-xs font-medium">创建中</span>
      default:
        return <span className="px-2.5 py-1 rounded-full bg-bg-tertiary text-text-tertiary text-xs font-medium">{status}</span>
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="text-center">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary to-primary-dark flex items-center justify-center mx-auto mb-4 shadow-xl shadow-primary-shadow">
            <Bot size={32} className="text-white animate-pulse" />
          </div>
          <p className="text-text-secondary text-sm">正在加载员工列表...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full overflow-y-auto p-12">
      {/* Header */}
      <div className="mb-10">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-text-primary">AI 员工管理</h1>
            <p className="mt-1 text-sm text-text-tertiary">
              配置和管理企业 AI 员工的人格、技能和知识库
            </p>
          </div>
          <button
            onClick={() => navigate('/employees/new')}
            className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-primary to-primary-dark text-white rounded-xl text-sm font-semibold shadow-lg shadow-primary-shadow hover:shadow-xl hover:shadow-primary/25 transition-all cursor-pointer"
          >
            <Plus size={18} />
            创建新员工
          </button>
        </div>
      </div>

      {/* Employee Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
        {employees.map(emp => (
          <div
            key={emp.id}
            className="group relative rounded-xl bg-bg-secondary/80 backdrop-blur-xl border border-border-subtle p-4 hover:shadow-xl hover:shadow-primary/10 hover:-translate-y-0.5 transition-all duration-300 cursor-pointer"
          >
            {/* Gateway status indicator - top right of card */}
            {emp.gateway && (
              <div
                className={`absolute top-3 right-3 w-2.5 h-2.5 rounded-full border-2 border-bg-secondary ${
                  emp.gateway === 'running' ? 'bg-green-500' : 'bg-red-500'
                }`}
                title={emp.gateway === 'running' ? '服务运行中' : '服务已停止'}
              />
            )}
            <div className="flex items-start gap-3 mb-3">
              {/* Avatar */}
              <div className="relative shrink-0">
                <div className="absolute inset-0 rounded-lg bg-gradient-to-br from-primary/20 to-primary-light/20 blur-lg opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="relative h-10 w-10 rounded-lg bg-gradient-to-br from-primary-light-bg to-primary-lighter border border-border-highlight shadow flex items-center justify-center text-base overflow-hidden">
                  {emp.avatar ? (
                    <img src={emp.avatar} alt={emp.name} className="h-full w-full object-cover rounded-xl" />
                  ) : (
                    emp.emoji
                  )}
                </div>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-text-primary">{emp.name}</h3>
                  {emp.is_core && (
                    <span className="px-1.5 py-0.5 rounded bg-primary-light-bg text-primary text-[10px] font-semibold">
                      核心
                    </span>
                  )}
                </div>
                <p className="text-xs text-text-secondary mt-0.5">{emp.role}</p>
                <p className="text-xs text-text-tertiary mt-1 line-clamp-2">{emp.bio}</p>
              </div>
            </div>

            {/* Employee Status & Actions */}
            <div className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-bg-tertiary mb-3 border border-border-subtle">
              <div className="flex items-center gap-2">
                {emp.containerLoading ? (
                  <Loader2 size={12} className="animate-spin text-text-tertiary" />
                ) : (
                  getEmployeeStatusBadge(emp.status || 'draft')
                )}
              </div>
              <div className="flex items-center gap-1">
                {actionLoading === emp.id ? (
                  <Loader2 size={13} className="animate-spin text-text-tertiary" />
                ) : (
                  <>
                    <button
                      onClick={() => handleStatusToggle(emp)}
                      className="p-1.5 rounded hover:bg-bg-secondary text-primary transition-all cursor-pointer"
                      title={getStatusToggleTooltip(emp.status || 'draft')}
                    >
                      {emp.status === 'published' ? (
                        <Pause size={14} className="text-amber-500" />
                      ) : emp.status === 'paused' ? (
                        <Play size={14} className="text-success" />
                      ) : (
                        <Play size={14} className="text-success" />
                      )}
                    </button>
                    <button
                      onClick={() => navigate(`/employees/${emp.id}`)}
                      className="p-1.5 rounded hover:bg-bg-secondary text-primary transition-all cursor-pointer"
                      title="编辑员工"
                    >
                      <Edit size={14} />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(emp.id)}
                      className="p-1.5 rounded hover:bg-bg-secondary text-error transition-all cursor-pointer"
                      title="删除员工"
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {employees.length === 0 && (
        <div className="text-center py-32">
          <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-primary to-primary-dark flex items-center justify-center mx-auto mb-8 shadow-xl shadow-primary-shadow">
            <Bot size={48} className="text-white" />
          </div>
          <h3 className="text-2xl font-bold text-text-primary mb-4">暂无 AI 员工</h3>
          <p className="text-text-secondary mb-10 max-w-md mx-auto">创建您的第一位 AI 员工，开启智能协作之旅</p>
          <button
            onClick={() => navigate('/employees/new')}
            className="inline-flex items-center gap-2 px-8 py-3.5 bg-gradient-to-r from-primary to-primary-dark text-white rounded-xl text-sm font-semibold shadow-lg shadow-primary-shadow hover:shadow-xl hover:shadow-primary/25 transition-all cursor-pointer"
          >
            <Plus size={18} />
            创建第一个员工
          </button>
        </div>
      )}

      <ConfirmModal
        open={!!deleteTarget}
        title="提示"
        message="删除后，该员工的所有配置、对话记录和定时任务将被永久删除，且无法恢复，确定要删除吗？"
        confirmLabel="确认删除"
        variant="warning"
        loading={deleting}
        onConfirm={() => handleDeleteEmployee(deleteTarget!)}
        onCancel={() => setDeleteTarget(null)}
      />
      <ConfirmModal
        open={!!containerDeleteTarget}
        title="提示"
        message="确定要删除该员工的容器吗？删除后需要重新创建。"
        confirmLabel="确认删除"
        variant="warning"
        loading={actionLoading === containerDeleteTarget}
        onConfirm={() => handleContainerAction(containerDeleteTarget!, 'delete')}
        onCancel={() => setContainerDeleteTarget(null)}
      />
    </div>
  )
}
