import { createContext, useContext, type ReactNode } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useConnectivity } from './useConnectivity'
import type { SyncEngineState, SyncLogEntry } from './types'
import type { ProbeResult } from './connectivity'

interface OfflineContextValue {
    probe: ProbeResult
    syncState: SyncEngineState | null
    history: SyncLogEntry[]
    /** Device has no network (navigator offline). */
    isDeviceOffline: boolean
    /** Prefer local paths: device offline OR API unreachable. */
    isOffline: boolean
    escolaId: string | null
    catalogStats: {
        alunos: number
        professores: number
        turmas: number
        disciplinas: number
        notas: number
        total: number
    }
    manualSync: () => Promise<SyncEngineState>
    downloadCatalog: () => Promise<SyncEngineState>
    refreshHistory: () => Promise<void>
}

const OfflineContext = createContext<OfflineContextValue | null>(null)

function resolveEscolaId(auth: ReturnType<typeof useAuth>): string | null {
    if (auth.escolaProfile?.id) return auth.escolaProfile.id
    if (auth.professorProfile?.escola_id) return auth.professorProfile.escola_id
    if (auth.secretarioProfile?.escola_id) return auth.secretarioProfile.escola_id
    if (auth.user?.escola?.id) return auth.user.escola.id
    if (auth.user?.professor?.escola_id) return auth.user.professor.escola_id
    if (auth.user?.secretario?.escola_id) return auth.user.secretario.escola_id
    if (auth.user?.profile?.escola_id) return auth.user.profile.escola_id
    if (auth.user?.aluno?.escola?.id) return auth.user.aluno.escola.id
    if (auth.user?.encarregado?.escola?.id) return auth.user.encarregado.escola.id
    return null
}

export function OfflineProvider({ children }: { children: ReactNode }) {
    const auth = useAuth()
    const escolaId = resolveEscolaId(auth)
    // Soft-logout resume has profile but no JWT — never auto-pull (would wipe IndexedDB via empty RLS results)
    const value = useConnectivity({
        escolaId,
        suspendRemoteSync: Boolean(auth.isOfflineResume),
    })
    return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>
}

export function useOffline(): OfflineContextValue {
    const ctx = useContext(OfflineContext)
    if (!ctx) {
        throw new Error('useOffline must be used within OfflineProvider')
    }
    return ctx
}

/** Safe variant for components that may render outside provider (e.g. public pages). */
export function useOfflineOptional(): OfflineContextValue | null {
    return useContext(OfflineContext)
}
