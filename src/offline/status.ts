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
    // "Offline" means the device has no network — never conflate with API/probe failures.
    if (!input.browserOnline) return 'OFFLINE'
    if (input.isSyncing) return 'SYNCING'
    if (input.failedCount > 0 || (input.conflictCount ?? 0) > 0) return 'ERROR'
    if (input.pendingCount > 0) return 'PENDING'
    // Device has internet even if the backend probe has not succeeded yet (or failed).
    // Sync engine still gates network writes on serverReachable separately.
    return 'SYNCED'
}
