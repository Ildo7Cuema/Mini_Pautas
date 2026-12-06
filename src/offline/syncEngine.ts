/**
 * Foreground sync engine: drains outbox → Supabase RPC (idempotent).
 * Background Sync API is NOT required; works while the app is open.
 */

import { supabase } from '../lib/supabaseClient'
import { getMeta, setMeta } from './db'
import {
    addSyncLog,
    computeBackoffMs,
    countByStatus,
    listPendingOperations,
    markError,
    markProcessing,
    markSynced,
} from './outbox'
import {
    OFFLINE_META_KEYS,
    type OutboxOperation,
    type SyncEngineState,
    type SyncProgress,
} from './types'
import { getConnectivitySnapshot, refreshConnectivity } from './connectivity'
import { deriveConnectivityStatus } from './status'
import { pullSchoolCatalog } from './pullSync'
import { countUnresolvedConflicts } from './conflicts'
import { countEntities } from './entityStore'

const BATCH_SIZE = 10
const MAX_ATTEMPTS = 8

let syncing = false
let lastError: string | null = null
let currentProgress: SyncProgress | null = null
/** If sync was skipped because busy, retry once with these options */
let queuedSync: { escolaId?: string; reason?: 'auto' | 'manual' } | null = null
const stateListeners = new Set<(state: SyncEngineState) => void>()

function makeProgress(
    phase: SyncProgress['phase'],
    label: string,
    current: number,
    total: number,
): SyncProgress {
    const safeTotal = Math.max(1, total)
    const safeCurrent = Math.max(0, Math.min(current, safeTotal))
    return {
        phase,
        label,
        current: safeCurrent,
        total: safeTotal,
        percent: Math.round((safeCurrent / safeTotal) * 100),
    }
}

async function setProgress(
    phase: SyncProgress['phase'],
    label: string,
    current: number,
    total: number,
) {
    currentProgress = makeProgress(phase, label, current, total)
    await emitState({
        status: 'SYNCING',
        isSyncing: true,
        progress: currentProgress,
        lastError: null,
    })
}

async function clearProgress() {
    currentProgress = null
}

async function buildState(overrides?: Partial<SyncEngineState>): Promise<SyncEngineState> {
    const counts = await countByStatus()
    const conflictCount = await countUnresolvedConflicts()
    const probe = getConnectivitySnapshot()
    const pendingCount = counts.pending + counts.processing + counts.error
    const isSyncing = syncing
    const status = deriveConnectivityStatus({
        browserOnline: probe.browserOnline,
        serverReachable: probe.serverReachable,
        isSyncing,
        pendingCount: counts.pending + counts.processing,
        failedCount: counts.error,
        conflictCount,
    })
    const lastSyncAt = (await getMeta<string>(OFFLINE_META_KEYS.lastSyncAt)) || null

    return {
        status: overrides?.status ?? status,
        pendingCount,
        syncedCount: counts.synced,
        failedCount: counts.error,
        conflictCount,
        lastSyncAt,
        lastError: overrides?.lastError ?? lastError,
        isSyncing,
        browserOnline: probe.browserOnline,
        serverReachable: probe.serverReachable,
        progress: currentProgress,
        ...overrides,
    }
}

export async function getSyncState(): Promise<SyncEngineState> {
    return buildState()
}

/** Notify UI listeners after outbox changes (e.g. new pending notas). */
export async function refreshSyncState(): Promise<SyncEngineState> {
    return emitState()
}

export function subscribeSyncState(listener: (state: SyncEngineState) => void): () => void {
    stateListeners.add(listener)
    void getSyncState().then(listener)
    return () => {
        stateListeners.delete(listener)
    }
}

async function emitState(overrides?: Partial<SyncEngineState>) {
    const state = await buildState(overrides)
    for (const listener of stateListeners) {
        try {
            listener(state)
        } catch {
            // ignore
        }
    }
    return state
}

async function applyOperationOnServer(op: OutboxOperation): Promise<{ ok: boolean; error?: string; alreadyApplied?: boolean }> {
    const { data, error } = await supabase.rpc('aplicar_operacao_offline', {
        p_client_operation_id: op.id,
        p_escola_id: op.escolaId,
        p_entity: op.entity,
        p_operation: op.operation,
        p_entity_id: op.entityId ?? null,
        p_payload: op.payload,
    })

    if (error) {
        return { ok: false, error: error.message }
    }

    const result = data as { success?: boolean; already_applied?: boolean; error?: string } | null
    if (result && result.success === false) {
        return { ok: false, error: result.error || 'Operação rejeitada pelo servidor' }
    }

    return {
        ok: true,
        alreadyApplied: Boolean(result?.already_applied),
    }
}

function canProcess(op: OutboxOperation, syncedIds: Set<string>, pendingIds: Set<string>): boolean {
    for (const dep of op.dependsOn || []) {
        if (syncedIds.has(dep)) continue
        // Dependency still in this pending batch or unknown — block
        if (pendingIds.has(dep) || !syncedIds.has(dep)) {
            // If dep is not among current pending and not synced, it may already be synced historically
            // We only block when dep is still pending/error in the same drain set
            if (pendingIds.has(dep)) return false
        }
    }
    return true
}

/**
 * Force download of school catalog for offline use (pull only).
 */
export async function ensureOfflineCatalog(escolaId: string): Promise<SyncEngineState> {
    if (!escolaId) {
        lastError = 'Instituição não identificada para descarregar dados offline'
        return emitState({ status: 'ERROR', lastError })
    }

    // Without a live JWT, PostgREST often returns empty arrays (RLS) — replacing would wipe IndexedDB
    const {
        data: { session },
    } = await supabase.auth.getSession()
    if (!session) {
        lastError =
            'Sessão necessária para descarregar dados offline. Inicie sessão com Internet e tente novamente.'
        return emitState({ status: 'ERROR', lastError })
    }

    await refreshConnectivity()
    const probe = getConnectivitySnapshot()
    if (!probe.browserOnline) {
        lastError = 'Sem Internet — não foi possível descarregar dados offline'
        return emitState({ status: 'OFFLINE', lastError })
    }
    if (!probe.serverReachable) {
        lastError = 'Sem ligação ao servidor — não foi possível descarregar dados offline'
        return emitState({ lastError })
    }

    if (syncing) {
        queuedSync = { escolaId, reason: 'manual' }
        return emitState({ status: 'SYNCING' })
    }

    syncing = true
    lastError = null
    await setProgress('download', 'A iniciar descarregamento…', 0, 9)

    try {
        const pull = await pullSchoolCatalog(escolaId, {
            onProgress: async ({ step, total, label }) => {
                await setProgress('download', label, step, total)
            },
        })
        const stamp = new Date().toISOString()
        if (!pull.ok) {
            lastError = pull.error || 'Falha ao descarregar catálogo offline'
            await setMeta(OFFLINE_META_KEYS.syncError, lastError)
        } else {
            await setMeta(OFFLINE_META_KEYS.lastSyncAt, stamp)
            await setMeta(OFFLINE_META_KEYS.syncError, null)
            lastError = null
            await setProgress('download', 'Dados offline actualizados', 9, 9)
        }
    } catch (err) {
        lastError = err instanceof Error ? err.message : 'Erro ao descarregar dados offline'
        await addSyncLog({
            at: new Date().toISOString(),
            direction: 'pull',
            status: 'error',
            processed: 0,
            failed: 1,
            message: lastError,
        })
    } finally {
        syncing = false
        const queued = queuedSync
        queuedSync = null
        await clearProgress()
        if (queued?.escolaId) {
            void syncNow(queued)
        }
    }

    // Return post-finally state so UI does not stick on "A descarregar 100%"
    if (lastError) {
        return emitState({ status: 'ERROR', lastError, progress: null, isSyncing: false })
    }
    return emitState({ status: 'SYNCED', lastError: null, progress: null, isSyncing: false })
}

export async function getLocalCatalogStats(escolaId: string): Promise<{
    alunos: number
    professores: number
    turmas: number
    disciplinas: number
    notas: number
    total: number
}> {
    if (!escolaId) {
        return { alunos: 0, professores: 0, turmas: 0, disciplinas: 0, notas: 0, total: 0 }
    }
    const [alunos, professores, turmas, disciplinas, notas] = await Promise.all([
        countEntities(escolaId, 'alunos'),
        countEntities(escolaId, 'professores'),
        countEntities(escolaId, 'turmas'),
        countEntities(escolaId, 'disciplinas'),
        countEntities(escolaId, 'notas'),
    ])
    return {
        alunos,
        professores,
        turmas,
        disciplinas,
        notas,
        total: alunos + professores + turmas + disciplinas + notas,
    }
}

/**
 * Drain pending/error outbox operations when the server is reachable.
 */
export async function syncNow(options?: { escolaId?: string; reason?: 'auto' | 'manual' }): Promise<SyncEngineState> {
    if (syncing) {
        // Ensure we don't lose a catalog pull when escolaId arrives mid-sync
        if (options?.escolaId) {
            queuedSync = { escolaId: options.escolaId, reason: options.reason || 'auto' }
        }
        return emitState({ status: 'SYNCING' })
    }

    // Always re-probe before deciding we are offline
    await refreshConnectivity()
    const probe = getConnectivitySnapshot()
    if (!probe.browserOnline) {
        lastError = null
        return emitState({ status: 'OFFLINE' })
    }
    if (!probe.serverReachable) {
        // Device still has Internet — do not mark the UI as Offline
        lastError = null
        return emitState()
    }

    syncing = true
    lastError = null
    await setProgress('sync', 'A iniciar sincronização…', 0, 1)

    let processed = 0
    let failed = 0

    try {
        const pending = await listPendingOperations(options?.escolaId)
        const pendingIds = new Set(pending.map((p) => p.id))
        const syncedIds = new Set<string>()

        const batch = pending.slice(0, BATCH_SIZE)
        const pushTotal = Math.max(batch.length, 1)
        await setProgress(
            'sync',
            batch.length
                ? `A enviar alterações pendentes (0/${batch.length})…`
                : 'Sem alterações pendentes — a actualizar catálogo…',
            0,
            pushTotal + 9,
        )

        let pushDone = 0
        for (const op of batch) {
            if (op.attempts >= MAX_ATTEMPTS) {
                await markError(op.id, op.lastError || 'Número máximo de tentativas excedido')
                failed += 1
                pushDone += 1
                await setProgress(
                    'sync',
                    `A enviar alterações pendentes (${pushDone}/${batch.length})…`,
                    pushDone,
                    pushTotal + 9,
                )
                continue
            }

            if (op.attempts > 0) {
                const delay = computeBackoffMs(op.attempts)
                await new Promise((r) => setTimeout(r, Math.min(delay, 5_000)))
            }

            if (!canProcess(op, syncedIds, pendingIds)) {
                continue
            }

            await markProcessing(op.id)
            const result = await applyOperationOnServer(op)

            if (result.ok) {
                await markSynced(op.id)
                syncedIds.add(op.id)
                pendingIds.delete(op.id)
                processed += 1
            } else {
                await markError(op.id, result.error || 'Falha de sincronização')
                failed += 1
                lastError = result.error || 'Falha de sincronização'
            }
            pushDone += 1
            await setProgress(
                'sync',
                `A enviar alterações pendentes (${pushDone}/${batch.length})…`,
                pushDone,
                pushTotal + 9,
            )
        }

        // Always pull catalog when escola is known (critical for offline readiness)
        const escolaForPull =
            options?.escolaId || (await getMeta<string>(OFFLINE_META_KEYS.lastEscolaId)) || undefined
        if (escolaForPull) {
            if (!options?.escolaId) {
                console.info('[offline] syncNow a usar lastEscolaId em meta para pull do catálogo')
            }
            const pull = await pullSchoolCatalog(escolaForPull, {
                onProgress: async ({ step, total, label }) => {
                    await setProgress('sync', label, pushTotal + step, pushTotal + total)
                },
            })
            if (!pull.ok && pull.error) {
                lastError = lastError || pull.error
                failed += 1
            } else {
                processed += Object.values(pull.counts).reduce((a, b) => a + b, 0)
            }
        } else {
            console.warn('[offline] syncNow sem escolaId — catálogo offline não foi descarregado')
        }

        const stamp = new Date().toISOString()
        await setMeta(OFFLINE_META_KEYS.lastSyncAt, stamp)
        if (failed > 0) {
            await setMeta(OFFLINE_META_KEYS.syncError, lastError)
        } else {
            await setMeta(OFFLINE_META_KEYS.syncError, null)
        }

        await addSyncLog({
            at: stamp,
            direction: options?.reason === 'manual' ? 'manual' : 'push',
            status: failed === 0 ? 'ok' : processed > 0 ? 'partial' : 'error',
            processed,
            failed,
            message: lastError || undefined,
        })

        await setProgress('sync', 'Sincronização concluída', pushTotal + 9, pushTotal + 9)
    } catch (err) {
        lastError = err instanceof Error ? err.message : 'Erro inesperado na sincronização'
        await addSyncLog({
            at: new Date().toISOString(),
            direction: options?.reason === 'manual' ? 'manual' : 'push',
            status: 'error',
            processed,
            failed: failed + 1,
            message: lastError,
        })
    } finally {
        syncing = false
        const queued = queuedSync
        queuedSync = null
        await clearProgress()
        if (queued?.escolaId) {
            void syncNow(queued)
        }
    }

    // Return post-finally state so buttons leave "Aguarde / 100%"
    if (lastError) {
        return emitState({ status: 'ERROR', lastError, progress: null, isSyncing: false })
    }
    return emitState({ progress: null, isSyncing: false })
}
