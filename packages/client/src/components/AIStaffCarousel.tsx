import { useState, useEffect, useCallback, useRef } from 'react'
import { ChevronLeft, ChevronRight, Send, Loader2, Paperclip, X, FileText } from 'lucide-react'
import type { AIEmployee } from '../types/aistaff'
import { PRESET_EMPLOYEES } from '../types/aistaff'
import { useToast } from './ToastProvider'
import { MAX_INPUT_LENGTH, MAX_UPLOAD_SIZE, isBlockedUpload } from '../lib/input-limits'

interface PendingFile {
  id: string
  file: File
  name: string
  isImage: boolean
  previewUrl?: string
}

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; name: string; path: string; media_type: string }
  | { type: 'file'; name: string; path: string; media_type?: string }

interface AIStaffCarouselProps {
  employees?: AIEmployee[]
  onQuickChat?: (employee: AIEmployee, input: string | ContentBlock[]) => Promise<void>
  uploadFile?: (file: File, targetDir: string, employeeId?: string) => Promise<{ name: string; path: string }>
}

export default function AIStaffCarousel({
  employees = PRESET_EMPLOYEES,
  onQuickChat,
  uploadFile,
}: AIStaffCarouselProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isAutoPlaying, setIsAutoPlaying] = useState(true)
  const [isInputFocused, setIsInputFocused] = useState(false)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [slideDir, setSlideDir] = useState<'left' | 'right'>('right')
  const [isTransitioning, setIsTransitioning] = useState(false)
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([])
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
  const pendingFilesRef = useRef<PendingFile[]>([])
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Keep ref in sync for callbacks that can't include pendingFiles in deps
  useEffect(() => {
    pendingFilesRef.current = pendingFiles
  }, [pendingFiles])

  const goToSlide = useCallback((index: number, fromUser = false) => {
    if (isTransitioning) return
    // Determine direction for animation
    setSlideDir(index > currentIndex ? 'right' : 'left')
    setIsTransitioning(true)
    // Clear input and pending files when switching to a different card
    if (index !== currentIndex) {
      setMessage('')
      pendingFilesRef.current.forEach(pf => {
        if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl)
      })
      setPendingFiles([])
    }
    setCurrentIndex(index)
    // Only pause autoplay if user explicitly interacted (clicked nav arrow), not from auto-advance
    if (fromUser) {
      setIsAutoPlaying(false)
    }
    // Reset transition flag after animation completes
    setTimeout(() => setIsTransitioning(false), 450)
  }, [currentIndex, isTransitioning])

  const goToPrevious = useCallback(() => {
    goToSlide((currentIndex - 1 + employees.length) % employees.length, true)
  }, [currentIndex, employees.length, goToSlide])

  const goToNext = useCallback(() => {
    goToSlide((currentIndex + 1) % employees.length, true)
  }, [currentIndex, employees.length, goToSlide])

  useEffect(() => {
    if (!isAutoPlaying || isInputFocused) return
    const timer = setInterval(() => {
      goToNext()
    }, 5000)
    return () => clearInterval(timer)
  }, [isAutoPlaying, isInputFocused, goToNext])

  useEffect(() => {
    textareaRef.current?.focus()
  }, [currentIndex])

  const handleSend = async () => {
    if ((!message.trim() && pendingFiles.length === 0) || sending || !onQuickChat) return
    setSending(true)
    try {
      const employee = currentEmployee

      if (pendingFiles.length > 0 && uploadFile) {
        const uploadDir = `workspace-${employee.id}/uploads`
        const contentBlocks: ContentBlock[] = []
        if (message.trim()) {
          contentBlocks.push({ type: 'text', text: message.trim() })
        }
        for (const pf of pendingFiles) {
          const result = await uploadFile(pf.file, uploadDir, employee.id)
          if (pf.isImage) {
            contentBlocks.push({ type: 'image', name: pf.name, path: result.path, media_type: pf.file.type })
          } else {
            contentBlocks.push({ type: 'file', name: pf.name, path: result.path, media_type: pf.file.type })
          }
        }
        await onQuickChat(employee, contentBlocks)
      } else {
        await onQuickChat(employee, message.trim())
      }

      setMessage('')
      pendingFiles.forEach(pf => {
        if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl)
      })
      setPendingFiles([])
    } finally {
      setSending(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const isImageFile = (file: File) => file.type.startsWith('image/')

  const addFiles = (files: File[]) => {
    const accepted: File[] = []
    for (const file of files) {
      if (isBlockedUpload(file.name)) {
        showToast({ message: `禁止上传脚本/可执行文件「${file.name}」`, type: 'error' })
        continue
      }
      if (file.size > MAX_UPLOAD_SIZE) {
        showToast({ message: `文件「${file.name}」超过 ${Math.floor(MAX_UPLOAD_SIZE / 1024 / 1024)}MB 限制`, type: 'error' })
        continue
      }
      accepted.push(file)
    }
    if (accepted.length === 0) return
    const newPending: PendingFile[] = accepted.map(file => {
      const isImg = isImageFile(file)
      const pf: PendingFile = { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, name: file.name, isImage: isImg }
      if (isImg) pf.previewUrl = URL.createObjectURL(file)
      return pf
    })
    setPendingFiles(prev => [...prev, ...newPending])
  }

  const removePendingFile = (id: string) => {
    setPendingFiles(prev => {
      const removed = prev.find(f => f.id === id)
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl)
      return prev.filter(f => f.id !== id)
    })
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files) return
    addFiles(Array.from(files))
    e.target.value = ''
  }

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return
    const imageFiles: File[] = []
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile()
        if (file) imageFiles.push(file)
      }
    }
    if (imageFiles.length > 0) addFiles(imageFiles)
  }

  const hasContent = message.trim() || pendingFiles.length > 0

  const currentEmployee = employees[currentIndex]

  // 预加载所有员工头像：切换员工时文字是内存里现成的、同步渲染，
  // 而头像是 <img src> 异步网络加载，首次切到未加载过的头像会明显晚一拍。
  // 这里在员工列表就绪后用 new Image() 提前把头像拉进浏览器缓存，
  // 切换时即可命中缓存、零延迟显示。
  useEffect(() => {
    for (const emp of employees) {
      const url = emp.avatar
      if (!url || url.startsWith('blob:')) continue
      const img = new Image()
      img.decoding = 'async'
      img.src = url
    }
  }, [employees])

  return (
    <div className="w-full h-full">
      {/* Main Card - Glass style consistent with sidebar */}
      <div
        className={[
          'relative w-full h-full rounded-2xl overflow-hidden',
          'bg-glass backdrop-blur-xl',
          'border border-border-highlight',
          'shadow-[0_8px_32px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)]',
          'hover:shadow-[0_12px_40px_rgba(20,10,5,0.12),inset_0_1px_0_rgba(255,255,255,0.9)]',
          'transition-all duration-300',
          isTransitioning
            ? slideDir === 'right'
              ? 'animate-slide-out-right'
              : 'animate-slide-out-left'
            : 'animate-slide-in',
        ].join(' ')}
      >

        {/* Navigation Arrows - Glass style consistent with sidebar */}
        <button
          onClick={goToPrevious}
          className="absolute left-5 top-1/2 -translate-y-1/2 z-30 flex h-12 w-12 items-center justify-center rounded-2xl
            bg-glass backdrop-blur-xl border border-border-highlight
            text-primary hover:bg-glass-dark hover:text-primary-dark hover:scale-110
            shadow-[0_4px_12px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)]
            transition-all duration-200 cursor-pointer"
        >
          <ChevronLeft size={22} strokeWidth={2.5} />
        </button>
        <button
          onClick={goToNext}
          className="absolute right-5 top-1/2 -translate-y-1/2 z-30 flex h-12 w-12 items-center justify-center rounded-2xl
            bg-glass backdrop-blur-xl border border-border-highlight
            text-primary hover:bg-glass-dark hover:text-primary-dark hover:scale-110
            shadow-[0_4px_12px_rgba(20,10,5,0.08),inset_0_1px_0_rgba(255,255,255,0.9)]
            transition-all duration-200 cursor-pointer"
        >
          <ChevronRight size={22} strokeWidth={2.5} />
        </button>

        {/* Content - Centered Layout */}
        <div className="relative z-20 h-full flex flex-col items-center justify-center px-20 py-12">
          <div className="flex flex-col items-center justify-center w-full max-w-4xl">

            {/* Avatar - Extra Large with Orange Glow Ring */}
            <div className="relative mb-8">
              {/* Outer Glow Ring */}
              <div className="absolute inset-0 rounded-full bg-gradient-to-br from-orange-300/40 to-amber-200/30 blur-2xl animate-pulse-slow scale-110" />
              {/* Gradient Ring */}
              <div className="absolute -inset-1 rounded-full bg-gradient-to-br from-orange-400 via-amber-300 to-orange-500 blur-sm opacity-50" />
              {/* Main Avatar Container */}
              <div className="relative h-52 w-52 rounded-full bg-white/95 backdrop-blur-sm
                border-4 border-white shadow-[0_20px_60px_rgba(249,115,22,0.15),0_0_30px_rgba(249,115,22,0.1)]
                flex items-center justify-center text-7xl overflow-hidden">
                {currentEmployee.avatar && !currentEmployee.avatar.startsWith('blob:') ? (
                  <img
                    src={currentEmployee.avatar}
                    alt={currentEmployee.name}
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  currentEmployee.emoji
                )}
              </div>
              {/* Role Badge - Floating */}
              <div className="absolute -bottom-3 left-1/2 -translate-x-1/2
                px-6 py-2 rounded-full
                bg-gradient-to-r from-orange-500 to-amber-500
                text-white text-xs font-bold tracking-wide whitespace-nowrap
                shadow-[0_8px_20px_rgba(249,115,22,0.3)] border-2 border-white/50">
                {currentEmployee.role}
              </div>
            </div>

            {/* Name - Gradient Text */}
            <h2 className="text-4xl font-extrabold text-transparent bg-clip-text
              bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500
              mb-3 flex items-center gap-3 drop-shadow-sm">
              {currentEmployee.name}
              <span className="text-4xl filter drop-shadow-md">{currentEmployee.emoji}</span>
            </h2>

            {/* Bio - Elegant Typography */}
            <p className="text-base text-text-secondary mb-8 max-w-xl text-center leading-relaxed font-medium">
              {currentEmployee.bio}
            </p>

            {/* Personality Tags - Glass style consistent with sidebar */}
            <div className="flex flex-wrap justify-center gap-2.5 mb-10">
              {currentEmployee.persona.personality.map((tag, i) => (
                <span
                  key={i}
                  className="group px-4 py-2 rounded-xl
                    bg-glass backdrop-blur-sm border border-border-highlight
                    text-primary text-xs font-semibold tracking-medium
                    shadow-[0_2px_8px_rgba(20,10,5,0.04),inset_0_1px_0_rgba(255,255,255,0.9)]
                    hover:shadow-[0_4px_12px_rgba(20,10,5,0.08)] hover:scale-105
                    transition-all duration-200 cursor-default"
                >
                  {tag}
                </span>
              ))}
            </div>

            {/* Chat Input - Glass style consistent with sidebar */}
            {onQuickChat && (
              <div className="w-full max-w-2xl">
                {/* Pending files preview */}
                {pendingFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-3">
                    {pendingFiles.map(pf => (
                      <div key={pf.id} className="relative group rounded-xl bg-glass backdrop-blur-sm border border-border-highlight overflow-hidden shadow-sm">
                        {pf.isImage && pf.previewUrl ? (
                          <div className="relative">
                            <img src={pf.previewUrl} alt={pf.name} className="h-12 w-12 object-cover" />
                          </div>
                        ) : (
                          <div className="h-10 flex items-center gap-2 px-3">
                            <FileText size={14} className="text-orange-500 shrink-0" />
                            <span className="text-xs text-text-primary truncate max-w-[100px]">{pf.name}</span>
                          </div>
                        )}
                        <button
                          onClick={() => removePendingFile(pf.id)}
                          className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <X size={10} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-3
                  bg-glass backdrop-blur-xl rounded-2xl
                  px-5 py-3 border border-border-highlight
                  shadow-[0_4px_16px_rgba(20,10,5,0.06),inset_0_1px_0_rgba(255,255,255,0.9)]
                  hover:shadow-[0_8px_24px_rgba(20,10,5,0.1),inset_0_1px_0_rgba(255,255,255,0.9)]
                  transition-all duration-200">
                  {/* Emoji Icon */}
                  <div className="h-10 w-10 rounded-2xl
                    bg-gradient-to-br from-orange-500 to-amber-500
                    flex items-center justify-center
                    text-xl text-white shrink-0
                    shadow-lg shadow-orange-500/25">
                    {currentEmployee.emoji}
                  </div>
                  {/* Textarea */}
                  <textarea
                    ref={textareaRef}
                    value={message}
                    onChange={handleChange}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    onFocus={() => setIsInputFocused(true)}
                    onBlur={() => setIsInputFocused(false)}
                    placeholder={pendingFiles.length > 0 ? '添加说明（可选）...' : `输入消息，与 ${currentEmployee.name} 对话...`}
                    rows={1}
                    maxLength={MAX_INPUT_LENGTH}
                    className="flex-1 bg-transparent text-text-primary placeholder:text-text-tertiary
                      outline-none resize-none text-sm leading-relaxed font-medium"
                  />
                  {/* Hidden file input */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    onChange={handleFileSelect}
                    className="sr-only"
                  />
                  {/* Send Button */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sending}
                      className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-tertiary text-text-tertiary hover:text-orange-500 hover:bg-orange-50 transition-all disabled:opacity-50"
                      title="上传附件（图片/文件）"
                    >
                      <Paperclip size={17} />
                    </button>
                    <button
                      onClick={handleSend}
                      disabled={!hasContent || sending}
                      className="flex items-center gap-2 rounded-2xl
                        bg-gradient-to-r from-orange-500 to-amber-500
                        px-5 py-2.5 text-sm font-bold text-white
                        shadow-lg shadow-orange-500/30
                        hover:shadow-xl hover:shadow-orange-500/40 hover:scale-105
                        active:scale-95
                        transition-all duration-200
                        disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100
                        cursor-pointer shrink-0"
                    >
                      {sending ? (
                        <Loader2 size={17} className="animate-spin" />
                      ) : (
                        <Send size={17} strokeWidth={2.5} />
                      )}
                      <span>发送</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  )
}
