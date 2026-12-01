/**
 * Offline-aware raw reads for Relatórios.
 * - Online: fetch from Supabase and mirror into IndexedDB (prepare offline).
 * - Offline: read only from IndexedDB catalog scoped by escolaId.
 */

import { listEntities, getEntity, putEntities } from './entityStore'
import { getConnectivitySnapshot, isNetworkError, refreshConnectivity } from './connectivity'
import { notaMirrorId } from './conflicts'
import { supabase } from '../lib/supabaseClient'
import { fetchAllPaged } from './supabasePaged'

export type ReportComponente = {
    id: string
    codigo_componente: string
    nome: string
    peso_percentual?: number
    trimestre?: number | null
    ordem?: number | null
    is_calculated?: boolean
    formula_expression?: string | null
    depends_on_components?: string[] | null
    tipo_calculo?: string | null
    disciplina_id?: string
    turma_id?: string
    disciplina_nome?: string
    disciplina_ordem?: number
}

export type ReportAluno = {
    id: string
    numero_processo: string
    nome_completo: string
    genero?: string | null
    turma_id?: string
    ativo?: boolean
    data_nascimento?: string | null
    nome_encarregado?: string | null
    telefone_encarregado?: string | null
    frequencia_anual?: number | null
    tipo_exame?: string | null
    observacao_transicao?: string | null
    motivo_retencao?: string | null
    matricula_condicional?: boolean | null
}

export type ReportNota = {
    id?: string
    aluno_id: string
    componente_id: string
    valor: number
    trimestre?: number | string
    turma_id?: string
}

export type ReportTurma = {
    id: string
    nome: string
    ano_lectivo: number
    codigo_turma: string
    nivel_ensino: string
    escola_id?: string
}

export type ReportDisciplina = {
    id: string
    nome: string
    codigo_disciplina: string
    ordem?: number
    turma_id?: string
}

export type ReportEscola = {
    id?: string
    nome: string
    provincia?: string
    municipio?: string
    codigo_escola?: string
}

export type TurmaReportBundle = {
    source: 'online' | 'local'
    turma: ReportTurma
    disciplinas: ReportDisciplina[]
    alunos: ReportAluno[]
    componentes: ReportComponente[]
    notas: ReportNota[]
    escola?: ReportEscola
}

export async function reportsCanOnline(): Promise<boolean> {
    await refreshConnectivity()
    const probe = getConnectivitySnapshot()
    return Boolean(probe.browserOnline && probe.serverReachable)
}

/** In-memory guard so we don't re-download the same turma notas many times per session */
const mirroredTurmaNotas = new Set<string>()

/**
 * Download and mirror ALL notes for a turma (paged). Call while online so offline
 * reports/grades see the complete set — not just the component currently open.
 */
export async function ensureTurmaNotasMirrored(
    escolaId: string,
    turmaId: string,
    options?: { force?: boolean },
): Promise<number> {
    if (!escolaId || !turmaId) return 0
    const key = `${escolaId}:${turmaId}`
    if (!options?.force && mirroredTurmaNotas.has(key)) return 0
    if (!(await reportsCanOnline())) return 0

    const { data, error } = await fetchAllPaged<Record<string, unknown>>(
        () =>
            supabase
                .from('notas')
                .select(
                    'id, aluno_id, componente_id, valor, trimestre, turma_id, updated_at, data_lancamento, lancado_por',
                )
                .eq('turma_id', turmaId)
                .order('id'),
        { pageSize: 1000 },
    )
    if (error) {
        console.warn('[offline] ensureTurmaNotasMirrored:', error.message)
        return 0
    }

    await mirrorRows(
        escolaId,
        'notas',
        data,
        (row) =>
            notaMirrorId({
                id: row.id as string | undefined,
                aluno_id: row.aluno_id as string | undefined,
                componente_id: row.componente_id as string | undefined,
                trimestre: row.trimestre as number | string | undefined,
            }),
    )
    mirroredTurmaNotas.add(key)
    console.info(`[offline] mirrored ${data.length} notas for turma ${turmaId}`)
    return data.length
}

async function mirrorRows(
    escolaId: string,
    table: string,
    rows: Array<Record<string, unknown> & { id?: string }>,
    idOf?: (row: Record<string, unknown>) => string,
): Promise<void> {
    if (!escolaId || !rows.length) return
    const mapped = rows
        .map((row) => {
            const id = idOf ? idOf(row) : String(row.id || '')
            if (!id) return null
            return {
                id,
                data: row,
                updatedAt:
                    typeof row.updated_at === 'string'
                        ? row.updated_at
                        : typeof row.data_lancamento === 'string'
                          ? row.data_lancamento
                          : undefined,
            }
        })
        .filter(Boolean) as Array<{ id: string; data: Record<string, unknown>; updatedAt?: string }>
    if (mapped.length) await putEntities(escolaId, table, mapped)
}

export async function loadReportTurmaLocal(
    escolaId: string,
    turmaId: string,
): Promise<ReportTurma | null> {
    const row = await getEntity<ReportTurma>('turmas', turmaId)
    if (row?.id) return row
    const all = await listEntities<ReportTurma>(escolaId, 'turmas')
    return all.find((t) => t.id === turmaId) || null
}

export async function loadReportDisciplinaLocal(
    escolaId: string,
    disciplinaId: string,
): Promise<ReportDisciplina | null> {
    const row = await getEntity<ReportDisciplina>('disciplinas', disciplinaId)
    if (row?.id) return row
    const all = await listEntities<ReportDisciplina>(escolaId, 'disciplinas')
    return all.find((d) => d.id === disciplinaId) || null
}

export async function loadReportEscolaLocal(escolaId: string): Promise<ReportEscola | undefined> {
    const row = await getEntity<ReportEscola>('escolas', escolaId)
    if (row?.nome) return row
    const all = await listEntities<ReportEscola>(escolaId, 'escolas')
    return all.find((e) => e.id === escolaId) || all[0]
}

export async function loadReportAlunosLocal(
    escolaId: string,
    turmaId: string,
): Promise<ReportAluno[]> {
    const all = await listEntities<ReportAluno>(escolaId, 'alunos')
    return all
        .filter(
            (a) =>
                String(a.turma_id || '') === String(turmaId) &&
                (a.ativo === undefined || a.ativo === true),
        )
        .sort((a, b) =>
            String(a.nome_completo || '').localeCompare(String(b.nome_completo || ''), 'pt'),
        )
}

export async function loadReportDisciplinasLocal(
    escolaId: string,
    turmaId: string,
): Promise<ReportDisciplina[]> {
    const all = await listEntities<ReportDisciplina>(escolaId, 'disciplinas')
    return all
        .filter((d) => String(d.turma_id || '') === String(turmaId))
        .sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0))
}

async function enrichComponentes(
    escolaId: string,
    comps: ReportComponente[],
): Promise<ReportComponente[]> {
    const disciplinas = await listEntities<ReportDisciplina & { id: string }>(escolaId, 'disciplinas')
    const byId = new Map(disciplinas.map((d) => [d.id, d]))
    return comps
        .map((c) => {
            const disc = c.disciplina_id ? byId.get(c.disciplina_id) : undefined
            return {
                ...c,
                disciplina_nome: c.disciplina_nome || disc?.nome,
                disciplina_ordem: c.disciplina_ordem ?? disc?.ordem,
            }
        })
        .sort((a, b) => {
            const ao = Number(a.disciplina_ordem ?? 0) - Number(b.disciplina_ordem ?? 0)
            if (ao !== 0) return ao
            const to = Number(a.trimestre ?? 0) - Number(b.trimestre ?? 0)
            if (to !== 0) return to
            return Number(a.ordem ?? 0) - Number(b.ordem ?? 0)
        })
}

export async function loadReportComponentesLocal(
    escolaId: string,
    options: {
        turmaId: string
        disciplinaId?: string
        trimestre?: number | 'all'
        allDisciplines?: boolean
    },
): Promise<ReportComponente[]> {
    const all = await listEntities<ReportComponente>(escolaId, 'componentes_avaliacao')
    const disciplinasTurma = await loadReportDisciplinasLocal(escolaId, options.turmaId)
    const discIds = new Set(disciplinasTurma.map((d) => d.id))

    let filtered = all.filter((c) => {
        const byTurma = String(c.turma_id || '') === String(options.turmaId)
        const byDisc = c.disciplina_id ? discIds.has(String(c.disciplina_id)) : false
        return byTurma || byDisc
    })

    if (options.allDisciplines) {
        if (options.trimestre !== 'all' && options.trimestre != null) {
            filtered = filtered.filter((c) => Number(c.trimestre) === Number(options.trimestre))
        }
        return enrichComponentes(escolaId, filtered)
    }

    if (options.disciplinaId && options.disciplinaId !== 'all') {
        filtered = filtered.filter(
            (c) => String(c.disciplina_id || '') === String(options.disciplinaId),
        )
    }

    if (options.trimestre !== 'all' && options.trimestre != null) {
        filtered = filtered.filter((c) => Number(c.trimestre) === Number(options.trimestre))
    }

    return enrichComponentes(escolaId, filtered)
}

export async function loadReportNotasLocal(
    escolaId: string,
    options: {
        turmaId: string
        componenteIds?: string[]
        alunoId?: string
        trimestre?: number | number[] | 'all'
    },
): Promise<ReportNota[]> {
    const all = await listEntities<ReportNota>(escolaId, 'notas')
    const alunos = await loadReportAlunosLocal(escolaId, options.turmaId)
    const alunoIds = new Set(alunos.map((a) => String(a.id)))
    const idSet =
        options.componenteIds && options.componenteIds.length > 0
            ? new Set(options.componenteIds.map(String))
            : null
    const trimestres =
        options.trimestre === 'all' || options.trimestre == null
            ? null
            : Array.isArray(options.trimestre)
              ? new Set(options.trimestre.map(Number))
              : new Set([Number(options.trimestre)])

    return all
        .filter((n) => {
            if (options.alunoId && String(n.aluno_id || '') !== String(options.alunoId)) return false
            if (idSet && !idSet.has(String(n.componente_id || ''))) return false

            const alunoMatch = alunoIds.has(String(n.aluno_id || ''))
            const turmaMatch = String(n.turma_id || '') === String(options.turmaId)
            // Prefer turma_id; also accept notes of alunos belonging to the turma (legacy rows)
            if (!turmaMatch && !alunoMatch) return false
            if (n.turma_id && !turmaMatch && !alunoMatch) return false

            if (trimestres && !trimestres.has(Number(n.trimestre))) return false
            return n.valor !== null && n.valor !== undefined && !Number.isNaN(Number(n.valor))
        })
        .map((n) => ({
            ...n,
            valor: Number(n.valor),
        }))
}

/**
 * Full turma dataset for reports. Online path mirrors into IndexedDB so the next
 * offline session has notes/components without requiring a separate catalog button.
 */
export async function loadTurmaReportBundle(options: {
    escolaId: string
    turmaId: string
    trimestre?: number | number[] | 'all'
    disciplinaId?: string
    alunoId?: string
}): Promise<TurmaReportBundle> {
    const { escolaId, turmaId } = options
    if (!escolaId) throw new Error('Escola não identificada para dados offline')
    if (!turmaId) throw new Error('Turma não seleccionada')

    const canOnline = await reportsCanOnline()

    if (canOnline) {
        try {
            const [
                { data: turma, error: turmaErr },
                { data: disciplinas, error: discErr },
                { data: alunos, error: alunosErr },
                { data: componentes, error: compErr },
                { data: escola },
            ] = await Promise.all([
                supabase
                    .from('turmas')
                    .select('id, nome, ano_lectivo, codigo_turma, nivel_ensino, escola_id')
                    .eq('id', turmaId)
                    .single(),
                supabase
                    .from('disciplinas')
                    .select('id, nome, codigo_disciplina, ordem, turma_id')
                    .eq('turma_id', turmaId)
                    .order('ordem'),
                supabase
                    .from('alunos')
                    .select(
                        `id, numero_processo, nome_completo, genero, turma_id, ativo,
                         data_nascimento, nome_encarregado, telefone_encarregado,
                         frequencia_anual, tipo_exame, observacao_transicao, motivo_retencao, matricula_condicional`,
                    )
                    .eq('turma_id', turmaId)
                    .eq('ativo', true)
                    .order('nome_completo'),
                supabase
                    .from('componentes_avaliacao')
                    .select(
                        `id, codigo_componente, nome, peso_percentual, trimestre, ordem,
                         is_calculated, formula_expression, depends_on_components, tipo_calculo,
                         disciplina_id, turma_id`,
                    )
                    .eq('turma_id', turmaId),
                supabase
                    .from('escolas')
                    .select('id, nome, provincia, municipio, codigo_escola')
                    .eq('id', escolaId)
                    .maybeSingle(),
            ])

            if (turmaErr) throw turmaErr
            if (discErr) throw discErr
            if (alunosErr) throw alunosErr
            if (compErr) throw compErr
            if (!turma) throw new Error('Turma não encontrada')

            let componentesFiltered = (componentes || []) as ReportComponente[]
            if (options.disciplinaId && options.disciplinaId !== 'all') {
                componentesFiltered = componentesFiltered.filter(
                    (c) => String(c.disciplina_id) === String(options.disciplinaId),
                )
            }
            if (options.trimestre !== 'all' && options.trimestre != null) {
                const set = Array.isArray(options.trimestre)
                    ? new Set(options.trimestre.map(Number))
                    : new Set([Number(options.trimestre)])
                // Keep annual calculated comps that may need other trimesters
                componentesFiltered = componentesFiltered.filter(
                    (c) =>
                        set.has(Number(c.trimestre)) ||
                        (c.is_calculated && c.tipo_calculo === 'anual'),
                )
            }

            // Always download ALL notes for the turma (paged) so offline has the full set,
            // even when the UI only needs one trimestre/aluno right now.
            const { data: allTurmaNotas, error: notasErr } = await fetchAllPaged<
                Record<string, unknown>
            >(
                () =>
                    supabase
                        .from('notas')
                        .select(
                            'id, aluno_id, componente_id, valor, trimestre, turma_id, updated_at, data_lancamento',
                        )
                        .eq('turma_id', turmaId)
                        .order('id'),
                { pageSize: 1000 },
            )
            if (notasErr) throw notasErr

            let notas = allTurmaNotas as unknown as ReportNota[]
            if (options.alunoId) {
                notas = notas.filter((n) => String(n.aluno_id) === String(options.alunoId))
            }
            if (options.trimestre !== 'all' && options.trimestre != null) {
                const set = Array.isArray(options.trimestre)
                    ? new Set(options.trimestre.map(Number))
                    : new Set([Number(options.trimestre)])
                notas = notas.filter((n) => set.has(Number(n.trimestre)))
            }

            // Mirror for offline (security: scoped by escolaId; no secrets stored)
            await Promise.all([
                mirrorRows(escolaId, 'turmas', [turma as unknown as Record<string, unknown>]),
                mirrorRows(escolaId, 'disciplinas', (disciplinas || []) as Array<Record<string, unknown>>),
                mirrorRows(escolaId, 'alunos', (alunos || []) as Array<Record<string, unknown>>),
                mirrorRows(
                    escolaId,
                    'componentes_avaliacao',
                    (componentes || []) as Array<Record<string, unknown>>,
                ),
                mirrorRows(
                    escolaId,
                    'notas',
                    allTurmaNotas,
                    (row) =>
                        notaMirrorId({
                            id: row.id as string | undefined,
                            aluno_id: row.aluno_id as string | undefined,
                            componente_id: row.componente_id as string | undefined,
                            trimestre: row.trimestre as number | string | undefined,
                        }),
                ),
                escola
                    ? mirrorRows(escolaId, 'escolas', [escola as unknown as Record<string, unknown>])
                    : Promise.resolve(),
            ])

            const disciplinasList = (disciplinas || []) as ReportDisciplina[]
            const discById = new Map(disciplinasList.map((d) => [d.id, d]))
            const compsEnriched = componentesFiltered.map((c) => ({
                ...c,
                disciplina_nome: discById.get(String(c.disciplina_id || ''))?.nome,
                disciplina_ordem: discById.get(String(c.disciplina_id || ''))?.ordem,
            }))

            return {
                source: 'online',
                turma: turma as ReportTurma,
                disciplinas: disciplinasList,
                alunos: (alunos || []) as ReportAluno[],
                componentes: compsEnriched,
                notas: notas.map((n) => ({
                    ...n,
                    valor: Number(n.valor),
                })),
                escola: (escola as ReportEscola) || undefined,
            }
        } catch (err) {
            if (!isNetworkError(err)) throw err
            console.warn('[offline] report bundle online failed, using local', err)
        }
    }

    const turma = await loadReportTurmaLocal(escolaId, turmaId)
    if (!turma) {
        throw new Error(
            'Turma não encontrada nos dados offline. Ligue-se e use “Descarregar dados offline”.',
        )
    }

    const [disciplinas, alunos, componentes, notas, escola] = await Promise.all([
        loadReportDisciplinasLocal(escolaId, turmaId),
        loadReportAlunosLocal(escolaId, turmaId),
        loadReportComponentesLocal(escolaId, {
            turmaId,
            disciplinaId: options.disciplinaId,
            trimestre:
                options.trimestre === 'all' || Array.isArray(options.trimestre)
                    ? 'all'
                    : options.trimestre,
            allDisciplines: !options.disciplinaId || options.disciplinaId === 'all',
        }),
        loadReportNotasLocal(escolaId, {
            turmaId,
            alunoId: options.alunoId,
            trimestre: options.trimestre ?? 'all',
        }),
        loadReportEscolaLocal(escolaId),
    ])

    let comps = componentes
    if (options.trimestre !== 'all' && options.trimestre != null && !Array.isArray(options.trimestre)) {
        comps = componentes.filter(
            (c) =>
                Number(c.trimestre) === Number(options.trimestre) ||
                (c.is_calculated && c.tipo_calculo === 'anual'),
        )
    }

    // Keep all turma notes for the requested trimestre/aluno.
    // Only narrow by disciplina when a specific discipline is selected — never drop
    // notes just because the local component list is incomplete.
    let notasFiltered = notas
    if (options.disciplinaId && options.disciplinaId !== 'all') {
        const discCompIds = new Set(
            comps
                .filter((c) => String(c.disciplina_id || '') === String(options.disciplinaId))
                .map((c) => String(c.id)),
        )
        if (discCompIds.size > 0) {
            notasFiltered = notas.filter((n) => discCompIds.has(String(n.componente_id || '')))
        }
    }

    return {
        source: 'local',
        turma,
        disciplinas,
        alunos: options.alunoId
            ? alunos.filter((a) => a.id === options.alunoId)
            : alunos,
        componentes: comps,
        notas: notasFiltered,
        escola,
    }
}
