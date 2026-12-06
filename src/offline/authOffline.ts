/**
 * Durable offline auth snapshot (IndexedDB).
 * Complements sessionStorage cache — survives tab close / app reopen without network.
 * Never stores passwords.
 *
 * Soft logout keeps snapshot + catalog so the same device can resume offline.
 * Hard logout wipes local school data (shared-device / privacy).
 */

import type { CachedAuthSnapshot } from '../utils/authProfileCache'
import { clearOfflineUserData, getMeta, offlineDb, setMeta } from './db'

/** 7 days — remote schools may stay offline for several days */
export const OFFLINE_AUTH_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7

const KNOWN_USERS_META_KEY = 'knownOfflineUsers'

export interface KnownOfflineUser {
    userId: string
    email: string
    displayName: string
    tipoPerfil: string | null
    escolaId: string | null
    escolaNome: string | null
    lastSeenAt: number
    /** Soft-logout / JWT-less reopen can resume this profile offline */
    resumeEligible: boolean
}

function asKnownUsers(value: unknown): KnownOfflineUser[] {
    if (!Array.isArray(value)) return []
    return value.filter(
        (u): u is KnownOfflineUser =>
            Boolean(u) &&
            typeof u === 'object' &&
            typeof (u as KnownOfflineUser).userId === 'string' &&
            typeof (u as KnownOfflineUser).email === 'string',
    )
}

export function displayNameFromAuthSnapshot(snapshot: CachedAuthSnapshot): string {
    if (snapshot.isEscola && snapshot.escolaProfile?.nome) return snapshot.escolaProfile.nome
    if (snapshot.isProfessor && snapshot.professorProfile?.nome_completo) {
        return snapshot.professorProfile.nome_completo
    }
    if (snapshot.isAluno && snapshot.alunoProfile?.nome_completo) {
        return snapshot.alunoProfile.nome_completo
    }
    if (snapshot.isEncarregado) {
        const primeiro = snapshot.encarregadoProfile?.alunos_associados?.[0]
        if (primeiro?.nome_encarregado) return primeiro.nome_encarregado
        return 'Encarregado'
    }
    if (snapshot.isSecretario && snapshot.secretarioProfile?.nome_completo) {
        return snapshot.secretarioProfile.nome_completo
    }
    if (snapshot.isFuncionarioMunicipal && snapshot.pessoalDirecaoMunicipalProfile?.nome) {
        return snapshot.pessoalDirecaoMunicipalProfile.nome
    }
    if (snapshot.isDirecaoMunicipal && snapshot.direcaoMunicipalProfile?.nome) {
        return snapshot.direcaoMunicipalProfile.nome
    }
    if (snapshot.isFuncionarioProvincial && snapshot.pessoalDirecaoProvincialProfile?.nome) {
        return snapshot.pessoalDirecaoProvincialProfile.nome
    }
    if (snapshot.isDirecaoProvincial && snapshot.direcaoProvincialProfile?.nome) {
        return snapshot.direcaoProvincialProfile.nome
    }
    const email = snapshot.user?.email
    if (email) return email.split('@')[0] || email
    return 'Utilizador'
}

export function knownUserFromAuthSnapshot(snapshot: CachedAuthSnapshot): KnownOfflineUser {
    const escolaId =
        snapshot.escolaProfile?.id ||
        snapshot.professorProfile?.escola_id ||
        snapshot.secretarioProfile?.escola_id ||
        snapshot.user?.profile?.escola_id ||
        snapshot.alunoProfile?.escola?.id ||
        snapshot.encarregadoProfile?.escola?.id ||
        null
    const escolaNome =
        snapshot.escolaProfile?.nome ||
        snapshot.professorProfile?.escola?.nome ||
        snapshot.secretarioProfile?.escola?.nome ||
        snapshot.alunoProfile?.escola?.nome ||
        snapshot.encarregadoProfile?.escola?.nome ||
        null

    return {
        userId: snapshot.userId,
        email: snapshot.user?.email || '',
        displayName: displayNameFromAuthSnapshot(snapshot),
        tipoPerfil: snapshot.user?.profile?.tipo_perfil ?? null,
        escolaId,
        escolaNome,
        lastSeenAt: Date.now(),
        resumeEligible: true,
    }
}

export async function listKnownOfflineUsers(): Promise<KnownOfflineUser[]> {
    try {
        return asKnownUsers(await getMeta(KNOWN_USERS_META_KEY))
    } catch {
        return []
    }
}

export async function writeKnownOfflineUser(
    user: KnownOfflineUser,
    options?: { resumeEligible?: boolean },
): Promise<void> {
    if (!user.userId) return
    try {
        const existing = await listKnownOfflineUsers()
        const next: KnownOfflineUser = {
            ...user,
            lastSeenAt: user.lastSeenAt || Date.now(),
            resumeEligible: options?.resumeEligible ?? user.resumeEligible,
        }
        const filtered = existing.filter((u) => u.userId !== user.userId)
        filtered.unshift(next)
        // Keep a small registry — one school device may rotate a few staff accounts
        await setMeta(KNOWN_USERS_META_KEY, filtered.slice(0, 8))
    } catch (err) {
        console.warn('[offline-auth] Failed to persist known user', err)
    }
}

export async function markKnownUserResumeEligible(
    userId: string,
    resumeEligible: boolean,
): Promise<void> {
    if (!userId) return
    try {
        const existing = await listKnownOfflineUsers()
        const next = existing.map((u) =>
            u.userId === userId ? { ...u, resumeEligible, lastSeenAt: Date.now() } : u,
        )
        await setMeta(KNOWN_USERS_META_KEY, next)
    } catch {
        // ignore
    }
}

export async function removeKnownOfflineUser(userId?: string): Promise<void> {
    try {
        if (!userId) {
            await setMeta(KNOWN_USERS_META_KEY, [])
            return
        }
        const existing = await listKnownOfflineUsers()
        await setMeta(
            KNOWN_USERS_META_KEY,
            existing.filter((u) => u.userId !== userId),
        )
    } catch {
        // ignore
    }
}

/**
 * Users that can appear on LoginScreen as "Continuar offline como…".
 * Requires a non-expired IndexedDB auth snapshot.
 */
export async function listResumableOfflineUsers(): Promise<KnownOfflineUser[]> {
    const known = await listKnownOfflineUsers()
    const eligible = known.filter((u) => u.resumeEligible)
    const resumable: KnownOfflineUser[] = []

    for (const user of eligible) {
        const snap = await readOfflineAuthSnapshot(user.userId)
        if (!snap) continue
        resumable.push({
            ...user,
            displayName: displayNameFromAuthSnapshot(snap) || user.displayName,
            email: snap.user?.email || user.email,
        })
    }

    return resumable.sort((a, b) => b.lastSeenAt - a.lastSeenAt)
}

export async function writeOfflineAuthSnapshot(
    snapshot: Omit<CachedAuthSnapshot, 'cachedAt'> & { cachedAt?: number },
): Promise<void> {
    if (!snapshot.userId) return
    try {
        const full: CachedAuthSnapshot = {
            ...snapshot,
            cachedAt: snapshot.cachedAt ?? Date.now(),
        }
        await offlineDb.authSnapshot.put({
            userId: full.userId,
            cachedAt: full.cachedAt,
            snapshot: full as unknown as Record<string, unknown>,
        })
        await writeKnownOfflineUser(knownUserFromAuthSnapshot(full), { resumeEligible: true })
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
 * Soft logout: keep auth snapshot + school catalog (+ outbox) for offline resume.
 * Caller still clears JWT via supabase.auth.signOut().
 */
export async function softLogoutOffline(userId?: string): Promise<void> {
    if (!userId) return
    try {
        const snap = await readOfflineAuthSnapshot(userId)
        if (snap) {
            await writeKnownOfflineUser(knownUserFromAuthSnapshot(snap), { resumeEligible: true })
        } else {
            await markKnownUserResumeEligible(userId, true)
        }
    } catch (err) {
        console.warn('[offline-auth] softLogoutOffline failed', err)
    }
}

/**
 * Full logout cleanup for shared devices: auth snapshot + outbox + entities + known user.
 */
export async function clearOfflineSession(userId?: string): Promise<void> {
    await clearOfflineAuthSnapshot(userId)
    await clearOfflineUserData(userId)
    await removeKnownOfflineUser(userId)
}
