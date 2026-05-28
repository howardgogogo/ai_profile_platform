import { useState, useEffect, useRef } from 'react'
import {
  Loader2,
  Save,
  RefreshCw,
  Server,
  Shield,
  Globe,
  AlertCircle,
  CheckCircle,
  X,
  RotateCcw,
  ChevronDown,
  Search,
  Plus,
} from 'lucide-react'
import { getStatus, fetchJSON, restartGateway } from '../lib/api'

interface GatewayConfig {
  gateway?: {
    mode?: string
    port?: number
    bind?: string
    auth?: { mode?: string }
    controlUi?: {
      allowedOrigins?: string[]
    }
  }
  [key: string]: unknown
}

export default function SystemSettings() {
  const [status, setStatus] = useState<Record<string, unknown> | null>(null)
  const [config, setConfig] = useState<GatewayConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [activeTab, setActiveTab] = useState('sensitive')
  const [sensitiveEnabled, setSensitiveEnabled] = useState(false)
  const [networkEnabled, setNetworkEnabled] = useState(false)
  const [memoryEnabled, setMemoryEnabled] = useState(false)
  const [userProfileEnabled, setUserProfileEnabled] = useState(false)
  const [memoryRetention, setMemoryRetention] = useState('90天')
  const [memoryCharLimit, setMemoryCharLimit] = useState(10000)
  const [userProfileCharLimit, setUserProfileCharLimit] = useState(5000)
  const [sessionAutoReset, setSessionAutoReset] = useState(false)
  const [resetMode, setResetMode] = useState('空闲+定时')
  const [idleTimeout, setIdleTimeout] = useState(30)
  const [scheduledResetTime, setScheduledResetTime] = useState('03:00')
  const [realtimeMonitor, setRealtimeMonitor] = useState(false)
  const [logFiles, setLogFiles] = useState<{ name: string; size: string; modified: string }[]>([])
  const [selectedLog, setSelectedLog] = useState('')
  const [logEntries, setLogEntries] = useState<any[]>([])
  const [logLoading, setLogLoading] = useState(false)
  const [logLevel, setLogLevel] = useState('INFO')
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([])
  const [selectedEmployee, setSelectedEmployee] = useState('')
  const [empDropdownOpen, setEmpDropdownOpen] = useState(false)
  const [logDropdownOpen, setLogDropdownOpen] = useState(false)
  const [levelDropdownOpen, setLevelDropdownOpen] = useState(false)
  const [pageSize, setPageSize] = useState('50')
  const [pageSizeDropdownOpen, setPageSizeDropdownOpen] = useState(false)
  const [ruleTypeValue, setRuleTypeValue] = useState('全部')
  const [ruleTypeDropdownOpen, setRuleTypeDropdownOpen] = useState(false)
  const [statusValue, setStatusValue] = useState('全部')
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false)
  const [logSearch, setLogSearch] = useState('')
  const [blacklistModalOpen, setBlacklistModalOpen] = useState(false)
  const empContainerRef = useRef<HTMLDivElement>(null)
  const logContainerRef = useRef<HTMLDivElement>(null)
  const levelContainerRef = useRef<HTMLDivElement>(null)
  const pageSizeContainerRef = useRef<HTMLDivElement>(null)
  const ruleTypeContainerRef = useRef<HTMLDivElement>(null)
  const statusContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (empContainerRef.current && !empContainerRef.current.contains(e.target as Node)) setEmpDropdownOpen(false)
      if (logContainerRef.current && !logContainerRef.current.contains(e.target as Node)) setLogDropdownOpen(false)
      if (levelContainerRef.current && !levelContainerRef.current.contains(e.target as Node)) setLevelDropdownOpen(false)
      if (pageSizeContainerRef.current && !pageSizeContainerRef.current.contains(e.target as Node)) setPageSizeDropdownOpen(false)
      if (ruleTypeContainerRef.current && !ruleTypeContainerRef.current.contains(e.target as Node)) setRuleTypeDropdownOpen(false)
      if (statusContainerRef.current && !statusContainerRef.current.contains(e.target as Node)) setStatusDropdownOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const tabs = [
    { key: 'sensitive', label: '敏感词脱敏规则' },
    { key: 'network', label: '联网检索黑名单' },
    { key: 'memory', label: '记忆功能开关' },
    { key: 'security', label: '会话与安全策略' },
    { key: 'logging', label: '日志监控' },
  ]

  const retentionOptions = ['7天', '30天', '90天', '180天', '永久保留', '自定义']
  const resetModeOptions = ['空闲重置', '定时重置', '空闲+定时']
  const resetTimeOptions = ['00:00', '03:00', '06:00', '自定义时间']
  const logLevelOptions = ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL']
  const pageSizeOptions = ['50', '100', '200', '500']

  const loadLogFiles = async () => {
    try {
      const [filesData, empData] = await Promise.all([
        fetchJSON<{ files: { name: string; size: string; modified: string }[] }>('/api/hermes/logs'),
        fetchJSON<{ employees: any[] }>('/api/hermes/employees').catch(() => ({ employees: [] })),
      ])
      setLogFiles(filesData.files || [])
      if (filesData.files?.length > 0 && !selectedLog) {
        setSelectedLog(filesData.files[0].name)
      }
      setEmployees(empData.employees.filter((e: any) => e.status === 'published').map((e: any) => ({ id: e.name, name: e.alias || e.name })))
    } catch (err) {
      console.error('Failed to load log files:', err)
    }
  }

  const loadLogEntries = async () => {
    if (!selectedLog) return
    setLogLoading(true)
    try {
      const params = new URLSearchParams({ lines: pageSize, level: logLevel })
      if (selectedEmployee) params.set('session', selectedEmployee)
      const data = await fetchJSON<{ entries: any[] }>(`/api/hermes/logs/${selectedLog}?${params}`)
      setLogEntries(data.entries || [])
    } catch (err) {
      console.error('Failed to load log entries:', err)
    } finally {
      setLogLoading(false)
    }
  }

  useEffect(() => {
    if (activeTab === 'logging') {
      loadLogFiles()
    }
  }, [activeTab])

  useEffect(() => {
    if (activeTab === 'logging' && selectedLog) {
      loadLogEntries()
    }
  }, [selectedLog, logLevel, selectedEmployee])

  // Editable fields
  const [gatewayBind, setGatewayBind] = useState('')
  const [gatewayPort, setGatewayPort] = useState('')
  const [allowedOrigins, setAllowedOrigins] = useState('')

  const loadData = async () => {
    setLoading(true)
    setError('')
    try {
      const [statusData, configData] = await Promise.all([
        getStatus().catch(() => null),
        fetchJSON<{ config: GatewayConfig }>('/api/openclaw/settings/config').catch(() => ({ config: null })),
      ])
      setStatus(statusData)
      if (configData.config) {
        const cfg = configData.config
        setConfig(cfg)
        setGatewayBind(cfg.gateway?.bind || 'loopback')
        setGatewayPort(String(cfg.gateway?.port || '18789'))
        setAllowedOrigins(
          (cfg.gateway?.controlUi?.allowedOrigins || []).join('\n')
        )
      }
    } catch (err: any) {
      setError(err?.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadData() }, [])

  const flash = (msg: string) => {
    setSuccessMsg(msg)
    setTimeout(() => setSuccessMsg(''), 3000)
  }

  const handleSave = async () => {
    setSaving(true)
    setError('')
    try {
      const updates: GatewayConfig = {
        gateway: {
          bind: gatewayBind || 'loopback',
          port: parseInt(gatewayPort, 10) || 18789,
          controlUi: {
            allowedOrigins: allowedOrigins
              .split('\n')
              .map(s => s.trim())
              .filter(Boolean),
          },
        },
      }

      await fetchJSON('/api/openclaw/settings/config', {
        method: 'PUT',
        body: JSON.stringify(updates),
      })
      flash('设置已保存，请点击「重启网关」使配置生效')
    } catch (err: any) {
      setError(err?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const [configError, setConfigError] = useState('')

  const handleRestart = async () => {
    if (!confirm('确定要重启网关？重启期间服务将短暂不可用。')) return
    setRestarting(true)
    setError('')
    setConfigError('')
    try {
      await restartGateway()
      flash('网关已重启')
      setTimeout(() => loadData(), 1000)
    } catch (err: any) {
      const msg = err?.message || '重启失败'
      if (msg.includes('Invalid config')) {
        setConfigError(msg)
      } else {
        setError(msg)
      }
    } finally {
      setRestarting(false)
    }
  }

  const gatewayConnected = status?.gateway_connected === true

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={28} className="animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div className="px-6 py-4">
      {/* Header */}
      <div className="mb-6 flex items-start justify-between border-b border-border-subtle pb-6">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">系统设置</h1>
          <p className="mt-1 text-sm text-text-tertiary">
            配置AI员工平台的全局安全，联网、记忆、会话和日志监控策略
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={loadData}
            className="flex items-center gap-2 rounded-xl bg-bg-secondary border border-border-subtle px-4 py-2.5 text-sm text-text-secondary hover:text-primary transition-colors"
          >
            <RefreshCw size={16} />
            刷新
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-md gradient-primary hover:shadow-lg transition-all disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            保存设置
          </button>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="mb-6 flex items-center gap-1 border-b border-border-subtle">
        {tabs.map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2.5 text-[18px] font-medium transition-colors relative ${
              activeTab === tab.key
                ? ''
                : 'text-text-tertiary hover:text-text-secondary'
            }`}
            style={activeTab === tab.key ? {
              background: 'linear-gradient(135deg, #fb923c 0%, #f97316 50%, #ea580c 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
            } : undefined}
          >
            {tab.label}
            {activeTab === tab.key && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 gradient-primary" />
            )}
          </button>
        ))}
      </div>

      {/* Messages */}
      {error && (
        <div className="mb-4 rounded-xl bg-error-bg p-3 text-sm text-error flex items-center gap-2 border border-error/20">
          <AlertCircle size={16} />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError('')} className="text-error hover:text-error/80"><X size={14} /></button>
        </div>
      )}
      {configError && (
        <div className="mb-4 rounded-xl bg-error-bg p-4 border border-error/20">
          <div className="flex items-center gap-2 mb-2 font-medium">
            <AlertCircle size={16} className="text-error" />
            <span className="text-error">配置检查未通过，请修正后再重启网关</span>
            <button onClick={() => setConfigError('')} className="text-error hover:text-error/80 ml-auto"><X size={14} /></button>
          </div>
          <pre className="text-xs font-mono whitespace-pre-wrap text-error/80 bg-error-bg/50 rounded-xl p-3 mt-2">
            {configError}
          </pre>
        </div>
      )}
      {successMsg && (
        <div className="mb-4 rounded-xl bg-success-bg p-3 text-sm text-success flex items-center gap-2 border border-success/20">
          <CheckCircle size={16} />
          {successMsg}
        </div>
      )}

      {/* Sensitive Words Tab Content */}
      {activeTab === 'sensitive' && (
        <div className="flex items-center gap-6">
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-text-primary mb-2">启动脱敏规则</h3>
            <p className="text-sm text-text-tertiary">
              开启后，系统将对用户输入、AI回复、工具调用参数和日志中的敏感内容进行识别与处理
            </p>
          </div>
          <button
            onClick={() => setSensitiveEnabled(!sensitiveEnabled)}
            className={`relative w-14 h-7 shrink-0 rounded-full transition-colors ${
              sensitiveEnabled ? 'gradient-primary' : 'bg-bg-tertiary border border-border-subtle'
            }`}
          >
            <span
              className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                sensitiveEnabled ? 'translate-x-7' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      )}

      {/* Network Blacklist Tab Content */}
      {activeTab === 'network' && (
        <div className="space-y-4">
          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">启用联网检索黑名单</h3>
              <p className="text-sm text-text-tertiary">
                开启后，AI员工联网检索时将校验黑名单规则，命中后按策略阻断或记录
              </p>
            </div>
            <button
              onClick={() => setNetworkEnabled(!networkEnabled)}
              className={`relative w-14 h-7 shrink-0 rounded-full transition-colors ${
                networkEnabled ? 'gradient-primary' : 'bg-bg-tertiary border border-border-subtle'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                  networkEnabled ? 'translate-x-7' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">黑名单规则管理</h3>
              <p className="text-sm text-text-tertiary">
                维护不可访问的域名、URL、关键词、IP地址或文件类型
              </p>
            </div>
            <button onClick={() => setBlacklistModalOpen(true)} className="px-4 py-2 rounded-xl text-sm font-medium text-text-primary bg-white border border-border-subtle hover:border-primary transition-colors">
              管理黑名单
            </button>
          </div>
        </div>
      )}

      {/* Memory Tab Content */}
      {activeTab === 'memory' && (
        <div className="space-y-4">
          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">启用记忆</h3>
              <p className="text-sm text-text-tertiary">
                允许AI员工记住用户与AI员工之间的对话上下文
              </p>
            </div>
            <button
              onClick={() => setMemoryEnabled(!memoryEnabled)}
              className={`relative w-14 h-7 shrink-0 rounded-full transition-colors ${
                memoryEnabled ? 'gradient-primary' : 'bg-bg-tertiary border border-border-subtle'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                  memoryEnabled ? 'translate-x-7' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">用户画像</h3>
              <p className="text-sm text-text-tertiary">
                允许AI员工记住用户偏好信息
              </p>
            </div>
            <button
              onClick={() => setUserProfileEnabled(!userProfileEnabled)}
              className={`relative w-14 h-7 shrink-0 rounded-full transition-colors ${
                userProfileEnabled ? 'gradient-primary' : 'bg-bg-tertiary border border-border-subtle'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                  userProfileEnabled ? 'translate-x-7' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">记忆保留周期</h3>
              <p className="text-sm text-text-tertiary">
                选择记忆保留的时长
              </p>
            </div>
            <select
              value={memoryRetention}
              onChange={e => setMemoryRetention(e.target.value)}
              className="px-4 py-2 rounded-xl text-sm text-text-primary bg-white border border-border-subtle outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            >
              {retentionOptions.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">记忆字符上限</h3>
              <p className="text-sm text-text-tertiary">
                限制单个用户在单个AI员工下可保存的记忆内容长度，单位:字符
              </p>
            </div>
            <input
              type="number"
              min={1000}
              max={100000}
              step={1000}
              value={memoryCharLimit}
              onChange={e => {
                const val = Number(e.target.value)
                setMemoryCharLimit(Math.min(100000, Math.max(1000, val)))
              }}
              className="w-32 px-4 py-2 rounded-xl text-sm text-text-primary bg-white border border-border-subtle outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">用户画像字符上限</h3>
              <p className="text-sm text-text-tertiary">
                限制单个用户画像文件可保存的内容长度，单位：字符
              </p>
            </div>
            <input
              type="number"
              min={500}
              max={50000}
              step={500}
              value={userProfileCharLimit}
              onChange={e => {
                const val = Number(e.target.value)
                setUserProfileCharLimit(Math.min(50000, Math.max(500, val)))
              }}
              className="w-32 px-4 py-2 rounded-xl text-sm text-text-primary bg-white border border-border-subtle outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>
      )}

      {/* Security Tab Content */}
      {activeTab === 'security' && (
        <div className="space-y-4">
          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">会话自动重置</h3>
              <p className="text-sm text-text-tertiary">
                开启后，系统可根据空闲时间或指定时间自动重置会话上下文
              </p>
            </div>
            <button
              onClick={() => setSessionAutoReset(!sessionAutoReset)}
              className={`relative w-14 h-7 shrink-0 rounded-full transition-colors ${
                sessionAutoReset ? 'gradient-primary' : 'bg-bg-tertiary border border-border-subtle'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                  sessionAutoReset ? 'translate-x-7' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">重置模式</h3>
              <p className="text-sm text-text-tertiary">
                配置会话自动重置的触发条件
              </p>
            </div>
            <select
              value={resetMode}
              onChange={e => setResetMode(e.target.value)}
              className="px-4 py-2 rounded-xl text-sm text-text-primary bg-white border border-border-subtle outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            >
              {resetModeOptions.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">空闲超时</h3>
              <p className="text-sm text-text-tertiary">
                用户长时间无操作后系统自动重置会话的等待时间，单位：分钟
              </p>
            </div>
            <input
              type="number"
              min={5}
              max={1440}
              step={30}
              value={idleTimeout}
              onChange={e => {
                const val = Number(e.target.value)
                setIdleTimeout(Math.min(1440, Math.max(5, val)))
              }}
              className="w-32 px-4 py-2 rounded-xl text-sm text-text-primary bg-white border border-border-subtle outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">定时重置时间</h3>
              <p className="text-sm text-text-tertiary">
                每天在指定时间自动重置会话
              </p>
            </div>
            <select
              value={scheduledResetTime}
              onChange={e => setScheduledResetTime(e.target.value)}
              className="px-4 py-2 rounded-xl text-sm text-text-primary bg-white border border-border-subtle outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            >
              {resetTimeOptions.map(opt => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-text-primary mb-2">实时监督</h3>
              <p className="text-sm text-text-tertiary">
                开启后，系统可以对AI员工会话进行实时监控，用于风险识别、异常监测和人工介入
              </p>
            </div>
            <button
              onClick={() => setRealtimeMonitor(!realtimeMonitor)}
              className={`relative w-14 h-7 shrink-0 rounded-full transition-colors ${
                realtimeMonitor ? 'gradient-primary' : 'bg-bg-tertiary border border-border-subtle'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-md transition-transform ${
                  realtimeMonitor ? 'translate-x-7' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      )}

      {/* Logging Tab Content */}
      {activeTab === 'logging' && (
        <div className="flex flex-col space-y-4">
          <div className="flex items-center gap-4 flex-wrap">
            {/* Employee Filter Dropdown */}
            <div ref={empContainerRef} className="relative">
              <button
                type="button"
                onClick={() => { setEmpDropdownOpen(!empDropdownOpen); setLogDropdownOpen(false); setLevelDropdownOpen(false) }}
                className="flex items-center justify-between h-10 px-4 rounded-xl bg-white border border-border-subtle text-sm text-left outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <span className={selectedEmployee ? 'text-text-primary' : 'text-text-tertiary'}>
                  {selectedEmployee ? employees.find(e => e.id === selectedEmployee)?.name : '全部AI员工'}
                </span>
                <ChevronDown size={16} className={`ml-2 text-text-tertiary transition-transform ${empDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {empDropdownOpen && (
                <div className="absolute z-50 mt-1 min-w-[200px] rounded-lg bg-bg-secondary border border-border-medium shadow-xl max-h-60 overflow-hidden">
                  <div className="p-2 border-b border-border-subtle">
                    <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-bg-tertiary">
                      <Search size={14} className="text-text-tertiary flex-shrink-0" />
                      <input
                        type="text"
                        placeholder="搜索角色..."
                        className="flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-tertiary"
                        autoComplete="off"
                      />
                    </div>
                  </div>
                  <div className="max-h-48 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => { setSelectedEmployee(''); setEmpDropdownOpen(false) }}
                      className="w-full flex items-center px-4 py-2.5 text-sm text-left hover:bg-bg-tertiary transition-colors whitespace-nowrap"
                    >
                      <span className="text-text-tertiary">全部AI员工</span>
                    </button>
                    {employees.map(emp => (
                      <button
                        key={emp.id}
                        type="button"
                        onClick={() => { setSelectedEmployee(emp.id); setEmpDropdownOpen(false) }}
                        className="w-full flex items-center px-4 py-2.5 text-sm text-left hover:bg-bg-tertiary transition-colors whitespace-nowrap"
                      >
                        <span className="text-text-primary">{emp.name}</span>
                        {emp.id === selectedEmployee && (
                          <span className="ml-auto rounded-lg bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">已选</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Log File Dropdown */}
            <div ref={logContainerRef} className="relative">
              <button
                type="button"
                onClick={() => { setLogDropdownOpen(!logDropdownOpen); setEmpDropdownOpen(false); setLevelDropdownOpen(false) }}
                className="flex items-center justify-between h-10 px-4 rounded-xl bg-white border border-border-subtle text-sm text-left outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <span className="text-text-primary truncate">
                  {selectedLog ? logFiles.find(f => f.name === selectedLog)?.name : '选择日志'}
                </span>
                <ChevronDown size={16} className={`ml-2 text-text-tertiary transition-transform ${logDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {logDropdownOpen && (
                <div className="absolute z-50 mt-1 min-w-[200px] rounded-lg bg-bg-secondary border border-border-medium shadow-xl max-h-60 overflow-hidden">
                  <div className="max-h-48 overflow-y-auto">
                    {logFiles.map(f => (
                      <button
                        key={f.name}
                        type="button"
                        onClick={() => { setSelectedLog(f.name); setLogDropdownOpen(false) }}
                        className="w-full flex items-center px-4 py-2.5 text-sm text-left hover:bg-bg-tertiary transition-colors whitespace-nowrap"
                      >
                        <span className="text-text-primary truncate">{f.name}</span>
                        <span className="ml-2 text-text-tertiary text-xs shrink-0">{f.size}</span>
                        {f.name === selectedLog && (
                          <span className="ml-auto rounded-lg bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">已选</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Log Level Dropdown */}
            <div ref={levelContainerRef} className="relative">
              <button
                type="button"
                onClick={() => { setLevelDropdownOpen(!levelDropdownOpen); setEmpDropdownOpen(false); setLogDropdownOpen(false) }}
                className="flex items-center justify-between h-10 px-4 rounded-xl bg-white border border-border-subtle text-sm text-left outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <span className="text-text-primary">{logLevel}</span>
                <ChevronDown size={16} className={`ml-2 text-text-tertiary transition-transform ${levelDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {levelDropdownOpen && (
                <div className="absolute z-50 mt-1 min-w-[120px] rounded-lg bg-bg-secondary border border-border-medium shadow-xl overflow-hidden">
                  <div className="max-h-48 overflow-y-auto">
                    {logLevelOptions.map(opt => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => { setLogLevel(opt); setLevelDropdownOpen(false) }}
                        className="w-full flex items-center px-4 py-2.5 text-sm text-left hover:bg-bg-tertiary transition-colors whitespace-nowrap"
                      >
                        <span className="text-text-primary">{opt}</span>
                        {opt === logLevel && (
                          <span className="ml-auto rounded-lg bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">已选</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Page Size Dropdown */}
            <div ref={pageSizeContainerRef} className="relative">
              <button
                type="button"
                onClick={() => { setPageSizeDropdownOpen(!pageSizeDropdownOpen); setEmpDropdownOpen(false); setLogDropdownOpen(false); setLevelDropdownOpen(false) }}
                className="flex items-center justify-between h-10 px-4 rounded-xl bg-white border border-border-subtle text-sm text-left outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <span className="text-text-primary">{pageSize}条/页</span>
                <ChevronDown size={16} className={`ml-2 text-text-tertiary transition-transform ${pageSizeDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {pageSizeDropdownOpen && (
                <div className="absolute z-50 mt-1 min-w-[100px] rounded-lg bg-bg-secondary border border-border-medium shadow-xl overflow-hidden">
                  <div className="max-h-48 overflow-y-auto">
                    {pageSizeOptions.map(opt => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => { setPageSize(opt); setPageSizeDropdownOpen(false) }}
                        className="w-full flex items-center px-4 py-2.5 text-sm text-left hover:bg-bg-tertiary transition-colors whitespace-nowrap"
                      >
                        <span className="text-text-primary">{opt}条/页</span>
                        {opt === pageSize && (
                          <span className="ml-auto rounded-lg bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">已选</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <input
              type="text"
              value={logSearch}
              onChange={e => setLogSearch(e.target.value)}
              placeholder="搜索..."
              className="h-10 px-4 rounded-xl bg-white border border-border-subtle text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-primary focus:ring-2 focus:ring-primary/20"
            />

            <button
              onClick={loadLogEntries}
              className="px-4 py-2 rounded-xl text-sm font-medium text-text-primary bg-white border border-border-subtle hover:border-primary transition-colors"
            >
              刷新
            </button>
          </div>

          <div className="rounded-xl border border-border-subtle bg-bg-secondary overflow-auto h-[calc(100vh-280px)]">
            <div className="overflow-y-auto h-full">
              {logLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 size={20} className="animate-spin text-text-tertiary" />
                </div>
              ) : logEntries.length === 0 ? (
                <div className="flex items-center justify-center py-8 text-sm text-text-tertiary">暂无日志数据</div>
              ) : (
                <div>
                  {logEntries
                      .filter((entry: any) => {
                        if (!logSearch) return true
                        const search = logSearch.toLowerCase()
                        return entry.message?.toLowerCase().includes(search) ||
                          entry.logger?.toLowerCase().includes(search) ||
                          entry.level?.toLowerCase().includes(search) ||
                          entry.timestamp?.toLowerCase().includes(search)
                      })
                      .map((entry: any, idx: number) => (
                      <div key={idx} className={`flex items-start px-4 py-2 border-b border-border-subtle hover:bg-bg-tertiary/50 ${entry.level === 'ERROR' || entry.level === 'FATAL' ? 'border-l-4' : ''} ${entry.level === 'WARN' || entry.level === 'WARNING' ? 'border-l-4' : ''}`}
                        style={
                          entry.level === 'ERROR' || entry.level === 'FATAL' ? { borderLeftColor: '#c62828' } :
                          entry.level === 'WARN' || entry.level === 'WARNING' ? { borderLeftColor: '#f57f17' } : undefined
                        }
                      >
                        <span className="font-mono text-xs text-text-secondary w-36 shrink-0">{entry.timestamp}</span>
                        <span className={`inline-flex items-center justify-center px-2 py-0.5 rounded font-mono text-xs w-16 shrink-0 ml-4 font-bold ${
                            entry.level === 'ERROR' || entry.level === 'FATAL' ? '' :
                            entry.level === 'WARN' || entry.level === 'WARNING' ? '' : 'bg-bg-tertiary'
                          }`}
                          style={
                            entry.level === 'ERROR' || entry.level === 'FATAL' ? { color: '#c62828', backgroundColor: 'rgba(198,40,40,.12)' } :
                            entry.level === 'WARN' || entry.level === 'WARNING' ? { color: '#f57f17', backgroundColor: 'rgba(245,127,23,.12)' } : undefined
                          }
                        >{entry.level}</span>
                        <span className="font-mono text-xs text-text-secondary w-32 shrink-0 ml-4 truncate">{entry.logger}</span>
                        <span className="font-mono text-xs text-text-secondary ml-4 flex-1">
                          {entry.message?.split(/(\b(?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b|\/[a-zA-Z0-9_/.-]*|\b[1-5][0-9]{2}\b)/g).map((part, i) => {
                            if (/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)$/i.test(part)) {
                              return <b key={i} style={{ color: '#1a1816', fontWeight: 600 }}>{part}</b>
                            }
                            if (part.startsWith('/')) {
                              return <span key={i} style={{ color: '#1a1816' }}>{part}</span>
                            }
                            if (/^[1-5][0-9]{2}$/.test(part)) {
                              const code = parseInt(part)
                              let color = '#1a1816'
                              if (code >= 200 && code < 300) color = '#10b981'
                              else if (code >= 300 && code < 400) color = '#f59e0b'
                              else if (code >= 400 && code < 500) color = '#f97316'
                              else if (code >= 500) color = '#ef4444'
                              return <span key={i} style={{ color, fontWeight: 600 }}>{part}</span>
                            }
                            return part
                          })}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {configError && (
        <div className="mb-4 rounded-xl bg-error-bg p-4 border border-error/20">
          <div className="flex items-center gap-2 mb-2 font-medium">
            <AlertCircle size={16} className="text-error" />
            <span className="text-error">配置检查未通过，请修正后再重启网关</span>
            <button onClick={() => setConfigError('')} className="text-error hover:text-error/80 ml-auto"><X size={14} /></button>
          </div>
          <pre className="text-xs font-mono whitespace-pre-wrap text-error/80 bg-error-bg/50 rounded-xl p-3 mt-2">
            {configError}
          </pre>
        </div>
      )}
      {successMsg && (
        <div className="mb-4 rounded-xl bg-success-bg p-3 text-sm text-success flex items-center gap-2 border border-success/20">
          <CheckCircle size={16} />
          {successMsg}
        </div>
      )}

      {/* Blacklist Modal */}
      {blacklistModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="rounded-2xl bg-bg-secondary border border-border-medium shadow-2xl w-[900px] max-h-[80vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-border-subtle flex items-center justify-between">
              <h2 className="text-base font-semibold text-text-primary">黑名单规则管理</h2>
              <button
                onClick={() => setBlacklistModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-bg-tertiary text-text-tertiary hover:text-text-primary hover:bg-bg-secondary transition-all cursor-pointer shadow-sm"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-6">
              <div className="flex items-center justify-between mb-4">
                <button className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium text-white" style={{ background: 'linear-gradient(135deg, #1e6f3f 0%, #166534 100%)' }}>
                  <Plus size={16} />
                  新增规则
                </button>
              </div>
              <div className="flex items-center justify-end mb-4">
                <div className="flex items-center gap-3 mr-auto">
                  <span className="text-sm text-text-secondary">规则类型:</span>
                  <div className="relative" ref={ruleTypeContainerRef}>
                    <button
                      type="button"
                      onClick={() => setRuleTypeDropdownOpen(!ruleTypeDropdownOpen)}
                      className="flex items-center justify-between h-9 px-3 rounded-xl bg-bg-tertiary border border-border-subtle text-sm text-text-primary outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20 min-w-[120px]"
                    >
                      <span>{ruleTypeValue || '请选择'}</span>
                      <ChevronDown size={14} className={`text-text-tertiary transition-transform ${ruleTypeDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {ruleTypeDropdownOpen && (
                      <div className="absolute z-50 mt-1 min-w-[140px] rounded-lg bg-bg-secondary border border-border-medium shadow-xl overflow-hidden">
                        {['全部', '域名', 'URL', '关键词', 'IP地址', '文件类型'].map(opt => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => { setRuleTypeValue(opt); setRuleTypeDropdownOpen(false) }}
                            className="w-full flex items-center px-3 py-2 text-sm text-left hover:bg-bg-tertiary transition-colors"
                          >
                            <span className="text-text-primary">{opt}</span>
                            {opt === ruleTypeValue && (
                              <span className="ml-auto rounded-lg bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">已选</span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="text-sm text-text-secondary ml-4">状态:</span>
                  <div className="relative" ref={statusContainerRef}>
                    <button
                      type="button"
                      onClick={() => setStatusDropdownOpen(!statusDropdownOpen)}
                      className="flex items-center justify-between h-9 px-3 rounded-xl bg-bg-tertiary border border-border-subtle text-sm text-text-primary outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20 min-w-[100px]"
                    >
                      <span>{statusValue || '请选择'}</span>
                      <ChevronDown size={14} className={`text-text-tertiary transition-transform ${statusDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {statusDropdownOpen && (
                      <div className="absolute z-50 mt-1 min-w-[120px] rounded-lg bg-bg-secondary border border-border-medium shadow-xl overflow-hidden">
                        {['全部', '启用', '停用'].map(opt => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => { setStatusValue(opt); setStatusDropdownOpen(false) }}
                            className="w-full flex items-center px-3 py-2 text-sm text-left hover:bg-bg-tertiary transition-colors"
                          >
                            <span className="text-text-primary">{opt}</span>
                            {opt === statusValue && (
                              <span className="ml-auto rounded-lg bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">已选</span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => { setRuleTypeValue('全部'); setStatusValue('全部') }}
                  className="px-4 py-2.5 rounded-xl text-sm font-medium text-text-secondary bg-bg-tertiary border border-border-subtle hover:text-text-primary transition-all"
                >
                  重置筛选
                </button>
              </div>
              <div className="rounded-xl border border-border-subtle overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-bg-tertiary border-b border-border-subtle">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">规则类型</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">黑名单内容</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">说明</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">状态</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">创建人</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">更新时间</th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-text-tertiary">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-text-tertiary">暂无数据</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}