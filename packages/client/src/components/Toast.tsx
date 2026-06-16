import { useEffect, useRef } from 'react'
import { CheckCircle, AlertCircle, AlertTriangle, X } from 'lucide-react'

export type ToastType = 'success' | 'error' | 'warning'

interface ToastProps {
  message: string
  type: ToastType
  visible: boolean
  onClose: () => void
  duration?: number
}

export default function Toast({ message, type, visible, onClose, duration = 3000 }: ToastProps) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (visible) {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(onClose, duration)
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [visible, duration, onClose])

  if (!visible) return null

  const icon = type === 'success' ? <CheckCircle size={18} /> : type === 'warning' ? <AlertTriangle size={18} /> : <AlertCircle size={18} />
  const bgClass = type === 'success'
    ? 'bg-success-bg border-success/20 text-success'
    : type === 'warning'
    ? 'bg-yellow-50 border-yellow-300 text-yellow-700'
    : 'bg-error-bg border-error/20 text-error'

  return (
    <div className="fixed top-6 left-1/2 -translate-x-1/2 z-50 animate-slide-down">
      <div className={`flex items-center gap-3 rounded-xl px-5 py-3 border shadow-lg ${bgClass}`}>
        {icon}
        <span className="text-sm font-medium">{message}</span>
        <button
          onClick={onClose}
          className="ml-2 hover:opacity-70 transition-opacity"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  )
}