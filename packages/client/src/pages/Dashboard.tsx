import { useState, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import AIStaffCarousel from '../components/AIStaffCarousel'
import type { AIEmployee as AIAutoEmployee } from '../types/aistaff'
import { listEmployees, sendChatMessage, uploadFileToWorkspace } from '../lib/api'
import { useToast } from '../components/ToastProvider'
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
  const { showToast } = useToast()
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

  const handleQuickChat = async (employee: AIAutoEmployee, input: string | any[]) => {
    const sessionKey = `agent:${employee.id}:session-${Date.now()}`
    try {
      await sendChatMessage(sessionKey, input, employee.id)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('Chat failed:', msg)
      showToast({ message: `发送消息失败: ${msg}`, type: 'error' })
      return
    }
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
      <AIStaffCarousel employees={employees} onQuickChat={handleQuickChat} uploadFile={uploadFileToWorkspace} />
    </div>
  )
}
