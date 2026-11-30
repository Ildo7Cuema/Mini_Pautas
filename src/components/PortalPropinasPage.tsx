/*
component-meta:
  name: PortalPropinasPage
  description: Portal de propinas para ALUNO e ENCARREGADO — lista meses em dívida e permite pagar online
  responsive: true
  tested-on: [360x800, 768x1024]
*/

import React, { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import {
    isEscolaPropinasOnlineEnabled,
    createTuitionOnlinePayment,
    getEscolaGpoConfig,
    listOpenTuitionMonths,
    waitForOnlineTuitionReceipt,
    imprimirFacturaReciboAGT,
    type TuitionMonthStatus,
} from '../utils/escolaGpo'
import { formatarValor, getNomeMes } from '../utils/tuitionPayments'
import { formatDocumentoFr } from '../utils/receiptGenerator'
import { PaymentIframeModal } from './PaymentIframeModal'
import type { AlunoProfile } from '../types'

// ── helpers ────────────────────────────────────────────────────────────────

function AlunoCard({
    aluno,
    onNavigate,
}: {
    aluno: AlunoProfile
    onNavigate: (alunoId: string) => void
}) {
    return (
        <button
            onClick={() => onNavigate(aluno.id)}
            className="w-full text-left flex items-center gap-4 p-4 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors shadow-sm"
        >
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-primary-500 to-primary-700 flex items-center justify-center text-white font-bold text-base shadow-sm flex-shrink-0">
                {aluno.nome_completo
                    .split(' ')
                    .slice(0, 2)
                    .map((n) => n[0])
                    .join('')}
            </div>
            <div className="flex-1 min-w-0">
                <p className="font-semibold text-slate-900 truncate">{aluno.nome_completo}</p>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {aluno.turma?.nome || 'Turma'} · Nº {aluno.numero_processo}
                </p>
            </div>
            <svg className="w-4 h-4 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
        </button>
    )
}

// ── Main page ───────────────────────────────────────────────────────────────

export const PortalPropinasPage: React.FC = () => {
    const { isAluno, isEncarregado, alunoProfile, encarregadoProfile } = useAuth()

    const [selectedAlunoId, setSelectedAlunoId] = useState<string | null>(null)
    const [onlineEnabled, setOnlineEnabled] = useState(false)
    const [months, setMonths] = useState<TuitionMonthStatus[]>([])
    const [loadingMonths, setLoadingMonths] = useState(false)
    const [payingMes, setPayingMes] = useState<number | null>(null)
    const [paymentError, setPaymentError] = useState<string | null>(null)
    const [paymentSuccess, setPaymentSuccess] = useState<string | null>(null)
    const [iframePaymentUrl, setIframePaymentUrl] = useState<string | null>(null)
    const [modoIntegracao, setModoIntegracao] = useState<'api' | 'webframe'>('api')
    const [awaitingFrMes, setAwaitingFrMes] = useState<number | null>(null)
    const [lastFr, setLastFr] = useState<{
        pagamento_propina_id: string
        numero_recibo?: string
        mes: number
        ano: number
    } | null>(null)
    const [printingFr, setPrintingFr] = useState(false)
    const [currentYear] = useState(new Date().getFullYear())

    // All alunos visible to the current user
    const allAlunos: AlunoProfile[] = isAluno && alunoProfile
        ? [alunoProfile]
        : isEncarregado && encarregadoProfile
        ? encarregadoProfile.alunos_associados
        : []

    // If only one aluno, auto-select
    useEffect(() => {
        if (allAlunos.length === 1 && !selectedAlunoId) {
            setSelectedAlunoId(allAlunos[0].id)
        }
    }, [allAlunos.length])

    const selectedAluno = allAlunos.find((a) => a.id === selectedAlunoId) || null

    // Load data when aluno is selected
    useEffect(() => {
        if (!selectedAluno) return
        const escolaId = selectedAluno.escola?.id || selectedAluno.turma?.escola_id || ''
        if (!escolaId) return

        setLoadingMonths(true)
        setPaymentError(null)
        setPaymentSuccess(null)

        Promise.all([
            isEscolaPropinasOnlineEnabled(escolaId),
            listOpenTuitionMonths(selectedAluno.id, escolaId, currentYear),
            getEscolaGpoConfig(escolaId).catch(() => null),
        ])
            .then(([enabled, monthList, gpoCfg]) => {
                setOnlineEnabled(enabled)
                setMonths(monthList)
                setModoIntegracao(
                    gpoCfg?.modo_integracao === 'webframe' || (gpoCfg?.modo_integracao as string) === 'iframe'
                        ? 'webframe'
                        : 'api',
                )
            })
            .catch((e) => setPaymentError(e instanceof Error ? e.message : 'Erro ao carregar propinas'))
            .finally(() => setLoadingMonths(false))
    }, [selectedAlunoId, currentYear])

    async function finalizeFrAfterPayment(mes: number) {
        if (!selectedAluno) return
        const escolaId = selectedAluno.escola?.id || selectedAluno.turma?.escola_id || ''
        setAwaitingFrMes(mes)
        setPaymentSuccess('A confirmar pagamento e emitir Factura-Recibo AGT…')
        try {
            const fr = await waitForOnlineTuitionReceipt({
                aluno_id: selectedAluno.id,
                mes_referencia: mes,
                ano_referencia: currentYear,
            })
            if (fr) {
                setLastFr({
                    pagamento_propina_id: fr.pagamento_propina_id,
                    numero_recibo: fr.numero_recibo,
                    mes,
                    ano: currentYear,
                })
                setPaymentSuccess(
                    `Pagamento confirmado. Factura-Recibo emitida${
                        fr.numero_recibo ? ` (${fr.numero_recibo})` : ''
                    }. Pode imprimir.`,
                )
                const months = await listOpenTuitionMonths(selectedAluno.id, escolaId, currentYear)
                setMonths(months)
            } else {
                setPaymentError(
                    'Pagamento pode ter sido aceite, mas a Factura-Recibo ainda não está disponível. Actualize daqui a momentos.',
                )
            }
        } catch (e) {
            setPaymentError(e instanceof Error ? e.message : 'Erro ao obter Factura-Recibo')
        } finally {
            setAwaitingFrMes(null)
        }
    }

    async function handlePrintFr(pagamentoId: string, via: 'original' | 'segunda' = 'original') {
        if (!selectedAluno) return
        const escolaId = selectedAluno.escola?.id || selectedAluno.turma?.escola_id || ''
        if (!escolaId) return
        setPrintingFr(true)
        setPaymentError(null)
        try {
            await imprimirFacturaReciboAGT(pagamentoId, escolaId, via)
            setPaymentSuccess(
                via === 'original'
                    ? 'Factura-Recibo (Original) gerada para impressão.'
                    : 'Factura-Recibo (2.ª via) gerada para impressão.',
            )
        } catch (e) {
            setPaymentError(e instanceof Error ? e.message : 'Erro ao imprimir Factura-Recibo')
        } finally {
            setPrintingFr(false)
        }
    }

    async function handlePayOnline(mes: number) {
        if (!selectedAluno) return
        const escolaId = selectedAluno.escola?.id || selectedAluno.turma?.escola_id || ''
        if (!escolaId) return

        setPayingMes(mes)
        setPaymentError(null)
        setPaymentSuccess(null)
        setLastFr(null)

        try {
            const result = await createTuitionOnlinePayment({
                aluno_id: selectedAluno.id,
                mes_referencia: mes,
                ano_referencia: currentYear,
            })
            if (result.payment_url) {
                const modo =
                    result.modo_integracao === 'webframe' ||
                    (result.modo_integracao as string) === 'iframe' ||
                    modoIntegracao === 'webframe'
                        ? 'webframe'
                        : 'api'
                if (modo === 'webframe') {
                    setIframePaymentUrl(result.payment_url)
                    setAwaitingFrMes(mes)
                    setPaymentSuccess(
                        result.message ||
                            `Conclua o pagamento de ${getNomeMes(mes)} no Webframe. A Factura-Recibo será emitida automaticamente.`,
                    )
                } else {
                    // API redirect — after return user refreshes; start polling in background before leave
                    void finalizeFrAfterPayment(mes)
                    window.location.href = result.payment_url
                }
            }
        } catch (e) {
            setPaymentError(e instanceof Error ? e.message : 'Erro ao iniciar pagamento')
        } finally {
            setPayingMes(null)
        }
    }

    // ── Empty state ──────────────────────────────────────────────────────────
    if (!isAluno && !isEncarregado) {
        return (
            <div className="min-h-[60vh] flex items-center justify-center p-6 text-center">
                <p className="text-slate-500">Acesso restrito a alunos e encarregados.</p>
            </div>
        )
    }

    // ── Aluno selector (encarregado with multiple children) ──────────────────
    if (!selectedAlunoId && allAlunos.length > 1) {
        return (
            <div className="space-y-6 pb-24 md:pb-0 max-w-lg mx-auto px-4 pt-6">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Propinas</h1>
                    <p className="text-slate-500 mt-1">Seleccione o educando</p>
                </div>
                <div className="space-y-3">
                    {allAlunos.map((a) => (
                        <AlunoCard key={a.id} aluno={a} onNavigate={setSelectedAlunoId} />
                    ))}
                </div>
            </div>
        )
    }

    // ── Propinas list ────────────────────────────────────────────────────────
    const alunoNome = selectedAluno?.nome_completo || ''
    const pendentes = months.filter((m) => !m.pago)
    const pagas = months.filter((m) => m.pago)

    return (
        <div className="space-y-6 pb-24 md:pb-0">
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Propinas</h1>
                    {alunoNome && (
                        <p className="text-slate-500 mt-1 text-sm">
                            {alunoNome} · {currentYear}
                        </p>
                    )}
                </div>
                {/* Back button for encarregado with multiple children */}
                {isEncarregado && allAlunos.length > 1 && (
                    <button
                        onClick={() => setSelectedAlunoId(null)}
                        className="flex items-center gap-1 text-sm text-primary-600 font-medium hover:underline"
                    >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                        </svg>
                        Voltar
                    </button>
                )}
            </div>

            {/* Alerts */}
            {paymentError && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700">
                    {paymentError}
                </div>
            )}
            {paymentSuccess && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-sm text-emerald-700">
                    {paymentSuccess}
                </div>
            )}

            {/* Online payment not available notice */}
            {!loadingMonths && !onlineEnabled && (
                <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-2xl text-sm text-amber-800">
                    <svg className="w-5 h-5 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                    </svg>
                    <p>
                        O pagamento online não está disponível nesta escola. Efectue o pagamento na
                        secretaria ou tesouraria da escola.
                    </p>
                </div>
            )}

            {/* Loading */}
            {loadingMonths && (
                <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                        <div key={i} className="h-16 bg-slate-100 rounded-2xl animate-pulse" />
                    ))}
                </div>
            )}

            {/* Months in debt */}
            {!loadingMonths && pendentes.length > 0 && (
                <section>
                    <h2 className="text-sm font-semibold text-slate-600 uppercase tracking-wide mb-3">
                        Em Dívida ({pendentes.length})
                    </h2>
                    <div className="space-y-3">
                        {pendentes.map((m) => (
                            <div
                                key={m.mes}
                                className="flex items-center justify-between gap-3 p-4 bg-white rounded-2xl border border-slate-200 shadow-sm"
                            >
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center flex-shrink-0">
                                        <svg
                                            className="w-5 h-5 text-red-500"
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                        >
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                                            />
                                        </svg>
                                    </div>
                                    <div>
                                        <p className="font-semibold text-slate-900 text-sm">
                                            {getNomeMes(m.mes)} {m.ano}
                                        </p>
                                        <p className="text-xs text-red-600 font-medium mt-0.5">
                                            {m.online_pendente
                                                ? 'Pagamento em processamento…'
                                                : `Em dívida: ${formatarValor(m.valor_devido)}`}
                                        </p>
                                    </div>
                                </div>

                                {onlineEnabled && !m.pago && !m.online_pendente ? (
                                    <button
                                        onClick={() => handlePayOnline(m.mes)}
                                        disabled={payingMes === m.mes}
                                        className="flex-shrink-0 inline-flex items-center gap-1.5 px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white text-xs font-semibold rounded-xl transition-colors"
                                    >
                                        {payingMes === m.mes ? (
                                            <>
                                                <svg className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
                                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                                                </svg>
                                                A processar…
                                            </>
                                        ) : (
                                            <>
                                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                                                </svg>
                                                Pagar Online
                                            </>
                                        )}
                                    </button>
                                ) : m.online_pendente ? (
                                    <span className="flex-shrink-0 text-xs text-amber-600 font-medium px-3 py-1.5 bg-amber-50 rounded-xl border border-amber-200">
                                        Pendente
                                    </span>
                                ) : null}
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {/* Paid months */}
            {!loadingMonths && pagas.length > 0 && (
                <section>
                    <h2 className="text-sm font-semibold text-slate-600 uppercase tracking-wide mb-3">
                        Pagos ({pagas.length})
                    </h2>
                    <div className="space-y-2">
                        {pagas.map((m) => (
                            <div
                                key={m.mes}
                                className="flex items-center justify-between gap-3 px-4 py-3 bg-white rounded-2xl border border-slate-100"
                            >
                                <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-xl bg-emerald-100 flex items-center justify-center flex-shrink-0">
                                        <svg
                                            className="w-4 h-4 text-emerald-600"
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                        >
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M5 13l4 4L19 7"
                                            />
                                        </svg>
                                    </div>
                                    <p className="text-sm text-slate-700 font-medium">
                                        {getNomeMes(m.mes)} {m.ano}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs text-emerald-700 font-semibold">
                                        {formatarValor(m.valor_pago)}
                                    </span>
                                    {m.pagamento_propina_id && (
                                        <button
                                            type="button"
                                            disabled={printingFr}
                                            onClick={() =>
                                                handlePrintFr(m.pagamento_propina_id!, 'segunda')
                                            }
                                            className="text-xs font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 border border-primary-200 px-2.5 py-1 rounded-lg disabled:opacity-60"
                                            title={
                                                m.numero_recibo
                                                    ? `Imprimir FR ${m.numero_recibo}`
                                                    : 'Imprimir Factura-Recibo'
                                            }
                                        >
                                            Imprimir FR
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {/* All clear */}
            {!loadingMonths && months.length > 0 && pendentes.length === 0 && (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                    <div className="w-16 h-16 rounded-2xl bg-emerald-100 flex items-center justify-center">
                        <svg className="w-8 h-8 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                    </div>
                    <p className="font-bold text-slate-900">Propinas em dia!</p>
                    <p className="text-sm text-slate-500">Todos os meses estão pagos até à data.</p>
                </div>
            )}

            {/* No data */}
            {!loadingMonths && months.length === 0 && !paymentError && (
                <div className="text-center py-10 text-slate-500 text-sm">
                    Sem dados de propinas para {currentYear}.
                </div>
            )}

            {/* FR emitida após GPO */}
            {lastFr && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
                    <p className="text-sm font-semibold text-emerald-900">
                        Factura-Recibo AGT emitida
                    </p>
                    <p className="text-xs text-emerald-800">
                        {getNomeMes(lastFr.mes)} {lastFr.ano}
                        {lastFr.numero_recibo
                            ? ` · ${formatDocumentoFr(lastFr.numero_recibo, lastFr.ano, 'FR').numeroExibicao}`
                            : ''}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            disabled={printingFr}
                            onClick={() => handlePrintFr(lastFr.pagamento_propina_id, 'original')}
                            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-60"
                        >
                            {printingFr ? 'A gerar PDF…' : 'Imprimir Original (FR)'}
                        </button>
                        <button
                            type="button"
                            disabled={printingFr}
                            onClick={() => handlePrintFr(lastFr.pagamento_propina_id, 'segunda')}
                            className="px-4 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-60"
                        >
                            2.ª via
                        </button>
                    </div>
                    <p className="text-[11px] text-emerald-700/80">
                        Documento alinhado ao DP 71/25 (Factura-Recibo) — Original na 1.ª impressão;
                        reimpressões como 2.ª via.
                    </p>
                </div>
            )}

            {(awaitingFrMes != null || printingFr) && !lastFr && (
                <p className="text-xs text-slate-500 text-center">
                    {printingFr
                        ? 'A gerar PDF da Factura-Recibo…'
                        : 'A aguardar confirmação do GPO e emissão da Factura-Recibo…'}
                </p>
            )}

            {iframePaymentUrl && (
                <PaymentIframeModal
                    url={iframePaymentUrl}
                    title="Pagamento de Propinas"
                    onClose={() => {
                        setIframePaymentUrl(null)
                        const mes = awaitingFrMes
                        if (mes != null) {
                            void finalizeFrAfterPayment(mes)
                        } else if (selectedAlunoId) {
                            const aluno = allAlunos.find((a) => a.id === selectedAlunoId)
                            const escolaId = aluno?.escola?.id || aluno?.turma?.escola_id || ''
                            if (escolaId && selectedAlunoId) {
                                listOpenTuitionMonths(selectedAlunoId, escolaId, currentYear)
                                    .then(setMonths)
                                    .catch(() => undefined)
                            }
                        }
                    }}
                />
            )}
        </div>
    )
}

export default PortalPropinasPage
