export { offlineDb, getMeta, setMeta, clearOfflineUserData } from './db'
export {
    enqueueOperation,
    listPendingOperations,
    sortByDependencies,
    countByStatus,
    computeBackoffMs,
    listRecentSyncLog,
} from './outbox'
export {
    syncNow,
    ensureOfflineCatalog,
    getLocalCatalogStats,
    getSyncState,
    refreshSyncState,
    subscribeSyncState,
} from './syncEngine'
export {
    writeOfflineAuthSnapshot,
    readOfflineAuthSnapshot,
    clearOfflineAuthSnapshot,
    clearOfflineSession,
    softLogoutOffline,
    listKnownOfflineUsers,
    listResumableOfflineUsers,
    writeKnownOfflineUser,
    markKnownUserResumeEligible,
    removeKnownOfflineUser,
    displayNameFromAuthSnapshot,
    knownUserFromAuthSnapshot,
    OFFLINE_AUTH_MAX_AGE_MS,
} from './authOffline'
export type { KnownOfflineUser } from './authOffline'
export {
    startConnectivityMonitor,
    refreshConnectivity,
    probeSupabaseReachability,
    getConnectivitySnapshot,
    subscribeConnectivity,
    isNetworkError,
} from './connectivity'
export { deriveConnectivityStatus } from './status'
export { OfflineProvider, useOffline, useOfflineOptional } from './OfflineProvider'
export { useConnectivity } from './useConnectivity'
export { pullSchoolCatalog, getLastPullAt } from './pullSync'
export { readThroughList } from './readThrough'
export {
    loadTurmaReportBundle,
    loadReportNotasLocal,
    loadReportAlunosLocal,
    loadReportComponentesLocal,
    ensureTurmaNotasMirrored,
    reportsCanOnline,
} from './reportReads'
export { fetchAllPaged, fetchAllInChunks, fetchInChunks } from './supabasePaged'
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
    mutateEntity,
} from './mutations'
export {
    assertOnlineOnly,
    blockIfOfflineOnlineOnly,
    blockFinanceWriteIfNeeded,
    getOnlineOnlyMessage,
    isOfflineCrudTable,
    OFFLINE_CRUD_TABLES,
} from './offlinePolicy'
export type { OnlineOnlyKind, OfflineCrudTable } from './offlinePolicy'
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
