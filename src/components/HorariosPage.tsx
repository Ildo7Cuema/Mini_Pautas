import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabaseClient'
import { loadHeaderConfig, type HeaderConfig } from '../utils/headerConfigUtils'
import { generateHorarioSemanalPDF, generateHorariosLotePDF } from '../utils/horarioPdf'
import {
    getOrCreateHorarioConfig,
    updateHorarioConfig,
    upsertHorarioGrelhaMed,
    upsertHorarioGrelhaHe,
    updateGrelhaOrdem,
    setGrelhaEstado,
    listHorarioSlots,
    replaceHorarioSlots,
    insertHorarioSlot,
    updateHorarioSlot,
    deleteHorarioSlot,
    listProfessorSlotsEscola,
    loadDisciplinasTurmaMed,
    findHorarioGrelhaMed,
    findHorarioGrelhaHe,
    listHorarioGrelhasParaExport,
} from '../api/horarios'
import { listCursos } from '../modules/he_academico/api/cursos'
import { listPacotes, listPacoteItens } from '../modules/he_academico/api/pacotes'
import type { HeCurso, HePacote } from '../modules/he_academico/types'
import type {
    DiaLectivo,
    HorarioEscolaConfig,
    HorarioGrelha,
    HorarioSlot,
    Turma,
    Turno,
} from '../types'
import {
    blocoMantemDisciplinaContiguaNoDia,
    expandirBlocosTurno,
    encontrarConflitoProfessor,
    gerarHorarioSemanal,
    labelDiaLectivo,
    MAX_TEMPOS_MESMA_DISCIPLINA_POR_DIA,
    podeAdicionarDisciplinaNoDia,
    type HorarioDisciplinaInput,
    type HorarioSlotOcupado,
} from '../utils/horarioGenerator'
import { FormModal } from './ui/FormModal'
import { ConfirmModal } from './ui/ConfirmModal'
import { SelectField, TextField } from './ui/SelectField'

const DIAS_OPCOES: { value: DiaLectivo; label: string }[] = [
    { value: 1, label: 'Seg' },
    { value: 2, label: 'Ter' },
    { value: 3, label: 'Qua' },
    { value: 4, label: 'Qui' },
    { value: 5, label: 'Sex' },
    { value: 6, label: 'Sáb' },
]

const CELL_TONES = [
    { cell: 'bg-sky-50 border-l-sky-500', dot: 'bg-sky-500' },
    { cell: 'bg-emerald-50 border-l-emerald-500', dot: 'bg-emerald-500' },
    { cell: 'bg-violet-50 border-l-violet-500', dot: 'bg-violet-500' },
    { cell: 'bg-amber-50 border-l-amber-500', dot: 'bg-amber-500' },
    { cell: 'bg-rose-50 border-l-rose-500', dot: 'bg-rose-500' },
    { cell: 'bg-cyan-50 border-l-cyan-500', dot: 'bg-cyan-500' },
    { cell: 'bg-indigo-50 border-l-indigo-500', dot: 'bg-indigo-500' },
    { cell: 'bg-teal-50 border-l-teal-500', dot: 'bg-teal-500' },
] as const

function toneIndex(id?: string | null): number {
    if (!id) return -1
    let h = 0
    for (let i = 0; i < id.length; i++) h = (h + id.charCodeAt(i) * (i + 1)) % CELL_TONES.length
    return h
}

function toneForId(id?: string | null): string {
    const i = toneIndex(id)
    return i < 0 ? 'bg-slate-50 border-l-slate-300' : CELL_TONES[i].cell
}

function dotForId(id?: string | null): string {
    const i = toneIndex(id)
    return i < 0 ? 'bg-slate-300' : CELL_TONES[i].dot
}

type ModoAmbito = 'MED' | 'HE'

interface DiscRow {
    id: string
    nome: string
    codigo: string
    cargaSemanal: number
    professorId: string
    professorNome: string
    kind: 'disciplina' | 'pacote_item'
}

interface RegraHorarioFeedback {
    titulo: string
    detalhe: string
    requisitos: string[]
}

const REQUISITOS_EDICAO_HORARIO = [
    'O docente não pode ter duas turmas/disciplinas no mesmo dia e hora.',
    `A mesma disciplina pode aparecer no máximo ${MAX_TEMPOS_MESMA_DISCIPLINA_POR_DIA} vezes no mesmo dia.`,
    'Se a disciplina repetir no mesmo dia, os tempos devem ser seguidos (sem outras disciplinas no meio).',
]

function RegraHorarioAlerta({
    feedback,
    onDismiss,
}: {
    feedback: RegraHorarioFeedback
    onDismiss?: () => void
}) {
    return (
        <div
            role="alert"
            aria-live="assertive"
            className="rounded-xl border border-amber-300 bg-amber-50 text-amber-950 px-3.5 py-3 shadow-sm"
        >
            <div className="flex items-start gap-2.5">
                <span
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-200 text-amber-800"
                    aria-hidden
                >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                        />
                    </svg>
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-amber-950">{feedback.titulo}</p>
                    <p className="mt-1 text-sm text-amber-900/90">{feedback.detalhe}</p>
                    <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-amber-800/80">
                        Requisitos a respeitar
                    </p>
                    <ul className="mt-1 space-y-1 text-xs text-amber-900/85 list-disc pl-4">
                        {feedback.requisitos.map((r) => (
                            <li key={r}>{r}</li>
                        ))}
                    </ul>
                </div>
                {onDismiss && (
                    <button
                        type="button"
                        className="shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium text-amber-800/70 hover:bg-amber-100 hover:text-amber-950"
                        onClick={onDismiss}
                        aria-label="Fechar aviso"
                    >
                        Fechar
                    </button>
                )}
            </div>
        </div>
    )
}

function RegraHorarioLembrete() {
    return (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
            <p className="font-semibold text-slate-800">Atenção às regras do horário</p>
            <ul className="mt-1 space-y-0.5 list-disc pl-4">
                {REQUISITOS_EDICAO_HORARIO.map((r) => (
                    <li key={r}>{r}</li>
                ))}
            </ul>
        </div>
    )
}

export const HorariosPage: React.FC = () => {
    const { escolaProfile } = useAuth()
    const escolaId = escolaProfile?.id || ''
    const cfgEscola = escolaProfile?.configuracoes as Record<string, unknown> | undefined
    const tipoInst = String(cfgEscola?.tipo_instituicao || 'MED').toUpperCase()
    const isHigherEd = tipoInst === 'IES' || tipoInst === 'CFP'
    const defaultAmbito: ModoAmbito = isHigherEd ? 'HE' : 'MED'

    const [ambito, setAmbito] = useState<ModoAmbito>(defaultAmbito)
    const [loading, setLoading] = useState(true)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [avisos, setAvisos] = useState<string[]>([])
    const [publishFeedback, setPublishFeedback] = useState<string | null>(null)
    const [showPublishConfirm, setShowPublishConfirm] = useState(false)
    const [showConfig, setShowConfig] = useState(false)

    const [config, setConfig] = useState<HorarioEscolaConfig | null>(null)
    const [turmas, setTurmas] = useState<Turma[]>([])
    const [cursos, setCursos] = useState<HeCurso[]>([])
    const [pacotes, setPacotes] = useState<HePacote[]>([])

    const [turmaId, setTurmaId] = useState('')
    const [cursoId, setCursoId] = useState('')
    const [pacoteId, setPacoteId] = useState('')
    const [turno, setTurno] = useState<Turno>('manhã')

    const [discRows, setDiscRows] = useState<DiscRow[]>([])
    const [grelha, setGrelha] = useState<HorarioGrelha | null>(null)
    const [slots, setSlots] = useState<HorarioSlot[]>([])
    const [professores, setProfessores] = useState<{ id: string; nome_completo: string }[]>([])
    const [editSlotId, setEditSlotId] = useState<string | null>(null)
    const [editDiscId, setEditDiscId] = useState('')
    const [editProfId, setEditProfId] = useState('')
    const [showGerarModal, setShowGerarModal] = useState(false)
    const [optAleatorio, setOptAleatorio] = useState(true)
    const [optNormativos, setOptNormativos] = useState(true)
    const [fillCell, setFillCell] = useState<{
        dia: DiaLectivo
        indice_bloco: number
        hora_inicio: string
        hora_fim: string
    } | null>(null)
    const [fillDiscId, setFillDiscId] = useState('')
    const [fillProfId, setFillProfId] = useState('')
    const [fillTrancar, setFillTrancar] = useState(false)
    const [manualRegraFeedback, setManualRegraFeedback] = useState<RegraHorarioFeedback | null>(
        null
    )
    const [headerConfig, setHeaderConfig] = useState<HeaderConfig | null>(null)
    const [showLoteModal, setShowLoteModal] = useState(false)
    const [loteApenasPublicados, setLoteApenasPublicados] = useState(true)
    /** Só para IES/CFP (podem ter pacotes e turmas). MED exporta sempre turmas. */
    const [loteEscopoHe, setLoteEscopoHe] = useState<'pacotes' | 'turmas' | 'todos'>('pacotes')
    const [loteModo, setLoteModo] = useState<'exportar' | 'imprimir'>('exportar')

    const selectedTurma = useMemo(
        () => turmas.find((t) => t.id === turmaId) || null,
        [turmas, turmaId]
    )
    const selectedPacote = useMemo(
        () => pacotes.find((p) => p.id === pacoteId) || null,
        [pacotes, pacoteId]
    )

    const blocos = useMemo(() => {
        if (!config) return []
        return expandirBlocosTurno(config, turno)
    }, [config, turno])

    const diasActivos = config?.dias_lectivos || [1, 2, 3, 4, 5]

    const stats = useMemo(() => {
        const carga = discRows.reduce((acc, d) => acc + (Number(d.cargaSemanal) || 0), 0)
        const locked = slots.filter((s) => s.trancado).length
        const semProf = discRows.filter((d) => !d.professorId).length
        return {
            disciplinas: discRows.length,
            carga,
            tempos: slots.length,
            locked,
            semProf,
            cobertura:
                blocos.length > 0 && diasActivos.length > 0
                    ? Math.round((slots.length / (blocos.length * diasActivos.length)) * 100)
                    : 0,
        }
    }, [discRows, slots, blocos.length, diasActivos.length])

    const bootstrap = useCallback(async () => {
        if (!escolaId) return
        setLoading(true)
        setError(null)
        try {
            const [cfg, turmasRes, profsRes, hdr] = await Promise.all([
                getOrCreateHorarioConfig(escolaId),
                supabase
                    .from('turmas')
                    .select('*')
                    .eq('escola_id', escolaId)
                    .order('ano_lectivo', { ascending: false })
                    .order('nome'),
                supabase
                    .from('professores')
                    .select('id, nome_completo')
                    .eq('escola_id', escolaId)
                    .eq('ativo', true)
                    .order('nome_completo'),
                loadHeaderConfig(escolaId).catch(() => null),
            ])
            setConfig(cfg)
            setTurmas((turmasRes.data || []) as Turma[])
            setProfessores(profsRes.data || [])
            setHeaderConfig(hdr)
            if (isHigherEd || defaultAmbito === 'HE') {
                const cs = await listCursos(escolaId)
                setCursos(cs)
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao carregar horários')
        } finally {
            setLoading(false)
        }
    }, [escolaId, isHigherEd, defaultAmbito])

    useEffect(() => {
        void bootstrap()
    }, [bootstrap])

    useEffect(() => {
        if (!cursoId || !escolaId) {
            setPacotes([])
            setPacoteId('')
            return
        }
        void (async () => {
            try {
                const list = await listPacotes(escolaId, cursoId)
                setPacotes(list)
            } catch (e) {
                setError(e instanceof Error ? e.message : 'Erro ao carregar pacotes')
            }
        })()
    }, [cursoId, escolaId])

    useEffect(() => {
        if (selectedTurma?.turno) setTurno(selectedTurma.turno as Turno)
    }, [selectedTurma])

    const loadDisciplinas = useCallback(async () => {
        setAvisos([])
        setError(null)
        if (ambito === 'MED') {
            if (!turmaId) {
                setDiscRows([])
                setGrelha(null)
                setSlots([])
                return
            }
            const rows = await loadDisciplinasTurmaMed(turmaId)
            const mapped: DiscRow[] = rows.map((d) => {
                const prof = Array.isArray(d.professores) ? d.professores[0] : d.professores
                return {
                    id: d.id,
                    nome: d.nome,
                    codigo: d.codigo_disciplina,
                    cargaSemanal: Number(d.carga_horaria) || 0,
                    professorId: d.professor_id,
                    professorNome: prof?.nome_completo || '',
                    kind: 'disciplina' as const,
                }
            })
            setDiscRows(mapped)

            const t = turmas.find((x) => x.id === turmaId)
            if (t && escolaId) {
                const g = await findHorarioGrelhaMed({
                    escolaId,
                    turmaId,
                    anoLectivo: String(t.ano_lectivo),
                    periodo: t.trimestre,
                    turno: (t.turno as Turno) || turno,
                })
                setGrelha(g)
                if (g) {
                    if (g.ordem_disciplinas?.length) {
                        const order = g.ordem_disciplinas
                        mapped.sort((a, b) => {
                            const ia = order.indexOf(a.id)
                            const ib = order.indexOf(b.id)
                            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
                        })
                        setDiscRows([...mapped])
                    }
                    const s = await listHorarioSlots(g.id)
                    setSlots(s)
                } else {
                    setSlots([])
                }
            }
        } else {
            if (!pacoteId) {
                setDiscRows([])
                setGrelha(null)
                setSlots([])
                return
            }
            const itens = await listPacoteItens(pacoteId)
            // HE: carga_horaria nos pacotes é tipicamente semestral (ex. 60h).
            // Converte para blocos semanais (~15 semanas lectivas / semestre).
            const SEMANAS_SEMESTRE = 15
            const mapped: DiscRow[] = itens.map((it) => {
                const cargaTotal =
                    Number(it.carga_horaria) ||
                    (Number(it.carga_teorica) || 0) + (Number(it.carga_pratica) || 0) ||
                    0
                const cargaSemanal =
                    cargaTotal > 12
                        ? Math.max(1, Math.round(cargaTotal / SEMANAS_SEMESTRE))
                        : cargaTotal
                return {
                    id: it.id,
                    nome: it.nome,
                    codigo: it.codigo_uc,
                    cargaSemanal,
                    professorId: it.professor_id,
                    professorNome: it.professores?.nome_completo || '',
                    kind: 'pacote_item' as const,
                }
            })
            setDiscRows(mapped)

            if (escolaId) {
                const g = await findHorarioGrelhaHe({ escolaId, pacoteId, turno })
                setGrelha(g)
                if (g) {
                    if (g.ordem_disciplinas?.length) {
                        const order = g.ordem_disciplinas
                        mapped.sort((a, b) => {
                            const ia = order.indexOf(a.id)
                            const ib = order.indexOf(b.id)
                            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
                        })
                        setDiscRows([...mapped])
                    }
                    const s = await listHorarioSlots(g.id)
                    setSlots(s)
                } else {
                    setSlots([])
                }
            }
        }
    }, [ambito, turmaId, pacoteId, escolaId, turmas, turno])

    useEffect(() => {
        void loadDisciplinas().catch((e) =>
            setError(e instanceof Error ? e.message : 'Erro ao carregar disciplinas')
        )
    }, [loadDisciplinas])

    const moveDisc = (index: number, dir: -1 | 1) => {
        const next = index + dir
        if (next < 0 || next >= discRows.length) return
        const copy = [...discRows]
        const tmp = copy[index]
        copy[index] = copy[next]
        copy[next] = tmp
        setDiscRows(copy)
    }

    const moveDia = (index: number, dir: -1 | 1) => {
        if (!config) return
        const dias = [...config.dias_lectivos]
        const next = index + dir
        if (next < 0 || next >= dias.length) return
        const tmp = dias[index]
        dias[index] = dias[next]
        dias[next] = tmp
        setConfig({ ...config, dias_lectivos: dias })
    }

    const toggleDia = (dia: DiaLectivo) => {
        if (!config) return
        const set = new Set(config.dias_lectivos)
        if (set.has(dia)) {
            if (set.size <= 1) return
            set.delete(dia)
        } else {
            set.add(dia)
        }
        const ordered = DIAS_OPCOES.map((d) => d.value).filter((d) => set.has(d))
        // preserve custom order for already selected, append new at end
        const preserved = config.dias_lectivos.filter((d) => set.has(d))
        const added = ordered.filter((d) => !preserved.includes(d))
        setConfig({ ...config, dias_lectivos: [...preserved, ...added] })
    }

    const saveConfig = async () => {
        if (!escolaId || !config) return
        setBusy(true)
        setError(null)
        try {
            const saved = await updateHorarioConfig(escolaId, {
                dias_lectivos: config.dias_lectivos,
                duracao_bloco_minutos: config.duracao_bloco_minutos,
                intervalo_minutos: config.intervalo_minutos,
                inicio_manha: config.inicio_manha,
                fim_manha: config.fim_manha,
                inicio_tarde: config.inicio_tarde,
                fim_tarde: config.fim_tarde,
                inicio_noite: config.inicio_noite,
                fim_noite: config.fim_noite,
            })
            setConfig(saved)
            setShowConfig(false)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao guardar configuração')
        } finally {
            setBusy(false)
        }
    }

    const ensureGrelha = async (ordem: string[]): Promise<HorarioGrelha> => {
        if (!escolaId) throw new Error('Escola não identificada')
        if (ambito === 'MED') {
            const t = selectedTurma
            if (!t) throw new Error('Seleccione uma turma')
            return upsertHorarioGrelhaMed({
                escolaId,
                turmaId: t.id,
                anoLectivo: String(t.ano_lectivo),
                periodo: t.trimestre,
                turno: (t.turno as Turno) || turno,
                ordemDisciplinas: ordem,
            })
        }
        const p = selectedPacote
        if (!p) throw new Error('Seleccione um pacote curricular')
        return upsertHorarioGrelhaHe({
            escolaId,
            pacoteId: p.id,
            anoLectivo: p.ano_lectivo,
            periodo: p.periodo,
            turno,
            ordemDisciplinas: ordem,
        })
    }

    const handleGerar = async () => {
        if (!config) return
        setBusy(true)
        setError(null)
        setAvisos([])
        try {
            const ordem = discRows.map((d) => d.id)
            const g = await ensureGrelha(ordem)
            setGrelha(g)

            const locked = slots.filter((s) => s.trancado)
            const inputs: HorarioDisciplinaInput[] = discRows.map((d) => ({
                id: d.id,
                nome: d.nome,
                codigo: d.codigo,
                cargaSemanal: d.cargaSemanal,
                professorId: d.professorId,
                professorNome: d.professorNome,
                kind: d.kind,
            }))

            // Ocupação do mesmo ano/período noutras turmas — evita choques do docente multi-turma.
            const ocupados = await listProfessorSlotsEscola(escolaId, g.id, {
                anoLectivo: g.ano_lectivo,
                periodo: g.periodo,
            })
            for (const s of locked) {
                ocupados.push({
                    dia_semana: s.dia_semana,
                    indice_bloco: s.indice_bloco,
                    hora_inicio: s.hora_inicio,
                    hora_fim: s.hora_fim,
                    professor_id: s.professor_id,
                    grelha_id: g.id,
                })
            }

            const result = gerarHorarioSemanal({
                config,
                turno: g.turno,
                disciplinas: inputs,
                ocupadosExternos: ocupados,
                celulasReservadas: locked.map((s) => ({
                    dia_semana: s.dia_semana,
                    indice_bloco: s.indice_bloco,
                })),
                aleatorio: optAleatorio,
                respeitarNormativos: optNormativos,
            })

            if (result.slots.length === 0 && result.avisos.length > 0 && locked.length === 0) {
                setAvisos(result.avisos)
                if (result.conflitos.length) setAvisos((a) => [...a, ...result.conflitos])
                setShowGerarModal(false)
                return
            }

            const saved = await replaceHorarioSlots(g.id, result.slots, {
                preserveLocked: true,
            })
            setSlots(saved)
            setAvisos([...result.avisos, ...result.conflitos])
            await updateGrelhaOrdem(g.id, ordem)
            setShowGerarModal(false)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao gerar horário')
        } finally {
            setBusy(false)
        }
    }

    const handleToggleTrancar = async (slot: HorarioSlot) => {
        setBusy(true)
        try {
            const updated = await updateHorarioSlot(slot.id, { trancado: !slot.trancado })
            setSlots((prev) => prev.map((s) => (s.id === slot.id ? updated : s)))
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao trancar célula')
        } finally {
            setBusy(false)
        }
    }

    const openFillCell = (cell: {
        dia: DiaLectivo
        indice_bloco: number
        hora_inicio: string
        hora_fim: string
    }) => {
        if (!grelha) {
            setError('Gere ou guarde uma grelha antes de preencher células.')
            return
        }
        setManualRegraFeedback(null)
        setFillCell(cell)
        setFillDiscId(discRows[0]?.id || '')
        setFillProfId(discRows[0]?.professorId || professores[0]?.id || '')
        setFillTrancar(false)
    }

    /** Ocupação do docente nesta e noutras grelhas do mesmo ano/período. */
    const carregarOcupacaoProfessor = async (
        g: HorarioGrelha,
        excludeSlotId?: string | null
    ): Promise<HorarioSlotOcupado[]> => {
        const ocupados = await listProfessorSlotsEscola(escolaId, g.id, {
            anoLectivo: g.ano_lectivo,
            periodo: g.periodo,
        })
        for (const s of slots) {
            if (excludeSlotId && s.id === excludeSlotId) continue
            ocupados.push({
                dia_semana: s.dia_semana,
                indice_bloco: s.indice_bloco,
                hora_inicio: s.hora_inicio,
                hora_fim: s.hora_fim,
                professor_id: s.professor_id,
                grelha_id: g.id,
            })
        }
        return ocupados
    }

    const emitirFeedbackRegra = (detalhe: string) => {
        setManualRegraFeedback({
            titulo: 'Atenção — esta alteração não respeita as regras do horário',
            detalhe,
            requisitos: REQUISITOS_EDICAO_HORARIO,
        })
    }

    const handleFillCell = async () => {
        if (!grelha || !fillCell || !fillDiscId || !fillProfId) return
        const disc = discRows.find((d) => d.id === fillDiscId)
        if (!disc) return
        setBusy(true)
        setError(null)
        setManualRegraFeedback(null)
        try {
            const ocupados = await carregarOcupacaoProfessor(grelha)
            const conflito = encontrarConflitoProfessor(
                ocupados,
                fillProfId,
                fillCell.dia,
                fillCell.hora_inicio,
                fillCell.hora_fim
            )
            if (conflito) {
                const profNome =
                    professores.find((p) => p.id === fillProfId)?.nome_completo || 'Este docente'
                emitirFeedbackRegra(
                    `${profNome} já tem tempo lectivo em ${labelDiaLectivo(fillCell.dia)} (${fillCell.hora_inicio}–${fillCell.hora_fim}) noutra turma ou disciplina. Escolha outro horário ou outro docente.`
                )
                return
            }
            const indicesMesmaDisc = slots
                .filter(
                    (s) =>
                        s.dia_semana === fillCell.dia &&
                        ((disc.kind === 'disciplina' && s.disciplina_id === disc.id) ||
                            (disc.kind === 'pacote_item' && s.pacote_item_id === disc.id))
                )
                .map((s) => s.indice_bloco)
            if (!podeAdicionarDisciplinaNoDia(indicesMesmaDisc.length)) {
                emitirFeedbackRegra(
                    `«${disc.nome}» já está marcada ${MAX_TEMPOS_MESMA_DISCIPLINA_POR_DIA} vezes em ${labelDiaLectivo(fillCell.dia)}. No máximo ${MAX_TEMPOS_MESMA_DISCIPLINA_POR_DIA} tempos por dia — escolha outro dia.`
                )
                return
            }
            if (!blocoMantemDisciplinaContiguaNoDia(indicesMesmaDisc, fillCell.indice_bloco)) {
                emitirFeedbackRegra(
                    `«${disc.nome}» já tem tempo neste dia, mas não a seguir a esta célula. No mesmo dia, os tempos da mesma disciplina têm de ser seguidos.`
                )
                return
            }
            const created = await insertHorarioSlot({
                grelha_id: grelha.id,
                dia_semana: fillCell.dia,
                indice_bloco: fillCell.indice_bloco,
                hora_inicio: fillCell.hora_inicio,
                hora_fim: fillCell.hora_fim,
                disciplina_id: disc.kind === 'disciplina' ? disc.id : null,
                pacote_item_id: disc.kind === 'pacote_item' ? disc.id : null,
                professor_id: fillProfId,
                trancado: fillTrancar,
            })
            setSlots((prev) => [...prev, created])
            setManualRegraFeedback(null)
            setFillCell(null)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao preencher célula')
        } finally {
            setBusy(false)
        }
    }

    const openEditSlot = (slot: HorarioSlot) => {
        if (slot.trancado) return
        setManualRegraFeedback(null)
        setEditSlotId(slot.id)
        setEditDiscId(slot.disciplina_id || slot.pacote_item_id || '')
        setEditProfId(slot.professor_id || '')
    }

    const closeEditSlot = () => {
        setEditSlotId(null)
        setEditDiscId('')
        setEditProfId('')
        setManualRegraFeedback(null)
    }

    const handleSaveEditSlot = async () => {
        const slot = slots.find((s) => s.id === editSlotId)
        if (!slot || slot.trancado) return
        const disc = discRows.find((d) => d.id === editDiscId)
        if (!disc || !editProfId) {
            emitirFeedbackRegra(
                ambito === 'MED'
                    ? 'Seleccione a disciplina e o professor antes de guardar.'
                    : 'Seleccione a unidade curricular e o professor antes de guardar.'
            )
            return
        }
        setBusy(true)
        setError(null)
        setManualRegraFeedback(null)
        try {
            if (!grelha) {
                setError('Grelha não encontrada.')
                return
            }
            const ocupados = await carregarOcupacaoProfessor(grelha, slot.id)
            const conflito = encontrarConflitoProfessor(
                ocupados,
                editProfId,
                slot.dia_semana,
                slot.hora_inicio,
                slot.hora_fim
            )
            if (conflito) {
                const profNome =
                    professores.find((p) => p.id === editProfId)?.nome_completo || 'Este docente'
                emitirFeedbackRegra(
                    `${profNome} já tem tempo lectivo em ${labelDiaLectivo(slot.dia_semana)} (${slot.hora_inicio}–${slot.hora_fim}) noutra turma ou disciplina. Escolha outro docente ou outra célula.`
                )
                return
            }
            const indicesMesmaDisc = slots
                .filter(
                    (s) =>
                        s.id !== slot.id &&
                        s.dia_semana === slot.dia_semana &&
                        ((disc.kind === 'disciplina' && s.disciplina_id === disc.id) ||
                            (disc.kind === 'pacote_item' && s.pacote_item_id === disc.id))
                )
                .map((s) => s.indice_bloco)
            if (!podeAdicionarDisciplinaNoDia(indicesMesmaDisc.length)) {
                emitirFeedbackRegra(
                    `«${disc.nome}» já está marcada ${MAX_TEMPOS_MESMA_DISCIPLINA_POR_DIA} vezes em ${labelDiaLectivo(slot.dia_semana)}. No máximo ${MAX_TEMPOS_MESMA_DISCIPLINA_POR_DIA} tempos por dia.`
                )
                return
            }
            if (!blocoMantemDisciplinaContiguaNoDia(indicesMesmaDisc, slot.indice_bloco)) {
                emitirFeedbackRegra(
                    `«${disc.nome}» já tem tempo neste dia, mas não a seguir a esta célula. No mesmo dia, os tempos da mesma disciplina têm de ser seguidos.`
                )
                return
            }
            const updated = await updateHorarioSlot(slot.id, {
                disciplina_id: disc.kind === 'disciplina' ? disc.id : null,
                pacote_item_id: disc.kind === 'pacote_item' ? disc.id : null,
                professor_id: editProfId,
            })
            setSlots((prev) => prev.map((s) => (s.id === slot.id ? updated : s)))
            closeEditSlot()
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao actualizar célula')
        } finally {
            setBusy(false)
        }
    }

    const handleSaveOrdem = async () => {
        if (!grelha) return
        setBusy(true)
        try {
            const updated = await updateGrelhaOrdem(
                grelha.id,
                discRows.map((d) => d.id)
            )
            setGrelha(updated)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao guardar ordem')
        } finally {
            setBusy(false)
        }
    }

    const docentesAfectadosCount = useMemo(
        () => new Set(slots.map((s) => s.professor_id).filter(Boolean)).size,
        [slots]
    )

    const handlePublicar = async () => {
        if (!grelha) return
        const next = grelha.estado === 'PUBLICADO' ? 'RASCUNHO' : 'PUBLICADO'
        setBusy(true)
        setError(null)
        setPublishFeedback(null)
        try {
            const updated = await setGrelhaEstado(grelha.id, next)
            setGrelha(updated)
            setShowPublishConfirm(false)
            if (next === 'PUBLICADO') {
                const n = docentesAfectadosCount
                const notifMsg =
                    n === 0
                        ? 'Horário publicado com sucesso. Nenhum docente com tempos atribuídos para notificar.'
                        : n === 1
                          ? 'Horário publicado com sucesso. 1 docente foi notificado (app e push).'
                          : `Horário publicado com sucesso. ${n} docentes afectados foram notificados (app e push).`
                setPublishFeedback(
                    `${notifMsg} Os docentes já veem nos perfis apenas os tempos em que leccionam. Exporte o PDF e afixe na vitrina.`
                )
                setAvisos((prev) => prev.filter((a) => !a.toLowerCase().includes('publicado')))
            } else {
                setPublishFeedback(
                    'Horário voltou a rascunho. Deixa de estar visível para os docentes até voltar a publicar.'
                )
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao alterar estado')
        } finally {
            setBusy(false)
        }
    }

    const handleClearSlot = async (slot: HorarioSlot) => {
        if (slot.trancado) {
            setError('Destranque a célula antes de limpar.')
            return
        }
        setBusy(true)
        try {
            await deleteHorarioSlot(slot.id)
            setSlots((prev) => prev.filter((s) => s.id !== slot.id))
            setEditSlotId(null)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao limpar célula')
        } finally {
            setBusy(false)
        }
    }

    const slotAt = (dia: DiaLectivo, blocoIdx: number) =>
        slots.find((s) => s.dia_semana === dia && s.indice_bloco === blocoIdx)

    const editingSlot = useMemo(
        () => (editSlotId ? slots.find((s) => s.id === editSlotId) || null : null),
        [editSlotId, slots]
    )

    const exportPdf = async () => {
        if (!config || blocos.length === 0) return
        setBusy(true)
        setError(null)
        try {
            const titulo =
                ambito === 'MED'
                    ? `Horário semanal — ${selectedTurma?.nome || 'Turma'}`
                    : `Horário semanal — ${selectedPacote?.nome || 'Pacote'}${
                          cursos.find((c) => c.id === cursoId)?.nome
                              ? ` (${cursos.find((c) => c.id === cursoId)?.nome})`
                              : ''
                      }`
            const subtitulo = [
                headerConfig?.nome_escola || escolaProfile?.nome || '',
                `Ano lectivo ${grelha?.ano_lectivo || selectedTurma?.ano_lectivo || '—'}`,
                grelha ? `${grelha.periodo}.º período` : null,
                `Turno ${turno}`,
                `Bloco ${config.duracao_bloco_minutos} min`,
                grelha?.estado === 'PUBLICADO' ? 'Publicado — para afixação na vitrina' : 'Rascunho',
            ]
                .filter(Boolean)
                .join(' · ')

            await generateHorarioSemanalPDF({
                headerConfig,
                escolaNomeFallback: escolaProfile?.nome,
                titulo,
                subtitulo,
                diasActivos,
                blocos: blocos.map((b) => ({
                    indice_bloco: b.indice_bloco,
                    hora_inicio: b.hora_inicio,
                    hora_fim: b.hora_fim,
                })),
                celulas: slots.map((s) => ({
                    dia: s.dia_semana,
                    indice_bloco: s.indice_bloco,
                    disciplina: s.disciplinas?.nome || s.he_pacote_itens?.nome || '—',
                    professor: s.professores?.nome_completo,
                })),
                filename: `horario_${ambito.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.pdf`,
            })

            if (grelha?.estado !== 'PUBLICADO') {
                setAvisos((prev) => [
                    ...prev.filter((a) => !a.includes('vitrina')),
                    'PDF gerado. Publique o horário e afixe o documento na vitrina da instituição.',
                ])
            } else {
                setAvisos((prev) => [
                    ...prev.filter((a) => !a.includes('vitrina')),
                    'PDF gerado com cabeçalho e assinaturas. Afixe o documento na vitrina da instituição.',
                ])
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao exportar PDF')
        } finally {
            setBusy(false)
        }
    }

    const exportLote = async () => {
        if (!config || !escolaId) return
        setBusy(true)
        setError(null)
        try {
            // MED → só turmas. IES/CFP → pacotes, turmas ou ambos, conforme escolha.
            const ambitoLote: ModoAmbito | undefined = !isHigherEd
                ? 'MED'
                : loteEscopoHe === 'pacotes'
                  ? 'HE'
                  : loteEscopoHe === 'turmas'
                    ? 'MED'
                    : undefined

            const items = await listHorarioGrelhasParaExport(escolaId, {
                ambito: ambitoLote,
                apenasPublicados: loteApenasPublicados,
                apenasComSlots: true,
            })

            if (items.length === 0) {
                const alvo = !isHigherEd
                    ? 'de turmas'
                    : loteEscopoHe === 'pacotes'
                      ? 'de pacotes/cursos'
                      : loteEscopoHe === 'turmas'
                        ? 'de turmas'
                        : ''
                setError(
                    loteApenasPublicados
                        ? `Não há horários publicados ${alvo} com tempos para exportar em lote.`
                        : `Não há horários ${alvo} com tempos para exportar em lote.`
                )
                return
            }

            const pages = items.map(({ grelha: g, slots: gSlots }) => {
                const pageBlocos = expandirBlocosTurno(config, g.turno)
                const nome =
                    g.ambito === 'MED'
                        ? g.turmas?.nome || 'Turma'
                        : g.he_pacotes?.nome || 'Pacote'
                return {
                    titulo: `Horário semanal — ${nome}`,
                    subtitulo: [
                        headerConfig?.nome_escola || escolaProfile?.nome || '',
                        `Ano lectivo ${g.ano_lectivo}`,
                        `${g.periodo}.º período`,
                        `Turno ${g.turno}`,
                        `Bloco ${config.duracao_bloco_minutos} min`,
                        g.estado === 'PUBLICADO'
                            ? 'Publicado — para afixação na vitrina'
                            : 'Rascunho',
                    ]
                        .filter(Boolean)
                        .join(' · '),
                    diasActivos,
                    blocos: pageBlocos.map((b) => ({
                        indice_bloco: b.indice_bloco,
                        hora_inicio: b.hora_inicio,
                        hora_fim: b.hora_fim,
                    })),
                    celulas: gSlots.map((s) => ({
                        dia: s.dia_semana,
                        indice_bloco: s.indice_bloco,
                        disciplina: s.disciplinas?.nome || s.he_pacote_itens?.nome || '—',
                        professor: s.professores?.nome_completo,
                    })),
                }
            })

            const ficheiroAmbito = ambitoLote?.toLowerCase() || 'todos'
            const { total } = await generateHorariosLotePDF({
                pages,
                headerConfig,
                escolaNomeFallback: escolaProfile?.nome,
                autoPrint: loteModo === 'imprimir',
                filename: `horarios_lote_${ficheiroAmbito}_${new Date().toISOString().slice(0, 10)}.pdf`,
            })

            setShowLoteModal(false)
            setAvisos((prev) => [
                ...prev.filter((a) => !a.includes('lote') && !a.includes('vitrina')),
                loteModo === 'imprimir'
                    ? `Impressão em lote preparada (${total} horário${total === 1 ? '' : 's'}). Confirme no diálogo do browser e afixe na vitrina.`
                    : `PDF em lote gerado com ${total} horário${total === 1 ? '' : 's'}. Afixe na vitrina da instituição.`,
            ])
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro na exportação em lote')
        } finally {
            setBusy(false)
        }
    }

    if (!escolaId) {
        return (
            <div className="card p-6">
                <p className="text-slate-600">Acesso reservado ao perfil da instituição escolar.</p>
            </div>
        )
    }

    if (loading) {
        return (
            <div className="space-y-5 animate-pulse">
                <div className="rounded-2xl border border-slate-200/80 bg-white p-6">
                    <div className="flex gap-4 items-start">
                        <div className="h-12 w-12 rounded-xl bg-slate-200" />
                        <div className="flex-1 space-y-2">
                            <div className="h-7 w-40 bg-slate-200 rounded-lg" />
                            <div className="h-4 w-72 bg-slate-100 rounded" />
                        </div>
                    </div>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {[0, 1, 2, 3].map((i) => (
                        <div key={i} className="h-20 rounded-xl bg-slate-100 border border-slate-200/60" />
                    ))}
                </div>
                <div className="h-72 rounded-2xl bg-slate-100 border border-slate-200/60" />
            </div>
        )
    }

    const selectionLabel =
        ambito === 'MED'
            ? selectedTurma?.nome || 'Seleccione uma turma'
            : selectedPacote?.nome || 'Seleccione um pacote'

    return (
        <div className="space-y-4 md:space-y-5 pb-8">
            {/* Page header */}
            <section className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-sky-50 via-white to-slate-50 pointer-events-none" />
                <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-sky-100/40 blur-2xl pointer-events-none" />
                <div className="relative p-4 md:p-6">
                    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="flex h-10 w-10 md:h-12 md:w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-blue-700 text-white shadow-md shadow-sky-500/25">
                                <svg className="w-5 h-5 md:w-6 md:h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={1.8}
                                        d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                                    />
                                </svg>
                            </div>
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-slate-900 truncate">
                                        Horários
                                    </h1>
                                    {grelha && (
                                        <span
                                            className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] md:text-xs font-semibold border shrink-0 ${
                                                grelha.estado === 'PUBLICADO'
                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                                            }`}
                                        >
                                            {grelha.estado === 'PUBLICADO' ? 'Publicado' : 'Rascunho'}
                                        </span>
                                    )}
                                </div>
                                <p className="text-sm text-slate-500 leading-snug mt-0.5 truncate md:whitespace-normal md:max-w-xl">
                                    Planeie a grelha, publique e exporte para a vitrina.
                                </p>
                                <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 border border-slate-200 px-2 py-0.5 text-slate-600">
                                        <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                                        {config?.duracao_bloco_minutos || 45} min
                                    </span>
                                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 border border-slate-200 px-2 py-0.5 text-slate-600">
                                        {diasActivos.length} dias
                                    </span>
                                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 border border-slate-200 px-2 py-0.5 text-slate-600 truncate max-w-[180px] md:max-w-[220px]">
                                        {selectionLabel}
                                        {turno ? ` · ${turno}` : ''}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <div className="flex gap-2 w-full lg:w-auto lg:justify-end">
                            <button
                                type="button"
                                className="btn-secondary !w-auto flex-1 lg:flex-none !min-h-[40px] h-10 px-3 inline-flex items-center justify-center gap-1.5 text-sm"
                                onClick={() => setShowConfig((v) => !v)}
                            >
                                <svg className="w-4 h-4 opacity-70 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
                                </svg>
                                <span className="truncate">{showConfig ? 'Fechar' : 'Config.'}</span>
                            </button>
                            <button
                                type="button"
                                className="btn-secondary !w-auto flex-1 lg:flex-none !min-h-[40px] h-10 px-3 inline-flex items-center justify-center gap-1.5 text-sm"
                                disabled={busy}
                                onClick={() => {
                                    if (isHigherEd) {
                                        setLoteEscopoHe(ambito === 'HE' ? 'pacotes' : 'turmas')
                                    }
                                    setShowLoteModal(true)
                                }}
                            >
                                <svg className="w-4 h-4 opacity-70 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                </svg>
                                Lote
                            </button>
                            {slots.length > 0 && (
                                <button
                                    type="button"
                                    className="btn-primary !w-auto flex-1 lg:flex-none !min-h-[40px] h-10 px-3 inline-flex items-center justify-center gap-1.5 text-sm"
                                    disabled={busy}
                                    onClick={() => void exportPdf()}
                                >
                                    <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                                    </svg>
                                    PDF
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 text-red-700 px-4 py-3 text-sm flex items-start gap-2">
                    <span className="mt-0.5">⚠</span>
                    <span>{error}</span>
                </div>
            )}
            {publishFeedback && (
                <div
                    role="status"
                    className="rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 px-4 py-3 text-sm flex items-start gap-2"
                >
                    <svg className="w-5 h-5 shrink-0 text-emerald-600 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <div className="flex-1 min-w-0">
                        <p className="font-medium">Publicação actualizada</p>
                        <p className="mt-0.5 text-emerald-800/90">{publishFeedback}</p>
                    </div>
                    <button
                        type="button"
                        className="shrink-0 text-emerald-700/70 hover:text-emerald-900 text-xs font-medium px-1"
                        onClick={() => setPublishFeedback(null)}
                        aria-label="Fechar aviso"
                    >
                        Fechar
                    </button>
                </div>
            )}
            {avisos.length > 0 && (
                <div className="rounded-xl border border-amber-200/80 bg-amber-50 text-amber-900 px-4 py-3 text-sm space-y-1">
                    {avisos.map((a, i) => (
                        <p key={i}>{a}</p>
                    ))}
                </div>
            )}

            {showConfig && config && (
                <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm p-4 md:p-6 space-y-4 overflow-hidden">
                    <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <h2 className="text-base font-semibold text-slate-900">
                                Configuração da escola
                            </h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Dias, duração dos blocos e janelas de turno.
                            </p>
                        </div>
                    </div>
                    <div>
                        <p className="text-sm font-medium text-slate-700 mb-2">Dias lectivos (ordem)</p>
                        <div className="flex flex-wrap gap-1.5 md:gap-2 mb-3">
                            {DIAS_OPCOES.map((d) => {
                                const active = config.dias_lectivos.includes(d.value)
                                return (
                                    <button
                                        key={d.value}
                                        type="button"
                                        onClick={() => toggleDia(d.value)}
                                        className={`px-2.5 md:px-3 h-9 md:h-10 rounded-xl text-sm border ${
                                            active
                                                ? 'bg-primary-600 text-white border-primary-600'
                                                : 'bg-white text-slate-600 border-slate-200'
                                        }`}
                                    >
                                        {d.label}
                                    </button>
                                )
                            })}
                        </div>
                        <ul className="space-y-1">
                            {config.dias_lectivos.map((d, idx) => (
                                <li
                                    key={`${d}-${idx}`}
                                    className="flex items-center justify-between gap-2 py-1.5 px-2 rounded bg-slate-50"
                                >
                                    <span className="text-sm">{labelDiaLectivo(d)}</span>
                                    <span className="flex gap-1">
                                        <button
                                            type="button"
                                            className="btn-ghost px-2 min-h-[36px]"
                                            onClick={() => moveDia(idx, -1)}
                                            aria-label="Subir dia"
                                        >
                                            ↑
                                        </button>
                                        <button
                                            type="button"
                                            className="btn-ghost px-2 min-h-[36px]"
                                            onClick={() => moveDia(idx, 1)}
                                            aria-label="Descer dia"
                                        >
                                            ↓
                                        </button>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <SelectField
                            label="Duração do bloco"
                            value={config.duracao_bloco_minutos}
                            onChange={(e) =>
                                setConfig({
                                    ...config,
                                    duracao_bloco_minutos: Number(e.target.value) === 50 ? 50 : 45,
                                })
                            }
                        >
                            <option value={45}>45 minutos</option>
                            <option value={50}>50 minutos</option>
                        </SelectField>
                        <TextField
                            label="Intervalo (min)"
                            type="number"
                            min={0}
                            max={30}
                            value={config.intervalo_minutos}
                            onChange={(e) =>
                                setConfig({
                                    ...config,
                                    intervalo_minutos: Math.max(0, Number(e.target.value) || 0),
                                })
                            }
                        />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
                        {(
                            [
                                ['manhã', 'inicio_manha', 'fim_manha'],
                                ['tarde', 'inicio_tarde', 'fim_tarde'],
                                ['noite', 'inicio_noite', 'fim_noite'],
                            ] as const
                        ).map(([label, ini, fim]) => (
                            <div key={label} className="space-y-2 min-w-0">
                                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 capitalize">
                                    {label}
                                </p>
                                <div className="flex gap-2 min-w-0">
                                    <TextField
                                        type="time"
                                        aria-label={`Início ${label}`}
                                        value={config[ini]}
                                        onChange={(e) =>
                                            setConfig({ ...config, [ini]: e.target.value })
                                        }
                                    />
                                    <TextField
                                        type="time"
                                        aria-label={`Fim ${label}`}
                                        value={config[fim]}
                                        onChange={(e) =>
                                            setConfig({ ...config, [fim]: e.target.value })
                                        }
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="flex gap-2 justify-end pt-1">
                        <button
                            type="button"
                            className="btn-secondary !w-auto flex-1 md:flex-none !min-h-[40px] h-10 px-3 text-sm"
                            onClick={() => setShowConfig(false)}
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            className="btn-primary !w-auto flex-1 md:flex-none !min-h-[40px] h-10 px-3 text-sm"
                            disabled={busy}
                            onClick={() => void saveConfig()}
                        >
                            Guardar
                        </button>
                    </div>
                </div>
            )}

            {/* Selectors */}
            <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
                <div className="border-b border-slate-100 px-3 md:px-5 py-2.5 md:py-3 bg-slate-50/70 overflow-x-auto">
                    <div
                        className="inline-flex rounded-xl bg-white p-1 border border-slate-200 shadow-sm min-w-max"
                        role="tablist"
                        aria-label="Âmbito do horário"
                    >
                        {!isHigherEd && (
                            <button
                                type="button"
                                role="tab"
                                aria-selected={ambito === 'MED'}
                                className={`px-3 h-9 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                                    ambito === 'MED'
                                        ? 'bg-slate-900 text-white shadow-sm'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                                onClick={() => setAmbito('MED')}
                            >
                                Ensino Geral
                            </button>
                        )}
                        {(isHigherEd || cursos.length > 0) && (
                            <button
                                type="button"
                                role="tab"
                                aria-selected={ambito === 'HE'}
                                className={`px-3 h-9 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                                    ambito === 'HE'
                                        ? 'bg-slate-900 text-white shadow-sm'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                                onClick={() => {
                                    setAmbito('HE')
                                    if (cursos.length === 0 && escolaId) {
                                        void listCursos(escolaId).then(setCursos)
                                    }
                                }}
                            >
                                IES / CFP
                            </button>
                        )}
                        {isHigherEd && (
                            <button
                                type="button"
                                role="tab"
                                aria-selected={ambito === 'MED'}
                                className={`px-3 h-9 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                                    ambito === 'MED'
                                        ? 'bg-slate-900 text-white shadow-sm'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                                onClick={() => setAmbito('MED')}
                            >
                                Turmas
                            </button>
                        )}
                    </div>
                </div>
                <div className="p-3 md:p-5">
                    {ambito === 'MED' ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
                            <SelectField
                                label="Turma"
                                value={turmaId}
                                onChange={(e) => setTurmaId(e.target.value)}
                            >
                                <option value="">Seleccionar turma…</option>
                                {turmas.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.nome} · {t.ano_lectivo} · T{t.trimestre}
                                        {t.turno ? ` · ${t.turno}` : ''}
                                    </option>
                                ))}
                            </SelectField>
                            <SelectField
                                label="Turno"
                                value={turno}
                                onChange={(e) => setTurno(e.target.value as Turno)}
                            >
                                <option value="manhã">Manhã</option>
                                <option value="tarde">Tarde</option>
                                <option value="noite">Noite</option>
                            </SelectField>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
                            <SelectField
                                label="Curso"
                                value={cursoId}
                                onChange={(e) => {
                                    setCursoId(e.target.value)
                                    setPacoteId('')
                                }}
                            >
                                <option value="">Seleccionar curso…</option>
                                {cursos.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.nome} ({c.codigo})
                                    </option>
                                ))}
                            </SelectField>
                            <SelectField
                                label="Pacote"
                                value={pacoteId}
                                onChange={(e) => setPacoteId(e.target.value)}
                                disabled={!cursoId}
                            >
                                <option value="">Seleccionar pacote…</option>
                                {pacotes.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.nome} · {p.ano_lectivo} · P{p.periodo}
                                    </option>
                                ))}
                            </SelectField>
                            <SelectField
                                label="Turno"
                                value={turno}
                                onChange={(e) => setTurno(e.target.value as Turno)}
                            >
                                <option value="manhã">Manhã</option>
                                <option value="tarde">Tarde</option>
                                <option value="noite">Noite</option>
                            </SelectField>
                        </div>
                    )}
                </div>
            </section>

            {!turmaId && !pacoteId && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 px-6 py-12 text-center">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-slate-200 text-slate-400">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                    </div>
                    <p className="text-sm font-medium text-slate-800">Comece por seleccionar uma {ambito === 'MED' ? 'turma' : 'unidade curricular / pacote'}</p>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                        Depois pode gerar a grelha, ajustar células e publicar para os docentes.
                    </p>
                </div>
            )}

            {discRows.length > 0 && (
                <>
                    {/* Stats */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3">
                        {[
                            { label: ambito === 'MED' ? 'Disciplinas' : 'UCs', value: String(stats.disciplinas), hint: `${stats.carga}h / semana` },
                            { label: 'Tempos na grelha', value: String(stats.tempos), hint: `${stats.cobertura}% das células` },
                            { label: 'Trancados', value: String(stats.locked), hint: 'protegidos na regeneração' },
                            {
                                label: 'Professores',
                                value: stats.semProf === 0 ? 'OK' : String(stats.semProf),
                                hint: stats.semProf === 0 ? 'todos atribuídos' : 'sem professor',
                                warn: stats.semProf > 0,
                            },
                        ].map((item) => (
                            <div
                                key={item.label}
                                className={`rounded-xl border px-3 py-2.5 md:px-4 md:py-3 overflow-hidden ${
                                    item.warn
                                        ? 'border-amber-200 bg-amber-50/70'
                                        : 'border-slate-200/80 bg-white shadow-sm'
                                }`}
                            >
                                <p className="text-[10px] md:text-[11px] uppercase tracking-wide text-slate-500 font-semibold truncate">
                                    {item.label}
                                </p>
                                <p className="text-xl md:text-2xl font-semibold text-slate-900 mt-0.5 tabular-nums">
                                    {item.value}
                                </p>
                                <p className="text-[11px] md:text-xs text-slate-500 mt-0.5 truncate">{item.hint}</p>
                            </div>
                        ))}
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-[272px_minmax(0,1fr)] gap-4">
                        {/* Disciplines panel */}
                        <aside className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col">
                            <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                        {ambito === 'MED' ? 'Disciplinas' : 'UCs'}
                                    </h2>
                                    <p className="text-[10px] text-slate-400 truncate">
                                        Ordem na geração · {stats.disciplinas} · {stats.carga}h
                                    </p>
                                </div>
                            </div>
                            <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto max-h-[360px]">
                                {discRows.map((d, idx) => {
                                    const profParts = (d.professorNome || '')
                                        .replace(/^Prof\.?\s*/i, '')
                                        .split(/\s+/)
                                        .filter(Boolean)
                                    const profShort =
                                        profParts.length <= 2
                                            ? profParts.join(' ')
                                            : `${profParts[0]} ${profParts[profParts.length - 1]}`
                                    return (
                                        <li
                                            key={d.id}
                                            className="group flex items-center gap-2 px-2.5 py-1.5 hover:bg-slate-50 transition-colors"
                                        >
                                            <span className="text-[10px] tabular-nums text-slate-300 w-3 shrink-0 text-right">
                                                {idx + 1}
                                            </span>
                                            <span
                                                className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotForId(d.id)}`}
                                                aria-hidden
                                            />
                                            <div className="min-w-0 flex-1">
                                                <p className="text-[12px] font-medium text-slate-800 truncate leading-tight">
                                                    {d.nome}
                                                </p>
                                                <p className="text-[10px] text-slate-400 truncate leading-tight">
                                                    {d.codigo} · {d.cargaSemanal}h
                                                    {profShort ? ` · ${profShort}` : ''}
                                                    {!d.professorId && (
                                                        <span className="text-amber-600"> · sem prof.</span>
                                                    )}
                                                </p>
                                            </div>
                                            <span className="flex items-center rounded border border-slate-200 overflow-hidden opacity-70 group-hover:opacity-100 transition-opacity">
                                                <button
                                                    type="button"
                                                    className="w-5 h-5 text-[10px] text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30"
                                                    onClick={() => moveDisc(idx, -1)}
                                                    disabled={idx === 0}
                                                    aria-label="Subir"
                                                >
                                                    ↑
                                                </button>
                                                <span className="w-px self-stretch bg-slate-200" />
                                                <button
                                                    type="button"
                                                    className="w-5 h-5 text-[10px] text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30"
                                                    onClick={() => moveDisc(idx, 1)}
                                                    disabled={idx === discRows.length - 1}
                                                    aria-label="Descer"
                                                >
                                                    ↓
                                                </button>
                                            </span>
                                        </li>
                                    )
                                })}
                            </ul>
                            <div className="p-2 border-t border-slate-100 bg-slate-50/50 space-y-1.5">
                                <div className="flex gap-1.5">
                                    {grelha && (
                                        <button
                                            type="button"
                                            className="flex-1 h-8 rounded-md text-[11px] font-medium border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:border-slate-300 transition-colors disabled:opacity-50"
                                            disabled={busy}
                                            onClick={() => void handleSaveOrdem()}
                                        >
                                            Guardar ordem
                                        </button>
                                    )}
                                    {grelha && slots.length > 0 && (
                                        <button
                                            type="button"
                                            className={`flex-1 h-8 rounded-md text-[11px] font-medium border transition-colors disabled:opacity-50 ${
                                                grelha.estado === 'PUBLICADO'
                                                    ? 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                                    : 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                                            }`}
                                            disabled={busy}
                                            onClick={() => setShowPublishConfirm(true)}
                                        >
                                            {grelha.estado === 'PUBLICADO' ? 'Despublicar' : 'Publicar'}
                                        </button>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    className="w-full h-8 rounded-md text-[11px] font-semibold bg-slate-900 text-white hover:bg-slate-800 transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                                    disabled={busy}
                                    onClick={() => {
                                        setOptAleatorio(true)
                                        setOptNormativos(true)
                                        setShowGerarModal(true)
                                    }}
                                >
                                    <svg className="w-3.5 h-3.5 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                    </svg>
                                    {busy ? 'A gerar…' : slots.length > 0 ? 'Regenerar' : 'Gerar horário'}
                                </button>
                            </div>
                        </aside>

                        {/* Timetable */}
                        {config && (turmaId || pacoteId) && blocos.length > 0 && (
                            <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
                                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 bg-slate-50/80">
                                    <div>
                                        <h2 className="text-sm font-semibold text-slate-900">
                                            Grelha semanal
                                        </h2>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            {selectionLabel} · Turno {turno}
                                            {grelha ? ` · ${grelha.estado}` : ''}
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="h-2 w-2 rounded-sm bg-sky-200 border border-sky-300" />
                                            Aula
                                        </span>
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="h-2 w-2 rounded-sm bg-amber-100 border border-amber-300" />
                                            Trancada
                                        </span>
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="h-2 w-2 rounded-sm border border-dashed border-slate-300" />
                                            Vazia
                                        </span>
                                    </div>
                                </div>
                                <div className="p-1.5 md:p-2 overflow-x-auto overscroll-x-contain -mx-0">
                                    <table className="min-w-[640px] w-full text-sm border-collapse">
                                        <thead>
                                            <tr>
                                                <th className="sticky left-0 z-20 bg-slate-100 border border-slate-200 px-2 py-1.5 text-left text-[10px] uppercase tracking-wide text-slate-500 font-semibold w-[72px]">
                                                    Tempo
                                                </th>
                                                {diasActivos.map((d) => (
                                                    <th
                                                        key={d}
                                                        className="bg-slate-100 border border-slate-200 px-1.5 py-1.5 text-[10px] uppercase tracking-wide text-slate-600 font-semibold whitespace-nowrap"
                                                    >
                                                        {labelDiaLectivo(d)}
                                                    </th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {blocos.map((b) => (
                                                <tr key={b.indice_bloco} className="group/row">
                                                    <td className="sticky left-0 z-10 bg-slate-50/95 group-hover/row:bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 whitespace-nowrap tabular-nums leading-tight">
                                                        {b.hora_inicio}–{b.hora_fim}
                                                    </td>
                                                    {diasActivos.map((dia) => {
                                                        const s = slotAt(dia, b.indice_bloco)
                                                        const nome =
                                                            s?.disciplinas?.nome ||
                                                            s?.he_pacote_itens?.nome ||
                                                            null
                                                        const locked = Boolean(s?.trancado)
                                                        const tone = locked
                                                            ? 'bg-amber-50 border-l-amber-500'
                                                            : toneForId(
                                                                  s?.disciplina_id || s?.pacote_item_id
                                                              )
                                                        const profParts = (
                                                            s?.professores?.nome_completo || ''
                                                        )
                                                            .replace(/^Prof\.?\s*/i, '')
                                                            .split(/\s+/)
                                                            .filter(Boolean)
                                                        const profLabel =
                                                            profParts.length <= 2
                                                                ? profParts.join(' ')
                                                                : `${profParts[0]} ${profParts[profParts.length - 1]}`
                                                        return (
                                                            <td
                                                                key={`${dia}-${b.indice_bloco}`}
                                                                className="border border-slate-200 p-0 align-middle min-w-[108px] h-8"
                                                            >
                                                                {s ? (
                                                                    <div
                                                                        className={`group/cell relative h-8 border-l-[3px] px-1.5 flex items-center ${tone}`}
                                                                        title={`${nome || ''}${profLabel ? ` — ${profLabel}` : ''}`}
                                                                    >
                                                                        <div className="min-w-0 flex-1 leading-tight">
                                                                            <p className="font-semibold text-slate-800 text-[10px] truncate">
                                                                                {nome}
                                                                                {locked ? (
                                                                                    <span className="ml-1 text-amber-600">
                                                                                        ·T
                                                                                    </span>
                                                                                ) : null}
                                                                            </p>
                                                                            <p className="text-[9px] text-slate-500 truncate">
                                                                                {profLabel}
                                                                            </p>
                                                                        </div>
                                                                        <div className="absolute inset-0 bg-slate-900/0 group-hover/cell:bg-slate-900/[0.03] transition-colors" />
                                                                        <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 pr-0.5 opacity-0 group-hover/cell:opacity-100 focus-within:opacity-100 transition-opacity bg-gradient-to-l from-white via-white/90 to-transparent pl-3">
                                                                            {!locked && (
                                                                                <button
                                                                                    type="button"
                                                                                    title="Editar"
                                                                                    className="text-[9px] font-semibold px-1 h-5 rounded bg-white text-slate-700 border border-slate-200"
                                                                                    onClick={() => openEditSlot(s)}
                                                                                >
                                                                                    Editar
                                                                                </button>
                                                                            )}
                                                                            <button
                                                                                type="button"
                                                                                title={
                                                                                    locked
                                                                                        ? 'Destrancar'
                                                                                        : 'Trancar'
                                                                                }
                                                                                className="text-[9px] font-semibold px-1 h-5 rounded bg-white text-amber-700 border border-amber-200"
                                                                                onClick={() =>
                                                                                    void handleToggleTrancar(
                                                                                        s
                                                                                    )
                                                                                }
                                                                            >
                                                                                {locked ? 'Abrir' : 'Fixar'}
                                                                            </button>
                                                                            {!locked && (
                                                                                <button
                                                                                    type="button"
                                                                                    title="Limpar"
                                                                                    className="text-[9px] font-semibold px-1 h-5 rounded bg-white text-red-600 border border-red-200"
                                                                                    onClick={() =>
                                                                                        void handleClearSlot(
                                                                                            s
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    ×
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        className="w-full h-8 text-slate-300 text-xs hover:text-sky-600 hover:bg-sky-50/60 transition-colors"
                                                                        onClick={() =>
                                                                            openFillCell({
                                                                                dia,
                                                                                indice_bloco:
                                                                                    b.indice_bloco,
                                                                                hora_inicio:
                                                                                    b.hora_inicio,
                                                                                hora_fim: b.hora_fim,
                                                                            })
                                                                        }
                                                                    >
                                                                        +
                                                                    </button>
                                                                )}
                                                            </td>
                                                        )
                                                    })}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                    {slots.length === 0 && (
                                        <div className="text-center py-10 px-4">
                                            <p className="text-sm font-medium text-slate-800">
                                                Grelha ainda vazia
                                            </p>
                                            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                                                Use «Gerar horário» para distribuir as disciplinas, ou
                                                preencha célula a célula.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </>
            )}

            <ConfirmModal
                isOpen={showPublishConfirm}
                onClose={() => !busy && setShowPublishConfirm(false)}
                onConfirm={() => void handlePublicar()}
                title={
                    grelha?.estado === 'PUBLICADO'
                        ? 'Despublicar horário?'
                        : 'Publicar horário?'
                }
                message={
                    grelha?.estado === 'PUBLICADO'
                        ? `O horário de ${selectionLabel} (turno ${turno}) volta a rascunho e deixa de estar visível para os docentes.`
                        : docentesAfectadosCount === 0
                          ? `O horário de ${selectionLabel} (turno ${turno}) ficará visível para os docentes. Não há docentes com tempos atribuídos para notificar.`
                          : docentesAfectadosCount === 1
                            ? `O horário de ${selectionLabel} (turno ${turno}) ficará visível. 1 docente afectado será notificado na app e por push.`
                            : `O horário de ${selectionLabel} (turno ${turno}) ficará visível. ${docentesAfectadosCount} docentes afectados serão notificados na app e por push.`
                }
                confirmText={grelha?.estado === 'PUBLICADO' ? 'Despublicar' : 'Publicar'}
                cancelText="Cancelar"
                variant={grelha?.estado === 'PUBLICADO' ? 'warning' : 'info'}
                loading={busy}
            />

            <FormModal
                isOpen={showGerarModal}
                onClose={() => !busy && setShowGerarModal(false)}
                title={slots.length > 0 ? 'Regenerar horário' : 'Gerar horário automático'}
                subtitle={
                    slots.length > 0
                        ? 'Substitui células não trancadas. Docentes sem choques; no máximo 2 tempos da mesma disciplina por dia, seguidos.'
                        : 'Sem choques de docentes; no máximo 2 tempos da mesma disciplina por dia e, se repetirem, ficam seguidos.'
                }
                size="sm"
                accent="amber"
                busy={busy}
                icon={
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                    </svg>
                }
            >
                <div className="px-5 py-4 space-y-3">
                    <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2.5">
                        <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={optAleatorio}
                            onChange={(e) => setOptAleatorio(e.target.checked)}
                        />
                        <span>
                            <span className="font-medium text-slate-900">Reorganização aleatória</span>
                            <span className="block text-xs text-slate-500 mt-0.5">
                                Embaralha disciplinas pelos dias e células livres a cada geração.
                            </span>
                        </span>
                    </label>
                    <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2.5">
                        <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={optNormativos}
                            onChange={(e) => setOptNormativos(e.target.checked)}
                        />
                        <span>
                            <span className="font-medium text-slate-900">
                                Normativos MED / Regime Jurídico
                            </span>
                            <span className="block text-xs text-slate-500 mt-0.5">
                                Primeiros tempos para cognitivas; práticas mais tarde; espaçar
                                complexas/práticas (sem tempos seguidos); tempos duplos LP/MAT/EVP
                                no máx. 1×/semana.
                            </span>
                        </span>
                    </label>
                    {slots.some((s) => s.trancado) && (
                        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                            {slots.filter((s) => s.trancado).length} célula(s) trancada(s) serão
                            preservadas.
                        </p>
                    )}
                    <div className="flex gap-2 pt-1">
                        <button
                            type="button"
                            className="btn-secondary flex-1 min-h-[44px]"
                            disabled={busy}
                            onClick={() => setShowGerarModal(false)}
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            className="btn-primary flex-1 min-h-[44px]"
                            disabled={busy}
                            onClick={() => void handleGerar()}
                        >
                            {busy
                                ? 'A gerar…'
                                : slots.length > 0
                                  ? 'Regenerar agora'
                                  : 'Gerar agora'}
                        </button>
                    </div>
                </div>
            </FormModal>

            <FormModal
                isOpen={Boolean(editingSlot)}
                onClose={() => !busy && closeEditSlot()}
                title="Editar célula"
                subtitle={
                    editingSlot
                        ? `${labelDiaLectivo(editingSlot.dia_semana)} · ${editingSlot.hora_inicio.slice(0, 5)}–${editingSlot.hora_fim.slice(0, 5)}`
                        : undefined
                }
                size="md"
                accent="indigo"
                busy={busy}
            >
                <div className="px-5 py-4 space-y-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                            Célula seleccionada
                        </p>
                        <p className="text-sm font-semibold text-slate-900 mt-0.5">
                            {selectionLabel} · Turno {turno}
                        </p>
                    </div>
                    {manualRegraFeedback ? (
                        <RegraHorarioAlerta
                            feedback={manualRegraFeedback}
                            onDismiss={() => setManualRegraFeedback(null)}
                        />
                    ) : (
                        <RegraHorarioLembrete />
                    )}
                    <SelectField
                        label={ambito === 'MED' ? 'Disciplina' : 'Unidade curricular'}
                        value={editDiscId}
                        onChange={(e) => {
                            setManualRegraFeedback(null)
                            setEditDiscId(e.target.value)
                            const d = discRows.find((x) => x.id === e.target.value)
                            if (d?.professorId) setEditProfId(d.professorId)
                        }}
                    >
                        {discRows.map((d) => (
                            <option key={d.id} value={d.id}>
                                {d.nome} ({d.cargaSemanal}h)
                            </option>
                        ))}
                    </SelectField>
                    <SelectField
                        label="Professor"
                        value={editProfId}
                        onChange={(e) => {
                            setManualRegraFeedback(null)
                            setEditProfId(e.target.value)
                        }}
                    >
                        {professores.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.nome_completo}
                            </option>
                        ))}
                    </SelectField>
                    <div className="flex gap-2 pt-2">
                        <button
                            type="button"
                            className="btn-secondary flex-1 min-h-[44px]"
                            disabled={busy}
                            onClick={closeEditSlot}
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            className="btn-primary flex-1 min-h-[44px]"
                            disabled={busy || !editDiscId || !editProfId}
                            onClick={() => void handleSaveEditSlot()}
                        >
                            {busy ? 'A guardar…' : 'Guardar'}
                        </button>
                    </div>
                </div>
            </FormModal>

            <FormModal
                isOpen={Boolean(fillCell)}
                onClose={() => {
                    if (busy) return
                    setFillCell(null)
                    setManualRegraFeedback(null)
                }}
                title="Preencher célula"
                subtitle={
                    fillCell
                        ? `${labelDiaLectivo(fillCell.dia)} · ${fillCell.hora_inicio}–${fillCell.hora_fim}`
                        : undefined
                }
                size="md"
                accent="blue"
                busy={busy}
            >
                <div className="px-5 py-4 space-y-3">
                    {manualRegraFeedback ? (
                        <RegraHorarioAlerta
                            feedback={manualRegraFeedback}
                            onDismiss={() => setManualRegraFeedback(null)}
                        />
                    ) : (
                        <RegraHorarioLembrete />
                    )}
                    <SelectField
                        label={ambito === 'MED' ? 'Disciplina' : 'Unidade curricular'}
                        value={fillDiscId}
                        onChange={(e) => {
                            setManualRegraFeedback(null)
                            setFillDiscId(e.target.value)
                            const d = discRows.find((x) => x.id === e.target.value)
                            if (d?.professorId) setFillProfId(d.professorId)
                        }}
                    >
                        {discRows.map((d) => (
                            <option key={d.id} value={d.id}>
                                {d.nome} ({d.cargaSemanal}h)
                            </option>
                        ))}
                    </SelectField>
                    <SelectField
                        label="Professor"
                        value={fillProfId}
                        onChange={(e) => {
                            setManualRegraFeedback(null)
                            setFillProfId(e.target.value)
                        }}
                    >
                        {professores.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.nome_completo}
                            </option>
                        ))}
                    </SelectField>
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input
                            type="checkbox"
                            checked={fillTrancar}
                            onChange={(e) => setFillTrancar(e.target.checked)}
                        />
                        Trancar célula após preencher
                    </label>
                    <div className="flex gap-2 pt-2">
                        <button
                            type="button"
                            className="btn-secondary flex-1 min-h-[44px]"
                            disabled={busy}
                            onClick={() => {
                                setFillCell(null)
                                setManualRegraFeedback(null)
                            }}
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            className="btn-primary flex-1 min-h-[44px]"
                            disabled={busy || !fillDiscId || !fillProfId}
                            onClick={() => void handleFillCell()}
                        >
                            Guardar
                        </button>
                    </div>
                </div>
            </FormModal>

            <FormModal
                isOpen={showLoteModal}
                onClose={() => !busy && setShowLoteModal(false)}
                title="Exportar / imprimir em lote"
                subtitle={
                    !isHigherEd
                        ? 'PDF com o horário de cada turma (uma página por grelha).'
                        : 'PDF com os horários desta instituição (uma página por grelha).'
                }
                size="md"
                accent="slate"
                busy={busy}
            >
                <div className="px-5 py-4 space-y-4">
                    {!isHigherEd ? (
                        <p className="text-sm text-slate-600 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
                            Serão incluídas as grelhas de <span className="font-medium text-slate-800">turmas</span> do Ensino Geral.
                        </p>
                    ) : (
                        <fieldset className="space-y-2">
                            <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                Incluir
                            </legend>
                            <label className="flex items-start gap-2 text-sm text-slate-700">
                                <input
                                    type="radio"
                                    className="mt-1"
                                    name="lote-escopo"
                                    checked={loteEscopoHe === 'pacotes'}
                                    onChange={() => setLoteEscopoHe('pacotes')}
                                />
                                <span>Pacotes / cursos</span>
                            </label>
                            <label className="flex items-start gap-2 text-sm text-slate-700">
                                <input
                                    type="radio"
                                    className="mt-1"
                                    name="lote-escopo"
                                    checked={loteEscopoHe === 'turmas'}
                                    onChange={() => setLoteEscopoHe('turmas')}
                                />
                                <span>Turmas</span>
                            </label>
                            <label className="flex items-start gap-2 text-sm text-slate-700">
                                <input
                                    type="radio"
                                    className="mt-1"
                                    name="lote-escopo"
                                    checked={loteEscopoHe === 'todos'}
                                    onChange={() => setLoteEscopoHe('todos')}
                                />
                                <span>Turmas e pacotes desta instituição</span>
                            </label>
                        </fieldset>
                    )}

                    <label className="flex items-start gap-2 text-sm text-slate-700">
                        <input
                            type="checkbox"
                            className="mt-1"
                            checked={loteApenasPublicados}
                            onChange={(e) => setLoteApenasPublicados(e.target.checked)}
                        />
                        <span>
                            Só horários publicados
                            <span className="block text-xs text-slate-500 mt-0.5">
                                Recomendado para afixação na vitrina.
                            </span>
                        </span>
                    </label>

                    <fieldset className="space-y-2">
                        <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Acção
                        </legend>
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                            <input
                                type="radio"
                                name="lote-modo"
                                checked={loteModo === 'exportar'}
                                onChange={() => setLoteModo('exportar')}
                            />
                            Exportar PDF (descarregar)
                        </label>
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                            <input
                                type="radio"
                                name="lote-modo"
                                checked={loteModo === 'imprimir'}
                                onChange={() => setLoteModo('imprimir')}
                            />
                            Imprimir (abre o diálogo de impressão)
                        </label>
                    </fieldset>

                    <div className="flex gap-2 pt-1">
                        <button
                            type="button"
                            className="btn-secondary flex-1 h-9 text-sm"
                            disabled={busy}
                            onClick={() => setShowLoteModal(false)}
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            className="btn-primary flex-1 h-9 text-sm"
                            disabled={busy}
                            onClick={() => void exportLote()}
                        >
                            {busy
                                ? 'A preparar…'
                                : loteModo === 'imprimir'
                                  ? 'Imprimir lote'
                                  : 'Exportar lote'}
                        </button>
                    </div>
                </div>
            </FormModal>
        </div>
    )
}

export default HorariosPage
