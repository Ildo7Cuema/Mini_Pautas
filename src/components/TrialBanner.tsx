/**
 * Banner no topo: indica período de teste activo e dias restantes.
 * Também retoma o seed de dados demo se a activação ficou incompleta (só escolas).
 * CTA principal: sair do modo de teste e activar plano pago.
 */

import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import type { TipoInstituicaoAssinatura } from '../types'
import {
    getTrialDaysRemaining,
    isTrialActive,
    readTrialConfig,
    resolveIsTrialActive,
} from '../utils/trialMode'
import { seedTrialDemoData } from '../utils/seedTrialDemoData'
import { TRIAL_EXIT_PLANS_REASON, useTrialUiStore } from '../stores/trialUiStore'

interface TrialBannerProps {
    onNavigate?: (page: string) => void
}

export function TrialBanner({ onNavigate }: TrialBannerProps) {
    const {
        isEscola,
        isDirecaoMunicipal,
        isDirecaoProvincial,
        escolaProfile,
        professorProfile,
        secretarioProfile,
        direcaoMunicipalProfile,
        direcaoProvincialProfile,
        refreshProfile,
    } = useAuth()
    const openPlansModal = useTrialUiStore((s) => s.openPlansModal)
    const [seeding, setSeeding] = useState(false)
    const [seedError, setSeedError] = useState<string | null>(null)
    const [trialActive, setTrialActive] = useState(false)
    const seedAttempted = useRef(false)
    const exitedTrialRefresh = useRef(false)

    const escola =
        escolaProfile ||
        professorProfile?.escola ||
        secretarioProfile?.escola ||
        null

    const instituicao = escola || direcaoMunicipalProfile || direcaoProvincialProfile || null
    const tipoInstituicao: TipoInstituicaoAssinatura = escola
        ? 'ESCOLA'
        : direcaoProvincialProfile
          ? 'DIRECAO_PROVINCIAL'
          : direcaoMunicipalProfile
            ? 'DIRECAO_MUNICIPAL'
            : 'ESCOLA'
    const canManageTrial =
        (tipoInstituicao === 'ESCOLA' && isEscola) ||
        (tipoInstituicao === 'DIRECAO_MUNICIPAL' && isDirecaoMunicipal) ||
        (tipoInstituicao === 'DIRECAO_PROVINCIAL' && isDirecaoProvincial)

    const configuracoes = (instituicao?.configuracoes || null) as Record<string, unknown> | null
    const days = getTrialDaysRemaining(configuracoes)
    const trial = readTrialConfig(configuracoes)
    const instituicaoId = instituicao?.id
    const trialFlag = `${Boolean(trial?.ativo)}:${Boolean(trial?.usado)}:${trial?.data_fim || ''}:${Boolean(trial?.dados_purgados)}`

    useEffect(() => {
        let cancelled = false
        if (!instituicaoId || !isTrialActive(configuracoes)) {
            setTrialActive(false)
            return
        }
        void resolveIsTrialActive(instituicaoId, configuracoes, tipoInstituicao).then((active) => {
            if (cancelled) return
            setTrialActive(active)
            if (!active && !exitedTrialRefresh.current) {
                exitedTrialRefresh.current = true
                void refreshProfile()
            }
        })
        return () => {
            cancelled = true
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instituicaoId, trialFlag, tipoInstituicao, refreshProfile])

    useEffect(() => {
        // Seed demo data only for escolas
        if (!trialActive || !instituicaoId || !isEscola || tipoInstituicao !== 'ESCOLA') return
        if (seedAttempted.current) return

        seedAttempted.current = true
        let cancelled = false
        setSeeding(true)
        setSeedError(null)

        void (async () => {
            try {
                let result = await seedTrialDemoData(instituicaoId)
                if (!result.ok && !cancelled) {
                    result = await seedTrialDemoData(instituicaoId)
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
    }, [trialActive, instituicaoId, isEscola, tipoInstituicao, refreshProfile])

    const handleExitTrial = () => {
        if (canManageTrial) {
            openPlansModal(TRIAL_EXIT_PLANS_REASON)
            return
        }
        onNavigate?.('subscription')
    }

    if (!trialActive || !instituicao) return null

    const isDirecaoTrial =
        tipoInstituicao === 'DIRECAO_MUNICIPAL' || tipoInstituicao === 'DIRECAO_PROVINCIAL'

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
                                  : canManageTrial
                                    ? isDirecaoTrial
                                      ? 'Pode sair do modo de teste a qualquer momento e activar um plano pago para continuar a usar o EduGest.'
                                      : 'Pode sair do modo de teste a qualquer momento e activar um plano pago para usar o EduGest sem limites de demonstração.'
                                    : isDirecaoTrial
                                      ? 'A direcção está em modo de teste. Peça ao administrador para activar um plano pago.'
                                      : 'A escola está em modo de teste. Peça ao administrador da instituição para activar um plano pago.'}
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
                                            const result = await seedTrialDemoData(instituicaoId!)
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
                <div className="flex flex-col sm:flex-row gap-2 flex-shrink-0">
                    <button
                        type="button"
                        onClick={handleExitTrial}
                        className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold transition-colors min-h-[44px]"
                    >
                        {canManageTrial ? 'Sair do teste e activar plano' : 'Ver planos'}
                    </button>
                    {canManageTrial && onNavigate && (
                        <button
                            type="button"
                            onClick={() => onNavigate('subscription')}
                            className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-amber-400 bg-white/70 hover:bg-white text-amber-900 text-sm font-semibold transition-colors min-h-[44px]"
                        >
                            Página de subscrição
                        </button>
                    )}
                </div>
            </div>
        </div>
    )
}

/** Badge compacto para o header do menu topo — abre o fluxo de saída do teste */
export function TrialHeaderBadge() {
    const {
        isEscola,
        isDirecaoMunicipal,
        isDirecaoProvincial,
        escolaProfile,
        professorProfile,
        secretarioProfile,
        direcaoMunicipalProfile,
        direcaoProvincialProfile,
        refreshProfile,
    } = useAuth()
    const openPlansModal = useTrialUiStore((s) => s.openPlansModal)
    const [visible, setVisible] = useState(false)
    const exitedTrialRefresh = useRef(false)

    const escola =
        escolaProfile || professorProfile?.escola || secretarioProfile?.escola || null
    const instituicao = escola || direcaoMunicipalProfile || direcaoProvincialProfile || null
    const tipoInstituicao: TipoInstituicaoAssinatura = escola
        ? 'ESCOLA'
        : direcaoProvincialProfile
          ? 'DIRECAO_PROVINCIAL'
          : direcaoMunicipalProfile
            ? 'DIRECAO_MUNICIPAL'
            : 'ESCOLA'
    const canManageTrial =
        (tipoInstituicao === 'ESCOLA' && isEscola) ||
        (tipoInstituicao === 'DIRECAO_MUNICIPAL' && isDirecaoMunicipal) ||
        (tipoInstituicao === 'DIRECAO_PROVINCIAL' && isDirecaoProvincial)

    const configuracoes = (instituicao?.configuracoes || null) as Record<string, unknown> | null
    const instituicaoId = instituicao?.id
    const trial = readTrialConfig(configuracoes)
    const trialFlag = `${Boolean(trial?.ativo)}:${Boolean(trial?.usado)}:${trial?.data_fim || ''}:${Boolean(trial?.dados_purgados)}`

    useEffect(() => {
        let cancelled = false
        if (!instituicaoId || !isTrialActive(configuracoes)) {
            setVisible(false)
            return
        }
        void resolveIsTrialActive(instituicaoId, configuracoes, tipoInstituicao).then((active) => {
            if (cancelled) return
            setVisible(active)
            if (!active && !exitedTrialRefresh.current) {
                exitedTrialRefresh.current = true
                void refreshProfile()
            }
        })
        return () => {
            cancelled = true
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instituicaoId, trialFlag, tipoInstituicao, refreshProfile])

    if (!visible) return null

    const days = getTrialDaysRemaining(configuracoes)

    return (
        <button
            type="button"
            onClick={() => {
                if (canManageTrial) {
                    openPlansModal(TRIAL_EXIT_PLANS_REASON)
                }
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-[11px] font-bold uppercase tracking-wide text-amber-800 hover:bg-amber-100 transition-colors"
            title={
                canManageTrial
                    ? 'Sair do modo de teste e activar plano pago'
                    : 'Está a utilizar o sistema em modo de teste'
            }
        >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
            Teste{days > 0 ? ` · ${days}d` : ''}
        </button>
    )
}
