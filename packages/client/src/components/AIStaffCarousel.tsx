import { useState, useEffect, useCallback, useRef } from 'react'
import { ChevronLeft, ChevronRight, Send, Loader2 } from 'lucide-react'
import type { AIEmployee } from '../types/aistaff'
import { PRESET_EMPLOYEES } from '../types/aistaff'

interface AIStaffCarouselProps {
  employees?: AIEmployee[]
  onQuickChat?: (employee: AIEmployee, message: string) => Promise<void>
}

export default function AIStaffCarousel({
  employees = PRESET_EMPLOYEES,
  onQuickChat
}: AIStaffCarouselProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isAutoPlaying, setIsAutoPlaying] = useState(true)
  const [isInputFocused, setIsInputFocused] = useState(false)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [slideDir, setSlideDir] = useState<'left' | 'right'>('right')
  const [isTransitioning, setIsTransitioning] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const goToSlide = useCallback((index: number, fromUser = false) => {
    if (isTransitioning) return
    // Determine direction for animation
    setSlideDir(index > currentIndex ? 'right' : 'left')
    setIsTransitioning(true)
    // Clear input when switching to a different card
    if (index !== currentIndex) {
      setMessage('')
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
    if (!message.trim() || sending || !onQuickChat) return
    setSending(true)
    try {
      await onQuickChat(currentEmployee, message.trim())
      setMessage('')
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

  const currentEmployee = employees[currentIndex]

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
                    onChange={e => setMessage(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onFocus={() => setIsInputFocused(true)}
                    onBlur={() => setIsInputFocused(false)}
                    placeholder={`输入消息，与 ${currentEmployee.name} 对话...`}
                    rows={1}
                    className="flex-1 bg-transparent text-text-primary placeholder:text-text-tertiary
                      outline-none resize-none text-sm leading-relaxed font-medium"
                  />
                  {/* Send Button */}
                  <button
                    onClick={handleSend}
                    disabled={!message.trim() || sending}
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
            )}
          </div>
        </div>

      </div>
    </div>
  )
}
