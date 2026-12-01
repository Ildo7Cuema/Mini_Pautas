/**
 * Phase 4 — conflict detection and resolution.
 *
 * Rules:
 * - Reference data (escolas, turmas, professores, disciplinas, turma_professores): server wins on pull.
 * - Notas / alunos with local pending edits: if remote differs → conflict requiring user choice.
 * - Matrículas: never auto-merged (queued RPC only; conflicts surface as sync errors).
 */

import { offlineDb } from './db'
import { entityKey, putEntities } from './entityStore'
import type { SyncConflictRecord } from './types'
import { supabase } from '../lib/supabaseClient'
import { getConnectivitySnapshot } from './connectivity'

function nowIso() {
    return new Date().toISOString()
}

function createId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID()
    }
    return `cf_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

export function notaMirrorId(row: {
    id?: string
    aluno_id?: string
    componente_id?: string
    trimestre?: number | string
}): string {
    if (row.id) return String(row.id)
    return `${row.aluno_id}_${row.componente_id}_${row.trimestre}`
}

export function valuesConflict(
    local: Record<string, unknown>,
    remote: Record<string, unknown>,
    fields: string[],
): boolean {
    return fields.some((field) => {
        const lv = local[field]
        const rv = remote[field]
        if (lv == null && rv == null) return false
        return String(lv) !== String(rv)
    })
}

export async function listUnresolvedConflicts(escolaId?: string): Promise<SyncConflictRecord[]> {
    let rows = await offlineDb.conflicts.filter((c) => !c.resolved).toArray()
    if (escolaId) rows = rows.filter((c) => c.escolaId === escolaId)
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function countUnresolvedConflicts(escolaId?: string): Promise<number> {
    const rows = await listUnresolvedConflicts(escolaId)
    return rows.length
}

export async function recordConflict(input: {
    entity: string
    entityId: string
    escolaId: string
    localPayload: Record<string, unknown>
    remotePayload: Record<string, unknown>
}): Promise<SyncConflictRecord> {
    // Deduplicate open conflict for same entity+id
    const existing = await offlineDb.conflicts
        .where('entityId')
        .equals(input.entityId)
        .filter((c) => c.entity === input.entity && c.escolaId === input.escolaId && !c.resolved)
        .first()

    if (existing) {
        const updated: SyncConflictRecord = {
            ...existing,
            localPayload: input.localPayload,
            remotePayload: input.remotePayload,
            createdAt: nowIso(),
        }
        await offlineDb.conflicts.put(updated)
        return updated
    }

    const row: SyncConflictRecord = {
        id: createId(),
        entity: input.entity,
        entityId: input.entityId,
        escolaId: input.escolaId,
        localPayload: input.localPayload,
        remotePayload: input.remotePayload,
        createdAt: nowIso(),
        resolved: false,
    }
    await offlineDb.conflicts.put(row)
    return row
}

/**
 * Merge remote rows into local mirror with conflict detection for critical tables.
 */
export async function mergeCriticalTable(input: {
    escolaId: string
    table: 'notas' | 'alunos'
    remoteRows: Array<{ id: string; data: Record<string, unknown>; updatedAt?: string }>
    compareFields: string[]
    /**
     * When false, only upsert remote rows — never delete local rows missing from remote.
     * Use false for partial mirrors (single turma / trimestre) so we don't wipe the catalog.
     */
    pruneMissing?: boolean
}): Promise<{ merged: number; conflicts: number }> {
    const { escolaId, table, remoteRows, compareFields, pruneMissing = true } = input
    let merged = 0
    let conflicts = 0
    const remoteIds = new Set(remoteRows.map((r) => r.id))

    // Bulk upsert in batches for performance on large nota catalogs
    const nonPending: typeof remoteRows = []
    for (const remote of remoteRows) {
        const localRec = await offlineDb.entities.get(entityKey(table, remote.id))
        const localData = localRec?.data

        const pending =
            localRec?.syncStatus === 'pending' ||
            localRec?.syncStatus === 'conflict' ||
            Boolean(localData && localData._pending_sync)

        if (!localData || !pending) {
            nonPending.push(remote)
            merged += 1
            continue
        }

        if (!valuesConflict(localData, remote.data, compareFields)) {
            nonPending.push({
                id: remote.id,
                data: { ...remote.data },
                updatedAt: remote.updatedAt,
            })
            merged += 1
            continue
        }

        await recordConflict({
            entity: table,
            entityId: remote.id,
            escolaId,
            localPayload: localData,
            remotePayload: remote.data,
        })
        await offlineDb.entities.update(entityKey(table, remote.id), {
            syncStatus: 'conflict',
            updatedAt: nowIso(),
        })
        conflicts += 1
    }

    const BATCH = 500
    for (let i = 0; i < nonPending.length; i += BATCH) {
        await putEntities(escolaId, table, nonPending.slice(i, i + BATCH))
    }

    // Drop stale local rows only after a complete remote snapshot
    if (pruneMissing) {
        const locals = await offlineDb.entities.where('[escolaId+table]').equals([escolaId, table]).toArray()
        for (const local of locals) {
            if (remoteIds.has(local.id)) continue
            if (local.syncStatus === 'pending' || local.syncStatus === 'conflict' || local.data?._pending_sync) {
                continue
            }
            await offlineDb.entities.delete(local.key)
        }
    }

    return { merged, conflicts }
}

export type ConflictResolutionChoice = 'local' | 'remote'

/**
 * Resolve a conflict: keep local (re-queue push) or accept remote.
 */
export async function resolveConflict(
    conflictId: string,
    choice: ConflictResolutionChoice,
): Promise<void> {
    const conflict = await offlineDb.conflicts.get(conflictId)
    if (!conflict || conflict.resolved) return

    const probe = getConnectivitySnapshot()

    if (choice === 'remote') {
        await putEntities(conflict.escolaId, conflict.entity, [
            {
                id: conflict.entityId,
                data: { ...conflict.remotePayload },
                updatedAt:
                    typeof conflict.remotePayload.updated_at === 'string'
                        ? conflict.remotePayload.updated_at
                        : nowIso(),
            },
        ])
    } else {
        // Keep local — mark pending and push when online
        await putEntities(conflict.escolaId, conflict.entity, [
            {
                id: conflict.entityId,
                data: { ...conflict.localPayload, _pending_sync: true },
                updatedAt: nowIso(),
            },
        ])
        await offlineDb.entities.update(entityKey(conflict.entity, conflict.entityId), {
            syncStatus: 'pending',
        })

        if (probe.browserOnline && probe.serverReachable) {
            if (conflict.entity === 'notas') {
                const row = conflict.localPayload
                const { error } = await supabase.from('notas').upsert(
                    [
                        {
                            aluno_id: row.aluno_id,
                            componente_id: row.componente_id,
                            turma_id: row.turma_id,
                            trimestre: row.trimestre,
                            valor: row.valor,
                            lancado_por: row.lancado_por,
                            data_lancamento: row.data_lancamento || nowIso(),
                        },
                    ],
                    { onConflict: 'aluno_id,componente_id,trimestre', ignoreDuplicates: false },
                )
                if (error) throw error
                await putEntities(conflict.escolaId, 'notas', [
                    {
                        id: conflict.entityId,
                        data: { ...conflict.localPayload },
                        updatedAt: nowIso(),
                    },
                ])
            } else if (conflict.entity === 'alunos') {
                const { _pending_sync: _, id: __, ...patch } = conflict.localPayload
                const { error } = await supabase
                    .from('alunos')
                    .update(patch)
                    .eq('id', conflict.entityId)
                if (error) throw error
                await putEntities(conflict.escolaId, 'alunos', [
                    {
                        id: conflict.entityId,
                        data: { ...conflict.localPayload, id: conflict.entityId },
                        updatedAt: nowIso(),
                    },
                ])
            }
        }
    }

    await offlineDb.conflicts.update(conflictId, { resolved: true })
}
