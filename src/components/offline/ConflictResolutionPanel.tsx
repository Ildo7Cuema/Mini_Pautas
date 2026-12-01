/*
component-meta:
  name: ConflictResolutionPanel
  description: Resolução manual de conflitos de sincronização (notas / alunos)
  responsive: true
*/

import { useCallback, useEffect, useState } from 'react'
import {
    listUnresolvedConflicts,
    resolveConflict,
    type ConflictResolutionChoice,
} from '../../offline/conflicts'
import type { SyncConflictRecord } from '../../offline/types'

interface ConflictResolutionPanelProps {
    escolaId?: string | null
    onResolved?: () => void
}

function summarize(entity: string, payload: Record<string, unknown>): string {
    if (entity === 'notas') {
        return `Nota: ${payload.valor ?? '—'} (trimestre ${payload.trimestre ?? '—'})`
    }
    if (entity === 'alunos') {
        return `${payload.nome_completo ?? 'Aluno'} · freq. ${payload.frequencia_anual ?? '—'}%`
    }
    return JSON.stringify(payload).slice(0, 80)
}

export function ConflictResolutionPanel({ escolaId, onResolved }: ConflictResolutionPanelProps) {
    const [conflicts, setConflicts] = useState<SyncConflictRecord[]>([])
    const [busyId, setBusyId] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)

    const reload = useCallback(async () => {
        const rows = await listUnresolvedConflicts(escolaId || undefined)
        setConflicts(rows)
    }, [escolaId])

    useEffect(() => {
        void reload()
    }, [reload])

    const handleResolve = async (id: string, choice: ConflictResolutionChoice) => {
        setBusyId(id)
        setError(null)
        try {
            await resolveConflict(id, choice)
            await reload()
            onResolved?.()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Falha ao resolver conflito')
        } finally {
            setBusyId(null)
        }
    }

    if (conflicts.length === 0) return null

    return (
        <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wide text-red-600">
                Conflitos ({conflicts.length})
            </p>
            <p className="text-xs text-slate-600">
                Existem alterações locais e no servidor que diferem. Escolha qual versão manter
                (classificações e dados críticos não são resolvidos automaticamente).
            </p>
            {error && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-100 rounded-lg px-2 py-1.5">
                    {error}
                </p>
            )}
            <ul className="max-h-52 overflow-y-auto space-y-2">
                {conflicts.map((c) => (
                    <li key={c.id} className="rounded-xl border border-red-100 bg-red-50/40 p-2.5 space-y-2">
                        <p className="text-xs font-semibold text-slate-800 capitalize">
                            {c.entity} · {c.entityId.slice(0, 8)}…
                        </p>
                        <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                            <div className="rounded-lg bg-white border border-slate-100 px-2 py-1.5">
                                <span className="font-semibold text-amber-800">Local: </span>
                                <span className="text-slate-700">{summarize(c.entity, c.localPayload)}</span>
                            </div>
                            <div className="rounded-lg bg-white border border-slate-100 px-2 py-1.5">
                                <span className="font-semibold text-sky-800">Servidor: </span>
                                <span className="text-slate-700">{summarize(c.entity, c.remotePayload)}</span>
                            </div>
                        </div>
                        <div className="flex gap-1.5">
                            <button
                                type="button"
                                disabled={busyId === c.id}
                                onClick={() => void handleResolve(c.id, 'local')}
                                className="flex-1 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white text-[11px] font-semibold py-1.5"
                            >
                                Manter local
                            </button>
                            <button
                                type="button"
                                disabled={busyId === c.id}
                                onClick={() => void handleResolve(c.id, 'remote')}
                                className="flex-1 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 text-white text-[11px] font-semibold py-1.5"
                            >
                                Usar servidor
                            </button>
                        </div>
                    </li>
                ))}
            </ul>
        </div>
    )
}
