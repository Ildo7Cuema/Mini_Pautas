/**
 * Banner no topo: indica período de teste activo e dias restantes.
 * Também retoma o seed de dados demo se a activação ficou incompleta.
 */

import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import {
    getTrialDaysRemaining,
    isTrialActive,
    readTrialConfig,
} from '../utils/trialMode'
import { seedTrialDemoData } from '../utils/seedTrialDemoData'

interface TrialBannerProps {
    onNavigate?: (page: string) => void
}

export function TrialBanner({ onNavigate }: TrialBannerProps) {
    const { isEscola, escolaProfile, professorProfile, secretarioProfile, refreshProfile } =
        useAuth()
    const [seeding, setSeeding] = useState(false)
    const [seedError, setSeedError] = useState<string | null>(null)
    const seedAttempted = useRef(false)

    const escola =
        escolaProfile ||
        professorProfile?.escola ||
        secretarioProfile?.escola ||
        null

    const configuracoes = (escola?.configuracoes || null) as Record<string, unknown> | null
    const active = isTrialActive(configuracoes)
    const days = getTrialDaysRemaining(configuracoes)
    const trial = readTrialConfig(configuracoes)
    const escolaId = escola?.id

    useEffect(() => {
        if (!active || !escolaId || !isEscola) return
        if (seedAttempted.current) return

        // Sempre tentar: seedTrialDemoData é idempotente e completa gaps
        // (ex.: turmas criadas sem alunos após reload interrompido).
        seedAttempted.current = true
        let cancelled = false
        setSeeding(true)
        setSeedError(null)

        void (async () => {
            try {
                let result = await seedTrialDemoData(escolaId)
                if (!result.ok && !cancelled) {
                    result = await seedTrialDemoData(escolaId)
                }
                if (cancelled) return
                if (!result.ok) {
                    setSeedError(result.message)
                    seedAttempted.current = false
                    return
                }
                if (!result.skipped) {
                    await refreshProfile()
                    window.setTimeout(() => window.location.reload(), 400)
                }
            } catch (err) {
                if (!cancelled) {
                    setSeedError(err instanceof Error ? err.message : 'Falha ao preparar dados demo')
                    seedAttempted.current = false
                }
            } finally {
                if (!cancelled) setSeeding(false)
            }
        })()

        return () => {
            cancelled = true
        }
    }, [active, escolaId, isEscola, refreshProfile])

    if (!active || !escola) return null

    return (
        <div
            role="status"
            className="mb-4 rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 px-4 py-3 text-sm text-amber-950 shadow-sm"
        >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                    <span className="mt-0.5 inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                            />
                        </svg>
                    </span>
                    <div className="min-w-0">
                        <p className="font-bold tracking-tight">
                            Sistema de teste
                            {days > 0 ? (
                                <span className="font-semibold text-amber-800">
                                    {' '}
                                    — {days} dia{days === 1 ? '' : 's'} restante{days === 1 ? '' : 's'}
                                </span>
                            ) : null}
                        </p>
                        <p className="mt-0.5 text-amber-900/85 text-[13px] leading-snug">
                            {seeding
                                ? 'A preparar dados de demonstração (turmas, alunos, professores e funcionários)…'
                                : seedError
                                  ? `Não foi possível concluir os dados demo: ${seedError}`
                                  : 'Está a utilizar uma versão de demonstração com dados pré-cadastrados (sem notas). Pode cadastrar no máximo 2 alunos e 2 funcionários no total da escola, e lançar notas de até 5 alunos (todas as turmas).'}
                        </p>
                        {seedError && isEscola && (
                            <button
                                type="button"
                                className="mt-2 text-xs font-semibold text-amber-800 underline underline-offset-2"
                                onClick={() => {
                                    seedAttempted.current = false
                                    setSeedError(null)
                                    setSeeding(true)
                                    void (async () => {
                                        try {
                                            const result = await seedTrialDemoData(escolaId!)
                                            if (!result.ok) {
                                                setSeedError(result.message)
                                                return
                                            }
                                            await refreshProfile()
                                            window.location.reload()
                                        } catch (err) {
                                            setSeedError(
                                                err instanceof Error
                                                    ? err.message
                                                    : 'Falha ao preparar dados demo'
                                            )
                                        } finally {
                                            setSeeding(false)
                                        }
                                    })()
                                }}
                            >
                                Tentar novamente
                            </button>
                        )}
                    </div>
                </div>
                {onNavigate && (
                    <button
                        type="button"
                        onClick={() => onNavigate('subscription')}
                        className="flex-shrink-0 inline-flex items-center justify-center px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold transition-colors"
                    >
                        Ver planos
                    </button>
                )}
            </div>
        </div>
    )
}

/** Badge compacto para o header do menu topo */
export function TrialHeaderBadge() {
    const { escolaProfile, professorProfile, secretarioProfile } = useAuth()
    const escola =
        escolaProfile || professorProfile?.escola || secretarioProfile?.escola || null
    const configuracoes = (escola?.configuracoes || null) as Record<string, unknown> | null
    if (!isTrialActive(configuracoes)) return null

    const days = getTrialDaysRemaining(configuracoes)

    return (
        <span
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-[11px] font-bold uppercase tracking-wide text-amber-800"
            title="Está a utilizar o sistema em modo de teste"
        >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
            Teste{days > 0 ? ` · ${days}d` : ''}
        </span>
    )
}
