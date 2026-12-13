/**
 * NativeListRow — linha compacta estilo app nativa (mobile/tablet).
 * Usar dentro de cards com `lg:hidden`; o layout desktop fica em `hidden lg:block`.
 */

import React, { ReactNode, useState } from 'react'
import { Icons } from './Icons'

export const nativeEntityGridClass =
    'grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2.5 lg:gap-4 stagger-children'

export const nativeEntityCardClass =
    'hover:shadow-md lg:hover:shadow-lg transition-all duration-300 border border-slate-200/90 lg:border-slate-200 shadow-sm overflow-hidden rounded-2xl active:scale-[0.99] lg:active:scale-100'

export const nativeEntityListClass =
    'rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden'

export type EntityViewMode = 'cards' | 'list'

export function useEntityViewMode(
    storageKey: string,
    fallback: EntityViewMode = 'cards',
): [EntityViewMode, (mode: EntityViewMode) => void] {
    const [mode, setMode] = useState<EntityViewMode>(() => {
        try {
            const saved = localStorage.getItem(storageKey)
            if (saved === 'cards' || saved === 'list') return saved
        } catch {
            /* ignore */
        }
        return fallback
    })

    const update = (next: EntityViewMode) => {
        setMode(next)
        try {
            localStorage.setItem(storageKey, next)
        } catch {
            /* ignore */
        }
    }

    return [mode, update]
}

export function EntityViewToggle({
    value,
    onChange,
}: {
    value: EntityViewMode
    onChange: (mode: EntityViewMode) => void
}) {
    const btn = (mode: EntityViewMode, label: string, icon: ReactNode) => {
        const active = value === mode
        return (
            <button
                type="button"
                onClick={() => onChange(mode)}
                aria-pressed={active}
                aria-label={label}
                title={label}
                className={`inline-flex items-center justify-center gap-1.5 h-9 min-w-[2.5rem] px-2.5 rounded-[10px] text-xs font-semibold transition-all duration-150 ${
                    active
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-700'
                }`}
            >
                {icon}
                <span className="hidden sm:inline">{label}</span>
            </button>
        )
    }

    return (
        <div
            role="group"
            aria-label="Modo de visualização"
            className="inline-flex p-0.5 rounded-xl bg-slate-100 border border-slate-200/80 shrink-0"
        >
            {btn('cards', 'Cartões', <Icons.Grid className="!w-4 !h-4" />)}
            {btn('list', 'Lista', <Icons.List className="!w-4 !h-4" />)}
        </div>
    )
}

export interface NativeIconButtonProps {
    onClick: () => void
    label: string
    variant?: 'default' | 'danger' | 'primary' | 'success'
    children: ReactNode
}

const iconVariantClass: Record<NonNullable<NativeIconButtonProps['variant']>, string> = {
    default: 'text-slate-400 hover:text-slate-600 hover:bg-slate-100',
    danger: 'text-slate-400 hover:text-red-500 hover:bg-red-50',
    primary: 'text-slate-400 hover:text-primary-600 hover:bg-primary-50',
    success: 'text-slate-400 hover:text-emerald-600 hover:bg-emerald-50',
}

export const NativeIconButton: React.FC<NativeIconButtonProps> = ({
    onClick,
    label,
    variant = 'default',
    children,
}) => (
    <button
        type="button"
        onClick={onClick}
        className={`w-10 h-10 flex items-center justify-center rounded-xl touch-feedback ${iconVariantClass[variant]}`}
        title={label}
        aria-label={label}
    >
        {children}
    </button>
)

export interface NativeListRowProps {
    avatar: ReactNode
    title: string
    subtitle?: ReactNode
    onOpen?: () => void
    openLabel?: string
    showChevron?: boolean
    actions?: ReactNode
    className?: string
}

export const NativeListRow: React.FC<NativeListRowProps> = ({
    avatar,
    title,
    subtitle,
    onOpen,
    openLabel,
    showChevron = true,
    actions,
    className = '',
}) => {
    const main = (
        <>
            <div className="shrink-0">{avatar}</div>
            <div className="flex-1 min-w-0">
                <h3 className="text-[15px] font-semibold text-slate-900 truncate leading-tight" title={title}>
                    {title}
                </h3>
                {subtitle != null && subtitle !== '' && (
                    <div className="text-xs text-slate-500 mt-0.5 truncate">{subtitle}</div>
                )}
            </div>
            {showChevron && onOpen && (
                <svg className="w-5 h-5 text-slate-300 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
            )}
        </>
    )

    return (
        <div className={`flex items-center gap-2.5 min-w-0 ${className}`}>
            {onOpen ? (
                <button
                    type="button"
                    onClick={onOpen}
                    className="flex items-center gap-3 flex-1 min-w-0 text-left touch-feedback rounded-xl -m-1 p-1"
                    aria-label={openLabel || title}
                >
                    {main}
                </button>
            ) : (
                <div className="flex items-center gap-3 flex-1 min-w-0">{main}</div>
            )}
            {actions != null && (
                <div className="flex items-center shrink-0 border-l border-slate-100 pl-1">{actions}</div>
            )}
        </div>
    )
}

export function NativeAvatar({
    children,
    tone = 'slate',
}: {
    children: ReactNode
    tone?: 'slate' | 'blue' | 'indigo' | 'emerald' | 'primary'
}) {
    const tones: Record<string, string> = {
        slate: 'bg-gradient-to-br from-slate-100 to-slate-200 text-slate-600',
        blue: 'bg-gradient-to-br from-blue-500 to-blue-600 text-white shadow-sm shadow-blue-500/25',
        indigo: 'bg-gradient-to-br from-indigo-500 to-indigo-600 text-white shadow-sm shadow-indigo-500/25',
        emerald: 'bg-gradient-to-br from-emerald-100 to-teal-200 text-emerald-700',
        primary: 'bg-gradient-to-br from-indigo-500 to-primary-600 text-white shadow-sm shadow-indigo-500/25',
    }
    return (
        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center text-sm font-bold shrink-0 ${tones[tone]}`}>
            {children}
        </div>
    )
}
