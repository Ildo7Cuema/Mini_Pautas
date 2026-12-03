/*
component-meta:
  name: HeReportsExtrasPanel
  description: Painéis mínimos de Relatórios IES/CFP (histórico, declaração, relatório curso, certificado)
*/

import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { Button } from './ui/Button'
import { Card, CardBody } from './ui/Card'
import type { HeaderConfig } from '../utils/headerConfigUtils'
import { getApprovalThreshold } from '../utils/angolaGradeScale'
import {
    generateCertificadoFormacaoPdf,
    generateDeclaracaoNotasPDF,
    generateHistoricoAcademicoPDF,
    generateRelatorioCursoPdf,
    type HeUcRow,
} from '../utils/heReportsPdf'
import {
    getTipoInstituicao,
    labelEstudante,
    labelPeriodo,
    labelUnidadeCurricular,
    type TipoInstituicao,
} from '../utils/tipoInstituicao'
import type { ReportTabId } from '../utils/reportTabsByTipo'

interface TurmaOpt {
    id: string
    nome: string
    ano_lectivo: number
    nivel_ensino?: string
}

interface AlunoOpt {
    id: string
    nome_completo: string
    numero_processo: string
}

interface DiscNota {
    aluno_id: string
    disciplina_id: string
    disciplina_nome: string
    codigo?: string
    trimestre: number
    nota_final: number | null
}

interface HeReportsExtrasPanelProps {
    mode: Extract<
        ReportTabId,
        'historico-academico' | 'declaracao-notas' | 'relatorio-curso' | 'certificado-formacao'
    >
    turmas: TurmaOpt[]
    escolaProfile: {
        id: string
        nome?: string
        provincia?: string
        municipio?: string
        configuracoes?: Record<string, unknown> | null
    } | null
    headerConfig: HeaderConfig | null
}

export const HeReportsExtrasPanel: React.FC<HeReportsExtrasPanelProps> = ({
    mode,
    turmas,
    escolaProfile,
    headerConfig,
}) => {
    const escolaCfg = (escolaProfile?.configuracoes || {}) as Record<string, unknown>
    const tipo: TipoInstituicao = getTipoInstituicao(escolaCfg)
    const estudanteLabel = labelEstudante(escolaCfg)
    const ucLabel = labelUnidadeCurricular(escolaCfg)

    const [turmaId, setTurmaId] = useState('')
    const [alunoId, setAlunoId] = useState('')
    const [alunos, setAlunos] = useState<AlunoOpt[]>([])
    const [rows, setRows] = useState<DiscNota[]>([])
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)

    const turma = useMemo(() => turmas.find((t) => t.id === turmaId) || null, [turmas, turmaId])
    const aluno = useMemo(() => alunos.find((a) => a.id === alunoId) || null, [alunos, alunoId])
    const threshold = getApprovalThreshold(turma?.nivel_ensino)

    const needsAluno =
        mode === 'historico-academico' ||
        mode === 'declaracao-notas' ||
        mode === 'certificado-formacao'

    useEffect(() => {
        if (!turmaId) {
            setAlunos([])
            setAlunoId('')
            setRows([])
            return
        }
        let cancelled = false
        ;(async () => {
            setLoading(true)
            setError(null)
            try {
                const { data: alData, error: alErr } = await supabase
                    .from('alunos')
                    .select('id, nome_completo, numero_processo')
                    .eq('turma_id', turmaId)
                    .eq('ativo', true)
                    .order('nome_completo')
                if (alErr) throw alErr
                if (cancelled) return
                setAlunos((alData || []) as AlunoOpt[])

                const { data: discs, error: dErr } = await supabase
                    .from('disciplinas')
                    .select('id, nome, codigo_disciplina')
                    .eq('turma_id', turmaId)
                if (dErr) throw dErr

                const discMap = new Map(
                    (discs || []).map((d: { id: string; nome: string; codigo_disciplina?: string }) => [
                        d.id,
                        { nome: d.nome, codigo: d.codigo_disciplina },
                    ])
                )
                const discIds = [...discMap.keys()]
                if (discIds.length === 0) {
                    setRows([])
                    return
                }

                const { data: finais, error: nErr } = await supabase
                    .from('notas_finais')
                    .select('aluno_id, disciplina_id, trimestre, nota_final')
                    .eq('turma_id', turmaId)
                    .in('disciplina_id', discIds)
                if (nErr) throw nErr

                const list: DiscNota[] = []
                for (const n of finais || []) {
                    const meta = discMap.get(n.disciplina_id)
                    if (!meta) continue
                    list.push({
                        aluno_id: n.aluno_id,
                        disciplina_id: n.disciplina_id,
                        disciplina_nome: meta.nome,
                        codigo: meta.codigo,
                        trimestre: Number(n.trimestre) || 1,
                        nota_final:
                            n.nota_final != null && !Number.isNaN(Number(n.nota_final))
                                ? Number(n.nota_final)
                                : null,
                    })
                }
                if (!cancelled) setRows(list)
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'Erro ao carregar dados')
                    setRows([])
                }
            } finally {
                if (!cancelled) setLoading(false)
            }
        })()
        return () => {
            cancelled = true
        }
    }, [turmaId])

    const alunoRows = useMemo(
        () => (alunoId ? rows.filter((r) => r.aluno_id === alunoId) : []),
        [rows, alunoId]
    )

    const toUcRows = useCallback(
        (source: DiscNota[]): HeUcRow[] =>
            source.map((r) => ({
                codigo: r.codigo,
                nome: r.disciplina_nome,
                periodo: labelPeriodo(r.trimestre, escolaCfg),
                nota: r.nota_final,
                situacao:
                    r.nota_final == null
                        ? 'Sem classificação'
                        : r.nota_final >= threshold
                          ? tipo === 'CFP'
                              ? 'Apto'
                              : 'Aprovado'
                          : tipo === 'CFP'
                            ? 'Não apto'
                            : 'Reprovado',
            })),
        [escolaCfg, threshold, tipo]
    )

    const mediaFrom = (source: DiscNota[]) => {
        const vals = source.map((r) => r.nota_final).filter((n): n is number => n != null)
        if (!vals.length) return null
        return vals.reduce((a, b) => a + b, 0) / vals.length
    }

    const instituicao = {
        nome: escolaProfile?.nome || 'Instituição',
        provincia: escolaProfile?.provincia,
        municipio: escolaProfile?.municipio,
    }

    const handleGenerate = async () => {
        setError(null)
        setSuccess(null)
        try {
            if (!turma) throw new Error('Seleccione uma turma')

            if (mode === 'relatorio-curso') {
                const byAluno = new Map<string, number[]>()
                for (const r of rows) {
                    if (r.nota_final == null) continue
                    const arr = byAluno.get(r.aluno_id) || []
                    arr.push(r.nota_final)
                    byAluno.set(r.aluno_id, arr)
                }
                const formandos = alunos.map((a) => {
                    const notasA = byAluno.get(a.id) || []
                    const media = notasA.length
                        ? notasA.reduce((x, y) => x + y, 0) / notasA.length
                        : null
                    let resultado: 'Apto' | 'Não apto' | 'Sem classificação' = 'Sem classificação'
                    if (media != null) resultado = media >= threshold ? 'Apto' : 'Não apto'
                    return {
                        numero_processo: a.numero_processo,
                        nome: a.nome_completo,
                        nota: media,
                        resultado,
                    }
                })
                const aprovados = formandos.filter((f) => f.resultado === 'Apto').length
                const reprovados = formandos.filter((f) => f.resultado === 'Não apto').length
                const sem_nota = formandos.filter((f) => f.resultado === 'Sem classificação').length
                const medias = formandos
                    .map((f) => f.nota)
                    .filter((n): n is number => n != null)
                await generateRelatorioCursoPdf(
                    {
                        instituicao,
                        curso: {
                            nome: turma.nome,
                            edicao: turma.nome,
                            ano_lectivo: turma.ano_lectivo,
                        },
                        estatisticas: {
                            total: formandos.length,
                            aprovados,
                            reprovados,
                            sem_nota,
                            taxa_aprovacao: formandos.length
                                ? (aprovados / formandos.length) * 100
                                : 0,
                            media: medias.length
                                ? medias.reduce((a, b) => a + b, 0) / medias.length
                                : null,
                        },
                        formandos,
                    },
                    headerConfig
                )
                setSuccess('PDF do relatório do curso gerado.')
                return
            }

            if (!aluno) throw new Error(`Seleccione um ${estudanteLabel.toLowerCase()}`)
            const linhas = toUcRows(alunoRows)
            const media = mediaFrom(alunoRows)

            if (mode === 'historico-academico') {
                await generateHistoricoAcademicoPDF(
                    {
                        instituicao,
                        estudante: {
                            nome: aluno.nome_completo,
                            numero_processo: aluno.numero_processo,
                            turma: turma.nome,
                            ano_lectivo: turma.ano_lectivo,
                        },
                        linhas,
                        media,
                    },
                    headerConfig
                )
                setSuccess('Histórico académico gerado.')
                return
            }

            if (mode === 'declaracao-notas') {
                await generateDeclaracaoNotasPDF(
                    {
                        instituicao,
                        estudante: {
                            nome: aluno.nome_completo,
                            numero_processo: aluno.numero_processo,
                            turma: turma.nome,
                            ano_lectivo: turma.ano_lectivo,
                        },
                        linhas,
                        media,
                        finalidade: 'os devidos efeitos',
                    },
                    headerConfig
                )
                setSuccess('Declaração de notas gerada.')
                return
            }

            if (mode === 'certificado-formacao') {
                await generateCertificadoFormacaoPdf(
                    {
                        instituicao,
                        formando: {
                            nome: aluno.nome_completo,
                            numero_processo: aluno.numero_processo,
                        },
                        curso: {
                            nome: turma.nome,
                            classificacao_final: media,
                            modulos: [...new Set(alunoRows.map((r) => r.disciplina_nome))],
                        },
                        local_data: new Date().toLocaleDateString('pt-AO'),
                    },
                    headerConfig
                )
                setSuccess('Minuta de certificado gerada.')
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Erro ao gerar PDF')
        }
    }

    const titles: Record<typeof mode, string> = {
        'historico-academico': 'Histórico académico',
        'declaracao-notas': 'Declaração de notas',
        'relatorio-curso': 'Relatório final do curso / edição',
        'certificado-formacao': 'Certificado de formação profissional',
    }

    const hints: Record<typeof mode, string> = {
        'historico-academico': `Percurso do ${estudanteLabel.toLowerCase()} com ${ucLabel.toLowerCase()}s e classificações (PDF mínimo).`,
        'declaracao-notas': 'Declaração com notas para serviços académicos / exteriores.',
        'relatorio-curso':
            'Estatísticas da edição e pauta consolidada apto/não apto (D.E. 513/21 — dossier).',
        'certificado-formacao':
            'Minuta de certificado. A homologação oficial pelo INEFOP é processo externo.',
    }

    return (
        <div className="space-y-4">
            <Card>
                <CardBody className="space-y-4 p-4 md:p-5">
                    <div>
                        <h3 className="text-lg font-semibold text-slate-900">{titles[mode]}</h3>
                        <p className="text-sm text-slate-500 mt-1">{hints[mode]}</p>
                    </div>

                    {error && (
                        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                            {error}
                        </div>
                    )}
                    {success && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                            {success}
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="form-label">Turma / edição</label>
                            <select
                                className="form-input min-h-touch"
                                value={turmaId}
                                onChange={(e) => {
                                    setTurmaId(e.target.value)
                                    setAlunoId('')
                                }}
                            >
                                <option value="">Seleccione…</option>
                                {turmas.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.nome} ({t.ano_lectivo})
                                    </option>
                                ))}
                            </select>
                        </div>
                        {needsAluno && (
                            <div>
                                <label className="form-label">{estudanteLabel}</label>
                                <select
                                    className="form-input min-h-touch"
                                    value={alunoId}
                                    onChange={(e) => setAlunoId(e.target.value)}
                                    disabled={!turmaId || loading}
                                >
                                    <option value="">Seleccione…</option>
                                    {alunos.map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.numero_processo ? `${a.numero_processo} — ` : ''}
                                            {a.nome_completo}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </div>

                    {loading && <p className="text-sm text-slate-500">A carregar dados…</p>}

                    {!loading && turmaId && needsAluno && alunoId && (
                        <div className="overflow-x-auto rounded-xl border border-slate-200">
                            <table className="min-w-full text-sm">
                                <thead className="bg-slate-50 text-left text-slate-600">
                                    <tr>
                                        <th className="px-3 py-2 font-medium">{ucLabel}</th>
                                        <th className="px-3 py-2 font-medium">Período</th>
                                        <th className="px-3 py-2 font-medium">Nota</th>
                                        <th className="px-3 py-2 font-medium">Situação</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {toUcRows(alunoRows).map((r, i) => (
                                        <tr key={i} className="border-t border-slate-100">
                                            <td className="px-3 py-2">{r.nome}</td>
                                            <td className="px-3 py-2">{r.periodo}</td>
                                            <td className="px-3 py-2">
                                                {r.nota != null ? r.nota.toFixed(1) : '—'}
                                            </td>
                                            <td className="px-3 py-2">{r.situacao}</td>
                                        </tr>
                                    ))}
                                    {alunoRows.length === 0 && (
                                        <tr>
                                            <td
                                                colSpan={4}
                                                className="px-3 py-6 text-center text-slate-500"
                                            >
                                                Sem notas finais para este {estudanteLabel.toLowerCase()}.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {!loading && turmaId && mode === 'relatorio-curso' && (
                        <p className="text-sm text-slate-600">
                            {alunos.length} formando(s) na edição. O PDF inclui estatísticas e pauta
                            apto/não apto com base nas médias das {ucLabel.toLowerCase()}s.
                        </p>
                    )}

                    <div className="flex justify-end">
                        <Button
                            type="button"
                            onClick={handleGenerate}
                            disabled={loading || !turmaId || (needsAluno && !alunoId)}
                        >
                            Gerar PDF
                        </Button>
                    </div>
                </CardBody>
            </Card>
        </div>
    )
}
