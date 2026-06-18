import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Save, Loader2, Plus, Check } from 'lucide-react'
import { useToast } from '../components/ToastProvider'
import { getEmployee, assignSkill, removeSkill, listSkills } from '../lib/api'

interface Skill {
  id: string
  name: string
  description: string
  icon: string
  enabled: boolean
}

export default function EmployeeSkills() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [employeeName, setEmployeeName] = useState('')
  const [availableSkills, setAvailableSkills] = useState<Skill[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!id) return

    Promise.all([
      getEmployee(id),
      listSkills(),
    ])
      .then(([empData, skillsData]) => {
        setEmployeeName(empData.name)
        // Map available skills with enabled status
        // empData.skills_preferences.disabled contains the list of disabled skill names
        // A skill is enabled if it is NOT in the disabled list
        const empDisabledSkills = new Set(empData.skills_preferences?.disabled || [])
        setAvailableSkills(
          (skillsData || []).map((s: any) => ({
            id: s.name,
            name: s.name,
            description: s.description || '',
            icon: 'wrench',
            enabled: !empDisabledSkills.has(s.name),
          }))
        )
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [id])

  const toggleSkill = (skillId: string) => {
    setAvailableSkills(prev =>
      prev.map(s => (s.id === skillId ? { ...s, enabled: !s.enabled } : s))
    )
  }

  const handleSave = async () => {
    if (!id) return
    setSaving(true)
    try {
      const enabledSkills = availableSkills.filter(s => s.enabled).map(s => s.id)
      // Clear all skills first, then add enabled ones
      const disabledSkills = availableSkills.filter(s => !s.enabled).map(s => s.id)

      for (const skillName of disabledSkills) {
        await removeSkill(id, skillName)
      }
      for (const skillName of enabledSkills) {
        await assignSkill(id, skillName, true)
      }

      // Navigate back to employee detail
      navigate(`/admin/employees/${id}`)
    } catch (err) {
      console.error('Failed to save skills:', err)
      showToast({ message: '保存失败，请稍后重试', type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="animate-spin text-primary" size={32} />
      </div>
    )
  }

  return (
    <div className="pb-8">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate(`/admin/employees/${id}`)}
            className="p-2 rounded-lg hover:bg-bg-tertiary transition-colors"
          >
            <ArrowLeft size={20} className="text-text-secondary" />
          </button>
          <div>
            <h1 className="text-xl font-bold text-text-primary">
              {employeeName} · 技能分配
            </h1>
            <p className="text-sm text-text-secondary">
              勾选该员工已安装的技能
            </p>
          </div>
        </div>
      </div>

      {/* Skills Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        {availableSkills.map(skill => (
          <button
            key={skill.id}
            onClick={() => toggleSkill(skill.id)}
            className={`rounded-2xl border p-4 text-left transition-all ${
              skill.enabled
                ? 'bg-primary-light border-primary/30'
                : 'bg-bg-secondary border-border-subtle hover:border-primary/30'
            }`}
          >
            <div className="flex items-start justify-between mb-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-tertiary text-lg">
                {skill.icon}
              </div>
              {skill.enabled && (
                <div className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-white">
                  <Check size={12} />
                </div>
              )}
            </div>
            <h3 className="text-sm font-semibold text-text-primary mb-1">
              {skill.name}
            </h3>
            <p className="text-xs text-text-secondary line-clamp-2">
              {skill.description}
            </p>
          </button>
        ))}
      </div>

      {availableSkills.length === 0 && (
        <div className="text-center py-20">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-bg-tertiary mb-4">
            <Plus size={32} className="text-text-tertiary" />
          </div>
          <p className="text-text-secondary mb-4">暂无可用技能</p>
          <button
            onClick={() => navigate('/skills')}
            className="px-6 py-2 gradient-primary text-white rounded-xl text-sm font-semibold shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all"
          >
            前往技能商店
          </button>
        </div>
      )}

      {/* Save Button */}
      {availableSkills.length > 0 && (
        <div className="flex justify-end mt-6">
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 px-6 py-2.5 gradient-primary text-white rounded-xl text-sm font-semibold shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50"
          >
            {saving && <Loader2 size={16} className="animate-spin" />}
            <Save size={16} />
            保存配置
          </button>
        </div>
      )}
    </div>
  )
}
