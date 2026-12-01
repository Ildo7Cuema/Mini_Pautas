/**
 * Dexie IndexedDB schema for EduGest offline foundation.
 * Scoped by escola_id / user_id — never mixes institutions.
 */

import Dexie, { type Table } from 'dexie'
import type {
    CachedEntityRecord,
    OfflineAuthSnapshotRecord,
    OfflineMetaRecord,
    OutboxOperation,
    SyncConflictRecord,
    SyncLogEntry,
} from './types'

export class EduGestOfflineDB extends Dexie {
    meta!: Table<OfflineMetaRecord, string>
    authSnapshot!: Table<OfflineAuthSnapshotRecord, string>
    entities!: Table<CachedEntityRecord, string>
    outbox!: Table<OutboxOperation, string>
    syncLog!: Table<SyncLogEntry, number>
    conflicts!: Table<SyncConflictRecord, string>

    constructor() {
        super('edugest_offline_v1')

        this.version(1).stores({
            meta: 'key, updatedAt',
            authSnapshot: 'userId, cachedAt',
            entities: 'key, table, id, escolaId, updatedAt, syncStatus, [escolaId+table]',
            outbox: 'id, userId, escolaId, entity, status, createdAt, updatedAt, [escolaId+status]',
            syncLog: '++id, at, status, direction',
            conflicts: 'id, entity, entityId, escolaId, resolved, createdAt',
        })
    }
}

export const offlineDb = new EduGestOfflineDB()

export async function getMeta<T = unknown>(key: string): Promise<T | null> {
    const row = await offlineDb.meta.get(key)
    return (row?.value as T) ?? null
}

export async function setMeta(key: string, value: unknown): Promise<void> {
    await offlineDb.meta.put({
        key,
        value,
        updatedAt: new Date().toISOString(),
    })
}

export async function clearOfflineUserData(userId?: string): Promise<void> {
    await offlineDb.transaction(
        'rw',
        offlineDb.authSnapshot,
        offlineDb.outbox,
        offlineDb.entities,
        offlineDb.conflicts,
        offlineDb.meta,
        async () => {
            if (userId) {
                await offlineDb.authSnapshot.delete(userId)
                await offlineDb.outbox.where('userId').equals(userId).delete()
            } else {
                await offlineDb.authSnapshot.clear()
                await offlineDb.outbox.clear()
            }
            await offlineDb.entities.clear()
            await offlineDb.conflicts.clear()
        },
    )
}
