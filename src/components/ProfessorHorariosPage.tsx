import React, { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import {
    getOrCreateHorarioConfig,
    listHorariosPublicadosProfessor,
    type ProfessorHorarioPublicado,
} from '../api/horarios'
import type { DiaLectivo, HorarioEscolaConfig, HorarioSlot, Turno } from '../types'
import { expandirBlocosTurno, labelDiaLectivo } from '../utils/horarioGenerator'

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

function ambitoLabel(item: ProfessorHorarioPublicado): string {
    if (item.grelha.ambito === 'MED') {
        return item.grelha.turmas?.nome || 'Turma'
    }
    return item.grelha.he_pacotes?.nome || 'Pacote / curso'
}

function disciplinaLabel(slot: HorarioSlot): string {
    return slot.disciplinas?.nome || slot.he_pacote_itens?.nome || '—'
}

function disciplinaCodigo(slot: HorarioSlot): string | null {
    return slot.disciplinas?.codigo_disciplina || slot.he_pacote_itens?.codigo_uc || null
}

function firstName(full?: string | null): string {
    if (!full) return ''
    const parts = full
        .trim()
        .split(/\s+/)
        .filter((p) => !/^(prof\.?|dr\.?|dra\.?|eng\.?|sr\.?|sra\.?)$/i.test(p))
    return parts[0] || full.trim().split(/\s+/)[0] || ''
}

function todayDiaLectivo(): DiaLectivo | null {
    const js = new Date().getDay()
    if (js >= 1 && js <= 6) return js as DiaLectivo
    return null
}

export const ProfessorHorariosPage: React.FC = () => {
    const { professorProfile } = useAuth()
    const escolaId = professorProfile?.escola_id || ''
    const professorId = professorProfile?.id || ''
    const nome = professorProfile?.nome_completo || ''

    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [items, setItems] = useState<ProfessorHorarioPublicado[]>([])
    const [selectedGrelhaId, setSelectedGrelhaId] = useState<string>('')
    const [config, setConfig] = useState<HorarioEscolaConfig | null>(null)

    useEffect(() => {
        if (!escolaId || !professorId) {
            setLoading(false)
            return
        }
        let cancelled = false
        ;(async () => {
            setLoading(true)
            setError(null)
            try {
                const [data, cfg] = await Promise.all([
                    listHorariosPublicadosProfessor(escolaId, professorId),
                    getOrCreateHorarioConfig(escolaId).catch(() => null),
                ])
                if (cancelled) return
                setItems(data)
                setConfig(cfg)
                setSelectedGrelhaId(data[0]?.grelha.id || '')
            } catch (e) {
                if (!cancelled) {
                    setError(e instanceof Error ? e.message : 'Erro ao carregar horários')
                }
            } finally {
                if (!cancelled) setLoading(false)
            }
        })()
        return () => {
            cancelled = true
        }
    }, [escolaId, professorId])

    const selected = useMemo(
        () => items.find((i) => i.grelha.id === selectedGrelhaId) || null,
        [items, selectedGrelhaId]
    )

    const timeline = useMemo(() => {
        const slots = selected?.slots || []
        return [...slots].sort((a, b) => {
            if (a.dia_semana !== b.dia_semana) return a.dia_semana - b.dia_semana
            return a.indice_bloco - b.indice_bloco || a.hora_inicio.localeCompare(b.hora_inicio)
        })
    }, [selected])

    const turno = (selected?.grelha.turno || 'manhã') as Turno

    const diasActivos = useMemo((): DiaLectivo[] => {
        const fromConfig = (config?.dias_lectivos || []).filter(
            (d): d is DiaLectivo => d >= 1 && d <= 6
        )
        if (fromConfig.length > 0) return [...fromConfig].sort((a, b) => a - b)
        const fromSlots = [...new Set(timeline.map((s) => s.dia_semana))].sort(
            (a, b) => a - b
        ) as DiaLectivo[]
        return fromSlots.length > 0 ? fromSlots : ([1, 2, 3, 4, 5] as DiaLectivo[])
    }, [config, timeline])

    const blocos = useMemo(() => {
        if (config) {
            try {
                return expandirBlocosTurno(config, turno)
            } catch {
                /* fallback abaixo */
            }
        }
        const map = new Map<
            number,
            { indice_bloco: number; hora_inicio: string; hora_fim: string }
        >()
        for (const s of timeline) {
            if (!map.has(s.indice_bloco)) {
                map.set(s.indice_bloco, {
                    indice_bloco: s.indice_bloco,
                    hora_inicio: s.hora_inicio.slice(0, 5),
                    hora_fim: s.hora_fim.slice(0, 5),
                })
            }
        }
        return [...map.values()].sort((a, b) => a.indice_bloco - b.indice_bloco)
    }, [config, turno, timeline])

    const slotAt = useMemo(() => {
        const map = new Map<string, HorarioSlot>()
        for (const s of timeline) {
            map.set(`${s.dia_semana}|${s.indice_bloco}`, s)
        }
        return (dia: DiaLectivo, indice: number) => map.get(`${dia}|${indice}`) || null
    }, [timeline])

    const disciplinasUnicas = useMemo(() => {
        const seen = new Map<string, { id: string; nome: string; codigo: string | null }>()
        for (const slot of timeline) {
            const id = slot.disciplina_id || slot.pacote_item_id || slot.id
            if (!seen.has(id)) {
                seen.set(id, {
                    id,
                    nome: disciplinaLabel(slot),
                    codigo: disciplinaCodigo(slot),
                })
            }
        }
        return [...seen.values()]
    }, [timeline])

    const hoje = todayDiaLectivo()
    const temposHoje = hoje ? timeline.filter((s) => s.dia_semana === hoje).length : 0

    if (!professorProfile) {
        return (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <p className="text-slate-600">Perfil de professor não encontrado.</p>
            </div>
        )
    }

    if (loading) {
        return (
            <div className="space-y-4 animate-pulse">
                <div className="h-28 rounded-2xl bg-slate-100 border border-slate-200/60" />
                <div className="h-72 rounded-2xl bg-slate-100 border border-slate-200/60" />
            </div>
        )
    }

    return (
        <div className="space-y-5 pb-8">
            <section className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_var(--tw-gradient-stops))] from-emerald-50 via-white to-sky-50/50 pointer-events-none" />
                <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-emerald-100/40 blur-2xl pointer-events-none" />
                <div className="relative p-5 sm:p-6">
                    <div className="flex items-start gap-3.5 min-w-0">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white shadow-lg shadow-emerald-500/25">
                            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={1.8}
                                    d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                                />
                            </svg>
                        </div>
                        <div className="min-w-0">
                            <p className="text-xs font-medium uppercase tracking-wide text-emerald-700/80">
                                {firstName(nome) ? `Olá, ${firstName(nome)}` : 'Docente'}
                            </p>
                            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-0.5">
                                O meu horário
                            </h1>
                            <p className="text-sm text-slate-500 mt-1 max-w-xl">
                                Grelha semanal com os tempos lectivos publicados em que lecciona.
                            </p>
                            {timeline.length > 0 && (
                                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/90 border border-slate-200 px-2.5 py-1 text-slate-600">
                                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                        {timeline.length} tempo{timeline.length === 1 ? '' : 's'} esta
                                        semana
                                    </span>
                                    {hoje && temposHoje > 0 && (
                                        <span className="inline-flex items-center rounded-lg bg-sky-50 border border-sky-200 px-2.5 py-1 text-sky-800 font-medium">
                                            Hoje · {temposHoje} tempo{temposHoje === 1 ? '' : 's'}
                                        </span>
                                    )}
                                    <span className="inline-flex items-center rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-emerald-700 font-medium">
                                        Publicado
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 text-red-700 px-4 py-3 text-sm">
                    {error}
                </div>
            )}

            {items.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/80 px-6 py-14 text-center">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-slate-200 text-slate-400">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={1.6}
                                d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                            />
                        </svg>
                    </div>
                    <p className="text-sm font-medium text-slate-800">
                        Ainda não há horários publicados para si
                    </p>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                        Quando a direcção publicar a grelha semanal, os seus tempos aparecem aqui
                        automaticamente.
                    </p>
                </div>
            ) : (
                <>
                    <div className="flex flex-wrap gap-2">
                        {items.map((item) => {
                            const active = item.grelha.id === selectedGrelhaId
                            return (
                                <button
                                    key={item.grelha.id}
                                    type="button"
                                    onClick={() => setSelectedGrelhaId(item.grelha.id)}
                                    className={`min-h-[44px] rounded-xl px-3.5 py-2 text-sm border transition-all ${
                                        active
                                            ? 'bg-slate-900 text-white border-slate-900 shadow-md shadow-slate-900/15'
                                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400 hover:shadow-sm'
                                    }`}
                                >
                                    <span className="font-medium">{ambitoLabel(item)}</span>
                                    <span className={active ? 'text-slate-300' : 'text-slate-400'}>
                                        {' '}
                                        · {item.grelha.turno} · {item.slots.length} tempos
                                    </span>
                                </button>
                            )
                        })}
                    </div>

                    {selected && blocos.length > 0 && (
                        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
                            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 bg-slate-50/80">
                                <div>
                                    <h2 className="text-sm font-semibold text-slate-900">
                                        Grelha semanal
                                    </h2>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {ambitoLabel(selected)} · Turno {selected.grelha.turno} ·{' '}
                                        {selected.grelha.ano_lectivo} · {selected.grelha.periodo}.º
                                        período · PUBLICADO
                                    </p>
                                </div>
                                <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="h-2 w-2 rounded-sm bg-sky-200 border border-sky-300" />
                                        Meu tempo
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="h-2 w-2 rounded-sm border border-dashed border-slate-300" />
                                        Livre
                                    </span>
                                    <span className="inline-flex items-center rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold px-2.5 py-0.5 border border-emerald-200">
                                        {timeline.length} tempo{timeline.length === 1 ? '' : 's'}
                                    </span>
                                </div>
                            </div>

                            {disciplinasUnicas.length > 0 && (
                                <div className="px-4 py-2 border-b border-slate-100 flex flex-wrap gap-2 bg-white">
                                    {disciplinasUnicas.map((d) => (
                                        <span
                                            key={d.id}
                                            className="inline-flex items-center gap-1.5 text-[11px] text-slate-600"
                                        >
                                            <span
                                                className={`h-2 w-2 rounded-sm ${dotForId(d.id)}`}
                                            />
                                            {d.codigo || d.nome}
                                        </span>
                                    ))}
                                </div>
                            )}

                            <div className="p-1.5 sm:p-2 overflow-x-auto">
                                <table className="min-w-full text-sm border-collapse">
                                    <thead>
                                        <tr>
                                            <th className="sticky left-0 z-20 bg-slate-100 border border-slate-200 px-2 py-1.5 text-left text-[10px] uppercase tracking-wide text-slate-500 font-semibold w-[72px]">
                                                Tempo
                                            </th>
                                            {diasActivos.map((d) => {
                                                const isToday = hoje === d
                                                return (
                                                    <th
                                                        key={d}
                                                        className={`border border-slate-200 px-1.5 py-1.5 text-[10px] uppercase tracking-wide font-semibold whitespace-nowrap ${
                                                            isToday
                                                                ? 'bg-sky-100 text-sky-800'
                                                                : 'bg-slate-100 text-slate-600'
                                                        }`}
                                                    >
                                                        {labelDiaLectivo(d)}
                                                        {isToday ? (
                                                            <span className="block text-[9px] font-bold normal-case tracking-normal text-sky-600">
                                                                Hoje
                                                            </span>
                                                        ) : null}
                                                    </th>
                                                )
                                            })}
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
                                                    const isToday = hoje === dia
                                                    if (!s) {
                                                        return (
                                                            <td
                                                                key={`${dia}-${b.indice_bloco}`}
                                                                className={`border border-slate-200 p-0 align-middle min-w-[108px] h-8 ${
                                                                    isToday ? 'bg-sky-50/40' : ''
                                                                }`}
                                                            >
                                                                <div className="h-8 border border-dashed border-transparent" />
                                                            </td>
                                                        )
                                                    }
                                                    const nome = disciplinaLabel(s)
                                                    const codigo = disciplinaCodigo(s)
                                                    const tone = toneForId(
                                                        s.disciplina_id || s.pacote_item_id
                                                    )
                                                    return (
                                                        <td
                                                            key={`${dia}-${b.indice_bloco}`}
                                                            className={`border border-slate-200 p-0 align-middle min-w-[108px] h-8 ${
                                                                isToday ? 'bg-sky-50/30' : ''
                                                            }`}
                                                        >
                                                            <div
                                                                className={`h-8 border-l-[3px] px-1.5 flex items-center ${tone}`}
                                                                title={`${nome}${codigo ? ` (${codigo})` : ''} · ${b.hora_inicio}–${b.hora_fim}`}
                                                            >
                                                                <div className="min-w-0 flex-1 leading-tight">
                                                                    <p className="font-semibold text-slate-800 text-[10px] truncate">
                                                                        {nome}
                                                                    </p>
                                                                    <p className="text-[9px] text-slate-500 truncate">
                                                                        {codigo ||
                                                                            `${b.hora_inicio}–${b.hora_fim}`}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                        </td>
                                                    )
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    )
}
