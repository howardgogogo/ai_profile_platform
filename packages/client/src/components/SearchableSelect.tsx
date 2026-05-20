import { useState, useRef, useEffect } from 'react'
import { Search, X, ChevronDown } from 'lucide-react'

interface SearchableSelectOption {
  id: string
  name: string
  provider: string
}

interface SearchableSelectProps {
  value: string
  options: SearchableSelectOption[]
  onChange: (id: string, option: SearchableSelectOption) => void
  placeholder?: string
  disabled?: boolean
  emptyMessage?: string
}

export default function SearchableSelect({
  value,
  options,
  onChange,
  placeholder = '选择模型',
  disabled = false,
  emptyMessage = '暂无可用模型',
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const selectedOption = options.find(o => o.id === value)

  // Ensure options is always an array
  const safeOptions = Array.isArray(options) ? options : []

  const filteredOptions = safeOptions.filter(o => {
    const searchLower = search.toLowerCase()
    const nameMatch = o.name?.toLowerCase().includes(searchLower)
    const providerMatch = o.provider?.toLowerCase().includes(searchLower)
    return nameMatch || providerMatch
  })

  useEffect(() => {
    if (open && inputRef.current) {
      inputRef.current.focus()
    }
  }, [open])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setSearch('')
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  const handleSelect = (option: SearchableSelectOption) => {
    onChange(option.id, option)
    setOpen(false)
    setSearch('')
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    onChange('', { id: '', name: '', provider: '' })
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          if (!disabled) {
            setOpen(!open)
            if (!open) setSearch('')
          }
        }}
        disabled={disabled}
        className="w-full flex items-center justify-between rounded-xl bg-bg-tertiary border border-border-subtle px-3.5 py-2.5 text-sm text-left outline-none transition-all disabled:opacity-50 focus:border-primary focus:ring-2 focus:ring-primary/20"
      >
        <span className={selectedOption ? 'text-text-primary' : 'text-text-tertiary'}>
          {selectedOption ? `${selectedOption.name} (${selectedOption.provider})` : placeholder}
        </span>
        <div className="flex items-center gap-1">
          {selectedOption && !disabled && (
            <X
              size={14}
              className="text-text-tertiary hover:text-text-primary"
              onClick={handleClear}
            />
          )}
          <ChevronDown size={16} className={`text-text-tertiary transition-transform ${open ? 'rotate-180' : ''}`} />
        </div>
      </button>

      {open && (
        <div className="absolute z-50 mt-1 w-full rounded-xl bg-bg-secondary border border-border-medium shadow-xl max-h-72 overflow-hidden">
          <div className="p-2 border-b border-border-subtle">
            <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-bg-tertiary">
              <Search size={14} className="text-text-tertiary flex-shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={search}
                onChange={e => {
                  e.stopPropagation()
                  setSearch(e.target.value)
                }}
                placeholder="搜索模型..."
                className="flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-tertiary"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto">
            {filteredOptions.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-text-tertiary">{emptyMessage}</div>
            ) : (
              filteredOptions.map(option => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => handleSelect(option)}
                  className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-left hover:bg-bg-tertiary transition-colors"
                >
                  <span className="text-text-primary">{option.name}</span>
                  <span className="text-text-tertiary text-xs">({option.provider})</span>
                  {option.id === value && (
                    <span className="ml-auto">
                      <span className="rounded-lg bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">已选</span>
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}