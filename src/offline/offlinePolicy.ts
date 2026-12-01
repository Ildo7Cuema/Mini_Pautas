/**
 * Hybrid offline policy for EduGest.
 *
 * Offline (after one online session + catalog download):
 * - Consultation, CRUD pedagógico/administrativo escolar, exports PDF/Excel/CSV
 * - Manual desk payments when GPO is NOT enabled for the school
 *
 * Always online-only:
 * - GPO / pagamentos online
 * - Auth (login novo, reset password)
 * - Security (change password, invite links, licenses, push server registration)
 * - Conselho de Notas approve/invite (server deliberation)
 * - Official municipal/provincial sealed document issuance when templates require server
 */

import { getConnectivitySnapshot } from './connectivity'
import { isFinanceOnlineOnly } from './financePolicy'

export type OnlineOnlyKind =
    | 'gpo'
    | 'auth'
    | 'security'
    | 'invite'
    | 'license'
    | 'council'
    | 'push'
    | 'finance-gpo'

const MESSAGES: Record<OnlineOnlyKind, string> = {
    gpo: 'Pagamentos GPO / online requerem Internet.',
    auth: 'Autenticação e recuperação de senha requerem Internet.',
    security: 'Esta acção de segurança requer Internet.',
    invite: 'Convites e ligações de acesso requerem Internet.',
    license: 'Gestão de licenças requer Internet.',
    council: 'Aprovação e convites do Conselho de Notas requerem Internet.',
    push: 'Activação de notificações push requer Internet.',
    'finance-gpo':
        'Esta escola tem pagamentos online (GPO). Movimentos financeiros só com Internet.',
}

export function getOnlineOnlyMessage(kind: OnlineOnlyKind): string {
    return MESSAGES[kind]
}

export function isNetworkAvailable(): boolean {
    const probe = getConnectivitySnapshot()
    return Boolean(probe.browserOnline && probe.serverReachable)
}

/** Throws if offline — for intentionally online-only flows. */
export function assertOnlineOnly(kind: OnlineOnlyKind): void {
    if (!isNetworkAvailable()) {
        throw new Error(getOnlineOnlyMessage(kind))
    }
}

/**
 * Returns a user-facing block message when offline and the action is online-only.
 * Normal school CRUD must NOT use this — those go to the outbox.
 */
export function blockIfOfflineOnlineOnly(kind: OnlineOnlyKind): string | null {
    if (isNetworkAvailable()) return null
    return getOnlineOnlyMessage(kind)
}

/** Finance write: blocked offline only when GPO is enabled for the school. */
export async function blockFinanceWriteIfNeeded(escolaId: string): Promise<string | null> {
    if (!escolaId) return null
    if (isNetworkAvailable()) return null
    if (await isFinanceOnlineOnly(escolaId)) {
        return getOnlineOnlyMessage('finance-gpo')
    }
    return null
}

/** Tables allowed for generic offline entity mutations (local mirror + outbox). */
export const OFFLINE_CRUD_TABLES = [
    'alunos',
    'turmas',
    'professores',
    'disciplinas',
    'componentes_avaliacao',
    'turma_professores',
    'funcionarios_escola',
    'secretarios',
    'matriculas',
    'notas',
    'pagamentos_propinas',
    'propinas_config',
] as const

export type OfflineCrudTable = (typeof OFFLINE_CRUD_TABLES)[number]

export function isOfflineCrudTable(table: string): table is OfflineCrudTable {
    return (OFFLINE_CRUD_TABLES as readonly string[]).includes(table)
}
