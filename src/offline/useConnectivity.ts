import { useEffect, useState } from 'react'
import {
    getConnectivitySnapshot,
    startConnectivityMonitor,
    subscribeConnectivity,
    type ProbeResult,
} from './connectivity'
import { getSyncState, subscribeSyncState, syncNow } from './syncEngine'
import { listRecentSyncLog } from './outbox'
import type { SyncEngineState, SyncLogEntry } from './types'

export function useConnectivity(options?: { escolaId?: string | null }) {
    const escolaId = options?.escolaId || undefined
    const [probe, setProbe] = useState<ProbeResult>(() => getConnectivitySnapshot())
    const [syncState, setSyncState] = useState<SyncEngineState | null>(null)
    const [history, setHistory] = useState<SyncLogEntry[]>([])

    useEffect(() => {
        const stopMonitor = startConnectivityMonitor()
        const unsubProbe = subscribeConnectivity(setProbe)
        const unsubSync = subscribeSyncState(setSyncState)
        void getSyncState().then(setSyncState)
        void listRecentSyncLog(15).then(setHistory)

        return () => {
            stopMonitor()
            unsubProbe()
            unsubSync()
        }
    }, [])

    // Auto push+pull when server becomes reachable (and whenever escolaId becomes known)
    useEffect(() => {
        if (probe.browserOnline && probe.serverReachable) {
            void syncNow({ reason: 'auto', escolaId }).then(async (state) => {
                setSyncState(state)
                setHistory(await listRecentSyncLog(15))
            })
        } else {
            void getSyncState().then(setSyncState)
        }
    }, [probe.browserOnline, probe.serverReachable, escolaId])

    const refreshHistory = async () => {
        setHistory(await listRecentSyncLog(15))
    }

    const manualSync = async () => {
        const state = await syncNow({ reason: 'manual', escolaId })
        setSyncState(state)
        await refreshHistory()
        return state
    }

    return {
        probe,
        syncState,
        history,
        manualSync,
        refreshHistory,
        escolaId: escolaId || null,
        isOffline: !probe.browserOnline || !probe.serverReachable,
    }
}
