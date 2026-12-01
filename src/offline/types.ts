/**
 * Offline-first foundation types for EduGest Angola hybrid architecture.
 */

export type ConnectivityStatus =
    | 'ONLINE'
    | 'OFFLINE'
    | 'SYNCING'
    | 'PENDING'
    | 'SYNCED'
    | 'ERROR'

export type OutboxOperationType = 'insert' | 'update' | 'upsert' | 'delete' | 'rpc'

export type OutboxStatus =
    | 'pending'
    | 'processing'
    | 'synced'
    | 'error'
    | 'conflict'

export interface OutboxOperation {
    /** Client-generated UUID — also used as server idempotency key */
    id: string
    userId: string
    escolaId: string
    entity: string
    operation: OutboxOperationType
    /** Entity primary key when known */
    entityId?: string
    payload: Record<string, unknown>
    /** Other outbox op IDs that must sync first */
    dependsOn: string[]
    status: OutboxStatus
    attempts: number
    lastError?: string
    createdAt: string
    updatedAt: string
    syncedAt?: string
}

export interface CachedEntityRecord {
    /** `${table}:${id}` */
    key: string
    table: string
    id: string
    escolaId: string
    data: Record<string, unknown>
    updatedAt: string
    /** Local-only until confirmed */
    syncStatus: 'synced' | 'pending' | 'conflict'
}

export interface SyncLogEntry {
    id?: number
    at: string
    direction: 'push' | 'pull' | 'manual'
    status: 'ok' | 'error' | 'partial'
    processed: number
    failed: number
    message?: string
}

export interface SyncConflictRecord {
    id: string
    entity: string
    entityId: string
    escolaId: string
    localPayload: Record<string, unknown>
    remotePayload: Record<string, unknown>
    createdAt: string
    resolved: boolean
}

export interface OfflineMetaRecord {
    key: string
    value: unknown
    updatedAt: string
}

export interface OfflineAuthSnapshotRecord {
    userId: string
    cachedAt: number
    /** Opaque snapshot compatible with authProfileCache */
    snapshot: Record<string, unknown>
}

/** Live progress for download / sync UI (panel progress bar). */
export interface SyncProgress {
    /** What the user triggered / what is running */
    phase: 'download' | 'sync' | 'idle'
    /** Human-readable step, e.g. "A descarregar turmas…" */
    label: string
    /** 0-based completed steps (or ops) */
    current: number
    /** Total steps / ops for this run */
    total: number
    /** 0–100 */
    percent: number
}

export interface SyncEngineState {
    status: ConnectivityStatus
    pendingCount: number
    syncedCount: number
    failedCount: number
    conflictCount: number
    lastSyncAt: string | null
    lastError: string | null
    isSyncing: boolean
    browserOnline: boolean
    serverReachable: boolean
    progress: SyncProgress | null
}

export const OFFLINE_META_KEYS = {
    lastSyncAt: 'lastSyncAt',
    lastPullWatermark: 'lastPullWatermark',
    syncError: 'lastSyncError',
    lastEscolaId: 'lastEscolaId',
} as const
