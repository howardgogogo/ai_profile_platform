import { useState, useEffect, useRef } from 'react'
import { Bell, CheckCheck, X } from 'lucide-react'
import { useNotifications } from './NotificationProvider'

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const minutes = Math.max(1, Math.floor(diffMs / 60000))
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  return `${days} 天前`
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const { notifications, unreadCount, openSessionNotification, markAllAsRead, removeNotification } = useNotifications()
  const panelRef = useRef<HTMLDivElement>(null)

  // Close panel when clicking outside
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  return (
    <div className="relative" ref={panelRef}>
      <button
        onClick={() => setOpen(prev => !prev)}
        className="relative text-text-secondary hover:text-text-primary"
        title="通知"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-error px-1 text-[10px] text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-8 z-50 w-96 overflow-hidden rounded-2xl border border-border-subtle bg-bg-secondary shadow-xl">
          <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
            <div>
              <div className="text-sm font-semibold text-text-primary">通知</div>
              <div className="text-xs text-text-tertiary">对话完成后会出现在这里</div>
            </div>
            <button
              onClick={() => {
                markAllAsRead()
                setOpen(false)
              }}
              className="flex items-center gap-1 text-xs text-primary hover:opacity-80"
            >
              <CheckCheck size={14} />
              全部已读
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-text-tertiary">
                暂无通知
              </div>
            ) : (
              notifications.map(item => (
                <div
                  key={item.id}
                  className={`border-b border-border-subtle/60 px-4 py-3 ${
                    item.read ? 'bg-bg-secondary' : 'bg-primary/5'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      onClick={() => {
                        openSessionNotification(item.id)
                        setOpen(false)
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2">
                        {!item.read && <span className="h-2 w-2 rounded-full bg-primary" />}
                        <span className="truncate text-sm font-medium text-text-primary">{item.title}</span>
                      </div>
                      <div className="mt-1 line-clamp-2 text-sm text-text-secondary">
                        {item.preview}
                      </div>
                      <div className="mt-2 text-xs text-text-tertiary">
                        {formatRelativeTime(item.createdAt)}
                      </div>
                    </button>
                    <button
                      onClick={() => removeNotification(item.id)}
                      className="shrink-0 text-text-secondary hover:text-text-primary"
                      title="删除通知"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
