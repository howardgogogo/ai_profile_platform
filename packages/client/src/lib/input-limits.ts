/**
 * 输入框字符数上限
 *
 * 首页快捷输入框与对话历史输入框共用此限制，超过时弹出提示并截断。
 */
export const MAX_INPUT_LENGTH = 1000

/**
 * 单个上传附件的大小上限（字节）
 *
 * 聊天附件单个文件不超过 20MB，超过时客户端预检拦截并提示，
 * 服务端 uploadFile 同步以 413 兜底。头像上传另维持 5MB。
 */
export const MAX_UPLOAD_SIZE = 20 * 1024 * 1024

/**
 * 禁止上传的可执行/脚本类扩展名（小写，不含点）
 *
 * 浏览器对 .sh/.bat 等常返回空 MIME，故以扩展名黑名单判定。
 * 客户端 addFiles 预检 + 服务端 uploadFile 兜底，双层拦截。
 */
export const BLOCKED_UPLOAD_EXTS = [
  'exe', 'bat', 'cmd', 'sh', 'bash', 'zsh', 'ps1', 'psm1',
  'msi', 'scr', 'com', 'cpl', 'vbs', 'vba', 'js', 'jse',
  'wsf', 'wsh', 'jar', 'class', 'dll', 'so', 'dylib', 'app',
] as const

/** 取文件扩展名（小写，不含点）；无扩展名返回空串 */
export function getFileExt(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return ''
  return name.slice(dot + 1).toLowerCase()
}

/** 是否为禁止上传的脚本/可执行文件 */
export function isBlockedUpload(name: string): boolean {
  return (BLOCKED_UPLOAD_EXTS as readonly string[]).includes(getFileExt(name))
}
