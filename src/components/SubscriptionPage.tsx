/**
 * @component SubscriptionPage
 * @description Modern mobile-first subscription page for schools with manual payment flow
 * @updated 2025-12-29 - Added WhatsApp-based manual subscription workflow
 */

import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabaseClient'
import {
    checkLicenseStatusForInstitution,
    fetchTransactions,
    fetchPrices,
    updatePrice,
    getSuperAdminContact,
    getDadosBancarios,
    requestManualSubscription,
    requestManualSubscriptionForInstitution,
    createOnlinePayment,
    isOnlinePaymentEnabled,
    generateWhatsAppLink,
    getTransactionStatusLabel,
    resolvePricesForInstitution,
    segmentoPrecificacaoFromConfig,
    PLANO_ASSINATURA_LABELS,
    type SuperAdminContact,
    type DadosBancarios
} from '../utils/license'
import { isTrialActive, isTrialLicenseValor } from '../utils/trialMode'
import { TRIAL_EXIT_PLANS_REASON, useTrialUiStore } from '../stores/trialUiStore'
import { PriceEditModal } from './PriceEditModal'
import { PaymentIframeModal } from './PaymentIframeModal'
import type { LicenseStatus, TransacaoPagamento, PrecoLicenca, PlanoLicenca, PlanoAssinaturaResolvido, TipoInstituicaoAssinatura } from '../types'
import { generateLicenseReceiptPDF, ensureLicenseFrMeta, SOFTWARE_HOUSE } from '../utils/licenseReceiptGenerator'

export const SubscriptionPage: React.FC = () => {
    const {
        escolaProfile,
        direcaoMunicipalProfile,
        direcaoProvincialProfile,
        isEscola,
        isDirecaoMunicipal,
        isDirecaoProvincial,
        profile,
    } = useAuth()
    const openPlansModal = useTrialUiStore((s) => s.openPlansModal)
    const isSuperAdmin = profile?.tipo_perfil === 'SUPERADMIN'

    // Resolve the active institution type + ids
    const tipoInstituicao: TipoInstituicaoAssinatura = isDirecaoProvincial
        ? 'DIRECAO_PROVINCIAL'
        : isDirecaoMunicipal
            ? 'DIRECAO_MUNICIPAL'
            : 'ESCOLA'

    const instituicaoId = isEscola
        ? escolaProfile?.id
        : isDirecaoMunicipal
            ? direcaoMunicipalProfile?.id
            : isDirecaoProvincial
                ? direcaoProvincialProfile?.id
                : undefined

    const instituicaoNome = isEscola
        ? escolaProfile?.nome || ''
        : isDirecaoMunicipal
            ? direcaoMunicipalProfile?.nome || ''
            : isDirecaoProvincial
                ? direcaoProvincialProfile?.nome || ''
                : ''

    const instituicaoCodigo = isEscola ? (escolaProfile?.codigo_escola || '') : ''

    const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null)
    const [transactions, setTransactions] = useState<TransacaoPagamento[]>([])
    const [prices, setPrices] = useState<PrecoLicenca[]>([])
    const [resolvedPrices, setResolvedPrices] = useState<PlanoAssinaturaResolvido[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [onlineEnabled, setOnlineEnabled] = useState(false)

    // Manual subscription flow
    const [superAdminContact, setSuperAdminContact] = useState<SuperAdminContact | null>(null)
    const [dadosBancarios, setDadosBancarios] = useState<DadosBancarios | null>(null)

    // Payment modal
    const [showPaymentModal, setShowPaymentModal] = useState(false)
    const [selectedPlano, setSelectedPlano] = useState<PlanoLicenca>('anual')
    const [processing, setProcessing] = useState(false)
    const [subscriptionResult, setSubscriptionResult] = useState<{
        success: boolean
        reference?: string
        whatsappLink?: string
        payment_url?: string
        message?: string
    } | null>(null)
    const [iframePaymentUrl, setIframePaymentUrl] = useState<string | null>(null)

    // Price editing (SUPERADMIN only)
    const [showEditModal, setShowEditModal] = useState(false)
    const [editingPrice, setEditingPrice] = useState<PrecoLicenca | null>(null)
    const [printingFrId, setPrintingFrId] = useState<string | null>(null)

    // Legacy compat aliases
    const escolaId = escolaProfile?.id
    const escolaCodigo = escolaProfile?.codigo_escola || ''
    const escolaNome = escolaProfile?.nome || ''

    // Check for pending/confirmed subscription payment
    const subscriptionTransactions = transactions.filter(t =>
        t.provider === 'manual' ||
        t.metadata?.tipo === 'manual_subscription_request' ||
        t.metadata?.public_payment
    )

    const pendingTransaction = subscriptionTransactions.find(t => t.estado === 'pendente')

    const confirmedTransaction = !pendingTransaction
        ? subscriptionTransactions.find(t => t.estado === 'sucesso')
        : undefined

    useEffect(() => {
        loadData()
    }, [instituicaoId])

    useEffect(() => {
        if (!instituicaoId) return

        // Listen for transaction changes for this institution
        const filterCol = isEscola ? 'escola_id' : 'instituicao_id'
        const channel = supabase
            .channel(`subscription-payments-${instituicaoId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'transacoes_pagamento',
                    filter: `${filterCol}=eq.${instituicaoId}`
                },
                () => {
                    loadData()
                }
            )
            .subscribe()

        return () => {
            supabase.removeChannel(channel)
        }
    }, [instituicaoId, isEscola])

    const loadData = async () => {
        try {
            setLoading(true)
            setError(null)

            const segmentoCatalogo = isEscola
                ? segmentoPrecificacaoFromConfig(
                      (escolaProfile?.configuracoes as Record<string, unknown> | null) || null
                  )
                : 'MED'

            const [statusData, transData, pricesData, contactData, bankData, resolvedData, onlineFlag] = await Promise.all([
                instituicaoId
                    ? checkLicenseStatusForInstitution(tipoInstituicao, instituicaoId)
                    : Promise.resolve(null),
                instituicaoId
                    ? fetchTransactions(isEscola ? instituicaoId : undefined, {
                          tipo_instituicao: tipoInstituicao,
                          instituicao_id: instituicaoId,
                      })
                    : Promise.resolve([]),
                fetchPrices(segmentoCatalogo),
                getSuperAdminContact(),
                getDadosBancarios(),
                instituicaoId ? resolvePricesForInstitution(tipoInstituicao, instituicaoId) : Promise.resolve([]),
                isOnlinePaymentEnabled(),
            ])

            if (statusData) setLicenseStatus(statusData)
            setTransactions(
                isEscola
                    ? transData
                    : transData.filter(
                          (t) =>
                              t.instituicao_id === instituicaoId ||
                              t.metadata?.instituicao_id === instituicaoId ||
                              t.metadata?.tipo_instituicao === tipoInstituicao,
                      ),
            )
            setPrices(pricesData)
            setResolvedPrices(resolvedData.length > 0 ? resolvedData : pricesData.map(p => ({
                plano: p.plano,
                valor: p.valor,
                desconto_percentual: p.desconto_percentual,
                descricao: p.descricao,
                origem: 'global' as const,
                global_price_id: p.id,
            })))
            setSuperAdminContact(contactData)
            setDadosBancarios(bankData)
            setOnlineEnabled(onlineFlag)
        } catch (err) {
            console.error('Error loading subscription data:', err)
            setError('Erro ao carregar dados da subscrição')
        } finally {
            setLoading(false)
        }
    }

    const handleManualSubscription = async () => {
        if (!instituicaoId) return

        try {
            setProcessing(true)
            setSubscriptionResult(null)

            let result: { success: boolean; reference: string; transaction_id?: string; error?: string }

            if (isEscola && escolaId && escolaCodigo) {
                // Keep original escola flow for backward compat
                result = await requestManualSubscription(escolaId, escolaCodigo, selectedPlano)
            } else {
                result = await requestManualSubscriptionForInstitution(
                    tipoInstituicao,
                    instituicaoId,
                    selectedPlano,
                    instituicaoCodigo || undefined
                )
            }

            if (result.success && superAdminContact) {
                const whatsappLink = generateWhatsAppLink(
                    superAdminContact.numero,
                    instituicaoNome,
                    instituicaoCodigo || instituicaoId,
                    selectedPlano,
                    result.reference
                )

                setSubscriptionResult({
                    success: true,
                    reference: result.reference,
                    whatsappLink,
                    message: 'Solicitação criada! Envie o comprovativo pelo WhatsApp.'
                })
            } else if (result.success) {
                setSubscriptionResult({
                    success: true,
                    reference: result.reference,
                    message: 'Solicitação criada com sucesso! Aguarde confirmação.'
                })
            } else {
                setSubscriptionResult({
                    success: false,
                    message: result.error || 'Erro ao criar solicitação'
                })
            }
        } catch (err) {
            setSubscriptionResult({
                success: false,
                message: 'Erro ao processar solicitação. Tente novamente.'
            })
        } finally {
            setProcessing(false)
        }
    }

    const handlePrintLicenseFr = async (trans: TransacaoPagamento) => {
        if (trans.estado !== 'sucesso') return
        try {
            setPrintingFrId(trans.id)
            const nifAdquirente = (escolaProfile?.configuracoes as { nif?: string } | undefined)?.nif
            const fr = ensureLicenseFrMeta(trans, {
                nifAdquirente,
                plano: (trans.metadata as { plano?: string } | undefined)?.plano,
            })

            // Persistir metadados fiscais na transação (idempotente)
            const nextMeta = {
                ...(trans.metadata || {}),
                agt_fr: fr,
                plano: fr.plano || (trans.metadata as { plano?: string } | undefined)?.plano,
            }
            await supabase
                .from('transacoes_pagamento')
                .update({ metadata: nextMeta })
                .eq('id', trans.id)

            await generateLicenseReceiptPDF(
                { ...trans, metadata: nextMeta },
                {
                    escola: escolaProfile || null,
                    nifAdquirente,
                    plano: fr.plano,
                }
            )
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : 'Erro ao gerar Factura-Recibo'
            setError(msg)
        } finally {
            setPrintingFrId(null)
        }
    }

    const handleOnlinePayment = async () => {
        if (!instituicaoId) return

        try {
            setProcessing(true)
            setSubscriptionResult(null)

            const result = await createOnlinePayment({
                tipo_instituicao: tipoInstituicao,
                instituicao_id: instituicaoId,
                plano: selectedPlano,
            })

            if (result.success && result.payment_url) {
                if (result.modo_integracao === 'webframe') {
                    setIframePaymentUrl(result.payment_url)
                    setSubscriptionResult({
                        success: true,
                        payment_url: result.payment_url,
                        message: 'Conclua o pagamento no Webframe do gateway.'
                    })
                } else {
                    setSubscriptionResult({
                        success: true,
                        payment_url: result.payment_url,
                        message: 'Redirecionando para o gateway de pagamento...'
                    })
                    window.location.href = result.payment_url
                }
            } else {
                setSubscriptionResult({
                    success: false,
                    message: result.error || 'Erro ao criar pagamento online'
                })
            }
        } catch (err) {
            setSubscriptionResult({
                success: false,
                message: 'Erro ao processar pagamento. Tente novamente.'
            })
        } finally {
            setProcessing(false)
        }
    }

    const formatCurrency = (value: number) => {
        return new Intl.NumberFormat('pt-AO', {
            style: 'currency',
            currency: 'AOA'
        }).format(value)
    }

    const formatDate = (dateStr: string) => {
        return new Date(dateStr).toLocaleDateString('pt-AO', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        })
    }

    const getSelectedPrice = () => {
        return resolvedPrices.find(p => p.plano === selectedPlano)
            || prices.find(p => p.plano === selectedPlano)
    }

    const plansForDisplay = resolvedPrices.length > 0 ? resolvedPrices : prices

    const getDaysProgress = () => {
        if (!licenseStatus?.licenca) return 0
        const totalDays = licenseStatus.plano === 'trimestral' ? 90 : licenseStatus.plano === 'semestral' ? 180 : 365
        const remaining = licenseStatus.dias_restantes
        return Math.max(0, Math.min(100, ((totalDays - remaining) / totalDays) * 100))
    }

    const inTrialMode =
        isEscola &&
        (isTrialActive(
            (escolaProfile?.configuracoes as Record<string, unknown> | null) || null,
        ) ||
            isTrialLicenseValor(licenseStatus?.licenca?.valor))

    // Check if can request new subscription
    const canRequestSubscription = () => {
        // Has pending transaction
        if (pendingTransaction) return false
        // Em modo de teste pode sempre activar plano pago
        if (inTrialMode) return true
        // Has active paid license with more than 30 days remaining
        if (licenseStatus?.valid && licenseStatus.dias_restantes > 30) return false
        return true
    }

    const getSubscriptionBlockReason = () => {
        if (pendingTransaction) {
            return 'Você já tem uma solicitação pendente de aprovação'
        }
        if (!inTrialMode && licenseStatus?.valid && licenseStatus.dias_restantes > 30) {
            return `Sua licença está activa e expira em ${licenseStatus.dias_restantes} dias`
        }
        return ''
    }

    const getStatusConfig = () => {
        if (inTrialMode) {
            return {
                color: 'amber',
                icon: '⏱️',
                text: 'Modo de teste',
                bg: 'bg-gradient-to-br from-amber-50 to-orange-50',
                border: 'border-amber-300',
            }
        }
        if (!licenseStatus?.licenca) {
            return { color: 'gray', icon: '📋', text: 'Sem Licença', bg: 'bg-gray-50', border: 'border-gray-200' }
        }
        if (licenseStatus.valid && licenseStatus.dias_restantes > 30) {
            return { color: 'green', icon: '✅', text: 'Activa', bg: 'bg-gradient-to-br from-green-50 to-emerald-50', border: 'border-green-200' }
        }
        if (licenseStatus.valid && licenseStatus.dias_restantes <= 30) {
            return { color: 'yellow', icon: '⚠️', text: 'A Expirar', bg: 'bg-gradient-to-br from-yellow-50 to-amber-50', border: 'border-yellow-300' }
        }
        if (licenseStatus.estado === 'suspensa') {
            return { color: 'orange', icon: '🚫', text: 'Suspensa', bg: 'bg-gradient-to-br from-orange-50 to-amber-50', border: 'border-orange-300' }
        }
        return { color: 'red', icon: '❌', text: 'Expirada', bg: 'bg-gradient-to-br from-red-50 to-rose-50', border: 'border-red-300' }
    }

    const primaryCtaLabel = () => {
        if (pendingTransaction) return '⏳ Aguardando Confirmação'
        if (inTrialMode) return '🚀 Sair do teste e activar plano pago'
        if (!licenseStatus?.valid) return '🔄 Renovar Licença'
        if ((licenseStatus?.dias_restantes ?? 0) <= 30) return '⏰ Renovar Agora'
        return '✓ Licença Activa'
    }

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <div className="text-center">
                    <div className="w-16 h-16 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin mx-auto"></div>
                    <p className="mt-4 text-neutral-600">A carregar subscrição...</p>
                </div>
            </div>
        )
    }

    const statusConfig = getStatusConfig()

    return (
        <div className="min-h-screen bg-neutral-50 pb-24 md:pb-8">
            {/* Header */}
            <div className="bg-gradient-to-r from-primary-600 to-primary-700 text-white px-4 py-6 md:px-8">
                <h1 className="text-2xl md:text-3xl font-bold">Minha Subscrição</h1>
                <p className="text-primary-100 mt-1 text-sm md:text-base">Gerir a licença de uso do EduGest Angola</p>
            </div>

            <div className="px-4 md:px-8 -mt-4 space-y-6">
                {error && (
                    <div className="bg-red-50 border border-red-200 rounded-xl p-4 animate-fade-in">
                        <p className="text-red-800 text-sm">{error}</p>
                    </div>
                )}

                {inTrialMode && (
                    <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-300 rounded-2xl p-5 shadow-sm animate-slide-up">
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                            <div className="min-w-0">
                                <p className="text-xs uppercase tracking-wider text-amber-700 font-semibold">
                                    Período de teste activo
                                </p>
                                <h2 className="text-lg md:text-xl font-bold text-amber-950 mt-1">
                                    Saia do modo de teste e active o plano pago
                                </h2>
                                <p className="text-sm text-amber-900/85 mt-1 leading-snug">
                                    Escolha um plano (trimestral, semestral ou anual), efectue o pagamento
                                    e o sistema deixa automaticamente o modo de demonstração.
                                </p>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-2 flex-shrink-0">
                                <button
                                    type="button"
                                    onClick={() => openPlansModal(TRIAL_EXIT_PLANS_REASON)}
                                    disabled={!canRequestSubscription()}
                                    className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold transition-colors disabled:opacity-50 min-h-[44px]"
                                >
                                    Escolher plano agora
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowPaymentModal(true)}
                                    disabled={!canRequestSubscription()}
                                    className="px-4 py-2.5 rounded-xl border border-amber-400 bg-white text-amber-900 text-sm font-semibold transition-colors disabled:opacity-50 min-h-[44px]"
                                >
                                    Ver opções de pagamento
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Pending Transaction Alert */}
                {pendingTransaction && (
                    <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-5 animate-slide-up">
                        <div className="flex items-start gap-3">
                            <div className="w-12 h-12 bg-amber-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                <span className="text-2xl">⏳</span>
                            </div>
                            <div className="flex-1">
                                <h3 className="font-bold text-amber-800">Aguardando Confirmação</h3>
                                <p className="text-sm text-amber-700 mt-1">
                                    O seu pagamento foi registado e está a aguardar confirmação pelo administrador.
                                </p>
                                <div className="mt-3 p-3 bg-white rounded-lg border border-amber-200">
                                    <p className="text-xs text-neutral-500">Referência</p>
                                    <p className="font-mono font-bold text-neutral-800">{pendingTransaction.metadata?.reference}</p>
                                </div>
                                {superAdminContact && (
                                    <a
                                        href={generateWhatsAppLink(
                                            superAdminContact.numero,
                                            instituicaoNome || escolaNome,
                                            instituicaoCodigo || escolaCodigo,
                                            pendingTransaction.metadata?.plano || 'N/A',
                                            pendingTransaction.metadata?.reference || ''
                                        )}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 bg-green-500 hover:bg-green-600 text-white rounded-xl font-semibold transition-colors"
                                    >
                                        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                                        </svg>
                                        Enviar Comprovativo
                                    </a>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* Confirmed Payment Alert */}
                {confirmedTransaction && (
                    <div className="bg-green-50 border-2 border-green-300 rounded-2xl p-5 animate-slide-up">
                        <div className="flex items-start gap-3">
                            <div className="w-12 h-12 bg-green-100 rounded-xl flex items-center justify-center flex-shrink-0">
                                <span className="text-2xl">✅</span>
                            </div>
                            <div className="flex-1">
                                <h3 className="font-bold text-green-800">Pagamento Confirmado</h3>
                                <p className="text-sm text-green-700 mt-1">
                                    O administrador confirmou o seu pagamento. A licença foi activada com sucesso.
                                </p>
                                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="p-3 bg-white rounded-lg border border-green-200">
                                        <p className="text-xs text-neutral-500">Referência</p>
                                        <p className="font-mono font-bold text-neutral-800">
                                            {confirmedTransaction.metadata?.reference || confirmedTransaction.provider_transaction_id || '-'}
                                        </p>
                                    </div>
                                    <div className="p-3 bg-white rounded-lg border border-green-200">
                                        <p className="text-xs text-neutral-500">Confirmado em</p>
                                        <p className="font-semibold text-neutral-800">
                                            {confirmedTransaction.metadata?.aprovado_em
                                                ? formatDate(confirmedTransaction.metadata.aprovado_em)
                                                : formatDate(confirmedTransaction.updated_at)}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* License Status Hero Card */}
                <div className={`rounded-2xl shadow-lg overflow-hidden ${statusConfig.bg} border-2 ${statusConfig.border} animate-slide-up`}>
                    <div className="p-5 md:p-6">
                        {licenseStatus?.licenca ? (
                            <>
                                <div className="flex items-start justify-between mb-4">
                                    <div>
                                        <span className="text-xs uppercase tracking-wider text-neutral-500 font-medium">Estado da Licença</span>
                                        <div className="flex items-center gap-2 mt-1">
                                            <span className="text-2xl">{statusConfig.icon}</span>
                                            <span className={`text-xl font-bold text-${statusConfig.color}-700`}>
                                                {statusConfig.text}
                                            </span>
                                        </div>
                                    </div>
                                    <div className={`px-4 py-2 rounded-full bg-${statusConfig.color}-100 border border-${statusConfig.color}-200`}>
                                        <span className={`text-lg font-bold text-${statusConfig.color}-700 capitalize`}>
                                            {inTrialMode ? 'Teste' : licenseStatus.plano}
                                        </span>
                                    </div>
                                </div>

                                {/* Progress Bar */}
                                <div className="mb-4">
                                    <div className="flex justify-between text-xs text-neutral-500 mb-1">
                                        <span>{inTrialMode ? 'Tempo do período de teste' : 'Progresso do plano'}</span>
                                        <span>{licenseStatus.dias_restantes} dias restantes</span>
                                    </div>
                                    <div className="h-2 bg-white rounded-full overflow-hidden shadow-inner">
                                        <div
                                            className={`h-full bg-gradient-to-r from-${statusConfig.color}-400 to-${statusConfig.color}-600 transition-all duration-500`}
                                            style={{ width: `${inTrialMode ? Math.max(5, 100 - (licenseStatus.dias_restantes / 5) * 100) : getDaysProgress()}%` }}
                                        />
                                    </div>
                                </div>

                                {/* Dates */}
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="bg-white/60 rounded-xl p-3">
                                        <p className="text-xs text-neutral-500">Início</p>
                                        <p className="text-sm font-semibold text-neutral-800">
                                            {licenseStatus.licenca.data_inicio ? formatDate(licenseStatus.licenca.data_inicio) : 'N/A'}
                                        </p>
                                    </div>
                                    <div className="bg-white/60 rounded-xl p-3">
                                        <p className="text-xs text-neutral-500">{inTrialMode ? 'Fim do teste' : 'Expira em'}</p>
                                        <p className="text-sm font-semibold text-neutral-800">
                                            {licenseStatus.data_fim ? formatDate(licenseStatus.data_fim) : 'N/A'}
                                        </p>
                                    </div>
                                </div>

                                {/* Renewal / trial Alert */}
                                {inTrialMode ? (
                                    <div className="mt-4 p-3 bg-amber-100 border border-amber-300 rounded-xl">
                                        <p className="text-amber-900 text-sm font-medium">
                                            Active um plano pago para sair do modo de teste e remover os limites de demonstração.
                                        </p>
                                    </div>
                                ) : licenseStatus.valid && licenseStatus.dias_restantes <= 30 ? (
                                    <div className="mt-4 p-3 bg-yellow-100 border border-yellow-300 rounded-xl animate-pulse-soft">
                                        <p className="text-yellow-800 text-sm font-medium">
                                            ⚠️ Renove agora para evitar interrupções no serviço!
                                        </p>
                                    </div>
                                ) : null}

                                {/* CTA Button */}
                                <button
                                    onClick={() => {
                                        if (inTrialMode) {
                                            openPlansModal(TRIAL_EXIT_PLANS_REASON)
                                            return
                                        }
                                        setShowPaymentModal(true)
                                    }}
                                    disabled={!canRequestSubscription()}
                                    className={`mt-4 w-full py-3 rounded-xl font-semibold text-white transition-all touch-feedback disabled:opacity-50 disabled:cursor-not-allowed ${
                                        inTrialMode
                                            ? 'bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700'
                                            : !licenseStatus.valid
                                              ? 'bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700'
                                              : licenseStatus.dias_restantes <= 30
                                                ? 'bg-gradient-to-r from-yellow-500 to-amber-600 hover:from-yellow-600 hover:to-amber-700'
                                                : 'bg-gradient-to-r from-primary-500 to-primary-600 hover:from-primary-600 hover:to-primary-700'
                                    }`}
                                >
                                    {primaryCtaLabel()}
                                </button>
                                {!canRequestSubscription() && !pendingTransaction && (
                                    <p className="mt-2 text-sm text-green-700 text-center">
                                        ℹ️ {getSubscriptionBlockReason()}
                                    </p>
                                )}
                            </>
                        ) : (
                            <div className="text-center py-6">
                                <div className="w-20 h-20 mx-auto mb-4 bg-gradient-to-br from-primary-100 to-primary-200 rounded-full flex items-center justify-center">
                                    <span className="text-4xl">📋</span>
                                </div>
                                <h3 className="text-xl font-bold text-neutral-800 mb-2">Sem Licença Activa</h3>
                                <p className="text-neutral-600 mb-4">
                                    Adquira uma licença para desbloquear todas as funcionalidades.
                                </p>
                                <button
                                    onClick={() => setShowPaymentModal(true)}
                                    disabled={!canRequestSubscription()}
                                    className="w-full py-3 bg-gradient-to-r from-primary-500 to-primary-600 text-white rounded-xl font-semibold touch-feedback hover:from-primary-600 hover:to-primary-700 disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {pendingTransaction ? '⏳ Aguardando Confirmação' : '✨ Adquirir Licença'}
                                </button>
                                {!canRequestSubscription() && !pendingTransaction && (
                                    <p className="mt-2 text-sm text-neutral-600 text-center">
                                        ℹ️ {getSubscriptionBlockReason()}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* Manual Payment Instructions */}
                <div className="bg-white rounded-2xl p-5 shadow-sm border border-neutral-100 animate-slide-up" style={{ animationDelay: '50ms' }}>
                    <div className="flex items-center gap-3 mb-4">
                        <div className="w-10 h-10 bg-green-100 rounded-xl flex items-center justify-center">
                            <span className="text-xl">📱</span>
                        </div>
                        <div>
                            <h3 className="font-bold text-neutral-800">Como Subscrever</h3>
                            <p className="text-xs text-neutral-500">Pagamento por transferência bancária</p>
                        </div>
                    </div>

                    <div className="space-y-3">
                        <div className="flex gap-3">
                            <div className="w-6 h-6 bg-primary-100 text-primary-700 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">1</div>
                            <p className="text-sm text-neutral-600">Seleccione o plano desejado e clique em "Solicitar Assinatura"</p>
                        </div>
                        <div className="flex gap-3">
                            <div className="w-6 h-6 bg-primary-100 text-primary-700 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">2</div>
                            <p className="text-sm text-neutral-600">Efectue a transferência bancária com os dados fornecidos</p>
                        </div>
                        <div className="flex gap-3">
                            <div className="w-6 h-6 bg-primary-100 text-primary-700 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">3</div>
                            <p className="text-sm text-neutral-600">Envie o comprovativo pelo WhatsApp com a referência</p>
                        </div>
                        <div className="flex gap-3">
                            <div className="w-6 h-6 bg-green-100 text-green-700 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">✓</div>
                            <p className="text-sm text-neutral-600">Aguarde a confirmação e sua licença será activada!</p>
                        </div>
                    </div>

                    {/* Bank Details */}
                    {dadosBancarios && (
                        <div className="mt-5 p-4 bg-neutral-50 rounded-xl border border-neutral-200">
                            <h4 className="font-semibold text-neutral-800 mb-3 flex items-center gap-2 text-sm md:text-base">
                                <span>🏦</span> Dados para Transferência
                            </h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                                <div>
                                    <p className="text-neutral-500 text-xs mb-1">Banco</p>
                                    <p className="font-medium text-neutral-800 break-words">{dadosBancarios.banco}</p>
                                </div>
                                <div>
                                    <p className="text-neutral-500 text-xs mb-1">Titular</p>
                                    <p className="font-medium text-neutral-800 break-words">{dadosBancarios.titular}</p>
                                </div>
                                <div>
                                    <p className="text-neutral-500 text-xs mb-1">Conta</p>
                                    <p className="font-mono font-medium text-neutral-800 break-all">{dadosBancarios.conta}</p>
                                </div>
                                <div>
                                    <p className="text-neutral-500 text-xs mb-1">IBAN</p>
                                    <p className="font-mono font-medium text-neutral-800 text-xs break-all">{dadosBancarios.iban}</p>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* WhatsApp Contact */}
                    {superAdminContact && (
                        <div className="mt-4 p-4 bg-green-50 rounded-xl border border-green-200">
                            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                                <div className="flex-1 min-w-0">
                                    <h4 className="font-semibold text-green-800 flex items-center gap-2 text-sm md:text-base mb-2">
                                        <svg className="w-5 h-5 flex-shrink-0" fill="currentColor" viewBox="0 0 24 24">
                                            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                                        </svg>
                                        <span className="truncate">{superAdminContact.nome}</span>
                                    </h4>
                                    <p className="text-green-700 font-mono text-sm break-all">{superAdminContact.numero}</p>
                                </div>
                                <a
                                    href={`https://wa.me/${superAdminContact.numero.replace(/[^\d+]/g, '')}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-full md:w-auto px-4 py-2.5 bg-green-500 hover:bg-green-600 text-white rounded-lg font-medium text-sm transition-colors text-center flex-shrink-0"
                                >
                                    Contactar
                                </a>
                            </div>
                        </div>
                    )}
                </div>

                {/* Plan Comparison Cards */}
                <div className="animate-slide-up" style={{ animationDelay: '100ms' }}>
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-lg font-bold text-neutral-800">Planos Disponíveis</h2>
                        {isSuperAdmin && (
                            <span className="text-xs text-neutral-500 bg-neutral-100 px-2 py-1 rounded-lg">
                                ✏️ Editar
                            </span>
                        )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {plansForDisplay.map((price, index) => (
                            <div
                                key={price.plano}
                                onClick={() => setSelectedPlano(price.plano)}
                                className={`relative rounded-2xl p-5 cursor-pointer transition-all duration-300 touch-feedback ${selectedPlano === price.plano
                                    ? 'bg-gradient-to-br from-primary-50 to-blue-50 border-2 border-primary-400 shadow-lg scale-[1.02]'
                                    : 'bg-white border-2 border-neutral-200 hover:border-primary-200 hover:shadow-md'
                                    }`}
                                style={{ animationDelay: `${index * 50}ms` }}
                            >
                                {/* Popular Badge */}
                                {price.plano === 'anual' && (
                                    <div className="absolute -top-2 left-1/2 transform -translate-x-1/2">
                                        <span className="px-3 py-1 bg-gradient-to-r from-amber-400 to-orange-500 text-white text-xs font-bold rounded-full shadow-md">
                                            ⭐ POPULAR
                                        </span>
                                    </div>
                                )}

                                {/* SUPERADMIN Edit Button (preço global) */}
                                {isSuperAdmin && (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            const global = prices.find(p => p.plano === price.plano)
                                            if (global) {
                                                setEditingPrice(global)
                                                setShowEditModal(true)
                                            }
                                        }}
                                        className="absolute top-3 right-3 p-2 text-neutral-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
                                        title="Editar preço global"
                                    >
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                        </svg>
                                    </button>
                                )}

                                {/* Selected Indicator */}
                                {selectedPlano === price.plano && !isSuperAdmin && (
                                    <div className="absolute top-3 right-3">
                                        <div className="w-6 h-6 bg-primary-500 rounded-full flex items-center justify-center">
                                            <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                                                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                                            </svg>
                                        </div>
                                    </div>
                                )}

                                <h3 className="text-lg font-bold text-neutral-800 mt-2">
                                    {PLANO_ASSINATURA_LABELS[price.plano] || price.plano}
                                </h3>
                                <p className="text-3xl font-extrabold text-primary-600 mt-2">
                                    {formatCurrency(price.valor)}
                                </p>

                                {'origem' in price && price.origem === 'instituicao' && (
                                    <span className="inline-block mt-2 px-2 py-0.5 bg-violet-100 text-violet-700 text-[10px] font-bold rounded-full uppercase">
                                        Preço da escola
                                    </span>
                                )}

                                {price.desconto_percentual > 0 && (
                                    <span className="inline-block mt-2 px-2 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-full">
                                        💰 {price.desconto_percentual}% desconto
                                    </span>
                                )}

                                <p className="text-sm text-neutral-500 mt-3">{price.descricao}</p>

                                <div className="mt-4 pt-4 border-t border-neutral-100">
                                    <ul className="space-y-2 text-sm text-neutral-600">
                                        <li className="flex items-center gap-2">
                                            <span className="text-green-500">✓</span> Acesso completo
                                        </li>
                                        <li className="flex items-center gap-2">
                                            <span className="text-green-500">✓</span> Suporte prioritário
                                        </li>
                                        <li className="flex items-center gap-2">
                                            <span className="text-green-500">✓</span> Actualizações gratuitas
                                        </li>
                                    </ul>
                                </div>
                            </div>
                        ))}
                    </div>

                    <button
                        onClick={() => {
                            if (inTrialMode) {
                                openPlansModal(TRIAL_EXIT_PLANS_REASON)
                                return
                            }
                            setShowPaymentModal(true)
                        }}
                        disabled={!canRequestSubscription()}
                        className={`mt-4 w-full md:w-auto px-8 py-3 text-white rounded-xl font-semibold touch-feedback transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                            inTrialMode
                                ? 'bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700'
                                : 'bg-gradient-to-r from-primary-500 to-primary-600 hover:from-primary-600 hover:to-primary-700'
                        }`}
                    >
                        {pendingTransaction
                            ? '⏳ Solicitação Pendente'
                            : inTrialMode
                                ? '🚀 Activar plano pago e sair do teste'
                                : licenseStatus?.valid
                                    ? '📋 Renovar com este plano'
                                    : '✨ Solicitar Assinatura'}
                    </button>
                </div>

                {/* Transaction History */}
                <div className="animate-slide-up" style={{ animationDelay: '200ms' }}>
                    <h2 className="text-lg font-bold text-neutral-800 mb-4">Histórico de Pagamentos</h2>

                    {transactions.length > 0 ? (
                        <>
                            {/* Mobile Cards */}
                            <div className="md:hidden space-y-3">
                                {transactions.map((trans) => (
                                    <div key={trans.id} className="bg-white rounded-xl p-4 shadow-sm border border-neutral-100">
                                        <div className="flex justify-between items-start mb-3">
                                            <div>
                                                <p className="text-sm text-neutral-500">{formatDate(trans.created_at)}</p>
                                                <p className="text-lg font-bold text-neutral-800">{formatCurrency(trans.valor)}</p>
                                            </div>
                                            <TransactionStatusBadge estado={trans.estado} />
                                        </div>
                                        <div className="flex justify-between items-center text-sm text-neutral-500 pt-3 border-t border-neutral-100 gap-2">
                                            <span className="capitalize">{trans.metodo_pagamento || trans.provider}</span>
                                            <span className="font-mono text-xs truncate">{trans.metadata?.agt_fr?.numero_documento || trans.metadata?.reference || trans.provider_transaction_id || '-'}</span>
                                        </div>
                                        {trans.estado === 'sucesso' && (
                                            <button
                                                type="button"
                                                onClick={() => handlePrintLicenseFr(trans)}
                                                disabled={printingFrId === trans.id}
                                                className="mt-3 w-full px-3 py-2 text-sm font-medium rounded-lg bg-primary-50 text-primary-700 hover:bg-primary-100 disabled:opacity-50"
                                            >
                                                {printingFrId === trans.id ? 'A gerar…' : 'Imprimir Factura-Recibo (FR)'}
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {/* Desktop Table */}
                            <div className="hidden md:block bg-white rounded-xl shadow-sm border border-neutral-100 overflow-hidden">
                                <table className="min-w-full">
                                    <thead className="bg-neutral-50">
                                        <tr>
                                            <th className="px-6 py-3 text-left text-xs font-semibold text-neutral-500 uppercase tracking-wider">Data</th>
                                            <th className="px-6 py-3 text-left text-xs font-semibold text-neutral-500 uppercase tracking-wider">Valor</th>
                                            <th className="px-6 py-3 text-left text-xs font-semibold text-neutral-500 uppercase tracking-wider">Método</th>
                                            <th className="px-6 py-3 text-left text-xs font-semibold text-neutral-500 uppercase tracking-wider">Estado</th>
                                            <th className="px-6 py-3 text-left text-xs font-semibold text-neutral-500 uppercase tracking-wider">Documento FR</th>
                                            <th className="px-6 py-3 text-right text-xs font-semibold text-neutral-500 uppercase tracking-wider">Acção</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-neutral-100">
                                        {transactions.map((trans) => (
                                            <tr key={trans.id} className="hover:bg-neutral-50 transition-colors">
                                                <td className="px-6 py-4 text-sm text-neutral-800">{formatDate(trans.created_at)}</td>
                                                <td className="px-6 py-4 text-sm font-semibold text-neutral-800">{formatCurrency(trans.valor)}</td>
                                                <td className="px-6 py-4 text-sm text-neutral-600 capitalize">{trans.metodo_pagamento || trans.provider}</td>
                                                <td className="px-6 py-4"><TransactionStatusBadge estado={trans.estado} /></td>
                                                <td className="px-6 py-4 text-sm text-neutral-500 font-mono">
                                                    {trans.metadata?.agt_fr?.numero_documento || trans.metadata?.reference || trans.provider_transaction_id || '—'}
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    {trans.estado === 'sucesso' ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => handlePrintLicenseFr(trans)}
                                                            disabled={printingFrId === trans.id}
                                                            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-primary-50 text-primary-700 hover:bg-primary-100 disabled:opacity-50"
                                                            title={`Factura-Recibo emitente ${SOFTWARE_HOUSE.nif}`}
                                                        >
                                                            {printingFrId === trans.id ? 'A gerar…' : 'Imprimir FR'}
                                                        </button>
                                                    ) : (
                                                        <span className="text-xs text-neutral-400">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    ) : (
                        <div className="bg-white rounded-xl p-8 text-center border border-neutral-100">
                            <div className="w-16 h-16 mx-auto mb-4 bg-neutral-100 rounded-full flex items-center justify-center">
                                <span className="text-2xl">💳</span>
                            </div>
                            <p className="text-neutral-500">Nenhum pagamento encontrado</p>
                        </div>
                    )}
                </div>
            </div>

            {/* Manual Subscription Modal - Medium, centered */}
            {showPaymentModal && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-fade-in">
                    <div className="bg-white w-full max-w-auth-md rounded-2xl p-6 shadow-xl animate-slide-up max-h-[90vh] overflow-y-auto">
                        <h2 className="text-xl font-bold text-neutral-800 mb-6 text-center">
                            {inTrialMode
                                ? '🚀 Sair do modo de teste'
                                : licenseStatus?.valid
                                    ? '🔄 Renovar Licença'
                                    : '✨ Adquirir Licença'}
                        </h2>
                        {inTrialMode && (
                            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-4 text-center">
                                Ao confirmar o pagamento, o período de teste termina e o plano pago fica activo.
                            </p>
                        )}

                        {!subscriptionResult ? (
                            <>
                                <div className="mb-6">
                                    <label className="block text-sm font-medium text-neutral-700 mb-2">
                                        Plano Selecionado
                                    </label>
                                    <select
                                        value={selectedPlano}
                                        onChange={(e) => setSelectedPlano(e.target.value as PlanoLicenca)}
                                        className="w-full px-4 py-3 border border-neutral-300 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all"
                                    >
                                        {plansForDisplay.map((price) => (
                                            <option key={price.plano} value={price.plano}>
                                                {PLANO_ASSINATURA_LABELS[price.plano] || price.plano} - {formatCurrency(price.valor)}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="bg-gradient-to-r from-primary-50 to-blue-50 rounded-xl p-4 mb-6">
                                    <div className="flex justify-between items-center">
                                        <span className="text-neutral-600">Total a Pagar</span>
                                        <span className="text-2xl font-bold text-primary-600">
                                            {getSelectedPrice() ? formatCurrency(getSelectedPrice()!.valor) : '-'}
                                        </span>
                                    </div>
                                </div>

                                {/* Bank Details in Modal */}
                                {dadosBancarios && (
                                    <div className="bg-neutral-50 rounded-xl p-4 mb-6 border border-neutral-200">
                                        <h4 className="font-semibold text-neutral-800 mb-3 text-sm">Dados para Transferência:</h4>
                                        <div className="text-sm space-y-2">
                                            <p><span className="text-neutral-500">Banco:</span> <span className="font-medium break-words">{dadosBancarios.banco}</span></p>
                                            <p><span className="text-neutral-500">Conta:</span> <span className="font-mono font-medium break-all">{dadosBancarios.conta}</span></p>
                                            <p><span className="text-neutral-500">IBAN:</span> <span className="font-mono font-medium text-xs break-all">{dadosBancarios.iban}</span></p>
                                            <p><span className="text-neutral-500">Titular:</span> <span className="font-medium break-words">{dadosBancarios.titular}</span></p>
                                        </div>
                                    </div>
                                )}

                                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6">
                                    <p className="text-amber-800 text-sm">
                                        📱 Após efectuar a transferência, envie o comprovativo pelo WhatsApp com a referência que será gerada.
                                    </p>
                                </div>

                                <div className="flex flex-col gap-3">
                                    {/* Online payment button (shown when gateway is active) */}
                                    {onlineEnabled && (
                                        <button
                                            onClick={handleOnlinePayment}
                                            disabled={processing}
                                            className="w-full px-4 py-3 bg-gradient-to-r from-green-500 to-green-600 text-white rounded-xl font-semibold disabled:opacity-50 transition-all flex items-center justify-center gap-2"
                                        >
                                            {processing ? (
                                                <>
                                                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                    Processando...
                                                </>
                                            ) : (
                                                <>
                                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                                                    </svg>
                                                    💳 Pagar online
                                                </>
                                            )}
                                        </button>
                                    )}
                                    <div className="flex gap-3">
                                        <button
                                            onClick={() => setShowPaymentModal(false)}
                                            className="flex-1 px-4 py-3 border border-neutral-300 rounded-xl font-medium text-neutral-700 hover:bg-neutral-50 transition-colors"
                                        >
                                            Cancelar
                                        </button>
                                        <button
                                            onClick={handleManualSubscription}
                                            disabled={processing}
                                            className="flex-1 px-4 py-3 bg-gradient-to-r from-primary-500 to-primary-600 text-white rounded-xl font-semibold disabled:opacity-50 transition-all"
                                        >
                                            {processing ? (
                                                <span className="flex items-center justify-center gap-2">
                                                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                    Processando...
                                                </span>
                                            ) : '📋 Solicitar via transferência'}
                                        </button>
                                    </div>
                                </div>
                            </>
                        ) : (
                            <>
                                <div className={`p-4 rounded-xl mb-6 ${subscriptionResult.success ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'}`}>
                                    <p className={`font-medium ${subscriptionResult.success ? 'text-green-800' : 'text-red-800'}`}>
                                        {subscriptionResult.message}
                                    </p>

                                    {subscriptionResult.reference && (
                                        <div className="mt-4 p-3 bg-white rounded-lg border">
                                            <p className="text-xs text-neutral-500">Referência de Pagamento</p>
                                            <p className="text-lg font-mono font-bold text-neutral-800">{subscriptionResult.reference}</p>
                                        </div>
                                    )}

                                    {subscriptionResult.whatsappLink && (
                                        <a
                                            href={subscriptionResult.whatsappLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="mt-4 flex items-center justify-center gap-2 px-4 py-3 bg-green-500 hover:bg-green-600 text-white rounded-xl font-semibold transition-colors"
                                        >
                                            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                                            </svg>
                                            Enviar Comprovativo pelo WhatsApp
                                        </a>
                                    )}
                                </div>

                                <button
                                    onClick={() => {
                                        setShowPaymentModal(false)
                                        setSubscriptionResult(null)
                                        loadData()
                                    }}
                                    className="w-full px-4 py-3 border border-neutral-300 rounded-xl font-medium text-neutral-700 hover:bg-neutral-50 transition-colors"
                                >
                                    Fechar
                                </button>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* Price Edit Modal (SUPERADMIN only) */}
            <PriceEditModal
                price={editingPrice}
                isOpen={showEditModal}
                onClose={() => {
                    setShowEditModal(false)
                    setEditingPrice(null)
                }}
                onSave={async (id, updates) => {
                    await updatePrice(id, updates)
                    const segmentoCatalogo = isEscola
                        ? segmentoPrecificacaoFromConfig(
                              (escolaProfile?.configuracoes as Record<string, unknown> | null) || null
                          )
                        : 'MED'
                    const updatedPrices = await fetchPrices(segmentoCatalogo)
                    setPrices(updatedPrices)
                }}
            />

            {iframePaymentUrl && (
                <PaymentIframeModal
                    url={iframePaymentUrl}
                    title="Pagamento da Subscrição"
                    onClose={() => {
                        setIframePaymentUrl(null)
                        loadData()
                    }}
                />
            )}
        </div>
    )
}

// Helper Components
const TransactionStatusBadge: React.FC<{ estado: string }> = ({ estado }) => {
    const config: Record<string, { bg: string, text: string, icon: string }> = {
        sucesso: { bg: 'bg-green-100', text: 'text-green-700', icon: '✓' },
        pendente: { bg: 'bg-yellow-100', text: 'text-yellow-700', icon: '⏳' },
        processando: { bg: 'bg-blue-100', text: 'text-blue-700', icon: '⚙️' },
        falha: { bg: 'bg-red-100', text: 'text-red-700', icon: '✗' },
        cancelado: { bg: 'bg-neutral-100', text: 'text-neutral-600', icon: '—' }
    }

    const { bg, text, icon } = config[estado] || config.cancelado

    return (
        <span className={`inline-flex items-center gap-1 px-2.5 py-1 ${bg} ${text} text-xs font-semibold rounded-full`}>
            <span>{icon}</span>
            {getTransactionStatusLabel(estado)}
        </span>
    )
}

export default SubscriptionPage
