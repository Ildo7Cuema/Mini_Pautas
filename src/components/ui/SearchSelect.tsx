import { useEffect, useId, useMemo, useRef, useState } from 'react'

export interface SearchSelectOption {
    value: string
    label: string
}

export interface SearchSelectProps {
    label?: string
    hint?: string
    required?: boolean
    value: string
    onChange: (value: string) => void
    options: SearchSelectOption[]
    placeholder?: string
    disabled?: boolean
    loading?: boolean
    emptyMessage?: string
    noResultsMessage?: string
    id?: string
}

function fold(value: string) {
    return value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
}

const controlClass =
    'w-full bg-white border border-slate-200 text-slate-900 text-sm rounded-xl min-h-[48px] py-2.5 pl-3.5 pr-10 ' +
    'shadow-sm transition-all duration-150 placeholder:text-slate-400 ' +
    'hover:border-slate-300 hover:shadow ' +
    'focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 ' +
    'disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed disabled:shadow-none'

export function SearchSelect({
    label,
    hint,
    required,
    value,
    onChange,
    options,
    placeholder = 'Seleccione…',
    disabled = false,
    loading = false,
    emptyMessage,
    noResultsMessage = 'Nenhum resultado.',
    id,
}: SearchSelectProps) {
    const autoId = useId()
    const fieldId = id || autoId
    const listId = `${fieldId}-list`
    const rootRef = useRef<HTMLDivElement>(null)
    const [open, setOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [highlight, setHighlight] = useState(0)

    const selected = options.find((option) => option.value === value)
    const inactive = disabled || loading

    const filtered = useMemo(() => {
        const q = fold(query.trim())
        if (!q) return options
        return options.filter((option) => fold(option.label).includes(q))
    }, [options, query])

    useEffect(() => {
        setHighlight(0)
    }, [query, open])

    useEffect(() => {
        if (!open) return
        const onPointer = (event: MouseEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
        }
        document.addEventListener('mousedown', onPointer)
        return () => document.removeEventListener('mousedown', onPointer)
    }, [open])

    const choose = (next: string) => {
        onChange(next)
        setQuery('')
        setOpen(false)
    }

    const shownValue = open ? query : selected?.label || ''

    return (
        <div ref={rootRef} className="w-full">
            {label ? (
                <div className="mb-1.5 flex items-end justify-between gap-2">
                    <label htmlFor={fieldId} className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {label}
                        {required ? <span className="text-rose-500 ml-0.5">*</span> : null}
                    </label>
                    {hint ? <span className="text-[11px] text-slate-400">{hint}</span> : null}
                </div>
            ) : null}

            <div className="relative">
                <input
                    id={fieldId}
                    role="combobox"
                    aria-expanded={open}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    autoComplete="off"
                    disabled={inactive}
                    placeholder={loading ? 'A carregar…' : placeholder}
                    value={shownValue}
                    onChange={(event) => {
                        setQuery(event.target.value)
                        setOpen(true)
                    }}
                    onFocus={() => {
                        if (inactive) return
                        setQuery('')
                        setOpen(true)
                    }}
                    onKeyDown={(event) => {
                        if (event.key === 'ArrowDown') {
                            event.preventDefault()
                            setOpen(true)
                            setHighlight((index) => Math.min(index + 1, Math.max(filtered.length - 1, 0)))
                        } else if (event.key === 'ArrowUp') {
                            event.preventDefault()
                            setHighlight((index) => Math.max(index - 1, 0))
                        } else if (event.key === 'Enter' && open) {
                            event.preventDefault()
                            const option = filtered[highlight]
                            if (option) choose(option.value)
                        } else if (event.key === 'Escape' && open) {
                            event.preventDefault()
                            event.stopPropagation()
                            setOpen(false)
                            setQuery('')
                        }
                    }}
                    className={controlClass}
                />
                <button
                    type="button"
                    tabIndex={-1}
                    aria-label={open ? 'Fechar lista' : 'Abrir lista'}
                    disabled={inactive}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                        if (inactive) return
                        setOpen((current) => !current)
                        setQuery('')
                    }}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 disabled:cursor-not-allowed"
                >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                </button>
            </div>

            {open && !inactive && (
                <ul
                    id={listId}
                    role="listbox"
                    className="mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg"
                >
                    {filtered.length === 0 ? (
                        <li className="px-3.5 py-2.5 text-sm text-slate-500">{noResultsMessage}</li>
                    ) : (
                        filtered.map((option, index) => {
                            const active = option.value === value
                            const marked = index === highlight
                            return (
                                <li key={option.value} role="presentation">
                                    <button
                                        type="button"
                                        role="option"
                                        aria-selected={active}
                                        onMouseDown={(event) => event.preventDefault()}
                                        onMouseEnter={() => setHighlight(index)}
                                        onClick={() => choose(option.value)}
                                        className={`w-full text-left px-3.5 py-2.5 text-sm ${
                                            marked ? 'bg-sky-50 text-sky-900' : 'text-slate-800'
                                        } ${active ? 'font-semibold' : ''}`}
                                    >
                                        {option.label}
                                    </button>
                                </li>
                            )
                        })
                    )}
                </ul>
            )}

            {!loading && options.length === 0 && emptyMessage ? (
                <p className="mt-1.5 text-xs text-amber-700">{emptyMessage}</p>
            ) : null}
        </div>
    )
}
