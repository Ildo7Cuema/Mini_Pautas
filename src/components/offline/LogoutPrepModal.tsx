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
    onConfirmLogout: () => void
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
            <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" aria-hidden="true" />

            <div className="relative bg-white w-full max-w-md rounded-2xl shadow-2xl shadow-slate-900/15 border border-slate-200/80 overflow-hidden animate-modal-in max-h-[min(90vh,40rem)] overflow-y-auto">
                <div className="px-5 pt-5 pb-3 flex justify-center">
                    <div
                        className={`rounded-xl p-3 shadow-lg ${
                            hasRisk
                                ? 'bg-gradient-to-br from-amber-500 to-amber-600 shadow-amber-500/25'
                                : 'bg-gradient-to-br from-slate-600 to-slate-700 shadow-slate-500/25'
                        }`}
                    >
                        <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                            />
                        </svg>
                    </div>
                </div>

                <div className="px-5 py-2 text-center">
                    <h3 id="logout-prep-title" className="text-lg font-semibold text-slate-900 mb-1.5 tracking-tight">
                        Antes de sair
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                        O logout remove a sessão e os dados offline deste dispositivo. Para trabalhar sem
                        Internet, cancele, sincronize e descarregue os dados, e mantenha a sessão.
                    </p>
                </div>

                {offline && (
                    <div className="px-5 pt-3 space-y-3">
                        <div className="grid grid-cols-3 gap-1.5 text-center">
                            <div
                                className={`rounded-xl border px-1.5 py-2 ${
                                    pendingCount > 0
                                        ? 'bg-amber-50 border-amber-100'
                                        : 'bg-slate-50 border-slate-100'
                                }`}
                            >
                                <p
                                    className={`text-lg font-bold ${
                                        pendingCount > 0 ? 'text-amber-800' : 'text-slate-700'
                                    }`}
                                >
                                    {pendingCount}
                                </p>
                                <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                                    Pendentes
                                </p>
                            </div>
                            <div
                                className={`rounded-xl border px-1.5 py-2 ${
                                    failedCount > 0
                                        ? 'bg-red-50 border-red-100'
                                        : 'bg-slate-50 border-slate-100'
                                }`}
                            >
                                <p
                                    className={`text-lg font-bold ${
                                        failedCount > 0 ? 'text-red-800' : 'text-slate-700'
                                    }`}
                                >
                                    {failedCount}
                                </p>
                                <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                                    Falhas
                                </p>
                            </div>
                            <div
                                className={`rounded-xl border px-1.5 py-2 ${
                                    conflictCount > 0
                                        ? 'bg-violet-50 border-violet-100'
                                        : 'bg-slate-50 border-slate-100'
                                }`}
                            >
                                <p
                                    className={`text-lg font-bold ${
                                        conflictCount > 0 ? 'text-violet-800' : 'text-slate-700'
                                    }`}
                                >
                                    {conflictCount}
                                </p>
                                <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">
                                    Conflitos
                                </p>
                            </div>
                        </div>

                        {hasRisk && (
                            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 text-left">
                                Há alterações por sincronizar. Se sair agora, essas alterações locais serão
                                removidas deste dispositivo.
                            </p>
                        )}

                        <div
                            className={`rounded-xl border px-3 py-2 text-xs text-left ${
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
                                Alunos {catalogStats?.alunos ?? 0} · Turmas {catalogStats?.turmas ?? 0} ·
                                Notas {catalogStats?.notas ?? 0}
                            </p>
                        </div>

                        {(isDeviceOffline || isOffline) && (
                            <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-left">
                                {isDeviceOffline
                                    ? 'Sem Internet — sincronizar ou descarregar não está disponível agora.'
                                    : 'Servidor inacessível — sincronizar ou descarregar não está disponível agora.'}
                            </p>
                        )}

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
                            </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                                type="button"
                                disabled={busy || isOffline || !escolaId}
                                onClick={() => void offline.downloadCatalog()}
                                className="rounded-xl bg-slate-800 hover:bg-slate-900 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold py-2.5 px-3 transition-colors min-h-touch"
                            >
                                {busy && isDownload
                                    ? `A descarregar… ${percent}%`
                                    : 'Descarregar dados offline'}
                            </button>
                            <button
                                type="button"
                                disabled={busy || isOffline}
                                onClick={() => void offline.manualSync()}
                                className="rounded-xl bg-primary-600 hover:bg-primary-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold py-2.5 px-3 transition-colors min-h-touch"
                            >
                                {busy && isSyncPhase
                                    ? `A sincronizar… ${percent}%`
                                    : 'Sincronizar agora'}
                            </button>
                        </div>
                    </div>
                )}

                <div className="px-5 pb-5 pt-4 flex flex-col-reverse sm:flex-row gap-2.5">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={busy}
                        className="flex-1 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl transition-all duration-200 touch-feedback min-h-touch disabled:opacity-50"
                        autoFocus
                    >
                        Cancelar
                    </button>
                    <button
                        type="button"
                        onClick={onConfirmLogout}
                        disabled={busy}
                        className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 text-white font-medium rounded-xl transition-all duration-200 shadow-md shadow-red-500/25 touch-feedback min-h-touch disabled:opacity-50"
                    >
                        Sair mesmo assim
                    </button>
                </div>
            </div>
        </div>
    )
}
