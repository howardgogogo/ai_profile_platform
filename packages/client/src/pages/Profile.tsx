import { useState, useEffect } from 'react'
import { Loader2, ArrowLeft } from 'lucide-react'
import { getMe, type AuthUser } from '../lib/api'
import { useNavigate } from 'react-router-dom'

export default function Profile() {
  const navigate = useNavigate()
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    loadUser()
  }, [])

  const loadUser = async () => {
    try {
      const data = await getMe()
      setUser(data)
    } catch (err: any) {
      setError(err?.message || '获取用户信息失败')
    } finally {
      setLoading(false)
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
    <div className="flex items-start justify-center h-full px-4">
      <div className="flex flex-col items-start h-[calc(100vh-32px)] w-[600px]">
        {/* Back Button - aligned with card */}
        <div className="pt-4 pb-2">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-text-secondary hover:bg-bg-tertiary hover:text-primary transition-all"
          >
            <ArrowLeft size={16} />
            返回主页
          </button>
        </div>

        {/* Card */}
        <div className="flex-1 w-full rounded-2xl bg-glass backdrop-blur-xl border border-border-highlight shadow-[0_8px_32px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)]" />
      </div>
    </div>
  )
}
