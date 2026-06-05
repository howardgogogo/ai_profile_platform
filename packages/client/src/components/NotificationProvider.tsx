import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export interface AppNotification {
  id: string
  sessionKey: string
  title: string
  preview: string
  createdAt: string
  read: boolean
}

interface NotificationContextValue {
  notifications: AppNotification[]
  unreadCount: number
  openSessionNotification: (id: string) => void
  markAllAsRead: () => void
  removeNotification: (id: string) => void
  registerPendingSession: (sessionKey: string, baselineAssistantCount: number) => void
  clearPendingSession: (sessionKey: string) => void
}

const NotificationContext = createContext<NotificationContextValue | null>(null)

const STORAGE_KEY = 'openclaw_notifications'

interface PendingSession {
  sessionKey: string
  baselineAssistantCount: number
  startedAt: string
}

function normalizeSessionKey(key: string): string {
  return key.replace(/:/g, '')
}

function getCurrentChatSession(location: ReturnType<typeof useLocation>): string | null {
  if (location.pathname !== '/chat') return null
  return new URLSearchParams(location.search).get('session')
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [notifications, setNotifications] = useState<AppNotification[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return []
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  })

  const pendingSessionsRef = useRef<Record<string, PendingSession>>({})

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notifications))
  }, [notifications])

  const addNotification = useCallback((notification: AppNotification) => {
    setNotifications(prev => {
      if (prev.some(item => item.id === notification.id)) return prev
      return [notification, ...prev].slice(0, 30)
    })
  }, [])

  const openSessionNotification = useCallback((id: string) => {
    setNotifications(prev => prev.map(item => (
      item.id === id ? { ...item, read: true } : item
    )))
    const target = notifications.find(item => item.id === id)
    if (target) {
      navigate(`/chat?session=${encodeURIComponent(target.sessionKey)}`)
    }
  }, [navigate, notifications])

  const markAllAsRead = useCallback(() => {
    setNotifications(prev => prev.map(item => ({ ...item, read: true })))
  }, [])

  const removeNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(item => item.id !== id))
  }, [])

  const clearPendingSession = useCallback((sessionKey: string) => {
    delete pendingSessionsRef.current[normalizeSessionKey(sessionKey)]
  }, [])

  const registerPendingSession = useCallback((sessionKey: string, baselineAssistantCount: number) => {
    pendingSessionsRef.current[normalizeSessionKey(sessionKey)] = {
      sessionKey,
      baselineAssistantCount,
      startedAt: new Date().toISOString(),
    }
  }, [])

  useEffect(() => {
    const currentSession = getCurrentChatSession(location)
    if (!currentSession) return
    setNotifications(prev => prev.map(item => (
      normalizeSessionKey(item.sessionKey) === normalizeSessionKey(currentSession)
        ? { ...item, read: true }
        : item
    )))
  }, [location])

  const value = useMemo<NotificationContextValue>(() => ({
    notifications,
    unreadCount: notifications.filter(item => !item.read).length,
    openSessionNotification,
    markAllAsRead,
    removeNotification,
    registerPendingSession,
    clearPendingSession,
  }), [
    clearPendingSession,
    markAllAsRead,
    notifications,
    openSessionNotification,
    registerPendingSession,
    removeNotification,
  ])

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  )
}

export function useNotifications() {
  const context = useContext(NotificationContext)
  if (!context) {
    throw new Error('useNotifications must be used within NotificationProvider')
  }
  return context
}
