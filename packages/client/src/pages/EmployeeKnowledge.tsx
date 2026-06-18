import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Upload, FileText, Trash2, Loader2 } from 'lucide-react'
import { getEmployee, fetchJSON } from '../lib/api'
import { useToast } from '../components/ToastProvider'
import ConfirmModal from '../components/ConfirmModal'

interface KnowledgeFile {
  id: string
  name: string
  size: number
  uploadedAt: string
  type: string
}

export default function EmployeeKnowledge() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [employeeName, setEmployeeName] = useState('')
  const [files, setFiles] = useState<KnowledgeFile[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return

    Promise.all([
      getEmployee(id),
      fetchJSON<{ files: KnowledgeFile[] }>(`/api/employees/${encodeURIComponent(id)}/knowledge`),
    ])
      .then(([empData, knowledgeData]) => {
        setEmployeeName(empData.name)
        setFiles(knowledgeData.files || [])
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [id])

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !id) return

    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)

      await fetchJSON(`/api/employees/${encodeURIComponent(id)}/knowledge`, {
        method: 'POST',
        body: formData,
      })

      // Refresh file list
      const knowledgeData = await fetchJSON<{ files: KnowledgeFile[] }>(
        `/api/employees/${encodeURIComponent(id)}/knowledge`
      )
      setFiles(knowledgeData.files || [])
    } catch (err) {
      console.error('Failed to upload file:', err)
      showToast({ message: '上传失败，请稍后重试', type: 'error' })
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleDelete = (fileId: string) => {
    if (!id) return
    setDeleteTarget(fileId)
  }

  const doDelete = async () => {
    if (!id || !deleteTarget) return
    try {
      await fetchJSON(
        `/api/employees/${encodeURIComponent(id)}/knowledge/${encodeURIComponent(deleteTarget)}`,
        {
          method: 'DELETE',
        }
      )
      setFiles(prev => prev.filter(f => f.id !== deleteTarget))
    } catch (err) {
      console.error('Failed to delete file:', err)
      showToast({ message: '删除失败，请稍后重试', type: 'error' })
    } finally {
      setDeleteTarget(null)
    }
  }

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i]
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
              {employeeName} · 知识库
            </h1>
            <p className="text-sm text-text-secondary">
              管理该员工的专属知识库文件
            </p>
          </div>
        </div>
      </div>

      {/* Upload Area */}
      <div className="mb-6">
        <label className="flex flex-col items-center justify-center w-full h-32 rounded-2xl border-2 border-dashed border-border-subtle bg-bg-secondary hover:border-primary/30 hover:shadow-md hover:shadow-primary/10 transition-all cursor-pointer">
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
            onChange={handleUpload}
            disabled={uploading}
          />
        </label>
      </div>

      {/* File List */}
      <div className="rounded-2xl bg-bg-secondary border border-border-subtle overflow-hidden">
        <div className="divide-y divide-border-subtle">
          {files.map(file => (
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
                onClick={() => handleDelete(file.id)}
                className="p-2 rounded-lg text-text-tertiary hover:text-error hover:bg-error-bg transition-all"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>

        {files.length === 0 && (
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

      <ConfirmModal
        open={deleteTarget !== null}
        title="确认删除"
        message="确定要删除这个文件吗？"
        variant="danger"
        onConfirm={doDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
