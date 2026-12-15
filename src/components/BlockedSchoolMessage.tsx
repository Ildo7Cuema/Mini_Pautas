/**
 * @component BlockedSchoolMessage
 * @description Modal when access is blocked — includes plan picker + payment for license issues
 * @updated 2026-03-20 - Plan selection, GPO / transfer, WhatsApp proof for license activation
 */

import React, { useEffect, useState } from 'react'
import type { PlanoAssinaturaResolvido, PlanoLicenca, TipoInstituicaoAssinatura } from '../types'
import {
    getSuperAdminContact,
    getDadosBancarios,
    resolvePricesForInstitution,
    isOnlinePaymentEnabled,
    requestManualSubscriptionForInstitution,
    createOnlinePayment,
    generateWhatsAppLink,
    getInstitutionLicenseBlockReason,
    MOTIVO_SEM_LICENCA,
    PLANO_ASSINATURA_LABELS,
    type SuperAdminContact,
    type DadosBancarios,
} from '../utils/license'
import { activateTrialPeriod, canActivateTrial } from '../utils/trialMode'
import { seedTrialDemoData } from '../utils/seedTrialDemoData'
import { PaymentIframeModal } from './PaymentIframeModal'

interface BlockedSchoolMessageProps {
    reason?: string
    type: 'blocked' | 'inactive' | 'deleted'
    escolaCodigo?: string
    escolaNome?: string
    entityType?: 'escola' | 'direcao_municipal' | 'direcao_provincial'
    instituicaoId?: string
    tipoInstituicao?: TipoInstituicaoAssinatura
    canActivateSubscription?: boolean
    /** Called after trial activation succeeds (default: full page reload). */
    onTrialStarted?: () => void
    onClose: () => void
}

export const BlockedSchoolMessage: React.FC<BlockedSchoolMessageProps> = ({
    reason,
    type,
    escolaCodigo,
    escolaNome,
    entityType = 'escola',
    instituicaoId,
    tipoInstituicao,
    canActivateSubscription = false,
    onTrialStarted,
    onClose,
}) => {
    const [superAdminContact, setSuperAdminContact] = useState<SuperAdminContact | null>(null)
    const [dadosBancarios, setDadosBancarios] = useState<DadosBancarios | null>(null)
    const [plans, setPlans] = useState<PlanoAssinaturaResolvido[]>([])
    const [plansLoading, setPlansLoading] = useState(false)
    const [selectedPlano, setSelectedPlano] = useState<PlanoLicenca>('anual')
    const [onlineEnabled, setOnlineEnabled] = useState(false)
    const [processing, setProcessing] = useState(false)
    const [trialStarting, setTrialStarting] = useState(false)
    const [trialAvailable, setTrialAvailable] = useState(false)
    const [iframePaymentUrl, setIframePaymentUrl] = useState<string | null>(null)
    const [activationResult, setActivationResult] = useState<{
        success: boolean
        message: string
        reference?: string
        whatsappLink?: string
    } | null>(null)
    /** When block reason is administrative but institution has no license, force checkout UI. */
    const [forcedLicenseReason, setForcedLicenseReason] = useState<string | null>(null)

    const isDirecaoMunicipal = entityType === 'direcao_municipal'
    const isDirecaoProvincial = entityType === 'direcao_provincial'
    const isDirecao = isDirecaoMunicipal || isDirecaoProvincial
    const entityName = isDirecaoProvincial
        ? 'Direção Provincial'
        : isDirecaoMunicipal
          ? 'Direção Municipal'
          : 'Instituição'
    const entityNameLower = isDirecaoProvincial
        ? 'direção provincial'
        : isDirecaoMunicipal
          ? 'direção municipal'
          : 'instituição de ensino'

    const resolvedTipo: TipoInstituicaoAssinatura =
        tipoInstituicao ||
        (isDirecaoProvincial
            ? 'DIRECAO_PROVINCIAL'
            : isDirecaoMunicipal
              ? 'DIRECAO_MUNICIPAL'
              : 'ESCOLA')

    const isBlocked = type === 'blocked'
    const isDeleted = type === 'deleted'
    const displayReason = forcedLicenseReason || reason
    const reasonLower = (displayReason || '').toLowerCase()
    const reasonLooksLikeLicense = (value?: string) => {
        const r = (value || '').toLowerCase()
        return (
            r.includes('licença') ||
            r.includes('licenca') ||
            r.includes('expirad') ||
            r.includes('assinatura') ||
            r.includes('sem licença') ||
            r.includes('sem licenca') ||
            r.includes('modo de teste') ||
            r.includes('periodo de teste') ||
            r.includes('período de teste') ||
            r.includes('plano pago') ||
            r.includes('activar')
        )
    }
    const isLicenseIssue = Boolean(forcedLicenseReason) || reasonLooksLikeLicense(displayReason)

    useEffect(() => {
        document.body.style.overflow = 'hidden'
        setForcedLicenseReason(null)
        setPlans([])
        setTrialAvailable(false)

        const load = async () => {
            const [contact, bank, online] = await Promise.all([
                getSuperAdminContact(),
                getDadosBancarios(),
                isOnlinePaymentEnabled(),
            ])
            setSuperAdminContact(contact)
            setDadosBancarios(bank)
            setOnlineEnabled(online)

            let treatAsLicense = reasonLooksLikeLicense(reason)
            if (!treatAsLicense && isBlocked && instituicaoId && (isDirecao || canActivateSubscription)) {
                try {
                    const licenseBlock = await getInstitutionLicenseBlockReason(
                        resolvedTipo,
                        instituicaoId,
                    )
                    if (licenseBlock) {
                        setForcedLicenseReason(licenseBlock || MOTIVO_SEM_LICENCA)
                        treatAsLicense = true
                    }
                } catch (err) {
                    console.warn('BlockedSchoolMessage: license re-check failed', err)
                }
            }

            if (treatAsLicense && instituicaoId) {
                setPlansLoading(true)
                try {
                    const resolved = await resolvePricesForInstitution(resolvedTipo, instituicaoId)
                    setPlans(resolved)
                    if (resolved.length > 0) {
                        const preferAnual = resolved.find((p) => p.plano === 'anual')
                        setSelectedPlano((preferAnual || resolved[0]).plano)
                    }
                } catch (err) {
                    console.warn('BlockedSchoolMessage: failed to load plans', err)
                } finally {
                    setPlansLoading(false)
                }

                // Modo de teste: ESCOLA / DM / DP — uma vez, nunca após pagamento real.
                if (canActivateSubscription) {
                    const ok = await canActivateTrial(instituicaoId, resolvedTipo)
                    setTrialAvailable(ok)
                } else {
                    setTrialAvailable(false)
                }
            }
        }
        void load()

        return () => {
            document.body.style.overflow = 'unset'
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per open with license context
    }, [instituicaoId, reason, resolvedTipo, canActivateSubscription, isBlocked, isDirecao])

    const formatCurrency = (value: number) =>
        new Intl.NumberFormat('pt-AO', { style: 'currency', currency: 'AOA' }).format(value)

    const selectedPlan = plans.find((p) => p.plano === selectedPlano)

    const getWhatsAppLink = () => {
        if (!superAdminContact) return '#'

        const entityLabel = isDirecao ? entityName : 'Escola'
        const action = isLicenseIssue
            ? `renovar / activar a assinatura da minha ${entityNameLower}`
            : isDirecao
              ? 'obter informações sobre o meu registo'
              : 'renovar a licença da minha escola'
        const message = encodeURIComponent(
            `Olá! Gostaria de ${action}.\n\n` +
                `📋 ${entityLabel}: ${escolaNome || 'N/A'}\n` +
                `${!isDirecao ? `🔢 Código: ${escolaCodigo || 'N/A'}\n` : ''}\n` +
                `Por favor, ${isLicenseIssue || !isDirecao ? 'envie-me os dados para efectuar o pagamento' : 'ajude-me a esclarecer a situação'}.`,
        )

        const cleanPhone = superAdminContact.numero.replace(/[^\d+]/g, '')
        return `https://wa.me/${cleanPhone}?text=${message}`
    }

    const handleStartTrial = async () => {
        if (!instituicaoId || !canActivateSubscription || !trialAvailable) return
        setTrialStarting(true)
        setActivationResult(null)
        try {
            const activated = await activateTrialPeriod(instituicaoId, resolvedTipo)
            if (!activated.success) {
                setActivationResult({
                    success: false,
                    message: activated.error || 'Não foi possível iniciar o período de teste',
                })
                return
            }

            // DM/DP: só acesso temporal — sem seed de dados demo
            if (isDirecao) {
                setActivationResult({
                    success: true,
                    message: 'Período de teste activo por 5 dias. A abrir a aplicação…',
                })
                if (onTrialStarted) {
                    onTrialStarted()
                } else {
                    window.setTimeout(() => {
                        window.location.reload()
                    }, 800)
                }
                return
            }

            setActivationResult({
                success: true,
                message: 'Licença de teste activa. A preparar turmas, alunos e professores…',
            })

            // O seed pode demorar 20–40s — NÃO recarregar antes de terminar
            let seed = await seedTrialDemoData(instituicaoId)
            if (!seed.ok) {
                console.warn('Trial seed 1.ª tentativa:', seed.message)
                seed = await seedTrialDemoData(instituicaoId)
            }

            if (!seed.ok) {
                setActivationResult({
                    success: true,
                    message:
                        'Período de teste activo. Os dados demo ainda estão a ser preparados — a aplicação vai abrir e concluir o carregamento.',
                })
            } else {
                setActivationResult({
                    success: true,
                    message: seed.message || 'Dados de demonstração prontos. A abrir a aplicação…',
                })
            }

            if (onTrialStarted) {
                onTrialStarted()
            } else {
                window.setTimeout(() => {
                    window.location.reload()
                }, 800)
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Erro ao iniciar o período de teste'
            setActivationResult({ success: false, message })
        } finally {
            setTrialStarting(false)
        }
    }

    const handleManualPay = async () => {
        if (!instituicaoId || !canActivateSubscription) return
        setProcessing(true)
        setActivationResult(null)
        try {
            // Prefer edge function (JWT + service role) — client INSERT is RLS-sensitive
            const result = await requestManualSubscriptionForInstitution(
                resolvedTipo,
                instituicaoId,
                selectedPlano,
                escolaCodigo || undefined,
            )

            const buildWhatsApp = (reference: string) =>
                superAdminContact
                    ? generateWhatsAppLink(
                          superAdminContact.numero,
                          escolaNome || entityName,
                          escolaCodigo || instituicaoId,
                          selectedPlano,
                          reference,
                      )
                    : undefined

            if (result.success) {
                setActivationResult({
                    success: true,
                    message: 'Solicitação criada! Envie o comprovativo pelo WhatsApp.',
                    reference: result.reference,
                    whatsappLink: buildWhatsApp(result.reference),
                })
            } else {
                // Edge/RLS may fail in some environments — still allow WhatsApp proof with local ref
                const softRef = `MP-${(escolaCodigo || instituicaoId).slice(0, 8).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`
                setActivationResult({
                    success: true,
                    message:
                        'Não foi possível registar o pedido no servidor automaticamente. Efectue a transferência e envie o comprovativo pelo WhatsApp com a referência abaixo.',
                    reference: softRef,
                    whatsappLink: buildWhatsApp(softRef),
                })
            }
        } catch {
            const softRef = `MP-${(escolaCodigo || instituicaoId || 'REF').slice(0, 8).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`
            const whatsappLink =
                superAdminContact &&
                generateWhatsAppLink(
                    superAdminContact.numero,
                    escolaNome || entityName,
                    escolaCodigo || instituicaoId,
                    selectedPlano,
                    softRef,
                )
            setActivationResult({
                success: true,
                message:
                    'Não foi possível registar o pedido no servidor automaticamente. Efectue a transferência e envie o comprovativo pelo WhatsApp com a referência abaixo.',
                reference: softRef,
                whatsappLink: whatsappLink || undefined,
            })
        } finally {
            setProcessing(false)
        }
    }

    const handleOnlinePay = async () => {
        if (!instituicaoId || !canActivateSubscription) return
        setProcessing(true)
        setActivationResult(null)
        try {
            const result = await createOnlinePayment({
                tipo_instituicao: resolvedTipo,
                instituicao_id: instituicaoId,
                plano: selectedPlano,
            })

            if (result.success && result.payment_url) {
                if (result.modo_integracao === 'webframe') {
                    setIframePaymentUrl(result.payment_url)
                    setActivationResult({
                        success: true,
                        message: 'Conclua o pagamento no Webframe do gateway.',
                    })
                } else {
                    setActivationResult({
                        success: true,
                        message: 'A redirecionar para o gateway de pagamento…',
                    })
                    window.location.href = result.payment_url
                }
            } else {
                setActivationResult({
                    success: false,
                    message: result.error || 'Erro ao criar pagamento online',
                })
            }
        } catch {
            setActivationResult({
                success: false,
                message: 'Erro ao processar pagamento. Tente novamente.',
            })
        } finally {
            setProcessing(false)
        }
    }

    return (
        <div className="fixed inset-0 bg-gradient-to-br from-slate-900/95 to-slate-800/95 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden animate-slide-up max-h-[90vh] overflow-y-auto">
                <div
                    className={`${isDeleted ? 'bg-gradient-to-r from-slate-700 to-slate-800' : isBlocked ? 'bg-gradient-to-r from-red-600 to-red-700' : 'bg-gradient-to-r from-amber-600 to-amber-700'} px-8 py-6`}
                >
                    <div className="flex items-center gap-4">
                        <div className="flex-shrink-0">
                            <div
                                className={`h-16 w-16 rounded-full ${isDeleted ? 'bg-slate-500/30 border-slate-400' : isBlocked ? 'bg-red-500/30 border-red-300' : 'bg-amber-500/30 border-amber-300'} flex items-center justify-center backdrop-blur-sm border-2`}
                            >
                                {isDeleted ? (
                                    <svg className="h-9 w-9 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                ) : isBlocked ? (
                                    <svg className="h-9 w-9 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                                    </svg>
                                ) : (
                                    <svg className="h-9 w-9 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                    </svg>
                                )}
                            </div>
                        </div>
                        <div className="flex-1">
                            <h3 className="text-2xl font-bold text-white mb-1">
                                {isDeleted
                                    ? `${entityName} Encerrada`
                                    : isBlocked
                                      ? 'Acesso Bloqueado'
                                      : 'Acesso Temporariamente Indisponível'}
                            </h3>
                            <p className={`${isDeleted ? 'text-slate-300' : 'text-red-100'} text-sm`}>
                                EduGest Angola - Sistema de Gestão Escolar
                            </p>
                        </div>
                    </div>
                </div>

                <div className="px-6 sm:px-8 py-6">
                    <div className="mb-6">
                        <div
                            className={`${isDeleted ? 'bg-slate-50 border-slate-300' : isBlocked ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'} border-l-4 rounded-r-lg p-4 mb-4`}
                        >
                            <p
                                className={`${isDeleted ? 'text-slate-900' : isBlocked ? 'text-red-900' : 'text-amber-900'} font-semibold mb-2`}
                            >
                                {isDeleted
                                    ? `${entityName} Encerrada Definitivamente`
                                    : isBlocked
                                      ? `${entityName} Bloqueada`
                                      : `${entityName} ${isDirecao ? 'Pendente de Aprovação' : 'Inactiva'}`}
                            </p>
                            <p
                                className={`${isDeleted ? 'text-slate-700' : isBlocked ? 'text-red-700' : 'text-amber-700'} text-sm leading-relaxed`}
                            >
                                {displayReason ||
                                    (isDeleted
                                        ? `Esta ${entityNameLower} foi encerrada definitivamente pelo administrador do sistema.${!isDirecao ? ' Todos os dados da escola foram removidos do sistema.' : ''}`
                                        : isBlocked
                                          ? `Esta ${entityNameLower} foi temporariamente bloqueada pelo administrador do sistema.`
                                          : isDirecao
                                            ? `O seu registo como ${entityName} está pendente de aprovação. Será notificado quando o acesso for activado.`
                                            : 'Esta instituição de ensino encontra-se temporariamente inactiva.')}
                            </p>
                            {(escolaNome || escolaCodigo) && (
                                <p className="mt-2 text-xs text-slate-600">
                                    {escolaNome && <span className="font-medium">{escolaNome}</span>}
                                    {escolaCodigo && (
                                        <span className="ml-2 font-mono text-slate-500">({escolaCodigo})</span>
                                    )}
                                </p>
                            )}
                        </div>

                        {isDeleted && (
                            <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 mb-4">
                                <h4 className="font-semibold text-slate-800 mb-2">O que isto significa?</h4>
                                <ul className="space-y-2 text-sm text-slate-700">
                                    <li className="flex gap-2">
                                        <span>•</span>
                                        <span>
                                            A sua conta está associada a{' '}
                                            {isDirecaoMunicipal ? 'uma Direção Municipal' : 'uma escola'} que já
                                            não existe no sistema
                                        </span>
                                    </li>
                                    <li className="flex gap-2">
                                        <span>•</span>
                                        <span>Não é possível aceder aos dados anteriores desta instituição</span>
                                    </li>
                                    <li className="flex gap-2">
                                        <span>•</span>
                                        <span>Entre em contacto com o suporte para mais informações</span>
                                    </li>
                                </ul>
                            </div>
                        )}

                        {isLicenseIssue && (
                            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-4 space-y-4">
                                <div>
                                    <h4 className="font-semibold text-blue-800 mb-1">
                                        {reasonLower.includes('modo de teste') || reasonLower.includes('plano pago')
                                            ? 'Sair do modo de teste'
                                            : reasonLower.includes('sem licen')
                                              ? 'Adquirir assinatura'
                                              : 'Renovar licença'}
                                    </h4>
                                    <p className="text-sm text-blue-700">
                                        {reasonLower.includes('modo de teste') || reasonLower.includes('plano pago')
                                            ? 'Escolha um plano pago. Depois do pagamento confirmado, o sistema sai do modo de teste e activa a assinatura.'
                                            : 'Escolha um plano e pague online (se disponível) ou por transferência, enviando depois o comprovativo pelo WhatsApp.'}
                                    </p>
                                </div>

                                {plansLoading ? (
                                    <p className="text-sm text-blue-600">A carregar planos…</p>
                                ) : plans.length > 0 ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                        {plans.map((plan) => (
                                            <button
                                                key={plan.plano}
                                                type="button"
                                                onClick={() => setSelectedPlano(plan.plano)}
                                                className={`text-left rounded-xl border-2 p-3 transition-all ${
                                                    selectedPlano === plan.plano
                                                        ? 'border-primary-500 bg-white shadow-md'
                                                        : 'border-blue-100 bg-white/70 hover:border-primary-200'
                                                }`}
                                            >
                                                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                                                    {PLANO_ASSINATURA_LABELS[plan.plano]}
                                                </p>
                                                <p className="text-base font-extrabold text-primary-700 mt-1">
                                                    {formatCurrency(plan.valor)}
                                                </p>
                                                {plan.desconto_percentual > 0 && (
                                                    <p className="text-[10px] font-semibold text-green-700 mt-1">
                                                        {plan.desconto_percentual}% desconto
                                                    </p>
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                                        Planos indisponíveis de momento. Contacte o suporte pelo WhatsApp.
                                    </p>
                                )}

                                {selectedPlan && (
                                    <p className="text-sm text-blue-900">
                                        Total:{' '}
                                        <strong>{formatCurrency(selectedPlan.valor)}</strong> — plano{' '}
                                        {PLANO_ASSINATURA_LABELS[selectedPlan.plano]}
                                    </p>
                                )}

                                {dadosBancarios && (
                                    <div className="p-3 bg-white rounded-lg border border-blue-200">
                                        <p className="text-xs text-neutral-500 mb-2 font-semibold">
                                            Dados para transferência
                                        </p>
                                        <div className="grid grid-cols-1 gap-1.5 text-xs">
                                            <div>
                                                <span className="text-neutral-500">Banco:</span>
                                                <span className="ml-1 font-medium text-neutral-800 break-words">
                                                    {dadosBancarios.banco}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="text-neutral-500">Titular:</span>
                                                <span className="ml-1 font-medium text-neutral-800 break-words">
                                                    {dadosBancarios.titular}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="text-neutral-500">Conta:</span>
                                                <span className="ml-1 font-mono font-medium text-neutral-800 break-all">
                                                    {dadosBancarios.conta}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="text-neutral-500">IBAN:</span>
                                                <span className="ml-1 font-mono font-medium text-neutral-800 break-all">
                                                    {dadosBancarios.iban}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {canActivateSubscription && instituicaoId ? (
                                    !plansLoading ? (
                                        <div className="space-y-2">
                                            {plans.length > 0 && (
                                                <>
                                                    {onlineEnabled && (
                                                        <button
                                                            type="button"
                                                            disabled={processing || trialStarting}
                                                            onClick={() => void handleOnlinePay()}
                                                            className="w-full px-4 py-2.5 bg-gradient-to-r from-primary-600 to-primary-700 hover:from-primary-700 hover:to-primary-800 disabled:opacity-50 text-white rounded-xl font-semibold text-sm transition-all"
                                                        >
                                                            {processing ? 'A processar…' : 'Pagar online'}
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        disabled={processing || trialStarting}
                                                        onClick={() => void handleManualPay()}
                                                        className="w-full px-4 py-2.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl font-semibold text-sm transition-all"
                                                    >
                                                        {processing
                                                            ? 'A processar…'
                                                            : 'Solicitar via transferência'}
                                                    </button>
                                                    {!onlineEnabled && (
                                                        <p className="text-[11px] text-blue-700/80">
                                                            Pagamento online (GPO) ainda não está configurado — use
                                                            transferência e envie o comprovativo.
                                                        </p>
                                                    )}
                                                </>
                                            )}
                                            {trialAvailable && (
                                                <>
                                                    {plans.length > 0 && (
                                                        <div className="relative py-1">
                                                            <div className="absolute inset-0 flex items-center" aria-hidden>
                                                                <div className="w-full border-t border-blue-200" />
                                                            </div>
                                                            <div className="relative flex justify-center">
                                                                <span className="bg-blue-50 px-2 text-[11px] font-semibold uppercase tracking-wide text-blue-600">
                                                                    ou
                                                                </span>
                                                            </div>
                                                        </div>
                                                    )}
                                                    <button
                                                        type="button"
                                                        disabled={processing || trialStarting}
                                                        onClick={() => void handleStartTrial()}
                                                        className="w-full px-4 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 disabled:opacity-50 text-white rounded-xl font-semibold text-sm transition-all shadow-sm"
                                                    >
                                                        {trialStarting
                                                            ? 'A preparar o ambiente de teste…'
                                                            : 'Entrar para testar (5 dias grátis)'}
                                                    </button>
                                                    <p className="text-[11px] text-blue-800/80 leading-snug">
                                                        {isDirecao
                                                            ? 'Explore o painel da direcção durante 5 dias. Disponível uma única vez — depois de um pagamento, nas renovações só poderá escolher um plano pago.'
                                                            : 'Explore o sistema com dados de demonstração. Pode cadastrar no máximo 2 alunos e 2 funcionários no total, e lançar notas de até 5 alunos. Disponível uma única vez — depois de um pagamento, nas renovações só poderá escolher um plano pago.'}
                                                    </p>
                                                </>
                                            )}
                                        </div>
                                    ) : null
                                ) : (
                                    <p className="text-xs text-blue-800 bg-white/80 border border-blue-100 rounded-lg px-3 py-2">
                                        {instituicaoId
                                            ? 'Apenas o administrador da instituição pode activar a assinatura. Contacte-o ou o suporte EduGest.'
                                            : 'Faça login com a conta da instituição para activar a assinatura, ou contacte o suporte.'}
                                    </p>
                                )}

                                {activationResult && (
                                    <div
                                        className={`rounded-xl border px-3 py-3 text-sm ${
                                            activationResult.success
                                                ? 'bg-green-50 border-green-200 text-green-900'
                                                : 'bg-red-50 border-red-200 text-red-900'
                                        }`}
                                    >
                                        <p className="font-medium">{activationResult.message}</p>
                                        {activationResult.reference && (
                                            <p className="mt-2 font-mono text-base font-bold">
                                                Ref: {activationResult.reference}
                                            </p>
                                        )}
                                        {activationResult.whatsappLink && (
                                            <a
                                                href={activationResult.whatsappLink}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="mt-3 inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white rounded-xl font-semibold text-sm"
                                            >
                                                Enviar comprovativo pelo WhatsApp
                                            </a>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="bg-slate-50 rounded-lg p-4 border border-slate-200">
                            <p className="text-slate-700 text-sm mb-3">
                                <strong>O que fazer agora?</strong>
                            </p>
                            <ul className="space-y-2 text-sm text-slate-600">
                                <li className="flex items-start gap-2">
                                    <svg
                                        className="w-5 h-5 text-blue-500 flex-shrink-0 mt-0.5"
                                        fill="none"
                                        stroke="currentColor"
                                        viewBox="0 0 24 24"
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeWidth={2}
                                            d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                                        />
                                    </svg>
                                    <span>
                                        {isLicenseIssue
                                            ? 'Escolha um plano acima ou contacte o suporte se precisar de ajuda'
                                            : 'Contacte o administrador da sua instituição para mais informações'}
                                    </span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <svg
                                        className="w-5 h-5 text-green-500 flex-shrink-0 mt-0.5"
                                        fill="currentColor"
                                        viewBox="0 0 24 24"
                                    >
                                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                                    </svg>
                                    <div className="flex-1 min-w-0">
                                        <p className="mb-1 font-medium text-sm">Suporte EduGest Angola - WhatsApp</p>
                                        {superAdminContact ? (
                                            <strong className="text-green-600 break-all text-sm">
                                                {superAdminContact.numero}
                                            </strong>
                                        ) : (
                                            <span className="text-neutral-400 text-xs">A carregar...</span>
                                        )}
                                    </div>
                                </li>
                            </ul>
                        </div>
                    </div>

                    <div className="space-y-3">
                        {isLicenseIssue && superAdminContact && !activationResult?.whatsappLink && (
                            <a
                                href={getWhatsAppLink()}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-full px-6 py-3 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white rounded-lg font-semibold transition-all duration-200 shadow-lg hover:shadow-xl flex items-center justify-center gap-2"
                            >
                                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                                </svg>
                                {reasonLower.includes('sem licen')
                                    ? 'Contactar suporte via WhatsApp'
                                    : 'Renovar via WhatsApp'}
                            </a>
                        )}

                        <button
                            type="button"
                            onClick={onClose}
                            disabled={processing}
                            className={`w-full px-6 py-3 ${isDeleted || isBlocked ? 'bg-slate-200 hover:bg-slate-300 text-slate-700' : 'bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white'} rounded-lg font-semibold transition-all duration-200 disabled:opacity-50`}
                        >
                            Entendido
                        </button>
                    </div>
                </div>

                <div className="bg-slate-50 px-8 py-4 border-t border-slate-200">
                    <p className="text-center text-xs text-slate-500">
                        © 2026 EduGest Angola - Todos os direitos reservados
                    </p>
                </div>
            </div>

            {iframePaymentUrl && (
                <PaymentIframeModal
                    url={iframePaymentUrl}
                    title="Pagamento da assinatura"
                    onClose={() => setIframePaymentUrl(null)}
                />
            )}
        </div>
    )
}
