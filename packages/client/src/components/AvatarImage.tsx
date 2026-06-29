import { useState } from 'react'

/**
 * 头像占位组件：图片加载完成前显示骨架屏（脉冲灰色圆），加载完淡入图片；
 * 无头像 URL 时保持静态灰色占位。
 *
 * 用于会话列表/侧栏头像，避免「先显示机器人 emoji、再切真实头像」的闪烁。
 */
export default function AvatarImage({
  avatar,
  alt,
  size,
  className = '',
}: {
  avatar?: string
  alt: string
  size: number
  className?: string
}) {
  const [loaded, setLoaded] = useState(false)
  const showImg = !!avatar && !avatar.startsWith('blob:')

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative rounded-full overflow-hidden shrink-0 bg-bg-tertiary ${showImg && !loaded ? 'animate-pulse' : ''} ${className}`}
    >
      {showImg && (
        <img
          src={avatar}
          alt={alt}
          width={size}
          height={size}
          decoding="async"
          onLoad={() => setLoaded(true)}
          className={`h-full w-full object-cover transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  )
}
