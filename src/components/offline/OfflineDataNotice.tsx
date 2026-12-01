/*
component-meta:
  name: OfflineDataNotice
  description: Feedback claro quando a página mostra dados locais ou quando o catálogo offline está vazio
  responsive: true
*/

import { useOfflineOptional } from '../../offline'
import type { ReadSource } from '../../offline/readThrough'
import {
    blockIfOfflineOnlineOnly,
    type OnlineOnlyKind,
} from '../../offline/offlinePolicy'

interface OfflineDataNoticeProps {
    /** Origem dos dados da lista actual */
    source?: ReadSource | null
    /** Nome curto do conteúdo (ex.: "funcionários", "turmas") */
    entityLabel?: string
    /** true quando a lista local veio vazia */
    emptyLocal?: boolean
    className?: string
}

export function OfflineDataNotice({
    source,
    entityLabel = 'dados',
    emptyLocal = false,
    className = '',
}: OfflineDataNoticeProps) {
    const offline = useOfflineOptional()
    const isOffline = Boolean(offline?.isOffline)
    const catalogEmpty = (offline?.catalogStats?.total ?? 0) === 0

    if (!isOffline && source !== 'local') return null

    if (emptyLocal || (isOffline && catalogEmpty)) {
        return (
            <div
                role="status"
                className={`rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 ${className}`}
            >
                <p className="font-semibold">Sem {entityLabel} offline neste dispositivo</p>
                <p className="mt-1 text-amber-900/90">
                    Com Internet, abra o indicador de ligação e clique em{' '}
                    <strong>Descarregar dados offline</strong>. Depois pode consultar e trabalhar
                    mesmo sem rede.
                </p>
            </div>
        )
    }

    return (
        <div
            role="status"
            className={`rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950 ${className}`}
        >
            <p className="font-semibold">
                A mostrar {entityLabel} guardados neste dispositivo
                {isOffline ? ' (modo offline)' : ''}
            </p>
            <p className="mt-1 text-sky-900/90">
                Escola e professores podem continuar: consulta, lançamento, CRUD e exportação neste
                dispositivo. As alterações sincronizam quando houver Internet. GPO e segurança
                continuam só online — detalhes no indicador Offline (canto superior).
            </p>
        </div>
    )
}

/** @deprecated Prefer blockOnlineOnly — CRUD escolar já não bloqueia só por estar offline. */
export function getOfflineWriteBlockMessage(action = 'guardar alterações'): string | null {
    return null
}

/**
 * Guard for pages: normal school CRUD is allowed offline (queued).
 * Use blockOnlineOnly() for GPO / invites / security / council.
 */
export function useOfflineWriteGuard() {
    const offline = useOfflineOptional()
    const isOffline = Boolean(offline?.isOffline)
    return {
        isOffline,
        /** Always null for pedagogical/admin CRUD — offline mutations go to the outbox. */
        blockWrite: (_action?: string) => null as string | null,
        /** Block only intentionally online-only actions when offline. */
        blockOnlineOnly: (kind: OnlineOnlyKind) => blockIfOfflineOnlineOnly(kind),
    }
}
