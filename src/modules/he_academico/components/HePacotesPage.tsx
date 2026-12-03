import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../../contexts/AuthContext'
import { Button } from '../../../components/ui/Button'
import { Card, CardBody } from '../../../components/ui/Card'
import { Icons } from '../../../components/ui/Icons'
import { translateError } from '../../../utils/translations'
import {
    getTipoInstituicao,
    labelDocente,
    labelEstudantes,
    labelPeriodo,
    labelUnidadeCurricular,
} from '../../../utils/tipoInstituicao'
import { listCursos } from '../api/cursos'
import {
    addPacoteItem,
    arquivarPacote,
    createPacote,
    listPacoteItens,
    listPacotes,
    publicarPacote,
    removePacoteItem,
} from '../api/pacotes'
import { supabase } from '../../../lib/supabaseClient'
import type { HeCurso, HePacote, HePacoteItem } from '../types'
import { HeFecharPacoteModal } from './HeFecharPacoteModal'
import { HeInscreverPacoteModal } from './HeInscreverPacoteModal'
import { HE_PACOTE_ESTADO_LABELS, HeHint, HeStatusBadge, HeWorkflowGuide } from './HeShared'

interface HePacotesPageProps {
    onNavigate?: (page: string) => void
}

export function HePacotesPage({ onNavigate }: HePacotesPageProps) {
    const { escolaProfile } = useAuth()
    const escolaId = escolaProfile?.id || ''
    const cfg = escolaProfile?.configuracoes as Record<string, unknown> | undefined
    const tipo = getTipoInstituicao(cfg)
    const regime = tipo === 'CFP' ? 'CFP' : 'IES'
    const ucLabel = labelUnidadeCurricular(cfg)
    const ucLabelPlural =
        ucLabel === 'Unidade Curricular'
            ? 'Unidades Curriculares'
            : ucLabel === 'Módulo'
              ? 'Módulos'
              : `${ucLabel}s`
    const docenteLabel = labelDocente(cfg)
    const estudantesLabel = labelEstudantes(cfg)

    const [cursos, setCursos] = useState<HeCurso[]>([])
    const [pacotes, setPacotes] = useState<HePacote[]>([])
    const [professores, setProfessores] = useState<Array<{ id: string; nome_completo: string }>>([])
    const [selectedPacoteId, setSelectedPacoteId] = useState<string | null>(null)
    const [itens, setItens] = useState<HePacoteItem[]>([])
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [filtroEstado, setFiltroEstado] = useState<'TODOS' | 'RASCUNHO' | 'PUBLICADO' | 'FECHADO'>(
        'TODOS'
    )
    const [showFecharModal, setShowFecharModal] = useState(false)
    const [showInscreverModal, setShowInscreverModal] = useState(false)

    const [cursoId, setCursoId] = useState('')
    const [anoLectivo, setAnoLectivo] = useState('2026/2027')
    const [periodo, setPeriodo] = useState(1)
    const [nomePacote, setNomePacote] = useState('')
    const [showForm, setShowForm] = useState(false)

    const [itemNome, setItemNome] = useState('')
    const [itemCodigo, setItemCodigo] = useState('')
    const [itemProfessorId, setItemProfessorId] = useState('')
    const [itemCarga, setItemCarga] = useState('')

    const pacotesFiltrados = useMemo(() => {
        if (filtroEstado === 'TODOS') return pacotes
        return pacotes.filter((p) => p.estado === filtroEstado)
    }, [pacotes, filtroEstado])

    const load = useCallback(async () => {
        if (!escolaId) return
        setLoading(true)
        setError(null)
        try {
            const [c, p, prof] = await Promise.all([
                listCursos(escolaId, regime),
                listPacotes(escolaId),
                supabase
                    .from('professores')
                    .select('id, nome_completo')
                    .eq('escola_id', escolaId)
                    .eq('ativo', true)
                    .order('nome_completo'),
            ])
            setCursos(c)
            setPacotes(p)
            if (prof.error) throw prof.error
            setProfessores((prof.data || []) as Array<{ id: string; nome_completo: string }>)
            setCursoId((prev) => prev || c[0]?.id || '')
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao carregar pacotes'))
        } finally {
            setLoading(false)
        }
    }, [escolaId, regime])

    useEffect(() => {
        void load()
    }, [load])

    useEffect(() => {
        if (!selectedPacoteId) {
            setItens([])
            return
        }
        let cancelled = false
        ;(async () => {
            try {
                const rows = await listPacoteItens(selectedPacoteId)
                if (!cancelled) setItens(rows)
            } catch (err) {
                if (!cancelled) {
                    setError(translateError(err instanceof Error ? err.message : 'Erro ao carregar itens'))
                }
            }
        })()
        return () => {
            cancelled = true
        }
    }, [selectedPacoteId])

    const handleCreatePacote = async () => {
        if (!escolaId || !cursoId || !nomePacote.trim()) {
            setError('Curso e nome do pacote são obrigatórios')
            return
        }
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            const p = await createPacote({
                escola_id: escolaId,
                curso_id: cursoId,
                ano_lectivo: anoLectivo,
                periodo,
                nome: nomePacote,
            })
            setShowForm(false)
            setNomePacote('')
            setSelectedPacoteId(p.id)
            setSuccess('Pacote criado — adicione as unidades e publique')
            await load()
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Erro ao criar pacote'
            if (/unique|duplicate/i.test(msg)) {
                setError(
                    `Já existe um pacote para este curso no ${labelPeriodo(periodo, cfg)} de ${anoLectivo}. Seleccione-o na lista ou escolha outro período.`
                )
            } else {
                setError(translateError(msg))
            }
        } finally {
            setSaving(false)
        }
    }

    const handlePublicar = async () => {
        if (!selectedPacoteId) return
        if (
            !window.confirm(
                `Publicar este pacote? Cria a turma e as ${ucLabel.toLowerCase()}s para lançamento de notas. Depois não poderá editar os itens.`
            )
        ) {
            return
        }
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            const result = await publicarPacote(selectedPacoteId)
            await load()
            setSelectedPacoteId(result.pacote_id)
            setSuccess(
                `Pacote publicado (${result.itens} ${ucLabel.toLowerCase()}s). Já pode matricular estudantes.`
            )
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao publicar pacote'))
        } finally {
            setSaving(false)
        }
    }

    const handleArquivar = async () => {
        if (!selectedPacoteId) return
        setSaving(true)
        setError(null)
        try {
            await arquivarPacote(selectedPacoteId)
            setShowFecharModal(false)
            setSuccess('Pacote fechado — sem novas inscrições')
            await load()
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao fechar pacote'))
        } finally {
            setSaving(false)
        }
    }

    const handleAddItem = async () => {
        if (!selectedPacoteId || !itemNome.trim() || !itemCodigo.trim() || !itemProfessorId) {
            setError(`Nome, código e ${docenteLabel.toLowerCase()} são obrigatórios`)
            return
        }
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            await addPacoteItem({
                pacote_id: selectedPacoteId,
                codigo_uc: itemCodigo,
                nome: itemNome,
                ordem: itens.length + 1,
                professor_id: itemProfessorId,
                carga_horaria: itemCarga.trim() === '' ? null : Number(itemCarga) || null,
            })
            setItemNome('')
            setItemCodigo('')
            setItemProfessorId('')
            setItemCarga('')
            setItens(await listPacoteItens(selectedPacoteId))
            setSuccess(`${ucLabel} adicionada`)
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Erro ao adicionar item'
            if (/unique|duplicate/i.test(msg)) {
                setError(`Já existe um ${ucLabel.toLowerCase()} com este código neste pacote`)
            } else {
                setError(translateError(msg))
            }
        } finally {
            setSaving(false)
        }
    }

    const handleRemoveItem = async (item: HePacoteItem) => {
        if (!window.confirm(`Remover «${item.nome}» do pacote?`)) return
        setSaving(true)
        setError(null)
        try {
            await removePacoteItem(item.id)
            if (selectedPacoteId) setItens(await listPacoteItens(selectedPacoteId))
            setSuccess(`${ucLabel} removida`)
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao remover'))
        } finally {
            setSaving(false)
        }
    }

    if (tipo === 'MED') {
        return (
            <div className="p-4 md:p-6">
                <Card>
                    <CardBody className="p-6 text-sm text-slate-600">
                        Pacotes curriculares estão disponíveis apenas para IES e CFP.
                    </CardBody>
                </Card>
            </div>
        )
    }

    const selected = pacotes.find((p) => p.id === selectedPacoteId) || null

    return (
        <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
            <HeWorkflowGuide
                current="pacotes"
                isIes={tipo === 'IES'}
                onNavigate={onNavigate}
            />

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h1 className="text-xl md:text-2xl font-bold text-slate-900">Pacotes curriculares</h1>
                    <p className="text-sm text-slate-500 mt-1">
                        Agrupe {ucLabel.toLowerCase()}s do período e publique para abrir inscrições.
                    </p>
                </div>
                <Button
                    variant="primary"
                    className="min-h-[44px]"
                    onClick={() => setShowForm((v) => !v)}
                    disabled={cursos.length === 0}
                >
                    {showForm ? 'Cancelar' : 'Novo pacote'}
                </Button>
            </div>

            {cursos.length === 0 && (
                <HeHint tone="warn">
                    Crie primeiro um curso em «Cursos» antes de definir pacotes.{' '}
                    <button
                        type="button"
                        className="underline font-medium"
                        onClick={() => onNavigate?.('he-cursos')}
                    >
                        Ir para Cursos
                    </button>
                </HeHint>
            )}

            {professores.length === 0 && cursos.length > 0 && (
                <HeHint tone="warn">
                    Cadastre {docenteLabel.toLowerCase()}s activos antes de adicionar{' '}
                    {ucLabel.toLowerCase()}s.{' '}
                    <button
                        type="button"
                        className="underline font-medium"
                        onClick={() => onNavigate?.('teachers')}
                    >
                        Ir para Professores
                    </button>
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
                    {selected?.estado === 'PUBLICADO' && (
                        <Button
                            variant="secondary"
                            size="sm"
                            className="min-h-[40px]"
                            onClick={() => setShowInscreverModal(true)}
                        >
                            Inscrever {estudantesLabel.toLowerCase()}
                        </Button>
                    )}
                </div>
            )}

            {showForm && (
                <Card>
                    <CardBody className="p-4 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label
                                    htmlFor="he-pacote-curso"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Curso *
                                </label>
                                <select
                                    id="he-pacote-curso"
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
                                    htmlFor="he-pacote-nome"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Nome *
                                </label>
                                <input
                                    id="he-pacote-nome"
                                    value={nomePacote}
                                    onChange={(e) => setNomePacote(e.target.value)}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                    placeholder="Ex.: 1.º Semestre — Pacote base"
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor="he-pacote-ano"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Ano académico
                                </label>
                                <input
                                    id="he-pacote-ano"
                                    value={anoLectivo}
                                    onChange={(e) => setAnoLectivo(e.target.value)}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                />
                            </div>
                            <div>
                                <label
                                    htmlFor="he-pacote-periodo"
                                    className="block text-sm font-medium text-slate-700 mb-1.5"
                                >
                                    Período
                                </label>
                                <select
                                    id="he-pacote-periodo"
                                    value={periodo}
                                    onChange={(e) => setPeriodo(Number(e.target.value))}
                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm bg-white"
                                >
                                    {[1, 2, 3].map((n) => (
                                        <option key={n} value={n}>
                                            {labelPeriodo(n, cfg)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        <div className="flex justify-end">
                            <Button
                                variant="primary"
                                loading={saving}
                                onClick={handleCreatePacote}
                                className="min-h-[44px]"
                            >
                                Criar pacote
                            </Button>
                        </div>
                    </CardBody>
                </Card>
            )}

            {pacotes.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {(['TODOS', 'RASCUNHO', 'PUBLICADO', 'FECHADO'] as const).map((f) => (
                        <button
                            key={f}
                            type="button"
                            onClick={() => setFiltroEstado(f)}
                            className={`text-xs font-medium px-3 py-1.5 rounded-full border min-h-[36px] ${
                                filtroEstado === f
                                    ? 'bg-primary-600 text-white border-primary-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                        >
                            {f === 'TODOS' ? 'Todos' : HE_PACOTE_ESTADO_LABELS[f]}
                        </button>
                    ))}
                </div>
            )}

            {loading ? (
                <div className="space-y-3">
                    {[1, 2].map((i) => (
                        <div key={i} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
                    ))}
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-2">
                        <h2 className="text-sm font-semibold text-slate-600 uppercase tracking-wide">
                            Pacotes
                        </h2>
                        {pacotesFiltrados.length === 0 ? (
                            <Card>
                                <CardBody className="p-6 text-center text-sm text-slate-500">
                                    <Icons.BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                                    {pacotes.length === 0
                                        ? 'Ainda não há pacotes.'
                                        : 'Nenhum pacote neste filtro.'}
                                </CardBody>
                            </Card>
                        ) : (
                            pacotesFiltrados.map((p) => (
                                <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => {
                                        setSelectedPacoteId(p.id)
                                        setSuccess(null)
                                        setError(null)
                                    }}
                                    className={`w-full text-left rounded-xl border px-4 py-3 transition-colors min-h-[44px] ${
                                        selectedPacoteId === p.id
                                            ? 'border-primary-300 bg-primary-50'
                                            : 'border-slate-200 bg-white hover:bg-slate-50'
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <p className="font-medium text-slate-900">{p.nome}</p>
                                        <HeStatusBadge estado={p.estado} />
                                    </div>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {p.he_cursos?.nome || 'Curso'} · {p.ano_lectivo} ·{' '}
                                        {labelPeriodo(p.periodo, cfg)}
                                    </p>
                                </button>
                            ))
                        )}
                    </div>

                    <div className="space-y-3">
                        <h2 className="text-sm font-semibold text-slate-600 uppercase tracking-wide">
                            {ucLabelPlural} do pacote
                        </h2>
                        {!selected ? (
                            <Card>
                                <CardBody className="p-6 text-sm text-slate-500">
                                    Seleccione um pacote para gerir os itens.
                                </CardBody>
                            </Card>
                        ) : (
                            <>
                                <Card>
                                    <CardBody className="p-4 space-y-2">
                                        <div className="flex items-center justify-between gap-2 mb-1">
                                            <p className="text-sm font-medium text-slate-800 truncate">
                                                {selected.nome}
                                            </p>
                                            <HeStatusBadge estado={selected.estado} />
                                        </div>

                                        {selected.estado === 'RASCUNHO' && (
                                            <div className="grid grid-cols-1 gap-2">
                                                <input
                                                    value={itemNome}
                                                    onChange={(e) => setItemNome(e.target.value)}
                                                    placeholder={`Nome do ${ucLabel.toLowerCase()}`}
                                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                                    aria-label={`Nome do ${ucLabel}`}
                                                />
                                                <div className="grid grid-cols-2 gap-2">
                                                    <input
                                                        value={itemCodigo}
                                                        onChange={(e) => setItemCodigo(e.target.value)}
                                                        placeholder="Código"
                                                        className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                                        aria-label="Código"
                                                    />
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        value={itemCarga}
                                                        onChange={(e) => setItemCarga(e.target.value)}
                                                        placeholder="Carga (h)"
                                                        className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm"
                                                        aria-label="Carga horária"
                                                    />
                                                </div>
                                                <select
                                                    value={itemProfessorId}
                                                    onChange={(e) => setItemProfessorId(e.target.value)}
                                                    className="w-full h-11 px-3 border border-slate-300 rounded-xl text-sm bg-white"
                                                    aria-label={docenteLabel}
                                                >
                                                    <option value="">
                                                        {docenteLabel} responsável *
                                                    </option>
                                                    {professores.map((pr) => (
                                                        <option key={pr.id} value={pr.id}>
                                                            {pr.nome_completo}
                                                        </option>
                                                    ))}
                                                </select>
                                                <Button
                                                    variant="secondary"
                                                    loading={saving}
                                                    onClick={handleAddItem}
                                                    className="w-full min-h-[44px]"
                                                    disabled={professores.length === 0}
                                                >
                                                    Adicionar {ucLabel.toLowerCase()}
                                                </Button>
                                            </div>
                                        )}

                                        {selected.estado === 'RASCUNHO' && itens.length > 0 && (
                                            <Button
                                                variant="primary"
                                                loading={saving}
                                                onClick={handlePublicar}
                                                className="w-full min-h-[44px]"
                                            >
                                                Publicar pacote
                                            </Button>
                                        )}
                                        {selected.estado === 'PUBLICADO' && (
                                            <div className="space-y-2">
                                                <HeHint tone="ok">
                                                    Publicado — pode inscrever {estudantesLabel.toLowerCase()}{' '}
                                                    neste pacote e nas suas {ucLabelPlural.toLowerCase()}.
                                                    {selected.turma_id
                                                        ? ' A turma associada já está disponível em Turmas.'
                                                        : ''}
                                                </HeHint>
                                                <div className="flex flex-wrap gap-2">
                                                    <Button
                                                        variant="primary"
                                                        size="sm"
                                                        className="min-h-[40px]"
                                                        onClick={() => setShowInscreverModal(true)}
                                                        icon={<Icons.UserPlus className="w-4 h-4" />}
                                                    >
                                                        Inscrever {estudantesLabel.toLowerCase()}
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="min-h-[40px]"
                                                        disabled={saving}
                                                        onClick={() => setShowFecharModal(true)}
                                                    >
                                                        Fechar pacote
                                                    </Button>
                                                </div>
                                            </div>
                                        )}
                                        {selected.estado === 'FECHADO' && (
                                            <p className="text-xs text-slate-500">
                                                Pacote fechado — sem novas inscrições.
                                            </p>
                                        )}
                                    </CardBody>
                                </Card>

                                <div className="space-y-2">
                                    {itens.length === 0 ? (
                                        <p className="text-sm text-slate-500 px-1">
                                            Sem {ucLabelPlural.toLowerCase()} neste pacote. Adicione
                                            pelo menos uma antes de publicar.
                                        </p>
                                    ) : (
                                        itens.map((it) => (
                                            <div
                                                key={it.id}
                                                className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex items-start justify-between gap-2"
                                            >
                                                <div className="min-w-0">
                                                    <p className="font-medium text-slate-900">
                                                        {it.ordem}. {it.nome}
                                                    </p>
                                                    <p className="text-xs text-slate-500 mt-0.5">
                                                        {it.codigo_uc}
                                                        {it.carga_horaria
                                                            ? ` · ${it.carga_horaria}h`
                                                            : ''}{' '}
                                                        ·{' '}
                                                        {it.professores?.nome_completo ||
                                                            `Sem ${docenteLabel.toLowerCase()}`}
                                                    </p>
                                                </div>
                                                {selected.estado === 'RASCUNHO' && (
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="min-h-[36px] text-red-600 shrink-0"
                                                        loading={saving}
                                                        onClick={() => handleRemoveItem(it)}
                                                    >
                                                        Remover
                                                    </Button>
                                                )}
                                                {selected.estado === 'PUBLICADO' && (
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="min-h-[36px] shrink-0 text-primary-700"
                                                        onClick={() => setShowInscreverModal(true)}
                                                    >
                                                        Inscrever
                                                    </Button>
                                                )}
                                            </div>
                                        ))
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            <HeFecharPacoteModal
                isOpen={showFecharModal}
                pacote={selected}
                itensCount={itens.length}
                ucLabel={ucLabel}
                cfg={cfg}
                loading={saving}
                onClose={() => {
                    if (!saving) setShowFecharModal(false)
                }}
                onConfirm={() => {
                    void handleArquivar()
                }}
            />

            <HeInscreverPacoteModal
                isOpen={showInscreverModal}
                escolaId={escolaId}
                pacote={selected}
                itens={itens}
                ucLabel={ucLabel}
                cfg={cfg}
                onClose={() => setShowInscreverModal(false)}
                onEnrolled={(count) => {
                    setSuccess(
                        count === 1
                            ? `1 inscrição criada neste pacote`
                            : `${count} inscrições criadas neste pacote`
                    )
                }}
            />
        </div>
    )
}

export default HePacotesPage
