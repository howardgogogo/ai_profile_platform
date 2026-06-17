import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  User,
  Sparkles,
  Wrench,
  Book,
  Radio,
  Zap,
  Cpu,
  MessageSquare,
  Loader2,
  Save,
  Settings,
  X,
  Upload,
  FileText,
  Trash2,
  ChevronDown,
} from 'lucide-react'
import { useToast } from '../components/ToastProvider'
import SearchableSelect from '../components/SearchableSelect'
import ConfirmModal from '../components/ConfirmModal'
import {
  getEmployee,
  updateEmployee,
  createEmployee,
  assignSkill,
  removeSkill,
  listSkills,
  listAvailableSkills,
  getEmployeeChannelDefinitions,
  getEmployeeChannels,
  saveEmployeeChannelConfig,
  deleteEmployeeChannelConfig,
  getEmployeeModelConfig,
  setEmployeeModelConfig,
  listMCPServers,
  getEmployeeMCPServers,
  bindEmployeeToMCP,
  unbindEmployeeFromMCP,
  fetchJSON,
  listModels,
} from '../lib/api'

interface ModelChoice {
  id: string
  name: string
  provider: string
}

interface KnowledgeFile {
  id: string
  name: string
  size: number
  uploadedAt: string
  type: string
}

interface Skill {
  id: string
  name: string
  description: string
  icon: string
  enabled?: boolean
  disabled?: boolean
  defaultEnabled?: boolean
  templateSkill?: boolean
}

interface MCPServer {
  id: string
  name: string
  type: 'http' | 'ws' | 'stdio'
  endpoint?: string
  description?: string
  enabled?: boolean
}

interface ChannelConfig {
  id?: string
  channel_type: string
  enabled: boolean
  config: Record<string, string>
}

interface ChannelDefinition {
  id: string
  name: string
  description: string
  icon: string
  fields: Array<{
    key: string
    label: string
    type: 'text' | 'password' | 'email' | 'number' | 'boolean'
    required?: boolean
    hint?: string
  }>
}

type TabKey = 'basic' | 'persona' | 'skills' | 'mcp' | 'channel' | 'model' | 'knowledge' | 'history'

const personaToneOptions = ['随和', '正式', '幽默', '温暖', '专业']

interface EmployeeFormData {
  id: string
  name: string
  role: string
  avatar: string
  emoji: string
  bio: string
  persona_description: string
  persona_tone: string
  personality: string
  expertise: string
  is_core: boolean
  status: string
  provider_name: string
  model_id: string
  token_budget: string
}

export default function EmployeeForm() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const isEditMode = !!(id && id !== 'new')
  const { showToast } = useToast()

  const [loading, setLoading] = useState(isEditMode)
  const [saving, setSaving] = useState(false)
  const [activeTab, setActiveTab] = useState<TabKey>('basic')
  const [editing, setEditing] = useState(true)
  const [personaToneOpen, setPersonaToneOpen] = useState(false)
  const personaToneRef = useRef<HTMLDivElement>(null)

  const [skills, setSkills] = useState<Skill[]>([])
  const [mcpServers, setMcpServers] = useState<MCPServer[]>([])
  const [availableModels, setAvailableModels] = useState<ModelChoice[]>([])
  const [channelDefinitions, setChannelDefinitions] = useState<Record<string, ChannelDefinition>>({})
  const [channelConfigs, setChannelConfigs] = useState<Record<string, ChannelConfig>>({})
  const [avatarFile, setAvatarFile] = useState<File | null>(null)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (personaToneRef.current && !personaToneRef.current.contains(e.target as Node)) {
        setPersonaToneOpen(false)
      }
    }

    if (personaToneOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }

    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [personaToneOpen])

  const [formData, setFormData] = useState<EmployeeFormData>({
    id: '',
    name: '',
    role: '',
    avatar: '',
    emoji: '',
    bio: '',
    persona_description: '',
    persona_tone: '随和',
    personality: '',
    expertise: '',
    is_core: false,
    status: 'draft',
    provider_name: '',
    model_id: '',
    token_budget: '',
  })

  // Selected items
  const [selectedSkills, setSelectedSkills] = useState<Set<string>>(new Set())
  const [selectedMcpServers, setSelectedMcpServers] = useState<Set<string>>(new Set())
  const [selectedChannels, setSelectedChannels] = useState<Set<string>>(new Set())

  // Channel config modal
  const [configuringChannel, setConfiguringChannel] = useState<string | null>(null)
  const [configFormData, setConfigFormData] = useState<Record<string, string | boolean>>({})
  const [configSaving, setConfigSaving] = useState(false)

  // Knowledge base
  const [knowledgeFiles, setKnowledgeFiles] = useState<KnowledgeFile[]>([])
  const [uploading, setUploading] = useState(false)
  const [deleteKnowledgeTarget, setDeleteKnowledgeTarget] = useState<string | null>(null)
  const [deletingKnowledge, setDeletingKnowledge] = useState(false)

  // Avatar upload
  const [uploadingAvatar, setUploadingAvatar] = useState(false)

  // Load employee data for edit mode
  useEffect(() => {
    // Load available models for both modes
    const modelsPromise = listModels().then(data => {
      const models = (data.models || []).map((m: any) => ({
        id: m.id,
        name: m.name,
        provider: m.provider,
      }))
      const configuredDefaultModel = data.configuredModel
        ? models.find(model => model.id === data.configuredModel) || {
          id: data.configuredModel,
          name: data.configuredModel,
          provider: '',
        }
        : null
      setAvailableModels(
        configuredDefaultModel && !models.some(model => model.id === configuredDefaultModel.id)
          ? [...models, configuredDefaultModel]
          : models,
      )
      if (configuredDefaultModel) {
        setFormData(prev => prev.model_id ? prev : {
          ...prev,
          model_id: configuredDefaultModel.id,
          provider_name: configuredDefaultModel.provider,
        })
      }
      return configuredDefaultModel
    }).catch(err => {
      console.error(err)
      return null
    })

    if (!isEditMode) {
      // Load available skills and MCP servers for create mode
      // Each API call is independent so one failure doesn't block others
      listSkills()
        .then(skillsData => {
          const visibleSkills = (skillsData || []).filter((s: any) => !s.disabled && (s.templateSkill || s.defaultEnabled))
          const defaultEnabledSkillNames = new Set(
            visibleSkills.filter((s: any) => s.defaultEnabled).map((s: any) => s.name),
          )
          const resultSkills = visibleSkills.map((s: any) => ({
            id: s.name,
            name: s.name,
            description: s.description || '',
            icon: 'wrench',
            enabled: s.defaultEnabled === true,
            disabled: s.disabled === true,
            defaultEnabled: s.defaultEnabled === true,
            templateSkill: s.templateSkill === true,
          }))
          console.log('resultSkills==>', resultSkills)
          setSkills(resultSkills)
          setSelectedSkills(defaultEnabledSkillNames)
        })
        .catch(err => console.error('Failed to load skills:', err))

      listMCPServers()
        .then(mcpData => {
          setMcpServers(mcpData.servers || [])
        })
        .catch(err => console.error('Failed to load MCP servers:', err))

      getEmployeeChannelDefinitions(formData.id || 'new')
        .then(channelDefData => {
          setChannelDefinitions(channelDefData.channels || {})
        })
        .catch(err => console.error('Failed to load channel definitions:', err))

      return
    }

    const loadEmployee = async () => {
      if (!id) return
      try {
        // Load employee data first (most important)
        const empData = await getEmployee(id)

        // Load other data in parallel, but handle errors independently
        const [skillsData, mcpData, channelDefData, channelConfigData, modelData, knowledgeData, fallbackDefaultModel] = await Promise.all([
          listAvailableSkills(id).catch(() => []),
          getEmployeeMCPServers(id).catch(() => ({ servers: [] })),
          getEmployeeChannelDefinitions(id).catch(() => ({ channels: {} })),
          getEmployeeChannels(id).catch(() => ({ channels: [] })),
          getEmployeeModelConfig(id).catch(() => ({ provider_name: '', model_id: '', token_budget: null })),
          fetchJSON<{ files: KnowledgeFile[] }>(`/api/employee/profiles/${encodeURIComponent(id)}/knowledge`).catch(() => ({ files: [] })),
          modelsPromise,
        ])

        // Set form data from employee
        const form_data = {
          id: empData.id,
          name: empData.name,
          role: empData.role,
          avatar: empData.avatar || '',
          emoji: empData.emoji || '',
          bio: empData.bio || '',
          persona_description: empData.persona_description || '',
          persona_tone: empData.persona_tone || '随和',
          personality: (empData.persona.personality
             || []).join(', '),
          expertise: (empData.persona.expertise || []).join(', '),
          is_core: empData.is_core || false,
          status: empData.status || 'draft',
          provider_name: modelData.provider_name || fallbackDefaultModel?.provider || '',
          model_id: modelData.model_id || fallbackDefaultModel?.id || '',
          token_budget: modelData.token_budget?.toString() || '',
        }
        setFormData(form_data)

        // Map skills with enabled status (both enabled and disabled from employee.yaml)
        // empData.skills_preferences.enabled contains enabled skill names
        // empData.skills_preferences.disabled contains disabled skill names
        const empEnabledSkillNames = new Set(empData.skills_preferences?.enabled || [])
        // Skills not in enabled or disabled lists are "not globally disabled and not assigned" → show but don't select
        const empDisabledSkillNames = new Set(empData.skills_preferences?.disabled || [])
        // Keep skills that are: 1) not globally disabled, OR 2) already assigned to this employee
        const mappedSkills = (skillsData || [])
          .filter((s: any) => s.disabled !== true || empDisabledSkillNames.has(s.name) || empEnabledSkillNames.has(s.name))
          .map((s: any) => ({
            id: s.name,
            name: s.name,
            description: s.description || '',
            icon: 'wrench',
            enabled: empEnabledSkillNames.has(s.name),
          }))
          console.log('mappedSkills==>', mappedSkills)
        setSkills(mappedSkills)
        setSelectedSkills(empEnabledSkillNames)

        // Load all MCP servers for edit mode
        const allMcpData = await listMCPServers().catch(() => ({ servers: [] }))
        setMcpServers(allMcpData.servers || [])
        const enabledMcpIds = new Set(
          (mcpData.servers || []).filter((s: any) => s.enabled).map((s: any) => s.id)
        )
        setSelectedMcpServers(enabledMcpIds)

        // Set channel definitions and configs
        setChannelDefinitions(channelDefData.channels)
        const configMap: Record<string, ChannelConfig> = {}
        const enabledChannelIds = new Set<string>()
        for (const ch of channelConfigData.channels || []) {
          configMap[ch.channel_type] = {
            ...ch,
            config: ch.config || {},
          }
          if (ch.enabled) {
            enabledChannelIds.add(ch.channel_type)
          }
        }
        setChannelConfigs(configMap)
        setSelectedChannels(enabledChannelIds)

        // Load knowledge files
        setKnowledgeFiles(knowledgeData.files || [])
      } catch (error) {
        console.error('Failed to load employee:', error)
      } finally {
        setLoading(false)
      }
    }

    loadEmployee()
  }, [id, isEditMode])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }))
  }

  const handleCheckboxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.checked }))
  }

  const toggleSkill = (skillId: string) => {
    setSelectedSkills(prev => {
      const next = new Set(prev)
      if (next.has(skillId)) {
        next.delete(skillId)
      } else {
        next.add(skillId)
      }
      return next
    })
  }

  const toggleMcpServer = (serverId: string) => {
    setSelectedMcpServers(prev => {
      const next = new Set(prev)
      if (next.has(serverId)) {
        next.delete(serverId)
      } else {
        next.add(serverId)
      }
      return next
    })
  }

  const toggleChannel = (channelId: string) => {
    setSelectedChannels(prev => {
      const next = new Set(prev)
      if (next.has(channelId)) {
        next.delete(channelId)
      } else {
        next.add(channelId)
      }
      return next
    })
  }

  const openChannelConfig = (channelType: string) => {
    const config = channelConfigs[channelType]
    const def = channelDefinitions[channelType]

    // Field key mapping: camelCase (UI field key) -> snake_case (storage key)
    const fieldKeyMap: Record<string, string> = {
      clientId: 'client_id',
      clientSecret: 'client_secret',
      webhookEnabled: 'webhook_enabled',
      webhookHost: 'webhook_host',
      webhookPort: 'webhook_port',
      webhookToken: 'webhook_token',
      webhookSecret: 'webhook_secret',
    }

    const initialData: Record<string, string | boolean> = {}
    if (def?.fields) {
      for (const field of def.fields) {
        const storedKey = fieldKeyMap[field.key] || field.key
        const value = config?.config?.[storedKey]
        if (field.type === 'boolean') {
          initialData[field.key] = !!value
        } else {
          initialData[field.key] = (value as string) || ''
        }
      }
    }

    setConfiguringChannel(channelType)
    setConfigFormData(initialData)
  }

  const handleSaveChannelConfig = async () => {
    if (!configuringChannel) return

    // Validate required fields
    const def = channelDefinitions[configuringChannel]
    if (def?.fields) {
      for (const field of def.fields) {
        if (field.required && !configFormData[field.key]) {
          showToast({ message: `请填写必填项：${field.label}`, type: 'error' })
          return
        }
      }
    }

    setConfigSaving(true)
    try {
      // Create mode: buffer the config locally; it is persisted after the employee is created.
      if (!isEditMode) {
        setChannelConfigs(prev => ({
          ...prev,
          [configuringChannel]: {
            channel_type: configuringChannel,
            enabled: true,
            config: { ...configFormData },
          },
        }))
        setSelectedChannels(prev => new Set(prev).add(configuringChannel))
        setConfiguringChannel(null)
        showToast({ message: '配置已暂存，创建员工后生效', type: 'success' })
        return
      }

      if (!id) return
      await saveEmployeeChannelConfig(id, configuringChannel, {
        enabled: true,
        config: configFormData,
      })

      setChannelConfigs(prev => ({
        ...prev,
        [configuringChannel]: {
          channel_type: configuringChannel,
          enabled: true,
          config: configFormData,
        },
      }))
      setConfiguringChannel(null)
      showToast({ message: '保存成功！', type: 'success' })
    } catch (err) {
      console.error('Failed to save channel config:', err)
      showToast({ message: '保存失败', type: 'error' })
    } finally {
      setConfigSaving(false)
    }
  }

  const handleUploadKnowledge = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !id) return

    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)

      const res = await fetch(`/api/employee/profiles/${encodeURIComponent(id)}/knowledge`, {
        method: 'POST',
        credentials: 'include',
        body: formData,
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }))
        throw new Error(err.detail || 'Upload failed')
      }

      // Refresh file list
      const knowledgeData = await fetchJSON<{ files: KnowledgeFile[] }>(
        `/api/employee/profiles/${encodeURIComponent(id)}/knowledge`
      )
      setKnowledgeFiles(knowledgeData.files || [])
    } catch (err) {
      console.error('Failed to upload file:', err)
      showToast({ message: '上传失败，请稍后重试', type: 'error' })
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    // 本地预览，无需 API
    const localPreviewUrl = URL.createObjectURL(file)
    setFormData(prev => ({ ...prev, avatar: localPreviewUrl }))

    if (isEditMode && id) {
      // 编辑模式：调用 API 上传
      setUploadingAvatar(true)
      try {
        const formData = new FormData()
        formData.append('file', file)
        const res = await fetch(`/api/employee/employees/${encodeURIComponent(id)}/avatar`, {
          method: 'POST',
          credentials: 'include',
          body: formData,
        })
        if (!res.ok) throw new Error('Upload failed')
        URL.revokeObjectURL(localPreviewUrl)
        const result = await res.json()
        const avatarUrl = result.avatar
          ? `/api/employee/employees/${encodeURIComponent(id)}/avatar?t=${Date.now()}`
          : formData.avatar
        setFormData(prev => ({ ...prev, avatar: avatarUrl }))
        showToast({ message: '头像上传成功！', type: 'success' })
      } catch (err) {
        showToast({ message: '上传失败：' + (err as Error).message, type: 'error' })
      } finally {
        setUploadingAvatar(false)
      }
    } else {
      // 创建模式：保存文件引用，提交时上传
      setAvatarFile(file)
    }
    e.target.value = ''
  }

  const handleDeleteKnowledge = async (fileId: string) => {
    if (!id) return

    setDeletingKnowledge(true)
    try {
      await fetchJSON(
        `/api/employee/profiles/${encodeURIComponent(id)}/knowledge/${encodeURIComponent(fileId)}`,
        {
          method: 'DELETE',
        }
      )
      setKnowledgeFiles(prev => prev.filter(f => f.id !== fileId))
      setDeleteKnowledgeTarget(null)
      showToast({ message: '文件已删除', type: 'success' })
    } catch (err) {
      console.error('Failed to delete file:', err)
      showToast({ message: '删除失败，请稍后重试', type: 'error' })
    } finally {
      setDeletingKnowledge(false)
    }
  }

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i]
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.id || !formData.name || !formData.role) {
      showToast({ message: '请填写必填项：ID、姓名、角色', type: 'error' })
      return
    }

    setSaving(true)
    try {
      const data = {
        ...formData,
        persona_description: formData.persona_description,
        persona_tone: formData.persona_tone,
        persona_personality: formData.personality.split(',').map(s => s.trim()).filter(Boolean),
        persona_expertise: formData.expertise.split(',').map(s => s.trim()).filter(Boolean),
      }

      let employeeId: string

      if (isEditMode && id) {
        // Update existing employee
        await updateEmployee(id, {
          name: data.name,
          role: data.role,
          avatar: data.avatar,
          emoji: data.emoji,
          bio: data.bio,
          persona_description: data.persona_description,
          persona_tone: data.persona_tone,
          persona_personality: data.persona_personality,
          persona_expertise: data.persona_expertise,
          is_core: data.is_core,
          status: data.status,
        })
        employeeId = id

        // Update skills
        // Use selectedSkills as source of truth - call assignSkill for each selected skill
        // regardless of current skill.enabled state (which may be stale from loadEmployee)
        console.log('[DEBUG] selectedSkills:', Array.from(selectedSkills))
        console.log('[DEBUG] skills state:', skills.map(s => ({ id: s.id, enabled: s.enabled })))
        for (const skillId of selectedSkills) {
          const skillInState = skills.find(s => s.id === skillId)
          if (!skillInState || !skillInState.enabled) {
            console.log('[DEBUG] calling assignSkill for:', skillId, 'skillInState=', !!skillInState, 'enabled=', skillInState?.enabled)
            await assignSkill(id, skillId, true)
          }
        }
        // Remove skills that were deselected
        for (const skill of skills) {
          if (!selectedSkills.has(skill.id) && skill.enabled) {
            console.log('[DEBUG] calling removeSkill:', skill.id)
            await removeSkill(id, skill.id)
          }
        }
        console.log('[DEBUG] skills loop done')

        // Update MCP servers
        const bindings = await fetchJSON<{ bindings: Array<{ id: string; server_id: string }> }>(
          `/api/mcp/employees/${id}/bindings`
        )
        const existingBindings = new Map(bindings.bindings.map(b => [b.server_id, b.id]))

        for (const server of mcpServers) {
          const serverName = server.name
          if (selectedMcpServers.has(serverName) && !existingBindings.has(serverName)) {
            await bindEmployeeToMCP(id, serverName)
          } else if (!selectedMcpServers.has(serverName) && existingBindings.has(serverName)) {
            await unbindEmployeeFromMCP(id, existingBindings.get(serverName)!)
          }
        }

        // Update model config
        if (formData.provider_name && formData.model_id) {
          await setEmployeeModelConfig(id, {
            provider_name: formData.provider_name,
            model_id: formData.model_id,
            token_budget: formData.token_budget ? parseInt(formData.token_budget, 10) : undefined,
          })
        }

        // Update channel configs
        const currentChannels = channelConfigs || {}
        const currentEnabledIds = new Set(Object.keys(currentChannels).filter(k => currentChannels[k]?.enabled))
        for (const channelId of selectedChannels) {
          if (!currentEnabledIds.has(channelId)) {
            await saveEmployeeChannelConfig(id, channelId, { enabled: true, config: currentChannels[channelId]?.config || {} })
            // Update state to reflect enable so subsequent operations work correctly
            setChannelConfigs(prev => {
              const next = { ...prev }
              if (next[channelId]) {
                next[channelId] = { ...next[channelId], enabled: true }
              } else {
                next[channelId] = { channel_type: channelId, enabled: true, config: currentChannels[channelId]?.config || {} }
              }
              return next
            })
          }
        }
        for (const channelId of currentEnabledIds) {
          if (!selectedChannels.has(channelId)) {
            await deleteEmployeeChannelConfig(id, channelId)
            // Update state to reflect deletion so re-enable works correctly
            setChannelConfigs(prev => {
              const next = { ...prev }
              if (next[channelId]) {
                next[channelId] = { ...next[channelId], enabled: false }
              }
              return next
            })
          }
        }

        setEditing(false)
        showToast({ message: '保存成功！', type: 'success' })

        // Reload employee data so skills state is fresh for the next edit cycle
        if (id) {
          const [empData, skillsData] = await Promise.all([
            getEmployee(id),
            listAvailableSkills(id).catch(() => []),
          ])

          const empEnabledSkillNames = new Set(empData.skills_preferences?.enabled || [])
          const empDisabledSkillNames = new Set(empData.skills_preferences?.disabled || [])
          const mappedSkills = (skillsData || [])
            .filter((s: any) => s.disabled !== true || empDisabledSkillNames.has(s.name) || empEnabledSkillNames.has(s.name))
            .map((s: any) => ({
              id: s.name,
              name: s.name,
              description: s.description || '',
              icon: 'wrench',
              enabled: empEnabledSkillNames.has(s.name),
            }))
            console.log('mappedSkills222==>', mappedSkills)
          setSkills(mappedSkills)
          setSelectedSkills(empEnabledSkillNames)
        }
      } else {
        // Create new employee
        const result = await createEmployee(data)
        employeeId = result.id

        // 创建模式下如果选了头像文件，上传到新员工
        if (avatarFile) {
          try {
            const uploadFormData = new FormData()
            uploadFormData.append('file', avatarFile)
            const uploadRes = await fetch(`/api/employee/employees/${encodeURIComponent(employeeId)}/avatar`, {
              method: 'POST',
              credentials: 'include',
              body: uploadFormData,
            })
            if (uploadRes.ok) {
              const uploadResult = await uploadRes.json()
              if (uploadResult.avatar) {
                await updateEmployee(employeeId, { avatar: uploadResult.avatar })
              }
            }
          } catch (err) {
            console.error('Failed to upload avatar:', err)
          }
        }

        const headers = {
          'Content-Type': 'application/json',
        }

        // Track errors for reporting
        const errors: string[] = []

        // Assign skills
        for (const skillId of selectedSkills) {
          try {
            await assignSkill(employeeId, skillId, true)
          } catch (err: any) {
            console.error('Failed to assign skill:', skillId, err)
            errors.push(`技能 ${skillId} 分配失败`)
          }
        }

        // Bind MCP servers
        for (const serverName of selectedMcpServers) {
          try {
            await fetchJSON(`/api/mcp/employees/${employeeId}/bindings`, {
              method: 'POST',
              headers,
              body: JSON.stringify({ server_id: serverName }),
            })
          } catch (err: any) {
            console.error('Failed to bind MCP server:', serverName, err)
            errors.push(`MCP ${serverName} 绑定失败`)
          }
        }

        // Enable channels (with any credentials configured in create mode)
        for (const channelId of selectedChannels) {
          try {
            const bufferedConfig = channelConfigs[channelId]?.config || {}
            await saveEmployeeChannelConfig(employeeId, channelId, { enabled: true, config: bufferedConfig })
          } catch (err: any) {
            console.error('Failed to enable channel:', channelId, err)
            errors.push(`渠道 ${channelId} 启用失败`)
          }
        }

        // Set model config
        if (formData.provider_name && formData.model_id) {
          try {
            await setEmployeeModelConfig(employeeId, {
              provider_name: formData.provider_name,
              model_id: formData.model_id,
              token_budget: formData.token_budget ? parseInt(formData.token_budget, 10) : undefined,
            })
          } catch (err: any) {
            console.error('Failed to set model config:', err)
            errors.push('模型配置失败')
          }
        }

        if (result.gateway_error) {
          showToast({ message: '角色创建成功，但网关启动失败！', type: 'warning' })
        } else if (errors.length > 0) {
          showToast({ message: `员工创建成功，但以下配置失败：${errors.join(', ')}`, type: 'error' })
        } else {
          showToast({ message: '员工创建成功！', type: 'success' })
        }
        navigate(`/employees/${employeeId}`)
      }
    } catch (err: any) {
      console.error('Failed to save employee:', err)
      showToast({ message: (isEditMode ? '保存' : '创建') + '失败：' + (err.message || '请稍后重试'), type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  const tabs: Array<{ key: TabKey; label: string; icon: React.ElementType }> = [
    { key: 'basic', label: '基本', icon: User },
    { key: 'persona', label: '人格', icon: Sparkles },
    { key: 'skills', label: '技能', icon: Wrench },
    { key: 'mcp', label: 'MCP', icon: Cpu },
    { key: 'channel', label: '渠道', icon: Radio },
    { key: 'model', label: '模型', icon: Zap },
    { key: 'history', label: '会话记录', icon: MessageSquare },
  ]

  const channels = Object.values(channelDefinitions).map(def => ({
    id: def.id,
    name: def.name,
    desc: def.description,
    icon: def.icon,
  }))

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="animate-spin text-primary" size={32} />
      </div>
    )
  }

  return (
    <div className="h-full overflow-y-auto p-8">
      {/* Header */}
      <div className="mb-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/employees')}
              className="p-2 rounded-lg hover:bg-bg-tertiary transition-colors"
            >
              <ArrowLeft size={20} className="text-text-secondary" />
            </button>
            <div>
              <h1 className="text-xl font-bold text-text-primary">
                {isEditMode ? '编辑 AI 员工' : '创建 AI 员工'}
              </h1>
              <p className="text-sm text-text-secondary">
                {isEditMode ? '修改员工信息和能力配置' : '配置新员工的基本信息和能力'}
              </p>
            </div>
          </div>
          {isEditMode && (
            <div className="flex items-center gap-2">
              {editing ? (
                <>
                  <button
                    onClick={() => setEditing(false)}
                    className="px-4 py-2 rounded-lg text-sm text-text-secondary hover:bg-bg-tertiary transition-colors"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleSubmit}
                    disabled={saving}
                    className="flex items-center gap-2 px-4 py-2 gradient-primary text-white rounded-lg text-sm font-semibold shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50"
                  >
                    <Save size={16} />
                    保存
                  </button>
                </>
              ) : (
                <button
                  onClick={() => setEditing(true)}
                  className="px-4 py-2 rounded-lg text-sm text-text-secondary hover:bg-bg-tertiary transition-colors"
                >
                  编辑
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Employee Info Card - only show in edit mode */}
      {isEditMode && (
        <div className="rounded-2xl bg-bg-secondary border border-border-subtle p-6 mb-8">
          <div className="flex items-start gap-4">
            <div className="h-20 w-20 rounded-full bg-bg-tertiary flex items-center justify-center text-3xl overflow-hidden">
              {formData.avatar ? (
                <img src={formData.avatar} alt={formData.name} className="h-full w-full object-cover" />
              ) : (
                formData.emoji || '🤖'
              )}
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-2">
                <h2 className="text-lg font-semibold text-text-primary">{formData.name}</h2>
                {formData.is_core && (
                  <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-medium">
                    核心员工
                  </span>
                )}
              </div>
              <p className="text-sm text-text-secondary mb-2">{formData.bio || '暂无简介'}</p>
              <div className="flex flex-wrap gap-2">
                {(formData.personality ? formData.personality.split(',').slice(0, 4) : []).map((tag, i) => (
                  <span
                    key={i}
                    className="px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium"
                  >
                    {tag.trim()}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="border-b border-border-subtle mb-8">
        <div className="flex gap-1 overflow-x-auto">
          {tabs.map(tab => {
            const Icon = tab.icon
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === tab.key
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-secondary hover:text-text-primary'
                }`}
              >
                <Icon size={16} />
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit}>
        <div className="rounded-2xl bg-bg-secondary border border-border-subtle p-8">
          {activeTab === 'basic' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-text-tertiary mb-1.5">员工 ID *</label>
                  <input
                    type="text"
                    name="id"
                    value={formData.id}
                    onChange={handleChange}
                    placeholder="如：xiaoya"
                    className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                    required
                    disabled={isEditMode && !editing}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-text-tertiary mb-1.5">姓名 *</label>
                  <input
                    type="text"
                    name="name"
                    value={formData.name}
                    onChange={handleChange}
                    placeholder="如：小娅"
                    className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                    required
                    disabled={!editing}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-text-tertiary mb-1.5">角色 *</label>
                  <input
                    type="text"
                    name="role"
                    value={formData.role}
                    onChange={handleChange}
                    placeholder="如：办公助理"
                    className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                    required
                    disabled={!editing}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-text-tertiary mb-1.5">Emoji</label>
                  <input
                    type="text"
                    name="emoji"
                    value={formData.emoji}
                    onChange={handleChange}
                    placeholder="如：🤖"
                    maxLength={4}
                    className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                    disabled={!editing}
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-text-tertiary mb-1.5">头像</label>
                  <div className="flex items-start gap-4">
                    {/* Preview */}
                    <div className="h-20 w-20 rounded-xl bg-bg-tertiary overflow-hidden shrink-0">
                      {formData.avatar ? (
                        <img
                          src={formData.avatar}
                          alt="Avatar preview"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center text-2xl">
                          {formData.emoji || '🤖'}
                        </div>
                      )}
                    </div>

                    {/* Upload controls */}
                    <div className="flex-1 space-y-2">
                      {editing && (
                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-2 px-3 py-2 bg-bg-tertiary hover:bg-primary/10 hover:text-primary rounded-lg text-xs font-medium cursor-pointer transition-colors">
                            <Upload size={14} />
                            上传头像
                            <input
                              type="file"
                              className="hidden"
                              accept="image/png,image/jpeg,image/gif,image/webp"
                              onChange={handleAvatarUpload}
                              disabled={uploadingAvatar}
                            />
                          </label>
                          {uploadingAvatar && (
                            <span className="text-xs text-text-secondary flex items-center gap-1">
                              <Loader2 size={12} className="animate-spin" />
                              上传中...
                            </span>
                          )}
                        </div>
                      )}
                      <input
                        type="text"
                        name="avatar"
                        value={formData.avatar}
                        onChange={handleChange}
                        placeholder="/AIStaff/xiaoya.png"
                        className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                        disabled={!editing}
                      />
                      <p className="text-xs text-text-tertiary">
                        支持 PNG, JPG, GIF, WebP 格式，最大 5MB
                      </p>
                    </div>
                  </div>
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-text-tertiary mb-1.5">简介</label>
                  <textarea
                    name="bio"
                    value={formData.bio}
                    onChange={handleChange}
                    placeholder="一句话介绍这位 AI 员工..."
                    rows={2}
                    className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                    disabled={!editing}
                  />
                </div>
              </div>
              <div className="pt-4 border-t border-border-subtle">
                <label className="flex items-center gap-2 text-sm text-text-secondary">
                  <input
                    type="checkbox"
                    name="is_core"
                    checked={formData.is_core}
                    onChange={handleCheckboxChange}
                    className="rounded border-border-subtle text-primary focus:ring-primary/20"
                    disabled={!editing}
                  />
                  核心员工（常驻运行，占用更多资源）
                </label>
              </div>
            </div>
          )}

          {activeTab === 'persona' && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-text-tertiary mb-1.5">人设描述</label>
                <textarea
                  name="persona_description"
                  value={formData.persona_description}
                  onChange={handleChange}
                  placeholder="如：随和、高效、贴心的办公助理"
                  rows={3}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                  disabled={!editing}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-text-tertiary mb-1.5">沟通风格</label>
                  <div ref={personaToneRef} className="relative">
                    <button
                      type="button"
                      onClick={() => editing && setPersonaToneOpen(open => !open)}
                      disabled={!editing}
                      className="w-full flex items-center justify-between rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-left outline-none transition-all disabled:opacity-50 focus:border-primary focus:ring-2 focus:ring-primary/20"
                    >
                      <span className="text-text-primary">{formData.persona_tone}</span>
                      <ChevronDown
                        size={16}
                        className={`text-text-tertiary transition-transform ${personaToneOpen ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {personaToneOpen && (
                      <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-xl bg-bg-secondary border border-border-medium shadow-xl">
                        {personaToneOptions.map(option => (
                          <button
                            key={option}
                            type="button"
                            onClick={() => {
                              setFormData(prev => ({ ...prev, persona_tone: option }))
                              setPersonaToneOpen(false)
                            }}
                            className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-left text-text-primary hover:bg-bg-tertiary transition-colors"
                          >
                            <span>{option}</span>
                            {option === formData.persona_tone && (
                              <span className="ml-auto rounded-lg bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">已选</span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-text-tertiary mb-1.5">性格标签</label>
                  <input
                    type="text"
                    name="personality"
                    value={formData.personality}
                    onChange={handleChange}
                    placeholder="用逗号分隔，如：随和，高效，贴心"
                    className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                    disabled={!editing}
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-text-tertiary mb-1.5">擅长领域</label>
                <textarea
                  name="expertise"
                  value={formData.expertise}
                  onChange={handleChange}
                  placeholder="用逗号分隔，如：日程管理，文档处理，会议安排"
                  rows={2}
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                  disabled={!editing}
                />
              </div>
            </div>
          )}

          {activeTab === 'skills' && (
            <div>
              <p className="text-sm text-text-secondary mb-4">
                {isEditMode ? '为该员工分配技能，使其具备相应的能力' : '选择要安装的技能'}
              </p>
              {skills.length === 0 ? (
                <div className="text-center py-12 text-text-tertiary">
                  <Wrench size={48} className="mx-auto mb-4 opacity-30" />
                  <p>暂无可用技能</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {skills.map(skill => (
                    <div
                      key={skill.id}
                      className={`flex items-center justify-between p-4 rounded-xl border transition-all ${
                        selectedSkills.has(skill.id)
                          ? 'bg-primary/5 border-primary/30'
                          : 'bg-bg-tertiary border-border-subtle'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`h-10 w-10 rounded-lg flex items-center justify-center ${
                          selectedSkills.has(skill.id) ? 'bg-primary/20' : 'bg-bg-secondary'
                        }`}>
                          <Wrench size={20} className={selectedSkills.has(skill.id) ? 'text-primary' : 'text-text-tertiary'} />
                        </div>
                        <div>
                          <h4 className="text-sm font-semibold text-text-primary flex items-center gap-2">
                            {skill.name}
                            {skill.disabled && (
                              <span className="text-xs px-1.5 py-0.5 rounded bg-gray-500/10 text-gray-500">全局禁用</span>
                            )}
                          </h4>
                          <p className="text-xs text-text-tertiary">{skill.description}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleSkill(skill.id)}
                        disabled={!editing && isEditMode || (skill.disabled && !selectedSkills.has(skill.id))}
                        className={`h-6 w-11 rounded-full transition-colors ${
                          selectedSkills.has(skill.id) ? 'bg-primary' : 'bg-bg-tertiary'
                        } disabled:opacity-30`}
                      >
                        <div className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                          selectedSkills.has(skill.id) ? 'translate-x-5' : 'translate-x-0.5'
                        }`} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'mcp' && (
            <div>
              <p className="text-sm text-text-secondary mb-4">
                配置该员工可连接的 MCP 服务，扩展能力边界
              </p>
              {mcpServers.length === 0 ? (
                <div className="text-center py-12 text-text-tertiary">
                  <Cpu size={48} className="mx-auto mb-4 opacity-30" />
                  <p>暂无 MCP 服务</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {mcpServers.map(server => (
                    <div
                      key={server.name}
                      className={`flex items-center justify-between p-4 rounded-xl border transition-all ${
                        selectedMcpServers.has(server.name)
                          ? 'bg-primary/5 border-primary/30'
                          : 'bg-bg-tertiary border-border-subtle'
                      }`}
                    >
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className={`h-10 w-10 rounded-lg flex items-center justify-center ${
                          selectedMcpServers.has(server.name) ? 'bg-primary/20' : 'bg-bg-secondary'
                        }`}>
                          <Cpu size={20} className={selectedMcpServers.has(server.name) ? 'text-primary' : 'text-text-tertiary'} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <h4 className="text-sm font-semibold text-text-primary">{server.name}</h4>
                            <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                              server.type === 'http' ? 'bg-blue-500/10 text-blue-600' :
                              server.type === 'ws' ? 'bg-purple-500/10 text-purple-600' :
                              'bg-gray-500/10 text-gray-500'
                            }`}>
                              {server.type.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-xs text-text-tertiary truncate">
                            {server.endpoint || '本地服务'}
                          </p>
                          {server.description && (
                            <p className="text-xs text-text-secondary mt-1">{server.description}</p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleMcpServer(server.name)}
                        disabled={!editing && isEditMode}
                        className={`h-6 w-11 rounded-full transition-colors ${
                          selectedMcpServers.has(server.name) ? 'bg-primary' : 'bg-bg-tertiary'
                        } disabled:opacity-50`}
                      >
                        <div className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                          selectedMcpServers.has(server.name) ? 'translate-x-5' : 'translate-x-0.5'
                        }`} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'channel' && (
            <div>
              <p className="text-sm text-text-secondary mb-4">
                配置该员工支持的沟通渠道
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {channels.map(channel => (
                  <div
                    key={channel.id}
                    className={`flex items-center justify-between p-4 rounded-xl border transition-all ${
                      selectedChannels.has(channel.id)
                        ? 'bg-primary/5 border-primary/30'
                        : 'bg-bg-tertiary border-border-subtle'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`h-10 w-10 rounded-lg flex items-center justify-center text-xl ${
                        selectedChannels.has(channel.id) ? 'bg-primary/20' : 'bg-bg-secondary'
                      }`}>
                        {channel.icon}
                      </div>
                      <div>
                        <h4 className="text-sm font-semibold text-text-primary">{channel.name}</h4>
                        <p className="text-xs text-text-tertiary">{channel.desc}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {channelDefinitions[channel.id]?.fields?.length > 0 && selectedChannels.has(channel.id) && (
                        <button
                          type="button"
                          onClick={() => openChannelConfig(channel.id)}
                          className="rounded-lg p-2 text-text-tertiary hover:text-primary hover:bg-primary/10 transition-colors"
                          title="配置 API 密钥"
                        >
                          <Settings size={16} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleChannel(channel.id)}
                        disabled={!editing && isEditMode}
                        className={`h-6 w-11 rounded-full transition-colors ${
                          selectedChannels.has(channel.id) ? 'bg-primary' : 'bg-bg-tertiary'
                        } disabled:opacity-50`}
                      >
                        <div className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                          selectedChannels.has(channel.id) ? 'translate-x-5' : 'translate-x-0.5'
                        }`} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'model' && (
            <div className="space-y-4">
              <p className="text-sm text-text-secondary mb-4">
                配置该员工使用的 LLM 模型和 Token 预算
              </p>
              <div>
                <label className="block text-sm font-medium text-text-tertiary mb-1.5">模型</label>
                <SearchableSelect
                  value={formData.model_id || ''}
                  options={availableModels}
                  onChange={(id, option) => {
                    setFormData(prev => ({
                      ...prev,
                      provider_name: option.provider || '',
                      model_id: id,
                    }))
                  }}
                  placeholder="选择模型"
                  disabled={!editing}
                  emptyMessage="暂无可用模型，请先在系统设置中配置"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-text-tertiary mb-1.5">
                  每日 Token 预算（可选）
                </label>
                <input
                  type="number"
                  value={formData.token_budget}
                  onChange={handleChange}
                  disabled={!editing}
                  placeholder="不限制则留空"
                  className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
                />
              </div>
            </div>
          )}

          {activeTab === 'knowledge' && isEditMode && id && (
            <div>
              <p className="text-sm text-text-secondary mb-4">
                上传和管理文档以增强员工专业能力
              </p>

              {/* Upload Area */}
              <div className="mb-6">
                <label className="flex flex-col items-center justify-center w-full h-32 rounded-2xl border-2 border-dashed border-border-subtle bg-bg-tertiary hover:border-primary/30 transition-all cursor-pointer">
                  <div className="flex flex-col items-center justify-center pt-5 pb-6">
                    {uploading ? (
                      <Loader2 className="animate-spin text-primary mb-3" size={24} />
                    ) : (
                      <Upload className="text-text-tertiary mb-3" size={24} />
                    )}
                    <p className="mb-1 text-sm text-text-secondary">
                      <span className="font-semibold">点击上传</span> 或拖拽文件到此处
                    </p>
                    <p className="text-xs text-text-tertiary">
                      支持 PDF, DOCX, TXT, MD 等格式
                    </p>
                  </div>
                  <input
                    type="file"
                    className="hidden"
                    accept=".pdf,.docx,.txt,.md,.json"
                    onChange={handleUploadKnowledge}
                    disabled={uploading}
                  />
                </label>
              </div>

              {/* File List */}
              <div className="rounded-2xl bg-bg-secondary border border-border-subtle overflow-hidden">
                <div className="divide-y divide-border-subtle">
                  {knowledgeFiles.map(file => (
                    <div
                      key={file.id}
                      className="flex items-center justify-between p-4 hover:bg-bg-tertiary transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-tertiary">
                          <FileText size={20} className="text-text-secondary" />
                        </div>
                        <div>
                          <h3 className="text-sm font-medium text-text-primary">
                            {file.name}
                          </h3>
                          <p className="text-xs text-text-tertiary">
                            {formatFileSize(file.size)} · {new Date(file.uploadedAt).toLocaleDateString('zh-CN')}
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => setDeleteKnowledgeTarget(file.id)}
                        className="p-2 rounded-lg text-text-tertiary hover:text-error hover:bg-error-bg transition-all"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>

                {knowledgeFiles.length === 0 && (
                  <div className="text-center py-12">
                    <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-bg-tertiary mb-3">
                      <FileText size={24} className="text-text-tertiary" />
                    </div>
                    <p className="text-text-secondary">暂无知识库文件</p>
                    <p className="text-xs text-text-tertiary mt-1">
                      上传文档以增强该员工的专业能力
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'knowledge' && !isEditMode && (
            <div>
              <p className="text-sm text-text-secondary mb-4">
                请先创建员工后再管理知识库
              </p>
              <div className="text-center py-12 text-text-tertiary">
                <Book size={48} className="mx-auto mb-4 opacity-30" />
                <p>知识库功能仅在编辑模式下可用</p>
              </div>
            </div>
          )}

          {activeTab === 'history' && (
            <div>
              <p className="text-sm text-text-secondary mb-4">
                查看与该员工的历史对话记录
              </p>
              <div className="text-center py-12 text-text-tertiary">
                <MessageSquare size={48} className="mx-auto mb-4 opacity-30" />
                <p>会话记录功能开发中...</p>
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-3 mt-8">
          <button
            type="button"
            onClick={() => navigate(isEditMode ? `/employees/${id}` : '/employees')}
            className="px-6 py-2.5 rounded-xl border border-border-subtle text-sm font-medium text-text-secondary hover:bg-bg-tertiary transition-all"
          >
            取消
          </button>
          {isEditMode ? (
            editing && (
              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-2 px-6 py-2.5 gradient-primary text-white rounded-xl text-sm font-semibold shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50"
              >
                {saving && <Loader2 size={16} className="animate-spin" />}
                <Save size={16} />
                保存
              </button>
            )
          ) : (
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 px-6 py-2.5 gradient-primary text-white rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50"
            >
              {saving && <Loader2 size={16} className="animate-spin" />}
              <Save size={16} />
              创建员工
            </button>
          )}
        </div>
      </form>

      {/* Channel Config Modal */}
      {configuringChannel && channelDefinitions[configuringChannel] && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-bg-secondary border border-border-medium p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-text-primary">
                配置 {channelDefinitions[configuringChannel].name} - API 密钥
              </h3>
              <button onClick={() => setConfiguringChannel(null)} className="text-text-tertiary hover:text-text-primary">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4">
              {channelDefinitions[configuringChannel].fields.map(field => (
                <div key={field.key}>
                  {field.type === 'boolean' ? (
                    <label className="flex items-center justify-between">
                      <div>
                        <span className="text-sm font-medium text-text-primary">{field.label}</span>
                        {field.hint && <p className="text-xs text-text-tertiary mt-0.5">{field.hint}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => setConfigFormData({ ...configFormData, [field.key]: !configFormData[field.key] })}
                        className={`h-6 w-11 rounded-full transition-colors ${configFormData[field.key] ? 'bg-primary' : 'bg-bg-tertiary'}`}
                      >
                        <div className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${configFormData[field.key] ? 'translate-x-5' : 'translate-x-0.5'}`} />
                      </button>
                    </label>
                  ) : (
                    <>
                      <label className="block text-xs font-medium text-text-tertiary mb-1.5">
                        {field.label} {field.required && <span className="text-error">*</span>}
                      </label>
                      {field.type === 'password' ? (
                        <input
                          type="password"
                          value={(configFormData[field.key] as string) || ''}
                          onChange={e => setConfigFormData({ ...configFormData, [field.key]: e.target.value })}
                          className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                          placeholder={`请输入${field.label}`}
                        />
                      ) : field.type === 'email' ? (
                        <input
                          type="email"
                          value={(configFormData[field.key] as string) || ''}
                          onChange={e => setConfigFormData({ ...configFormData, [field.key]: e.target.value })}
                          className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                          placeholder={`请输入${field.label}`}
                        />
                      ) : field.type === 'number' ? (
                        <input
                          type="number"
                          value={(configFormData[field.key] as string) || ''}
                          onChange={e => setConfigFormData({ ...configFormData, [field.key]: e.target.value })}
                          className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                          placeholder={`请输入${field.label}`}
                        />
                      ) : (
                        <input
                          type="text"
                          value={(configFormData[field.key] as string) || ''}
                          onChange={e => setConfigFormData({ ...configFormData, [field.key]: e.target.value })}
                          className="w-full rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-text-primary outline-none focus:ring-2 focus:ring-primary/20"
                          placeholder={`请输入${field.label}`}
                        />
                      )}
                    </>
                  )}
                </div>
              ))}

              <div className="flex gap-3 pt-4">
                <button
                  onClick={() => setConfiguringChannel(null)}
                  className="flex-1 rounded-xl bg-bg-tertiary px-4 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary transition-all"
                >
                  取消
                </button>
                <button
                  onClick={handleSaveChannelConfig}
                  disabled={configSaving}
                  className="flex-1 rounded-xl gradient-primary px-4 py-2.5 text-sm font-semibold text-white shadow-md hover:shadow-lg transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {configSaving && <Loader2 size={16} className="animate-spin" />}
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleteKnowledgeTarget}
        title="提示"
        message="确定要删除这个文件吗？"
        confirmLabel="确认删除"
        variant="warning"
        loading={deletingKnowledge}
        onConfirm={() => handleDeleteKnowledge(deleteKnowledgeTarget!)}
        onCancel={() => setDeleteKnowledgeTarget(null)}
      />
    </div>
  )
}
