import { useState, useEffect } from 'react'
import { listSkills, toggleSkill, deleteSkill, uploadSkillZip, downloadSkillUrl } from '../lib/api'
import type { Skill } from '../lib/api'
import { Zap, Loader2, Search, Download, Check, Upload, Trash2 } from 'lucide-react'
import ConfirmModal from '../components/ConfirmModal'

export default function SkillStore() {
  const [skills, setSkills] = useState<Skill[]>([])
  const [loading, setLoading] = useState(true)

  // Search state
  const [query, setQuery] = useState('')

  // Toggle state
  const [toggling, setToggling] = useState<string | null>(null)

  // Delete state
  const [deleting, setDeleting] = useState<string | null>(null)
  const [confirmSkill, setConfirmSkill] = useState<Skill | null>(null)

  // Upload state
  const [uploading, setUploading] = useState(false)
  const [uploadMsg, setUploadMsg] = useState('')
  const [error, setError] = useState('')

  const refreshSkills = () => {
    listSkills().then(setSkills).catch(() => setSkills([]))
  }

  useEffect(() => {
    listSkills()
      .then(setSkills)
      .catch(() => setSkills([]))
      .finally(() => setLoading(false))
  }, [])

  // Filtered skills based on search query
  const filteredSkills = query.trim()
    ? skills.filter(s => s.name.toLowerCase().includes(query.toLowerCase()) || s.description?.toLowerCase().includes(query.toLowerCase()))
    : skills

  const handleToggle = async (skill: Skill) => {
    if (toggling) return
    // Backend list transform emits `disabled: true` for disabled skills and
    // `disabled: undefined` for enabled ones (never `false`). So "currently
    // disabled" is `disabled === true`; the toggle target is its inverse.
    const newEnabled = skill.disabled === true
    setToggling(skill.name)
    try {
      await toggleSkill(skill.name, newEnabled)
      // Update local state immediately
      setSkills(prev =>
        prev.map(s =>
          s.name === skill.name ? { ...s, disabled: !newEnabled } : s
        )
      )
    } catch {
      // Revert on error — refresh from server
      refreshSkills()
    } finally {
      setToggling(null)
    }
  }

  const handleDelete = async (skill: Skill) => {
    setConfirmSkill(skill)
  }

  const confirmDelete = async () => {
    const skill = confirmSkill
    if (!skill || deleting) return
    setDeleting(skill.name)
    setError('')
    try {
      await deleteSkill(skill.name)
      setSkills(prev => prev.filter(s => s.name !== skill.name))
    } catch (err: any) {
      setError(err?.message || `删除技能「${skill.name}」失败`)
    } finally {
      setDeleting(null)
      setConfirmSkill(null)
    }
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = '' // reset input
    setUploading(true)
    setUploadMsg('')
    setError('')
    try {
      const result = await uploadSkillZip(file)
      setUploadMsg(`技能「${result.name}」上传成功`)
      refreshSkills()
      setTimeout(() => setUploadMsg(''), 3000)
    } catch (err: any) {
      setError(err?.message || '上传失败')
    } finally {
      setUploading(false)
    }
  }

  const handleDownload = async (name: string) => {
    const url = downloadSkillUrl(name)
    try {
      const res = await fetch(url, { credentials: 'include' })
      if (!res.ok) throw new Error('Download failed')
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${name}.zip`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch {
      setError(`下载技能「${name}」失败`)
    }
  }

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mb-10 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">技能管理</h1>
          <p className="mt-2 text-sm text-text-tertiary">
            管理已安装的 AI 技能扩展
          </p>
        </div>
        <label className={`flex items-center gap-2 rounded-xl border border-border-subtle bg-bg-secondary px-4 py-2.5 text-sm text-text-secondary hover:text-primary hover:border-primary/30 transition-all cursor-pointer ${uploading ? 'opacity-50 pointer-events-none' : ''}`}>
          {uploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
          {uploading ? '上传中...' : '上传技能 (.zip)'}
          <input type="file" accept=".zip" onChange={handleUpload} className="hidden" disabled={uploading} />
        </label>
      </div>

      {uploadMsg && (
        <div className="mb-4 rounded-xl bg-success-bg p-3 text-sm text-success flex items-center gap-2 border border-success/20">
          <Check size={16} />
          {uploadMsg}
        </div>
      )}

      {/* Search bar */}
      <div className="mb-8 flex gap-3">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-border-subtle bg-bg-secondary px-4 py-2.5 shadow-sm block-3d">
          <Search size={16} className="text-text-tertiary" />
          <input
            type="text"
            placeholder="搜索已安装的技能..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            className="flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-tertiary"
          />
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl bg-error-bg p-3 text-sm text-error border border-error/20">
          {error}
        </div>
      )}

      {/* Installed skills */}
      <div>
        <h2 className="mb-3 text-base font-semibold text-text-primary">
          {query ? '搜索结果' : '已安装技能'}
          <span className="ml-2 text-sm font-normal text-text-tertiary">({filteredSkills.length})</span>
        </h2>
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 size={24} className="animate-spin text-primary" />
          </div>
        ) : filteredSkills.length === 0 ? (
          <div className="rounded-2xl border border-border-subtle bg-bg-secondary p-8 text-center text-sm text-text-tertiary">
            {query ? '未找到匹配的技能' : '暂无已安装技能'}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-6">
            {filteredSkills.map(skill => {
              const isDisabled = skill.disabled === true
              const isToggling = toggling === skill.name
              return (
                <div
                  key={skill.name}
                  className={`block-3d rounded-2xl border p-6 transition-all ${
                    isDisabled
                      ? 'border-border-subtle opacity-60'
                      : 'border-border-subtle'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10">
                      <Zap size={20} className={isDisabled ? 'text-text-tertiary' : 'text-primary'} />
                    </div>
                    {/* Toggle switch */}
                    <button
                      onClick={() => handleToggle(skill)}
                      disabled={isToggling}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        isDisabled ? 'bg-border-subtle' : 'bg-success'
                      } ${isToggling ? 'opacity-50' : 'cursor-pointer'}`}
                      title={isDisabled ? '点击启用' : '点击禁用'}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                          isDisabled ? 'translate-x-0.5' : 'translate-x-[18px]'
                        }`}
                      />
                    </button>
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-text-primary">{skill.name}</h3>
                  <p className="mt-1 text-xs text-text-tertiary leading-relaxed line-clamp-2">{skill.description}</p>
                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {skill.source && (
                        <span className="text-xs text-dark-text-secondary">
                          来源: {skill.source}
                        </span>
                      )}
                      {isDisabled && (
                        <span className="text-xs text-accent-yellow">已禁用</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDownload(skill.name) }}
                        className="flex items-center gap-1 rounded px-2 py-1 text-xs text-dark-text-secondary hover:text-accent-blue hover:bg-accent-blue/10 transition-colors"
                        title={`下载 ${skill.name}.zip`}
                      >
                        <Download size={12} />
                        下载
                      </button>
                      {skill.source !== 'builtin' && (
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDelete(skill) }}
                          disabled={deleting === skill.name}
                          className="flex items-center gap-1 rounded px-2 py-1 text-xs text-dark-text-secondary hover:text-accent-red hover:bg-accent-red/10 transition-colors disabled:opacity-50"
                          title={`删除 ${skill.name}`}
                        >
                          {deleting === skill.name ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                          删除
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmSkill !== null}
        title="确认删除"
        message={
          <>
            确定要删除技能「<span className="font-semibold text-text-primary">{confirmSkill?.name}</span>」吗？此操作不可撤销。
          </>
        }
        confirmLabel="删除"
        cancelLabel="取消"
        variant="warning"
        loading={deleting !== null}
        onConfirm={confirmDelete}
        onCancel={() => setConfirmSkill(null)}
      />
    </div>
  )
}
