import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eye, EyeOff, Loader2, Monitor } from 'lucide-react'
import { login } from '../lib/api'

const REMEMBERED_LAN_ID_KEY = 'login1.rememberedLanId'

export default function Login1() {
  const navigate = useNavigate()
  const [lanId, setLanId] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const rememberedLanId = localStorage.getItem(REMEMBERED_LAN_ID_KEY)
    if (rememberedLanId) {
      setLanId(rememberedLanId)
      setRememberMe(true)
    }
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setLoading(true)

    try {
      await login(lanId, password)
      if (rememberMe) {
        localStorage.setItem(REMEMBERED_LAN_ID_KEY, lanId)
      } else {
        localStorage.removeItem(REMEMBERED_LAN_ID_KEY)
      }
      navigate('/')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '登录失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex h-screen items-center justify-center bg-[#f5f7fb] px-5 text-[#0f172a]">
      <section className="h-[calc(100vh-96px)] w-full max-w-[560px] overflow-y-auto rounded-[24px] bg-white px-[52px] pt-12 shadow-[0_22px_42px_rgba(15,23,42,0.16)] max-sm:px-7 max-sm:h-auto">
        <div className="flex flex-col items-center">
          <div className="flex h-[74px] w-[74px] items-center justify-center rounded-[18px] bg-gradient-to-br from-[#ff4b08] to-[#ff8a00] shadow-[0_16px_34px_rgba(255,106,0,0.22)]">
            <Monitor className="h-[39px] w-[39px] text-white" strokeWidth={2.4} />
          </div>
          <h1 className="mt-[24px] text-[34px] font-extrabold leading-none tracking-[-0.03em] text-[#111827]">
            AI员工平台
          </h1>
          <p className="mt-[23px] text-[20px] leading-none text-[#5f6b7a]">智能协作·高效办公</p>
        </div>

        <form onSubmit={handleSubmit} className="mt-[82px]">
          <label className="block text-[20px] font-medium leading-none text-[#0f172a]" htmlFor="login1-lan-id">
            LAN ID
          </label>
          <input
            id="login1-lan-id"
            type="text"
            name="username"
            autoComplete="username"
            value={lanId}
            onChange={(event) => setLanId(event.target.value)}
            placeholder="请输入 LAN ID"
            required
            className="mt-[14px] h-[60px] w-full rounded-[14px] border border-[#d3d8e0] bg-[#f4f5f7] px-[18px] text-[19px] text-[#111827] outline-none transition placeholder:text-[#6b7280] focus:border-[#ff7a00] focus:bg-white focus:shadow-[0_0_0_4px_rgba(255,122,0,0.12)]"
          />

          <label className="mt-[32px] block text-[20px] font-medium leading-none text-[#0f172a]" htmlFor="login1-password">
            密码
          </label>
          <div className="relative mt-[14px]">
            <input
              id="login1-password"
              type={showPassword ? 'text' : 'password'}
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="请输入密码"
              required
              className="h-[60px] w-full rounded-[14px] border border-[#d3d8e0] bg-[#f4f5f7] py-0 pl-[18px] pr-[54px] text-[19px] text-[#111827] outline-none transition placeholder:text-[#6b7280] focus:border-[#ff7a00] focus:bg-white focus:shadow-[0_0_0_4px_rgba(255,122,0,0.12)]"
            />
            <button
              type="button"
              aria-label={showPassword ? '隐藏密码' : '显示密码'}
              onClick={() => setShowPassword((current) => !current)}
              className="absolute right-[17px] top-1/2 flex -translate-y-1/2 text-[#6b7280] transition hover:text-[#111827]"
            >
              {showPassword ? <EyeOff className="h-[22px] w-[22px]" /> : <Eye className="h-[22px] w-[22px]" />}
            </button>
          </div>

          <label className="mt-[32px] flex w-fit cursor-pointer items-center gap-[12px] text-[20px] font-medium leading-none text-[#111827]">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
              className="h-[22px] w-[22px] rounded-[6px] border border-[#d5d9df] bg-[#f6f7f9] accent-[#ff6a00]"
            />
            记住我
          </label>

          {error && (
            <div className="mt-[22px] rounded-[12px] border border-red-200 bg-red-50 px-4 py-3 text-[15px] text-red-600">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="mt-[32px] flex h-[60px] w-full items-center justify-center gap-2 rounded-[12px] bg-gradient-to-r from-[#ff4b08] to-[#ff8d00] text-[19px] font-medium text-white shadow-[0_10px_20px_rgba(255,106,0,0.24)] transition hover:shadow-[0_14px_26px_rgba(255,106,0,0.3)] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                登录中...
              </>
            ) : (
              '登录'
            )}
          </button>
        </form>
      </section>
    </main>
  )
}
