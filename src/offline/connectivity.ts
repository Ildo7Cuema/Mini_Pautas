/**
 * Connectivity monitor: browser events + real Supabase reachability probe.
 * navigator.onLine alone is never enough.
 */

import { supabase } from '../lib/supabaseClient'

export type ProbeResult = {
    browserOnline: boolean
    serverReachable: boolean
    checkedAt: number
}

type Listener = (result: ProbeResult) => void

const DEFAULT_PROBE_INTERVAL_MS = 30_000
const PROBE_TIMEOUT_MS = 8_000

let lastResult: ProbeResult = {
    browserOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    serverReachable: false,
    checkedAt: 0,
}

const listeners = new Set<Listener>()
let started = false
let probeTimer: ReturnType<typeof setInterval> | null = null
let probing = false

function notify() {
    for (const listener of listeners) {
        try {
            listener(lastResult)
        } catch {
            // ignore listener errors
        }
    }
}

export function getConnectivitySnapshot(): ProbeResult {
    return { ...lastResult }
}

export function subscribeConnectivity(listener: Listener): () => void {
    listeners.add(listener)
    listener(lastResult)
    return () => {
        listeners.delete(listener)
    }
}

/**
 * Lightweight reachability check against Supabase Auth health endpoint.
 * Does not require a logged-in user and never caches the response.
 */
export async function probeSupabaseReachability(): Promise<boolean> {
    const baseUrl = import.meta.env.VITE_SUPABASE_URL
    if (!baseUrl) return false

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)

    try {
        const res = await fetch(`${baseUrl}/auth/v1/health`, {
            method: 'GET',
            signal: controller.signal,
            cache: 'no-store',
            headers: {
                apikey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
            },
        })
        // 2xx or even 401/404 still prove the host is reachable
        return res.status > 0
    } catch {
        // Fallback: try a tiny authenticated-safe call if session exists
        try {
            const { error } = await supabase.auth.getSession()
            // getSession may succeed from local storage while offline — do not treat as reachability
            void error
            return false
        } catch {
            return false
        }
    } finally {
        clearTimeout(timeout)
    }
}

export async function refreshConnectivity(): Promise<ProbeResult> {
    if (probing) return lastResult
    probing = true
    try {
        const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true
        let serverReachable = false
        if (browserOnline) {
            serverReachable = await probeSupabaseReachability()
        }
        lastResult = {
            browserOnline,
            serverReachable,
            checkedAt: Date.now(),
        }
        notify()
        return lastResult
    } finally {
        probing = false
    }
}

function onBrowserOnline() {
    void refreshConnectivity()
}

function onBrowserOffline() {
    lastResult = {
        browserOnline: false,
        serverReachable: false,
        checkedAt: Date.now(),
    }
    notify()
}

function onVisibility() {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void refreshConnectivity()
    }
}

export function startConnectivityMonitor(intervalMs = DEFAULT_PROBE_INTERVAL_MS): () => void {
    if (started || typeof window === 'undefined') {
        return () => undefined
    }
    started = true

    window.addEventListener('online', onBrowserOnline)
    window.addEventListener('offline', onBrowserOffline)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onVisibility)

    void refreshConnectivity()
    probeTimer = setInterval(() => {
        void refreshConnectivity()
    }, intervalMs)

    return () => {
        started = false
        window.removeEventListener('online', onBrowserOnline)
        window.removeEventListener('offline', onBrowserOffline)
        document.removeEventListener('visibilitychange', onVisibility)
        window.removeEventListener('focus', onVisibility)
        if (probeTimer) {
            clearInterval(probeTimer)
            probeTimer = null
        }
    }
}

export { deriveConnectivityStatus } from './status'
