/**
 * Durable offline auth snapshot (IndexedDB).
 * Complements sessionStorage cache — survives tab close / app reopen without network.
 * Never stores passwords.
 */

import type { CachedAuthSnapshot } from '../utils/authProfileCache'
import { clearOfflineUserData, offlineDb } from './db'

/** 7 days — remote schools may stay offline for several days */
export const OFFLINE_AUTH_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7

export async function writeOfflineAuthSnapshot(
    snapshot: Omit<CachedAuthSnapshot, 'cachedAt'> & { cachedAt?: number },
): Promise<void> {
    if (!snapshot.userId) return
    try {
        await offlineDb.authSnapshot.put({
            userId: snapshot.userId,
            cachedAt: snapshot.cachedAt ?? Date.now(),
            snapshot: { ...snapshot, cachedAt: snapshot.cachedAt ?? Date.now() },
        })
    } catch (err) {
        console.warn('[offline-auth] Failed to persist snapshot', err)
    }
}

export async function readOfflineAuthSnapshot(userId: string): Promise<CachedAuthSnapshot | null> {
    try {
        const row = await offlineDb.authSnapshot.get(userId)
        if (!row?.snapshot) return null
        const parsed = row.snapshot as unknown as CachedAuthSnapshot
        if (!parsed?.userId || parsed.userId !== userId) return null
        const age = Date.now() - (parsed.cachedAt || row.cachedAt || 0)
        if (age > OFFLINE_AUTH_MAX_AGE_MS) return null
        return parsed
    } catch {
        return null
    }
}

export async function clearOfflineAuthSnapshot(userId?: string): Promise<void> {
    try {
        if (userId) {
            await offlineDb.authSnapshot.delete(userId)
        } else {
            await offlineDb.authSnapshot.clear()
        }
    } catch {
        // ignore
    }
}

/**
 * Full logout cleanup for shared devices: auth snapshot + outbox + entities.
 */
export async function clearOfflineSession(userId?: string): Promise<void> {
    await clearOfflineAuthSnapshot(userId)
    await clearOfflineUserData(userId)
}
