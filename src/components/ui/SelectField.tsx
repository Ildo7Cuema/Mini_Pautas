import { SelectHTMLAttributes, InputHTMLAttributes, forwardRef, useId } from 'react'

const sizeMap = {
    sm: 'min-h-[40px] py-2 text-xs rounded-lg',
    md: 'min-h-[48px] py-2.5 text-sm rounded-xl',
} as const

const controlBase =
    'w-full appearance-none bg-white border border-slate-200 text-slate-900 ' +
    'shadow-sm transition-all duration-150 ' +
    'hover:border-slate-300 hover:shadow ' +
    'focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 ' +
    'disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed disabled:shadow-none ' +
    'placeholder:text-slate-400'

function FieldLabel({
    htmlFor,
    label,
    required,
    hint,
}: {
    htmlFor: string
    label?: string
    required?: boolean
    hint?: string
}) {
    if (!label) return null
    return (
        <div className="mb-1.5 flex items-end justify-between gap-2">
            <label htmlFor={htmlFor} className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                {label}
                {required ? <span className="text-rose-500 ml-0.5">*</span> : null}
            </label>
            {hint ? <span className="text-[11px] text-slate-400">{hint}</span> : null}
        </div>
    )
}

function Chevron() {
    return (
        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
        </div>
    )
}

export interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
    label?: string
    hint?: string
    error?: string
    fieldSize?: 'sm' | 'md'
    containerClassName?: string
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(
    (
        {
            label,
            hint,
            error,
            fieldSize = 'md',
            containerClassName = '',
            className = '',
            id,
            required,
            children,
            ...props
        },
        ref
    ) => {
        const autoId = useId()
        const fieldId = id || autoId
        return (
            <div className={`w-full ${containerClassName}`}>
                <FieldLabel htmlFor={fieldId} label={label} required={required} hint={hint} />
                <div className="relative">
                    <select
                        ref={ref}
                        id={fieldId}
                        required={required}
                        aria-invalid={error ? 'true' : undefined}
                        className={`${controlBase} ${sizeMap[fieldSize]} pl-3.5 pr-10 ${
                            error ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''
                        } ${className}`}
                        {...props}
                    >
                        {children}
                    </select>
                    <Chevron />
                </div>
                {error ? (
                    <p className="mt-1.5 text-xs text-rose-600" role="alert">
                        {error}
                    </p>
                ) : null}
            </div>
        )
    }
)
SelectField.displayName = 'SelectField'

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
    label?: string
    hint?: string
    error?: string
    fieldSize?: 'sm' | 'md'
    containerClassName?: string
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(
    (
        {
            label,
            hint,
            error,
            fieldSize = 'md',
            containerClassName = '',
            className = '',
            id,
            required,
            type = 'text',
            ...props
        },
        ref
    ) => {
        const autoId = useId()
        const fieldId = id || autoId
        return (
            <div className={`w-full ${containerClassName}`}>
                <FieldLabel htmlFor={fieldId} label={label} required={required} hint={hint} />
                <input
                    ref={ref}
                    id={fieldId}
                    type={type}
                    required={required}
                    aria-invalid={error ? 'true' : undefined}
                    className={`${controlBase} ${sizeMap[fieldSize]} px-3.5 ${
                        error ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''
                    } ${className}`}
                    {...props}
                />
                {error ? (
                    <p className="mt-1.5 text-xs text-rose-600" role="alert">
                        {error}
                    </p>
                ) : null}
            </div>
        )
    }
)
TextField.displayName = 'TextField'
