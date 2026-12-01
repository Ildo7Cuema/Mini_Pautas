/**
 * Sync outbox — durable queue of offline mutations.
 * Operations are only removed / marked synced after server confirmation.
 */

import { offlineDb } from './db'
import type { OutboxOperation, OutboxOperationType, OutboxStatus } from './types'

function nowIso() {
    return new Date().toISOString()
}

function createId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID()
    }
    return `op_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
}

export interface EnqueueInput {
    userId: string
    escolaId: string
    entity: string
    operation: OutboxOperationType
    payload: Record<string, unknown>
    entityId?: string
    dependsOn?: string[]
    /** Optional client-provided idempotency id */
    id?: string
}

export async function enqueueOperation(input: EnqueueInput): Promise<OutboxOperation> {
    // Security: never accept anonymous or unscoped offline mutations
    if (!input.userId || !input.escolaId) {
        throw new Error('Operação offline rejeitada: utilizador ou escola em falta')
    }
    if (!input.entity || !input.operation) {
        throw new Error('Operação offline rejeitada: entidade ou tipo inválido')
    }

    const id = input.id || createId()
    const existing = await offlineDb.outbox.get(id)
    if (existing) {
        // Idempotent enqueue — return existing row only if same tenant/user
        if (existing.userId !== input.userId || existing.escolaId !== input.escolaId) {
            throw new Error('Operação offline rejeitada: conflito de identidade')
        }
        return existing
    }

    const row: OutboxOperation = {
        id,
        userId: input.userId,
        escolaId: input.escolaId,
        entity: input.entity,
        operation: input.operation,
        entityId: input.entityId,
        payload: input.payload,
        dependsOn: input.dependsOn || [],
        status: 'pending',
        attempts: 0,
        createdAt: nowIso(),
        updatedAt: nowIso(),
    }

    await offlineDb.outbox.put(row)
    return row
}

export async function listPendingOperations(escolaId?: string): Promise<OutboxOperation[]> {
    let rows: OutboxOperation[]
    if (escolaId) {
        rows = await offlineDb.outbox
            .where('[escolaId+status]')
            .anyOf([
                [escolaId, 'pending'],
                [escolaId, 'error'],
                [escolaId, 'processing'],
            ])
            .toArray()
    } else {
        rows = await offlineDb.outbox
            .where('status')
            .anyOf(['pending', 'error', 'processing'])
            .toArray()
    }
    return sortByDependencies(rows)
}

/**
 * Topological-ish sort: ops without unmet deps first, then by createdAt.
 */
export function sortByDependencies(ops: OutboxOperation[]): OutboxOperation[] {
    const byId = new Map(ops.map((o) => [o.id, o]))
    const result: OutboxOperation[] = []
    const visiting = new Set<string>()
    const visited = new Set<string>()

    const visit = (op: OutboxOperation) => {
        if (visited.has(op.id)) return
        if (visiting.has(op.id)) return // cycle guard
        visiting.add(op.id)
        for (const depId of op.dependsOn || []) {
            const dep = byId.get(depId)
            if (dep) visit(dep)
        }
        visiting.delete(op.id)
        visited.add(op.id)
        result.push(op)
    }

    const ordered = [...ops].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    )
    for (const op of ordered) visit(op)
    return result
}

export async function markProcessing(id: string): Promise<void> {
    const row = await offlineDb.outbox.get(id)
    if (!row) return
    await offlineDb.outbox.update(id, {
        status: 'processing' satisfies OutboxStatus,
        attempts: row.attempts + 1,
        updatedAt: nowIso(),
    })
}

export async function markSynced(id: string): Promise<void> {
    const syncedAt = nowIso()
    await offlineDb.outbox.update(id, {
        status: 'synced' satisfies OutboxStatus,
        syncedAt,
        updatedAt: syncedAt,
        lastError: undefined,
    })
}

export async function markError(id: string, error: string): Promise<void> {
    await offlineDb.outbox.update(id, {
        status: 'error' satisfies OutboxStatus,
        lastError: error,
        updatedAt: nowIso(),
    })
}

export async function countByStatus(): Promise<{
    pending: number
    processing: number
    synced: number
    error: number
    conflict: number
}> {
    const all = await offlineDb.outbox.toArray()
    const counts = { pending: 0, processing: 0, synced: 0, error: 0, conflict: 0 }
    for (const row of all) {
        if (row.status in counts) {
            counts[row.status as keyof typeof counts] += 1
        }
    }
    return counts
}

export async function listRecentSyncLog(limit = 20) {
    return offlineDb.syncLog.orderBy('at').reverse().limit(limit).toArray()
}

export async function addSyncLog(entry: Omit<import('./types').SyncLogEntry, 'id'>) {
    await offlineDb.syncLog.add(entry)
}

/** Exponential backoff delay in ms (capped). */
export function computeBackoffMs(attempts: number, baseMs = 2000, maxMs = 60_000): number {
    const exp = Math.max(0, attempts - 1)
    const delay = baseMs * Math.pow(2, exp)
    const jitter = Math.floor(Math.random() * 250)
    return Math.min(maxMs, delay + jitter)
}
