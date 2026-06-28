import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bot, Loader2, Mail, Lock, User, ArrowRight } from 'lucide-react'
import { login, register, fetchJSON } from '../lib/api'

interface AuthStatus {
  hasPasswordLogin?: boolean
  hasRegistration?: boolean
  sso?: { enabled?: boolean; beginUrl?: string }
  localLogin?: { enabled?: boolean }
}

export default function Login() {
  const navigate = useNavigate()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<AuthStatus | null>(null)

  useEffect(() => {
    fetchJSON<AuthStatus>('/api/auth/status')
      .then(setStatus)
      .catch(() => setStatus(null))
  }, [])

  const ssoEnabled = !!status?.sso?.enabled
  const localEnabled = !!status?.localLogin?.enabled
  // 状态未返回前默认显示本地表单，避免 SSO-only 场景下短暂空白闪烁。
  const showLocalForm = localEnabled || !status

  const beginSso = () => {
    window.location.href = status?.sso?.beginUrl || '/api/auth/sso'
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (mode === 'register') {
      if (!email.endsWith('@hkbea.com')) {
        setError('仅支持 hkbea.com 邮箱注册')
        return
      }
    }

    setLoading(true)

    try {
      if (mode === 'login') {
        await login(username, password)
      } else {
        await register(username, email, password)
      }
      navigate('/')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '登录失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  const switchMode = (m: 'login' | 'register') => {
    setMode(m)
    setError('')
  }

  return (
    <div
      className="relative flex min-h-screen items-center justify-center overflow-hidden"
      style={{
        background: '#f5f4f2',
      }}
    >
      {/* ── Background decorative blobs ── */}
      <div
        className="pointer-events-none fixed inset-0 z-0"
        style={{ overflow: 'hidden' }}
      >
        <div
          className="absolute -right-20 -top-20 w-[500px] h-[500px] rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(249,115,22,0.06) 0%, transparent 70%)',
            filter: 'blur(40px)',
          }}
        />
        <div
          className="absolute -bottom-32 -left-20 w-[600px] h-[600px] rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(249,115,22,0.04) 0%, transparent 70%)',
            filter: 'blur(50px)',
          }}
        />
      </div>

      {/* ── Card ── */}
      <div
        className="relative z-10 w-full max-w-[440px] rounded-3xl p-10 backdrop-blur-2xl"
        style={{
          background: 'rgba(255, 255, 255, 0.72)',
          border: '1px solid rgba(255, 255, 255, 0.9)',
          boxShadow: `
            0 8px 32px rgba(249, 115, 22, 0.08),
            0 2px 8px rgba(20, 10, 5, 0.04),
            inset 0 1px 0 rgba(255, 255, 255, 0.9),
            inset 0 -1px 0 rgba(249, 115, 22, 0.04)
          `,
        }}
      >
        {/* ── Top highlight line ── */}
        <div
          className="absolute inset-x-10 -top-px h-px rounded-t-3xl"
          style={{
            background: 'linear-gradient(90deg, transparent, rgba(249,115,22,0.4), transparent)',
          }}
        />

        {/* ── Logo ── */}
        <div className="mb-8 flex flex-col items-center gap-3">
          <div
            className="relative flex h-16 w-16 items-center justify-center rounded-2xl shadow-lg"
            style={{
              background: 'linear-gradient(135deg, #fb923c 0%, #f97316 50%, #ea580c 100%)',
              boxShadow: '0 8px 24px rgba(249,115,22,0.3), 0 2px 8px rgba(249,115,22,0.2), inset 0 1px 0 rgba(255,255,255,0.3)',
            }}
          >
            <Bot className="h-8 w-8 text-white" />
          </div>

          <h1
            className="text-2xl font-bold"
            style={{
              background: 'linear-gradient(135deg, #f97316 0%, #ea580c 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
            }}
          >
            AI 员工平台
          </h1>
          <p className="text-sm text-[#8b8580]">智能协作 · 高效办公</p>
        </div>

        {/* ── SSO: AI Portal 登录入口 ── */}
        {ssoEnabled && (
          <div className="mb-6">
            <button
              type="button"
              onClick={beginSso}
              className="flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-semibold transition-all duration-200 cursor-pointer"
              style={{
                background: 'linear-gradient(135deg, #fb923c 0%, #f97316 50%, #ea580c 100%)',
                color: '#fff',
                boxShadow: '0 6px 20px rgba(249,115,22,0.25), inset 0 1px 0 rgba(255,255,255,0.2)',
              }}
            >
              使用 AI Portal 登录
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* ── Tabs ── */}
        {showLocalForm && (
        <div
          className="mb-7 flex rounded-2xl p-1.5"
          style={{
            background: 'rgba(249,115,22,0.05)',
            border: '1px solid rgba(249,115,22,0.08)',
          }}
        >
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => switchMode(m)}
              className="flex-1 rounded-xl py-2.5 text-sm font-semibold transition-all duration-200 cursor-pointer"
              style={{
                ...(mode === m
                  ? {
                      background: 'linear-gradient(135deg, #f97316, #ea580c)',
                      color: '#fff',
                      boxShadow: '0 4px 12px rgba(249,115,22,0.25)',
                    }
                  : {
                      color: '#8b8580',
                      background: 'transparent',
                    }),
              }}
              onMouseEnter={(e) => {
                if (mode !== m) {
                  e.currentTarget.style.background = 'rgba(249,115,22,0.08)'
                  e.currentTarget.style.color = '#f97316'
                }
              }}
              onMouseLeave={(e) => {
                if (mode !== m) {
                  e.currentTarget.style.background = 'transparent'
                  e.currentTarget.style.color = '#8b8580'
                }
              }}
            >
              {m === 'login' ? '登录' : '注册'}
            </button>
          ))}
        </div>
        )}

        {/* ── Error ── */}
        {error && (
          <div
            className="mb-5 flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm"
            style={{
              background: 'rgba(239,68,68,0.06)',
              border: '1px solid rgba(239,68,68,0.15)',
              color: '#ef4444',
            }}
          >
            <span className="flex-1">{error}</span>
            <button
              onClick={() => setError('')}
              className="text-lg leading-none opacity-60 hover:opacity-100 cursor-pointer"
            >
              ×
            </button>
          </div>
        )}

        {/* ── Form ── */}
        {showLocalForm && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Username */}
          <div>
            <label
              className="mb-1.5 block text-xs font-semibold"
              style={{ color: '#5a5450' }}
            >
              用户标识
            </label>
            <div className="relative">
              <div
                className="absolute left-4 top-1/2 -translate-y-1/2"
                style={{ color: '#8b8580' }}
              >
                <User className="h-4 w-4" />
              </div>
              <input
                type="text"
                name="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full rounded-2xl py-3.5 pl-11 pr-4 text-sm transition-all duration-200 focus:outline-none"
                style={{
                  background: '#fff',
                  border: '1px solid rgba(20,10,5,0.08)',
                  color: '#1a1816',
                }}
                placeholder={mode === 'login' ? '用户名或邮箱' : '设置用户名'}
                onFocus={(e) => {
                  e.target.style.borderColor = 'rgba(249,115,22,0.5)'
                  e.target.style.boxShadow = '0 0 0 3px rgba(249,115,22,0.08), 0 4px 16px rgba(249,115,22,0.08)'
                }}
                onBlur={(e) => {
                  e.target.style.borderColor = 'rgba(20,10,5,0.08)'
                  e.target.style.boxShadow = 'none'
                }}
              />
            </div>
          </div>

          {/* Email (register only) */}
          {mode === 'register' && (
            <div style={{ animation: 'slideDown 0.2s ease-out' }}>
              <label
                className="mb-1.5 block text-xs font-semibold"
                style={{ color: '#5a5450' }}
              >
                邮箱
              </label>
              <div className="relative">
                <div
                  className="absolute left-4 top-1/2 -translate-y-1/2"
                  style={{ color: '#8b8580' }}
                >
                  <Mail className="h-4 w-4" />
                </div>
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full rounded-2xl py-3.5 pl-11 pr-4 text-sm transition-all duration-200 focus:outline-none"
                  style={{
                    background: '#fff',
                    border: '1px solid rgba(20,10,5,0.08)',
                    color: '#1a1816',
                  }}
                  placeholder="name@hkbea.com"
                  onFocus={(e) => {
                    e.target.style.borderColor = 'rgba(249,115,22,0.5)'
                    e.target.style.boxShadow = '0 0 0 3px rgba(249,115,22,0.08), 0 4px 16px rgba(249,115,22,0.08)'
                  }}
                  onBlur={(e) => {
                    e.target.style.borderColor = 'rgba(20,10,5,0.08)'
                    e.target.style.boxShadow = 'none'
                  }}
                />
              </div>
            </div>
          )}

          {/* Password */}
          <div>
            <label
              className="mb-1.5 block text-xs font-semibold"
              style={{ color: '#5a5450' }}
            >
              密码
            </label>
            <div className="relative">
              <div
                className="absolute left-4 top-1/2 -translate-y-1/2"
                style={{ color: '#8b8580' }}
              >
                <Lock className="h-4 w-4" />
              </div>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full rounded-2xl py-3.5 pl-11 pr-4 text-sm transition-all duration-200 focus:outline-none"
                style={{
                  background: '#fff',
                  border: '1px solid rgba(20,10,5,0.08)',
                  color: '#1a1816',
                }}
                placeholder="输入密码"
                onFocus={(e) => {
                  e.target.style.borderColor = 'rgba(249,115,22,0.5)'
                  e.target.style.boxShadow = '0 0 0 3px rgba(249,115,22,0.08), 0 4px 16px rgba(249,115,22,0.08)'
                }}
                onBlur={(e) => {
                  e.target.style.borderColor = 'rgba(20,10,5,0.08)'
                  e.target.style.boxShadow = 'none'
                }}
              />
            </div>
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-semibold transition-all duration-200 disabled:cursor-not-allowed"
            style={{
              background: 'linear-gradient(135deg, #fb923c 0%, #f97316 50%, #ea580c 100%)',
              color: '#fff',
              boxShadow: '0 6px 20px rgba(249,115,22,0.25), inset 0 1px 0 rgba(255,255,255,0.2)',
              opacity: loading ? 0.7 : 1,
            }}
            onMouseEnter={(e) => {
              if (!loading) {
                e.currentTarget.style.transform = 'translateY(-1px)'
                e.currentTarget.style.boxShadow = '0 10px 32px rgba(249,115,22,0.35), inset 0 1px 0 rgba(255,255,255,0.2)'
              }
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 6px 20px rgba(249,115,22,0.25), inset 0 1px 0 rgba(255,255,255,0.2)'
            }}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                处理中...
              </>
            ) : (
              <>
                {mode === 'login' ? '登录' : '注册账号'}
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
        )}

        {/* ── Footer ── */}
        <p className="mt-6 text-center text-xs" style={{ color: '#8b8580' }}>
          登录即表示您同意{' '}
          <a
            href="#"
            className="font-medium transition-colors hover:underline"
            style={{ color: '#f97316' }}
          >
            服务条款
          </a>{' '}
          和{' '}
          <a
            href="#"
            className="font-medium transition-colors hover:underline"
            style={{ color: '#f97316' }}
          >
            隐私政策
          </a>
        </p>
      </div>

      <style>{`
        @keyframes slideDown {
          from { opacity: 0; transform: translateY(-6px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  )
}
