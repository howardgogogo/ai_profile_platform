import { useState, useEffect } from 'react'
import { Loader2, ArrowLeft } from 'lucide-react'
import { getMe, type AuthUser } from '../lib/api'
import { useNavigate } from 'react-router-dom'

export default function Profile() {
  const navigate = useNavigate()
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    name: '',
    email: '',
    dingtalk: '',
    organization: '',
    department: '',
    position: '',
    phone: '',
  })
  const [errors, setErrors] = useState({ name: '', email: '', dingtalk: '' })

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
    <div className="flex min-h-full items-start justify-center px-3 sm:px-4">
      <div className="flex min-h-[calc(100vh-32px)] w-full max-w-[600px] flex-col items-start">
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
        <div className="flex-1 w-full rounded-2xl bg-glass backdrop-blur-xl border border-border-highlight shadow-[0_8px_32px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] p-4 sm:p-8">
          <h1 className="text-2xl font-bold bg-gradient-to-r from-orange-500 to-amber-500 bg-clip-text text-transparent">用户中心</h1>
          <p className="text-base text-text-secondary mt-1">请确认个人信息</p>

          <form className="mt-8 space-y-6">
            {/* Row 1: 姓名 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">姓名<span className="text-red-500">*</span></span>
              <input
                type="text"
                placeholder="请输入姓名"
                value={form.name}
                onChange={e => {
                  setForm({ ...form, name: e.target.value })
                  setErrors({ ...errors, name: '' })
                }}
                className={`w-full min-w-0 flex-1 rounded-xl bg-bg-tertiary border px-3 py-2.5 text-sm text-text-primary outline-none focus:ring-2 ${
                  errors.name
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                    : 'border-border-subtle focus:border-primary focus:ring-primary/20'
                }`}
              />
              {errors.name && <span className="text-sm text-red-500 sm:ml-2">必填</span>}
            </div>
            {/* Row 2: 邮箱 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">邮箱<span className="text-red-500">*</span></span>
              <input
                type="text"
                placeholder="请输入邮箱"
                value={form.email}
                onChange={e => {
                  setForm({ ...form, email: e.target.value })
                  setErrors({ ...errors, email: '' })
                }}
                className={`w-full min-w-0 flex-1 rounded-xl bg-bg-tertiary border px-3 py-2.5 text-sm text-text-primary outline-none focus:ring-2 ${
                  errors.email
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                    : 'border-border-subtle focus:border-primary focus:ring-primary/20'
                }`}
              />
              {errors.email && <span className="text-sm text-red-500 sm:ml-2">必填</span>}
            </div>
            {/* Row 2.5: 钉钉号 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">钉钉号<span className="text-red-500">*</span></span>
              <input
                type="text"
                placeholder="请输入钉钉号"
                value={form.dingtalk}
                onChange={e => {
                  setForm({ ...form, dingtalk: e.target.value })
                  setErrors({ ...errors, dingtalk: '' })
                }}
                className={`w-full min-w-0 flex-1 rounded-xl bg-bg-tertiary border px-3 py-2.5 text-sm text-text-primary outline-none focus:ring-2 ${
                  errors.dingtalk
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                    : 'border-border-subtle focus:border-primary focus:ring-primary/20'
                }`}
              />
              {errors.dingtalk && <span className="text-sm text-red-500 sm:ml-2">必填</span>}
            </div>
            {/* Row 3: 机构 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">机构</span>
              <input
                type="text"
                placeholder="请输入机构"
                value={form.organization}
                onChange={e => setForm({ ...form, organization: e.target.value })}
                className="w-full min-w-0 flex-1 rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            {/* Row 4: 部门 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">部门</span>
              <input
                type="text"
                placeholder="请输入部门"
                value={form.department}
                onChange={e => setForm({ ...form, department: e.target.value })}
                className="w-full min-w-0 flex-1 rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            {/* Row 5: 职务 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">职务</span>
              <input
                type="text"
                placeholder="请输入职务"
                value={form.position}
                onChange={e => setForm({ ...form, position: e.target.value })}
                className="w-full min-w-0 flex-1 rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            {/* Row 6: 办公电话 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">办公电话</span>
              <input
                type="text"
                placeholder="请输入办公电话"
                value={form.phone}
                onChange={e => setForm({ ...form, phone: e.target.value })}
                className="w-full min-w-0 flex-1 rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            {/* Buttons */}
            <div className="flex flex-col-reverse gap-3 pt-4 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setErrors({ name: '', email: '', dingtalk: '' })}
                className="px-6 py-2.5 rounded-xl border border-border-subtle text-sm font-medium text-text-secondary hover:text-text-primary transition-all"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const newErrors = { name: '', email: '', dingtalk: '' }
                  if (!form.name.trim()) newErrors.name = 'required'
                  if (!form.email.trim()) newErrors.email = 'required'
                  if (!form.dingtalk.trim()) newErrors.dingtalk = 'required'
                  setErrors(newErrors)
                  if (newErrors.name || newErrors.email || newErrors.dingtalk) return
                }}
                className="px-6 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md gradient-primary hover:shadow-lg transition-all"
              >
                保存
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
