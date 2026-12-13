/**
 * @component LicenseManagement
 * @description Gestão de licenças moderna mobile-first para SUPERADMIN
 * @tokens [--color-primary, --gradient-primary, --shadow-elevation-2]
 * @responsive true
 * @tested-on [375x667, 768x1024, 1440x900]
 */

import React, { useEffect, useState } from 'react'
import {
    fetchAllLicenses,
    fetchLicenseStats,
    createManualLicense,
    suspendLicense,
    reactivateLicense,
    fetchPrices,
    updatePrice,
    fetchPendingApprovals,
    approveManualSubscription,
    rejectManualSubscription,
    PLANO_ASSINATURA_LABELS,
    SEGMENTO_PRECIFICACAO_LABELS,
    SEGMENTOS_PRECIFICACAO,
    normalizeSegmentoPrecificacao,
    resolvePricesForInstitution,
    segmentoPrecificacaoFromConfig,
    planosAssinaturaForSegmento,
    runExpirationCheck,
    effectiveLicenseEstado,
} from '../utils/license'
import { fetchAllEscolas } from '../utils/superadmin'
import { PriceEditModal } from './PriceEditModal'
import { InstitutionSubscriptionPlans } from './InstitutionSubscriptionPlans'
import type {
    Licenca,
    LicenseStats,
    PlanoLicenca,
    Escola,
    PrecoLicenca,
    TransacaoPagamento,
    SegmentoPrecificacaoLicenca,
} from '../types'

export const LicenseManagement: React.FC = () => {
    const [licenses, setLicenses] = useState<Licenca[]>([])
    const [stats, setStats] = useState<LicenseStats | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    // Filters
    const [filterStatus, setFilterStatus] = useState<string>('all')
    const [filterPlano, setFilterPlano] = useState<string>('all')
    const [searchQuery, setSearchQuery] = useState('')

    // Create Modal
    const [showCreateModal, setShowCreateModal] = useState(false)
    const [escolas, setEscolas] = useState<Escola[]>([])
    const [selectedEscola, setSelectedEscola] = useState<string>('')
    const [selectedPlano, setSelectedPlano] = useState<PlanoLicenca>('anual')
    const [customValor, setCustomValor] = useState<string>('')
    const [createMotivo, setCreateMotivo] = useState('')
    const [creating, setCreating] = useState(false)

    // Suspend Modal
    const [showSuspendModal, setShowSuspendModal] = useState(false)
    const [suspendingLicense, setSuspendingLicense] = useState<Licenca | null>(null)
    const [suspendMotivo, setSuspendMotivo] = useState('')

    // Price Management
    const [prices, setPrices] = useState<PrecoLicenca[]>([])
    const [priceSegmento, setPriceSegmento] = useState<SegmentoPrecificacaoLicenca>('MED')
    const [showPriceEditModal, setShowPriceEditModal] = useState(false)
    const [editingPrice, setEditingPrice] = useState<PrecoLicenca | null>(null)

    const pricesForSegmento = prices.filter(
        (p) => normalizeSegmentoPrecificacao(p.segmento) === priceSegmento
    )
    const selectedEscolaObj = escolas.find((e) => e.id === selectedEscola)
    const createSegmento = selectedEscolaObj
        ? segmentoPrecificacaoFromConfig(
              (selectedEscolaObj.configuracoes as Record<string, unknown> | null) || null
          )
        : 'MED'
    const pricesForCreate = prices.filter(
        (p) => normalizeSegmentoPrecificacao(p.segmento) === createSegmento
    )

    // Pending Approvals
    const [pendingApprovals, setPendingApprovals] = useState<TransacaoPagamento[]>([])
    const [showApprovalModal, setShowApprovalModal] = useState(false)
    const [approvingTransaction, setApprovingTransaction] = useState<TransacaoPagamento | null>(null)
    const [approvalPlano, setApprovalPlano] = useState<PlanoLicenca>('anual')
    const [approvalMotivo, setApprovalMotivo] = useState('')
    const [approving, setApproving] = useState(false)

    // Reject Modal
    const [showRejectModal, setShowRejectModal] = useState(false)
    const [rejectingTransaction, setRejectingTransaction] = useState<TransacaoPagamento | null>(null)
    const [rejectMotivo, setRejectMotivo] = useState('')

    useEffect(() => {
        loadData()
    }, [filterStatus, filterPlano])

    const loadData = async () => {
        try {
            setLoading(true)
            setError(null)

            // Sincroniza bloqueios (expiradas / sem licença) antes de listar
            try {
                await runExpirationCheck()
            } catch (syncErr) {
                console.warn('Sincronização de licenças expiradas falhou (a lista continua):', syncErr)
            }

            const filters: Record<string, string> = {}
            if (filterStatus !== 'all') filters.estado = filterStatus
            if (filterPlano !== 'all') filters.plano = filterPlano

            const [licensesData, statsData, pricesData, pendingData] = await Promise.all([
                fetchAllLicenses(filters),
                fetchLicenseStats(),
                fetchPrices(),
                fetchPendingApprovals()
            ])
            setPrices(pricesData)
            setLicenses(licensesData)
            setStats(statsData)
            setPendingApprovals(pendingData)
        } catch (err) {
            console.error('Error loading data:', err)
            setError('Erro ao carregar dados de licenciamento')
        } finally {
            setLoading(false)
        }
    }

    const handleOpenCreateModal = async () => {
        try {
            const escolasData = await fetchAllEscolas()
            setEscolas(escolasData)
            setSelectedEscola('')
            setSelectedPlano('anual')
            setCustomValor('')
            setCreateMotivo('')
            setShowCreateModal(true)
        } catch (err) {
            alert('Erro ao carregar escolas')
        }
    }

    const applyResolvedValorForCreate = async (escolaId: string, plano: PlanoLicenca) => {
        if (!escolaId) {
            setCustomValor('')
            return
        }
        try {
            const resolved = await resolvePricesForInstitution('ESCOLA', escolaId)
            const plan = resolved.find(p => p.plano === plano)
            setCustomValor(plan ? String(plan.valor) : '')
        } catch {
            const global = pricesForCreate.find(p => p.plano === plano)
                || prices.find(p => p.plano === plano)
            setCustomValor(global ? String(global.valor) : '')
        }
    }

    const handleCreateLicense = async () => {
        if (!selectedEscola) {
            alert('Seleccione uma escola')
            return
        }

        try {
            setCreating(true)
            const parsed = customValor.trim() ? parseFloat(customValor) : NaN
            const valor = Number.isFinite(parsed) && parsed > 1 ? parsed : undefined
            if (valor == null && !customValor.trim()) {
                // tenta resolver automaticamente antes de criar
                const resolved = await resolvePricesForInstitution('ESCOLA', selectedEscola)
                const plan = resolved.find(p => p.plano === selectedPlano)
                if (!plan?.valor || plan.valor <= 1) {
                    alert('Defina um valor pago válido para a licença (maior que 1 AOA)')
                    return
                }
                await createManualLicense(selectedEscola, selectedPlano, plan.valor, createMotivo)
            } else if (valor == null) {
                alert('O valor da licença paga deve ser maior que 1 AOA')
                return
            } else {
                await createManualLicense(selectedEscola, selectedPlano, valor, createMotivo)
            }
            setShowCreateModal(false)
            setSelectedEscola('')
            setSelectedPlano('anual')
            setCustomValor('')
            setCreateMotivo('')
            await loadData()
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Erro ao criar licença'
            alert(message)
        } finally {
            setCreating(false)
        }
    }

    const handleSuspend = async () => {
        if (!suspendingLicense || !suspendMotivo.trim()) {
            alert('Por favor, forneça um motivo')
            return
        }

        try {
            await suspendLicense(suspendingLicense.id, suspendMotivo)
            setShowSuspendModal(false)
            setSuspendingLicense(null)
            setSuspendMotivo('')
            await loadData()
        } catch (err) {
            alert('Erro ao suspender licença')
        }
    }

    const handleReactivate = async (licenca: Licenca) => {
        if (!confirm('Reactivar esta licença?')) return

        try {
            await reactivateLicense(licenca.id)
            await loadData()
        } catch (err) {
            alert('Erro ao reactivar licença')
        }
    }

    const handleApprove = async () => {
        if (!approvingTransaction) return

        try {
            setApproving(true)
            const result = await approveManualSubscription(
                approvingTransaction.id,
                approvalPlano,
                approvalMotivo
            )

            if (result.success) {
                setShowApprovalModal(false)
                setApprovingTransaction(null)
                setApprovalMotivo('')
                await loadData()
            } else {
                alert(result.error || 'Erro ao aprovar assinatura')
            }
        } catch (err) {
            alert('Erro ao aprovar assinatura')
        } finally {
            setApproving(false)
        }
    }

    const handleReject = async () => {
        if (!rejectingTransaction || !rejectMotivo.trim()) {
            alert('Por favor, forneça um motivo')
            return
        }

        try {
            await rejectManualSubscription(rejectingTransaction.id, rejectMotivo)
            setShowRejectModal(false)
            setRejectingTransaction(null)
            setRejectMotivo('')
            await loadData()
        } catch (err) {
            alert('Erro ao rejeitar solicitação')
        }
    }

    const filteredLicenses = licenses.filter(license => {
        if (!searchQuery) return true
        const query = searchQuery.toLowerCase()
        const escola = (license as any).escolas
        return (
            license.instituicao_nome?.toLowerCase().includes(query) ||
            escola?.nome?.toLowerCase().includes(query) ||
            escola?.codigo_escola?.toLowerCase().includes(query)
        )
    })

    /** Formatação monetária pura (preços / catálogo / Assinaturas por Instituição). */
    const formatCurrency = (value: number | null | undefined) => {
        const n = Number(value)
        if (!Number.isFinite(n) || n <= 0) return '—'
        const grouped = Math.round(n)
            .toString()
            .replace(/\B(?=(\d{3})+(?!\d))/g, '.')
        return `${grouped} Kz`
    }

    const formatCurrencyShort = (value: number | null | undefined) => {
        const n = Number(value)
        if (!Number.isFinite(n) || n <= 0) return '—'
        if (n >= 1000000) {
            return `${(n / 1000000).toFixed(n >= 10000000 ? 0 : 1).replace('.', ',')} M Kz`
        }
        if (n >= 1000) {
            return `${Math.round(n / 1000)} mil Kz`
        }
        return `${n} Kz`
    }

    /** Valor na lista de licenças: distingue teste simbólico de plano pago. */
    const formatLicenseValor = (value: number | null | undefined) => {
        const n = Number(value)
        if (!Number.isFinite(n) || n <= 0) return '—'
        if (n <= 1) return 'Teste'
        return formatCurrency(n)
    }

    const formatLicenseValorShort = (value: number | null | undefined) => {
        const n = Number(value)
        if (!Number.isFinite(n) || n <= 0) return '—'
        if (n <= 1) return 'Teste'
        return formatCurrencyShort(n)
    }

    const formatDate = (dateStr: string) => {
        return new Date(dateStr).toLocaleDateString('pt-AO', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        })
    }

    if (loading) {
        return (
            <div className="min-h-screen bg-neutral-50 pb-24 md:pb-8 -mx-4 md:mx-0">
                {/* Header Skeleton */}
                <div className="bg-gradient-to-r from-emerald-600 via-teal-700 to-cyan-800 text-white px-4 py-6 md:px-8">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        <div>
                            <div className="h-8 w-48 bg-white/20 rounded-lg animate-pulse mb-2"></div>
                            <div className="h-4 w-32 bg-white/10 rounded animate-pulse"></div>
                        </div>
                        <div className="h-10 w-32 bg-white/20 rounded-xl animate-pulse"></div>
                    </div>
                </div>
                <div className="px-4 md:px-8 -mt-4 space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                        {[1, 2, 3, 4, 5].map(i => (
                            <div key={i} className="bg-white rounded-2xl p-4 shadow-sm border border-neutral-100 animate-pulse">
                                <div className="h-4 w-16 bg-neutral-200 rounded mb-2"></div>
                                <div className="h-8 w-12 bg-neutral-200 rounded"></div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-neutral-50 pb-24 md:pb-8 -mx-4 md:mx-0">
            {/* Header with Gradient */}
            <div className="bg-gradient-to-r from-emerald-600 via-teal-700 to-cyan-800 text-white px-4 py-6 md:px-8 relative overflow-hidden">
                <div className="absolute inset-0 opacity-10">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-white rounded-full -translate-y-1/2 translate-x-1/2"></div>
                    <div className="absolute bottom-0 left-0 w-48 h-48 bg-white rounded-full translate-y-1/2 -translate-x-1/2"></div>
                </div>

                <div className="relative flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="animate-fade-in min-w-0">
                        <h1 className="text-xl sm:text-2xl md:text-3xl font-bold flex items-center gap-2 sm:gap-3 min-w-0">
                            <span className="text-2xl sm:text-3xl shrink-0">📋</span>
                            <span className="break-words leading-tight">Gestão de Licenças</span>
                        </h1>
                        <p className="text-emerald-100 mt-1 text-sm md:text-base">
                            Gerir licenças e subscrições
                        </p>
                    </div>
                    <button
                        onClick={handleOpenCreateModal}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-white/20 hover:bg-white/30 text-white rounded-xl font-medium transition-all touch-feedback backdrop-blur-sm self-start md:self-auto"
                    >
                        <span className="text-lg">+</span>
                        <span>Nova Licença</span>
                    </button>
                </div>
            </div>

            <div className="px-4 md:px-8 -mt-4 space-y-4">
                {error && (
                    <div className="bg-red-50 border border-red-200 rounded-2xl p-4 animate-fade-in">
                        <div className="flex items-center gap-3">
                            <span className="text-xl">⚠️</span>
                            <p className="text-red-800 text-sm flex-1">{error}</p>
                            <button onClick={loadData} className="text-red-600 font-medium text-sm">Retry</button>
                        </div>
                    </div>
                )}

                {/* Pending Approvals Section */}
                {pendingApprovals.length > 0 && (
                    <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-300 rounded-2xl p-4 sm:p-5 animate-slide-up min-w-0">
                        <div className="flex items-start gap-3 mb-4 min-w-0">
                            <div className="w-11 h-11 sm:w-12 sm:h-12 bg-amber-100 rounded-xl flex items-center justify-center shrink-0">
                                <span className="text-2xl">⏳</span>
                            </div>
                            <div className="min-w-0">
                                <h3 className="font-bold text-amber-900 break-words">Aprovações Pendentes</h3>
                                <p className="text-sm text-amber-700 break-words">
                                    {pendingApprovals.length} solicitação(ões) aguardando aprovação
                                </p>
                            </div>
                        </div>
                        <div className="space-y-3">
                            {pendingApprovals.map((trans) => {
                                const escola = (trans as any).escolas
                                const instNome = trans.instituicao_nome || escola?.nome || 'N/A'
                                const instTipo = trans.tipo_instituicao
                                return (
                                    <div key={trans.id} className="bg-white rounded-xl p-4 border border-amber-200">
                                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0">
                                            <div className="flex-1 min-w-0">
                                                <p className="font-bold text-neutral-800 break-words">{instNome}</p>
                                                {instTipo && instTipo !== 'ESCOLA' && (
                                                    <p className="text-xs text-primary-600 font-semibold capitalize">
                                                        {instTipo === 'DIRECAO_MUNICIPAL' ? 'Direção Municipal' : 'Direção Provincial'}
                                                    </p>
                                                )}
                                                <p className="text-sm text-neutral-500 font-mono break-all">{escola?.codigo_escola || trans.metadata?.codigo}</p>
                                                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                                                    <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded-full font-medium capitalize">
                                                        {trans.metadata?.plano || 'N/A'}
                                                    </span>
                                                    <span className="px-2 py-1 bg-neutral-100 text-neutral-700 rounded-full font-mono">
                                                        {trans.metadata?.reference || 'N/A'}
                                                    </span>
                                                    <span className="px-2 py-1 bg-green-100 text-green-700 rounded-full font-semibold break-all">
                                                        {formatCurrency(trans.valor)}
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                <button
                                                    onClick={() => {
                                                        setApprovingTransaction(trans)
                                                        setApprovalPlano((trans.metadata?.plano as PlanoLicenca) || 'anual')
                                                        setShowApprovalModal(true)
                                                    }}
                                                    className="px-4 py-2 bg-green-500 hover:bg-green-600 text-white rounded-lg font-medium text-sm transition-colors"
                                                >
                                                    ✓ Aprovar
                                                </button>
                                                <button
                                                    onClick={() => {
                                                        setRejectingTransaction(trans)
                                                        setShowRejectModal(true)
                                                    }}
                                                    className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg font-medium text-sm transition-colors"
                                                >
                                                    ✗ Rejeitar
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                )}

                {/* Stats Dashboard - Improved Mobile Layout */}
                {stats && (
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2 md:gap-3 animate-slide-up">
                        <StatCard icon="📊" title="Total" value={stats.total_licencas} color="primary" />
                        <StatCard icon="✅" title="Activas" value={stats.licencas_ativas} color="green" />
                        <StatCard icon="⏰" title="Expiradas" value={stats.licencas_expiradas} color="yellow" />
                        <StatCard icon="🚫" title="Suspensas" value={stats.licencas_suspensas} color="red" />
                        <div className="col-span-2 md:col-span-1 min-w-0">
                            <StatCard icon="💰" title="Receita" value={formatCurrencyShort(stats.receita_ano)} color="purple" isText />
                        </div>
                    </div>
                )}

                {/* Pricing Configuration - Global catalog by academic segment */}
                <div className="animate-slide-up" style={{ animationDelay: '100ms' }}>
                    <h2 className="text-base md:text-lg font-bold text-neutral-800 mb-1 flex items-center gap-2">
                        <span>💳</span>
                        Planos Globais
                    </h2>
                    <p className="text-sm text-neutral-500 mb-3">
                        MED: Trimestral, Semestral e Anual. Superior / Formação Profissional (IES + CFP): apenas Semestral e Anual.
                    </p>
                    <div className="flex flex-wrap gap-2 mb-3">
                        {SEGMENTOS_PRECIFICACAO.map((seg) => (
                            <button
                                key={seg}
                                type="button"
                                onClick={() => setPriceSegmento(seg)}
                                className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all touch-feedback max-w-full whitespace-normal text-left ${
                                    priceSegmento === seg
                                        ? 'bg-emerald-600 text-white shadow-sm'
                                        : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                                }`}
                            >
                                {seg === 'SUPERIOR_FP' ? (
                                    <>
                                        <span className="sm:hidden">Superior / FP</span>
                                        <span className="hidden sm:inline">{SEGMENTO_PRECIFICACAO_LABELS[seg]}</span>
                                    </>
                                ) : (
                                    SEGMENTO_PRECIFICACAO_LABELS[seg]
                                )}
                            </button>
                        ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {pricesForSegmento.map((price, index) => (
                            <div
                                key={price.id}
                                className="relative bg-white rounded-2xl p-4 border-2 border-neutral-100 hover:border-emerald-200 hover:shadow-lg transition-all min-w-0"
                                style={{ animationDelay: `${index * 50}ms` }}
                            >
                                <button
                                    onClick={() => {
                                        setEditingPrice(price)
                                        setShowPriceEditModal(true)
                                    }}
                                    className="absolute top-3 right-3 p-2 text-neutral-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                                    title="Editar preço"
                                >
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                    </svg>
                                </button>
                                <p className="text-[11px] font-medium text-emerald-700 mb-1 break-words pr-8">
                                    {SEGMENTO_PRECIFICACAO_LABELS[normalizeSegmentoPrecificacao(price.segmento)]}
                                </p>
                                <h3 className="text-base font-bold text-neutral-800 pr-8 break-words">
                                    {PLANO_ASSINATURA_LABELS[price.plano] || price.plano}
                                </h3>
                                <p className="text-[clamp(1rem,4.4vw,1.5rem)] md:text-2xl font-extrabold text-emerald-600 mt-1 leading-tight break-all">
                                    {formatCurrency(price.valor)}
                                </p>
                                {price.desconto_percentual > 0 && (
                                    <span className="inline-block mt-2 px-2 py-0.5 bg-green-100 text-green-700 text-xs font-bold rounded-full">
                                        -{price.desconto_percentual}%
                                    </span>
                                )}
                                <p className="text-xs text-neutral-500 mt-2 line-clamp-2">{price.descricao}</p>
                            </div>
                        ))}
                        {pricesForSegmento.length === 0 && (
                            <p className="col-span-full text-sm text-neutral-500 bg-neutral-50 rounded-xl p-4">
                                Ainda não existem planos activos para este segmento. Aplique a migração de preços por segmento ou contacte o suporte.
                            </p>
                        )}
                    </div>
                </div>

                <InstitutionSubscriptionPlans
                    formatCurrency={formatCurrency}
                    onLicenseActivated={() => {
                        void loadData()
                    }}
                />

                {/* Filters - Improved Mobile */}
                <div className="bg-white rounded-2xl p-3 shadow-sm border border-neutral-100 animate-slide-up" style={{ animationDelay: '150ms' }}>
                    <h2 className="text-base md:text-lg font-bold text-neutral-800 mb-3 flex items-center gap-2">
                        <span>📋</span>
                        Licenças registadas
                    </h2>
                    <div className="flex flex-col gap-3">
                        <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400">🔍</span>
                            <input
                                type="text"
                                placeholder="Pesquisar escola..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full pl-11 pr-4 py-2.5 border-0 bg-neutral-50 rounded-xl focus:ring-2 focus:ring-emerald-500 transition-all text-sm"
                            />
                        </div>
                        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-hide">
                            <select
                                value={filterStatus}
                                onChange={(e) => setFilterStatus(e.target.value)}
                                className="flex-1 min-w-[120px] px-3 py-2 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-emerald-500 text-sm bg-white"
                            >
                                <option value="all">Todos Estados</option>
                                <option value="ativa">✅ Activas</option>
                                <option value="expirada">⏰ Expiradas</option>
                                <option value="suspensa">🚫 Suspensas</option>
                                <option value="cancelada">❌ Canceladas</option>
                            </select>
                            <select
                                value={filterPlano}
                                onChange={(e) => setFilterPlano(e.target.value)}
                                className="flex-1 min-w-[120px] px-3 py-2 border border-neutral-200 rounded-xl focus:ring-2 focus:ring-emerald-500 text-sm bg-white"
                            >
                                <option value="all">Todos Planos</option>
                                <option value="trimestral">Trimestral</option>
                                <option value="semestral">Semestral</option>
                                <option value="anual">Anual</option>
                            </select>
                        </div>
                    </div>
                </div>

                {/* License List */}
                <div className="animate-slide-up" style={{ animationDelay: '200ms' }}>
                    {/* Mobile Cards - Improved Layout */}
                    <div className="md:hidden space-y-3">
                        {filteredLicenses.map((license, index) => {
                            const escola = (license as any).escolas
                            const displayNome = license.instituicao_nome || escola?.nome || 'N/A'
                            const estadoEfectivo = effectiveLicenseEstado(license)
                            return (
                                <div
                                    key={license.id}
                                    className="bg-white rounded-2xl p-4 shadow-sm border border-neutral-100 animate-slide-up min-w-0"
                                    style={{ animationDelay: `${index * 30}ms` }}
                                >
                                    <div className="flex justify-between items-start gap-2 mb-3 min-w-0">
                                        <div className="flex-1 min-w-0">
                                            <p className="font-bold text-neutral-800 break-words leading-snug">{displayNome}</p>
                                            {license.tipo_instituicao && license.tipo_instituicao !== 'ESCOLA' && (
                                                <p className="text-[10px] text-primary-600 font-semibold">
                                                    {license.tipo_instituicao === 'DIRECAO_MUNICIPAL' ? 'Dir. Municipal' : 'Dir. Provincial'}
                                                </p>
                                            )}
                                            <p className="text-xs text-neutral-500 font-mono">{escola?.codigo_escola}</p>
                                        </div>
                                        <EstadoBadge estado={estadoEfectivo} />
                                    </div>
                                    <div className="space-y-2 text-sm mb-3">
                                        <div className="flex items-start justify-between gap-3 bg-neutral-50 rounded-lg p-2 min-w-0">
                                            <p className="text-neutral-500 text-xs shrink-0">Plano</p>
                                            <p className="font-semibold capitalize text-sm break-words leading-snug text-right">{license.plano}</p>
                                        </div>
                                        <div className="flex items-start justify-between gap-3 bg-neutral-50 rounded-lg p-2 min-w-0">
                                            <p className="text-neutral-500 text-xs shrink-0">Valor</p>
                                            <p className="font-semibold text-sm leading-snug text-right [overflow-wrap:anywhere]">
                                                {formatLicenseValor(license.valor)}
                                            </p>
                                        </div>
                                        <div className="flex items-start justify-between gap-3 bg-neutral-50 rounded-lg p-2 min-w-0">
                                            <p className="text-neutral-500 text-xs shrink-0">Validade</p>
                                            <p className="font-medium text-xs sm:text-sm leading-snug text-right [overflow-wrap:anywhere]">
                                                {formatDate(license.data_inicio)}
                                                <span className="text-neutral-400"> → </span>
                                                {formatDate(license.data_fim)}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex gap-2 pt-3 border-t border-neutral-100">
                                        {estadoEfectivo === 'ativa' ? (
                                            <button
                                                onClick={() => {
                                                    setSuspendingLicense(license)
                                                    setShowSuspendModal(true)
                                                }}
                                                className="flex-1 py-2.5 text-sm text-red-600 bg-red-50 rounded-xl font-medium touch-feedback"
                                            >
                                                Suspender
                                            </button>
                                        ) : estadoEfectivo === 'suspensa' ? (
                                            <button
                                                onClick={() => handleReactivate(license)}
                                                className="flex-1 py-2.5 text-sm text-green-600 bg-green-50 rounded-xl font-medium touch-feedback"
                                            >
                                                Reactivar
                                            </button>
                                        ) : null}
                                    </div>
                                </div>
                            )
                        })}

                        {filteredLicenses.length === 0 && (
                            <div className="text-center py-12 bg-white rounded-2xl shadow-sm border border-neutral-100">
                                <div className="w-16 h-16 mx-auto mb-4 bg-neutral-100 rounded-full flex items-center justify-center">
                                    <span className="text-3xl">📋</span>
                                </div>
                                <p className="text-neutral-700 font-medium">Nenhuma licença encontrada</p>
                                <p className="text-neutral-500 text-sm mt-2 px-6">
                                    {pendingApprovals.length > 0
                                        ? `Existem ${pendingApprovals.length} solicitação(ões) pendentes acima. Após aprovar, a licença aparece nesta lista.`
                                        : 'Pedidos de subscrição só criam licença depois da aprovação. Use "Nova Licença" para criar manualmente.'}
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-neutral-100 overflow-hidden">
                        <div className="overflow-x-auto">
                            <table className="table-excel w-full">
                                <thead>
                                    <tr>
                                        <th className="text-left">Instituição</th>
                                        <th className="text-center">Plano</th>
                                        <th className="text-left">Validade</th>
                                        <th className="text-right">Valor</th>
                                        <th className="text-center">Estado</th>
                                        <th className="text-right">Acções</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredLicenses.map((license) => {
                                        const escola = (license as any).escolas
                                        const displayNomeDt = license.instituicao_nome || escola?.nome || 'N/A'
                                        const estadoEfectivo = effectiveLicenseEstado(license)
                                        return (
                                            <tr key={license.id} className="hover:bg-neutral-50 transition-colors">
                                                <td className="text-left">
                                                    <div className="font-medium text-neutral-800">{displayNomeDt}</div>
                                                    {license.tipo_instituicao && license.tipo_instituicao !== 'ESCOLA' && (
                                                        <div className="text-[10px] text-primary-600 font-semibold">
                                                            {license.tipo_instituicao === 'DIRECAO_MUNICIPAL' ? 'Dir. Municipal' : 'Dir. Provincial'}
                                                        </div>
                                                    )}
                                                    <div className="text-xs text-neutral-500 font-mono">{escola?.codigo_escola}</div>
                                                </td>
                                                <td className="text-center">
                                                    <PlanoBadge plano={license.plano} />
                                                </td>
                                                <td className="text-left text-sm text-neutral-600">
                                                    {formatDate(license.data_inicio)} - {formatDate(license.data_fim)}
                                                </td>
                                                <td className="text-right text-sm font-semibold text-neutral-800">
                                                    {formatLicenseValor(license.valor)}
                                                </td>
                                                <td className="text-center">
                                                    <EstadoBadge estado={estadoEfectivo} />
                                                </td>
                                                <td className="text-right">
                                                    {estadoEfectivo === 'ativa' ? (
                                                        <button
                                                            onClick={() => {
                                                                setSuspendingLicense(license)
                                                                setShowSuspendModal(true)
                                                            }}
                                                            className="px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 rounded-lg font-medium transition-colors"
                                                        >
                                                            Suspender
                                                        </button>
                                                    ) : estadoEfectivo === 'suspensa' ? (
                                                        <button
                                                            onClick={() => handleReactivate(license)}
                                                            className="px-3 py-1.5 text-sm text-green-600 hover:bg-green-50 rounded-lg font-medium transition-colors"
                                                        >
                                                            Reactivar
                                                        </button>
                                                    ) : null}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                        {filteredLicenses.length === 0 && (
                            <div className="text-center py-12">
                                <div className="w-16 h-16 mx-auto mb-4 bg-neutral-100 rounded-full flex items-center justify-center">
                                    <span className="text-3xl">📋</span>
                                </div>
                                <p className="text-neutral-700 font-medium">Nenhuma licença encontrada</p>
                                <p className="text-neutral-500 text-sm mt-2">
                                    {pendingApprovals.length > 0
                                        ? `Existem ${pendingApprovals.length} solicitação(ões) pendentes acima. Após aprovar, a licença aparece nesta lista.`
                                        : 'Pedidos de subscrição só criam licença depois da aprovação. Use "Nova Licença" para criar manualmente.'}
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Create License Modal */}
            {showCreateModal && (
                <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in">
                    <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" aria-hidden="true" />
                    <div className="relative bg-white w-full max-w-auth sm:rounded-2xl rounded-t-2xl shadow-2xl shadow-slate-900/15 border border-slate-200/80 p-4 sm:p-5 animate-slide-up max-h-[min(88vh,32rem)] overflow-y-auto">
                        <div className="w-10 h-1 bg-neutral-300 rounded-full mx-auto mb-3 sm:hidden" />

                        <div className="flex items-center gap-2.5 mb-3">
                            <div className="w-9 h-9 bg-emerald-100 rounded-lg flex items-center justify-center flex-shrink-0">
                                <span className="text-lg">✨</span>
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-base font-semibold text-neutral-800 tracking-tight">Nova Licença</h2>
                                <p className="text-xs text-neutral-500">Criação manual</p>
                            </div>
                        </div>

                        <div className="space-y-3">
                            <div>
                                <label className="block text-xs font-medium text-neutral-700 mb-1">Escola *</label>
                                <select
                                    value={selectedEscola}
                                    onChange={(e) => {
                                        const id = e.target.value
                                        setSelectedEscola(id)
                                        void applyResolvedValorForCreate(id, selectedPlano)
                                    }}
                                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg focus:ring-2 focus:ring-emerald-500 text-sm"
                                >
                                    <option value="">Seleccione uma escola</option>
                                    {escolas.map(escola => (
                                        <option key={escola.id} value={escola.id}>
                                            {escola.nome} ({escola.codigo_escola})
                                        </option>
                                    ))}
                                </select>
                                {selectedEscola && (
                                    <p className="mt-1 text-[11px] text-emerald-700">
                                        Catálogo: {SEGMENTO_PRECIFICACAO_LABELS[createSegmento]}
                                    </p>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                    <label className="block text-xs font-medium text-neutral-700 mb-1">Plano *</label>
                                    <select
                                        value={selectedPlano}
                                        onChange={(e) => {
                                            const plano = e.target.value as PlanoLicenca
                                            setSelectedPlano(plano)
                                            void applyResolvedValorForCreate(selectedEscola, plano)
                                        }}
                                        className="w-full px-3 py-2 border border-neutral-300 rounded-lg focus:ring-2 focus:ring-emerald-500 text-sm"
                                    >
                                        {pricesForCreate.length > 0 ? (
                                            pricesForCreate.map(price => (
                                                <option key={price.id} value={price.plano}>
                                                    {PLANO_ASSINATURA_LABELS[price.plano] || price.plano}
                                                </option>
                                            ))
                                        ) : (
                                            planosAssinaturaForSegmento(createSegmento).map((plano) => (
                                                <option key={plano} value={plano}>
                                                    {PLANO_ASSINATURA_LABELS[plano]}
                                                </option>
                                            ))
                                        )}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-neutral-700 mb-1">Valor (AOA)</label>
                                    <input
                                        type="number"
                                        value={customValor}
                                        onChange={(e) => setCustomValor(e.target.value)}
                                        placeholder="Padrão"
                                        className="w-full px-3 py-2 border border-neutral-300 rounded-lg focus:ring-2 focus:ring-emerald-500 text-sm"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-neutral-700 mb-1">Motivo</label>
                                <input
                                    type="text"
                                    value={createMotivo}
                                    onChange={(e) => setCreateMotivo(e.target.value)}
                                    placeholder="Opcional — motivo da criação"
                                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg focus:ring-2 focus:ring-emerald-500 text-sm"
                                />
                            </div>
                        </div>

                        <div className="flex gap-2 mt-4">
                            <button
                                onClick={() => setShowCreateModal(false)}
                                className="flex-1 px-3 py-2.5 border border-neutral-300 rounded-lg text-sm font-medium text-neutral-700 hover:bg-neutral-50 transition-all min-h-touch"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleCreateLicense}
                                disabled={creating || !selectedEscola}
                                className="flex-1 px-3 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 text-white rounded-lg text-sm font-semibold disabled:opacity-50 transition-all touch-feedback min-h-touch"
                            >
                                {creating ? 'A criar...' : '✓ Criar'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Suspend Modal */}
            {showSuspendModal && suspendingLicense && (
                <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-50 animate-fade-in">
                    <div className="bg-white w-full md:max-w-md md:rounded-2xl rounded-t-3xl p-6 md:mx-4 animate-slide-up">
                        <div className="w-12 h-1 bg-neutral-300 rounded-full mx-auto mb-4 md:hidden" />

                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-12 h-12 bg-red-100 rounded-xl flex items-center justify-center">
                                <span className="text-2xl">🚫</span>
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-xl font-bold text-neutral-800">Suspender Licença</h2>
                                <p className="text-sm text-neutral-500 break-words">
                                    {(suspendingLicense as any).escolas?.nome || suspendingLicense.instituicao_nome}
                                </p>
                            </div>
                        </div>

                        <div className="bg-red-50 border border-red-200 rounded-xl p-3 mb-4">
                            <p className="text-sm text-red-800">
                                ⚠️ A escola perderá acesso ao sistema até a licença ser reactivada.
                            </p>
                        </div>

                        <div className="mb-4">
                            <label className="block text-sm font-medium text-neutral-700 mb-2">Motivo *</label>
                            <textarea
                                value={suspendMotivo}
                                onChange={(e) => setSuspendMotivo(e.target.value)}
                                rows={3}
                                className="w-full px-4 py-3 border border-neutral-300 rounded-xl focus:ring-2 focus:ring-red-500 text-sm"
                                placeholder="Descreva o motivo..."
                            />
                        </div>

                        <div className="flex gap-3">
                            <button
                                onClick={() => {
                                    setShowSuspendModal(false)
                                    setSuspendingLicense(null)
                                    setSuspendMotivo('')
                                }}
                                className="flex-1 px-4 py-3 border border-neutral-300 rounded-xl font-medium text-neutral-700 hover:bg-neutral-50 transition-all"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleSuspend}
                                disabled={!suspendMotivo.trim()}
                                className="flex-1 px-4 py-3 bg-gradient-to-r from-red-500 to-red-600 text-white rounded-xl font-semibold disabled:opacity-50 transition-all touch-feedback"
                            >
                                Suspender
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Price Edit Modal */}
            <PriceEditModal
                price={editingPrice}
                isOpen={showPriceEditModal}
                onClose={() => {
                    setShowPriceEditModal(false)
                    setEditingPrice(null)
                }}
                onSave={async (id, updates) => {
                    await updatePrice(id, updates)
                    const updatedPrices = await fetchPrices()
                    setPrices(updatedPrices)
                }}
            />

            {/* Approval Modal */}
            {showApprovalModal && approvingTransaction && (
                <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-50 animate-fade-in">
                    <div className="bg-white w-full md:max-w-md md:rounded-2xl rounded-t-3xl p-6 md:mx-4 animate-slide-up">
                        <div className="w-12 h-1 bg-neutral-300 rounded-full mx-auto mb-4 md:hidden" />

                        <h2 className="text-xl font-bold text-neutral-800 mb-4">✓ Aprovar Assinatura</h2>

                        <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-4">
                            <p className="text-sm text-green-800 mb-2">
                                <strong>{approvingTransaction.tipo_instituicao === 'DIRECAO_MUNICIPAL' ? 'Dir. Municipal' : approvingTransaction.tipo_instituicao === 'DIRECAO_PROVINCIAL' ? 'Dir. Provincial' : 'Escola'}:</strong>{' '}
                                {approvingTransaction.instituicao_nome || (approvingTransaction as any).escolas?.nome}
                            </p>
                            <p className="text-sm text-green-800 mb-2">
                                <strong>Referência:</strong> {approvingTransaction.metadata?.reference}
                            </p>
                            <p className="text-sm text-green-800">
                                <strong>Valor:</strong> {formatCurrency(approvingTransaction.valor)}
                            </p>
                        </div>

                        <div className="mb-4">
                            <label className="block text-sm font-medium text-neutral-700 mb-2">
                                Plano
                            </label>
                            <select
                                value={approvalPlano}
                                onChange={(e) => setApprovalPlano(e.target.value as PlanoLicenca)}
                                className="w-full px-4 py-3 border border-neutral-300 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                            >
                                {planosAssinaturaForSegmento(
                                    segmentoPrecificacaoFromConfig(
                                        (escolas.find(
                                            (e) =>
                                                e.id === approvingTransaction.escola_id ||
                                                e.id === approvingTransaction.instituicao_id,
                                        ) as { configuracoes?: Record<string, unknown> } | undefined)
                                            ?.configuracoes,
                                    ),
                                ).map((plano) => (
                                    <option key={plano} value={plano}>
                                        {PLANO_ASSINATURA_LABELS[plano]}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="mb-6">
                            <label className="block text-sm font-medium text-neutral-700 mb-2">
                                Observações (opcional)
                            </label>
                            <textarea
                                value={approvalMotivo}
                                onChange={(e) => setApprovalMotivo(e.target.value)}
                                placeholder="Ex: Pagamento confirmado via transferência bancária"
                                rows={3}
                                className="w-full px-4 py-3 border border-neutral-300 rounded-xl focus:ring-2 focus:ring-primary-500 focus:border-primary-500 resize-none"
                            />
                        </div>

                        <div className="flex gap-3">
                            <button
                                onClick={() => {
                                    setShowApprovalModal(false)
                                    setApprovingTransaction(null)
                                    setApprovalMotivo('')
                                }}
                                className="flex-1 px-4 py-3 border border-neutral-300 rounded-xl font-medium text-neutral-700 hover:bg-neutral-50 transition-all"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleApprove}
                                disabled={approving}
                                className="flex-1 px-4 py-3 bg-gradient-to-r from-green-500 to-green-600 text-white rounded-xl font-semibold disabled:opacity-50 transition-all"
                            >
                                {approving ? 'Aprovando...' : '✓ Aprovar'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Reject Modal */}
            {showRejectModal && rejectingTransaction && (
                <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-50 animate-fade-in">
                    <div className="bg-white w-full md:max-w-md md:rounded-2xl rounded-t-3xl p-6 md:mx-4 animate-slide-up">
                        <div className="w-12 h-1 bg-neutral-300 rounded-full mx-auto mb-4 md:hidden" />

                        <h2 className="text-xl font-bold text-neutral-800 mb-4">✗ Rejeitar Solicitação</h2>

                        <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-4">
                            <p className="text-sm text-red-800 mb-2">
                                <strong>Escola:</strong> {(rejectingTransaction as any).escolas?.nome}
                            </p>
                            <p className="text-sm text-red-800">
                                <strong>Referência:</strong> {rejectingTransaction.metadata?.reference}
                            </p>
                        </div>

                        <div className="mb-6">
                            <label className="block text-sm font-medium text-neutral-700 mb-2">
                                Motivo da Rejeição *
                            </label>
                            <textarea
                                value={rejectMotivo}
                                onChange={(e) => setRejectMotivo(e.target.value)}
                                placeholder="Ex: Comprovativo inválido, valor incorreto, etc."
                                rows={3}
                                className="w-full px-4 py-3 border border-neutral-300 rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 resize-none"
                            />
                        </div>

                        <div className="flex gap-3">
                            <button
                                onClick={() => {
                                    setShowRejectModal(false)
                                    setRejectingTransaction(null)
                                    setRejectMotivo('')
                                }}
                                className="flex-1 px-4 py-3 border border-neutral-300 rounded-xl font-medium text-neutral-700 hover:bg-neutral-50 transition-all"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleReject}
                                disabled={!rejectMotivo.trim()}
                                className="flex-1 px-4 py-3 bg-gradient-to-r from-red-500 to-red-600 text-white rounded-xl font-semibold disabled:opacity-50 transition-all"
                            >
                                ✗ Rejeitar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

// Helper Components
const StatCard: React.FC<{ icon: string; title: string; value: number | string; color: string; isText?: boolean }> = ({ icon, title, value, color }) => {
    const colorMap: Record<string, string> = {
        primary: 'text-blue-600',
        green: 'text-emerald-600',
        yellow: 'text-amber-600',
        red: 'text-red-600',
        purple: 'text-purple-600'
    }

    return (
        <div className="bg-white rounded-2xl p-3 md:p-4 shadow-sm border border-neutral-100 hover:shadow-md transition-shadow min-w-0 h-full overflow-visible">
            <div className="flex items-center gap-1.5 mb-1 min-w-0">
                <span className="text-base md:text-lg shrink-0">{icon}</span>
                <span className="text-xs text-neutral-500 font-medium leading-tight break-words">{title}</span>
            </div>
            <p className={`text-[clamp(0.95rem,4vw,1.25rem)] md:text-xl font-bold ${colorMap[color]} leading-tight [overflow-wrap:anywhere]`}>
                {value}
            </p>
        </div>
    )
}

const PlanoBadge: React.FC<{ plano: string }> = ({ plano }) => {
    const colors: Record<string, string> = {
        trimestral: 'bg-blue-100 text-blue-700',
        semestral: 'bg-purple-100 text-purple-700',
        anual: 'bg-emerald-100 text-emerald-700'
    }

    return (
        <span className={`px-2.5 py-1 text-xs font-semibold rounded-full capitalize ${colors[plano] || 'bg-neutral-100 text-neutral-600'}`}>
            {plano}
        </span>
    )
}

const EstadoBadge: React.FC<{ estado: string }> = ({ estado }) => {
    const config: Record<string, { bg: string, text: string, icon: string }> = {
        ativa: { bg: 'bg-emerald-100', text: 'text-emerald-700', icon: '✅' },
        expirada: { bg: 'bg-amber-100', text: 'text-amber-700', icon: '⏰' },
        suspensa: { bg: 'bg-red-100', text: 'text-red-700', icon: '🚫' },
        cancelada: { bg: 'bg-neutral-100', text: 'text-neutral-600', icon: '❌' }
    }

    const { bg, text, icon } = config[estado] || config.cancelada

    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 ${bg} ${text} text-[11px] sm:text-xs font-semibold rounded-full shrink-0`}>
            <span className="shrink-0">{icon}</span>
            <span className="capitalize">{estado}</span>
        </span>
    )
}

export default LicenseManagement

