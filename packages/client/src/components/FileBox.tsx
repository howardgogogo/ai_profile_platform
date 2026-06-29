import {
  File,
  FileText,
  FileSpreadsheet,
  Presentation,
  FileImage,
  FileType,
  FileArchive,
  FileCode,
  Download,
  type LucideIcon,
} from 'lucide-react'

/**
 * 按扩展名映射的文件类型元信息：品牌色 + 类型码（文档图标用）+ 类型文案 + 紧凑模式图标。
 * 主视图渲染「真实文档图标缩略图」（带折角的文档页 + 底部品牌色标签条）；
 * 紧凑模式因尺寸过小，仍用 lucide 线条图标。
 */
interface FileKind {
  /** 品牌色 hex，用于文档图标主色与底色调色 */
  hex: string
  /** 文档图标底部标签条上的类型码，如 PDF / DOC / XLS */
  code: string
  /** 右侧类型文案 */
  label: string
  /** 紧凑模式 lucide 图标 */
  compactIcon: LucideIcon
}

const DEFAULT_KIND: FileKind = {
  hex: '#64748B',
  code: 'FILE',
  label: '文件',
  compactIcon: File,
}

// 扩展名 → 类型映射。扩展名一律小写、不含点。
const EXT_KIND: Record<string, FileKind> = {
  ppt:  { hex: '#D24726', code: 'PPT',  label: 'PowerPoint', compactIcon: Presentation },
  pptx: { hex: '#D24726', code: 'PPT',  label: 'PowerPoint', compactIcon: Presentation },
  doc:  { hex: '#2B579A', code: 'DOC',  label: 'Word',       compactIcon: FileText },
  docx: { hex: '#2B579A', code: 'DOC',  label: 'Word',       compactIcon: FileText },
  pdf:  { hex: '#D32F2F', code: 'PDF',  label: 'PDF',        compactIcon: FileType },
  xls:  { hex: '#217346', code: 'XLS',  label: 'Excel',      compactIcon: FileSpreadsheet },
  xlsx: { hex: '#217346', code: 'XLS',  label: 'Excel',      compactIcon: FileSpreadsheet },
  csv:  { hex: '#217346', code: 'CSV',  label: 'CSV',        compactIcon: FileSpreadsheet },
  png:  { hex: '#7C3AED', code: 'IMG',  label: '图片',       compactIcon: FileImage },
  jpg:  { hex: '#7C3AED', code: 'IMG',  label: '图片',       compactIcon: FileImage },
  jpeg: { hex: '#7C3AED', code: 'IMG',  label: '图片',       compactIcon: FileImage },
  gif:  { hex: '#7C3AED', code: 'IMG',  label: '图片',       compactIcon: FileImage },
  webp: { hex: '#7C3AED', code: 'IMG',  label: '图片',       compactIcon: FileImage },
  svg:  { hex: '#7C3AED', code: 'IMG',  label: '图片',       compactIcon: FileImage },
  bmp:  { hex: '#7C3AED', code: 'IMG',  label: '图片',       compactIcon: FileImage },
  zip:  { hex: '#D97706', code: 'ZIP',  label: '压缩包',     compactIcon: FileArchive },
  gz:   { hex: '#D97706', code: 'ZIP',  label: '压缩包',     compactIcon: FileArchive },
  tar:  { hex: '#D97706', code: 'ZIP',  label: '压缩包',     compactIcon: FileArchive },
  rar:  { hex: '#D97706', code: 'ZIP',  label: '压缩包',     compactIcon: FileArchive },
  '7z': { hex: '#D97706', code: 'ZIP',  label: '压缩包',     compactIcon: FileArchive },
  md:   { hex: '#475569', code: 'MD',   label: 'Markdown',   compactIcon: FileText },
  txt:  { hex: '#475569', code: 'TXT',  label: '文本',       compactIcon: FileText },
  rtf:  { hex: '#475569', code: 'RTF',  label: '富文本',     compactIcon: FileText },
  json: { hex: '#475569', code: 'JSON', label: 'JSON',       compactIcon: FileCode },
  yaml: { hex: '#475569', code: 'YML',  label: 'YAML',       compactIcon: FileCode },
  yml:  { hex: '#475569', code: 'YML',  label: 'YAML',       compactIcon: FileCode },
  js:   { hex: '#475569', code: 'CODE', label: '代码',       compactIcon: FileCode },
  ts:   { hex: '#475569', code: 'CODE', label: '代码',       compactIcon: FileCode },
  tsx:  { hex: '#475569', code: 'CODE', label: '代码',       compactIcon: FileCode },
  py:   { hex: '#475569', code: 'CODE', label: '代码',       compactIcon: FileCode },
  html: { hex: '#475569', code: 'HTML', label: 'HTML',       compactIcon: FileCode },
  css:  { hex: '#475569', code: 'CSS',  label: 'CSS',        compactIcon: FileCode },
  sh:   { hex: '#475569', code: 'SH',   label: '脚本',       compactIcon: FileCode },
  mp3:  { hex: '#9333EA', code: 'AUD',  label: '音频',       compactIcon: File },
  wav:  { hex: '#9333EA', code: 'AUD',  label: '音频',       compactIcon: File },
  mp4:  { hex: '#9333EA', code: 'VID',  label: '视频',       compactIcon: File },
  webm: { hex: '#9333EA', code: 'VID',  label: '视频',       compactIcon: File },
}

/** 取扩展名（小写、不含点）；无扩展名返回空串。 */
function getExt(name: string): string {
  const clean = name.split('?')[0].split('#')[0]
  const dot = clean.lastIndexOf('.')
  if (dot <= 0 || dot === clean.length - 1) return ''
  return clean.slice(dot + 1).toLowerCase()
}

function getKind(name: string): FileKind {
  return EXT_KIND[getExt(name)] ?? DEFAULT_KIND
}

/** 安全解码文件名：仅当含百分号编码（%XX）时尝试 decodeURIComponent，失败或无编码则原样返回。 */
function safeDecodeName(raw: string): string {
  if (!raw.includes('%')) return raw
  try {
    const decoded = decodeURIComponent(raw)
    // 解码后不应再残留 %XX 形态；若残留说明并非编码串，回退原值避免误展示。
    return /%[0-9A-Fa-f]{2}/.test(decoded) ? raw : decoded
  } catch {
    return raw
  }
}

/** 下载用的文件名：优先用 name，否则从 path 取 basename。展示前统一解码 URL 编码。 */
function displayName(path: string, name?: string): string {
  const raw = (name && name.trim())
    ? name
    : (path.split('?')[0].split('#')[0].split('/').pop() || path)
  return safeDecodeName(raw)
}

/**
 * 真实文档图标缩略图：带折角的文档页 + 底部品牌色标签条 + 类型码。
 * 用内联 SVG 绘制，按文件类型品牌色着色，无新依赖。
 */
function DocIcon({ hex, code }: { hex: string; code: string }) {
  const fontSize = code.length >= 4 ? 6.5 : 8
  return (
    <svg viewBox="0 0 32 40" className="h-8 w-auto" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      {/* 文档页主体（白底 + 品牌色描边，右上角折角） */}
      <path
        d="M8 2 H19 L30 13 V36 a2 2 0 0 1 -2 2 H6 a2 2 0 0 1 -2 -2 V4 a2 2 0 0 1 2 -2 Z"
        fill="#ffffff"
        stroke={hex}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* 折角翻面 */}
      <path d="M19 2 L30 13 L19 13 Z" fill={hex} fillOpacity="0.25" />
      {/* 底部品牌色标签条 */}
      <rect x="4" y="26" width="24" height="12" rx="2" fill={hex} />
      <text
        x="16"
        y="32"
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={fontSize}
        fontWeight="700"
        fill="#ffffff"
        fontFamily="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
      >
        {code}
      </text>
    </svg>
  )
}

export interface FileBoxProps {
  /** 文件在服务端的路径（绝对或相对），用于走 /api/employee/download 下载 */
  path: string
  /** 可选显示名；缺省取 path 的 basename */
  name?: string
  /** 紧凑模式：用于行内场景（如 markdown 链接内联） */
  compact?: boolean
  className?: string
}

/**
 * 文件盒子：按扩展名展示真实文档图标缩略图、文件名、文件类型，整盒可点击下载。
 * 用于聊天中 AI 生成的文档（pptx/docx/xlsx/pdf 等）与用户上传的附件。
 */
export default function FileBox({ path, name, compact = false, className = '' }: FileBoxProps) {
  const shown = displayName(path, name)
  const kind = getKind(shown)
  const CompactIcon = kind.compactIcon
  const downloadUrl = `/api/employee/download?path=${encodeURIComponent(path)}&name=${encodeURIComponent(shown)}`
  // 品牌色 8% 透明度底色（hex + alpha 后缀）
  const tint = `${kind.hex}14`

  if (compact) {
    return (
      <a
        href={downloadUrl}
        download={shown}
        target="_blank"
        rel="noreferrer"
        style={{ backgroundColor: tint, color: kind.hex }}
        className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs hover:opacity-80 transition-opacity ${className}`}
      >
        <CompactIcon size={14} className="shrink-0" />
        <span className="truncate max-w-[200px]">{shown}</span>
      </a>
    )
  }

  return (
    <a
      href={downloadUrl}
      download={shown}
      target="_blank"
      rel="noreferrer"
      className={`group flex items-center gap-3 rounded-xl border border-border-subtle bg-bg-tertiary px-3 py-2.5 transition-all hover:border-primary/40 hover:bg-bg-secondary ${className}`}
    >
      <span
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: tint }}
      >
        <DocIcon hex={kind.hex} code={kind.code} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-text-primary">{shown}</span>
        <span className="mt-0.5 block text-[11px] text-text-tertiary">{kind.label}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1 text-[11px] text-text-tertiary transition-colors group-hover:text-primary">
        <Download size={13} />
        下载
      </span>
    </a>
  )
}
