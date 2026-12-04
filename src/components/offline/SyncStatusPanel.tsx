/*
component-meta:
  name: SyncStatusPanel
  description: Painel de sincronização offline — pendentes, histórico, progresso e sync manual
  responsive: true
*/

import { useState } from 'react'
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
    const [showGuide, setShowGuide] = useState(true)

    if (!isOpen || !offline) return null

    const {
        syncState,
        history,
        manualSync,
        downloadCatalog,
        isOffline,
        isDeviceOffline,
        refreshHistory,
        escolaId,
        catalogStats,
    } = offline
    const progress = syncState?.progress
    const busy = Boolean(syncState?.isSyncing && progress)
    const hasLocalData = (catalogStats?.total ?? 0) > 0
    const percent = Math.max(0, Math.min(100, progress?.percent ?? (busy ? 8 : 0)))
    const isDownload = busy && progress?.phase === 'download'
    const isSyncPhase = busy && progress?.phase === 'sync'
    const progressLabel =
        progress?.label ||
        (busy
            ? isDownload
                ? 'A descarregar dados offline…'
                : 'A sincronizar…'
            : '')

    return (
        <>
            <div className="fixed inset-0 z-40" onClick={onClose} aria-hidden />
            <div
                role="dialog"
                aria-label="Painel de sincronização"
                className="absolute right-0 top-full mt-2 z-50 w-[min(100vw-2rem,24rem)] max-h-[min(85vh,40rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10"
            >
                <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/80 sticky top-0 z-10">
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900">Trabalho offline</h3>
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
                        {isDeviceOffline
                            ? 'Sem Internet — a escola e os professores podem continuar a trabalhar neste dispositivo.'
                            : isOffline
                              ? 'Internet activa, mas o servidor está temporariamente inacessível. Pode continuar com dados locais.'
                              : 'Com Internet — prepare o dispositivo para trabalhar sem rede.'}
                    </p>
                </div>

                <div className="p-4 space-y-3">
                    <div className="rounded-xl border border-sky-100 bg-sky-50/90 overflow-hidden">
                        <button
                            type="button"
                            onClick={() => setShowGuide((v) => !v)}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left"
                            aria-expanded={showGuide}
                        >
                            <span className="text-xs font-bold text-sky-950">
                                Como trabalhar sem Internet?
                            </span>
                            <span className="text-[10px] font-semibold text-sky-700">
                                {showGuide ? 'Ocultar' : 'Ver guia'}
                            </span>
                        </button>
                        {showGuide && (
                            <div className="px-3 pb-3 text-[11px] leading-relaxed text-sky-950/90 space-y-2 border-t border-sky-100/80 pt-2">
                                <p>
                                    Pensado para <strong>escolas e professores</strong> em zonas com
                                    Internet fraca ou inexistente.
                                </p>
                                <ol className="list-decimal pl-4 space-y-1.5">
                                    <li>
                                        Com Internet, faça login e clique em{' '}
                                        <strong>Descarregar dados offline</strong> (turmas, alunos,
                                        notas, etc.).
                                    </li>
                                    <li>
                                        Sem Internet, continue a <strong>consultar</strong>,{' '}
                                        <strong>lançar notas</strong>, <strong>editar registos</strong> e{' '}
                                        <strong>exportar PDF/Excel</strong> neste dispositivo.
                                    </li>
                                    <li>
                                        Quando a rede voltar, clique em{' '}
                                        <strong>Sincronizar agora</strong> — as alterações pendentes
                                        sobem para o servidor.
                                    </li>
                                </ol>
                                <p className="rounded-lg bg-white/70 border border-sky-100 px-2 py-1.5 text-sky-900">
                                    <strong>Continua a precisar de Internet:</strong> pagamentos GPO
                                    online, convites de acesso, alteração de senha e aprovação do
                                    Conselho de Notas.
                                </p>
                                <p className="text-sky-800/80">
                                    Dica: não faça logout sem rede. A sessão e o perfil ficam
                                    disponíveis neste aparelho após um login online (até 7 dias).
                                </p>
                            </div>
                        )}
                    </div>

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

                    {(busy || progress) && (
                        <div
                            className="rounded-xl border border-indigo-100 bg-indigo-50/80 px-3 py-3 space-y-2"
                            role="status"
                            aria-live="polite"
                            aria-busy={busy}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-xs font-semibold text-indigo-950">
                                        {isDownload
                                            ? 'A descarregar dados offline'
                                            : isSyncPhase
                                              ? 'A sincronizar'
                                              : 'Em progresso'}
                                    </p>
                                    <p className="text-[11px] text-indigo-900/80 mt-0.5 truncate">
                                        {progressLabel}
                                    </p>
                                </div>
                                <span className="text-xs font-bold tabular-nums text-indigo-800 shrink-0">
                                    {percent}%
                                </span>
                            </div>
                            <div
                                className="h-2.5 w-full rounded-full bg-indigo-100 overflow-hidden"
                                role="progressbar"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={percent}
                                aria-label={progressLabel || 'Progresso de sincronização'}
                            >
                                <div
                                    className={`h-full rounded-full bg-gradient-to-r from-indigo-500 to-sky-500 transition-[width] duration-300 ease-out ${
                                        busy && percent < 12 ? 'animate-pulse' : ''
                                    }`}
                                    style={{ width: `${Math.max(percent, busy ? 6 : 0)}%` }}
                                />
                            </div>
                            {progress && progress.total > 0 && (
                                <p className="text-[10px] text-indigo-800/70">
                                    Passo {Math.min(progress.current, progress.total)} de {progress.total}
                                </p>
                            )}
                        </div>
                    )}

                    <div
                        className={`rounded-xl border px-3 py-2 text-xs ${
                            hasLocalData
                                ? 'border-emerald-100 bg-emerald-50 text-emerald-900'
                                : 'border-amber-200 bg-amber-50 text-amber-950'
                        }`}
                    >
                        <p className="font-semibold">
                            {hasLocalData
                                ? 'Dados offline neste dispositivo'
                                : 'Ainda não há dados offline descarregados'}
                        </p>
                        <p className="mt-1 opacity-90">
                            Alunos {catalogStats?.alunos ?? 0} · Professores {catalogStats?.professores ?? 0} ·
                            Turmas {catalogStats?.turmas ?? 0} · Disciplinas {catalogStats?.disciplinas ?? 0} ·
                            Notas {catalogStats?.notas ?? 0}
                        </p>
                        {!hasLocalData && !isOffline && (
                            <p className="mt-1">
                                Clique em <strong>Descarregar dados offline</strong> com Internet activa.
                            </p>
                        )}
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
                        {!escolaId && (
                            <p className="text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-2 py-1.5">
                                Sessão sem escola associada — o catálogo offline não pode ser descarregado.
                            </p>
                        )}
                    </div>

                    <button
                        type="button"
                        disabled={busy || isOffline || !escolaId}
                        onClick={() => void downloadCatalog()}
                        className="w-full rounded-xl bg-slate-800 hover:bg-slate-900 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold py-2.5 transition-colors"
                    >
                        {busy && isDownload
                            ? `A descarregar… ${percent}%`
                            : busy
                              ? 'Aguarde…'
                              : 'Descarregar dados offline'}
                    </button>

                    <button
                        type="button"
                        disabled={busy || isOffline}
                        onClick={() => void manualSync()}
                        className="w-full rounded-xl bg-primary-600 hover:bg-primary-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold py-2.5 transition-colors"
                    >
                        {busy && isSyncPhase
                            ? `A sincronizar… ${percent}%`
                            : busy
                              ? 'Aguarde…'
                              : 'Sincronizar agora'}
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
