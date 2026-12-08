import { supabase } from '../lib/supabaseClient'
import type {
    DiaLectivo,
    HorarioEscolaConfig,
    HorarioGrelha,
    HorarioGrelhaEstado,
    HorarioSlot,
    Turno,
} from '../types'
import type { HorarioSlotGerado, HorarioSlotOcupado } from '../utils/horarioGenerator'

const DEFAULT_CONFIG = {
    dias_lectivos: [1, 2, 3, 4, 5] as DiaLectivo[],
    duracao_bloco_minutos: 45 as const,
    intervalo_minutos: 5,
    inicio_manha: '07:30',
    fim_manha: '12:30',
    inicio_tarde: '13:00',
    fim_tarde: '17:30',
    inicio_noite: '18:00',
    fim_noite: '21:30',
}

export async function getOrCreateHorarioConfig(escolaId: string): Promise<HorarioEscolaConfig> {
    const { data, error } = await supabase
        .from('horario_escola_config')
        .select('*')
        .eq('escola_id', escolaId)
        .maybeSingle()
    if (error) throw error
    if (data) return normalizeConfig(data as Record<string, unknown>)

    const { data: created, error: createError } = await supabase
        .from('horario_escola_config')
        .upsert(
            { escola_id: escolaId, ...DEFAULT_CONFIG },
            { onConflict: 'escola_id', ignoreDuplicates: false }
        )
        .select('*')
        .maybeSingle()

    if (createError) {
        // Corrida / cache: tentar ler de novo
        const { data: again, error: againErr } = await supabase
            .from('horario_escola_config')
            .select('*')
            .eq('escola_id', escolaId)
            .maybeSingle()
        if (againErr) throw createError
        if (again) return normalizeConfig(again as Record<string, unknown>)
        throw createError
    }
    if (created) return normalizeConfig(created as Record<string, unknown>)

    const { data: fallback, error: fallbackErr } = await supabase
        .from('horario_escola_config')
        .select('*')
        .eq('escola_id', escolaId)
        .single()
    if (fallbackErr) throw fallbackErr
    return normalizeConfig(fallback as Record<string, unknown>)
}

function normalizeConfig(row: Record<string, unknown>): HorarioEscolaConfig {
    const dias = Array.isArray(row.dias_lectivos)
        ? (row.dias_lectivos as number[]).map((d) => Number(d) as DiaLectivo)
        : DEFAULT_CONFIG.dias_lectivos
    return {
        id: String(row.id),
        escola_id: String(row.escola_id),
        dias_lectivos: dias,
        duracao_bloco_minutos: (Number(row.duracao_bloco_minutos) === 50 ? 50 : 45) as 45 | 50,
        intervalo_minutos: Number(row.intervalo_minutos ?? 5),
        inicio_manha: String(row.inicio_manha).slice(0, 5),
        fim_manha: String(row.fim_manha).slice(0, 5),
        inicio_tarde: String(row.inicio_tarde).slice(0, 5),
        fim_tarde: String(row.fim_tarde).slice(0, 5),
        inicio_noite: String(row.inicio_noite).slice(0, 5),
        fim_noite: String(row.fim_noite).slice(0, 5),
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
    }
}

export async function updateHorarioConfig(
    escolaId: string,
    patch: Partial<
        Pick<
            HorarioEscolaConfig,
            | 'dias_lectivos'
            | 'duracao_bloco_minutos'
            | 'intervalo_minutos'
            | 'inicio_manha'
            | 'fim_manha'
            | 'inicio_tarde'
            | 'fim_tarde'
            | 'inicio_noite'
            | 'fim_noite'
        >
    >
): Promise<HorarioEscolaConfig> {
    await getOrCreateHorarioConfig(escolaId)
    const { data, error } = await supabase
        .from('horario_escola_config')
        .update(patch)
        .eq('escola_id', escolaId)
        .select('*')
        .single()
    if (error) throw error
    return normalizeConfig(data)
}

export async function findHorarioGrelhaMed(input: {
    escolaId: string
    turmaId: string
    anoLectivo: string
    periodo: number
    turno: Turno
}): Promise<HorarioGrelha | null> {
    const { data, error } = await supabase
        .from('horario_grelhas')
        .select('*, turmas(id, nome, codigo_turma, turno)')
        .eq('escola_id', input.escolaId)
        .eq('ambito', 'MED')
        .eq('turma_id', input.turmaId)
        .eq('ano_lectivo', input.anoLectivo)
        .eq('periodo', input.periodo)
        .eq('turno', input.turno)
        .maybeSingle()
    if (error) throw error
    return data ? normalizeGrelha(data) : null
}

export async function findHorarioGrelhaHe(input: {
    escolaId: string
    pacoteId: string
    turno: Turno
}): Promise<HorarioGrelha | null> {
    const { data, error } = await supabase
        .from('horario_grelhas')
        .select('*, he_pacotes(id, nome, ano_lectivo, periodo)')
        .eq('escola_id', input.escolaId)
        .eq('ambito', 'HE')
        .eq('pacote_id', input.pacoteId)
        .eq('turno', input.turno)
        .maybeSingle()
    if (error) throw error
    return data ? normalizeGrelha(data) : null
}

function normalizeGrelha(row: Record<string, unknown>): HorarioGrelha {
    const ordem = Array.isArray(row.ordem_disciplinas)
        ? (row.ordem_disciplinas as string[])
        : typeof row.ordem_disciplinas === 'string'
          ? (JSON.parse(row.ordem_disciplinas) as string[])
          : []
    return {
        id: String(row.id),
        escola_id: String(row.escola_id),
        ano_lectivo: String(row.ano_lectivo),
        periodo: Number(row.periodo),
        ambito: row.ambito as HorarioGrelha['ambito'],
        turma_id: (row.turma_id as string) || null,
        pacote_id: (row.pacote_id as string) || null,
        turno: row.turno as Turno,
        estado: row.estado as HorarioGrelhaEstado,
        ordem_disciplinas: ordem,
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
        turmas: (row.turmas as HorarioGrelha['turmas']) || null,
        he_pacotes: (row.he_pacotes as HorarioGrelha['he_pacotes']) || null,
    }
}

export async function upsertHorarioGrelhaMed(input: {
    escolaId: string
    turmaId: string
    anoLectivo: string
    periodo: number
    turno: Turno
    ordemDisciplinas?: string[]
}): Promise<HorarioGrelha> {
    const existing = await findHorarioGrelhaMed({
        escolaId: input.escolaId,
        turmaId: input.turmaId,
        anoLectivo: input.anoLectivo,
        periodo: input.periodo,
        turno: input.turno,
    })
    if (existing) {
        if (input.ordemDisciplinas) {
            return updateGrelhaOrdem(existing.id, input.ordemDisciplinas)
        }
        return existing
    }
    const { data, error } = await supabase
        .from('horario_grelhas')
        .insert({
            escola_id: input.escolaId,
            ano_lectivo: input.anoLectivo,
            periodo: input.periodo,
            ambito: 'MED',
            turma_id: input.turmaId,
            pacote_id: null,
            turno: input.turno,
            estado: 'RASCUNHO',
            ordem_disciplinas: input.ordemDisciplinas || [],
        })
        .select('*, turmas(id, nome, codigo_turma, turno)')
        .single()
    if (error) throw error
    return normalizeGrelha(data)
}

export async function upsertHorarioGrelhaHe(input: {
    escolaId: string
    pacoteId: string
    anoLectivo: string
    periodo: number
    turno: Turno
    ordemDisciplinas?: string[]
}): Promise<HorarioGrelha> {
    const existing = await findHorarioGrelhaHe({
        escolaId: input.escolaId,
        pacoteId: input.pacoteId,
        turno: input.turno,
    })
    if (existing) {
        if (input.ordemDisciplinas) {
            return updateGrelhaOrdem(existing.id, input.ordemDisciplinas)
        }
        return existing
    }
    const { data, error } = await supabase
        .from('horario_grelhas')
        .insert({
            escola_id: input.escolaId,
            ano_lectivo: input.anoLectivo,
            periodo: input.periodo,
            ambito: 'HE',
            turma_id: null,
            pacote_id: input.pacoteId,
            turno: input.turno,
            estado: 'RASCUNHO',
            ordem_disciplinas: input.ordemDisciplinas || [],
        })
        .select('*, he_pacotes(id, nome, ano_lectivo, periodo)')
        .single()
    if (error) throw error
    return normalizeGrelha(data)
}

export async function updateGrelhaOrdem(
    grelhaId: string,
    ordemDisciplinas: string[]
): Promise<HorarioGrelha> {
    const { data, error } = await supabase
        .from('horario_grelhas')
        .update({ ordem_disciplinas: ordemDisciplinas })
        .eq('id', grelhaId)
        .select('*')
        .single()
    if (error) throw error
    return normalizeGrelha(data)
}

export async function setGrelhaEstado(
    grelhaId: string,
    estado: HorarioGrelhaEstado
): Promise<HorarioGrelha> {
    const { data, error } = await supabase
        .from('horario_grelhas')
        .update({ estado })
        .eq('id', grelhaId)
        .select('*')
        .single()
    if (error) throw error
    return normalizeGrelha(data)
}

export async function listHorarioSlots(grelhaId: string): Promise<HorarioSlot[]> {
    const { data, error } = await supabase
        .from('horario_slots')
        .select(
            '*, disciplinas(id, nome, codigo_disciplina), he_pacote_itens(id, nome, codigo_uc), professores(id, nome_completo)'
        )
        .eq('grelha_id', grelhaId)
        .order('dia_semana')
        .order('indice_bloco')
    if (error) throw error
    return (data || []).map(normalizeSlot)
}

function normalizeSlot(row: Record<string, unknown>): HorarioSlot {
    return {
        id: String(row.id),
        grelha_id: String(row.grelha_id),
        dia_semana: Number(row.dia_semana) as DiaLectivo,
        indice_bloco: Number(row.indice_bloco),
        hora_inicio: String(row.hora_inicio).slice(0, 5),
        hora_fim: String(row.hora_fim).slice(0, 5),
        disciplina_id: (row.disciplina_id as string) || null,
        pacote_item_id: (row.pacote_item_id as string) || null,
        professor_id: String(row.professor_id),
        trancado: Boolean(row.trancado),
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
        disciplinas: (row.disciplinas as HorarioSlot['disciplinas']) || null,
        he_pacote_itens: (row.he_pacote_itens as HorarioSlot['he_pacote_itens']) || null,
        professores: (row.professores as HorarioSlot['professores']) || null,
    }
}

const SLOT_SELECT =
    '*, disciplinas(id, nome, codigo_disciplina), he_pacote_itens(id, nome, codigo_uc), professores(id, nome_completo)'

export async function replaceHorarioSlots(
    grelhaId: string,
    slots: HorarioSlotGerado[],
    options?: { preserveLocked?: boolean }
): Promise<HorarioSlot[]> {
    let delQuery = supabase.from('horario_slots').delete().eq('grelha_id', grelhaId)
    if (options?.preserveLocked) {
        delQuery = delQuery.eq('trancado', false)
    }
    const { error: delError } = await delQuery
    if (delError) throw delError

    if (slots.length === 0) {
        return listHorarioSlots(grelhaId)
    }

    const rows = slots.map((s) => ({
        grelha_id: grelhaId,
        dia_semana: s.dia_semana,
        indice_bloco: s.indice_bloco,
        hora_inicio: s.hora_inicio,
        hora_fim: s.hora_fim,
        disciplina_id: s.disciplina_id || null,
        pacote_item_id: s.pacote_item_id || null,
        professor_id: s.professor_id,
        trancado: false,
    }))

    const { error } = await supabase.from('horario_slots').insert(rows)
    if (error) throw error
    return listHorarioSlots(grelhaId)
}

export async function insertHorarioSlot(input: {
    grelha_id: string
    dia_semana: DiaLectivo
    indice_bloco: number
    hora_inicio: string
    hora_fim: string
    disciplina_id?: string | null
    pacote_item_id?: string | null
    professor_id: string
    trancado?: boolean
}): Promise<HorarioSlot> {
    const { data, error } = await supabase
        .from('horario_slots')
        .insert({
            grelha_id: input.grelha_id,
            dia_semana: input.dia_semana,
            indice_bloco: input.indice_bloco,
            hora_inicio: input.hora_inicio,
            hora_fim: input.hora_fim,
            disciplina_id: input.disciplina_id || null,
            pacote_item_id: input.pacote_item_id || null,
            professor_id: input.professor_id,
            trancado: Boolean(input.trancado),
        })
        .select(SLOT_SELECT)
        .single()
    if (error) throw error
    return normalizeSlot(data as Record<string, unknown>)
}

export async function updateHorarioSlot(
    slotId: string,
    patch: Partial<{
        disciplina_id: string | null
        pacote_item_id: string | null
        professor_id: string
        trancado: boolean
    }>
): Promise<HorarioSlot> {
    const { data, error } = await supabase
        .from('horario_slots')
        .update(patch)
        .eq('id', slotId)
        .select(SLOT_SELECT)
        .single()
    if (error) throw error
    return normalizeSlot(data as Record<string, unknown>)
}

export async function deleteHorarioSlot(slotId: string): Promise<void> {
    const { error } = await supabase.from('horario_slots').delete().eq('id', slotId)
    if (error) throw error
}

/** Slots de outras grelhas da escola (para detecção de conflitos de professor). */
export async function listProfessorSlotsEscola(
    escolaId: string,
    excludeGrelhaId?: string,
    opts?: { anoLectivo?: string; periodo?: number }
): Promise<HorarioSlotOcupado[]> {
    let query = supabase.from('horario_grelhas').select('id').eq('escola_id', escolaId)
    if (opts?.anoLectivo) query = query.eq('ano_lectivo', opts.anoLectivo)
    if (opts?.periodo != null) query = query.eq('periodo', opts.periodo)

    const { data: grelhas, error: gErr } = await query
    if (gErr) throw gErr
    const ids = (grelhas || [])
        .map((g) => g.id as string)
        .filter((id) => id !== excludeGrelhaId)
    if (ids.length === 0) return []

    const { data, error } = await supabase
        .from('horario_slots')
        .select('grelha_id, dia_semana, hora_inicio, hora_fim, professor_id')
        .in('grelha_id', ids)
    if (error) throw error
    return (data || []).map((r) => ({
        grelha_id: String(r.grelha_id),
        dia_semana: Number(r.dia_semana) as DiaLectivo,
        hora_inicio: String(r.hora_inicio).slice(0, 5),
        hora_fim: String(r.hora_fim).slice(0, 5),
        professor_id: String(r.professor_id),
    }))
}

export async function loadDisciplinasTurmaMed(turmaId: string): Promise<
    {
        id: string
        nome: string
        codigo_disciplina: string
        carga_horaria: number | null
        professor_id: string
        ordem: number | null
        professores?: { id: string; nome_completo: string } | null
    }[]
> {
    const { data, error } = await supabase
        .from('disciplinas')
        .select('id, nome, codigo_disciplina, carga_horaria, professor_id, ordem, professores(id, nome_completo)')
        .eq('turma_id', turmaId)
        .order('ordem', { ascending: true })
    if (error) throw error
    return ((data || []) as unknown as {
        id: string
        nome: string
        codigo_disciplina: string
        carga_horaria: number | null
        professor_id: string
        ordem: number | null
        professores?: { id: string; nome_completo: string } | null
    }[])
}

export interface ProfessorHorarioPublicado {
    grelha: HorarioGrelha
    slots: HorarioSlot[]
}

export interface HorarioGrelhaComSlots {
    grelha: HorarioGrelha
    slots: HorarioSlot[]
}

/**
 * Grelhas da escola com slots (para exportação/impressão em lote).
 * Por omissão inclui MED e HE; filtráveis por âmbito e estado.
 */
export async function listHorarioGrelhasParaExport(
    escolaId: string,
    options?: {
        ambito?: HorarioGrelha['ambito']
        apenasPublicados?: boolean
        apenasComSlots?: boolean
    }
): Promise<HorarioGrelhaComSlots[]> {
    const apenasComSlots = options?.apenasComSlots !== false
    let query = supabase
        .from('horario_grelhas')
        .select('*, turmas(id, nome, codigo_turma, turno), he_pacotes(id, nome, ano_lectivo, periodo)')
        .eq('escola_id', escolaId)
        .order('ano_lectivo', { ascending: false })
        .order('periodo', { ascending: true })

    if (options?.ambito) query = query.eq('ambito', options.ambito)
    if (options?.apenasPublicados) query = query.eq('estado', 'PUBLICADO')

    const { data: grelhas, error: gErr } = await query
    if (gErr) throw gErr
    if (!grelhas || grelhas.length === 0) return []

    const grelhaIds = grelhas.map((g) => String(g.id))
    const { data: slots, error: sErr } = await supabase
        .from('horario_slots')
        .select(
            '*, disciplinas(id, nome, codigo_disciplina), he_pacote_itens(id, nome, codigo_uc), professores(id, nome_completo)'
        )
        .in('grelha_id', grelhaIds)
        .order('dia_semana')
        .order('indice_bloco')
    if (sErr) throw sErr

    const byGrelha = new Map<string, HorarioSlot[]>()
    for (const raw of slots || []) {
        const slot = normalizeSlot(raw as Record<string, unknown>)
        const list = byGrelha.get(slot.grelha_id) || []
        list.push(slot)
        byGrelha.set(slot.grelha_id, list)
    }

    const items = grelhas.map((row) => {
        const grelha = normalizeGrelha(row as Record<string, unknown>)
        return { grelha, slots: byGrelha.get(grelha.id) || [] }
    })

    const filtered = apenasComSlots ? items.filter((i) => i.slots.length > 0) : items

    return filtered.sort((a, b) => {
        const nomeA =
            a.grelha.turmas?.nome || a.grelha.he_pacotes?.nome || a.grelha.id
        const nomeB =
            b.grelha.turmas?.nome || b.grelha.he_pacotes?.nome || b.grelha.id
        const byNome = nomeA.localeCompare(nomeB, 'pt')
        if (byNome !== 0) return byNome
        return a.grelha.turno.localeCompare(b.grelha.turno, 'pt')
    })
}

/**
 * Horários PUBLICADOS da escola em que o docente tem pelo menos um tempo lectivo.
 * Usado no perfil do professor (apenas os seus slots).
 */
export async function listHorariosPublicadosProfessor(
    escolaId: string,
    professorId: string
): Promise<ProfessorHorarioPublicado[]> {
    const { data: grelhas, error: gErr } = await supabase
        .from('horario_grelhas')
        .select('*, turmas(id, nome, codigo_turma, turno), he_pacotes(id, nome, ano_lectivo, periodo)')
        .eq('escola_id', escolaId)
        .eq('estado', 'PUBLICADO')
        .order('updated_at', { ascending: false })
    if (gErr) throw gErr
    if (!grelhas || grelhas.length === 0) return []

    const grelhaIds = grelhas.map((g) => String(g.id))
    const { data: slots, error: sErr } = await supabase
        .from('horario_slots')
        .select(
            '*, disciplinas(id, nome, codigo_disciplina), he_pacote_itens(id, nome, codigo_uc), professores(id, nome_completo)'
        )
        .eq('professor_id', professorId)
        .in('grelha_id', grelhaIds)
        .order('dia_semana')
        .order('indice_bloco')
    if (sErr) throw sErr

    const byGrelha = new Map<string, HorarioSlot[]>()
    for (const raw of slots || []) {
        const slot = normalizeSlot(raw as Record<string, unknown>)
        const list = byGrelha.get(slot.grelha_id) || []
        list.push(slot)
        byGrelha.set(slot.grelha_id, list)
    }

    return grelhas
        .map((row) => {
            const grelha = normalizeGrelha(row as Record<string, unknown>)
            const mine = byGrelha.get(grelha.id) || []
            return { grelha, slots: mine }
        })
        .filter((item) => item.slots.length > 0)
}
