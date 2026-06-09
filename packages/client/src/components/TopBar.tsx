import { Settings, LogOut } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { logout } from '../lib/api'

export default function TopBar() {
  const navigate = useNavigate()

  return (
    <header className="flex h-14 items-center justify-between bg-gradient-to-r from-bg-secondary to-bg-secondary/95 backdrop-blur-md px-6 border-b border-border-subtle shadow-sm">
      {/* Left - Page title area with gradient accent */}
      <div className="flex items-center gap-3">
        <div className="h-6 w-1 rounded-full bg-gradient-to-b from-primary to-primary/30" />
        <span className="text-sm font-medium text-text-secondary">AI员工平台</span>
      </div>

      {/* Right side */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => navigate('/settings')}
          className="flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm text-text-secondary hover:bg-bg-tertiary hover:text-primary transition-all duration-200 border border-border-subtle hover:border-primary/30 shadow-sm hover:shadow-md hover:shadow-primary/10 cursor-pointer"
          title="系统设置"
        >
          <Settings size={18} />
          <span className="hidden lg:inline">设置</span>
        </button>

        <button
          onClick={() => logout()}
          className="flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm text-error hover:bg-error-bg hover:text-error transition-all border border-transparent hover:border-error/20 shadow-sm hover:shadow-md cursor-pointer"
          title="退出登录"
        >
          <LogOut size={18} />
          <span className="hidden lg:inline">退出</span>
        </button>
      </div>
    </header>
  )
}
