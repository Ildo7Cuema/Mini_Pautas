/*
component-meta:
  name: ProvaveisReformasPage
  description: Lista de funcionários na janela de reforma (≤12 meses) e minutas imprimíveis
  responsive: true
*/

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { Icons } from './ui/Icons'
import { FormModal } from './ui/FormModal'
import {
    REFORMA_DOCS_IMPRIMIVEIS,
    REFORMA_DOCS_INFORMATIVOS,
    REFORMA_DOCUMENTOS,
    REFORMA_JANELA_ALERTA_MESES,
    REFORMA_LINKS_NORMAIS,
    REFORMA_ORIENTACAO_RESUMO,
    labelEmitidoPor,
    labelModoDoc,
} from '../utils/reformaDocs'
import {
    filtrarProvaveisReformas,
    fonteLabel,
    urgenciaLabel,
    type ReformaCandidatoAvaliacao,
    type ReformaCandidatoBase,
} from '../utils/reformaPrevisao'
import {
    fetchCandidatosReformaEscola,
    fetchCandidatosReformaMunicipio,
    fetchCandidatosReformaProvincia,
} from '../utils/reformaStaffQuery'
import {
    imprimirModeloReforma,
    pareceNomeInstituicao,
    resolverNomeTitularOrgao,
} from '../utils/reformaDocPrint'
import { REFORMA_BASE_LEGAL } from '../utils/tempoServicoReforma'

function urgenciaTone(u: ReformaCandidatoAvaliacao['urgencia']) {
    switch (u) {
        case 'elegivel':
            return 'bg-rose-100 text-rose-800 border-rose-200'
        case 'urgente':
            return 'bg-amber-100 text-amber-900 border-amber-200'
        case 'proxima':
            return 'bg-sky-100 text-sky-900 border-sky-200'
        default:
            return 'bg-slate-100 text-slate-700 border-slate-200'
    }
}

export function ProvaveisReformasPage() {
    const {
        isEscola,
        isDirecaoMunicipal,
        isDirecaoProvincial,
        isFuncionarioMunicipal,
        isFuncionarioProvincial,
        escolaProfile,
        direcaoMunicipalProfile,
        direcaoProvincialProfile,
        pessoalDirecaoMunicipalProfile,
        pessoalDirecaoProvincialProfile,
    } = useAuth()

    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [candidatos, setCandidatos] = useState<ReformaCandidatoBase[]>([])
    const [search, setSearch] = useState('')
    const [selected, setSelected] = useState<ReformaCandidatoAvaliacao | null>(null)
    const [showDocs, setShowDocs] = useState(true)
    const [titularNome, setTitularNome] = useState('________________________________')
    const [actionBusy, setActionBusy] = useState<string | null>(null)
    const [actionMsg, setActionMsg] = useState<string | null>(null)
    const [actionErr, setActionErr] = useState<string | null>(null)

    const scopeLabel = useMemo(() => {
        if (isEscola) return escolaProfile?.nome || 'Escola'
        if (isDirecaoMunicipal || isFuncionarioMunicipal) {
            return `Município de ${direcaoMunicipalProfile?.municipio || '—'}`
        }
        if (isDirecaoProvincial || isFuncionarioProvincial) {
            return `Província de ${direcaoProvincialProfile?.provincia || '—'}`
        }
        return 'Âmbito actual'
    }, [
        isEscola,
        isDirecaoMunicipal,
        isDirecaoProvincial,
        isFuncionarioMunicipal,
        isFuncionarioProvincial,
        escolaProfile?.nome,
        direcaoMunicipalProfile?.municipio,
        direcaoProvincialProfile?.provincia,
    ])

    const printCtx = useMemo(
        () => ({
            municipio:
                direcaoMunicipalProfile?.municipio ||
                escolaProfile?.municipio ||
                '—',
            provincia:
                direcaoProvincialProfile?.provincia ||
                direcaoMunicipalProfile?.provincia ||
                escolaProfile?.provincia ||
                '—',
            directorNome: titularNome,
            orgaoNome: scopeLabel,
        }),
        [
            direcaoMunicipalProfile,
            direcaoProvincialProfile,
            escolaProfile,
            scopeLabel,
            titularNome,
        ],
    )

    const loadTitular = useCallback(async () => {
        const fallbackPessoa = [
            pessoalDirecaoMunicipalProfile?.nome,
            pessoalDirecaoProvincialProfile?.nome,
            !pareceNomeInstituicao(direcaoMunicipalProfile?.nome)
                ? direcaoMunicipalProfile?.nome
                : null,
            !pareceNomeInstituicao(direcaoProvincialProfile?.nome)
                ? direcaoProvincialProfile?.nome
                : null,
        ].find((v) => v && String(v).trim())

        const nome = await resolverNomeTitularOrgao({
            escolaId: isEscola ? escolaProfile?.id : null,
            fallbackNome: fallbackPessoa || null,
        })
        setTitularNome(nome)
    }, [
        isEscola,
        escolaProfile?.id,
        pessoalDirecaoMunicipalProfile?.nome,
        pessoalDirecaoProvincialProfile?.nome,
        direcaoMunicipalProfile?.nome,
        direcaoProvincialProfile?.nome,
    ])

    const load = useCallback(async () => {
        setLoading(true)
        setError(null)
        try {
            let data: ReformaCandidatoBase[] = []
            if (isEscola && escolaProfile?.id) {
                data = await fetchCandidatosReformaEscola(escolaProfile.id, escolaProfile.nome)
            } else if (
                (isDirecaoMunicipal || isFuncionarioMunicipal) &&
                direcaoMunicipalProfile?.municipio
            ) {
                data = await fetchCandidatosReformaMunicipio(
                    direcaoMunicipalProfile.municipio,
                    direcaoMunicipalProfile.id,
                )
            } else if (
                (isDirecaoProvincial || isFuncionarioProvincial) &&
                direcaoProvincialProfile?.provincia
            ) {
                data = await fetchCandidatosReformaProvincia(
                    direcaoProvincialProfile.provincia,
                    direcaoProvincialProfile.id,
                )
            }
            setCandidatos(data)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Erro ao carregar previsões de reforma')
            setCandidatos([])
        } finally {
            setLoading(false)
        }
    }, [
        isEscola,
        isDirecaoMunicipal,
        isDirecaoProvincial,
        isFuncionarioMunicipal,
        isFuncionarioProvincial,
        escolaProfile?.id,
        escolaProfile?.nome,
        direcaoMunicipalProfile?.municipio,
        direcaoMunicipalProfile?.id,
        direcaoProvincialProfile?.provincia,
        direcaoProvincialProfile?.id,
    ])

    useEffect(() => {
        load()
        loadTitular()
    }, [load, loadTitular])

    const provaveis = useMemo(() => filtrarProvaveisReformas(candidatos), [candidatos])

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase()
        if (!q) return provaveis
        return provaveis.filter(
            (c) =>
                c.nome.toLowerCase().includes(q) ||
                (c.cargo || '').toLowerCase().includes(q) ||
                (c.unidade || '').toLowerCase().includes(q),
        )
    }, [provaveis, search])

    const handlePrintLista = () => {
        window.print()
    }

    const handleImprimirModelo = async (docId: string) => {
        if (!selected) return
        setActionBusy(docId)
        setActionMsg(null)
        setActionErr(null)
        try {
            let ctx = printCtx
            if (!titularNome || titularNome.includes('___') || pareceNomeInstituicao(titularNome)) {
                const nome = await resolverNomeTitularOrgao({
                    escolaId: isEscola ? escolaProfile?.id : null,
                    fallbackNome: titularNome,
                })
                setTitularNome(nome)
                ctx = { ...printCtx, directorNome: nome }
            }
            await imprimirModeloReforma(docId, selected, ctx)
            setActionMsg('Minuta gerada com dados do cadastro — use a impressão do navegador.')
        } catch (err) {
            setActionErr(err instanceof Error ? err.message : 'Falha ao gerar minuta')
        } finally {
            setActionBusy(null)
        }
    }

    return (
        <div className="space-y-5 md:space-y-6 pb-24 md:pb-8 print:pb-0">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 print:block">
                <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-lg shadow-amber-500/25 print:hidden">
                        <Icons.Clock className="w-6 h-6 text-white" />
                    </div>
                    <div>
                        <h1 className="text-xl md:text-2xl font-bold text-slate-900">
                            Prováveis reformas
                        </h1>
                        <p className="text-sm text-slate-500 mt-0.5">
                            Funcionários com ≤ {REFORMA_JANELA_ALERTA_MESES} meses até à reforma —{' '}
                            {scopeLabel}
                        </p>
                        <p className="text-xs text-slate-400 mt-1 print:text-slate-600">
                            {REFORMA_BASE_LEGAL}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap gap-2 print:hidden">
                    <button
                        type="button"
                        onClick={() => setShowDocs((v) => !v)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 min-h-[44px]"
                    >
                        <Icons.ClipboardList className="w-4 h-4" />
                        {showDocs ? 'Ocultar documentos' : 'Ver documentos'}
                    </button>
                    <button
                        type="button"
                        onClick={handlePrintLista}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 min-h-[44px]"
                    >
                        <Icons.FileSpreadsheet className="w-4 h-4" />
                        Imprimir lista
                    </button>
                    <button
                        type="button"
                        onClick={load}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 min-h-[44px]"
                    >
                        <Icons.Refresh className="w-4 h-4" />
                        Actualizar
                    </button>
                </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-950 print:border-slate-300 print:bg-white">
                <p className="font-semibold mb-1">Orientação normativa (síntese)</p>
                <p className="leading-relaxed text-amber-900/90 print:text-slate-700">
                    {REFORMA_ORIENTACAO_RESUMO}
                </p>
                <ul className="mt-3 flex flex-col gap-1 print:hidden">
                    {REFORMA_LINKS_NORMAIS.map((l) => (
                        <li key={l.id}>
                            <a
                                href={l.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-amber-800 underline underline-offset-2 hover:text-amber-950 text-xs"
                            >
                                {l.titulo}
                            </a>
                        </li>
                    ))}
                </ul>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 print:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-2xl font-bold text-slate-900">{provaveis.length}</p>
                    <p className="text-xs text-slate-500">Na janela de alerta</p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                    <p className="text-2xl font-bold text-rose-700">
                        {provaveis.filter((c) => c.urgencia === 'elegivel').length}
                    </p>
                    <p className="text-xs text-rose-700/80">Já elegíveis</p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <p className="text-2xl font-bold text-amber-800">
                        {provaveis.filter((c) => c.urgencia === 'urgente').length}
                    </p>
                    <p className="text-xs text-amber-800/80">≤ 6 meses</p>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-4">
                    <p className="text-2xl font-bold text-sky-800">
                        {provaveis.filter((c) => c.urgencia === 'proxima').length}
                    </p>
                    <p className="text-xs text-sky-800/80">≤ 12 meses</p>
                </div>
            </div>

            {showDocs && (
                <div className="space-y-4">
                    <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
                            <h2 className="text-sm font-semibold text-slate-900">
                                Minutas a imprimir no sistema
                            </h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Preenchidas com dados do cadastro · cabeçalho 10 pt · título 13 pt · corpo 12 pt
                            </p>
                        </div>
                        <div className="divide-y divide-slate-100">
                            {REFORMA_DOCS_IMPRIMIVEIS.map((doc) => (
                                <div
                                    key={doc.id}
                                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4"
                                >
                                    <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <p className="text-sm font-medium text-slate-900">
                                                {doc.titulo}
                                            </p>
                                            <span className="text-[10px] uppercase tracking-wide font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                                                {labelModoDoc(doc.modo)}
                                            </span>
                                            {doc.obrigatorio ? (
                                                <span className="text-[10px] uppercase tracking-wide font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                                                    Obrigatório
                                                </span>
                                            ) : null}
                                        </div>
                                        <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                                            {doc.descricao}
                                        </p>
                                        <p className="text-[11px] text-slate-400 mt-1">{doc.baseLegal}</p>
                                    </div>
                                    <p className="text-xs font-medium text-slate-600 whitespace-nowrap">
                                        {labelEmitidoPor(doc.emitidoPor)}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </section>

                    <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden print:border-slate-300">
                        <div className="px-4 py-3 border-b border-amber-100 bg-amber-50/70">
                            <h2 className="text-sm font-semibold text-amber-950">
                                Documentos a preparar fora do sistema
                            </h2>
                            <p className="text-xs text-amber-900/80 mt-0.5">
                                O EduGest informa estes requisitos — não os gera nem imprime. Juntar
                                ao processo físico / balcão INSS.
                            </p>
                        </div>
                        <div className="divide-y divide-slate-100">
                            {REFORMA_DOCS_INFORMATIVOS.map((doc) => (
                                <div
                                    key={doc.id}
                                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4"
                                >
                                    <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <p className="text-sm font-medium text-slate-900">
                                                {doc.titulo}
                                            </p>
                                            <span className="text-[10px] uppercase tracking-wide font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                                                {labelModoDoc(doc.modo)}
                                            </span>
                                            {doc.obrigatorio ? (
                                                <span className="text-[10px] uppercase tracking-wide font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                                                    Obrigatório
                                                </span>
                                            ) : (
                                                <span className="text-[10px] uppercase tracking-wide font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                                    Se aplicável
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                                            {doc.descricao}
                                        </p>
                                        {doc.orientacaoExterna ? (
                                            <p className="text-xs text-amber-900/90 mt-1.5 leading-relaxed bg-amber-50/80 rounded-lg px-2.5 py-1.5 border border-amber-100">
                                                {doc.orientacaoExterna}
                                            </p>
                                        ) : null}
                                        <p className="text-[11px] text-slate-400 mt-1">{doc.baseLegal}</p>
                                    </div>
                                    <p className="text-xs font-medium text-slate-600 whitespace-nowrap">
                                        {labelEmitidoPor(doc.emitidoPor)}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </section>
                </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 print:hidden">
                <div className="relative flex-1">
                    <Icons.Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Pesquisar por nome, cargo ou unidade…"
                        className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-400 min-h-[44px]"
                    />
                </div>
            </div>

            {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                    {error}
                </div>
            )}

            {loading ? (
                <div className="flex flex-col items-center justify-center gap-3 py-16 text-slate-500">
                    <Icons.Spinner className="w-8 h-8" />
                    <p className="text-sm">A calcular previsões de reforma…</p>
                </div>
            ) : filtered.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center">
                    <Icons.Check className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                    <h3 className="text-base font-semibold text-slate-900">
                        Nenhum funcionário na janela de alerta
                    </h3>
                    <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
                        Não há colaboradores activos com previsão de reforma nos próximos{' '}
                        {REFORMA_JANELA_ALERTA_MESES} meses (ou já elegíveis) neste âmbito.
                    </p>
                </div>
            ) : (
                <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="min-w-full text-sm">
                            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                                <tr>
                                    <th className="px-4 py-3 font-semibold">Funcionário</th>
                                    <th className="px-4 py-3 font-semibold hidden md:table-cell">
                                        Unidade
                                    </th>
                                    <th className="px-4 py-3 font-semibold">Previsão</th>
                                    <th className="px-4 py-3 font-semibold">Urgência</th>
                                    <th className="px-4 py-3 font-semibold print:hidden">Acção</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filtered.map((c) => (
                                    <tr key={`${c.fonte}-${c.id}`} className="hover:bg-slate-50/80">
                                        <td className="px-4 py-3">
                                            <p className="font-medium text-slate-900">{c.nome}</p>
                                            <p className="text-xs text-slate-500">
                                                {fonteLabel(c.fonte)}
                                                {c.cargo ? ` · ${c.cargo}` : ''}
                                            </p>
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 hidden md:table-cell">
                                            {c.unidade || '—'}
                                        </td>
                                        <td className="px-4 py-3">
                                            <p className="font-medium text-slate-800">
                                                {c.dataPrevistaLabel}
                                            </p>
                                            <p className="text-xs text-slate-500">
                                                {c.calculo.previsao.tempoRestanteLabel}
                                            </p>
                                        </td>
                                        <td className="px-4 py-3">
                                            <span
                                                className={`inline-flex text-xs font-semibold px-2.5 py-1 rounded-full border ${urgenciaTone(c.urgencia)}`}
                                            >
                                                {urgenciaLabel(c.urgencia)}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 print:hidden">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setActionMsg(null)
                                                    setActionErr(null)
                                                    setSelected(c)
                                                }}
                                                className="text-amber-700 hover:text-amber-900 text-xs font-semibold underline underline-offset-2"
                                            >
                                                Documentos
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            <FormModal
                isOpen={!!selected}
                onClose={() => setSelected(null)}
                title="Documentos do processo"
                subtitle={
                    selected
                        ? `${selected.nome} · ${selected.dataPrevistaLabel} · ${urgenciaLabel(selected.urgencia)}`
                        : undefined
                }
                icon={<Icons.ClipboardList />}
                accent="amber"
                size="md"
                className="print:hidden"
            >
                {selected && (
                    <div className="flex flex-col max-h-[min(70vh,34rem)]">
                        <div className="px-5 pt-3 pb-2 flex flex-col gap-1 border-b border-slate-100 bg-slate-50/60">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-[11px] text-slate-500 leading-snug">
                                    Imprimíveis no sistema · demais: orientação fora do EduGest · Titular:{' '}
                                    <span className="font-medium text-slate-700">{titularNome}</span>
                                </p>
                                <span
                                    className={`inline-flex shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-md border ${urgenciaTone(selected.urgencia)}`}
                                >
                                    {urgenciaLabel(selected.urgencia)}
                                </span>
                            </div>
                            {actionMsg && (
                                <p className="text-[11px] text-emerald-700">{actionMsg}</p>
                            )}
                            {actionErr && (
                                <p className="text-[11px] text-rose-700">{actionErr}</p>
                            )}
                        </div>

                        <ul className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 px-2">
                            {REFORMA_DOCUMENTOS.map((doc) => {
                                const busy = actionBusy === doc.id
                                const imprimivel = doc.modo === 'imprimivel'
                                return (
                                    <li
                                        key={doc.id}
                                        className="flex items-start gap-2.5 px-3 py-2.5 hover:bg-slate-50/80 transition-colors"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-start justify-between gap-2">
                                                <p className="text-[13px] font-medium text-slate-900 leading-snug">
                                                    {doc.titulo}
                                                </p>
                                                <span
                                                    className={`shrink-0 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                                                        doc.obrigatorio
                                                            ? 'bg-rose-50 text-rose-700'
                                                            : 'bg-slate-100 text-slate-500'
                                                    }`}
                                                >
                                                    {doc.obrigatorio ? 'Obrig.' : 'Rec.'}
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                                                {doc.descricao}
                                            </p>
                                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                                <span
                                                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                                        imprimivel
                                                            ? 'bg-emerald-50 text-emerald-700'
                                                            : 'bg-amber-100 text-amber-900'
                                                    }`}
                                                >
                                                    {labelModoDoc(doc.modo)}
                                                </span>
                                                <span className="text-[10px] text-slate-400 truncate">
                                                    {labelEmitidoPor(doc.emitidoPor)} · {doc.baseLegal}
                                                </span>
                                            </div>
                                            {imprimivel ? (
                                                <div className="mt-2">
                                                    <button
                                                        type="button"
                                                        disabled={busy}
                                                        onClick={() => handleImprimirModelo(doc.id)}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-medium hover:bg-emerald-700 disabled:opacity-60 min-h-[28px]"
                                                    >
                                                        {busy ? (
                                                            <Icons.Spinner className="w-3 h-3" />
                                                        ) : (
                                                            <Icons.FileSpreadsheet className="w-3 h-3" />
                                                        )}
                                                        Imprimir
                                                    </button>
                                                </div>
                                            ) : (
                                                <p className="mt-1.5 text-[11px] text-amber-900/90 leading-snug bg-amber-50 rounded-md px-2 py-1.5 border border-amber-100">
                                                    {doc.orientacaoExterna ||
                                                        'Este documento não é impresso no sistema — preparar fora do EduGest.'}
                                                </p>
                                            )}
                                        </div>
                                    </li>
                                )
                            })}
                        </ul>

                        <div className="flex-shrink-0 px-4 py-3 border-t border-slate-100 bg-white flex flex-col-reverse sm:flex-row gap-2">
                            <button
                                type="button"
                                onClick={() => setSelected(null)}
                                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[40px] sm:flex-1"
                            >
                                Fechar
                            </button>
                            <button
                                type="button"
                                onClick={() => handleImprimirModelo('requerimento')}
                                disabled={!!actionBusy}
                                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-medium hover:bg-amber-700 shadow-sm shadow-amber-600/20 min-h-[40px] sm:flex-1 disabled:opacity-60"
                            >
                                <Icons.DocumentText className="w-4 h-4" />
                                Imprimir requerimento
                            </button>
                        </div>
                    </div>
                )}
            </FormModal>
        </div>
    )
}

export default ProvaveisReformasPage
