import { useEffect, useRef, useState } from 'react'
import {
    getConnectivitySnapshot,
    refreshConnectivity,
    startConnectivityMonitor,
    subscribeConnectivity,
    type ProbeResult,
} from './connectivity'
import {
    ensureOfflineCatalog,
    getLocalCatalogStats,
    getSyncState,
    subscribeSyncState,
    syncNow,
} from './syncEngine'
import { listRecentSyncLog } from './outbox'
import { setMeta } from './db'
import { OFFLINE_META_KEYS, type SyncEngineState, type SyncLogEntry } from './types'

export function useConnectivity(options?: {
    escolaId?: string | null
    /** When true (offline resume without JWT), skip auto catalog pull / sync */
    suspendRemoteSync?: boolean
}) {
    const escolaId = options?.escolaId || undefined
    const suspendRemoteSync = Boolean(options?.suspendRemoteSync)
    const [probe, setProbe] = useState<ProbeResult>(() => getConnectivitySnapshot())
    const [syncState, setSyncState] = useState<SyncEngineState | null>(null)
    const [history, setHistory] = useState<SyncLogEntry[]>([])
    const [catalogStats, setCatalogStats] = useState({
        alunos: 0,
        professores: 0,
        turmas: 0,
        disciplinas: 0,
        notas: 0,
        total: 0,
    })
    const lastPulledEscola = useRef<string | null>(null)
    const pullInFlight = useRef(false)

    const refreshCatalogStats = async (id?: string | null) => {
        if (!id) {
            setCatalogStats({ alunos: 0, professores: 0, turmas: 0, disciplinas: 0, notas: 0, total: 0 })
            return
        }
        setCatalogStats(await getLocalCatalogStats(id))
    }

    useEffect(() => {
        const stopMonitor = startConnectivityMonitor()
        const unsubProbe = subscribeConnectivity(setProbe)
        const unsubSync = subscribeSyncState(setSyncState)
        void getSyncState().then(setSyncState)
        void listRecentSyncLog(15).then(setHistory)
        void refreshConnectivity()

        return () => {
            stopMonitor()
            unsubProbe()
            unsubSync()
        }
    }, [])

    // Remember escola for sync engine fallback (when a drain starts without options.escolaId)
    useEffect(() => {
        if (!escolaId) return
        void setMeta(OFFLINE_META_KEYS.lastEscolaId, escolaId)
        void refreshCatalogStats(escolaId)
    }, [escolaId])

    // Single coordinated pull+sync when online + escola known (+ live JWT)
    useEffect(() => {
        if (!escolaId) return
        if (suspendRemoteSync) return
        if (!(probe.browserOnline && probe.serverReachable)) return
        if (pullInFlight.current) return

        const needsCatalog = lastPulledEscola.current !== escolaId
        pullInFlight.current = true

        const run = async () => {
            try {
                if (needsCatalog) {
                    const state = await ensureOfflineCatalog(escolaId)
                    setSyncState(state)
                    setHistory(await listRecentSyncLog(15))
                    await refreshCatalogStats(escolaId)
                    const stats = await getLocalCatalogStats(escolaId)
                    if (!state.lastError || stats.total > 0) {
                        lastPulledEscola.current = escolaId
                    }
                } else {
                    const state = await syncNow({ reason: 'auto', escolaId })
                    setSyncState(state)
                    setHistory(await listRecentSyncLog(15))
                    await refreshCatalogStats(escolaId)
                }
            } finally {
                pullInFlight.current = false
            }
        }

        void run()
    }, [escolaId, probe.browserOnline, probe.serverReachable, suspendRemoteSync])

    const refreshHistory = async () => {
        setHistory(await listRecentSyncLog(15))
        await refreshCatalogStats(escolaId)
    }

    const manualSync = async () => {
        await refreshConnectivity()
        await (escolaId
            ? syncNow({ reason: 'manual', escolaId })
            : syncNow({ reason: 'manual' }))
        // Always re-read after engine finally clears progress/isSyncing
        const state = await getSyncState()
        setSyncState({ ...state, isSyncing: false, progress: null })
        await refreshHistory()
        return state
    }

    const downloadCatalog = async () => {
        if (!escolaId) {
            const state = await getSyncState()
            const next = {
                ...state,
                status: 'ERROR' as const,
                lastError: 'Faça login numa escola para descarregar dados offline',
                isSyncing: false,
                progress: null,
            }
            setSyncState(next)
            return next
        }
        lastPulledEscola.current = null
        await ensureOfflineCatalog(escolaId)
        const state = await getSyncState()
        setSyncState({ ...state, isSyncing: false, progress: null })
        await refreshHistory()
        const stats = await getLocalCatalogStats(escolaId)
        if (!state.lastError || stats.total > 0) {
            lastPulledEscola.current = escolaId
        }
        return state
    }

    return {
        probe,
        syncState,
        history,
        catalogStats,
        manualSync,
        downloadCatalog,
        refreshHistory,
        escolaId: escolaId || null,
        /** True only when the browser reports no network (device offline). */
        isDeviceOffline: !probe.browserOnline,
        /**
         * True when local/offline data paths should be preferred
         * (no browser network OR API unreachable).
         */
        isOffline: !probe.browserOnline || !probe.serverReachable,
    }
}
