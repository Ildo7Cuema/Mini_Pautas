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

const initialBrowserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true

let lastResult: ProbeResult = {
    browserOnline: initialBrowserOnline,
    // Assume reachable while the first probe runs so the UI does not flash "Offline"
    // when the device clearly has a network connection.
    serverReachable: initialBrowserOnline,
    checkedAt: 0,
}

const listeners = new Set<Listener>()
let started = false
let probeTimer: ReturnType<typeof setInterval> | null = null
let probePromise: Promise<ProbeResult> | null = null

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

function isNetworkFailureMessage(message: string | undefined): boolean {
    if (!message) return false
    return /failed to fetch|networkerror|load failed|aborted|timeout|network request failed|err_internet_disconnected|networkerror when attempting to fetch/i.test(
        message,
    )
}

/** True when an error (Error, Postgrest error, string) looks like a network failure. */
export function isNetworkError(err: unknown): boolean {
    if (!err) return false
    if (typeof err === 'string') return isNetworkFailureMessage(err)
    if (err instanceof Error) return isNetworkFailureMessage(err.message)
    if (typeof err === 'object' && err !== null && 'message' in err) {
        return isNetworkFailureMessage(String((err as { message?: unknown }).message || ''))
    }
    return false
}

/**
 * Real reachability check against Supabase.
 * Prefer REST via supabase-js (CORS-safe). Fallback to Auth health URL.
 */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
        return await Promise.race([
            promise,
            new Promise<T>((_, reject) => {
                timer = setTimeout(() => reject(new Error('timeout')), ms)
            }),
        ])
    } finally {
        if (timer) clearTimeout(timer)
    }
}

export async function probeSupabaseReachability(): Promise<boolean> {
    const baseUrl = import.meta.env.VITE_SUPABASE_URL
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
    if (!baseUrl || !anonKey) return false

    // 1) supabase-js query — works with project CORS; RLS errors still prove reachability
    try {
        const { error } = await withTimeout(
            supabase.from('escolas').select('id').limit(1),
            PROBE_TIMEOUT_MS,
        )
        if (error && isNetworkFailureMessage(error.message)) {
            // fall through to raw fetch
        } else {
            return true
        }
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        if (!isNetworkFailureMessage(msg) && !/timeout/i.test(msg)) {
            // Unexpected non-network error from client still means we talked to something
            return true
        }
    }

    // 2) Raw REST HEAD fallback
    try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
        try {
            const res = await fetch(`${baseUrl}/rest/v1/`, {
                method: 'HEAD',
                signal: controller.signal,
                cache: 'no-store',
                headers: {
                    apikey: anonKey,
                    Authorization: `Bearer ${anonKey}`,
                },
            })
            if (res.status > 0) return true
        } finally {
            clearTimeout(timeout)
        }
    } catch {
        // continue to auth health
    }

    // 3) Auth health — separate AbortController (previous may already be aborted)
    try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
        try {
            const res = await fetch(`${baseUrl}/auth/v1/health`, {
                method: 'GET',
                signal: controller.signal,
                cache: 'no-store',
                headers: { apikey: anonKey },
            })
            return res.status > 0
        } finally {
            clearTimeout(timeout)
        }
    } catch {
        return false
    }
}

export async function refreshConnectivity(): Promise<ProbeResult> {
    if (probePromise) return probePromise

    probePromise = (async () => {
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
    })().finally(() => {
        probePromise = null
    })

    return probePromise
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
