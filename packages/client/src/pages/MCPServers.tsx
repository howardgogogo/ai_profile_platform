import { useState, useEffect, useCallback } from 'react'
import { Cpu, Plus, Edit, Trash2, Loader2, AlertCircle, CheckCircle, X, Server, Globe, Terminal, Activity, Wrench, Users, Zap } from 'lucide-react'

interface MCPServer {
  id: string
  name: string
  type: 'http' | 'ws' | 'stdio'
  endpoint?: string
  config?: Record<string, any>
  description?: string
  enabled: boolean
}

export default function MCPServers() {
  const [servers, setServers] = useState<MCPServer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  // Modal states
  const [showModal, setShowModal] = useState(false)
  const [editingServer, setEditingServer] = useState<MCPServer | null>(null)
  const [formData, setFormData] = useState<Partial<MCPServer>>({})
  const [saving, setSaving] = useState(false)

  // Delete state
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Employee bindings state
  const [showBindingsModal, setShowBindingsModal] = useState(false)
  const [selectedServer, setSelectedServer] = useState<MCPServer | null>(null)
  const [employeeMcpMap, setEmployeeMcpMap] = useState<Record<string, string[]>>({})
  const [availableEmployees, setAvailableEmployees] = useState<Array<{ id: string; name: string }>>([])
  const [loadingBindings, setLoadingBindings] = useState(false)

  // Connection test state
  const [testingServer, setTestingServer] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; message: string }>>({})

  // Server usage stats
  const [showUsageModal, setShowUsageModal] = useState(false)
  const [usageServer, setUsageServer] = useState<MCPServer | null>(null)
  const [usageEmployees, setUsageEmployees] = useState<Array<{ name: string; alias?: string }>>([])
  const [loadingUsage, setLoadingUsage] = useState(false)

  // MCP Test state
  const [showTestModal, setShowTestModal] = useState(false)
  const [testMessage, setTestMessage] = useState('')
  const [testResponse, setTestResponse] = useState('')
  const [testing, setTesting] = useState(false)
  const [testEmployee, setTestEmployee] = useState('')
  const [testServerName, setTestServerName] = useState('')

  const fetchServers = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true)
    setError('')
    try {
      const token = localStorage.getItem('hermes_access_token')
      const res = await fetch('/api/mcp/servers', {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      })
      if (!res.ok) throw new Error('获取 MCP 服务器列表失败')
      const data = await res.json()
      setServers(data.servers || [])
    } catch (err: any) {
      setError(err?.message || '获取 MCP 服务器列表失败')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchServers(true)
  }, [fetchServers])

  const handleRefresh = () => {
    setRefreshing(true)
    fetchServers()
  }

  const handleTestConnection = async (server: MCPServer) => {
    setTestingServer(server.id)
    setTestResult(prev => ({ ...prev, [server.id]: { ok: false, message: '测试中...' } }))

    try {
      const token = localStorage.getItem('hermes_access_token')
      const res = await fetch(`/api/mcp/servers/${encodeURIComponent(server.id)}/test`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
      })
      const data = await res.json()
      setTestResult(prev => ({ ...prev, [server.id]: { ok: res.ok && data.ok, message: data.message || (res.ok ? '连接成功' : '连接失败') } }))
    } catch (err: any) {
      setTestResult(prev => ({ ...prev, [server.id]: { ok: false, message: err.message || '测试失败' } }))
    } finally {
      setTestingServer(null)
    }
  }

  const openUsageModal = async (server: MCPServer) => {
    setUsageServer(server)
    setShowUsageModal(true)
    setLoadingUsage(true)

    try {
      const token = localStorage.getItem('hermes_access_token')
      const res = await fetch('/api/employee/employees', {
        headers: { 'Authorization': `Bearer ${token}` },
      })
      if (res.ok) {
        const data = await res.json()
        const boundEmployees = (data.employees || []).filter((emp: any) =>
          (emp.mcp_services || []).some((s: any) => s.name === server.name)
        )
        setUsageEmployees(boundEmployees)
      }
    } catch (err) {
      console.error('Failed to load usage:', err)
    } finally {
      setLoadingUsage(false)
    }
  }

  const openCreateModal = () => {
    setEditingServer(null)
    setFormData({
      id: '',
      name: '',
      type: 'http',
      endpoint: '',
      config: {},
      description: '',
      enabled: true,
    })
    setShowModal(true)
  }

  const openEditModal = (server: MCPServer) => {
    setEditingServer(server)
    setFormData({
      ...server,
      config: server.config || {},
    })
    setShowModal(true)
  }

  const handleSave = async () => {
    if (!formData.name || !formData.type) {
      setError('请填写必填项：名称、类型')
      return
    }

    setSaving(true)
    setError('')

    try {
      const token = localStorage.getItem('hermes_access_token')
      const url = editingServer
        ? `/api/mcp/servers/${encodeURIComponent(editingServer.id)}`
        : '/api/mcp/servers'

      const method = editingServer ? 'PUT' : 'POST'

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(formData),
      })

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.detail || '保存失败')
      }

      setShowModal(false)
      await fetchServers()
    } catch (err: any) {
      setError(err?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return

    setDeleting(true)
    setError('')

    try {
      const token = localStorage.getItem('hermes_access_token')
      const res = await fetch(`/api/mcp/servers/${encodeURIComponent(deleteTarget)}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      })

      if (!res.ok) throw new Error('删除失败')

      setDeleteTarget(null)
      await fetchServers()
    } catch (err: any) {
      setError(err?.message || '删除失败')
    } finally {
      setDeleting(false)
    }
  }

  const openBindingsModal = async (server: MCPServer) => {
    setSelectedServer(server)
    setShowBindingsModal(true)
    setLoadingBindings(true)

    try {
      const token = localStorage.getItem('hermes_access_token')

      // Fetch all employees with their MCP services
      const employeesRes = await fetch('/api/employee/employees', {
        headers: { 'Authorization': `Bearer ${token}` },
      })
      if (employeesRes.ok) {
        const employeesData = await employeesRes.json()
        setAvailableEmployees(employeesData.employees || [])

        // Build a map of employee name -> list of MCP server names they have
        const mcpMap: Record<string, string[]> = {}
        for (const emp of employeesData.employees || []) {
          mcpMap[emp.name] = (emp.mcp_services || []).map((s: any) => s.name)
        }
        setEmployeeMcpMap(mcpMap)
      }
    } catch (err: any) {
      console.error('Failed to load bindings:', err)
    } finally {
      setLoadingBindings(false)
    }
  }

  const toggleEmployeeBinding = async (employeeName: string) => {
    if (!selectedServer) return

    const token = localStorage.getItem('hermes_access_token')
    const hasServer = (employeeMcpMap[employeeName] || []).includes(selectedServer.name)

    try {
      if (hasServer) {
        // Remove binding
        const res = await fetch(
          `/api/mcp/employees/${employeeName}/bindings/${selectedServer.name}`,
          {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` },
          }
        )
        if (!res.ok) throw new Error('取消绑定失败')
        setEmployeeMcpMap(prev => ({
          ...prev,
          [employeeName]: (prev[employeeName] || []).filter(n => n !== selectedServer.name),
        }))
      } else {
        // Create binding
        const res = await fetch(`/api/mcp/employees/${employeeName}/bindings`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({ server_id: selectedServer.name }),
        })
        if (!res.ok) throw new Error('绑定失败')
        setEmployeeMcpMap(prev => ({
          ...prev,
          [employeeName]: [...(prev[employeeName] || []), selectedServer.name],
        }))
      }
    } catch (err: any) {
      setError(err?.message || '操作失败')
    }
  }

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'http':
        return <Globe size={16} />
      case 'ws':
        return <Server size={16} />
      case 'stdio':
        return <Terminal size={16} />
      default:
        return <Cpu size={16} />
    }
  }

  const getTypeLabel = (type: string) => {
    switch (type) {
      case 'http': return 'HTTP'
      case 'ws': return 'WebSocket'
      case 'stdio': return '本地进程'
      default: return type.toUpperCase()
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
    <div className="p-8">
      {/* Header */}
      <div className="mb-10 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">MCP 服务管理</h1>
          <p className="mt-1 text-sm text-text-tertiary">管理和配置 Model Context Protocol 服务</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center gap-2 rounded-xl bg-bg-secondary px-4 py-2.5 text-sm text-text-secondary hover:text-primary hover:border-primary/30 border border-border-subtle shadow-md hover:shadow-lg hover:shadow-primary/10 transition-all"
          >
            <Loader2 size={16} className={refreshing ? 'animate-spin' : ''} />
            刷新
          </button>
          <button
            onClick={openCreateModal}
            className="flex items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all"
          >
            <Plus size={16} />
            添加服务
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-4 rounded-xl bg-error-bg p-3 text-sm text-error flex items-center gap-2 border border-error/20">
          <AlertCircle size={16} />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError('')} className="text-error hover:text-error/80">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Server List */}
      {servers.length === 0 ? (
        <div className="rounded-2xl border border-border-subtle bg-bg-secondary p-16 text-center">
          <Cpu size={48} className="mx-auto mb-4 text-text-tertiary opacity-30" />
          <p className="text-sm text-text-tertiary">暂无 MCP 服务，点击右上角添加</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {servers.map(server => (
            <div
              key={server.id}
              className="rounded-2xl border border-border-subtle bg-bg-secondary p-6 hover:border-primary/30 hover:shadow-lg hover:shadow-primary/10 transition-all"
            >
              <div className="flex items-start justify-between mb-5">
                <div className="flex items-start gap-4 flex-1">
                  <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${
                    server.enabled ? 'bg-primary/20' : 'bg-bg-tertiary'
                  }`}>
                    {getTypeIcon(server.type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                      <h3 className="text-base font-semibold text-text-primary">{server.name}</h3>
                      <span className={`px-2 py-0.5 rounded-lg text-xs font-medium ${
                        server.type === 'http' ? 'bg-blue-500/10 text-blue-600' :
                        server.type === 'ws' ? 'bg-purple-500/10 text-purple-600' :
                        'bg-gray-500/10 text-gray-500'
                      }`}>
                        {getTypeLabel(server.type)}
                      </span>
                      {server.enabled ? (
                        <span className="flex items-center gap-1 text-xs text-success">
                          <CheckCircle size={12} />
                          已启用
                        </span>
                      ) : (
                        <span className="text-xs text-text-tertiary">已禁用</span>
                      )}
                    </div>
                    {server.endpoint && (
                      <p className="text-xs text-text-tertiary mb-2 font-mono bg-bg-tertiary px-2 py-1.5 rounded-lg inline-block">{server.endpoint}</p>
                    )}
                    {server.description && (
                      <p className="text-sm text-text-secondary line-clamp-2">{server.description}</p>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 mt-5 pt-5 border-t border-border-subtle">
                <button
                  onClick={() => openUsageModal(server)}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium bg-bg-tertiary text-text-secondary hover:bg-primary/10 hover:text-primary transition-all"
                >
                  <Users size={14} />
                  使用统计
                </button>
                <button
                  onClick={() => openBindingsModal(server)}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium bg-bg-tertiary text-text-secondary hover:bg-primary/10 hover:text-primary transition-all"
                >
                  <Server size={14} />
                  绑定
                </button>
                <button
                  onClick={() => openEditModal(server)}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium bg-bg-tertiary text-text-secondary hover:bg-primary/10 hover:text-primary transition-all"
                >
                  <Edit size={14} />
                  编辑
                </button>
                <button
                  onClick={() => setDeleteTarget(server.id)}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium bg-bg-tertiary text-text-secondary hover:bg-error-bg hover:text-error transition-all"
                >
                  <Trash2 size={14} />
                  删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create/Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-text-primary">
                {editingServer ? '编辑 MCP 服务' : '添加 MCP 服务'}
              </h3>
              <button onClick={() => setShowModal(false)} className="text-text-tertiary hover:text-text-primary">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                  服务名称 <span className="text-error">*</span>
                </label>
                <input
                  type="text"
                  value={formData.name || ''}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder="如：filesystem、database"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                  服务类型 <span className="text-error">*</span>
                </label>
                <select
                  value={formData.type || 'http'}
                  onChange={e => setFormData({ ...formData, type: e.target.value as 'http' | 'ws' | 'stdio' })}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="http">HTTP (远程 HTTP/SSE 服务)</option>
                  <option value="ws">WebSocket (远程 WebSocket 服务)</option>
                  <option value="stdio">本地进程 (本地 stdio 服务)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                  服务端点 URL / 命令
                </label>
                <input
                  type="text"
                  value={formData.endpoint || ''}
                  onChange={e => setFormData({ ...formData, endpoint: e.target.value })}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder={
                    formData.type === 'stdio'
                      ? '如：npx -y @modelcontextprotocol/server-filesystem'
                      : '如：http://localhost:8080/sse'
                  }
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                  描述
                </label>
                <textarea
                  value={formData.description || ''}
                  onChange={e => setFormData({ ...formData, description: e.target.value })}
                  rows={2}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                  placeholder="描述此 MCP 服务的用途..."
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                  配置参数 (JSON)
                </label>
                <textarea
                  value={JSON.stringify(formData.config || {}, null, 2)}
                  onChange={e => {
                    try {
                      setFormData({ ...formData, config: JSON.parse(e.target.value) })
                    } catch {
                      // Invalid JSON, ignore
                    }
                  }}
                  rows={4}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary font-mono text-xs outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                  placeholder='{"apiKey": "your-key-here", "timeout": 30000}'
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-text-secondary">
                <input
                  type="checkbox"
                  checked={formData.enabled !== false}
                  onChange={e => setFormData({ ...formData, enabled: e.target.checked })}
                  className="rounded border-border-subtle text-primary focus:ring-primary/20"
                />
                启用此服务
              </label>

              <div className="flex gap-3 pt-4">
                <button
                  onClick={() => setShowModal(false)}
                  className="flex-1 rounded-xl bg-bg-tertiary px-4 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-all"
                >
                  取消
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex-1 rounded-xl gradient-primary px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {saving && <Loader2 size={16} className="animate-spin" />}
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl">
            <h3 className="text-base font-semibold text-text-primary mb-2">确认删除</h3>
            <p className="text-sm text-text-tertiary mb-4">
              确定要删除此 MCP 服务吗？已绑定此服务的员工将无法继续使用该服务。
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
                className="flex-1 rounded-xl gradient-red px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50"
              >
                {deleting ? '删除中...' : '删除'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Employee Bindings Modal */}
      {showBindingsModal && selectedServer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-text-primary">
                绑定员工 - {selectedServer.name}
              </h3>
              <button onClick={() => setShowBindingsModal(false)} className="text-text-tertiary hover:text-text-primary">
                <X size={18} />
              </button>
            </div>

            {loadingBindings ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 size={24} className="animate-spin text-primary" />
              </div>
            ) : (
              <div className="space-y-3">
                {availableEmployees.length === 0 ? (
                  <p className="text-sm text-text-tertiary text-center py-8">暂无可用员工</p>
                ) : (
                  availableEmployees.map(employee => {
                    const isBound = (employeeMcpMap[employee.name] || []).includes(selectedServer.name)
                    return (
                      <div
                        key={employee.name}
                        className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                          isBound ? 'bg-primary/5 border-primary/30' : 'bg-bg-tertiary border-border-subtle'
                        }`}
                      >
                        <div>
                          <p className="text-sm font-medium text-text-primary">{employee.alias || employee.name}</p>
                          <p className="text-xs text-text-tertiary">{employee.name}</p>
                        </div>
                        <button
                          onClick={() => toggleEmployeeBinding(employee.name)}
                          className={`h-6 w-11 rounded-full transition-colors ${
                            isBound ? 'bg-primary' : 'bg-bg-tertiary'
                          }`}
                        >
                          <div className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                            isBound ? 'translate-x-5' : 'translate-x-0.5'
                          }`} />
                        </button>
                      </div>
                    )
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
