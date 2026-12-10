/**
 * @component SuperAdminRecibos
 * @description Facturas-recibo de assinaturas/licenças pagas pelas instituições
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
    eliminarReciboSuperAdmin,
    fetchSuperAdminRecibos,
    persistLicenseFrMetaOnTransaction,
    type SuperAdminReciboAssinatura,
    type SuperAdminReciboEstadoFilter,
} from '../utils/superadmin'
import {
    ensureLicenseFrMeta,
    generateLicenseReceiptPDF,
    SOFTWARE_HOUSE,
} from '../utils/licenseReceiptGenerator'
import { PLANO_ASSINATURA_LABELS, TIPO_INSTITUICAO_LABELS } from '../utils/license'
import type { PlanoLicenca, TipoInstituicaoAssinatura, TransacaoPagamento } from '../types'

export const SuperAdminRecibos: React.FC = () => {
    const [recibos, setRecibos] = useState<SuperAdminReciboAssinatura[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [estado, setEstado] = useState<SuperAdminReciboEstadoFilter>('sucesso')
    const [tipoInstituicao, setTipoInstituicao] = useState('')
    const [search, setSearch] = useState('')
    const [searchApplied, setSearchApplied] = useState('')
    const [selected, setSelected] = useState<SuperAdminReciboAssinatura | null>(null)
    const [motivo, setMotivo] = useState('')
    const [confirmChecked, setConfirmChecked] = useState(false)
    const [busy, setBusy] = useState(false)
    const [printingId, setPrintingId] = useState<string | null>(null)
    const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

    const loadRecibos = useCallback(async () => {
        try {
            setLoading(true)
            setError(null)
            const data = await fetchSuperAdminRecibos({
                estado,
                tipoInstituicao: tipoInstituicao || undefined,
                search: searchApplied || undefined,
                limit: 150,
            })
            setRecibos(data)
        } catch (err) {
            console.error('Error loading subscription receipts:', err)
            const message = err instanceof Error ? err.message : 'Erro ao carregar recibos de assinatura'
            setError(
                /listar_recibos_assinatura_admin|schema cache/i.test(message)
                    ? 'Listagem via fallback. Para a RPC completa: npm run db:apply-superadmin-recibos'
                    : message
            )
        } finally {
            setLoading(false)
        }
    }, [estado, tipoInstituicao, searchApplied])

    useEffect(() => {
        loadRecibos()
    }, [loadRecibos])

    const stats = useMemo(() => {
        const sucesso = recibos.filter((r) => r.estado === 'sucesso')
        const total = sucesso.reduce((sum, r) => sum + Number(r.valor || 0), 0)
        return { count: recibos.length, sucesso: sucesso.length, totalSucesso: total }
    }, [recibos])

    const formatCurrency = (valor: number) =>
        new Intl.NumberFormat('pt-AO', {
            style: 'currency',
            currency: 'AOA',
            minimumFractionDigits: 2,
        }).format(valor)

    const formatDate = (dateString?: string | null) => {
        if (!dateString) return '—'
        return new Date(dateString).toLocaleString('pt-AO', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        })
    }

    const planoLabel = (plano?: string | null) => {
        if (!plano) return '—'
        return PLANO_ASSINATURA_LABELS[plano as PlanoLicenca] || plano
    }

    const tipoLabel = (tipo?: string | null) => {
        if (!tipo) return 'Instituição'
        return TIPO_INSTITUICAO_LABELS[tipo as TipoInstituicaoAssinatura] || tipo
    }

    const metodoLabel = (row: SuperAdminReciboAssinatura) => {
        const m = row.metodo_pagamento || row.provider
        const map: Record<string, string> = {
            numerario: 'Numerário',
            transferencia: 'Transferência',
            referencia: 'Referência',
            multicaixa_express: 'Multicaixa Express',
            emis_gpo: 'Online GPO',
            manual: 'Manual',
            proxypay: 'ProxyPay',
            appypay: 'AppyPay',
        }
        return map[String(m)] || String(m || '—')
    }

    const estadoBadge = (estadoRow: string) => {
        const styles: Record<string, string> = {
            sucesso: 'bg-emerald-100 text-emerald-800',
            pendente: 'bg-amber-100 text-amber-800',
            processando: 'bg-blue-100 text-blue-800',
            falha: 'bg-red-100 text-red-800',
            cancelado: 'bg-neutral-200 text-neutral-700',
            reembolsado: 'bg-violet-100 text-violet-800',
        }
        return styles[estadoRow] || 'bg-neutral-100 text-neutral-700'
    }

    const toTransacao = (row: SuperAdminReciboAssinatura): TransacaoPagamento =>
        ({
            id: row.id,
            licenca_id: row.licenca_id || undefined,
            escola_id: row.escola_id || null,
            provider: row.provider as TransacaoPagamento['provider'],
            provider_transaction_id: row.provider_transaction_id || undefined,
            valor: Number(row.valor),
            estado: row.estado as TransacaoPagamento['estado'],
            metodo_pagamento: row.metodo_pagamento as TransacaoPagamento['metodo_pagamento'],
            moeda: row.moeda || 'AOA',
            descricao: row.descricao || undefined,
            metadata: row.metadata || {},
            created_at: row.created_at,
            updated_at: row.updated_at || row.created_at,
            tipo_instituicao: row.tipo_instituicao as TransacaoPagamento['tipo_instituicao'],
            instituicao_id: row.instituicao_id || undefined,
            instituicao_nome: row.instituicao_nome || undefined,
            escola: row.escolas as TransacaoPagamento['escola'],
            licenca: row.licencas as TransacaoPagamento['licenca'],
        }) as TransacaoPagamento

    const handlePrintFr = async (row: SuperAdminReciboAssinatura) => {
        if (row.estado !== 'sucesso') {
            setFeedback({ type: 'err', text: 'Só é possível emitir FR de pagamentos com sucesso.' })
            return
        }
        try {
            setPrintingId(row.id)
            setFeedback(null)
            const trans = toTransacao(row)
            const nifAdquirente = (row.escolas?.configuracoes as { nif?: string } | undefined)?.nif
            const fr = ensureLicenseFrMeta(trans, {
                nifAdquirente,
                plano: row.plano || undefined,
            })
            const nextMeta = await persistLicenseFrMetaOnTransaction(row.id, fr, row.metadata)
            await generateLicenseReceiptPDF(
                { ...trans, metadata: nextMeta },
                {
                    escola: row.escolas
                        ? {
                              nome: row.escolas.nome,
                              codigo_escola: row.escolas.codigo_escola || '',
                              endereco: row.escolas.endereco || undefined,
                              telefone: row.escolas.telefone || undefined,
                              email: row.escolas.email || undefined,
                              municipio: row.escolas.municipio || undefined,
                              provincia: row.escolas.provincia || undefined,
                              configuracoes: row.escolas.configuracoes || undefined,
                          }
                        : {
                              nome: row.instituicao_nome || 'Instituição',
                              codigo_escola: row.instituicao_codigo || '',
                          },
                    nifAdquirente,
                    plano: fr.plano,
                    via: row.agt_fr?.numero_documento ? 'segunda' : 'original',
                }
            )
            await loadRecibos()
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Erro ao gerar Factura-Recibo'
            setFeedback({ type: 'err', text: message })
        } finally {
            setPrintingId(null)
        }
    }

    const openDelete = (row: SuperAdminReciboAssinatura) => {
        setSelected(row)
        setMotivo('')
        setConfirmChecked(false)
        setFeedback(null)
    }

    const closeDelete = () => {
        if (busy) return
        setSelected(null)
        setMotivo('')
        setConfirmChecked(false)
    }

    const submitDelete = async () => {
        if (!selected) return
        if (motivo.trim().length < 5) {
            setFeedback({ type: 'err', text: 'Indique um motivo com pelo menos 5 caracteres.' })
            return
        }
        if (!confirmChecked) {
            setFeedback({ type: 'err', text: 'Confirme que compreende a acção antes de continuar.' })
            return
        }

        try {
            setBusy(true)
            setFeedback(null)
            await eliminarReciboSuperAdmin(selected.id, motivo)
            setFeedback({
                type: 'ok',
                text: `Recibo ${selected.numero_documento || selected.id.slice(0, 8)} eliminado.`,
            })
            setTimeout(() => {
                closeDelete()
                loadRecibos()
            }, 700)
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Falha ao eliminar'
            setFeedback({ type: 'err', text: message })
        } finally {
            setBusy(false)
        }
    }

    const filterOptions: Array<{ value: SuperAdminReciboEstadoFilter; label: string }> = [
        { value: 'sucesso', label: 'Com sucesso' },
        { value: 'pendente', label: 'Pendentes' },
        { value: 'cancelado', label: 'Cancelados' },
        { value: 'falha', label: 'Falhas' },
        { value: 'todos', label: 'Todos' },
    ]

    return (
        <div className="min-h-screen bg-neutral-50 pb-24 md:pb-8">
            <div className="bg-gradient-to-r from-blue-800 via-indigo-900 to-slate-900 text-white px-4 py-6 md:px-8 relative overflow-hidden">
                <div className="absolute inset-0 opacity-10">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-white rounded-full -translate-y-1/2 translate-x-1/2" />
                    <div className="absolute bottom-0 left-0 w-48 h-48 bg-white rounded-full translate-y-1/2 -translate-x-1/2" />
                </div>

                <div className="relative flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                        <h1 className="text-2xl md:text-3xl font-bold">Recibos de Assinatura</h1>
                        <p className="text-blue-100 mt-1 text-sm md:text-base">
                            Facturas-recibo dos pagamentos de licença feitos pelas instituições
                        </p>
                        <p className="text-xs text-blue-200/80 mt-1">
                            Emitente: {SOFTWARE_HOUSE.nome} · NIF {SOFTWARE_HOUSE.nif}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={loadRecibos}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-white/20 hover:bg-white/30 text-white rounded-xl font-medium transition-all self-start md:self-auto"
                    >
                        Actualizar
                    </button>
                </div>
            </div>

            <div className="px-4 md:px-8 -mt-4 space-y-4">
                <div className="bg-white rounded-2xl p-3 shadow-sm border border-neutral-100 space-y-3">
                    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                        {filterOptions.map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                onClick={() => setEstado(option.value)}
                                className={`px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-all ${
                                    estado === option.value
                                        ? 'bg-indigo-700 text-white shadow-md'
                                        : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                                }`}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                            <label className="block text-xs font-medium text-neutral-500 mb-1">Tipo</label>
                            <select
                                value={tipoInstituicao}
                                onChange={(e) => setTipoInstituicao(e.target.value)}
                                className="w-full rounded-xl border border-neutral-200 px-3 py-2.5 text-sm bg-white"
                            >
                                <option value="">Todas as instituições</option>
                                <option value="ESCOLA">Escolas</option>
                                <option value="DIRECAO_MUNICIPAL">Dir. Municipais</option>
                                <option value="DIRECAO_PROVINCIAL">Dir. Provinciais</option>
                            </select>
                        </div>
                        <div className="md:col-span-2">
                            <label className="block text-xs font-medium text-neutral-500 mb-1">Pesquisar</label>
                            <div className="flex gap-2">
                                <input
                                    type="search"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') setSearchApplied(search.trim())
                                    }}
                                    placeholder="FR, referência, instituição…"
                                    className="flex-1 rounded-xl border border-neutral-200 px-3 py-2.5 text-sm"
                                />
                                <button
                                    type="button"
                                    onClick={() => setSearchApplied(search.trim())}
                                    className="px-4 py-2.5 rounded-xl bg-neutral-900 text-white text-sm font-medium"
                                >
                                    Filtrar
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="bg-white rounded-2xl p-4 shadow-sm border border-neutral-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm text-neutral-600">
                        <strong className="text-neutral-900">{stats.count}</strong> registos
                        {(estado === 'sucesso' || estado === 'todos') && (
                            <span className="ml-2 text-neutral-500">
                                · com sucesso: {stats.sucesso} ({formatCurrency(stats.totalSucesso)})
                            </span>
                        )}
                    </div>
                    {feedback && !selected && (
                        <p
                            className={`text-sm rounded-lg px-3 py-1.5 ${
                                feedback.type === 'ok'
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : 'bg-red-50 text-red-800'
                            }`}
                        >
                            {feedback.text}
                        </p>
                    )}
                </div>

                {error && (
                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
                        <p className="text-amber-900 text-sm flex-1">{error}</p>
                        <button type="button" onClick={loadRecibos} className="text-amber-700 font-medium text-sm">
                            Retry
                        </button>
                    </div>
                )}

                {loading ? (
                    <div className="space-y-3">
                        {[1, 2, 3, 4].map((i) => (
                            <div key={i} className="bg-white rounded-2xl p-4 border border-neutral-100 animate-pulse">
                                <div className="h-4 bg-neutral-200 rounded w-2/3 mb-2" />
                                <div className="h-3 bg-neutral-100 rounded w-1/2" />
                            </div>
                        ))}
                    </div>
                ) : (
                    <>
                        <div className="md:hidden space-y-3">
                            {recibos.map((row) => (
                                <div
                                    key={row.id}
                                    className="bg-white rounded-2xl p-4 shadow-sm border border-neutral-100 space-y-3"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <p className="font-semibold text-neutral-900 font-mono text-sm">
                                                {row.numero_documento || 'Sem FR emitida'}
                                            </p>
                                            <p className="text-xs text-neutral-500 mt-0.5">
                                                {row.instituicao_nome || 'Instituição'}
                                                {row.instituicao_codigo ? ` · ${row.instituicao_codigo}` : ''}
                                            </p>
                                        </div>
                                        <span
                                            className={`text-xs font-medium px-2.5 py-1 rounded-lg capitalize ${estadoBadge(row.estado)}`}
                                        >
                                            {row.estado}
                                        </span>
                                    </div>
                                    <div className="text-sm text-neutral-700 space-y-1">
                                        <p>
                                            {tipoLabel(row.tipo_instituicao)} · {planoLabel(row.plano)}
                                        </p>
                                        <p className="text-neutral-500 text-xs">{metodoLabel(row)}</p>
                                        <p className="font-semibold">{formatCurrency(Number(row.valor))}</p>
                                        <p className="text-xs text-neutral-400">{formatDate(row.created_at)}</p>
                                    </div>
                                    <div className="flex gap-2 pt-1">
                                        {row.estado === 'sucesso' && (
                                            <button
                                                type="button"
                                                onClick={() => handlePrintFr(row)}
                                                disabled={printingId === row.id}
                                                className="flex-1 px-3 py-2 rounded-xl text-sm font-medium bg-indigo-50 text-indigo-800 border border-indigo-200 disabled:opacity-50"
                                            >
                                                {printingId === row.id ? 'A gerar…' : 'Imprimir FR'}
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => openDelete(row)}
                                            className="flex-1 px-3 py-2 rounded-xl text-sm font-medium bg-red-50 text-red-700 border border-red-200"
                                        >
                                            Eliminar
                                        </button>
                                    </div>
                                </div>
                            ))}
                            {recibos.length === 0 && (
                                <div className="bg-white rounded-2xl p-8 text-center border border-neutral-100">
                                    <p className="font-medium text-neutral-800">Nenhum recibo de assinatura</p>
                                    <p className="text-sm text-neutral-500 mt-1">
                                        Quando uma instituição pagar a licença, o registo aparece aqui.
                                    </p>
                                </div>
                            )}
                        </div>

                        <div className="hidden md:block bg-white rounded-2xl shadow-sm border border-neutral-100 overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="table-excel w-full">
                                    <thead>
                                        <tr>
                                            <th className="text-left">Documento FR</th>
                                            <th className="text-left">Instituição</th>
                                            <th className="text-left">Plano</th>
                                            <th className="text-right">Valor</th>
                                            <th className="text-left">Estado</th>
                                            <th className="text-left">Data</th>
                                            <th className="text-right">Acções</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {recibos.map((row) => (
                                            <tr key={row.id} className="hover:bg-neutral-50">
                                                <td className="text-left">
                                                    <div className="font-mono text-sm text-neutral-900">
                                                        {row.numero_documento || '—'}
                                                    </div>
                                                    <div className="text-xs text-neutral-400">{metodoLabel(row)}</div>
                                                </td>
                                                <td className="text-left">
                                                    <div className="text-sm text-neutral-800">
                                                        {row.instituicao_nome || '—'}
                                                    </div>
                                                    <div className="text-xs text-neutral-400">
                                                        {tipoLabel(row.tipo_instituicao)}
                                                        {row.instituicao_codigo
                                                            ? ` · ${row.instituicao_codigo}`
                                                            : ''}
                                                    </div>
                                                </td>
                                                <td className="text-left text-sm text-neutral-700">
                                                    {planoLabel(row.plano)}
                                                </td>
                                                <td className="text-right font-medium text-neutral-900">
                                                    {formatCurrency(Number(row.valor))}
                                                </td>
                                                <td className="text-left">
                                                    <span
                                                        className={`inline-flex text-xs font-medium px-2.5 py-1 rounded-lg capitalize ${estadoBadge(row.estado)}`}
                                                    >
                                                        {row.estado}
                                                    </span>
                                                </td>
                                                <td className="text-left text-sm text-neutral-600">
                                                    {formatDate(row.created_at)}
                                                </td>
                                                <td className="text-right">
                                                    <div className="inline-flex gap-2">
                                                        {row.estado === 'sucesso' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handlePrintFr(row)}
                                                                disabled={printingId === row.id}
                                                                className="px-3 py-1.5 text-sm text-indigo-700 hover:bg-indigo-50 rounded-lg font-medium disabled:opacity-50"
                                                            >
                                                                {printingId === row.id ? '…' : 'Imprimir FR'}
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => openDelete(row)}
                                                            className="px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 rounded-lg font-medium"
                                                        >
                                                            Eliminar
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            {recibos.length === 0 && (
                                <div className="text-center py-12">
                                    <p className="text-neutral-700 font-medium">Nenhum recibo de assinatura</p>
                                    <p className="text-neutral-500 text-sm mt-2">
                                        Quando uma instituição pagar a licença, o registo aparece aqui.
                                    </p>
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>

            {selected && (
                <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40 p-4">
                    <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl overflow-hidden">
                        <div className="px-5 py-4 bg-red-600 text-white">
                            <h2 className="text-lg font-semibold">Eliminar recibo de assinatura</h2>
                            <p className="text-sm text-white/90 mt-1 font-mono">
                                {selected.numero_documento || selected.id.slice(0, 8)}
                            </p>
                        </div>
                        <div className="p-5 space-y-4">
                            <div className="text-sm text-neutral-600 space-y-1">
                                <p>
                                    <span className="text-neutral-500">Instituição:</span>{' '}
                                    {selected.instituicao_nome || '—'}
                                </p>
                                <p>
                                    <span className="text-neutral-500">Plano:</span> {planoLabel(selected.plano)}
                                </p>
                                <p>
                                    <span className="text-neutral-500">Valor:</span>{' '}
                                    {formatCurrency(Number(selected.valor))}
                                </p>
                            </div>

                            <div className="text-sm bg-red-50 border border-red-100 text-red-800 rounded-xl p-3">
                                Remove o registo de pagamento. A licença associada (se existir) não é
                                desactivada automaticamente.
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-neutral-700 mb-1">Motivo</label>
                                <textarea
                                    value={motivo}
                                    onChange={(e) => setMotivo(e.target.value)}
                                    rows={3}
                                    placeholder="Descreva o motivo (mín. 5 caracteres)…"
                                    className="w-full rounded-xl border border-neutral-200 px-3 py-2.5 text-sm"
                                />
                            </div>

                            <label className="flex items-start gap-2 text-sm text-neutral-700">
                                <input
                                    type="checkbox"
                                    checked={confirmChecked}
                                    onChange={(e) => setConfirmChecked(e.target.checked)}
                                    className="mt-1"
                                />
                                <span>
                                    Confirmo que pretendo eliminar este recibo e compreendo que a acção será
                                    auditada.
                                </span>
                            </label>

                            {feedback && (
                                <p
                                    className={`text-sm rounded-xl px-3 py-2 ${
                                        feedback.type === 'ok'
                                            ? 'bg-emerald-50 text-emerald-800'
                                            : 'bg-red-50 text-red-800'
                                    }`}
                                >
                                    {feedback.text}
                                </p>
                            )}

                            <div className="flex gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={closeDelete}
                                    disabled={busy}
                                    className="flex-1 px-4 py-2.5 rounded-xl border border-neutral-200 text-neutral-700 font-medium"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={submitDelete}
                                    disabled={busy}
                                    className="flex-1 px-4 py-2.5 rounded-xl text-white font-medium bg-red-600 hover:bg-red-700 disabled:opacity-60"
                                >
                                    {busy ? 'A processar…' : 'Eliminar definitivamente'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

export default SuperAdminRecibos
