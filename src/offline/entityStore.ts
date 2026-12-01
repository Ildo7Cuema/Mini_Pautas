/**
 * Local entity mirror helpers (IndexedDB via Dexie).
 */

import { offlineDb } from './db'
import type { CachedEntityRecord } from './types'

export function entityKey(table: string, id: string): string {
    return `${table}:${id}`
}

export async function putEntities(
    escolaId: string,
    table: string,
    rows: Array<{
        id: string
        data: Record<string, unknown>
        updatedAt?: string
        syncStatus?: CachedEntityRecord['syncStatus']
    }>,
): Promise<number> {
    if (!rows.length) return 0
    const stamp = new Date().toISOString()
    const records: CachedEntityRecord[] = rows.map((row) => ({
        key: entityKey(table, row.id),
        table,
        id: row.id,
        escolaId,
        data: row.data,
        updatedAt: row.updatedAt || (typeof row.data.updated_at === 'string' ? row.data.updated_at : stamp),
        syncStatus:
            row.syncStatus ||
            (row.data._pending_sync ? 'pending' : 'synced'),
    }))
    await offlineDb.entities.bulkPut(records)
    return records.length
}

export async function listEntities<T = Record<string, unknown>>(
    escolaId: string,
    table: string,
): Promise<T[]> {
    const rows = await offlineDb.entities.where('[escolaId+table]').equals([escolaId, table]).toArray()
    return rows
        .map((r) => r.data as T)
        .sort((a, b) => {
            const an = String((a as { nome_completo?: string; nome?: string }).nome_completo
                || (a as { nome?: string }).nome
                || '')
            const bn = String((b as { nome_completo?: string; nome?: string }).nome_completo
                || (b as { nome?: string }).nome
                || '')
            return an.localeCompare(bn, 'pt')
        })
}

export async function getEntity<T = Record<string, unknown>>(
    table: string,
    id: string,
): Promise<T | null> {
    const row = await offlineDb.entities.get(entityKey(table, id))
    return (row?.data as T) ?? null
}

export async function replaceTableSnapshot(
    escolaId: string,
    table: string,
    rows: Array<{ id: string; data: Record<string, unknown>; updatedAt?: string }>,
): Promise<number> {
    await offlineDb.transaction('rw', offlineDb.entities, async () => {
        await offlineDb.entities.where('[escolaId+table]').equals([escolaId, table]).delete()
        await putEntities(escolaId, table, rows)
    })
    return rows.length
}

export async function countEntities(escolaId: string, table?: string): Promise<number> {
    if (table) {
        return offlineDb.entities.where('[escolaId+table]').equals([escolaId, table]).count()
    }
    return offlineDb.entities.where('escolaId').equals(escolaId).count()
}
