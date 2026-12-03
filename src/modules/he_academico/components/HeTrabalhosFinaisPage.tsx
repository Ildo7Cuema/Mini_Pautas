import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../../contexts/AuthContext'
import { Button } from '../../../components/ui/Button'
import { Card, CardBody } from '../../../components/ui/Card'
import { ConfirmModal } from '../../../components/ui/ConfirmModal'
import { FormModal } from '../../../components/ui/FormModal'
import { Icons } from '../../../components/ui/Icons'
import { Input } from '../../../components/ui/Input'
import { translateError } from '../../../utils/translations'
import { getTipoInstituicao } from '../../../utils/tipoInstituicao'
import { supabase } from '../../../lib/supabaseClient'
import { listMatriculasCurso } from '../api/inscricoes'
import {
    createTrabalhoFinal,
    HE_TRABALHO_ESTADO_LABELS,
    HE_TRANSICOES,
    listEventosTrabalho,
    listTrabalhosFinais,
    transitarTrabalho,
    updateTrabalhoCampos,
    type HeTrabalhoEstado,
    type HeTrabalhoEvento,
    type HeTrabalhoFinal,
    type HeTrabalhoTipo,
} from '../api/trabalhos'
import { HeHint, HeWorkflowGuide } from './HeShared'

const TIPO_LABELS: Record<HeTrabalhoTipo, string> = {
    TFC: 'TFC',
    DISSERTACAO: 'Dissertação',
    TESE: 'Tese',
}

interface HeTrabalhosFinaisPageProps {
    onNavigate?: (page: string) => void
}

export function HeTrabalhosFinaisPage({ onNavigate }: HeTrabalhosFinaisPageProps) {
    const { escolaProfile } = useAuth()
    const escolaId = escolaProfile?.id || ''
    const cfg = escolaProfile?.configuracoes as Record<string, unknown> | undefined
    const tipo = getTipoInstituicao(cfg)

    const [trabalhos, setTrabalhos] = useState<HeTrabalhoFinal[]>([])
    const [eventos, setEventos] = useState<HeTrabalhoEvento[]>([])
    const [professores, setProfessores] = useState<Array<{ id: string; nome_completo: string }>>([])
    const [matriculas, setMatriculas] = useState<
        Array<{
            id: string
            curso_id: string
            aluno_id: string
            he_cursos?: { nome: string } | null
            alunos?: { nome_completo: string; numero_processo: string } | null
        }>
    >([])
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [showForm, setShowForm] = useState(false)
    const [search, setSearch] = useState('')
    const [pendingEstado, setPendingEstado] = useState<HeTrabalhoEstado | null>(null)
    const [pendingParecer, setPendingParecer] = useState<boolean | null>(null)

    const [createMatriculaId, setCreateMatriculaId] = useState('')
    const [createTipo, setCreateTipo] = useState<HeTrabalhoTipo>('TFC')
    const [createTitulo, setCreateTitulo] = useState('')
    const [createOrientadorId, setCreateOrientadorId] = useState('')
    const [titulo, setTitulo] = useState('')
    const [orientadorId, setOrientadorId] = useState('')
    const [notaEscrito, setNotaEscrito] = useState('')
    const [notaDefesa, setNotaDefesa] = useState('')

    const selected = useMemo(
        () => trabalhos.find((t) => t.id === selectedId) || null,
        [trabalhos, selectedId]
    )
    const proximos = selected ? HE_TRANSICOES[selected.estado] || [] : []

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase()
        if (!q) return trabalhos
        return trabalhos.filter(
            (t) =>
                (t.alunos?.nome_completo || '').toLowerCase().includes(q) ||
                (t.titulo || '').toLowerCase().includes(q) ||
                TIPO_LABELS[t.tipo].toLowerCase().includes(q) ||
                HE_TRABALHO_ESTADO_LABELS[t.estado].toLowerCase().includes(q)
        )
    }, [trabalhos, search])

    const load = useCallback(async () => {
        if (!escolaId) return
        setLoading(true)
        setError(null)
        try {
            const [tf, mats, prof] = await Promise.all([
                listTrabalhosFinais(escolaId),
                listMatriculasCurso(escolaId),
                supabase
                    .from('professores')
                    .select('id, nome_completo')
                    .eq('escola_id', escolaId)
                    .eq('ativo', true)
                    .order('nome_completo'),
            ])
            setTrabalhos(tf)
            setMatriculas(mats)
            if (prof.error) throw prof.error
            setProfessores((prof.data || []) as Array<{ id: string; nome_completo: string }>)
            setCreateMatriculaId((prev) => prev || mats[0]?.id || '')
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao carregar trabalhos'))
        } finally {
            setLoading(false)
        }
    }, [escolaId])

    useEffect(() => {
        void load()
    }, [load])

    useEffect(() => {
        if (!selectedId) {
            setEventos([])
            return
        }
        let cancelled = false
        ;(async () => {
            try {
                const rows = await listEventosTrabalho(selectedId)
                if (!cancelled) setEventos(rows)
            } catch {
                /* ignore timeline errors in MVP */
            }
        })()
        return () => {
            cancelled = true
        }
    }, [selectedId])

    useEffect(() => {
        if (!selected) return
        setNotaEscrito(selected.nota_escrito != null ? String(selected.nota_escrito) : '')
        setNotaDefesa(selected.nota_defesa != null ? String(selected.nota_defesa) : '')
        setOrientadorId(selected.orientador_professor_id || '')
        setTitulo(selected.titulo || '')
    }, [selected])

    const openCreateModal = () => {
        setCreateMatriculaId(matriculas[0]?.id || '')
        setCreateTipo('TFC')
        setCreateTitulo('')
        setCreateOrientadorId('')
        setError(null)
        setShowForm(true)
    }

    const closeCreateModal = () => {
        if (saving) return
        setShowForm(false)
    }

    const handleCreate = async () => {
        const mat = matriculas.find((m) => m.id === createMatriculaId)
        if (!escolaId || !mat) {
            setError('Seleccione uma matrícula de curso')
            return
        }
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            const tf = await createTrabalhoFinal({
                escola_id: escolaId,
                curso_id: mat.curso_id,
                aluno_id: mat.aluno_id,
                matricula_curso_id: mat.id,
                tipo: createTipo,
                titulo: createTitulo,
                orientador_professor_id: createOrientadorId || null,
            })
            setShowForm(false)
            setCreateTitulo('')
            setCreateOrientadorId('')
            setSelectedId(tf.id)
            setSuccess('Trabalho criado — avance o estado conforme o processo')
            await load()
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao criar trabalho'))
        } finally {
            setSaving(false)
        }
    }

    const handleSaveCampos = async () => {
        if (!selected) return
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            await updateTrabalhoCampos(selected.id, {
                titulo: titulo.trim() || null,
                orientador_professor_id: orientadorId || null,
                nota_escrito: notaEscrito === '' ? null : Number(notaEscrito),
                nota_defesa: notaDefesa === '' ? null : Number(notaDefesa),
            })
            setSuccess('Dados guardados')
            await load()
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao guardar'))
        } finally {
            setSaving(false)
        }
    }

    const requestParecer = (favoravel: boolean) => {
        if (!selected) return
        if (!orientadorId) {
            setError('Defina o orientador antes de registar o parecer')
            return
        }
        setError(null)
        setPendingParecer(favoravel)
    }

    const confirmParecer = async () => {
        if (!selected || pendingParecer == null) return
        const favoravel = pendingParecer
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            await updateTrabalhoCampos(selected.id, {
                orientador_professor_id: orientadorId,
                parecer_orientador: favoravel,
            })
            setPendingParecer(null)
            setSuccess(favoravel ? 'Parecer favorável registado' : 'Parecer desfavorável registado')
            await load()
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro ao registar parecer'))
        } finally {
            setSaving(false)
        }
    }

    const requestTransitar = (novo: HeTrabalhoEstado) => {
        if (!selected) return

        if (novo === 'ORIENTADOR_ACEITE' && !orientadorId) {
            setError('Indique o orientador antes de aceitar orientação')
            return
        }
        if (novo === 'TEMA_SUBMETIDO' && !titulo.trim()) {
            setError('Indique o título/tema antes de submeter')
            return
        }
        if ((novo === 'APROVADO' || novo === 'DEFENDIDO') && notaEscrito === '' && notaDefesa === '') {
            setError('Registe pelo menos uma nota antes desta transição')
            return
        }

        setError(null)
        setPendingEstado(novo)
    }

    const confirmTransitar = async () => {
        if (!selected || !pendingEstado) return
        const novo = pendingEstado
        const label = HE_TRABALHO_ESTADO_LABELS[novo]

        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            if (orientadorId || titulo.trim() || notaEscrito !== '' || notaDefesa !== '') {
                await updateTrabalhoCampos(selected.id, {
                    titulo: titulo.trim() || null,
                    orientador_professor_id: orientadorId || null,
                    nota_escrito: notaEscrito === '' ? null : Number(notaEscrito),
                    nota_defesa: notaDefesa === '' ? null : Number(notaDefesa),
                })
            }
            const result = await transitarTrabalho(selected.id, novo)
            setPendingEstado(null)
            await load()
            setEventos(await listEventosTrabalho(selected.id))
            setSuccess(
                result.nota_final != null
                    ? `Estado: ${label} · Nota final ${result.nota_final}`
                    : `Estado actualizado: ${label}`
            )
        } catch (err) {
            setError(translateError(err instanceof Error ? err.message : 'Erro na transição'))
        } finally {
            setSaving(false)
        }
    }

    if (tipo !== 'IES') {
        return (
            <div className="p-4 md:p-6">
                <Card>
                    <CardBody className="p-6 text-sm text-slate-600">
                        Trabalhos finais (TFC / dissertação / tese) estão disponíveis no perfil IES.
                    </CardBody>
                </Card>
            </div>
        )
    }

    return (
        <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
            <HeWorkflowGuide current="trabalhos" isIes onNavigate={onNavigate} />

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <h1 className="text-xl md:text-2xl font-bold text-slate-900">Trabalhos finais</h1>
                    <p className="text-sm text-slate-500 mt-1">
                        TFC, dissertação e tese — do tema à defesa, passo a passo.
                    </p>
                </div>
                <Button
                    variant="primary"
                    className="min-h-[44px]"
                    onClick={openCreateModal}
                    disabled={matriculas.length === 0}
                    icon={<Icons.Plus className="w-4 h-4" />}
                >
                    Novo trabalho
                </Button>
            </div>

            {matriculas.length === 0 && (
                <HeHint tone="warn">
                    É preciso matricular o estudante num curso primeiro.{' '}
                    <button
                        type="button"
                        className="underline font-medium"
                        onClick={() => onNavigate?.('he-inscricoes')}
                    >
                        Ir para Inscrições
                    </button>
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

            {trabalhos.length > 0 && (
                <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                        <Icons.Search className="w-4 h-4" />
                    </span>
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Pesquisar por estudante, título ou estado…"
                        className="form-input pl-10"
                        aria-label="Pesquisar trabalhos"
                    />
                </div>
            )}

            {loading ? (
                <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-2">
                        {filtered.length === 0 ? (
                            <Card>
                                <CardBody className="p-6 text-center text-sm text-slate-500">
                                    <Icons.DocumentText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                                    {trabalhos.length === 0
                                        ? 'Ainda não há trabalhos finais.'
                                        : 'Nenhum trabalho neste filtro.'}
                                </CardBody>
                            </Card>
                        ) : (
                            filtered.map((t) => (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => {
                                        setSelectedId(t.id)
                                        setSuccess(null)
                                        setError(null)
                                    }}
                                    className={`w-full text-left rounded-xl border px-4 py-3 min-h-[44px] ${
                                        selectedId === t.id
                                            ? 'border-primary-300 bg-primary-50'
                                            : 'border-slate-200 bg-white hover:bg-slate-50'
                                    }`}
                                >
                                    <p className="font-medium text-slate-900">
                                        {t.alunos?.nome_completo || 'Estudante'} ·{' '}
                                        {TIPO_LABELS[t.tipo]}
                                    </p>
                                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                                        {t.titulo || 'Sem título'} ·{' '}
                                        {HE_TRABALHO_ESTADO_LABELS[t.estado]}
                                    </p>
                                </button>
                            ))
                        )}
                    </div>

                    <div className="space-y-3">
                        {!selected ? (
                            <Card>
                                <CardBody className="p-6 text-sm text-slate-500">
                                    Seleccione um trabalho para gerir o fluxo.
                                </CardBody>
                            </Card>
                        ) : (
                            <>
                                <Card>
                                    <CardBody className="p-4 space-y-3">
                                        <div className="overflow-x-auto -mx-1 px-1">
                                            <div className="flex flex-wrap gap-1.5 min-w-max">
                                                {(
                                                    Object.keys(
                                                        HE_TRABALHO_ESTADO_LABELS
                                                    ) as HeTrabalhoEstado[]
                                                ).map((st) => (
                                                    <span
                                                        key={st}
                                                        className={`text-[10px] px-2 py-1 rounded-full border ${
                                                            selected.estado === st
                                                                ? 'bg-primary-600 text-white border-primary-600'
                                                                : 'bg-slate-50 text-slate-400 border-slate-200'
                                                        }`}
                                                    >
                                                        {HE_TRABALHO_ESTADO_LABELS[st]}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>

                                        <Input
                                            id="he-tf-edit-titulo"
                                            label="Título"
                                            value={titulo}
                                            onChange={(e) => setTitulo(e.target.value)}
                                            placeholder="Título do trabalho"
                                            icon={<Icons.DocumentText />}
                                        />
                                        <div>
                                            <label htmlFor="he-tf-edit-orient" className="form-label">
                                                Orientador
                                            </label>
                                            <select
                                                id="he-tf-edit-orient"
                                                value={orientadorId}
                                                onChange={(e) => setOrientadorId(e.target.value)}
                                                className="form-input"
                                            >
                                                <option value="">Seleccione o orientador…</option>
                                                {professores.map((p) => (
                                                    <option key={p.id} value={p.id}>
                                                        {p.nome_completo}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="grid grid-cols-2 gap-3">
                                            <Input
                                                id="he-tf-nota-e"
                                                label="Nota escrito"
                                                type="number"
                                                min={0}
                                                max={20}
                                                step={0.1}
                                                value={notaEscrito}
                                                onChange={(e) => setNotaEscrito(e.target.value)}
                                                placeholder="0–20"
                                            />
                                            <Input
                                                id="he-tf-nota-d"
                                                label="Nota defesa"
                                                type="number"
                                                min={0}
                                                max={20}
                                                step={0.1}
                                                value={notaDefesa}
                                                onChange={(e) => setNotaDefesa(e.target.value)}
                                                placeholder="0–20"
                                            />
                                        </div>

                                        {selected.parecer_orientador != null && (
                                            <p className="text-xs text-slate-600">
                                                Parecer do orientador:{' '}
                                                <span className="font-medium">
                                                    {selected.parecer_orientador
                                                        ? 'Favorável'
                                                        : 'Desfavorável'}
                                                </span>
                                            </p>
                                        )}

                                        {selected.nota_final != null && (
                                            <p className="text-sm font-medium text-emerald-700">
                                                Nota final: {selected.nota_final}
                                            </p>
                                        )}

                                        <div className="flex flex-wrap gap-2">
                                            <Button
                                                variant="secondary"
                                                loading={saving}
                                                onClick={handleSaveCampos}
                                                className="min-h-[44px]"
                                            >
                                                Guardar dados
                                            </Button>
                                            <Button
                                                variant="secondary"
                                                loading={saving}
                                                onClick={() => requestParecer(true)}
                                                className="min-h-[44px]"
                                            >
                                                Parecer favorável
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                loading={saving}
                                                onClick={() => requestParecer(false)}
                                                className="min-h-[44px]"
                                            >
                                                Parecer desfavorável
                                            </Button>
                                        </div>

                                        {proximos.length > 0 && (
                                            <div className="pt-1 space-y-2">
                                                <p className="text-xs font-semibold text-slate-500 uppercase">
                                                    Próximo passo
                                                </p>
                                                <div className="flex flex-wrap gap-2">
                                                    {proximos.map((st) => (
                                                        <Button
                                                            key={st}
                                                            variant={
                                                                st === 'REPROVADO' || st === 'DEVOLVIDO'
                                                                    ? 'ghost'
                                                                    : 'primary'
                                                            }
                                                            loading={saving}
                                                            onClick={() => requestTransitar(st)}
                                                            className="min-h-[44px]"
                                                        >
                                                            → {HE_TRABALHO_ESTADO_LABELS[st]}
                                                        </Button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                        {proximos.length === 0 && (
                                            <HeHint tone="ok">
                                                Processo concluído neste trabalho (
                                                {HE_TRABALHO_ESTADO_LABELS[selected.estado]}).
                                            </HeHint>
                                        )}
                                    </CardBody>
                                </Card>

                                <Card>
                                    <CardBody className="p-4">
                                        <h3 className="text-sm font-semibold text-slate-700 mb-2">
                                            Histórico
                                        </h3>
                                        {eventos.length === 0 ? (
                                            <p className="text-xs text-slate-500">Sem eventos ainda.</p>
                                        ) : (
                                            <ul className="space-y-2">
                                                {eventos.map((ev) => (
                                                    <li key={ev.id} className="text-xs text-slate-600">
                                                        <span className="font-medium">
                                                            {ev.de_estado
                                                                ? HE_TRABALHO_ESTADO_LABELS[
                                                                      ev.de_estado as HeTrabalhoEstado
                                                                  ] || ev.de_estado
                                                                : '—'}{' '}
                                                            →{' '}
                                                            {HE_TRABALHO_ESTADO_LABELS[
                                                                ev.para_estado as HeTrabalhoEstado
                                                            ] || ev.para_estado}
                                                        </span>
                                                        <span className="text-slate-400 ml-2">
                                                            {new Date(ev.created_at).toLocaleString(
                                                                'pt-AO'
                                                            )}
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </CardBody>
                                </Card>
                            </>
                        )}
                    </div>
                </div>
            )}

            <FormModal
                isOpen={showForm}
                onClose={closeCreateModal}
                title="Novo trabalho final"
                subtitle="Registe TFC, dissertação ou tese a partir de uma matrícula"
                icon={<Icons.AcademicCap />}
                accent="violet"
                size="lg"
                busy={saving}
            >
                <form
                    className="p-5 space-y-4"
                    onSubmit={(e) => {
                        e.preventDefault()
                        void handleCreate()
                    }}
                >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="sm:col-span-2">
                            <label htmlFor="he-tf-mat" className="form-label">
                                Estudante (matrícula) <span className="text-error">*</span>
                            </label>
                            <select
                                id="he-tf-mat"
                                value={createMatriculaId}
                                onChange={(e) => setCreateMatriculaId(e.target.value)}
                                className="form-input"
                                required
                            >
                                {matriculas.length === 0 && (
                                    <option value="">Sem matrículas — use Inscrições</option>
                                )}
                                {matriculas.map((m) => (
                                    <option key={m.id} value={m.id}>
                                        {m.alunos?.nome_completo} · {m.he_cursos?.nome}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="he-tf-tipo" className="form-label">
                                Tipo <span className="text-error">*</span>
                            </label>
                            <select
                                id="he-tf-tipo"
                                value={createTipo}
                                onChange={(e) => setCreateTipo(e.target.value as HeTrabalhoTipo)}
                                className="form-input"
                                required
                            >
                                {(Object.keys(TIPO_LABELS) as HeTrabalhoTipo[]).map((t) => (
                                    <option key={t} value={t}>
                                        {TIPO_LABELS[t]}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="he-tf-orientador" className="form-label">
                                Orientador
                            </label>
                            <select
                                id="he-tf-orientador"
                                value={createOrientadorId}
                                onChange={(e) => setCreateOrientadorId(e.target.value)}
                                className="form-input"
                            >
                                <option value="">Opcional nesta fase</option>
                                {professores.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.nome_completo}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="sm:col-span-2">
                            <Input
                                id="he-tf-titulo"
                                label="Título provisório"
                                value={createTitulo}
                                onChange={(e) => setCreateTitulo(e.target.value)}
                                placeholder="Ex.: Gestão de recursos humanos no município"
                                icon={<Icons.DocumentText />}
                            />
                        </div>
                    </div>

                    <div className="flex gap-2.5 pt-3 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={closeCreateModal}
                            className="flex-1 min-h-touch"
                            disabled={saving}
                        >
                            Cancelar
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            loading={saving}
                            className="flex-1 min-h-touch"
                            disabled={!createMatriculaId}
                        >
                            Criar trabalho
                        </Button>
                    </div>
                </form>
            </FormModal>

            <ConfirmModal
                isOpen={pendingEstado != null}
                onClose={() => {
                    if (!saving) setPendingEstado(null)
                }}
                onConfirm={() => void confirmTransitar()}
                title="Avançar estado"
                message={
                    pendingEstado
                        ? `Confirma avançar este trabalho para «${HE_TRABALHO_ESTADO_LABELS[pendingEstado]}»?`
                        : ''
                }
                confirmText="Avançar"
                cancelText="Cancelar"
                variant={
                    pendingEstado === 'REPROVADO' || pendingEstado === 'DEVOLVIDO'
                        ? 'warning'
                        : 'info'
                }
                loading={saving}
            />

            <ConfirmModal
                isOpen={pendingParecer != null}
                onClose={() => {
                    if (!saving) setPendingParecer(null)
                }}
                onConfirm={() => void confirmParecer()}
                title={
                    pendingParecer === true
                        ? 'Registar parecer favorável'
                        : 'Registar parecer desfavorável'
                }
                message={
                    pendingParecer === true
                        ? 'O parecer favorável do orientador ficará associado a este trabalho.'
                        : 'O parecer desfavorável do orientador ficará associado a este trabalho.'
                }
                confirmText="Confirmar parecer"
                cancelText="Cancelar"
                variant={pendingParecer === true ? 'info' : 'warning'}
                loading={saving}
            />
        </div>
    )
}

export default HeTrabalhosFinaisPage
