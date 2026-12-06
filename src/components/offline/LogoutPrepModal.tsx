/*
component-meta:
  name: LogoutPrepModal
  description: Modal pré-logout — alerta sobre dados offline, sync/download e confirmação de saída
  responsive: true
*/

import { useEffect } from 'react'
import { useOfflineOptional } from '../../offline'

interface LogoutPrepModalProps {
    isOpen: boolean
    onClose: () => void
    /** soft = keep offline catalog for “Continuar offline”; hard = wipe device data */
    onConfirmLogout: (mode: 'soft' | 'hard') => void
}

export function LogoutPrepModal({ isOpen, onClose, onConfirmLogout }: LogoutPrepModalProps) {
    const offline = useOfflineOptional()

    useEffect(() => {
        if (!isOpen) return

        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !offline?.syncState?.isSyncing) {
                onClose()
            }
        }

        document.addEventListener('keydown', handleEscape)
        document.body.style.overflow = 'hidden'

        return () => {
            document.removeEventListener('keydown', handleEscape)
            document.body.style.overflow = 'unset'
        }
    }, [isOpen, onClose, offline?.syncState?.isSyncing])

    if (!isOpen) return null

    const syncState = offline?.syncState
    const progress = syncState?.progress
    const busy = Boolean(syncState?.isSyncing && progress)
    const isOffline = Boolean(offline?.isOffline)
    const isDeviceOffline = Boolean(offline?.isDeviceOffline)
    const escolaId = offline?.escolaId
    const catalogStats = offline?.catalogStats
    const hasLocalData = (catalogStats?.total ?? 0) > 0
    const pendingCount = syncState?.pendingCount ?? 0
    const failedCount = syncState?.failedCount ?? 0
    const conflictCount = syncState?.conflictCount ?? 0
    const hasRisk = pendingCount > 0 || failedCount > 0 || conflictCount > 0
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

    const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget && !busy) {
            onClose()
        }
    }

    return (
        <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-6 animate-fade-in"
            onClick={handleBackdropClick}
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-prep-title"
        >
            <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]" aria-hidden="true" />

            <div className="relative bg-white w-full max-w-sm rounded-xl shadow-xl shadow-slate-900/10 border border-slate-200/70 overflow-hidden animate-modal-in max-h-[min(88vh,36rem)] overflow-y-auto">
                {/* Header */}
                <div className="px-4 pt-4 pb-3 flex items-start gap-3 border-b border-slate-100">
                    <div
                        className={`shrink-0 rounded-lg p-2 ${
                            hasRisk
                                ? 'bg-amber-50 text-amber-600'
                                : 'bg-slate-100 text-slate-500'
                        }`}
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                            />
                        </svg>
                    </div>
                    <div className="min-w-0 flex-1 pt-0.5">
                        <h3 id="logout-prep-title" className="text-[15px] font-semibold text-slate-900 tracking-tight leading-snug">
                            Antes de sair
                        </h3>
                        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                            Pode sair e manter os dados offline neste dispositivo, ou limpar tudo
                            (recomendado em aparelhos partilhados).
                        </p>
                    </div>
                </div>

                {offline && (
                    <div className="px-4 py-3 space-y-2.5">
                        {/* Compact stats row */}
                        <div className="flex items-center divide-x divide-slate-100 rounded-lg border border-slate-100 bg-slate-50/80">
                            <div className="flex-1 px-2.5 py-2 text-center">
                                <p
                                    className={`text-sm font-semibold tabular-nums ${
                                        pendingCount > 0 ? 'text-amber-700' : 'text-slate-700'
                                    }`}
                                >
                                    {pendingCount}
                                </p>
                                <p className="text-[10px] font-medium text-slate-400 mt-0.5">Pendentes</p>
                            </div>
                            <div className="flex-1 px-2.5 py-2 text-center">
                                <p
                                    className={`text-sm font-semibold tabular-nums ${
                                        failedCount > 0 ? 'text-red-700' : 'text-slate-700'
                                    }`}
                                >
                                    {failedCount}
                                </p>
                                <p className="text-[10px] font-medium text-slate-400 mt-0.5">Falhas</p>
                            </div>
                            <div className="flex-1 px-2.5 py-2 text-center">
                                <p
                                    className={`text-sm font-semibold tabular-nums ${
                                        conflictCount > 0 ? 'text-violet-700' : 'text-slate-700'
                                    }`}
                                >
                                    {conflictCount}
                                </p>
                                <p className="text-[10px] font-medium text-slate-400 mt-0.5">Conflitos</p>
                            </div>
                        </div>

                        {hasRisk && (
                            <p className="text-[11px] text-amber-800 bg-amber-50/80 border border-amber-100/80 rounded-lg px-2.5 py-2 leading-relaxed">
                                Há alterações por sincronizar. Se sair agora, serão removidas deste dispositivo.
                            </p>
                        )}

                        <div
                            className={`rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed ${
                                hasLocalData
                                    ? 'border-emerald-100/80 bg-emerald-50/60 text-emerald-900'
                                    : 'border-amber-100/80 bg-amber-50/60 text-amber-950'
                            }`}
                        >
                            <p className="font-medium">
                                {hasLocalData
                                    ? 'Dados offline neste dispositivo'
                                    : 'Ainda não há dados offline descarregados'}
                            </p>
                            <p className="mt-0.5 opacity-80">
                                Alunos {catalogStats?.alunos ?? 0} · Turmas {catalogStats?.turmas ?? 0} ·
                                Notas {catalogStats?.notas ?? 0}
                            </p>
                        </div>

                        {(isDeviceOffline || isOffline) && (
                            <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-2.5 py-2 leading-relaxed">
                                {isDeviceOffline
                                    ? 'Sem Internet — sincronizar ou descarregar não está disponível agora.'
                                    : 'Servidor inacessível — sincronizar ou descarregar não está disponível agora.'}
                            </p>
                        )}

                        {(busy || progress) && (
                            <div
                                className="rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 py-2 space-y-1.5"
                                role="status"
                                aria-live="polite"
                                aria-busy={busy}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <p className="text-[11px] font-medium text-slate-700 truncate">
                                        {progressLabel ||
                                            (isDownload
                                                ? 'A descarregar dados offline'
                                                : isSyncPhase
                                                  ? 'A sincronizar'
                                                  : 'Em progresso')}
                                    </p>
                                    <span className="text-[11px] font-semibold tabular-nums text-slate-500 shrink-0">
                                        {percent}%
                                    </span>
                                </div>
                                <div
                                    className="h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden"
                                    role="progressbar"
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={percent}
                                    aria-label={progressLabel || 'Progresso de sincronização'}
                                >
                                    <div
                                        className={`h-full rounded-full bg-primary-500 transition-[width] duration-300 ease-out ${
                                            busy && percent < 12 ? 'animate-pulse' : ''
                                        }`}
                                        style={{ width: `${Math.max(percent, busy ? 6 : 0)}%` }}
                                    />
                                </div>
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-1.5">
                            <button
                                type="button"
                                disabled={busy || isOffline || !escolaId}
                                onClick={() => void offline.downloadCatalog()}
                                className="rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 text-xs font-medium h-8 px-2.5 transition-colors"
                            >
                                {busy && isDownload
                                    ? `A descarregar… ${percent}%`
                                    : 'Descarregar'}
                            </button>
                            <button
                                type="button"
                                disabled={busy || isOffline}
                                onClick={() => void offline.manualSync()}
                                className="rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 text-xs font-medium h-8 px-2.5 transition-colors"
                            >
                                {busy && isSyncPhase
                                    ? `A sincronizar… ${percent}%`
                                    : 'Sincronizar'}
                            </button>
                        </div>
                    </div>
                )}

                {/* Footer actions */}
                <div className="px-4 py-3 space-y-2 border-t border-slate-100 bg-slate-50/50">
                    <button
                        type="button"
                        onClick={() => onConfirmLogout('soft')}
                        disabled={busy}
                        className="w-full h-9 px-3 text-xs font-semibold text-white bg-primary-600 hover:bg-primary-700 rounded-lg transition-colors disabled:opacity-50"
                        autoFocus
                    >
                        Sair e manter dados offline
                    </button>
                    <div className="flex items-center justify-between gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={busy}
                            className="h-8 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-50"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            onClick={() => onConfirmLogout('hard')}
                            disabled={busy}
                            className="h-8 px-3 text-xs font-medium text-red-700 hover:text-white hover:bg-red-600 border border-red-200 rounded-lg transition-colors disabled:opacity-50"
                        >
                            Sair e limpar dispositivo
                        </button>
                    </div>
                    <p className="text-[10px] text-slate-400 leading-relaxed">
                        Com dados mantidos, na próxima abertura sem Internet pode continuar como o
                        mesmo utilizador neste aparelho.
                    </p>
                </div>
            </div>
        </div>
    )
}
