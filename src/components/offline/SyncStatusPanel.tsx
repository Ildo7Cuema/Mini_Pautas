/*
component-meta:
  name: SyncStatusPanel
  description: Painel de sincronização offline — pendentes, histórico e sync manual
  responsive: true
*/

import { useOfflineOptional } from '../../offline'
import { ConflictResolutionPanel } from './ConflictResolutionPanel'

interface SyncStatusPanelProps {
    isOpen: boolean
    onClose: () => void
}

function formatDate(iso: string | null | undefined) {
    if (!iso) return 'Nunca'
    try {
        return new Date(iso).toLocaleString('pt-AO', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        })
    } catch {
        return iso
    }
}

export function SyncStatusPanel({ isOpen, onClose }: SyncStatusPanelProps) {
    const offline = useOfflineOptional()

    if (!isOpen || !offline) return null

    const { syncState, history, manualSync, isOffline, refreshHistory, escolaId } = offline
    const busy = syncState?.isSyncing

    return (
        <>
            <div className="fixed inset-0 z-40" onClick={onClose} aria-hidden />
            <div
                role="dialog"
                aria-label="Painel de sincronização"
                className="absolute right-0 top-full mt-2 z-50 w-[min(100vw-2rem,24rem)] rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 overflow-hidden"
            >
                <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/80">
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">Sincronização</h3>
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                            aria-label="Fechar"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                        {isOffline
                            ? 'Sem ligação ao servidor. Os registos ficam neste dispositivo.'
                            : 'Ligação ao servidor activa.'}
                    </p>
                </div>

                <div className="p-4 space-y-3">
                    <div className="grid grid-cols-4 gap-1.5 text-center">
                        <div className="rounded-xl bg-amber-50 border border-amber-100 px-1.5 py-2">
                            <p className="text-lg font-bold text-amber-800">{syncState?.pendingCount ?? 0}</p>
                            <p className="text-[9px] font-semibold uppercase tracking-wide text-amber-700">Pend.</p>
                        </div>
                        <div className="rounded-xl bg-emerald-50 border border-emerald-100 px-1.5 py-2">
                            <p className="text-lg font-bold text-emerald-800">{syncState?.syncedCount ?? 0}</p>
                            <p className="text-[9px] font-semibold uppercase tracking-wide text-emerald-700">Sync</p>
                        </div>
                        <div className="rounded-xl bg-red-50 border border-red-100 px-1.5 py-2">
                            <p className="text-lg font-bold text-red-800">{syncState?.failedCount ?? 0}</p>
                            <p className="text-[9px] font-semibold uppercase tracking-wide text-red-700">Falhas</p>
                        </div>
                        <div className="rounded-xl bg-violet-50 border border-violet-100 px-1.5 py-2">
                            <p className="text-lg font-bold text-violet-800">{syncState?.conflictCount ?? 0}</p>
                            <p className="text-[9px] font-semibold uppercase tracking-wide text-violet-700">Confl.</p>
                        </div>
                    </div>

                    <div className="text-xs text-slate-600 space-y-1">
                        <p>
                            <span className="font-semibold text-slate-800">Última sincronização:</span>{' '}
                            {formatDate(syncState?.lastSyncAt)}
                        </p>
                        {syncState?.lastError && (
                            <p className="text-red-700 bg-red-50 border border-red-100 rounded-lg px-2 py-1.5">
                                {syncState.lastError}
                            </p>
                        )}
                    </div>

                    <button
                        type="button"
                        disabled={busy || isOffline}
                        onClick={() => void manualSync()}
                        className="w-full rounded-xl bg-primary-600 hover:bg-primary-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold py-2.5 transition-colors"
                    >
                        {busy ? 'A sincronizar…' : 'Sincronizar agora'}
                    </button>

                    <ConflictResolutionPanel
                        escolaId={escolaId}
                        onResolved={() => {
                            void refreshHistory()
                            void manualSync()
                        }}
                    />

                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                            Histórico recente
                        </p>
                        {history.length === 0 ? (
                            <p className="text-xs text-slate-400">Ainda não há sincronizações registadas.</p>
                        ) : (
                            <ul className="max-h-40 overflow-y-auto space-y-1.5">
                                {history.map((entry) => (
                                    <li
                                        key={entry.id ?? `${entry.at}-${entry.direction}`}
                                        className="text-xs rounded-lg border border-slate-100 px-2.5 py-1.5 flex justify-between gap-2"
                                    >
                                        <span className="text-slate-700">
                                            {entry.direction === 'manual'
                                                ? 'Manual'
                                                : entry.direction === 'pull'
                                                  ? 'Recepção'
                                                  : entry.direction === 'push'
                                                    ? 'Envio'
                                                    : 'Automática'}{' '}
                                            · {entry.processed} ok
                                            {entry.failed > 0 ? `, ${entry.failed} aviso(s)` : ''}
                                        </span>
                                        <span className="text-slate-400 whitespace-nowrap">{formatDate(entry.at)}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            </div>
        </>
    )
}
