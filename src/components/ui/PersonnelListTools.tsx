import { useMemo, useState } from 'react'
import { Icons } from './Icons'
import { FormModal } from './FormModal'

export type PersonnelExportFormat = 'pdf' | 'excel'

export interface PersonnelSheetColumn {
    id: string
    label: string
    group: string
    defaultSelected?: boolean
}

interface PersonnelListToolsProps {
    filter: string
    onFilterChange: (value: string) => void
    placeholder: string
    resultCount: number
    columns: PersonnelSheetColumn[]
    storageKey: string
    accent?: 'blue' | 'indigo'
    onExport: (columnIds: string[], format: PersonnelExportFormat) => Promise<void>
}

function readSelection(storageKey: string, columns: PersonnelSheetColumn[]): string[] {
    try {
        const raw = localStorage.getItem(storageKey)
        if (raw) {
            const parsed = JSON.parse(raw) as unknown
            if (Array.isArray(parsed)) {
                const known = new Set(columns.map((column) => column.id))
                const picked = parsed.filter((id): id is string => typeof id === 'string' && known.has(id))
                if (picked.length) return picked
            }
        }
    } catch {
        /* preferência local indisponível */
    }
    const defaults = columns.filter((column) => column.defaultSelected).map((column) => column.id)
    return defaults.length ? defaults : columns.map((column) => column.id)
}

export function PersonnelListTools({
    filter,
    onFilterChange,
    placeholder,
    resultCount,
    columns,
    storageKey,
    accent = 'blue',
    onExport,
}: PersonnelListToolsProps) {
    const [open, setOpen] = useState(false)
    const [exportFormat, setExportFormat] = useState<PersonnelExportFormat>('pdf')
    const [selected, setSelected] = useState<string[]>(() => readSelection(storageKey, columns))
    const [busy, setBusy] = useState(false)
    const [localError, setLocalError] = useState<string | null>(null)

    const groups = useMemo(() => {
        const order: string[] = []
        const map = new Map<string, PersonnelSheetColumn[]>()
        for (const column of columns) {
            if (!map.has(column.group)) {
                map.set(column.group, [])
                order.push(column.group)
            }
            map.get(column.group)!.push(column)
        }
        return order.map((name) => ({ name, columns: map.get(name)! }))
    }, [columns])

    const selectedSet = useMemo(() => new Set(selected), [selected])

    const persist = (ids: string[]) => {
        setSelected(ids)
        try {
            localStorage.setItem(storageKey, JSON.stringify(ids))
        } catch {
            /* ignore */
        }
    }

    const toggle = (id: string) => {
        persist(selectedSet.has(id) ? selected.filter((item) => item !== id) : [...selected, id])
    }

    const printClass =
        accent === 'indigo'
            ? 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/25'
            : 'bg-blue-600 hover:bg-blue-700 shadow-blue-500/25'

    const excelClass =
        accent === 'indigo'
            ? 'bg-emerald-700 hover:bg-emerald-800 shadow-emerald-600/20'
            : 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/25'

    const openPicker = (format: PersonnelExportFormat) => {
        setExportFormat(format)
        setLocalError(null)
        setOpen(true)
    }

    const handleExport = async () => {
        const ordered = columns.filter((column) => selectedSet.has(column.id)).map((column) => column.id)
        if (!ordered.length) {
            setLocalError('Seleccione pelo menos um campo.')
            return
        }
        if (resultCount === 0) {
            setLocalError('Não há registos para exportar com o filtro actual.')
            return
        }
        setBusy(true)
        setLocalError(null)
        try {
            await onExport(ordered, exportFormat)
            setOpen(false)
        } catch (err) {
            const fallback =
                exportFormat === 'excel'
                    ? 'Não foi possível gerar o Excel.'
                    : 'Não foi possível gerar o PDF.'
            setLocalError(err instanceof Error ? err.message : fallback)
        } finally {
            setBusy(false)
        }
    }

    const isExcel = exportFormat === 'excel'

    return (
        <>
            <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                    <Icons.Search className="absolute left-3 top-1/2 -translate-y-1/2 !w-4 !h-4 text-slate-400 pointer-events-none" />
                    <input
                        type="search"
                        value={filter}
                        onChange={(event) => onFilterChange(event.target.value)}
                        placeholder={placeholder}
                        aria-label="Filtrar lista"
                        className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    />
                </div>
                <div className="flex flex-col xs:flex-row gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => openPicker('pdf')}
                        disabled={resultCount === 0}
                        className={`inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-white text-sm font-medium shadow-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed touch-feedback ${printClass}`}
                    >
                        <Icons.Download className="!w-4 !h-4" />
                        Imprimir PDF
                    </button>
                    <button
                        type="button"
                        onClick={() => openPicker('excel')}
                        disabled={resultCount === 0}
                        className={`inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-white text-sm font-medium shadow-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed touch-feedback ${excelClass}`}
                    >
                        <Icons.FileSpreadsheet className="!w-4 !h-4" />
                        Exportar Excel
                    </button>
                </div>
            </div>
            <p className="text-xs text-slate-500 -mt-1">
                {resultCount === 1 ? '1 registo na lista' : `${resultCount} registos na lista`}
            </p>

            <FormModal
                isOpen={open}
                onClose={() => {
                    if (!busy) setOpen(false)
                }}
                title={isExcel ? 'Campos a exportar' : 'Campos a imprimir'}
                subtitle={
                    isExcel
                        ? 'Escolha a informação que entra na folha Excel. O ficheiro sai em grelha com as colunas seleccionadas.'
                        : 'Escolha a informação que entra na folha. O PDF sai em grelha, com o cabeçalho da instituição.'
                }
                icon={isExcel ? <Icons.FileSpreadsheet /> : <Icons.Download />}
                accent={accent}
                size="xl"
                busy={busy}
            >
                <div className="px-5 py-4 space-y-4">
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={() => persist(columns.map((column) => column.id))}
                            className="px-3 h-9 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200"
                        >
                            Seleccionar tudo
                        </button>
                        <button
                            type="button"
                            onClick={() => persist(columns.filter((column) => column.defaultSelected).map((column) => column.id))}
                            className="px-3 h-9 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200"
                        >
                            Só o essencial
                        </button>
                        <span className="ml-auto self-center text-xs text-slate-500">
                            {selected.length} de {columns.length} campos
                        </span>
                    </div>

                    {groups.map((group) => (
                        <fieldset key={group.name} className="border border-slate-200 rounded-xl p-3">
                            <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                {group.name}
                            </legend>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {group.columns.map((column) => {
                                    const checked = selectedSet.has(column.id)
                                    return (
                                        <label
                                            key={column.id}
                                            className="flex items-center gap-2 min-h-10 px-2 rounded-lg hover:bg-slate-50 cursor-pointer"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => toggle(column.id)}
                                                className="w-4 h-4 rounded border-slate-300 text-slate-800"
                                            />
                                            <span className="text-sm text-slate-800">{column.label}</span>
                                        </label>
                                    )
                                })}
                            </div>
                        </fieldset>
                    ))}

                    {localError && (
                        <p className="text-sm text-red-600" role="alert">
                            {localError}
                        </p>
                    )}

                    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            disabled={busy}
                            className="h-10 px-4 rounded-xl text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleExport()}
                            disabled={busy || selected.length === 0}
                            className={`h-10 px-4 rounded-xl text-sm font-medium text-white shadow-md disabled:opacity-50 ${
                                isExcel ? excelClass : printClass
                            }`}
                        >
                            {busy
                                ? 'A gerar…'
                                : isExcel
                                  ? `Gerar Excel (${resultCount})`
                                  : `Gerar PDF (${resultCount})`}
                        </button>
                    </div>
                </div>
            </FormModal>
        </>
    )
}
