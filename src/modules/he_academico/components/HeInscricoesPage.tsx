import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../../contexts/AuthContext'
import { Button } from '../../../components/ui/Button'
import { Card, CardBody } from '../../../components/ui/Card'
import { Icons } from '../../../components/ui/Icons'
import { translateError } from '../../../utils/translations'
import { getTipoInstituicao, labelPeriodo } from '../../../utils/tipoInstituicao'
import { listCursos } from '../api/cursos'
import { listPacotes } from '../api/pacotes'
import {
    anularInscricaoPacote,
    cancelarMatriculaCurso,
    createMatriculaCurso,
    inscreverPacote,
    listAlunosDaEscola,
    listInscricoesPacote,
    listMatriculasCurso,
    type HeInscricaoPacote,
    type HeMatriculaCurso,
} from '../api/inscricoes'
import type { HeCurso, HePacote } from '../types'
import { HeCancelarMatriculaModal } from './HeCancelarMatriculaModal'
import {
    HE_MATRICULA_ESTADO_LABELS,
    HeHint,
    HeStatusBadge,
    HeWorkflowGuide,
} from './HeShared'

interface HeInscricoesPageProps {
    onNavigate?: (page: string) => void
}

export function HeInscricoesPage({ onNavigate }: HeInscricoesPageProps) {
    const { escolaProfile } = useAuth()
    const escolaId = escolaProfile?.id || ''
    const cfg = escolaProfile?.configuracoes as Record<string, unknown> | undefined
    const tipo = getTipoInstituicao(cfg)
    const regime = tipo === 'CFP' ? 'CFP' : 'IES'

    const [cursos, setCursos] = useState<HeCurso[]>([])
    const [pacotes, setPacotes] = useState<HePacote[]>([])
    const [alunos, setAlunos] = useState<
        Array<{ id: string; nome_completo: string; numero_processo: string }>
    >([])
    const [matriculas, setMatriculas] = useState<HeMatriculaCurso[]>([])
    const [inscricoes, setInscricoes] = useState<HeInscricaoPacote[]>([])
    const [selectedMatId, setSelectedMatId] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [showMatForm, setShowMatForm] = useState(false)
    const [showCancelarMatModal, setShowCancelarMatModal] = useState(false)
    const [matriculaToCancel, setMatriculaToCancel] = useState<HeMatriculaCurso | null>(null)
    const [alunoSearch, setAlunoSearch] = useState('')
    const [matSearch, setMatSearch] = useState('')

    const [cursoId, setCursoId] = useState('')
    const [alunoId, setAlunoId] = useState('')
    const [anoIngresso, setAnoIngresso] = useState('2026/2027')
    const [pacoteId, setPacoteId] = useState('')

    const alunosFiltrados = useMemo(() => {
        const q = alunoSearch.trim().toLowerCase()
        if (!q) return alunos
        return alunos.filter(
            (a) =>
                a.nome_completo.toLowerCase().includes(q) ||
                a.numero_processo.toLowerCase().includes(q)
        )
    }, [alunos, alunoSearch])

    const matriculasFiltradas = useMemo(() => {
        const q = matSearch.trim().toLowerCase()
        if (!q) return matriculas
        return matriculas.filter(
            (m) =>
                (m.alunos?.nome_completo || '').toLowerCase().includes(q) ||
                (m.he_cursos?.nome || '').toLowerCase().includes(q) ||
                (m.alunos?.numero_processo || '').toLowerCase().includes(q)
        )
    }, [matriculas, matSearch])

    const load = useCallback(async () => {
        if (!escolaId) return
        setLoading(true)
        setError(null)
        try {
            const [c, p, a, m] = await Promise.all([
                listCursos(escolaId, regime),
                listPacotes(escolaId),
                listAlunosDaEscola(escolaId),
                listMatriculasCurso(escolaId),
            ])
            setCursos(c)
            setPacotes(p.filter((x) => x.estado === 'PUBLICADO'))
            setAlunos(a)
            setMatriculas(m)
            setCursoId((prev) => prev || c[0]?.id || '')
            setAlunoId((prev) => {
                if (prev && a.some((x) => x.id === prev)) return prev
                return a[0]?.id || ''
            })
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao carregar inscrições'))
        } finally {
            setLoading(false)
        }
    }, [escolaId, regime])

    useEffect(() => {
        void load()
    }, [load])

    useEffect(() => {
        if (!selectedMatId) {
            setInscricoes([])
            setPacoteId('')
            return
        }
        let cancelled = false
        ;(async () => {
            try {
                const rows = await listInscricoesPacote(selectedMatId)
                if (!cancelled) setInscricoes(rows)
            } catch (err) {
                if (!cancelled) {
                    setError(
                        translateError(
                            err instanceof Error ? err.message : 'Erro ao carregar pacotes inscritos'
                        )
                    )
                }
            }
        })()
        return () => {
            cancelled = true
        }
    }, [selectedMatId])

    const handleMatricular = async () => {
        if (!escolaId || !cursoId || !alunoId) {
            setError('Seleccione curso e estudante')
            return
        }
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            const m = await createMatriculaCurso({
                escola_id: escolaId,
                curso_id: cursoId,
                aluno_id: alunoId,
                ano_ingresso: anoIngresso,
            })
            setSuccess('Matrícula no curso criada — agora inscreva num pacote publicado')
            setSelectedMatId(m.id)
            setShowMatForm(false)
            await load()
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Erro ao matricular'
            if (/unique|duplicate/i.test(msg)) {
                setError('Este estudante já tem matrícula activa neste curso')
            } else {
                setError(translateError(msg))
            }
        } finally {
            setSaving(false)
        }
    }

    const handleInscrever = async () => {
        if (!selectedMatId || !pacoteId) {
            setError('Seleccione a matrícula e um pacote publicado')
            return
        }
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            const result = await inscreverPacote(selectedMatId, pacoteId)
            setSuccess(`Inscrito no pacote (${result.itens} UC/módulos)`)
            setPacoteId('')
            setInscricoes(await listInscricoesPacote(selectedMatId))
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Erro ao inscrever no pacote'
            if (/unique|duplicate|já/i.test(msg)) {
                setError('O estudante já está inscrito neste pacote')
            } else {
                setError(translateError(msg))
            }
        } finally {
            setSaving(false)
        }
    }

    const handleAnularInscricao = async (insc: HeInscricaoPacote) => {
        if (!window.confirm(`Anular inscrição em «${insc.he_pacotes?.nome || 'pacote'}»?`)) return
        setSaving(true)
        setError(null)
        try {
            await anularInscricaoPacote(insc.id)
            setSuccess('Inscrição anulada')
            if (selectedMatId) setInscricoes(await listInscricoesPacote(selectedMatId))
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao anular'))
        } finally {
            setSaving(false)
        }
    }

    const openCancelarMatricula = (mat: HeMatriculaCurso) => {
        setMatriculaToCancel(mat)
        setShowCancelarMatModal(true)
    }

    const handleCancelarMatricula = async () => {
        if (!matriculaToCancel) return
        setSaving(true)
        setError(null)
        try {
            await cancelarMatriculaCurso(matriculaToCancel.id)
            setShowCancelarMatModal(false)
            setSuccess('Matrícula cancelada')
            if (selectedMatId === matriculaToCancel.id) setSelectedMatId(null)
            setMatriculaToCancel(null)
            await load()
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao cancelar'))
        } finally {
            setSaving(false)
        }
    }

    if (tipo === 'MED') {
        return (
            <div className="p-4 md:p-6">
                <Card>
                    <CardBody className="p-6 text-sm text-slate-600">
                        Inscrições por pacote estão disponíveis apenas para IES e CFP.
                    </CardBody>
                </Card>
            </div>
        )
    }

    const selectedMat = matriculas.find((m) => m.id === selectedMatId) || null
    const pacotesDoCurso = pacotes.filter(
        (p) => !selectedMat || p.curso_id === selectedMat.curso_id
    )
    const pacotesDisponiveis = pacotesDoCurso.filter(
        (p) => !inscricoes.some((i) => i.pacote_id === p.id)
    )

    return (
        <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
            <HeWorkflowGuide
                current="inscricoes"
                isIes={tipo === 'IES'}
                onNavigate={onNavigate}
            />

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h1 className="text-xl md:text-2xl font-bold text-slate-900">Inscrições</h1>
                    <p className="text-sm text-slate-500 mt-1">
                        1) Matricular no curso · 2) Inscrever no pacote do período.
                    </p>
                </div>
                <Button
                    variant="primary"
                    className="min-h-[44px]"
                    onClick={() => setShowMatForm((v) => !v)}
                    disabled={cursos.length === 0}
                >
                    {showMatForm ? 'Cancelar' : 'Nova matrícula'}
                </Button>
            </div>

            {cursos.length === 0 && (
                <HeHint tone="warn">
                    Sem cursos activos.{' '}
                    <button
                        type="button"
                        className="underline font-medium"
                        onClick={() => onNavigate?.('he-cursos')}
                    >
                        Criar curso
                    </button>
                </HeHint>
            )}

            {pacotes.length === 0 && cursos.length > 0 && (
                <HeHint tone="warn">
                    Ainda não há pacotes publicados. Publique um pacote para poder inscrever.{' '}
                    <button
                        type="button"
                        className="underline font-medium"
                        onClick={() => onNavigate?.('he-pacotes')}
                    >
                        Ir para Pacotes
                    </button>
                </HeHint>
            )}

            {alunos.length === 0 && (
                <HeHint tone="warn">
                    Não há estudantes nas turmas desta instituição. Crie uma turma (ex.: «Cadastro
                    2026») e adicione estudantes em{' '}
                    <button
                        type="button"
                        className="underline font-medium"
                        onClick={() => onNavigate?.('classes')}
                    >
                        Turmas
                    </button>
                    .
                </HeHint>
            )}

            {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {error}
                </div>
            )}
            {success && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                    {success}
                </div>
            )}

            {showMatForm && (
                <Card>
                    <CardBody className="p-4 space-y-3">
                        <h2 className="text-sm font-semibold text-slate-700">Nova matrícula no curso</h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label
                                    htmlFor="he-mat-curso"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Curso *
                                </label>
                                <select
                                    id="he-mat-curso"
                                    value={cursoId}
                                    onChange={(e) => setCursoId(e.target.value)}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm bg-white"
                                >
                                    {cursos.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.nome}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label
                                    htmlFor="he-mat-ano"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Ano de ingresso
                                </label>
                                <input
                                    id="he-mat-ano"
                                    value={anoIngresso}
                                    onChange={(e) => setAnoIngresso(e.target.value)}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                />
                            </div>
                            <div className="sm:col-span-2 space-y-2">
                                <label
                                    htmlFor="he-mat-aluno-search"
                                    className="block text-sm font-medium text-slate-700"
                                >
                                    Estudante *
                                </label>
                                <input
                                    id="he-mat-aluno-search"
                                    value={alunoSearch}
                                    onChange={(e) => setAlunoSearch(e.target.value)}
                                    placeholder="Pesquisar por nome ou nº de processo…"
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                />
                                <select
                                    value={alunoId}
                                    onChange={(e) => setAlunoId(e.target.value)}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm bg-white"
                                    aria-label="Seleccionar estudante"
                                >
                                    {alunosFiltrados.length === 0 && (
                                        <option value="">Sem estudantes encontrados</option>
                                    )}
                                    {alunosFiltrados.map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.nome_completo} ({a.numero_processo})
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        <div className="flex justify-end">
                            <Button
                                variant="primary"
                                loading={saving}
                                onClick={handleMatricular}
                                className="min-h-[44px]"
                                disabled={!cursoId || !alunoId}
                            >
                                Matricular no curso
                            </Button>
                        </div>
                    </CardBody>
                </Card>
            )}

            {loading ? (
                <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="text-sm font-semibold text-slate-600 uppercase tracking-wide">
                                Matrículas activas
                            </h2>
                        </div>
                        {matriculas.length > 0 && (
                            <input
                                value={matSearch}
                                onChange={(e) => setMatSearch(e.target.value)}
                                placeholder="Filtrar matrículas…"
                                className="w-full h-10 px-3 border border-slate-300 rounded-xl text-sm"
                                aria-label="Filtrar matrículas"
                            />
                        )}
                        {matriculasFiltradas.length === 0 ? (
                            <Card>
                                <CardBody className="p-6 text-center text-sm text-slate-500">
                                    <Icons.Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                                    {matriculas.length === 0
                                        ? 'Ainda não há matrículas de curso.'
                                        : 'Nenhuma matrícula neste filtro.'}
                                </CardBody>
                            </Card>
                        ) : (
                            matriculasFiltradas.map((m) => (
                                <div
                                    key={m.id}
                                    className={`rounded-xl border transition-colors ${
                                        selectedMatId === m.id
                                            ? 'border-primary-300 bg-primary-50'
                                            : 'border-slate-200 bg-white'
                                    }`}
                                >
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedMatId(m.id)
                                            setSuccess(null)
                                            setError(null)
                                        }}
                                        className="w-full text-left px-4 py-3 min-h-[44px]"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <p className="font-medium text-slate-900">
                                                {m.alunos?.nome_completo || 'Estudante'}
                                            </p>
                                            <HeStatusBadge
                                                estado={m.estado}
                                                labels={HE_MATRICULA_ESTADO_LABELS}
                                            />
                                        </div>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            {m.he_cursos?.nome} · {m.ano_ingresso}
                                            {m.alunos?.numero_processo
                                                ? ` · ${m.alunos.numero_processo}`
                                                : ''}
                                        </p>
                                    </button>
                                    {selectedMatId === m.id && (
                                        <div className="px-4 pb-3">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="min-h-[36px] text-red-600"
                                                disabled={saving}
                                                onClick={() => openCancelarMatricula(m)}
                                            >
                                                Cancelar matrícula
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            ))
                        )}
                    </div>

                    <div className="space-y-3">
                        <h2 className="text-sm font-semibold text-slate-600 uppercase tracking-wide">
                            Inscrição em pacote
                        </h2>
                        {!selectedMat ? (
                            <Card>
                                <CardBody className="p-6 text-sm text-slate-500">
                                    Seleccione uma matrícula à esquerda.
                                </CardBody>
                            </Card>
                        ) : (
                            <>
                                <Card>
                                    <CardBody className="p-4 space-y-3">
                                        <p className="text-sm text-slate-600">
                                            <span className="font-medium text-slate-900">
                                                {selectedMat.alunos?.nome_completo}
                                            </span>{' '}
                                            · {selectedMat.he_cursos?.nome}
                                        </p>
                                        <select
                                            value={pacoteId}
                                            onChange={(e) => setPacoteId(e.target.value)}
                                            className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm bg-white"
                                            aria-label="Pacote publicado"
                                        >
                                            <option value="">Pacote publicado…</option>
                                            {pacotesDisponiveis.map((p) => (
                                                <option key={p.id} value={p.id}>
                                                    {p.nome} · {p.ano_lectivo} ·{' '}
                                                    {labelPeriodo(p.periodo, cfg)}
                                                </option>
                                            ))}
                                        </select>
                                        {pacotesDisponiveis.length === 0 && (
                                            <p className="text-xs text-slate-500">
                                                Não há pacotes publicados disponíveis para este curso
                                                (ou já está inscrito em todos).
                                            </p>
                                        )}
                                        <Button
                                            variant="primary"
                                            loading={saving}
                                            onClick={handleInscrever}
                                            className="w-full min-h-[44px]"
                                            disabled={!pacoteId}
                                        >
                                            Inscrever no pacote completo
                                        </Button>
                                    </CardBody>
                                </Card>
                                <div className="space-y-2">
                                    <h3 className="text-xs font-semibold text-slate-500 uppercase">
                                        Pacotes inscritos
                                    </h3>
                                    {inscricoes.length === 0 ? (
                                        <p className="text-sm text-slate-500 px-1">
                                            Sem pacotes inscritos.
                                        </p>
                                    ) : (
                                        inscricoes.map((i) => (
                                            <div
                                                key={i.id}
                                                className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex items-start justify-between gap-2"
                                            >
                                                <div className="min-w-0">
                                                    <p className="font-medium text-slate-900">
                                                        {i.he_pacotes?.nome || 'Pacote'}
                                                    </p>
                                                    <p className="text-xs text-slate-500 mt-0.5">
                                                        {i.he_pacotes?.ano_lectivo} ·{' '}
                                                        {i.he_pacotes
                                                            ? labelPeriodo(i.he_pacotes.periodo, cfg)
                                                            : ''}{' '}
                                                        · {i.estado === 'ACTIVA' ? 'Activa' : i.estado}
                                                    </p>
                                                </div>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="min-h-[36px] text-red-600 shrink-0"
                                                    loading={saving}
                                                    onClick={() => handleAnularInscricao(i)}
                                                >
                                                    Anular
                                                </Button>
                                            </div>
                                        ))
                                    )}
                                </div>
                                {tipo === 'IES' && (
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        className="min-h-[40px]"
                                        onClick={() => onNavigate?.('he-trabalhos-finais')}
                                    >
                                        Gerir trabalhos finais
                                    </Button>
                                )}
                            </>
                        )}
                    </div>
                </div>
            )}

            <HeCancelarMatriculaModal
                isOpen={showCancelarMatModal}
                matricula={matriculaToCancel}
                inscricoesActivas={
                    matriculaToCancel && selectedMatId === matriculaToCancel.id
                        ? inscricoes.length
                        : 0
                }
                cfg={cfg}
                loading={saving}
                onClose={() => {
                    if (!saving) {
                        setShowCancelarMatModal(false)
                        setMatriculaToCancel(null)
                    }
                }}
                onConfirm={() => {
                    void handleCancelarMatricula()
                }}
            />
        </div>
    )
}

export default HeInscricoesPage
