import { useState, useEffect, useRef } from 'react'
import { Folder, FileText, ArrowLeft, Upload, Trash2, Download, Loader2, FolderPlus, Home, ChevronRight, X, AlertCircle } from 'lucide-react'
import { browseFiles, uploadFile, deleteFile, createDirectory } from '../lib/api'
import type { FileEntry, BrowseResult } from '../lib/api'
import ConfirmModal from '../components/ConfirmModal'

export default function FileManager() {
  const [currentPath, setCurrentPath] = useState('')
  const [data, setData] = useState<BrowseResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<FileEntry | null>(null)
  const [showNewFolder, setShowNewFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [previewFile, setPreviewFile] = useState<{ name: string; content: string } | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const loadDir = async (dirPath: string) => {
    setLoading(true)
    setError('')
    setPreviewFile(null)
    try {
      const result = await browseFiles(dirPath)
      setData(result)
      setCurrentPath(dirPath)
    } catch (err: any) {
      setError(err?.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadDir('') }, [])

  const navigateTo = (dirPath: string) => loadDir(dirPath)

  const goUp = () => {
    if (!currentPath) return
    const parent = currentPath.split('/').slice(0, -1).join('/')
    navigateTo(parent)
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    setUploading(true)
    setError('')
    try {
      for (const file of Array.from(files)) {
        await uploadFile(file, currentPath)
      }
      await loadDir(currentPath)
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
      await loadDir(currentPath)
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
    a.download = entry.type === 'directory' ? `${entry.name}.zip` : entry.name
    a.click()
    URL.revokeObjectURL(blobUrl)
  }

  const handleNewFolder = async () => {
    if (!newFolderName.trim()) return
    setError('')
    try {
      const folderPath = currentPath ? `${currentPath}/${newFolderName.trim()}` : newFolderName.trim()
      await createDirectory(folderPath)
      setShowNewFolder(false)
      setNewFolderName('')
      await loadDir(currentPath)
    } catch (err: any) {
      setError(err?.message || '创建失败')
    }
  }

  const handlePreview = async (entry: FileEntry) => {
    if (previewFile?.name === entry.name) { setPreviewFile(null); return }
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

  const breadcrumbs = currentPath ? currentPath.split('/') : []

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
    return ct.startsWith('text/') || ct === 'application/json' ||
      ['md', 'json', 'yml', 'yaml', 'toml', 'jsonl', 'txt', 'csv', 'sh', 'ts', 'js', 'py'].includes(ext)
  }

  return (
    <div className="px-6 py-4">
      {/* Header */}
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">文件管理</h1>
          <p className="mt-1 text-sm text-text-tertiary">浏览和管理 {data?.root || '~/.openclaw'} 目录</p>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="mb-4 rounded-xl bg-error-bg p-3 text-sm text-error flex items-center gap-2 border border-error/20">
          <AlertCircle size={16} />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError('')} className="text-error hover:text-error/80"><X size={14} /></button>
        </div>
      )}

      {/* Toolbar */}
      <div className="mb-4 flex items-center justify-between">
        {/* Breadcrumb */}
        <div className="flex items-center gap-1 text-sm">
          <button onClick={() => navigateTo('')} className="flex items-center gap-1 text-text-tertiary hover:text-primary transition-colors">
            <Home size={16} />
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
                  <button onClick={() => navigateTo(segPath)} className="text-text-tertiary hover:text-primary transition-colors">
                    {seg}
                  </button>
                )}
              </span>
            )
          })}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          {currentPath && (
            <button onClick={goUp} className="flex items-center gap-2 rounded-xl bg-bg-secondary px-4 py-2 text-sm text-text-secondary hover:text-primary border border-border-subtle shadow-md hover:shadow-lg hover:shadow-primary/10 transition-all">
              <ArrowLeft size={14} />
              返回上级
            </button>
          )}
          <button onClick={() => setShowNewFolder(true)} className="flex items-center gap-2 rounded-xl bg-bg-secondary px-4 py-2 text-sm text-text-secondary hover:text-primary border border-border-subtle shadow-md hover:shadow-lg hover:shadow-primary/10 transition-all">
            <FolderPlus size={16} />
            新建文件夹
          </button>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl gradient-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all">
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
            上传文件
            <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleUpload} />
          </label>
        </div>
      </div>

      {/* New folder input */}
      {showNewFolder && (
        <div className="mb-4 flex items-center gap-3 rounded-xl bg-bg-secondary border border-border-subtle p-4">
          <input
            type="text"
            autoFocus
            value={newFolderName}
            onChange={e => setNewFolderName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleNewFolder(); if (e.key === 'Escape') setShowNewFolder(false) }}
            placeholder="文件夹名称..."
            className="flex-1 rounded-xl bg-bg-tertiary border border-border-subtle px-4 py-2 text-sm text-text-primary outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          <button onClick={handleNewFolder} className="rounded-xl gradient-primary px-5 py-2 text-sm font-semibold text-white shadow-md shadow-primary-shadow hover:shadow-lg hover:shadow-primary/25 transition-all">创建</button>
          <button onClick={() => { setShowNewFolder(false); setNewFolderName('') }} className="rounded-xl bg-bg-tertiary px-5 py-2 text-sm font-medium text-text-secondary hover:text-text-primary">取消</button>
        </div>
      )}

      {/* File list */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 size={28} className="animate-spin text-primary" />
        </div>
      ) : (
        <div className="rounded-2xl border border-border-subtle bg-bg-secondary overflow-hidden md:overflow-x-auto">
          <div className="hidden md:grid md:min-w-[720px] grid-cols-[1fr_100px_160px_120px] gap-2 border-b border-border-subtle bg-bg-tertiary px-5 py-3 text-xs font-medium text-text-tertiary">
            <span>名称</span>
            <span className="text-right">大小</span>
            <span className="text-right">修改时间</span>
            <span className="text-right">操作</span>
          </div>

          {data?.items && data.items.length > 0 ? (
            <div>
              {data.items.map(entry => {
                const isDir = entry.type === 'directory'
                const isDeleting = deleting === entry.path
                const isPreviewing = previewFile?.name === entry.name
                return (
                  <div key={entry.path}>
                    <div className="flex flex-col gap-3 border-b border-border-subtle px-4 py-4 hover:bg-bg-tertiary transition-colors last:border-b-0 md:grid md:min-w-[720px] md:grid-cols-[1fr_100px_160px_120px] md:items-center md:gap-2 md:px-5 md:py-3">
                      {/* Name */}
                      <button
                        onClick={() => isDir ? navigateTo(entry.path) : (isTextFile(entry) ? handlePreview(entry) : undefined)}
                        className={`flex min-w-0 items-center gap-3 text-sm text-left ${isDir ? 'text-primary hover:underline' : isTextFile(entry) ? 'text-text-primary hover:text-primary' : 'text-text-tertiary cursor-default'}`}
                      >
                        {isDir ? <Folder size={18} className="shrink-0 text-primary" /> : <FileText size={18} className="shrink-0 text-text-tertiary" />}
                        <span className="truncate">{entry.name}</span>
                      </button>

                      {/* Size */}
                      <span className="text-left text-xs text-text-tertiary md:text-right">大小：{isDir ? '-' : formatSize(entry.size)}</span>

                      {/* Modified */}
                      <span className="text-left text-xs text-text-tertiary md:text-right">修改：{formatDate(entry.modified)}</span>

                      {/* Actions */}
                      <div className="flex items-center justify-start gap-2 md:justify-end">
                        <button onClick={() => handleDownload(entry)} className="rounded-xl p-2 text-text-tertiary hover:text-primary hover:bg-primary/10 transition-colors" title={isDir ? '下载为 ZIP' : '下载'}>
                          <Download size={14} />
                        </button>
                        <button onClick={() => handleDelete(entry)} disabled={isDeleting} className="rounded-xl p-2 text-text-tertiary hover:text-error hover:bg-error-bg transition-colors disabled:opacity-50" title="删除">
                          {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                        </button>
                      </div>
                    </div>

                    {/* File preview */}
                    {isPreviewing && previewFile && (
                      <div className="border-t border-border-subtle bg-bg-tertiary px-5 py-4">
                        {previewLoading ? (
                          <div className="flex items-center gap-2 text-sm text-text-tertiary">
                            <Loader2 size={14} className="animate-spin" /> 加载中...
                          </div>
                        ) : (
                          <pre className="whitespace-pre-wrap rounded-xl bg-bg-secondary border border-border-subtle p-4 text-xs text-text-primary font-mono max-h-80 overflow-y-auto">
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
            <div className="px-5 py-12 text-center text-sm text-text-tertiary">空目录</div>
          )}
        </div>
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
