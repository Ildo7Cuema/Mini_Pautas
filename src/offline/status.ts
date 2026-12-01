import type { ConnectivityStatus } from './types'

/** Pure helper — used by UI, sync engine and tests */
export function deriveConnectivityStatus(input: {
    browserOnline: boolean
    serverReachable: boolean
    isSyncing: boolean
    pendingCount: number
    failedCount: number
    conflictCount?: number
}): ConnectivityStatus {
    if (!input.browserOnline || !input.serverReachable) return 'OFFLINE'
    if (input.isSyncing) return 'SYNCING'
    if (input.failedCount > 0 || (input.conflictCount ?? 0) > 0) return 'ERROR'
    if (input.pendingCount > 0) return 'PENDING'
    return 'SYNCED'
}
