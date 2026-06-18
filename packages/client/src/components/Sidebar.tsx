import { useState, useEffect, useRef } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { getMe, changePassword, logout } from '../lib/api'
import type { AuthUser } from '../lib/api'
import Brand from './Brand'
import {
  LayoutDashboard,
  MessageSquare,
  Clock,
  Bot,
  Zap,
  Cpu,
  Server,
  Settings,
  User,
  KeyRound,
  LogOut,
  X,
  Eye,
  EyeOff,
  Loader2,
  ChevronDown,
  Menu,
} from 'lucide-react'

interface NavItem {
  to: string
  icon: React.ElementType
  label: string
  adminOnly?: boolean
}

interface NavSection {
  label: string
  items: NavItem[]
}

const navSections: NavSection[] = [
  {
    label: '',
    items: [
      { to: '/', icon: LayoutDashboard, label: '首页' },
      { to: '/chat', icon: MessageSquare, label: '对话历史' },
      { to: '/cron', icon: Clock, label: '定时任务' },
    ],
  },
  {
    label: '管理',
    items: [
      { to: '/employees', icon: Bot, label: '员工设置', adminOnly: true },
      { to: '/skills', icon: Zap, label: '技能管理', adminOnly: true },
      { to: '/mcp', icon: Server, label: 'MCP 服务', adminOnly: true },
      { to: '/models', icon: Cpu, label: '模型配置', adminOnly: true },
      { to: '/settings', icon: Settings, label: '系统设置', adminOnly: true },
    ],
  },
]

interface SidebarProps {
  collapsed?: boolean
  variant?: 'rail' | 'drawer'
  onNavigate?: () => void
}

export default function Sidebar({ collapsed = false, variant = 'rail', onNavigate }: SidebarProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const [user, setUser] = useState<AuthUser | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [pwdModalOpen, setPwdModalOpen] = useState(false)
  const [oldPwd, setOldPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [pwdError, setPwdError] = useState('')
  const [pwdSuccess, setPwdSuccess] = useState('')
  const [pwdLoading, setPwdLoading] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(collapsed)
  const menuRef = useRef<HTMLDivElement>(null)
  const isDrawer = variant === 'drawer'
  const effectiveCollapsed = isDrawer ? false : sidebarCollapsed

  const isAdmin = user?.role === 'admin'
  console.log('[Sidebar] user:', JSON.stringify(user), 'isAdmin:', isAdmin)

  useEffect(() => {
    setSidebarCollapsed(collapsed)
  }, [collapsed])

  useEffect(() => {
    getMe()
      .then(u => {
        console.log('[Sidebar] getMe() success, user:', u)
        setUser(u)
      })
      .catch(err => {
        console.error('[Sidebar] getMe() failed:', err)
      })
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [menuOpen])

  // Handle "对话历史" click - navigate to chat page with unified history view
  // Append timestamp to force React Router to treat it as a new location
  const handleHistoryClick = () => {
    navigate('/chat?t=' + Date.now())
    onNavigate?.()
  }

  const openPwdModal = () => {
    setMenuOpen(false)
    setOldPwd('')
    setNewPwd('')
    setConfirmPwd('')
    setPwdError('')
    setPwdSuccess('')
    setShowOld(false)
    setShowNew(false)
    setPwdModalOpen(true)
  }

  const handleChangePwd = async () => {
    setPwdError('')
    setPwdSuccess('')
    if (!oldPwd) { setPwdError('请输入旧密码'); return }
    if (newPwd.length < 6) { setPwdError('新密码至少需要 6 个字符'); return }
    if (newPwd !== confirmPwd) { setPwdError('两次输入的新密码不一致'); return }
    setPwdLoading(true)
    try {
      await changePassword(oldPwd, newPwd)
      setPwdSuccess('密码修改成功')
      setTimeout(() => setPwdModalOpen(false), 1500)
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '修改失败'
      setPwdError(msg.includes('旧密码不正确') ? '旧密码不正确' : msg)
    } finally {
      setPwdLoading(false)
    }
  }

  return (
    <>
      {/* Modern 3D Glass Sidebar */}
      <aside
        className={`flex flex-col bg-glass backdrop-blur-xl border border-border-highlight
          shadow-[0_8px_32px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)]
          transition-all duration-300 ease-out
          ${isDrawer ? 'h-[calc(100vh-16px)] my-2 ml-2 rounded-2xl w-[min(82vw,288px)]' : `h-[calc(100vh-32px)] my-4 ml-4 rounded-2xl ${effectiveCollapsed ? 'w-[72px]' : 'w-64'}`}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-5">
          {!effectiveCollapsed && <Brand gradient="sunset" />}
          {effectiveCollapsed && (
            <div className="flex w-full items-center justify-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-orange-400 to-orange-600 text-sm font-bold text-white shadow-lg shadow-orange-500/20">
                AI
              </div>
            </div>
          )}
          {!isDrawer && (
            <button
              onClick={() => setSidebarCollapsed(!effectiveCollapsed)}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-bg-secondary/80 backdrop-blur border border-border-subtle text-text-tertiary hover:text-primary hover:bg-bg-secondary transition-all cursor-pointer shadow-sm"
            >
              <Menu size={15} />
            </button>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-0.5">
          {navSections.map(section => (
            <div key={section.label}>
              {!effectiveCollapsed && section.label && (
                <div className="mb-2 mt-4 px-3 flex items-center gap-2">
                  <div className="h-px flex-1 bg-gradient-to-r from-border-subtle to-transparent" />
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary">{section.label}</span>
                  <div className="h-px flex-1 bg-gradient-to-l from-border-subtle to-transparent" />
                </div>
              )}
              {section.items.map(item => {
                if (item.adminOnly && !isAdmin) return null

                const Icon = item.icon
                const isActive = location.pathname === item.to ||
                  (item.to !== '/' && location.pathname.startsWith(item.to))

                // Special handling for "对话历史" - navigate to most recent session
                const isHistoryItem = item.label === '对话历史'
                const isHistoryActive = isHistoryItem && location.pathname === '/chat'

                return (
                  <div key={item.to}>
                    {isHistoryItem ? (
                      <button
                        onClick={handleHistoryClick}
                        className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all duration-200 w-full ${
                          isHistoryActive
                            ? 'bg-gradient-to-r from-primary to-primary-dark font-semibold shadow-lg shadow-primary-shadow'
                            : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary'
                        }`}
                        title={effectiveCollapsed ? item.label : undefined}
                      >
                        {isHistoryActive && (
                          <div className="absolute inset-0 rounded-xl bg-gradient-to-r from-primary to-primary-dark opacity-100" />
                        )}
                        <Icon size={18} className={`shrink-0 relative z-10 transition-transform duration-200 ${isHistoryActive ? '!text-white' : 'group-hover:scale-110'}`} />
                        {!effectiveCollapsed && (
                          <span className={`relative z-10 ${isHistoryActive ? '!text-white' : ''}`}>{item.label}</span>
                        )}
                      </button>
                    ) : (
                      <NavLink
                        to={item.to}
                        onClick={onNavigate}
                        className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all duration-200 ${
                          isActive
                            ? 'bg-gradient-to-r from-primary to-primary-dark text-white font-semibold shadow-lg shadow-primary-shadow'
                            : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary'
                        }`}
                        title={effectiveCollapsed ? item.label : undefined}
                      >
                        {isActive && (
                          <div className="absolute inset-0 rounded-xl bg-gradient-to-r from-primary to-primary-dark opacity-100" />
                        )}
                        <Icon size={18} className={`shrink-0 relative z-10 transition-transform duration-200 ${isActive ? '' : 'group-hover:scale-110'}`} />
                        {!effectiveCollapsed && (
                          <span className="flex-1 relative z-10">{item.label}</span>
                        )}
                      </NavLink>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </nav>

        {/* User Profile */}
        <div className={`relative px-3 py-4 ${effectiveCollapsed ? 'px-2 py-2' : ''}`} ref={menuRef}>
          <div className={`border-t border-border-subtle ${effectiveCollapsed ? 'pt-2' : 'mt-2 pt-4'}`}>
            <button
              onClick={() => setMenuOpen(!menuOpen)}
              className={`flex items-center gap-3 rounded-xl px-2 py-2.5 transition-all duration-200 cursor-pointer ${
                menuOpen
                  ? 'bg-bg-tertiary border border-border-subtle'
                  : 'hover:bg-bg-tertiary border border-transparent'
              } ${effectiveCollapsed ? 'w-full justify-center' : 'w-full'}`}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary-dark text-xs font-semibold text-white shadow-md shadow-primary-shadow">
                <User size={18} />
              </div>
              {!effectiveCollapsed && (
                <>
                  <div className="text-left min-w-0 flex-1">
                    <div className="text-sm font-semibold text-text-primary truncate">{user?.username ?? 'Admin'}</div>
                    <div className="text-xs text-text-secondary truncate">{user?.email ?? ''}</div>
                  </div>
                  <ChevronDown size={16} className={`text-text-tertiary transition-transform duration-200 ${menuOpen ? 'rotate-180' : ''}`} />
                </>
              )}
            </button>

            {/* User Dropdown */}
            {menuOpen && (
              <div
                className={`absolute rounded-xl bg-bg-secondary/95 backdrop-blur-xl border border-border-subtle shadow-xl py-1.5 z-50 ${
                  effectiveCollapsed
                    ? 'left-full top-0 ml-2 w-48'
                    : 'bottom-full left-3 right-3 mb-2'
                }`}
              >
                {!effectiveCollapsed && (
                  <>
                    <NavLink
                      to="/profile"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2.5 mx-1.5 text-sm text-text-secondary hover:bg-bg-tertiary hover:text-primary rounded-lg transition-all"
                    >
                      <User size={15} />
                      用户中心
                    </NavLink>
                    <div className="my-1.5 border-t border-border-subtle mx-3" />
                    <button
                      onClick={() => logout()}
                      className="flex w-full items-center gap-2.5 px-4 py-2.5 mx-1.5 text-sm text-error hover:bg-error-bg rounded-lg transition-all"
                    >
                      <LogOut size={15} />
                      退出登录
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Password Modal */}
      {pwdModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg-primary/60 backdrop-blur-sm">
          <div className="w-96 rounded-2xl bg-bg-secondary/90 backdrop-blur-xl border border-border-subtle p-6 shadow-xl animate-slide-up">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary-dark">
                  <KeyRound size={18} className="text-white" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-text-primary">修改密码</h3>
                  <p className="text-xs text-text-secondary">更新您的账户密码</p>
                </div>
              </div>
              <button onClick={() => setPwdModalOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-bg-tertiary text-text-tertiary hover:text-text-primary hover:bg-bg-secondary transition-all cursor-pointer shadow-sm">
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-text-secondary mb-1.5">旧密码</label>
                <div className="relative">
                  <input
                    type={showOld ? 'text' : 'password'}
                    value={oldPwd}
                    onChange={e => setOldPwd(e.target.value)}
                    className="w-full rounded-xl bg-bg-tertiary border border-border-medium px-4 py-3 text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                    placeholder="请输入旧密码"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOld(!showOld)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary cursor-pointer"
                  >
                    {showOld ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-secondary mb-1.5">新密码</label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    value={newPwd}
                    onChange={e => setNewPwd(e.target.value)}
                    className="w-full rounded-xl bg-bg-tertiary border border-border-medium px-4 py-3 text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                    placeholder="至少 6 个字符"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew(!showNew)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-tertiary hover:text-text-primary cursor-pointer"
                  >
                    {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-secondary mb-1.5">确认新密码</label>
                <input
                  type={showNew ? 'text' : 'password'}
                  value={confirmPwd}
                  onChange={e => setConfirmPwd(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleChangePwd()}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-medium px-4 py-3 text-sm text-text-primary placeholder:text-text-tertiary focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                  placeholder="再次输入新密码"
                />
              </div>

              {pwdError && (
                <div className="rounded-xl bg-error-bg border border-error/20 px-4 py-3 text-xs text-error">
                  {pwdError}
                </div>
              )}
              {pwdSuccess && (
                <div className="rounded-xl bg-success-bg border border-success/20 px-4 py-3 text-xs text-success">
                  {pwdSuccess}
                </div>
              )}

              <button
                onClick={handleChangePwd}
                disabled={pwdLoading}
                className="w-full rounded-xl bg-gradient-to-r from-primary to-primary-dark py-3 text-sm font-semibold text-white shadow-lg shadow-primary-shadow hover:shadow-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                {pwdLoading && <Loader2 size={16} className="animate-spin" />}
                确认修改
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
