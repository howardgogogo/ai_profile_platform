import { useState, useEffect } from 'react'
import { listSkills, searchSkills, installSkill, toggleSkill, deleteSkill, scanGitSkills, installGitSkills, uploadSkillZip, downloadSkillUrl, getAccessToken } from '../lib/api'
import type { Skill, SkillSearchResult, GitScanResult } from '../lib/api'
import { Zap, Loader2, Search, Download, ExternalLink, Check, GitBranch, Upload, Trash2 } from 'lucide-react'

export default function SkillStore() {
  const [skills, setSkills] = useState<Skill[]>([])
  const [loading, setLoading] = useState(true)

  // Search state
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<SkillSearchResult[]>([])
  const [searched, setSearched] = useState(false)

  // Install state
  const [installing, setInstalling] = useState<string | null>(null)
  const [installed, setInstalled] = useState<Set<string>>(new Set())
  const [installError, setInstallError] = useState('')

  // Toggle state
  const [toggling, setToggling] = useState<string | null>(null)

  // Delete state
  const [deleting, setDeleting] = useState<string | null>(null)

  // Upload state
  const [uploading, setUploading] = useState(false)
  const [uploadMsg, setUploadMsg] = useState('')

  // Git repo state
  const [gitUrl, setGitUrl] = useState('')
  const [gitScanning, setGitScanning] = useState(false)
  const [gitScanResult, setGitScanResult] = useState<GitScanResult | null>(null)
  const [gitSelected, setGitSelected] = useState<Set<string>>(new Set())
  const [gitInstalling, setGitInstalling] = useState(false)
  const [gitError, setGitError] = useState('')
  const [gitInstalled, setGitInstalled] = useState<Set<string>>(new Set())

  const refreshSkills = () => {
    listSkills().then(setSkills).catch(() => setSkills([]))
  }

  useEffect(() => {
    listSkills()
      .then(setSkills)
      .catch(() => setSkills([]))
      .finally(() => setLoading(false))
  }, [])

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!query.trim() || searching) return
    setSearching(true)
    setSearched(true)
    setInstallError('')
    try {
      const data = await searchSkills(query.trim(), 10)
      setResults(data.results || [])
    } catch {
      setResults([])
    } finally {
      setSearching(false)
    }
  }

  const handleInstall = async (slug: string) => {
    if (installing) return
    setInstalling(slug)
    setInstallError('')
    try {
      await installSkill(slug)
      setInstalled(prev => new Set(prev).add(slug))
      refreshSkills()
    } catch (err: any) {
      setInstallError(err?.message || '安装失败')
    } finally {
      setInstalling(null)
    }
  }

  const handleToggle = async (skill: Skill) => {
    if (toggling) return
    const newEnabled = skill.disabled !== false // if disabled or undefined, enable it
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
    if (deleting) return
    if (!window.confirm(`确定要删除技能「${skill.name}」吗？`)) return
    setDeleting(skill.name)
    setInstallError('')
    try {
      await deleteSkill(skill.name)
      setSkills(prev => prev.filter(s => s.name !== skill.name))
    } catch (err: any) {
      setInstallError(err?.message || `删除技能「${skill.name}」失败`)
    } finally {
      setDeleting(null)
    }
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = '' // reset input
    setUploading(true)
    setUploadMsg('')
    setInstallError('')
    try {
      const result = await uploadSkillZip(file)
      setUploadMsg(`技能「${result.name}」上传成功`)
      refreshSkills()
      setTimeout(() => setUploadMsg(''), 3000)
    } catch (err: any) {
      setInstallError(err?.message || '上传失败')
    } finally {
      setUploading(false)
    }
  }

  const handleDownload = async (name: string) => {
    const url = downloadSkillUrl(name)
    const token = getAccessToken()
    try {
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) throw new Error('Download failed')
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${name}.zip`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch {
      setInstallError(`下载技能「${name}」失败`)
    }
  }

  const handleGitScan = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!gitUrl.trim() || gitScanning) return
    setGitScanning(true)
    setGitError('')
    setGitScanResult(null)
    setGitSelected(new Set())
    setGitInstalled(new Set())
    try {
      const result = await scanGitSkills(gitUrl.trim())
      setGitScanResult(result)
      // Auto-select all skills
      setGitSelected(new Set(result.skills.map(s => s.name)))
    } catch (err: any) {
      setGitError(err?.message || '克隆仓库失败')
    } finally {
      setGitScanning(false)
    }
  }

  const toggleGitSkillSelect = (name: string) => {
    setGitSelected(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const handleGitInstall = async () => {
    if (!gitScanResult || gitSelected.size === 0 || gitInstalling) return
    setGitInstalling(true)
    setGitError('')
    try {
      const result = await installGitSkills(gitScanResult.cacheKey, Array.from(gitSelected))
      if (result.installed.length > 0) {
        setGitInstalled(new Set(result.installed))
        refreshSkills()
      }
      if (result.errors.length > 0) {
        setGitError(result.errors.join('; '))
      }
    } catch (err: any) {
      setGitError(err?.message || '安装失败')
    } finally {
      setGitInstalling(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="mb-10 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">技能商店</h1>
          <p className="mt-2 text-sm text-text-tertiary">
            搜索并安装来自 <a href="https://skills.sh/" target="_blank" rel="noreferrer" className="text-primary hover:underline">skills.sh</a> 的 AI 技能扩展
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
      <form onSubmit={handleSearch} className="mb-8 flex gap-3">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-border-subtle bg-bg-secondary px-4 py-2.5 shadow-sm block-3d">
          <Search size={16} className="text-text-tertiary" />
          <input
            type="text"
            placeholder="搜索技能，例如：web scraping, react, testing..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            className="flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-tertiary"
          />
        </div>
        <button
          type="submit"
          disabled={searching || !query.trim()}
          className="flex items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 disabled:opacity-50 transition-all"
        >
          {searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
          搜索
        </button>
      </form>

      {/* Git repo import */}
      <div className="mb-8 block-3d rounded-2xl border border-border-subtle bg-bg-secondary p-6">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-text-primary">
          <GitBranch size={16} className="text-primary" />
          从 Git 仓库导入技能
        </h2>
        <form onSubmit={handleGitScan} className="flex gap-3">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-border-subtle bg-bg-tertiary px-4 py-2.5">
            <GitBranch size={14} className="text-text-tertiary" />
            <input
              type="text"
              placeholder="输入 Git 仓库地址，如 https://github.com/user/repo.git"
              value={gitUrl}
              onChange={e => setGitUrl(e.target.value)}
              className="flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-tertiary"
            />
          </div>
          <button
            type="submit"
            disabled={gitScanning || !gitUrl.trim()}
            className="flex items-center gap-2 rounded-xl bg-primary/10 px-5 py-2.5 text-sm font-semibold text-primary hover:bg-primary/20 disabled:opacity-50 transition-all"
          >
            {gitScanning ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            扫描
          </button>
        </form>

        {gitError && (
          <div className="mt-3 rounded-xl bg-error-bg p-3 text-sm text-error border border-error/20">
            {gitError}
          </div>
        )}

        {gitScanResult && (
          <div className="mt-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm text-text-tertiary">
                仓库 <span className="font-medium text-text-primary">{gitScanResult.repoName}</span> 中发现 {gitScanResult.skills.length} 个技能
              </span>
              {gitScanResult.skills.length > 0 && (
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      if (gitSelected.size === gitScanResult.skills.length) {
                        setGitSelected(new Set())
                      } else {
                        setGitSelected(new Set(gitScanResult.skills.map(s => s.name)))
                      }
                    }}
                    className="text-xs text-primary hover:underline"
                  >
                    {gitSelected.size === gitScanResult.skills.length ? '取消全选' : '全选'}
                  </button>
                  <button
                    onClick={handleGitInstall}
                    disabled={gitInstalling || gitSelected.size === 0}
                    className="flex items-center gap-1.5 rounded-xl gradient-primary px-4 py-1.5 text-xs font-semibold text-white shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    {gitInstalling ? (
                      <><Loader2 size={13} className="animate-spin" /> 安装中...</>
                    ) : (
                      <><Download size={13} /> 安装选中 ({gitSelected.size})</>
                    )}
                  </button>
                </div>
              )}
            </div>

            {gitScanResult.skills.length === 0 ? (
              <div className="rounded-xl border border-border-subtle bg-bg-tertiary p-4 text-center text-sm text-text-tertiary">
                该仓库中未找到技能（需要包含 SKILL.md 文件的目录）
              </div>
            ) : (
              <div className="space-y-2">
                {gitScanResult.skills.map(skill => {
                  const isSelected = gitSelected.has(skill.name)
                  const isDone = gitInstalled.has(skill.name)
                  return (
                    <div
                      key={skill.name}
                      onClick={() => !isDone && toggleGitSkillSelect(skill.name)}
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-all ${
                        isDone
                          ? 'border-success/30 bg-success-bg'
                          : isSelected
                            ? 'border-primary/30 bg-primary-light'
                            : 'border-border-subtle bg-bg-tertiary hover:border-primary/20'
                      }`}
                    >
                      <div className={`flex h-5 w-5 shrink-0 items-center justify-center rounded transition-all ${
                        isDone
                          ? 'border-success bg-success text-white'
                          : isSelected
                            ? 'border-primary bg-primary text-white'
                            : 'border-border-subtle'
                      }`}>
                        {(isSelected || isDone) && <Check size={12} />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-text-primary">{skill.name}</span>
                          <span className="text-xs text-text-tertiary">{skill.relativePath}</span>
                        </div>
                        {skill.description && (
                          <p className="mt-0.5 text-xs text-text-tertiary truncate">{skill.description}</p>
                        )}
                      </div>
                      {isDone && (
                        <span className="shrink-0 text-xs font-medium text-success">已安装</span>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {installError && (
        <div className="mb-4 rounded-xl bg-error-bg p-3 text-sm text-error border border-error/20">
          {installError}
        </div>
      )}

      {/* Search results */}
      {searched && (
        <div className="mb-10">
          <h2 className="mb-3 text-base font-semibold text-text-primary">
            搜索结果
            {results.length > 0 && <span className="ml-2 text-sm font-normal text-text-tertiary">({results.length} 个技能)</span>}
          </h2>
          {searching ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 size={24} className="animate-spin text-primary" />
              <span className="ml-3 text-sm text-text-tertiary">正在搜索...</span>
            </div>
          ) : results.length === 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-bg-secondary p-8 text-center text-sm text-text-tertiary">
              未找到相关技能，请尝试其他关键词
            </div>
          ) : (
            <div className="space-y-2">
              {results.map(r => {
                const isInstalled = installed.has(r.slug)
                const isInstalling = installing === r.slug
                return (
                  <div key={r.slug} className="block-3d flex items-center justify-between rounded-xl border border-border-subtle bg-bg-secondary px-5 py-3.5 transition-all">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-text-primary truncate">{r.slug}</span>
                        <span className="shrink-0 rounded bg-bg-tertiary px-2 py-0.5 text-xs text-text-tertiary">{r.installs}</span>
                      </div>
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 flex items-center gap-1 text-xs text-primary/70 hover:text-primary truncate"
                      >
                        <ExternalLink size={11} />
                        {r.url}
                      </a>
                    </div>
                    <button
                      onClick={() => handleInstall(r.slug)}
                      disabled={isInstalling || isInstalled}
                      className={`ml-4 flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                        isInstalled
                          ? 'bg-success-bg text-success'
                          : 'bg-primary/10 text-primary hover:bg-primary/20 disabled:opacity-50'
                      }`}
                    >
                      {isInstalling ? (
                        <><Loader2 size={13} className="animate-spin" /> 安装中...</>
                      ) : isInstalled ? (
                        <><Check size={13} /> 已安装</>
                      ) : (
                        <><Download size={13} /> 安装</>
                      )}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Installed skills */}
      <div>
        <h2 className="mb-3 text-base font-semibold text-text-primary">
          已安装技能
          {skills.length > 0 && <span className="ml-2 text-sm font-normal text-text-tertiary">({skills.length})</span>}
        </h2>
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 size={24} className="animate-spin text-primary" />
          </div>
        ) : skills.length === 0 ? (
          <div className="rounded-2xl border border-border-subtle bg-bg-secondary p-8 text-center text-sm text-text-tertiary">
            暂无已安装技能，使用上方搜索栏查找并安装
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-6">
            {skills.map(skill => {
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
    </div>
  )
}
