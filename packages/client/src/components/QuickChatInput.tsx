import { useState, useRef, useEffect } from 'react'
import { Send, Loader2, X, Paperclip } from 'lucide-react'
import type { AIEmployee } from '../types/aistaff'
import { useToast } from './ToastProvider'
import { MAX_INPUT_LENGTH } from '../lib/input-limits'

interface QuickChatInputProps {
  employee: AIEmployee
  onSubmit: (message: string) => void
  onClose: () => void
}

export default function QuickChatInput({ employee, onSubmit, onClose }: QuickChatInputProps) {
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const { showToast } = useToast()

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value
    if (value.length > MAX_INPUT_LENGTH) {
      showToast({ message: `单条消息不能超过 ${MAX_INPUT_LENGTH} 字符`, type: 'error' })
      setMessage(value.slice(0, MAX_INPUT_LENGTH))
      return
    }
    setMessage(value)
  }

  const handleSubmit = async () => {
    if (!message.trim() || sending) return
    setSending(true)
    await onSubmit(message.trim())
    setMessage('')
    setSending(false)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  return (
    <div className="w-full max-w-2xl mx-auto mt-8">
      <div className="rounded-2xl bg-bg-secondary border border-border-subtle shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border-subtle">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-lg">
              {employee.emoji}
            </div>
            <div>
              <div className="text-sm font-semibold text-text-primary">{employee.name}</div>
              <div className="text-xs text-text-tertiary">{employee.role}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-bg-tertiary transition-all"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Input Area */}
        <div className="p-4">
          <div className="relative">
            <textarea
              ref={textareaRef}
              value={message}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              placeholder={`给${employee.name}发消息，按 Enter 发送...`}
              rows={3}
              maxLength={MAX_INPUT_LENGTH}
              className="w-full bg-bg-primary rounded-xl px-4 py-3 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20 placeholder:text-text-tertiary resize-none"
            />
          </div>

          {/* Action Bar */}
          <div className="flex items-center justify-between mt-3">
            <span className="text-xs text-text-tertiary">
              按 Enter 发送，Shift + Enter 换行
              <span className={`ml-2 ${message.length >= MAX_INPUT_LENGTH ? 'text-red-500 font-medium' : 'text-text-tertiary'}`}>
                {message.length}/{MAX_INPUT_LENGTH}
              </span>
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={sending}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-bg-tertiary text-text-tertiary hover:text-primary hover:bg-primary/10 transition-all disabled:opacity-50"
                title="上传附件"
              >
                <Paperclip size={16} />
              </button>
              <button
                onClick={handleSubmit}
                disabled={!message.trim() || sending}
                className="flex items-center gap-2 rounded-xl gradient-primary px-5 py-2 text-sm font-semibold text-white shadow-md hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {sending ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Send size={16} />
                )}
                发送
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
