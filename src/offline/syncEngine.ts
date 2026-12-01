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
import { OFFLINE_META_KEYS, type OutboxOperation, type SyncEngineState } from './types'
import { getConnectivitySnapshot } from './connectivity'
import { deriveConnectivityStatus } from './status'
import { pullSchoolCatalog } from './pullSync'
import { countUnresolvedConflicts } from './conflicts'

const BATCH_SIZE = 10
const MAX_ATTEMPTS = 8

let syncing = false
let lastError: string | null = null
const stateListeners = new Set<(state: SyncEngineState) => void>()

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
        ...overrides,
    }
}

export async function getSyncState(): Promise<SyncEngineState> {
    return buildState()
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
 * Drain pending/error outbox operations when the server is reachable.
 */
export async function syncNow(options?: { escolaId?: string; reason?: 'auto' | 'manual' }): Promise<SyncEngineState> {
    if (syncing) {
        return emitState({ status: 'SYNCING' })
    }

    const probe = getConnectivitySnapshot()
    if (!probe.browserOnline || !probe.serverReachable) {
        lastError = null
        return emitState({ status: 'OFFLINE' })
    }

    syncing = true
    lastError = null
    await emitState({ status: 'SYNCING', isSyncing: true })

    let processed = 0
    let failed = 0

    try {
        const pending = await listPendingOperations(options?.escolaId)
        const pendingIds = new Set(pending.map((p) => p.id))
        const syncedIds = new Set<string>()

        const batch = pending.slice(0, BATCH_SIZE)

        for (const op of batch) {
            if (op.attempts >= MAX_ATTEMPTS) {
                await markError(op.id, op.lastError || 'Número máximo de tentativas excedido')
                failed += 1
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
        }

        // Phase 2: after push, refresh local catalog when escola is known
        if (options?.escolaId) {
            const pull = await pullSchoolCatalog(options.escolaId)
            if (!pull.ok && pull.error) {
                lastError = lastError || pull.error
                failed += 1
            } else {
                processed += Object.values(pull.counts).reduce((a, b) => a + b, 0)
            }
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

        return emitState()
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
        return emitState({ status: 'ERROR', lastError })
    } finally {
        syncing = false
        await emitState()
    }
}
