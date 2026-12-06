import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../../contexts/AuthContext'
import { supabase } from '../../../lib/supabaseClient'
import { gerarQuestionarioCenso } from '../api/censoAggregation'
import { exportCensoQuestionarioPdf } from '../api/censoPdfExport'
import { abrirJanelaPreviewPdf, fecharJanelaPreviewPdf } from '../api/censoPdfOutput'
import {
    emptyInfraestrutura,
    loadCensoInfraestrutura,
    saveCensoInfraestrutura,
    saveCensoQuestionario,
} from '../api/censoPersistence'
import {
    CensoDadosComplementares,
    CensoGeracaoResultado,
    CensoInfraestrutura,
    CLASSES_MANUAIS_PRIMARIO,
    LABELS_DEFICIENCIA,
    ModalidadeCensoCodigo,
} from '../types'
import {
    defaultDataReferenciaIdade,
    normalizeAnoLectivoInput,
    suggestAnoLectivoCenso,
} from '../utils/ageBands'
import {
    chaveManual,
    emptyDadosComplementares,
    guardarDadosComplementares,
    lerDadosComplementares,
} from '../utils/censoComplementares'
import { guardarIdentificacaoCenso, lerIdentificacaoCenso } from '../utils/censoIdentificacao'
import {
    defaultModalidadeForTipo,
    LABELS_TIPO_ESCOLA,
    modalidadesParaTipoEscola,
    resolveTipoEscolaCenso,
    TipoEscolaCenso,
} from '../utils/escolaModalidade'

function numInput(
    label: string,
    value: number,
    onChange: (n: number) => void
) {
    return (
        <label className="block text-sm">
            <span className="text-slate-600">{label}</span>
            <input
                type="number"
                min={0}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                value={value}
                onChange={e => onChange(Math.max(0, Number(e.target.value) || 0))}
            />
        </label>
    )
}

export function CensoEscolarPage() {
    const { escolaProfile, user, refreshProfile } = useAuth()
    const escolaId = escolaProfile?.id || ''

    const anoSugerido = useMemo(() => suggestAnoLectivoCenso(), [])
    const [anoLectivo, setAnoLectivo] = useState(anoSugerido)
    const [anosDisponiveis, setAnosDisponiveis] = useState<string[]>([anoSugerido])
    const [niveisTurmas, setNiveisTurmas] = useState<string[]>([])
    const [modalidade, setModalidade] = useState<ModalidadeCensoCodigo>('ensino_primario_geral')
    const [infra, setInfra] = useState<CensoInfraestrutura | null>(null)
    const [resultado, setResultado] = useState<CensoGeracaoResultado | null>(null)
    const [loading, setLoading] = useState(false)
    const [savingInfra, setSavingInfra] = useState(false)
    const [exportingPdf, setExportingPdf] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [tab, setTab] = useState<'gerar' | 'identificacao' | 'mapa' | 'infra' | 'resultado'>('gerar')
    const [codigoEscolaMed, setCodigoEscolaMed] = useState('')
    const [idQuestionario, setIdQuestionario] = useState('')
    const [vagasClasseIngresso, setVagasClasseIngresso] = useState<number | null>(null)
    const [savingIdent, setSavingIdent] = useState(false)
    const [complementares, setComplementares] = useState<CensoDadosComplementares>(emptyDadosComplementares())
    const [savingMapa, setSavingMapa] = useState(false)
    const [turmasAno, setTurmasAno] = useState<Array<{ id: string; nome: string; turno: string | null }>>([])

    const tipoEscolaInfo = useMemo(() => {
        return resolveTipoEscolaCenso({
            configuracoes: (escolaProfile?.configuracoes as Record<string, unknown>) || null,
            niveisTurmas,
        })
    }, [escolaProfile?.configuracoes, niveisTurmas])

    const tipoEscola: TipoEscolaCenso = tipoEscolaInfo.tipo

    const modalidadesDisponiveis = useMemo(
        () => modalidadesParaTipoEscola(tipoEscola),
        [tipoEscola]
    )

    const modalidadeDef = useMemo(
        () => modalidadesDisponiveis.find(m => m.codigo === modalidade) || modalidadesDisponiveis[0],
        [modalidade, modalidadesDisponiveis]
    )

    useEffect(() => {
        if (!escolaId) return
        ;(async () => {
            const { data } = await supabase
                .from('turmas')
                .select('ano_lectivo, nivel_ensino')
                .eq('escola_id', escolaId)
            const anosTurmas = Array.from(
                new Set((data || []).map(t => String(t.ano_lectivo).trim()).filter(Boolean))
            ).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
            const niveis = Array.from(
                new Set((data || []).map(t => String(t.nivel_ensino || '').trim()).filter(Boolean))
            )
            setNiveisTurmas(niveis)
            const sugerido = suggestAnoLectivoCenso()
            const anos = Array.from(new Set([sugerido, ...anosTurmas]))
                .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
            setAnosDisponiveis(anos)
            // Preferir ano das turmas se existir; senão o sugerido actual
            setAnoLectivo(anosTurmas[0] || sugerido)
        })()
    }, [escolaId])

    // Carregar identificação guardada (código MED da escola + ID do questionário do ano/modalidade)
    useEffect(() => {
        const ident = lerIdentificacaoCenso(escolaProfile?.configuracoes, anoLectivo, modalidade)
        setCodigoEscolaMed(ident.codigo_escola_med)
        setIdQuestionario(ident.id_questionario)
        setVagasClasseIngresso(ident.vagas_classe_ingresso ?? null)
        setComplementares(lerDadosComplementares(escolaProfile?.configuracoes, anoLectivo, modalidade))
    }, [escolaProfile?.configuracoes, anoLectivo, modalidade])

    useEffect(() => {
        if (!escolaId || !anoLectivo) return
        const ano = normalizeAnoLectivoInput(anoLectivo) || anoLectivo
        ;(async () => {
            const { data } = await supabase
                .from('turmas')
                .select('id, nome, turno, trimestre')
                .eq('escola_id', escolaId)
                .eq('ano_lectivo', ano)
            const seen = new Set<string>()
            const list: Array<{ id: string; nome: string; turno: string | null }> = []
            for (const t of data || []) {
                const k = `${t.nome}|${t.turno || ''}`
                if (seen.has(k)) continue
                seen.add(k)
                list.push({ id: t.id, nome: t.nome, turno: t.turno })
            }
            setTurmasAno(list)
        })()
    }, [escolaId, anoLectivo])

    // Garantir que a modalidade seleccionada é válida para o tipo da escola
    useEffect(() => {
        if (!modalidadesDisponiveis.length) return
        if (!modalidadesDisponiveis.some(m => m.codigo === modalidade)) {
            setModalidade(defaultModalidadeForTipo(tipoEscola))
        }
    }, [modalidadesDisponiveis, modalidade, tipoEscola])

    const reloadInfra = useCallback(async () => {
        if (!escolaId) return
        try {
            const loaded = await loadCensoInfraestrutura(escolaId, anoLectivo, modalidade)
            setInfra(loaded || emptyInfraestrutura(escolaId, anoLectivo, modalidade))
        } catch {
            setInfra(emptyInfraestrutura(escolaId, anoLectivo, modalidade))
        }
    }, [escolaId, anoLectivo, modalidade])

    useEffect(() => {
        reloadInfra()
        setResultado(null)
    }, [reloadInfra])

    const handleSaveInfra = async () => {
        if (!infra || !escolaId) return
        setSavingInfra(true)
        setError(null)
        setSuccess(null)
        try {
            const saved = await saveCensoInfraestrutura({
                ...infra,
                escola_id: escolaId,
                ano_lectivo: anoLectivo,
                modalidade_codigo: modalidade,
            })
            setInfra(saved)
            setSuccess('Infraestrutura guardada.')
        } catch (e: any) {
            setError(e.message || 'Erro ao guardar infraestrutura. Confirme que a migration do censo foi aplicada.')
        } finally {
            setSavingInfra(false)
        }
    }

    const handleSaveIdentificacao = async () => {
        if (!escolaId) return
        const ano = normalizeAnoLectivoInput(anoLectivo) || anoLectivo
        setSavingIdent(true)
        setError(null)
        setSuccess(null)
        try {
            await guardarIdentificacaoCenso({
                escolaId,
                configuracoesActuais: escolaProfile?.configuracoes,
                anoLectivo: ano,
                modalidade,
                identificacao: {
                    codigo_escola_med: codigoEscolaMed,
                    id_questionario: idQuestionario,
                    vagas_classe_ingresso: vagasClasseIngresso,
                },
            })
            await refreshProfile()
            setSuccess('Identificação do censo guardada.')
        } catch (e: any) {
            setError(e.message || 'Erro ao guardar a identificação do censo.')
        } finally {
            setSavingIdent(false)
        }
    }

    const handleSaveMapa = async () => {
        if (!escolaId) return
        const ano = normalizeAnoLectivoInput(anoLectivo) || anoLectivo
        setSavingMapa(true)
        setError(null)
        setSuccess(null)
        try {
            await guardarDadosComplementares({
                escolaId,
                configuracoesActuais: escolaProfile?.configuracoes,
                anoLectivo: ano,
                modalidade,
                dados: complementares,
            })
            await refreshProfile()
            setSuccess('Dados do mapa guardados.')
        } catch (e: any) {
            setError(e.message || 'Erro ao guardar os dados do mapa.')
        } finally {
            setSavingMapa(false)
        }
    }

    const handleGerar = async () => {
        if (!escolaId) return
        const ano = normalizeAnoLectivoInput(anoLectivo)
        if (!ano) {
            setError('Indique o ano lectivo do censo (ex.: 2025/2026).')
            return
        }
        setAnoLectivo(ano)
        // Abrir a aba do PDF já no clique (antes dos awaits) para não ser bloqueada como pop-up
        const janelaPdf = abrirJanelaPreviewPdf()
        setLoading(true)
        setError(null)
        setSuccess(null)
        try {
            const dataRef = defaultDataReferenciaIdade(ano)
            const infraAno = infra ? { ...infra, ano_lectivo: ano } : null
            const res = await gerarQuestionarioCenso({
                escolaId,
                anoLectivo: ano,
                modalidadeCodigo: modalidade,
                dataReferenciaIdade: dataRef,
                infraestrutura: infraAno,
                identificacao: {
                    codigo_escola_med: codigoEscolaMed,
                    id_questionario: idQuestionario,
                    vagas_classe_ingresso: vagasClasseIngresso,
                },
                complementares,
            })
            setResultado(res)
            setTab('resultado')

            let msg = 'Questionário gerado.'
            try {
                await saveCensoQuestionario({
                    escolaId,
                    anoLectivo: ano,
                    modalidade,
                    dataReferenciaIdade: [
                        dataRef.getFullYear(),
                        String(dataRef.getMonth() + 1).padStart(2, '0'),
                        String(dataRef.getDate()).padStart(2, '0'),
                    ].join('-'),
                    resultado: res,
                    userId: user?.id,
                })
                msg = 'Questionário gerado e guardado como snapshot.'
            } catch {
                msg = 'Questionário gerado (snapshot não guardado — migration pode estar pendente).'
            }

            try {
                await exportCensoQuestionarioPdf(res.payload, janelaPdf)
                msg += ' PDF aberto numa nova aba (formato do modelo MED/INE).'
            } catch (pdfErr: any) {
                fecharJanelaPreviewPdf(janelaPdf)
                msg += ` PDF não exportado: ${pdfErr?.message || 'erro desconhecido'}.`
            }
            setSuccess(msg)
        } catch (e: any) {
            fecharJanelaPreviewPdf(janelaPdf)
            setError(e.message || 'Erro ao gerar o censo.')
        } finally {
            setLoading(false)
        }
    }

    const handleExportJson = () => {
        if (!resultado) return
        const blob = new Blob([JSON.stringify(resultado.payload, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `censo_${modalidade}_${anoLectivo.replace(/[\/\\]/g, '-')}.json`
        a.click()
        URL.revokeObjectURL(url)
    }

    const handleExportPdf = async () => {
        if (!resultado) return
        const janelaPdf = abrirJanelaPreviewPdf()
        setExportingPdf(true)
        setError(null)
        try {
            await exportCensoQuestionarioPdf(resultado.payload, janelaPdf)
            setSuccess('PDF aberto numa nova aba (formato do modelo oficial do Censo Escolar).')
        } catch (e: any) {
            fecharJanelaPreviewPdf(janelaPdf)
            setError(e.message || 'Erro ao exportar PDF.')
        } finally {
            setExportingPdf(false)
        }
    }

    if (!escolaId) {
        return (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
                O Censo Escolar está disponível para o perfil de escola. Inicie sessão como administrador da escola.
            </div>
        )
    }

    const p = resultado?.payload

    return (
        <div className="space-y-4 md:space-y-6 pb-8">
            <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 md:w-12 md:h-12 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
                    <svg className="w-5 h-5 md:w-6 md:h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                </div>
                <div className="min-w-0">
                    <h1 className="text-xl md:text-2xl font-bold text-slate-900 truncate">Censo Escolar</h1>
                    <p className="text-sm text-slate-500 leading-snug truncate">
                        Questionários MED {anoLectivo || '—'} · {LABELS_TIPO_ESCOLA[tipoEscola]}
                    </p>
                </div>
            </div>

            {(error || success) && (
                <div
                    className={`rounded-xl border px-4 py-3 text-sm ${
                        error
                            ? 'border-red-200 bg-red-50 text-red-800'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    }`}
                >
                    {error || success}
                </div>
            )}

            <div className="-mx-1 px-1 overflow-x-auto overscroll-x-contain border-b border-slate-200">
                <div className="flex gap-1.5 md:gap-2 pb-2 min-w-max">
                    {([
                        ['gerar', 'Gerar'],
                        ['identificacao', 'Identificação'],
                        ['mapa', 'Dados do mapa'],
                        ['infra', 'Infraestrutura'],
                        ['resultado', 'Resultado'],
                    ] as const).map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setTab(id)}
                            className={`shrink-0 rounded-xl px-3.5 h-9 md:h-10 text-sm font-medium whitespace-nowrap transition-colors ${
                                tab === id
                                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/20'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </div>

            {tab === 'gerar' && (
                <div className="grid gap-3 md:gap-4 rounded-2xl border border-slate-200 bg-white p-4 md:p-5 md:grid-cols-2 overflow-hidden">
                    <label className="block text-sm">
                        <span className="font-medium text-slate-700">Ano lectivo do censo</span>
                        <input
                            list="censo-anos-lectivos"
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                            value={anoLectivo}
                            onChange={e => setAnoLectivo(e.target.value)}
                            onBlur={e => {
                                const n = normalizeAnoLectivoInput(e.target.value)
                                if (n) setAnoLectivo(n)
                            }}
                            placeholder="Ex: 2025/2026 ou 2026"
                        />
                        <datalist id="censo-anos-lectivos">
                            {anosDisponiveis.map(a => (
                                <option key={a} value={a} />
                            ))}
                        </datalist>
                        <span className="mt-1 block text-xs text-slate-500">
                            Editável. Sugestão actual: {anoSugerido}. Pode escolher um ano das turmas ou escrever outro.
                        </span>
                    </label>
                    <label className="block text-sm">
                        <span className="font-medium text-slate-700">Modalidade (questionário)</span>
                        <select
                            className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                            value={modalidadeDef?.codigo || modalidade}
                            onChange={e => setModalidade(e.target.value as ModalidadeCensoCodigo)}
                            disabled={modalidadesDisponiveis.length <= 1}
                        >
                            {modalidadesDisponiveis.map(m => (
                                <option key={m.codigo} value={m.codigo}>{m.nome}</option>
                            ))}
                        </select>
                        <span className="mt-1 block text-xs text-slate-500">
                            Filtrada pelo tipo da escola: {LABELS_TIPO_ESCOLA[tipoEscola]}
                            {tipoEscola !== 'desconhecido' ? ` (${tipoEscolaInfo.fonte})` : ''}.
                            {tipoEscola === 'desconhecido' &&
                                ' Cadastre o tipo da escola ou crie turmas com nível de ensino para restringir as modalidades.'}
                        </span>
                    </label>
                    <div className="md:col-span-2 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                        <p className="font-medium text-slate-800">O que é calculado automaticamente</p>
                        <ul className="mt-2 list-disc space-y-1 pl-5">
                            <li>Matrículas e turmas por classe e turno</li>
                            <li>Matrículas por idade e sexo (idade em 31 Março do ano lectivo)</li>
                            <li>Matrículas por deficiência (se preenchida no aluno)</li>
                            <li>Professores por nível académico / formação pedagógica</li>
                            <li>Aproveitamento do ano anterior (via matrículas/transição)</li>
                        </ul>
                        <p className="mt-3 text-slate-500">
                            Classes desta modalidade: {modalidadeDef?.classes.join(', ') || '—'}
                        </p>
                    </div>
                    <div className="md:col-span-2">
                        <button
                            type="button"
                            disabled={loading}
                            onClick={handleGerar}
                            className="w-full md:w-auto rounded-xl bg-blue-600 px-5 h-11 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                        >
                            {loading ? 'A gerar…' : 'Gerar questionário do censo'}
                        </button>
                    </div>
                </div>
            )}

            {tab === 'identificacao' && (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 md:p-5 overflow-hidden">
                    <div>
                        <h2 className="text-base md:text-lg font-semibold text-slate-900">Identificação do questionário</h2>
                        <p className="mt-1 text-sm text-slate-600">
                            O código da escola é atribuído pela Direcção Municipal da Educação, bem como o ID do
                            questionário. Preencha-os aqui para que apareçam no PDF do censo.
                        </p>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                        <label className="block text-sm">
                            <span className="font-medium text-slate-700">Código da escola (Direcção Municipal)</span>
                            <input
                                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                                value={codigoEscolaMed}
                                onChange={e => setCodigoEscolaMed(e.target.value)}
                                placeholder="Código atribuído pela Direcção Municipal"
                                maxLength={40}
                            />
                            <span className="mt-1 block text-xs text-slate-500">
                                Vale para todos os anos e modalidades desta escola.
                            </span>
                        </label>
                        <label className="block text-sm">
                            <span className="font-medium text-slate-700">ID do questionário</span>
                            <input
                                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                                value={idQuestionario}
                                onChange={e => setIdQuestionario(e.target.value)}
                                placeholder="ID atribuído ao questionário"
                                maxLength={40}
                            />
                            <span className="mt-1 block text-xs text-slate-500">
                                Específico de: {anoLectivo || '—'} · {modalidadeDef?.nome || modalidade}.
                            </span>
                        </label>
                        <label className="block text-sm md:col-span-2">
                            <span className="font-medium text-slate-700">
                                Vagas da classe de ingresso
                                {modalidade === 'ensino_primario_geral'
                                    ? ' (1ª Classe)'
                                    : modalidade === 'i_ciclo_secundario_geral'
                                      ? ' (7ª Classe)'
                                      : ' (10ª Classe)'}
                            </span>
                            <input
                                type="number"
                                min={0}
                                className="mt-1 w-full max-w-xs rounded-lg border border-slate-200 px-3 py-2"
                                value={vagasClasseIngresso ?? ''}
                                onChange={e =>
                                    setVagasClasseIngresso(
                                        e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0)
                                    )
                                }
                                placeholder="Número de vagas"
                            />
                            <span className="mt-1 block text-xs text-slate-500">
                                Entra automaticamente na secção de informações específicas da classe de ingresso no PDF.
                            </span>
                        </label>
                    </div>
                    <button
                        type="button"
                        disabled={savingIdent}
                        onClick={handleSaveIdentificacao}
                        className="w-full md:w-auto rounded-xl bg-slate-800 px-4 h-11 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-60"
                    >
                        {savingIdent ? 'A guardar…' : 'Guardar identificação'}
                    </button>
                </div>
            )}
            {tab === 'mapa' && (
                <div className="space-y-5 md:space-y-6 rounded-2xl border border-slate-200 bg-white p-4 md:p-5 overflow-hidden">
                    <div>
                        <h2 className="text-base md:text-lg font-semibold text-slate-900">
                            Dados do mapa que não estão no cadastro operacional
                        </h2>
                        <p className="mt-1 text-sm text-slate-600">
                            Estes números entram automaticamente no PDF. As vagas da classe de ingresso ficam em
                            Identificação; 1ª vez / pré-escolar e formação diferenciada / LGA preenchem-se nos
                            cadastros de alunos e professores.
                        </p>
                    </div>

                    <section className="space-y-2">
                        <h3 className="font-medium text-slate-800">Turmas ao ar livre</h3>
                        {turmasAno.length === 0 ? (
                            <p className="text-sm text-slate-500">Não há turmas neste ano lectivo.</p>
                        ) : (
                            <ul className="grid gap-2 grid-cols-1 lg:grid-cols-2">
                                {turmasAno.map(t => (
                                    <li key={t.id}>
                                        <label className="flex items-center gap-2.5 min-h-10 px-3 py-2 rounded-xl border border-slate-100 bg-slate-50/80 text-sm text-slate-700">
                                            <input
                                                type="checkbox"
                                                checked={!!complementares.turmas_ar_livre?.[t.id]}
                                                onChange={e =>
                                                    setComplementares({
                                                        ...complementares,
                                                        turmas_ar_livre: {
                                                            ...(complementares.turmas_ar_livre || {}),
                                                            [t.id]: e.target.checked,
                                                        },
                                                    })
                                                }
                                                className="rounded border-slate-300 shrink-0"
                                            />
                                            <span className="truncate min-w-0">
                                                {t.nome}
                                                {t.turno ? ` · ${t.turno}` : ''}
                                            </span>
                                        </label>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>

                    {modalidade === 'ensino_primario_geral' && (
                        <>
                            <section className="space-y-3">
                                <h3 className="font-medium text-slate-800">Manuais (professores e alunos)</h3>
                                <div className="overflow-x-auto">
                                    <table className="min-w-full text-xs">
                                        <thead className="bg-slate-50 text-slate-600">
                                            <tr>
                                                <th className="px-2 py-1 text-left">Manual</th>
                                                <th className="px-2 py-1 text-left">Destino</th>
                                                {CLASSES_MANUAIS_PRIMARIO.map(c => (
                                                    <th key={c} className="px-1 py-1">
                                                        {c.replace(' Classe', '').replace('PRAEER ', 'P.')}
                                                    </th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(
                                                [
                                                    ['matematica', 'Matemática'],
                                                    ['lingua_portuguesa', 'Língua portuguesa'],
                                                    ['braille', 'Braille'],
                                                    ['outros', 'Outros'],
                                                ] as const
                                            ).flatMap(([grupo, label]) =>
                                                (['professor', 'aluno'] as const).map(ben => (
                                                    <tr key={`${grupo}-${ben}`} className="border-t border-slate-100">
                                                        <td className="px-2 py-1 font-medium">{label}</td>
                                                        <td className="px-2 py-1 capitalize">{ben}</td>
                                                        {CLASSES_MANUAIS_PRIMARIO.map(cls => {
                                                            const k = chaveManual(grupo, ben, cls)
                                                            return (
                                                                <td key={k} className="px-1 py-1">
                                                                    <input
                                                                        type="number"
                                                                        min={0}
                                                                        className="w-14 rounded border border-slate-200 px-1 py-0.5"
                                                                        value={complementares.manuais?.[k] ?? ''}
                                                                        onChange={e => {
                                                                            const next = {
                                                                                ...(complementares.manuais || {}),
                                                                            }
                                                                            const v = e.target.value
                                                                            if (v === '') delete next[k]
                                                                            else
                                                                                next[k] = Math.max(
                                                                                    0,
                                                                                    Number(v) || 0
                                                                                )
                                                                            setComplementares({
                                                                                ...complementares,
                                                                                manuais: next,
                                                                            })
                                                                        }}
                                                                    />
                                                                </td>
                                                            )
                                                        })}
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </section>

                            <section className="space-y-3">
                                <h3 className="font-medium text-slate-800">PRAEER (se a escola tiver o programa)</h3>
                                <div className="grid gap-3 grid-cols-1 md:grid-cols-3">
                                    {(['1', '2', '3'] as const).map(etapa => (
                                        <div key={etapa} className="rounded-xl border border-slate-200 p-3 overflow-hidden">
                                            <div className="mb-2 text-sm font-semibold text-slate-800">
                                                Etapa {etapa}
                                            </div>
                                            {(['manhã', 'tarde'] as const).map(turno => (
                                                <div key={turno} className="mb-2 grid grid-cols-3 gap-2">
                                                    <div className="col-span-3 text-xs font-medium capitalize text-slate-500">
                                                        {turno}
                                                    </div>
                                                    {numInput(
                                                        'Matrículas',
                                                        complementares.praeer?.[etapa]?.[turno].matriculas || 0,
                                                        n =>
                                                            setComplementares({
                                                                ...complementares,
                                                                praeer: {
                                                                    ...emptyDadosComplementares().praeer!,
                                                                    ...complementares.praeer,
                                                                    [etapa]: {
                                                                        ...emptyDadosComplementares().praeer![
                                                                            etapa
                                                                        ],
                                                                        ...complementares.praeer?.[etapa],
                                                                        [turno]: {
                                                                            ...complementares.praeer?.[etapa]?.[
                                                                                turno
                                                                            ],
                                                                            matriculas: n,
                                                                            turmas:
                                                                                complementares.praeer?.[etapa]?.[
                                                                                    turno
                                                                                ].turmas || 0,
                                                                            turmas_ar_livre:
                                                                                complementares.praeer?.[etapa]?.[
                                                                                    turno
                                                                                ].turmas_ar_livre || 0,
                                                                        },
                                                                    },
                                                                },
                                                            })
                                                    )}
                                                    {numInput(
                                                        'Turmas',
                                                        complementares.praeer?.[etapa]?.[turno].turmas || 0,
                                                        n =>
                                                            setComplementares({
                                                                ...complementares,
                                                                praeer: {
                                                                    ...emptyDadosComplementares().praeer!,
                                                                    ...complementares.praeer,
                                                                    [etapa]: {
                                                                        ...emptyDadosComplementares().praeer![
                                                                            etapa
                                                                        ],
                                                                        ...complementares.praeer?.[etapa],
                                                                        [turno]: {
                                                                            matriculas:
                                                                                complementares.praeer?.[etapa]?.[
                                                                                    turno
                                                                                ].matriculas || 0,
                                                                            turmas: n,
                                                                            turmas_ar_livre:
                                                                                complementares.praeer?.[etapa]?.[
                                                                                    turno
                                                                                ].turmas_ar_livre || 0,
                                                                        },
                                                                    },
                                                                },
                                                            })
                                                    )}
                                                    {numInput(
                                                        'Ao ar livre',
                                                        complementares.praeer?.[etapa]?.[turno].turmas_ar_livre ||
                                                            0,
                                                        n =>
                                                            setComplementares({
                                                                ...complementares,
                                                                praeer: {
                                                                    ...emptyDadosComplementares().praeer!,
                                                                    ...complementares.praeer,
                                                                    [etapa]: {
                                                                        ...emptyDadosComplementares().praeer![
                                                                            etapa
                                                                        ],
                                                                        ...complementares.praeer?.[etapa],
                                                                        [turno]: {
                                                                            matriculas:
                                                                                complementares.praeer?.[etapa]?.[
                                                                                    turno
                                                                                ].matriculas || 0,
                                                                            turmas:
                                                                                complementares.praeer?.[etapa]?.[
                                                                                    turno
                                                                                ].turmas || 0,
                                                                            turmas_ar_livre: n,
                                                                        },
                                                                    },
                                                                },
                                                            })
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            </section>
                        </>
                    )}

                    <button
                        type="button"
                        disabled={savingMapa}
                        onClick={handleSaveMapa}
                        className="w-full md:w-auto rounded-xl bg-slate-800 px-4 h-11 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-60"
                    >
                        {savingMapa ? 'A guardar…' : 'Guardar dados do mapa'}
                    </button>
                </div>
            )}

            {tab === 'infra' && infra && (
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 md:p-5 overflow-hidden">
                    <h2 className="text-base md:text-lg font-semibold text-slate-900">Infraestrutura e mobiliário</h2>
                    <p className="text-sm text-slate-600">
                        Dados manuais exigidos pelo MED — não existem no operacional pedagógico.
                    </p>
                    <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
                        {numInput('Mês início', infra.mes_inicio || 0, n => setInfra({ ...infra, mes_inicio: n || null }))}
                        {numInput('Mês término', infra.mes_termino || 0, n => setInfra({ ...infra, mes_termino: n || null }))}
                        {numInput('Total salas', infra.total_salas, n => setInfra({ ...infra, total_salas: n }))}
                        {numInput('Salas próprias', infra.salas_proprias, n => setInfra({ ...infra, salas_proprias: n }))}
                        {numInput('Salas emprestadas', infra.salas_emprestadas, n => setInfra({ ...infra, salas_emprestadas: n }))}
                        {numInput('Salas arrendadas', infra.salas_arrendadas, n => setInfra({ ...infra, salas_arrendadas: n }))}
                        {numInput('Próprias bom estado', infra.salas_proprias_bom_estado, n => setInfra({ ...infra, salas_proprias_bom_estado: n }))}
                        {numInput('Total assentos', infra.total_assentos, n => setInfra({ ...infra, total_assentos: n }))}
                        {numInput('Assentos bom estado', infra.assentos_bom_estado, n => setInfra({ ...infra, assentos_bom_estado: n }))}
                        {numInput('Assentos acessíveis', infra.assentos_acessiveis, n => setInfra({ ...infra, assentos_acessiveis: n }))}
                        {numInput('Total mesas', infra.total_mesas, n => setInfra({ ...infra, total_mesas: n }))}
                        {numInput('Mesas bom estado', infra.mesas_bom_estado, n => setInfra({ ...infra, mesas_bom_estado: n }))}
                        {numInput('Mesas acessíveis', infra.mesas_acessiveis, n => setInfra({ ...infra, mesas_acessiveis: n }))}
                        {numInput('Total quadros', infra.total_quadros, n => setInfra({ ...infra, total_quadros: n }))}
                        {numInput('Quadros bom estado', infra.quadros_bom_estado, n => setInfra({ ...infra, quadros_bom_estado: n }))}
                    </div>
                    <button
                        type="button"
                        disabled={savingInfra}
                        onClick={handleSaveInfra}
                        className="w-full md:w-auto rounded-xl bg-slate-800 px-4 h-11 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-60"
                    >
                        {savingInfra ? 'A guardar…' : 'Guardar infraestrutura'}
                    </button>
                </div>
            )}

            {tab === 'resultado' && (
                <div className="space-y-4">
                    {!p ? (
                        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
                            Ainda não gerou nenhum questionário. Use o separador Gerar.
                        </div>
                    ) : (
                        <>
                            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 overflow-hidden md:flex-row md:items-center md:justify-between">
                                <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 truncate">{p.cabecalho.modalidade_nome}</div>
                                    <div className="text-sm text-slate-600 truncate">
                                        {p.cabecalho.nome_instituicao} · Cód. {p.cabecalho.codigo_escola_med || '—'} · ID {p.cabecalho.id_questionario || '—'} · {p.cabecalho.ano_lectivo}
                                    </div>
                                    <div className="mt-1 text-xs text-slate-500">
                                        Idade em {p.cabecalho.data_referencia_idade} · {p.totais.alunos} alunos · {p.totais.turmas} turmas · {p.totais.professores} professores
                                    </div>
                                </div>
                                <div className="flex gap-2 w-full md:w-auto">
                                    <button
                                        type="button"
                                        disabled={exportingPdf}
                                        onClick={handleExportPdf}
                                        className="flex-1 md:flex-none rounded-xl bg-blue-600 px-4 h-10 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                                    >
                                        {exportingPdf ? 'A abrir PDF…' : 'Ver PDF'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleExportJson}
                                        className="flex-1 md:flex-none rounded-xl border border-slate-300 px-4 h-10 text-sm font-medium text-slate-700 hover:bg-slate-50"
                                    >
                                        JSON
                                    </button>
                                </div>
                            </div>

                            {resultado!.lacunas.length > 0 && (
                                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                                    <h3 className="font-semibold text-amber-900">Lacunas / avisos</h3>
                                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">
                                        {resultado!.lacunas.map((l, i) => (
                                            <li key={i}>{l}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                                <div className="border-b border-slate-100 px-4 py-3 font-semibold text-slate-800 text-[15px] md:text-base">
                                    Matrículas e turmas por classe e turno
                                </div>
                                <div className="lg:hidden divide-y divide-slate-100">
                                    {p.matriculas_classe_turno
                                        .filter(r => r.matriculas > 0 || r.turmas > 0)
                                        .map(r => (
                                            <div key={`${r.classe}-${r.turno}`} className="flex items-center gap-3 px-4 py-2.5 min-w-0">
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-[15px] font-medium text-slate-900 truncate">{r.classe}</p>
                                                    <p className="text-xs text-slate-500 capitalize truncate">{r.turno}</p>
                                                </div>
                                                <div className="text-right shrink-0 text-xs text-slate-600">
                                                    <div><span className="font-semibold text-slate-800">{r.matriculas}</span> mat.</div>
                                                    <div><span className="font-semibold text-slate-800">{r.turmas}</span> turmas</div>
                                                </div>
                                            </div>
                                        ))}
                                </div>
                                <div className="hidden lg:block overflow-x-auto">
                                    <table className="min-w-full text-sm">
                                        <thead className="bg-slate-50 text-left text-slate-600">
                                            <tr>
                                                <th className="px-3 py-2">Classe</th>
                                                <th className="px-3 py-2">Turno</th>
                                                <th className="px-3 py-2">Matrículas</th>
                                                <th className="px-3 py-2">Turmas</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {p.matriculas_classe_turno
                                                .filter(r => r.matriculas > 0 || r.turmas > 0)
                                                .map(r => (
                                                    <tr key={`${r.classe}-${r.turno}`} className="border-t border-slate-100">
                                                        <td className="px-3 py-2">{r.classe}</td>
                                                        <td className="px-3 py-2 capitalize">{r.turno}</td>
                                                        <td className="px-3 py-2">{r.matriculas}</td>
                                                        <td className="px-3 py-2">{r.turmas}</td>
                                                    </tr>
                                                ))}
                                        </tbody>
                                    </table>
                                </div>
                            </section>

                            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                                <div className="border-b border-slate-100 px-4 py-3 font-semibold text-slate-800 text-[15px] md:text-base">
                                    Matrículas por idade e sexo
                                </div>
                                <div className="lg:hidden divide-y divide-slate-100">
                                    {p.matriculas_idade
                                        .filter(r => r.M + r.F > 0)
                                        .map(r => (
                                            <div key={`${r.classe}-${r.faixa_etaria}`} className="flex items-center gap-3 px-4 py-2.5 min-w-0">
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-[15px] font-medium text-slate-900 truncate">{r.classe}</p>
                                                    <p className="text-xs text-slate-500 truncate">{r.faixa_etaria}</p>
                                                </div>
                                                <div className="text-right shrink-0 text-xs tabular-nums text-slate-600">
                                                    M {r.M} · F {r.F}
                                                </div>
                                            </div>
                                        ))}
                                </div>
                                <div className="hidden lg:block overflow-x-auto">
                                    <table className="min-w-full text-sm">
                                        <thead className="bg-slate-50 text-left text-slate-600">
                                            <tr>
                                                <th className="px-3 py-2">Classe</th>
                                                <th className="px-3 py-2">Faixa etária</th>
                                                <th className="px-3 py-2">M</th>
                                                <th className="px-3 py-2">F</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {p.matriculas_idade
                                                .filter(r => r.M + r.F > 0)
                                                .map(r => (
                                                    <tr key={`${r.classe}-${r.faixa_etaria}`} className="border-t border-slate-100">
                                                        <td className="px-3 py-2">{r.classe}</td>
                                                        <td className="px-3 py-2">{r.faixa_etaria}</td>
                                                        <td className="px-3 py-2">{r.M}</td>
                                                        <td className="px-3 py-2">{r.F}</td>
                                                    </tr>
                                                ))}
                                        </tbody>
                                    </table>
                                </div>
                            </section>

                            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                                <div className="border-b border-slate-100 px-4 py-3 font-semibold text-slate-800 text-[15px] md:text-base">
                                    Deficiências registadas
                                </div>
                                <div className="lg:hidden divide-y divide-slate-100">
                                    {p.matriculas_deficiencia
                                        .filter(r => r.M + r.F > 0)
                                        .map(r => (
                                            <div key={`${r.classe}-${r.tipo_deficiencia}`} className="flex items-center gap-3 px-4 py-2.5 min-w-0">
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-[15px] font-medium text-slate-900 truncate">{r.classe}</p>
                                                    <p className="text-xs text-slate-500 truncate">{LABELS_DEFICIENCIA[r.tipo_deficiencia]}</p>
                                                </div>
                                                <div className="text-right shrink-0 text-xs tabular-nums text-slate-600">
                                                    M {r.M} · F {r.F}
                                                </div>
                                            </div>
                                        ))}
                                    {p.matriculas_deficiencia.every(r => r.M + r.F === 0) && (
                                        <p className="px-4 py-4 text-sm text-slate-500">Sem dados de deficiência.</p>
                                    )}
                                </div>
                                <div className="hidden lg:block overflow-x-auto">
                                    <table className="min-w-full text-sm">
                                        <thead className="bg-slate-50 text-left text-slate-600">
                                            <tr>
                                                <th className="px-3 py-2">Classe</th>
                                                <th className="px-3 py-2">Tipo</th>
                                                <th className="px-3 py-2">M</th>
                                                <th className="px-3 py-2">F</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {p.matriculas_deficiencia
                                                .filter(r => r.M + r.F > 0)
                                                .map(r => (
                                                    <tr key={`${r.classe}-${r.tipo_deficiencia}`} className="border-t border-slate-100">
                                                        <td className="px-3 py-2">{r.classe}</td>
                                                        <td className="px-3 py-2">{LABELS_DEFICIENCIA[r.tipo_deficiencia]}</td>
                                                        <td className="px-3 py-2">{r.M}</td>
                                                        <td className="px-3 py-2">{r.F}</td>
                                                    </tr>
                                                ))}
                                            {p.matriculas_deficiencia.every(r => r.M + r.F === 0) && (
                                                <tr>
                                                    <td colSpan={4} className="px-3 py-4 text-slate-500">
                                                        Sem dados de deficiência.
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </section>

                            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                                <div className="border-b border-slate-100 px-4 py-3 font-semibold text-slate-800 text-[15px] md:text-base">
                                    Professores por nível académico
                                </div>
                                <div className="lg:hidden divide-y divide-slate-100">
                                    {p.professores_nivel_academico.map(r => (
                                        <div key={r.nivel_academico} className="flex items-center gap-3 px-4 py-2.5 min-w-0">
                                            <p className="flex-1 min-w-0 text-[15px] font-medium text-slate-900 truncate">{r.nivel_academico}</p>
                                            <div className="text-right shrink-0 text-xs tabular-nums text-slate-600">
                                                M {r.M} · F {r.F}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="hidden lg:block overflow-x-auto">
                                    <table className="min-w-full text-sm">
                                        <thead className="bg-slate-50 text-left text-slate-600">
                                            <tr>
                                                <th className="px-3 py-2">Nível</th>
                                                <th className="px-3 py-2">M</th>
                                                <th className="px-3 py-2">F</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {p.professores_nivel_academico.map(r => (
                                                <tr key={r.nivel_academico} className="border-t border-slate-100">
                                                    <td className="px-3 py-2">{r.nivel_academico}</td>
                                                    <td className="px-3 py-2">{r.M}</td>
                                                    <td className="px-3 py-2">{r.F}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <div className="grid gap-2 border-t border-slate-100 p-4 text-sm text-slate-700 grid-cols-1 md:grid-cols-2">
                                    <div>Com formação pedagógica: M {p.professores_qualificacao.com_formacao_pedagogica.M} / F {p.professores_qualificacao.com_formacao_pedagogica.F}</div>
                                    <div>Sem formação pedagógica: M {p.professores_qualificacao.sem_formacao_pedagogica.M} / F {p.professores_qualificacao.sem_formacao_pedagogica.F}</div>
                                    <div>Nacionais: M {p.professores_qualificacao.nacionais.M} / F {p.professores_qualificacao.nacionais.F}</div>
                                    <div>Estrangeiros: M {p.professores_qualificacao.estrangeiros.M} / F {p.professores_qualificacao.estrangeiros.F}</div>
                                </div>
                            </section>

                            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                                <div className="border-b border-slate-100 px-4 py-3 font-semibold text-slate-800 text-[15px] md:text-base">
                                    Aproveitamento ano lectivo anterior
                                </div>
                                <div className="lg:hidden divide-y divide-slate-100">
                                    {p.aproveitamento_ano_anterior.map(r => (
                                        <div key={r.classe} className="px-4 py-2.5 min-w-0">
                                            <p className="text-[15px] font-medium text-slate-900 truncate">{r.classe}</p>
                                            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                                                Mat. {r.matriculados.M}/{r.matriculados.F}
                                                <span className="text-slate-300 mx-1">·</span>
                                                Apr. {r.aprovados.M}/{r.aprovados.F}
                                                <span className="text-slate-300 mx-1">·</span>
                                                Rep. {r.reprovados.M}/{r.reprovados.F}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                                <div className="hidden lg:block overflow-x-auto">
                                    <table className="min-w-full text-sm">
                                        <thead className="bg-slate-50 text-left text-slate-600">
                                            <tr>
                                                <th className="px-3 py-2">Classe</th>
                                                <th className="px-3 py-2">Matric. M/F</th>
                                                <th className="px-3 py-2">Aprov. M/F</th>
                                                <th className="px-3 py-2">Reprov. M/F</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {p.aproveitamento_ano_anterior.map(r => (
                                                <tr key={r.classe} className="border-t border-slate-100">
                                                    <td className="px-3 py-2">{r.classe}</td>
                                                    <td className="px-3 py-2">{r.matriculados.M}/{r.matriculados.F}</td>
                                                    <td className="px-3 py-2">{r.aprovados.M}/{r.aprovados.F}</td>
                                                    <td className="px-3 py-2">{r.reprovados.M}/{r.reprovados.F}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </section>
                        </>
                    )}
                </div>
            )}
        </div>
    )
}

export default CensoEscolarPage
