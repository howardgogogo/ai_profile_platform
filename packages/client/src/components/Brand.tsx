interface BrandProps {
  collapsed?: boolean
  gradient?: 'primary' | 'blue' | 'purple' | 'sunset' | 'ocean' | 'aurora' | 'indigo'
}

export default function Brand({ collapsed, gradient = 'sunset' }: BrandProps) {
  const gradientClass = gradient === 'sunset' || gradient === 'primary'
    ? 'bg-gradient-to-br from-primary to-primary-dark'
    : gradient === 'blue'
    ? 'bg-gradient-to-br from-blue-500 to-blue-600'
    : gradient === 'purple'
    ? 'bg-gradient-to-br from-purple-500 to-purple-600'
    : gradient === 'ocean'
    ? 'bg-gradient-to-br from-cyan-500 to-blue-500'
    : gradient === 'aurora'
    ? 'bg-gradient-to-br from-green-500 to-cyan-500'
    : 'bg-gradient-to-br from-indigo-500 to-purple-500'

  if (collapsed) {
    return (
      <div className="flex h-14 items-center justify-center">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${gradientClass} text-sm font-bold text-white shadow-lg shadow-primary-shadow`}>
          AI
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-3 px-2 py-1">
      <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${gradientClass} text-sm font-bold text-white shadow-lg shadow-orange-500/20`}>
        AI
      </div>
      <div>
        <div className="text-sm font-bold text-gradient">AI员工平台</div>
        <div className="text-xs text-text-tertiary">智能协作 · 高效办公</div>
      </div>
    </div>
  )
}
