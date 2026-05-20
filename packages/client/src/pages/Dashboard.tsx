import { useState, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import AIStaffCarousel from '../components/AIStaffCarousel'
import type { AIEmployee as AIAutoEmployee } from '../types/aistaff'
import { listEmployees, sendChatMessage, listEmployeeSessions } from '../lib/api'
import { useNavigate } from 'react-router-dom'

interface APIEmployee {
  id: string
  name: string
  role: string
  avatar: string
  emoji: string
  bio: string
  persona: {
    description: string
    personality: string[]
    tone: string
    expertise: string[]
  }
  status: string
  is_core: boolean
}

function adaptEmployee(emp: APIEmployee): AIAutoEmployee {
  return {
    id: emp.id,
    name: emp.name,
    role: emp.role,
    avatar: emp.avatar,
    emoji: emp.emoji,
    bio: emp.bio,
    persona: emp.persona,
    capabilities: { skills: [], knowledgeBase: false, channels: [] },
    status: emp.status as 'active' | 'paused' | 'archived',
    isCore: emp.is_core
  }
}

export default function Dashboard() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [employees, setEmployees] = useState<AIAutoEmployee[]>([])

  useEffect(() => {
    listEmployees()
      .then(data => {
        if (data.employees && data.employees.length > 0) {
          // Only show published employees in the carousel
          const publishedEmployees = data.employees
            .filter(emp => emp.status === 'published')
            .map(adaptEmployee)
          setEmployees(publishedEmployees)
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  const handleQuickChat = async (employee: AIAutoEmployee, message: string) => {
    // 先查找该员工是否有现有 session
    try {
      const { sessions } = await listEmployeeSessions(employee.id, 'active')
      if (sessions && sessions.length > 0) {
        // 按 updated_at 排序，选择最新的 session
        const latestSession = sessions.sort((a, b) =>
          new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        )[0]
        // 跳转到聊天页面加载该 session
        navigate(`/chat?session=${latestSession.session_key}`)
        return
      }
    } catch (err) {
      console.error('Failed to list sessions:', err)
    }

    // 如果没有现有 session，创建新 session
    const sessionKey = `agent:${employee.id}:session-${Date.now()}`
    await sendChatMessage(sessionKey, message, employee.id, { waitForCompletion: true })
    navigate(`/chat?session=${sessionKey}`)
  }

  if (loading) return (
    <div className="flex items-center justify-center h-full">
      <Loader2 className="animate-spin text-primary" size={32} />
    </div>
  )

  if (employees.length === 0) {
    return (
      <div className="h-full w-full flex items-center justify-center">
        <div className="text-center">
          <p className="text-text-tertiary">暂无 AI 员工</p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full w-full px-6 py-4">
      <AIStaffCarousel employees={employees} onQuickChat={handleQuickChat} />
    </div>
  )
}
