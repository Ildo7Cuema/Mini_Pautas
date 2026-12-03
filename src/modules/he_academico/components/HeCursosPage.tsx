import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../../contexts/AuthContext'
import { Button } from '../../../components/ui/Button'
import { Card, CardBody } from '../../../components/ui/Card'
import { Icons } from '../../../components/ui/Icons'
import { translateError } from '../../../utils/translations'
import {
    getTipoInstituicao,
    labelUnidadeCurricular,
} from '../../../utils/tipoInstituicao'
import {
    createCurso,
    createUnidadeOrganica,
    deactivateCurso,
    listCursos,
    listUnidadesOrganicas,
    updateCurso,
} from '../api/cursos'
import {
    HE_CICLO_LABELS,
    HE_CICLOS_CFP,
    HE_CICLOS_IES,
    type HeCiclo,
    type HeCurso,
    type HeRegime,
    type HeUnidadeOrganica,
} from '../types'
import { HeHint, HeWorkflowGuide } from './HeShared'

interface HeCursosPageProps {
    onNavigate?: (page: string) => void
}

export function HeCursosPage({ onNavigate }: HeCursosPageProps) {
    const { escolaProfile } = useAuth()
    const escolaId = escolaProfile?.id || ''
    const cfg = escolaProfile?.configuracoes as Record<string, unknown> | undefined
    const tipo = getTipoInstituicao(cfg)
    const regimeDefault: HeRegime = tipo === 'CFP' ? 'CFP' : 'IES'

    const [cursos, setCursos] = useState<HeCurso[]>([])
    const [unidades, setUnidades] = useState<HeUnidadeOrganica[]>([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [showForm, setShowForm] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [search, setSearch] = useState('')

    const [nome, setNome] = useState('')
    const [codigo, setCodigo] = useState('')
    const [ciclo, setCiclo] = useState<HeCiclo>(
        regimeDefault === 'CFP' ? 'CURSO_PROFISSIONAL' : 'LICENCIATURA'
    )
    const [duracaoMeses, setDuracaoMeses] = useState('')
    const [uoId, setUoId] = useState('')
    const [novaUoNome, setNovaUoNome] = useState('')
    const [novaUoCodigo, setNovaUoCodigo] = useState('')

    const ciclos = useMemo(
        () => (regimeDefault === 'CFP' ? HE_CICLOS_CFP : HE_CICLOS_IES),
        [regimeDefault]
    )

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase()
        if (!q) return cursos
        return cursos.filter(
            (c) =>
                c.nome.toLowerCase().includes(q) ||
                c.codigo.toLowerCase().includes(q) ||
                HE_CICLO_LABELS[c.ciclo].toLowerCase().includes(q)
        )
    }, [cursos, search])

    const load = useCallback(async () => {
        if (!escolaId) return
        setLoading(true)
        setError(null)
        try {
            const [c, u] = await Promise.all([
                listCursos(escolaId, regimeDefault),
                regimeDefault === 'IES' ? listUnidadesOrganicas(escolaId) : Promise.resolve([]),
            ])
            setCursos(c)
            setUnidades(u)
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao carregar cursos'))
        } finally {
            setLoading(false)
        }
    }, [escolaId, regimeDefault])

    useEffect(() => {
        void load()
    }, [load])

    const resetForm = () => {
        setNome('')
        setCodigo('')
        setDuracaoMeses('')
        setNovaUoNome('')
        setNovaUoCodigo('')
        setUoId('')
        setCiclo(regimeDefault === 'CFP' ? 'CURSO_PROFISSIONAL' : 'LICENCIATURA')
        setEditingId(null)
        setShowForm(false)
    }

    const openEdit = (curso: HeCurso) => {
        setEditingId(curso.id)
        setNome(curso.nome)
        setCodigo(curso.codigo)
        setCiclo(curso.ciclo)
        setUoId(curso.unidade_organica_id || '')
        setDuracaoMeses(curso.duracao_meses != null ? String(curso.duracao_meses) : '')
        setShowForm(true)
        setSuccess(null)
        setError(null)
    }

    const handleSave = async () => {
        if (!escolaId || !nome.trim() || !codigo.trim()) {
            setError('Nome e código são obrigatórios')
            return
        }
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            let unidadeId = uoId || null
            if (regimeDefault === 'IES' && !unidadeId && novaUoNome.trim() && novaUoCodigo.trim()) {
                const uo = await createUnidadeOrganica({
                    escola_id: escolaId,
                    nome: novaUoNome,
                    codigo: novaUoCodigo,
                })
                unidadeId = uo.id
                setUnidades((prev) => [...prev, uo])
            }

            const duracao =
                duracaoMeses.trim() === '' ? null : Math.max(1, Number(duracaoMeses) || 0)

            if (editingId) {
                await updateCurso(editingId, {
                    nome,
                    codigo,
                    ciclo,
                    unidade_organica_id: unidadeId,
                    duracao_meses: duracao,
                })
                setSuccess('Curso actualizado')
            } else {
                await createCurso({
                    escola_id: escolaId,
                    nome,
                    codigo,
                    regime: regimeDefault,
                    ciclo,
                    unidade_organica_id: unidadeId,
                    duracao_meses: duracao,
                })
                setSuccess('Curso criado — avance para Pacotes')
            }
            resetForm()
            await load()
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Erro ao guardar curso'
            if (/unique|duplicate/i.test(msg)) {
                setError('Já existe um curso com este código nesta instituição')
            } else {
                setError(translateError(msg))
            }
        } finally {
            setSaving(false)
        }
    }

    const handleDeactivate = async (curso: HeCurso) => {
        if (!window.confirm(`Desactivar «${curso.nome}»? Deixa de aparecer na oferta activa.`)) {
            return
        }
        setSaving(true)
        setError(null)
        try {
            await deactivateCurso(curso.id)
            setSuccess('Curso desactivado')
            if (editingId === curso.id) resetForm()
            await load()
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao desactivar'))
        } finally {
            setSaving(false)
        }
    }

    if (tipo === 'MED') {
        return (
            <div className="p-4 md:p-6">
                <Card>
                    <CardBody className="p-6 text-sm text-slate-600">
                        Esta área está disponível apenas para instituições IES ou CFP.
                        Altere o perfil institucional em Configurações.
                    </CardBody>
                </Card>
            </div>
        )
    }

    return (
        <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
            <HeWorkflowGuide
                current="cursos"
                isIes={tipo === 'IES'}
                onNavigate={onNavigate}
            />

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h1 className="text-xl md:text-2xl font-bold text-slate-900">
                        {regimeDefault === 'CFP' ? 'Cursos de formação' : 'Cursos académicos'}
                    </h1>
                    <p className="text-sm text-slate-500 mt-1">
                        Defina a oferta. Depois crie pacotes com{' '}
                        {labelUnidadeCurricular(cfg).toLowerCase()}s por período.
                    </p>
                </div>
                <Button
                    variant="primary"
                    className="min-h-[44px]"
                    onClick={() => {
                        if (showForm && !editingId) {
                            resetForm()
                        } else {
                            resetForm()
                            setShowForm(true)
                        }
                    }}
                >
                    {showForm && !editingId ? 'Cancelar' : 'Novo curso'}
                </Button>
            </div>

            {cursos.length === 0 && !showForm && (
                <HeHint>
                    Comece aqui: crie o primeiro curso. Em seguida configure docentes em{' '}
                    <button
                        type="button"
                        className="underline font-medium"
                        onClick={() => onNavigate?.('teachers')}
                    >
                        Professores
                    </button>{' '}
                    e avance para Pacotes.
                </HeHint>
            )}

            {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {error}
                </div>
            )}
            {success && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <span>{success}</span>
                    {cursos.length > 0 && (
                        <Button
                            variant="secondary"
                            size="sm"
                            className="min-h-[40px]"
                            onClick={() => onNavigate?.('he-pacotes')}
                        >
                            Ir para Pacotes
                        </Button>
                    )}
                </div>
            )}

            {showForm && (
                <Card>
                    <CardBody className="p-4 md:p-5 space-y-3">
                        <h2 className="text-sm font-semibold text-slate-700">
                            {editingId ? 'Editar curso' : 'Novo curso'}
                        </h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label
                                    htmlFor="he-curso-nome"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Nome *
                                </label>
                                <input
                                    id="he-curso-nome"
                                    value={nome}
                                    onChange={(e) => setNome(e.target.value)}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                    placeholder={
                                        regimeDefault === 'CFP'
                                            ? 'Ex.: Gestão de Empresas'
                                            : 'Ex.: Licenciatura em Direito'
                                    }
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor="he-curso-codigo"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Código *
                                </label>
                                <input
                                    id="he-curso-codigo"
                                    value={codigo}
                                    onChange={(e) => setCodigo(e.target.value)}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                    placeholder="Ex.: DIR-LIC"
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor="he-curso-ciclo"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Ciclo *
                                </label>
                                <select
                                    id="he-curso-ciclo"
                                    value={ciclo}
                                    onChange={(e) => setCiclo(e.target.value as HeCiclo)}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm bg-white"
                                >
                                    {ciclos.map((c) => (
                                        <option key={c} value={c}>
                                            {HE_CICLO_LABELS[c]}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label
                                    htmlFor="he-curso-duracao"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Duração (meses)
                                </label>
                                <input
                                    id="he-curso-duracao"
                                    type="number"
                                    min={1}
                                    value={duracaoMeses}
                                    onChange={(e) => setDuracaoMeses(e.target.value)}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                    placeholder={regimeDefault === 'CFP' ? 'Ex.: 6' : 'Ex.: 48'}
                                />
                            </div>
                            {regimeDefault === 'IES' && (
                                <div className="sm:col-span-2">
                                    <label
                                        htmlFor="he-curso-uo"
                                        className="block text-sm font-medium text-slate-700 mb-1.5"
                                    >
                                        Unidade orgânica
                                    </label>
                                    <select
                                        id="he-curso-uo"
                                        value={uoId}
                                        onChange={(e) => setUoId(e.target.value)}
                                        className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm bg-white"
                                    >
                                        <option value="">Seleccione ou crie abaixo…</option>
                                        {unidades.map((u) => (
                                            <option key={u.id} value={u.id}>
                                                {u.nome} ({u.codigo})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}
                        </div>

                        {regimeDefault === 'IES' && !uoId && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-100 p-3">
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 mb-1">
                                        Nova unidade — nome
                                    </label>
                                    <input
                                        value={novaUoNome}
                                        onChange={(e) => setNovaUoNome(e.target.value)}
                                        className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                                        placeholder="Faculdade de Direito"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 mb-1">
                                        Nova unidade — código
                                    </label>
                                    <input
                                        value={novaUoCodigo}
                                        onChange={(e) => setNovaUoCodigo(e.target.value)}
                                        className="w-full h-10 px-3 border border-slate-300 rounded-lg text-sm"
                                        placeholder="FD"
                                    />
                                </div>
                            </div>
                        )}

                        <div className="flex flex-wrap justify-end gap-2">
                            {editingId && (
                                <Button
                                    variant="ghost"
                                    onClick={resetForm}
                                    className="min-h-[44px]"
                                >
                                    Cancelar edição
                                </Button>
                            )}
                            <Button
                                variant="primary"
                                loading={saving}
                                onClick={handleSave}
                                className="min-h-[44px]"
                            >
                                {editingId ? 'Guardar alterações' : 'Guardar curso'}
                            </Button>
                        </div>
                    </CardBody>
                </Card>
            )}

            {cursos.length > 0 && (
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Pesquisar por nome, código ou ciclo…"
                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                    aria-label="Pesquisar cursos"
                />
            )}

            {loading ? (
                <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                        <div key={i} className="h-20 rounded-xl bg-slate-100 animate-pulse" />
                    ))}
                </div>
            ) : filtered.length === 0 ? (
                <Card>
                    <CardBody className="p-8 text-center">
                        <Icons.AcademicCap className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                        <p className="text-slate-700 font-medium">
                            {cursos.length === 0 ? 'Ainda não há cursos' : 'Nenhum curso encontrado'}
                        </p>
                        <p className="text-sm text-slate-500 mt-1">
                            {cursos.length === 0
                                ? 'Crie o primeiro curso para começar a definir pacotes curriculares.'
                                : 'Ajuste a pesquisa ou limpe o filtro.'}
                        </p>
                    </CardBody>
                </Card>
            ) : (
                <div className="space-y-3">
                    {filtered.map((curso) => (
                        <Card key={curso.id}>
                            <CardBody className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="font-semibold text-slate-900 truncate">{curso.nome}</p>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {curso.codigo} · {HE_CICLO_LABELS[curso.ciclo]}
                                        {curso.duracao_meses ? ` · ${curso.duracao_meses} meses` : ''}
                                        {curso.he_unidades_organicas
                                            ? ` · ${curso.he_unidades_organicas.nome}`
                                            : ''}
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="inline-flex text-xs font-medium px-2.5 py-1 rounded-full bg-primary-50 text-primary-700">
                                        {curso.regime}
                                    </span>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        className="min-h-[40px]"
                                        onClick={() => openEdit(curso)}
                                    >
                                        Editar
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="min-h-[40px] text-red-600"
                                        loading={saving}
                                        onClick={() => handleDeactivate(curso)}
                                    >
                                        Desactivar
                                    </Button>
                                </div>
                            </CardBody>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    )
}

export default HeCursosPage
