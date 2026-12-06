/*
component-meta:
  name: ConnectivityBadge
  description: Indicador visual do estado online/offline/sincronização
  responsive: true
*/

import { useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useOfflineOptional } from '../../offline'
import type { ConnectivityStatus } from '../../offline/types'
import { SyncStatusPanel } from './SyncStatusPanel'

const STATUS_UI: Record<
    ConnectivityStatus,
    { label: string; className: string; dot: string }
> = {
    ONLINE: {
        label: 'Online',
        className: 'text-emerald-700 bg-emerald-50 border-emerald-200',
        dot: 'bg-emerald-500',
    },
    SYNCED: {
        label: 'Sincronizado',
        className: 'text-emerald-700 bg-emerald-50 border-emerald-200',
        dot: 'bg-emerald-500',
    },
    OFFLINE: {
        label: 'Offline',
        className: 'text-amber-800 bg-amber-50 border-amber-200',
        dot: 'bg-amber-500',
    },
    PENDING: {
        label: 'Pendente',
        className: 'text-sky-800 bg-sky-50 border-sky-200',
        dot: 'bg-sky-500',
    },
    SYNCING: {
        label: 'A sincronizar',
        className: 'text-indigo-800 bg-indigo-50 border-indigo-200',
        dot: 'bg-indigo-500 animate-pulse',
    },
    ERROR: {
        label: 'Erro sync',
        className: 'text-red-800 bg-red-50 border-red-200',
        dot: 'bg-red-500',
    },
}

export function ConnectivityBadge() {
    const offline = useOfflineOptional()
    const [panelOpen, setPanelOpen] = useState(false)

    if (!offline?.syncState) return null

    const status = offline.syncState.status
    // "Online" when the device has network and sync is idle — do not require API probe success
    const displayStatus: ConnectivityStatus =
        status === 'SYNCED' && offline.syncState.browserOnline ? 'ONLINE' : status
    const ui = STATUS_UI[displayStatus]
    const pending = offline.syncState.pendingCount
    const conflicts = offline.syncState.conflictCount ?? 0
    const badgeCount = pending + conflicts
    const progressPercent = offline.syncState.progress?.percent
    const syncingLabel =
        offline.syncState.isSyncing && typeof progressPercent === 'number'
            ? `${ui.label} ${progressPercent}%`
            : ui.label

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => setPanelOpen((v) => !v)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all duration-200 hover:shadow-sm active:scale-95 ${ui.className}`}
                title={
                    offline.syncState.progress?.label ||
                    'Trabalho offline: descarregar dados, sincronizar e ver o guia para escolas e professores'
                }
                aria-label={`Estado: ${syncingLabel}${pending ? `, ${pending} pendente(s)` : ''}${conflicts ? `, ${conflicts} conflito(s)` : ''}`}
            >
                <span className={`w-2 h-2 rounded-full ${ui.dot}`} />
                <span className="hidden sm:inline">{syncingLabel}</span>
                {badgeCount > 0 && !offline.syncState.isSyncing && (
                    <span className="min-w-[1.25rem] h-5 px-1 rounded-md bg-white/70 text-[10px] font-bold flex items-center justify-center">
                        {badgeCount}
                    </span>
                )}
            </button>

            <SyncStatusPanel isOpen={panelOpen} onClose={() => setPanelOpen(false)} />
        </div>
    )
}

export function OfflineBanner() {
    const offline = useOfflineOptional()
    const { isOfflineResume } = useAuth()
    // Banner only when the device truly has no internet — not on API probe failures
    if (!offline?.isDeviceOffline) return null

    const hasCatalog = (offline.catalogStats?.total ?? 0) > 0
    const pending = offline.syncState?.pendingCount ?? 0

    return (
        <div
            role="status"
            className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
            <p className="font-semibold">Modo offline — escola e professores podem continuar</p>
            <p className="mt-0.5 text-amber-800/90">
                {hasCatalog
                    ? 'Sem Internet: consulte dados, lance notas, faça CRUD e exporte documentos neste dispositivo. As alterações ficam pendentes e sincronizam quando a rede voltar.'
                    : 'Ainda não há dados offline neste aparelho. Com Internet, toque no indicador Online/Offline (canto superior) e use “Descarregar dados offline”.'}
            </p>
            {hasCatalog && (
                <p className="mt-1 text-[11px] text-amber-800/80">
                    Neste dispositivo: {offline.catalogStats.alunos} alunos · {offline.catalogStats.turmas}{' '}
                    turmas · {offline.catalogStats.professores} professores · {offline.catalogStats.notas}{' '}
                    notas
                    {pending > 0 ? ` · ${pending} alteração(ões) à espera de sync` : ''}
                </p>
            )}
            {isOfflineResume && (
                <p className="mt-1.5 text-[11px] font-medium text-amber-950/85">
                    Sessão local (sem login no servidor). Quando a Internet voltar, inicie sessão com a
                    senha para sincronizar as alterações.
                </p>
            )}
            <p className="mt-1.5 text-[11px] text-amber-900/75">
                Excepções (só com Internet): pagamentos GPO, convites e acções de segurança.
            </p>
        </div>
    )
}
