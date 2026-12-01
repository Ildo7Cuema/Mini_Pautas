export { offlineDb, getMeta, setMeta, clearOfflineUserData } from './db'
export {
    enqueueOperation,
    listPendingOperations,
    sortByDependencies,
    countByStatus,
    computeBackoffMs,
    listRecentSyncLog,
} from './outbox'
export { syncNow, getSyncState, subscribeSyncState } from './syncEngine'
export {
    writeOfflineAuthSnapshot,
    readOfflineAuthSnapshot,
    clearOfflineAuthSnapshot,
    clearOfflineSession,
    OFFLINE_AUTH_MAX_AGE_MS,
} from './authOffline'
export {
    startConnectivityMonitor,
    refreshConnectivity,
    probeSupabaseReachability,
    getConnectivitySnapshot,
    subscribeConnectivity,
} from './connectivity'
export { deriveConnectivityStatus } from './status'
export { OfflineProvider, useOffline, useOfflineOptional } from './OfflineProvider'
export { useConnectivity } from './useConnectivity'
export { pullSchoolCatalog, getLastPullAt } from './pullSync'
export { readThroughList } from './readThrough'
export {
    listEntities,
    putEntities,
    getEntity,
    replaceTableSnapshot,
    countEntities,
    entityKey,
} from './entityStore'
export {
    saveNotasMutation,
    updateAlunoMutation,
    confirmarMatriculaMutation,
    registarPagamentoMutation,
} from './mutations'
export type { MutationResult, NotaUpsertRow } from './mutations'
export {
    listUnresolvedConflicts,
    countUnresolvedConflicts,
    resolveConflict,
    mergeCriticalTable,
    valuesConflict,
    notaMirrorId,
} from './conflicts'
export type { ConflictResolutionChoice } from './conflicts'
export {
    isFinanceOnlineOnly,
    assertManualFinanceAllowed,
    assertGpoCheckoutOnline,
    cacheGpoPropinasEnabled,
    getCachedGpoPropinasEnabled,
} from './financePolicy'
export type * from './types'
