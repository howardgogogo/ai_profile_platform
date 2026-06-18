import { useState, useEffect, useRef } from 'react'
import {
  FileText,
  Upload,
  Trash2,
  Download,
  Loader2,
  FolderPlus,
  BookOpen,
  Folder,
  ArrowLeft,
  ChevronRight,
  RefreshCw,
  X,
} from 'lucide-react'
import {
  listEmployees,
  browseFiles,
  uploadFile,
  deleteFile,
  createDirectory,
} from '../lib/api'
import type { FileEntry, BrowseResult } from '../lib/api'
import ConfirmModal from '../components/ConfirmModal'

/** Resolve the knowledge base root path for an employee */
function knowledgeRoot(employeeId: string): string {
  if (employeeId === 'main') return 'workspace/knowledge'
  return `workspace-${employeeId}/knowledge`
}

export default function KnowledgeBase() {
  // Agent selection
  const [employees, setEmployees] = useState<{ id: string; name?: string }[]>([])
  const [selectedEmployee, setSelectedEmployee] = useState('')
  const [employeesLoading, setEmployeesLoading] = useState(true)

  // File browsing state (relative to knowledge root)
  const [subPath, setSubPath] = useState('')
  const [data, setData] = useState<BrowseResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Upload / delete / new folder
  const [uploading, setUploading] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<FileEntry | null>(null)
  const [showNewFolder, setShowNewFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Preview
  const [previewFile, setPreviewFile] = useState<{ name: string; content: string } | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  // Load agents on mount
  useEffect(() => {
    listEmployees()
      .then(r => {
        const list = r.employees || []
        setEmployees(list)
        if (list.length > 0) setSelectedEmployee(list[0].id)
      })
      .catch(() => {})
      .finally(() => setEmployeesLoading(false))
  }, [])

  // Compute the full browse path
  const fullPath = (sub: string) => {
    const root = knowledgeRoot(selectedEmployee)
    return sub ? `${root}/${sub}` : root
  }

  // Load directory contents
  const loadDir = async (sub: string) => {
    if (!selectedEmployee) return
    setLoading(true)
    setError('')
    setPreviewFile(null)
    try {
      const result = await browseFiles(fullPath(sub))
      setData(result)
      setSubPath(sub)
    } catch (err: any) {
      if (err?.message?.includes('404') || err?.message?.includes('not found') || err?.message?.includes('Not Found')) {
        try {
          await createDirectory(fullPath(sub))
          const result = await browseFiles(fullPath(sub))
          setData(result)
          setSubPath(sub)
        } catch (err2: any) {
          setError(err2?.message || '加载失败')
        }
      } else {
        setError(err?.message || '加载失败')
      }
    } finally {
      setLoading(false)
    }
  }

  // Reload when employee changes
  useEffect(() => {
    if (selectedEmployee) {
      setSubPath('')
      loadDir('')
    }
  }, [selectedEmployee])

  const navigateTo = (sub: string) => loadDir(sub)

  const goUp = () => {
    if (!subPath) return
    const parent = subPath.split('/').slice(0, -1).join('/')
    navigateTo(parent)
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    setUploading(true)
    setError('')
    try {
      for (const file of Array.from(files)) {
        await uploadFile(file, fullPath(subPath), selectedEmployee)
      }
      await loadDir(subPath)
    } catch (err: any) {
      setError(err?.message || '上传失败')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleDelete = (entry: FileEntry) => {
    setDeleteTarget(entry)
  }

  const doDelete = async () => {
    if (!deleteTarget) return
    const entry = deleteTarget
    const label = entry.type === 'directory' ? '文件夹' : '文件'
    setDeleting(entry.path)
    setError('')
    try {
      await deleteFile(entry.path)
      await loadDir(subPath)
    } catch (err: any) {
      setError(err?.message || '删除失败')
    } finally {
      setDeleting(null)
      setDeleteTarget(null)
    }
  }

  const handleDownload = async (entry: FileEntry) => {
    const url = `/api/openclaw/filemanager/download?path=${encodeURIComponent(entry.path)}`
    const headers: Record<string, string> = {}

    const res = await fetch(url, { headers, credentials: 'include' })
    if (!res.ok) return
    const blob = await res.blob()
    const blobUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = entry.name
    a.click()
    URL.revokeObjectURL(blobUrl)
  }

  const handleNewFolder = async () => {
    if (!newFolderName.trim()) return
    setError('')
    try {
      const folderPath = subPath
        ? `${fullPath(subPath)}/${newFolderName.trim()}`
        : `${fullPath('')}/${newFolderName.trim()}`
      await createDirectory(folderPath)
      setShowNewFolder(false)
      setNewFolderName('')
      await loadDir(subPath)
    } catch (err: any) {
      setError(err?.message || '创建失败')
    }
  }

  const handlePreview = async (entry: FileEntry) => {
    if (previewFile?.name === entry.name) {
      setPreviewFile(null)
      return
    }
    setPreviewLoading(true)
    try {
      const res = await browseFiles(entry.path)
      const fileRes = res as any
      if (fileRes.content !== undefined) {
        setPreviewFile({ name: entry.name, content: fileRes.content })
      } else {
        setPreviewFile({ name: entry.name, content: '(二进制文件，无法预览)' })
      }
    } catch {
      setPreviewFile({ name: entry.name, content: '(无法加载文件内容)' })
    } finally {
      setPreviewLoading(false)
    }
  }

  const breadcrumbs = subPath ? subPath.split('/') : []

  const formatSize = (bytes: number | null) => {
    if (bytes === null) return ''
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const formatDate = (iso: string) => {
    const d = new Date(iso)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }

  const isTextFile = (entry: FileEntry) => {
    const ct = entry.content_type || ''
    const ext = entry.name.split('.').pop()?.toLowerCase() || ''
    return ct.startsWith('text/') ||
      ct === 'application/json' ||
      ['md', 'json', 'yml', 'yaml', 'toml', 'jsonl', 'txt', 'xml', 'csv', 'log', 'sh', 'ts', 'js', 'py', 'pdf'].includes(ext)
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">知识库</h1>
          <p className="mt-1 text-sm text-text-tertiary">
            管理每个 Agent 的知识库文件，支持上传文档、PDF、数据文件等
          </p>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-4 rounded-xl bg-error-bg p-3 text-sm text-error flex items-center gap-2 border border-error/20">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError('')} className="text-error hover:text-error/80"><X size={14} /></button>
        </div>
      )}

      {/* Employee selector */}
      <div className="mb-4 flex items-center gap-4">
        <label className="text-sm font-medium text-text-secondary">选择 AI 员工：</label>
        {employeesLoading ? (
          <Loader2 size={16} className="animate-spin text-primary" />
        ) : employees.length === 0 ? (
          <span className="text-sm text-text-tertiary">暂无 AI 员工</span>
        ) : (
          <div className="flex items-center gap-2">
            <select
              value={selectedEmployee}
              onChange={e => setSelectedEmployee(e.target.value)}
              className="rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            >
              {employees.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name || a.id}{a.id === 'main' ? ' (默认)' : ''}
                </option>
              ))}
            </select>
            <button
              onClick={() => loadDir(subPath)}
              className="flex items-center gap-1 rounded-xl bg-bg-secondary border border-border-subtle px-3 py-2 text-xs text-text-secondary hover:text-primary hover:border-primary/30 transition-all shadow-md"
              title="刷新"
            >
              <RefreshCw size={14} />
            </button>
          </div>
        )}
      </div>

      {/* Only show file browser when an employee is selected */}
      {selectedEmployee && (
        <>
          {/* Toolbar */}
          <div className="mb-4 flex items-center justify-between">
            {/* Breadcrumb */}
            <div className="flex items-center gap-1 text-sm">
              <button
                onClick={() => navigateTo('')}
                className="flex items-center gap-1 text-text-tertiary hover:text-primary transition-colors"
                title={`~/.openclaw/${knowledgeRoot(selectedEmployee)}`}
              >
                <BookOpen size={15} />
                <span className="text-xs">knowledge</span>
              </button>
              {breadcrumbs.map((seg, i) => {
                const segPath = breadcrumbs.slice(0, i + 1).join('/')
                const isLast = i === breadcrumbs.length - 1
                return (
                  <span key={segPath} className="flex items-center gap-1">
                    <ChevronRight size={14} className="text-text-tertiary" />
                    {isLast ? (
                      <span className="text-text-primary font-medium">{seg}</span>
                    ) : (
                      <button
                        onClick={() => navigateTo(segPath)}
                        className="text-text-tertiary hover:text-primary transition-colors"
                      >
                        {seg}
                      </button>
                    )}
                  </span>
                )
              })}
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2">
              {subPath && (
                <button
                  onClick={goUp}
                  className="flex items-center gap-1 rounded-xl bg-bg-secondary border border-border-subtle px-3 py-1.5 text-xs text-text-secondary hover:text-primary hover:border-primary/30 transition-all shadow-md"
                >
                  <ArrowLeft size={14} />
                  返回上级
                </button>
              )}
              <button
                onClick={() => setShowNewFolder(true)}
                className="flex items-center gap-1 rounded-xl bg-bg-secondary border border-border-subtle px-3 py-1.5 text-xs text-text-secondary hover:text-primary hover:border-primary/30 transition-all shadow-md"
              >
                <FolderPlus size={14} />
                新建文件夹
              </button>
              <label className="flex cursor-pointer items-center gap-1 rounded-xl gradient-primary px-3 py-1.5 text-xs font-medium text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all">
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                上传文件
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleUpload}
                />
              </label>
            </div>
          </div>

          {/* New folder input */}
          {showNewFolder && (
            <div className="mb-4 flex items-center gap-2 rounded-xl bg-bg-secondary border border-border-subtle p-4">
              <input
                type="text"
                autoFocus
                value={newFolderName}
                onChange={e => setNewFolderName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleNewFolder(); if (e.key === 'Escape') setShowNewFolder(false) }}
                placeholder="文件夹名称..."
                className="flex-1 rounded-xl bg-bg-tertiary border border-border-subtle px-3 py-2 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <button onClick={handleNewFolder} className="rounded-xl gradient-primary px-4 py-2 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all">
                创建
              </button>
              <button
                onClick={() => { setShowNewFolder(false); setNewFolderName('') }}
                className="rounded-xl bg-bg-tertiary px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary transition-all"
              >
                取消
              </button>
            </div>
          )}

          {/* Knowledge path hint */}
          <div className="mb-4 rounded-xl bg-primary/5 border border-primary/10 px-4 py-2.5 text-xs text-text-secondary">
            知识库路径：<code className="rounded bg-bg-tertiary px-1.5 py-0.5 text-primary">~/.openclaw/{knowledgeRoot(selectedEmployee)}{subPath ? `/${subPath}` : ''}</code>
            <span className="ml-2">— AI 员工可在对话中引用此目录下的文件</span>
          </div>

          {/* File list */}
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 size={28} className="animate-spin text-primary" />
            </div>
          ) : data?.items && data.items.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.items.map(entry => {
                const isDir = entry.type === 'directory'
                const isDeleting = deleting === entry.path
                const isPreviewing = previewFile?.name === entry.name
                const entrySubPath = entry.path.replace(knowledgeRoot(selectedEmployee) + '/', '')
                return (
                  <div key={entry.path} className="block-3d rounded-2xl border border-border-subtle bg-bg-secondary p-5 transition-all">
                    <div className="flex items-start justify-between mb-3">
                      <button
                        onClick={() => isDir ? navigateTo(entrySubPath) : (isTextFile(entry) ? handlePreview(entry) : undefined)}
                        className={`flex items-center gap-3 text-left flex-1 min-w-0 ${
                          isDir ? 'text-primary hover:underline' : isTextFile(entry) ? 'text-text-primary hover:text-primary' : 'text-text-tertiary cursor-default'
                        }`}
                      >
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-tertiary shrink-0">
                          {isDir
                            ? <Folder size={18} className="text-primary" />
                            : <FileText size={18} className="text-text-tertiary" />
                          }
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold truncate">{entry.name}</div>
                          <div className="text-xs text-text-tertiary mt-0.5">
                            {isDir ? '文件夹' : formatSize(entry.size)}
                          </div>
                        </div>
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-xs text-text-tertiary mb-3">
                      <span>修改：{formatDate(entry.modified)}</span>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-3 border-t border-border-subtle">
                      {!isDir && (
                        <button
                          onClick={() => handleDownload(entry)}
                          className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-primary/10 hover:text-primary transition-all"
                        >
                          <Download size={14} />
                          下载
                        </button>
                      )}
                      <button
                        onClick={() => handleDelete(entry)}
                        disabled={isDeleting}
                        className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-error-bg hover:text-error transition-all disabled:opacity-50"
                      >
                        {isDeleting
                          ? <Loader2 size={14} className="animate-spin" />
                          : <Trash2 size={14} />
                        }
                        删除
                      </button>
                    </div>

                    {/* File preview */}
                    {isPreviewing && previewFile && (
                      <div className="mt-3 pt-3 border-t border-border-subtle">
                        {previewLoading ? (
                          <div className="flex items-center gap-2 text-xs text-text-tertiary">
                            <Loader2 size={14} className="animate-spin" />
                            加载中...
                          </div>
                        ) : (
                          <pre className="whitespace-pre-wrap rounded-xl bg-bg-tertiary border border-border-subtle p-3 text-xs text-text-secondary font-mono max-h-48 overflow-y-auto">
                            {previewFile.content}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-20 text-text-tertiary">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-bg-tertiary mb-4">
                <BookOpen size={24} className="text-text-tertiary" />
              </div>
              <p className="text-sm text-text-tertiary">知识库为空</p>
              <p className="text-xs text-text-tertiary mt-1">上传文档、PDF、数据文件等，Agent 可在对话中引用</p>
            </div>
          )}
        </>
      )}

      <ConfirmModal
        open={deleteTarget !== null}
        title="确认删除"
        message={`确定删除${deleteTarget?.type === 'directory' ? '文件夹' : '文件'} "${deleteTarget?.name}"？`}
        variant="danger"
        onConfirm={doDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
