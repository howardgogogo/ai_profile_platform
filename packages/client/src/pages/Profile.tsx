import { useState, useEffect } from 'react'
import { Loader2, ArrowLeft } from 'lucide-react'
import { getMe, updateProfile, type AuthUser } from '../lib/api'
import { useToast } from '../components/ToastProvider'
import { useNavigate } from 'react-router-dom'

// 与后端 credentials/控制器一致的邮箱格式校验，前后端规则统一。
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim())
}

export default function Profile() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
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
      // 用已有资料回显表单
      setForm({
        name: data.name || '',
        email: data.email || '',
        dingtalk: data.dingtalk || '',
        organization: data.organization || '',
        department: data.department || '',
        position: data.position || '',
        phone: data.phone || '',
      })
    } catch (err: any) {
      setError(err?.message || '获取用户信息失败')
    } finally {
      setLoading(false)
    }
  }

  const handleSave = async () => {
    const newErrors = { name: '', email: '', dingtalk: '' }
    if (!form.name.trim()) newErrors.name = 'required'
    if (!form.email.trim()) newErrors.email = 'required'
    else if (!isValidEmail(form.email)) newErrors.email = 'invalid'
    if (!form.dingtalk.trim()) newErrors.dingtalk = 'required'
    setErrors(newErrors)
    if (newErrors.name || newErrors.email || newErrors.dingtalk) return

    setSaving(true)
    try {
      const updated = await updateProfile(form)
      setUser(updated)
      showToast({ message: '保存成功', type: 'success' })
    } catch (err: any) {
      showToast({ message: err?.message || '保存失败', type: 'error' })
    } finally {
      setSaving(false)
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
    <div className="flex h-full items-start justify-center px-3 sm:px-4">
      <div className="flex h-full w-full max-w-[600px] flex-col items-start">
        {/* Back Button - aligned with card */}
        <div className="pt-3 pb-1 shrink-0">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-text-secondary hover:bg-bg-tertiary hover:text-primary transition-all"
          >
            <ArrowLeft size={16} />
            返回主页
          </button>
        </div>

        {/* Card */}
        <div className="flex-1 min-h-0 w-full flex flex-col rounded-2xl bg-glass backdrop-blur-xl border border-border-highlight shadow-[0_8px_32px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] p-4 sm:p-6">
          <h1 className="text-2xl font-bold bg-gradient-to-r from-orange-500 to-amber-500 bg-clip-text text-transparent shrink-0">用户中心</h1>
          <p className="text-sm text-text-secondary mt-1 shrink-0">请确认个人信息</p>

          <form className="mt-5 space-y-3 overflow-y-auto pr-1 flex-1 min-h-0">
            {/* Row 1: 姓名 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">姓名<span className="text-red-500">*</span></span>
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  placeholder="请输入姓名"
                  value={form.name}
                  onChange={e => {
                    setForm({ ...form, name: e.target.value })
                    setErrors({ ...errors, name: '' })
                  }}
                  className={`w-full rounded-xl bg-bg-tertiary border px-3 py-2.5 text-sm text-text-primary outline-none focus:ring-2 ${
                    errors.name
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-border-subtle focus:border-primary focus:ring-primary/20'
                  }`}
                />
                {errors.name && <p className="mt-1 text-xs text-red-500 text-left">必填</p>}
              </div>
            </div>
            {/* Row 2: 邮箱 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">邮箱<span className="text-red-500">*</span></span>
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  placeholder="请输入邮箱"
                  value={form.email}
                  onChange={e => {
                    setForm({ ...form, email: e.target.value })
                    setErrors({ ...errors, email: '' })
                  }}
                  onBlur={() => {
                    if (form.email.trim() && !isValidEmail(form.email)) {
                      setErrors({ ...errors, email: 'invalid' })
                    }
                  }}
                  className={`w-full rounded-xl bg-bg-tertiary border px-3 py-2.5 text-sm text-text-primary outline-none focus:ring-2 ${
                    errors.email
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-border-subtle focus:border-primary focus:ring-primary/20'
                  }`}
                />
                {errors.email && (
                  <p className="mt-1 text-xs text-red-500 text-left">
                    {errors.email === 'invalid' ? '邮箱格式不正确' : '必填'}
                  </p>
                )}
              </div>
            </div>
            {/* Row 2.5: 钉钉号 */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-sm text-text-primary sm:w-24">钉钉号<span className="text-red-500">*</span></span>
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  placeholder="请输入钉钉号"
                  value={form.dingtalk}
                  onChange={e => {
                    setForm({ ...form, dingtalk: e.target.value })
                    setErrors({ ...errors, dingtalk: '' })
                  }}
                  className={`w-full rounded-xl bg-bg-tertiary border px-3 py-2.5 text-sm text-text-primary outline-none focus:ring-2 ${
                    errors.dingtalk
                      ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                      : 'border-border-subtle focus:border-primary focus:ring-primary/20'
                  }`}
                />
                {errors.dingtalk && <p className="mt-1 text-xs text-red-500 text-left">必填</p>}
              </div>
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

          </form>

          {/* Buttons - 固定在卡片底部，不随表单滚动 */}
          <div className="shrink-0 flex flex-col-reverse gap-3 pt-4 mt-2 border-t border-border-subtle/60 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setErrors({ name: '', email: '', dingtalk: '' })}
              className="px-6 py-2.5 rounded-xl border border-border-subtle text-sm font-medium text-text-secondary hover:text-text-primary transition-all"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold text-white shadow-md gradient-primary hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
