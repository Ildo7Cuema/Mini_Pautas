import { supabase } from '../lib/supabaseClient'
import type {
    SuperAdminStats,
    SuperAdminAction,
    SuperAdminUsageStats,
    Escola,
    EscolaBackup,
    SystemVisit,
    SystemVisitStats,
} from '../types'
import { isSeedDirecao, isSeedEscola } from './seedFilters'

const MOTIVO_SEM_LICENCA_DIRECAO =
    'Sem licença activa - Adquira uma assinatura para activar o acesso'

async function direcaoNeedsSubscriptionBlock(
    tipo: 'DIRECAO_MUNICIPAL' | 'DIRECAO_PROVINCIAL',
    direcaoId: string
): Promise<string | null> {
    const today = new Date().toISOString().slice(0, 10)
    const { data: rpcOk, error: rpcError } = await supabase.rpc('instituicao_tem_licenca_valida', {
        p_tipo: tipo,
        p_instituicao_id: direcaoId,
    })
    if (!rpcError && rpcOk === true) return null

    const { data } = await supabase
        .from('licencas')
        .select('id')
        .eq('tipo_instituicao', tipo)
        .eq('instituicao_id', direcaoId)
        .eq('estado', 'ativa')
        .gte('data_fim', today)
        .limit(1)
        .maybeSingle()

    return data?.id ? null : MOTIVO_SEM_LICENCA_DIRECAO
}

/**
 * SUPERADMIN Utility Functions
 * Provides API functions for SUPERADMIN operations
 */

// ============================================
// SYSTEM VISIT TRACKING FUNCTIONS
// ============================================

/**
 * Detect device type from user agent
 */
function detectDeviceType(userAgent: string): 'mobile' | 'tablet' | 'desktop' | 'unknown' {
    if (!userAgent) return 'unknown'
    const ua = userAgent.toLowerCase()
    if (/tablet|ipad|playbook|silk/i.test(ua)) return 'tablet'
    if (/mobile|iphone|ipod|android|blackberry|opera mini|windows phone/i.test(ua)) return 'mobile'
    if (/windows|macintosh|linux/i.test(ua)) return 'desktop'
    return 'unknown'
}

/**
 * Detect browser from user agent
 */
function detectBrowser(userAgent: string): string {
    if (!userAgent) return 'unknown'
    const ua = userAgent.toLowerCase()
    if (ua.includes('edg/')) return 'Edge'
    if (ua.includes('chrome')) return 'Chrome'
    if (ua.includes('firefox')) return 'Firefox'
    if (ua.includes('safari') && !ua.includes('chrome')) return 'Safari'
    if (ua.includes('opera') || ua.includes('opr/')) return 'Opera'
    return 'unknown'
}

/**
 * Detect OS from user agent
 */
function detectOS(userAgent: string): string {
    if (!userAgent) return 'unknown'
    const ua = userAgent.toLowerCase()
    if (ua.includes('windows')) return 'Windows'
    if (ua.includes('mac')) return 'macOS'
    if (ua.includes('linux')) return 'Linux'
    if (ua.includes('android')) return 'Android'
    if (ua.includes('iphone') || ua.includes('ipad')) return 'iOS'
    return 'unknown'
}

/**
 * Log a system visit (call after successful login)
 */
export async function logSystemVisit(
    escolaId?: string,
    tipoPerfil?: string
): Promise<void> {
    try {
        const userAgent = navigator.userAgent
        const deviceType = detectDeviceType(userAgent)
        const browser = detectBrowser(userAgent)
        const os = detectOS(userAgent)

        const { error } = await supabase.rpc('log_system_visit', {
            p_escola_id: escolaId || null,
            p_tipo_perfil: tipoPerfil || null,
            p_device_type: deviceType,
            p_browser: browser,
            p_os: os
        })

        if (error) {
            console.error('Error logging system visit:', error)
            // Don't throw - logging failure shouldn't break the main operation
        }
    } catch (error) {
        console.error('Error logging system visit:', error)
        // Don't throw - logging failure shouldn't break the main operation
    }
}

/**
 * Fetch system visit statistics for SuperAdmin dashboard
 */
export async function fetchSystemVisitStats(): Promise<SystemVisitStats | null> {
    try {
        const { data, error } = await supabase
            .from('system_visit_stats')
            .select('*')
            .single()

        if (error) {
            console.error('Error fetching visit stats:', error)
            return null
        }

        return data as SystemVisitStats
    } catch (error) {
        console.error('Error fetching visit stats:', error)
        return null
    }
}

/**
 * Fetch system visits with filters (for SuperAdmin)
 */
export async function fetchSystemVisits(filters?: {
    tipoPerfil?: string
    escolaId?: string
    startDate?: string
    endDate?: string
    deviceType?: string
    limit?: number
}): Promise<SystemVisit[]> {
    try {
        let query = supabase
            .from('system_visits')
            .select(`
                *,
                escolas:escola_id (nome)
            `)
            .order('created_at', { ascending: false })

        if (filters?.tipoPerfil) {
            query = query.eq('tipo_perfil', filters.tipoPerfil)
        }

        if (filters?.escolaId) {
            query = query.eq('escola_id', filters.escolaId)
        }

        if (filters?.startDate) {
            query = query.gte('created_at', filters.startDate)
        }

        if (filters?.endDate) {
            query = query.lte('created_at', filters.endDate)
        }

        if (filters?.deviceType) {
            query = query.eq('device_type', filters.deviceType)
        }

        if (filters?.limit) {
            query = query.limit(filters.limit)
        } else {
            query = query.limit(100)
        }

        const { data, error } = await query

        if (error) throw error

        // Map escola name from joined data
        return (data || []).map(visit => ({
            ...visit,
            escola_nome: visit.escolas?.nome
        }))
    } catch (error) {
        console.error('Error fetching system visits:', error)
        throw error
    }
}

function normalizeUsageStatsPayload(data: unknown): SuperAdminUsageStats {
    const payload = (data || {}) as Partial<SuperAdminUsageStats>
    return {
        resumo: {
            total_escolas: Number(payload.resumo?.total_escolas ?? 0),
            escolas_com_professores: Number(payload.resumo?.escolas_com_professores ?? 0),
            escolas_com_alunos: Number(payload.resumo?.escolas_com_alunos ?? 0),
            escolas_com_notas: Number(payload.resumo?.escolas_com_notas ?? 0),
            escolas_activas_7d: Number(payload.resumo?.escolas_activas_7d ?? 0),
            escolas_sem_uso: Number(payload.resumo?.escolas_sem_uso ?? 0),
            total_professores: Number(payload.resumo?.total_professores ?? 0),
            total_alunos: Number(payload.resumo?.total_alunos ?? 0),
            total_turmas: Number(payload.resumo?.total_turmas ?? 0),
            total_notas: Number(payload.resumo?.total_notas ?? 0),
            professores_7d: Number(payload.resumo?.professores_7d ?? 0),
            professores_30d: Number(payload.resumo?.professores_30d ?? 0),
            alunos_7d: Number(payload.resumo?.alunos_7d ?? 0),
            alunos_30d: Number(payload.resumo?.alunos_30d ?? 0),
            notas_7d: Number(payload.resumo?.notas_7d ?? 0),
            notas_30d: Number(payload.resumo?.notas_30d ?? 0),
            acessos_hoje: Number(payload.resumo?.acessos_hoje ?? 0),
            acessos_7d: Number(payload.resumo?.acessos_7d ?? 0),
            utilizadores_unicos_7d: Number(payload.resumo?.utilizadores_unicos_7d ?? 0),
            gerado_em: payload.resumo?.gerado_em,
        },
        actividade_diaria: Array.isArray(payload.actividade_diaria)
            ? payload.actividade_diaria.map((p) => ({
                dia: String(p.dia),
                professores: Number(p.professores ?? 0),
                alunos: Number(p.alunos ?? 0),
                notas: Number(p.notas ?? 0),
                acessos: Number(p.acessos ?? 0),
            }))
            : [],
        escolas: Array.isArray(payload.escolas)
            ? payload.escolas.map((e) => ({
                ...e,
                professores: Number(e.professores ?? 0),
                alunos: Number(e.alunos ?? 0),
                turmas: Number(e.turmas ?? 0),
                notas: Number(e.notas ?? 0),
                professores_7d: Number(e.professores_7d ?? 0),
                alunos_7d: Number(e.alunos_7d ?? 0),
                notas_7d: Number(e.notas_7d ?? 0),
                acessos_7d: Number(e.acessos_7d ?? 0),
                acessos_30d: Number(e.acessos_30d ?? 0),
                estado_uso: e.estado_uso || 'inactivo',
            }))
            : [],
        parametros: payload.parametros,
    }
}

function toDayKey(value: string | Date): string {
    const d = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(d.getTime())) return ''
    return d.toISOString().slice(0, 10)
}

function maxIso(...values: Array<string | null | undefined>): string | null {
    let best: string | null = null
    for (const v of values) {
        if (!v) continue
        if (!best || v > best) best = v
    }
    return best
}

/**
 * Client-side fallback when get_system_usage_stats RPC is not yet applied.
 * Relies on existing SUPERADMIN SELECT policies.
 */
async function fetchSuperAdminUsageStatsClientFallback(options?: {
    diasActividade?: number
    limiteEscolas?: number
}): Promise<SuperAdminUsageStats> {
    const dias = Math.max(options?.diasActividade ?? 14, 1)
    const limite = Math.min(Math.max(options?.limiteEscolas ?? 200, 1), 500)
    const now = new Date()
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const d7 = new Date(now.getTime() - 7 * 86400000)
    const d30 = new Date(now.getTime() - 30 * 86400000)
    const seriesStart = new Date(now.getTime() - (dias - 1) * 86400000)
    seriesStart.setHours(0, 0, 0, 0)
    const seriesStartIso = seriesStart.toISOString()
    const d7Iso = d7.toISOString()
    const d30Iso = d30.toISOString()
    const todayIso = startOfToday.toISOString()

    const [
        escolasRes,
        professoresRes,
        turmasRes,
        alunosRes,
        notasTotalRes,
        notasRecentesRes,
        visitasRes,
    ] = await Promise.all([
        supabase
            .from('escolas')
            .select('id, nome, codigo_escola, provincia, municipio, ativo, bloqueado, configuracoes'),
        supabase.from('professores').select('escola_id, created_at, ativo'),
        supabase.from('turmas').select('id, escola_id'),
        supabase.from('alunos').select('turma_id, created_at, ativo'),
        supabase.from('notas').select('id', { count: 'exact', head: true }),
        supabase
            .from('notas')
            .select('turma_id, created_at, data_lancamento')
            .or(`created_at.gte.${seriesStartIso},data_lancamento.gte.${seriesStartIso}`),
        supabase
            .from('system_visits')
            .select('escola_id, user_id, created_at')
            .gte('created_at', d30Iso),
    ])

    if (escolasRes.error) throw escolasRes.error
    if (professoresRes.error) throw professoresRes.error
    if (turmasRes.error) throw turmasRes.error
    if (alunosRes.error) throw alunosRes.error
    if (notasTotalRes.error) throw notasTotalRes.error
    if (notasRecentesRes.error) throw notasRecentesRes.error
    if (visitasRes.error) console.warn('Usage visits fallback:', visitasRes.error.message)

    const escolasAll = escolasRes.data || []
    const seedEscolaIds = new Set(
        escolasAll.filter((e) => isSeedEscola(e)).map((e) => e.id),
    )
    const escolas = escolasAll.filter((e) => !seedEscolaIds.has(e.id))
    const professores = (professoresRes.data || []).filter((p) => !seedEscolaIds.has(p.escola_id))
    const turmas = (turmasRes.data || []).filter((t) => !seedEscolaIds.has(t.escola_id))
    const turmaToEscolaAll = new Map<string, string>()
    for (const t of turmasRes.data || []) turmaToEscolaAll.set(t.id, t.escola_id)
    const alunos = (alunosRes.data || []).filter((a) => {
        const escolaId = turmaToEscolaAll.get(a.turma_id)
        return Boolean(escolaId && !seedEscolaIds.has(escolaId))
    })
    const notasRecentes = (notasRecentesRes.data || []).filter((n) => {
        const escolaId = turmaToEscolaAll.get(n.turma_id)
        return Boolean(escolaId && !seedEscolaIds.has(escolaId))
    })
    const visitas = (visitasRes.data || []).filter(
        (v) => !v.escola_id || !seedEscolaIds.has(v.escola_id),
    )

    const turmaToEscola = new Map<string, string>()
    for (const t of turmas) turmaToEscola.set(t.id, t.escola_id)

    // Totals of notes per school require a broader fetch; use recent window + presence flag
    const notasAllLight = await supabase.from('notas').select('turma_id')
    if (notasAllLight.error) console.warn('Usage notas totals fallback:', notasAllLight.error.message)
    const notasAll = (notasAllLight.data || []).filter((n) => {
        const escolaId = turmaToEscolaAll.get(n.turma_id)
        return Boolean(escolaId && !seedEscolaIds.has(escolaId))
    })

    type Acc = {
        professores: number
        alunos: number
        turmas: number
        notas: number
        professores_7d: number
        alunos_7d: number
        notas_7d: number
        acessos_7d: number
        acessos_30d: number
        ultimo_acesso?: string | null
        ultimo_prof?: string | null
        ultimo_aluno?: string | null
        ultimo_nota?: string | null
    }

    const byEscola = new Map<string, Acc>()
    const ensure = (id: string): Acc => {
        let row = byEscola.get(id)
        if (!row) {
            row = {
                professores: 0,
                alunos: 0,
                turmas: 0,
                notas: 0,
                professores_7d: 0,
                alunos_7d: 0,
                notas_7d: 0,
                acessos_7d: 0,
                acessos_30d: 0,
            }
            byEscola.set(id, row)
        }
        return row
    }

    for (const t of turmas) ensure(t.escola_id).turmas += 1

    for (const p of professores) {
        if (p.ativo === false) continue
        const row = ensure(p.escola_id)
        row.professores += 1
        if (p.created_at && p.created_at >= d7Iso) row.professores_7d += 1
        row.ultimo_prof = maxIso(row.ultimo_prof, p.created_at)
    }

    for (const a of alunos) {
        if (a.ativo === false) continue
        const escolaId = turmaToEscola.get(a.turma_id)
        if (!escolaId) continue
        const row = ensure(escolaId)
        row.alunos += 1
        if (a.created_at && a.created_at >= d7Iso) row.alunos_7d += 1
        row.ultimo_aluno = maxIso(row.ultimo_aluno, a.created_at)
    }

    for (const n of notasAll) {
        const escolaId = turmaToEscola.get(n.turma_id)
        if (!escolaId) continue
        ensure(escolaId).notas += 1
    }

    for (const n of notasRecentes) {
        const escolaId = turmaToEscola.get(n.turma_id)
        if (!escolaId) continue
        const when = n.data_lancamento || n.created_at
        if (!when) continue
        const row = ensure(escolaId)
        if (when >= d7Iso) row.notas_7d += 1
        row.ultimo_nota = maxIso(row.ultimo_nota, when)
    }

    for (const v of visitas) {
        if (!v.escola_id || !v.created_at) continue
        const row = ensure(v.escola_id)
        if (v.created_at >= d7Iso) row.acessos_7d += 1
        if (v.created_at >= d30Iso) row.acessos_30d += 1
        row.ultimo_acesso = maxIso(row.ultimo_acesso, v.created_at)
    }

    const escolasRows = escolas.map((e) => {
        const acc = byEscola.get(e.id) || ensure(e.id)
        const ultima = maxIso(acc.ultimo_acesso, acc.ultimo_prof, acc.ultimo_aluno, acc.ultimo_nota)
        const estado_uso =
            acc.acessos_7d > 0 || acc.notas_7d > 0
                ? 'activo'
                : acc.professores > 0 && acc.alunos > 0
                    ? 'parcial'
                    : 'inactivo'
        return {
            escola_id: e.id,
            nome: e.nome,
            codigo_escola: e.codigo_escola,
            provincia: e.provincia,
            municipio: e.municipio,
            ativo: Boolean(e.ativo),
            bloqueado: Boolean(e.bloqueado),
            professores: acc.professores,
            alunos: acc.alunos,
            turmas: acc.turmas,
            notas: acc.notas,
            professores_7d: acc.professores_7d,
            alunos_7d: acc.alunos_7d,
            notas_7d: acc.notas_7d,
            acessos_7d: acc.acessos_7d,
            acessos_30d: acc.acessos_30d,
            ultimo_acesso: acc.ultimo_acesso || null,
            ultima_actividade: ultima,
            estado_uso: estado_uso as 'activo' | 'parcial' | 'inactivo',
        }
    })

    escolasRows.sort((a, b) => {
        const rank = { activo: 0, parcial: 1, inactivo: 2 } as const
        const ra = rank[a.estado_uso] - rank[b.estado_uso]
        if (ra !== 0) return ra
        return (b.ultima_actividade || '').localeCompare(a.ultima_actividade || '')
    })

    const dailyMap = new Map<string, { professores: number; alunos: number; notas: number; acessos: number }>()
    for (let i = 0; i < dias; i++) {
        const d = new Date(seriesStart.getTime() + i * 86400000)
        dailyMap.set(toDayKey(d), { professores: 0, alunos: 0, notas: 0, acessos: 0 })
    }
    for (const p of professores) {
        const key = toDayKey(p.created_at)
        const bucket = dailyMap.get(key)
        if (bucket) bucket.professores += 1
    }
    for (const a of alunos) {
        const key = toDayKey(a.created_at)
        const bucket = dailyMap.get(key)
        if (bucket) bucket.alunos += 1
    }
    for (const n of notasRecentes) {
        const key = toDayKey(n.data_lancamento || n.created_at)
        const bucket = dailyMap.get(key)
        if (bucket) bucket.notas += 1
    }
    for (const v of visitas) {
        const key = toDayKey(v.created_at)
        const bucket = dailyMap.get(key)
        if (bucket) bucket.acessos += 1
    }

    const activeProf = professores.filter((p) => p.ativo !== false)
    const activeAlunos = alunos.filter((a) => a.ativo !== false)
    const notas7d = notasRecentes.filter((n) => (n.data_lancamento || n.created_at || '') >= d7Iso).length
    const notas30d = notasRecentes.filter((n) => (n.data_lancamento || n.created_at || '') >= d30Iso).length
    const acessosHoje = visitas.filter((v) => (v.created_at || '') >= todayIso).length
    const acessos7d = visitas.filter((v) => (v.created_at || '') >= d7Iso).length
    const users7d = new Set(
        visitas.filter((v) => (v.created_at || '') >= d7Iso && v.user_id).map((v) => v.user_id as string),
    ).size

    const escolas_com_professores = escolasRows.filter((e) => e.professores > 0).length
    const escolas_com_alunos = escolasRows.filter((e) => e.alunos > 0).length
    const escolas_com_notas = escolasRows.filter((e) => e.notas > 0).length
    const escolas_activas_7d = escolasRows.filter((e) => e.estado_uso === 'activo').length
    const escolas_sem_uso = escolasRows.filter(
        (e) => e.professores === 0 && e.alunos === 0 && e.notas === 0 && e.acessos_7d === 0,
    ).length

    return {
        resumo: {
            total_escolas: escolas.length,
            escolas_com_professores,
            escolas_com_alunos,
            escolas_com_notas,
            escolas_activas_7d,
            escolas_sem_uso,
            total_professores: activeProf.length,
            total_alunos: activeAlunos.length,
            total_turmas: turmas.length,
            total_notas: notasTotalRes.count || notasAll.length,
            professores_7d: activeProf.filter((p) => (p.created_at || '') >= d7Iso).length,
            professores_30d: activeProf.filter((p) => (p.created_at || '') >= d30Iso).length,
            alunos_7d: activeAlunos.filter((a) => (a.created_at || '') >= d7Iso).length,
            alunos_30d: activeAlunos.filter((a) => (a.created_at || '') >= d30Iso).length,
            notas_7d: notas7d,
            notas_30d: notas30d,
            acessos_hoje: acessosHoje,
            acessos_7d: acessos7d,
            utilizadores_unicos_7d: users7d,
            gerado_em: now.toISOString(),
        },
        actividade_diaria: Array.from(dailyMap.entries()).map(([dia, vals]) => ({ dia, ...vals })),
        escolas: escolasRows.slice(0, limite),
        parametros: { dias_actividade: dias, limite_escolas: limite },
    }
}

/**
 * Fetch pedagogical + access usage statistics (SUPERADMIN observability)
 */
export async function fetchSuperAdminUsageStats(options?: {
    diasActividade?: number
    limiteEscolas?: number
}): Promise<SuperAdminUsageStats> {
    const diasActividade = options?.diasActividade ?? 14
    const limiteEscolas = options?.limiteEscolas ?? 200

    const { data, error } = await supabase.rpc('get_system_usage_stats', {
        p_dias_actividade: diasActividade,
        p_limite_escolas: limiteEscolas,
    })

    if (!error && data) {
        return normalizeUsageStatsPayload(data)
    }

    if (error) {
        console.warn('get_system_usage_stats unavailable:', error.message)
    }

    // Dev API (Vite middleware) — service role after SUPERADMIN auth check
    try {
        const { data: sessionData } = await supabase.auth.getSession()
        const accessToken = sessionData.session?.access_token
        if (accessToken) {
            const localRes = await fetch('/api/superadmin-usage-stats', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${accessToken}`,
                },
                body: JSON.stringify({
                    dias_actividade: diasActividade,
                    limite_escolas: limiteEscolas,
                }),
            })
            if (localRes.ok) {
                const payload = await localRes.json()
                if (payload?.success !== false && payload?.resumo) {
                    return normalizeUsageStatsPayload(payload)
                }
            }
        }
    } catch {
        // Not running behind Vite middleware — continue
    }

    console.warn('Using limited client fallback for usage stats (RLS may hide turmas/alunos/notas)')
    return fetchSuperAdminUsageStatsClientFallback(options)
}

/**
 * Fetch system-wide statistics for SUPERADMIN dashboard
 */
function summarizeEntityRows(
    rows: Array<{ ativo?: boolean | null; bloqueado?: boolean | null }> | null | undefined
) {
    const list = rows || []
    return {
        total: list.length,
        ativas: list.filter(e => e.ativo && !e.bloqueado).length,
        inativas: list.filter(e => !e.ativo && !e.bloqueado).length,
        bloqueadas: list.filter(e => Boolean(e.bloqueado)).length,
    }
}

export async function fetchSuperAdminStats(): Promise<SuperAdminStats> {
    try {
        const [
            { data: escolas, error: escolasError },
            { data: direcoesMunicipais, error: dmError },
            { data: direcoesProvinciais, error: dpError },
            { data: licencas, error: licError },
        ] = await Promise.all([
            supabase.from('escolas').select('id, provincia, municipio, ativo, bloqueado, created_at'),
            supabase.from('direcoes_municipais').select('id, ativo, bloqueado, created_at'),
            supabase.from('direcoes_provinciais').select('id, ativo, bloqueado, created_at'),
            supabase.from('licencas').select('id, estado'),
        ])

        if (escolasError) throw escolasError
        // Direções / licenças: não derrubar o dashboard se RLS ou tabela falhar
        if (dmError) console.warn('Stats direções municipais:', dmError.message)
        if (dpError) console.warn('Stats direções provinciais:', dpError.message)
        if (licError) console.warn('Stats licenças:', licError.message)

        const total_escolas = escolas?.length || 0
        const escolas_ativas = escolas?.filter(e => e.ativo && !e.bloqueado).length || 0
        const escolas_inativas = escolas?.filter(e => !e.ativo && !e.bloqueado).length || 0
        const escolas_bloqueadas = escolas?.filter(e => e.bloqueado).length || 0

        // Calculate statistics by province
        const estatisticas_por_provincia: Record<string, number> = {}
        escolas?.forEach(escola => {
            const provincia = escola.provincia || 'Desconhecido'
            estatisticas_por_provincia[provincia] = (estatisticas_por_provincia[provincia] || 0) + 1
        })

        // Calculate statistics by municipality
        const estatisticas_por_municipio: Record<string, number> = {}
        escolas?.forEach(escola => {
            const municipio = escola.municipio || 'Desconhecido'
            estatisticas_por_municipio[municipio] = (estatisticas_por_municipio[municipio] || 0) + 1
        })

        // Calculate monthly growth (last 12 months) — escolas + direções
        const crescimento_mensal: Array<{ mes: string; ano: number; total: number }> = []
        const now = new Date()
        const allEntities = [
            ...(escolas || []),
            ...(direcoesMunicipais || []),
            ...(direcoesProvinciais || []),
        ]

        for (let i = 11; i >= 0; i--) {
            const date = new Date(now.getFullYear(), now.getMonth() - i, 1)
            const mes = date.toLocaleString('pt-AO', { month: 'short' })
            const ano = date.getFullYear()

            const total = allEntities.filter(e => {
                const createdDate = new Date(e.created_at)
                return createdDate.getFullYear() === ano &&
                    createdDate.getMonth() === date.getMonth()
            }).length

            crescimento_mensal.push({ mes, ano, total })
        }

        return {
            total_escolas,
            escolas_ativas,
            escolas_inativas,
            escolas_bloqueadas,
            estatisticas_por_provincia,
            estatisticas_por_municipio,
            crescimento_mensal,
            direcoes_municipais: summarizeEntityRows(direcoesMunicipais),
            direcoes_provinciais: summarizeEntityRows(direcoesProvinciais),
            licencas: {
                total: licencas?.length || 0,
                ativas: licencas?.filter(l => l.estado === 'ativa').length || 0,
                expiradas: licencas?.filter(l => l.estado === 'expirada').length || 0,
                suspensas: licencas?.filter(l => l.estado === 'suspensa').length || 0,
            },
        }
    } catch (error) {
        console.error('Error fetching SUPERADMIN stats:', error)
        throw error
    }
}

/**
 * Fetch all escolas with optional filters
 */
export async function fetchAllEscolas(filters?: {
    ativo?: boolean
    bloqueado?: boolean
    provincia?: string
    municipio?: string
    search?: string
    needsAttention?: boolean
}): Promise<Escola[]> {
    try {
        let query = supabase.from('escolas').select('*')

        // If needsAttention filter is active, we need to fetch schools that are inactive OR blocked
        if (filters?.needsAttention) {
            // Use OR filter: ativo = false OR bloqueado = true
            query = query.or('ativo.eq.false,bloqueado.eq.true')
        } else {
            if (filters?.ativo !== undefined) {
                query = query.eq('ativo', filters.ativo)
            }

            if (filters?.bloqueado !== undefined) {
                query = query.eq('bloqueado', filters.bloqueado)
            }
        }

        if (filters?.provincia) {
            query = query.eq('provincia', filters.provincia)
        }

        if (filters?.municipio) {
            query = query.eq('municipio', filters.municipio)
        }

        if (filters?.search) {
            query = query.or(`nome.ilike.%${filters.search}%,codigo_escola.ilike.%${filters.search}%`)
        }

        const { data, error } = await query.order('created_at', { ascending: false })

        if (error) throw error

        return data || []
    } catch (error) {
        console.error('Error fetching escolas:', error)
        throw error
    }
}


/**
 * Activate a school
 */
export async function activateEscola(escolaId: string): Promise<void> {
    try {
        const { error } = await supabase
            .from('escolas')
            .update({ ativo: true })
            .eq('id', escolaId)

        if (error) throw error

        // Log the action
        await logSuperAdminAction('ACTIVATE_ESCOLA', escolaId, {
            action: 'Escola activated',
            escola_id: escolaId
        })
    } catch (error) {
        console.error('Error activating escola:', error)
        throw error
    }
}

/**
 * Deactivate a school
 */
export async function deactivateEscola(escolaId: string): Promise<void> {
    try {
        const { error } = await supabase
            .from('escolas')
            .update({ ativo: false })
            .eq('id', escolaId)

        if (error) throw error

        // Log the action
        await logSuperAdminAction('DEACTIVATE_ESCOLA', escolaId, {
            action: 'Escola deactivated',
            escola_id: escolaId
        })
    } catch (error) {
        console.error('Error deactivating escola:', error)
        throw error
    }
}

/**
 * Block a school with reason (uses RPC to bypass RLS)
 */
export async function blockEscola(escolaId: string, motivo: string): Promise<void> {
    console.log('🚫 blockEscola called with ID:', escolaId)

    try {
        const { data, error } = await supabase.rpc('superadmin_block_escola', {
            p_escola_id: escolaId,
            p_motivo: motivo
        })

        console.log('📝 Block result:', data, 'error:', error)

        if (error) {
            console.error('❌ Supabase RPC error:', error)
            throw error
        }

        if (data && !data.success) {
            throw new Error(data.error || 'Erro ao bloquear escola')
        }

        // Log the action
        await logSuperAdminAction('BLOCK_ESCOLA', escolaId, {
            action: 'Escola blocked',
            escola_id: escolaId,
            motivo: motivo
        })

        console.log('✅ Block operation completed')
    } catch (error) {
        console.error('❌ Error blocking escola:', error)
        throw error
    }
}

/**
 * Unblock a school (uses RPC to bypass RLS)
 */
export async function unblockEscola(escolaId: string): Promise<void> {
    console.log('🔓 unblockEscola called with ID:', escolaId)

    try {
        const { data, error } = await supabase.rpc('superadmin_unblock_escola', {
            p_escola_id: escolaId
        })

        console.log('📝 Unblock result:', data, 'error:', error)

        if (error) {
            console.error('❌ Supabase RPC error:', error)
            throw error
        }

        if (data && !data.success) {
            throw new Error(data.error || 'Erro ao desbloquear escola')
        }

        // Log the action
        await logSuperAdminAction('UNBLOCK_ESCOLA', escolaId, {
            action: 'Escola unblocked',
            escola_id: escolaId
        })

        console.log('✅ Unblock operation completed')
    } catch (error) {
        console.error('❌ Error unblocking escola:', error)
        throw error
    }
}



/**
 * Log SUPERADMIN action to audit table
 */
export async function logSuperAdminAction(
    actionType: string,
    escolaId: string | null,
    details: Record<string, any>
): Promise<void> {
    try {
        const { data, error } = await supabase.rpc('log_superadmin_action', {
            p_action_type: actionType,
            p_target_escola_id: escolaId,
            p_action_details: details
        })

        if (error) {
            console.error('Error logging SUPERADMIN action:', actionType, error)
            // Don't throw - logging failure shouldn't break the main operation
            return
        }
        if (!data) {
            console.warn('log_superadmin_action returned empty id for', actionType)
        }
    } catch (error) {
        console.error('Error logging SUPERADMIN action:', actionType, error)
        // Don't throw - logging failure shouldn't break the main operation
    }
}

/**
 * Fetch SUPERADMIN audit log with filters
 * Prefers SECURITY DEFINER RPC to avoid empty lists from RLS/role_cache issues.
 */
export async function fetchSuperAdminAuditLog(filters?: {
    actionType?: string
    actionTypePrefix?: string
    escolaId?: string
    startDate?: string
    endDate?: string
    limit?: number
}): Promise<SuperAdminAction[]> {
    try {
        const { data: rpcData, error: rpcError } = await supabase.rpc('listar_superadmin_actions', {
            p_action_type: filters?.actionType || null,
            p_action_type_prefix: filters?.actionTypePrefix || null,
            p_escola_id: filters?.escolaId || null,
            p_limit: filters?.limit ?? 100,
        })

        if (!rpcError && Array.isArray(rpcData)) {
            let rows = rpcData as SuperAdminAction[]
            if (filters?.startDate) {
                rows = rows.filter(r => r.created_at >= filters.startDate!)
            }
            if (filters?.endDate) {
                rows = rows.filter(r => r.created_at <= filters.endDate!)
            }
            return rows
        }

        if (rpcError) {
            console.warn('listar_superadmin_actions unavailable, falling back to direct query:', rpcError.message)
        }

        let query = supabase
            .from('superadmin_actions')
            .select('*')
            .order('created_at', { ascending: false })

        if (filters?.actionType) {
            query = query.eq('action_type', filters.actionType)
        } else if (filters?.actionTypePrefix) {
            query = query.ilike('action_type', `%${filters.actionTypePrefix}%`)
        }

        if (filters?.escolaId) {
            query = query.eq('target_escola_id', filters.escolaId)
        }

        if (filters?.startDate) {
            query = query.gte('created_at', filters.startDate)
        }

        if (filters?.endDate) {
            query = query.lte('created_at', filters.endDate)
        }

        if (filters?.limit) {
            query = query.limit(filters.limit)
        }

        const { data, error } = await query

        if (error) throw error

        return data || []
    } catch (error) {
        console.error('Error fetching audit log:', error)
        throw error
    }
}

/**
 * Update escola details (SUPERADMIN only)
 */
export async function updateEscola(
    escolaId: string,
    updates: Partial<Escola>
): Promise<void> {
    try {
        // Get current escola data for logging
        const { data: currentEscola } = await supabase
            .from('escolas')
            .select('*')
            .eq('id', escolaId)
            .single()

        const { error } = await supabase
            .from('escolas')
            .update(updates)
            .eq('id', escolaId)

        if (error) throw error

        // Log the action
        await logSuperAdminAction('EDIT_ESCOLA', escolaId, {
            action: 'Escola details updated',
            escola_id: escolaId,
            before: currentEscola,
            after: updates
        })
    } catch (error) {
        console.error('Error updating escola:', error)
        throw error
    }
}

type DeleteEscolaResult = {
    success: boolean
    backup_id?: string
    message?: string
    error?: string
    deleted_auth_users?: number
}

function isAgtValidReceiptBlock(message?: string | null): boolean {
    if (!message) return false
    return (
        message.includes('Não é permitido apagar recibos válidos') ||
        message.includes('AGT Security')
    )
}

/**
 * Prepare school deletion when AGT forbids deleting valid tuition receipts:
 * annul valid receipts, then delete all school receipts.
 */
async function clearEscolaPagamentosPropinasForDelete(escolaId: string, motivo: string): Promise<void> {
    const { data: validos, error: listErr } = await supabase
        .from('pagamentos_propinas')
        .select('id')
        .eq('escola_id', escolaId)
        .eq('estado', 'valido')
    if (listErr) throw listErr

    const validIds = (validos || []).map((row) => row.id as string)
    if (validIds.length > 0) {
        const { error: fkErr } = await supabase
            .from('pagamentos_propinas')
            .update({ registado_por: null })
            .in('id', validIds)
        if (fkErr) throw fkErr

        const { data: sessionData } = await supabase.auth.getSession()
        const { error: anulErr } = await supabase
            .from('pagamentos_propinas')
            .update({
                estado: 'anulado',
                motivo_anulacao: `Anulado automaticamente na eliminação da escola. Motivo: ${motivo}`,
                data_anulacao: new Date().toISOString(),
                anulado_por: sessionData.session?.user?.id ?? null,
            })
            .in('id', validIds)
        if (anulErr) throw anulErr
    }

    const { error: delErr } = await supabase
        .from('pagamentos_propinas')
        .delete()
        .eq('escola_id', escolaId)
    if (delErr) throw delErr

    // Trigger AGT antigo com RETURN NEW no DELETE pode "aceitar" o delete sem remover linhas
    const { count: remaining, error: countErr } = await supabase
        .from('pagamentos_propinas')
        .select('id', { count: 'exact', head: true })
        .eq('escola_id', escolaId)
    if (countErr) throw countErr
    if ((remaining || 0) > 0) {
        throw new Error(
            'Não foi possível remover recibos de propinas (trigger AGT desactualizado). Aplique a migração 20261210_fix_delete_escola_agt_recibos.sql no SQL Editor do Supabase e tente novamente.'
        )
    }
}

/**
 * Delete a school with optional backup.
 * Also removes the school responsável and exclusive school user auth accounts.
 *
 * Order:
 * 1) Local Vite API /api/superadmin-delete-escola (dev)
 * 2) Edge Function superadmin-delete-escola
 * 3) RPC backup_and_delete_escola (production after migration 20261102)
 *
 * If any path fails on AGT valid-receipt protection, receipts are annulled/removed and the path is retried.
 */
export async function deleteEscola(
    escolaId: string,
    motivo: string,
    createBackup: boolean = true
): Promise<DeleteEscolaResult> {
    try {
        const body = {
            escola_id: escolaId,
            motivo,
            create_backup: createBackup,
        }

        const invokeLocalApi = async (): Promise<DeleteEscolaResult | null> => {
            try {
                const { data: sessionData } = await supabase.auth.getSession()
                const accessToken = sessionData.session?.access_token
                if (!accessToken) return null

                const localRes = await fetch('/api/superadmin-delete-escola', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${accessToken}`,
                    },
                    body: JSON.stringify(body),
                })
                if (!localRes.ok) return null
                return (await localRes.json()) as DeleteEscolaResult
            } catch {
                return null
            }
        }

        const invokeEdge = async (): Promise<DeleteEscolaResult | 'unavailable' | null> => {
            const { data: fnData, error: fnError } = await supabase.functions.invoke(
                'superadmin-delete-escola',
                { body }
            )
            if (fnError) {
                console.warn('superadmin-delete-escola unavailable, falling back to RPC:', fnError.message)
                return 'unavailable'
            }
            if (!fnData) return null
            return fnData as DeleteEscolaResult
        }

        const runRpc = async () =>
            supabase.rpc('backup_and_delete_escola', {
                p_escola_id: escolaId,
                p_motivo: motivo,
                p_create_backup: createBackup,
            })

        // 1) Dev API (Vite middleware)
        let localPayload = await invokeLocalApi()
        if (localPayload?.success) return localPayload
        if (localPayload?.success === false && isAgtValidReceiptBlock(localPayload.error)) {
            await clearEscolaPagamentosPropinasForDelete(escolaId, motivo)
            localPayload = await invokeLocalApi()
            if (localPayload?.success) return localPayload
        }
        if (localPayload?.success === false && localPayload.error) {
            return localPayload
        }

        // 2) Edge Function
        let edgePayload = await invokeEdge()
        if (edgePayload && edgePayload !== 'unavailable') {
            if (edgePayload.success) {
                return {
                    success: true,
                    backup_id: edgePayload.backup_id,
                    message: edgePayload.message,
                    deleted_auth_users: edgePayload.deleted_auth_users,
                }
            }
            if (edgePayload.success === false && isAgtValidReceiptBlock(edgePayload.error)) {
                await clearEscolaPagamentosPropinasForDelete(escolaId, motivo)
                edgePayload = await invokeEdge()
                if (edgePayload && edgePayload !== 'unavailable' && edgePayload.success) {
                    return {
                        success: true,
                        backup_id: edgePayload.backup_id,
                        message: edgePayload.message,
                        deleted_auth_users: edgePayload.deleted_auth_users,
                    }
                }
            }
            if (edgePayload && edgePayload !== 'unavailable' && edgePayload.success === false) {
                return {
                    success: false,
                    error: edgePayload.error || 'Erro ao eliminar escola',
                }
            }
        }

        // 3) RPC fallback
        let { data, error } = await runRpc()
        const rpcErrorText =
            error?.message ||
            (data && typeof data === 'object' && (data as DeleteEscolaResult).success === false
                ? (data as DeleteEscolaResult).error
                : null)

        if (isAgtValidReceiptBlock(rpcErrorText)) {
            await clearEscolaPagamentosPropinasForDelete(escolaId, motivo)
            ;({ data, error } = await runRpc())
        }

        if (error) throw error

        return data as DeleteEscolaResult
    } catch (error) {
        console.error('Error deleting escola:', error)
        throw error
    }
}

/**
 * Fetch all escola backups
 */
export async function fetchEscolaBackups(filters?: {
    limit?: number
    includeRestored?: boolean
}): Promise<EscolaBackup[]> {
    try {
        const { data, error } = await supabase.rpc('fetch_escola_backups', {
            p_limit: filters?.limit || 50,
            p_include_restored: filters?.includeRestored || false
        })

        if (error) throw error

        return data || []
    } catch (error) {
        console.error('Error fetching escola backups:', error)
        throw error
    }
}

/**
 * Restore a school from backup
 */
export async function restoreEscola(
    backupId: string
): Promise<{ success: boolean; escola_id?: string; message?: string; error?: string }> {
    try {
        const { data, error } = await supabase.rpc('restore_escola_from_backup', {
            p_backup_id: backupId
        })

        if (error) throw error

        return data as { success: boolean; escola_id?: string; message?: string; error?: string }
    } catch (error) {
        console.error('Error restoring escola:', error)
        throw error
    }
}

// ============================================
// DIREÇÃO MUNICIPAL MANAGEMENT FUNCTIONS
// ============================================

export interface DirecaoMunicipal {
    id: string
    user_id: string | null
    nome: string
    provincia: string
    municipio: string
    email: string
    telefone: string | null
    cargo: string
    numero_funcionario: string | null
    ativo: boolean
    bloqueado: boolean
    bloqueado_motivo: string | null
    bloqueado_em: string | null
    bloqueado_por: string | null
    created_at: string
    updated_at: string
}

/**
 * Fetch all direções municipais with optional filters
 */
export async function fetchAllDirecoesMunicipais(filters?: {
    ativo?: boolean
    bloqueado?: boolean
    provincia?: string
    municipio?: string
    search?: string
    needsAttention?: boolean
}): Promise<DirecaoMunicipal[]> {
    try {
        // Log session info for debugging RLS issues
        const { data: { user } } = await supabase.auth.getUser()
        console.log('🔐 fetchAllDirecoesMunicipais - Current user:', user?.id)

        let query = supabase.from('direcoes_municipais').select('*')

        if (filters?.needsAttention) {
            // Needs attention: inactive OR blocked
            query = query.or('ativo.eq.false,bloqueado.eq.true')
        } else {
            if (filters?.ativo !== undefined) {
                query = query.eq('ativo', filters.ativo)
            }

            if (filters?.bloqueado !== undefined) {
                query = query.eq('bloqueado', filters.bloqueado)
            }
        }

        if (filters?.provincia) {
            query = query.eq('provincia', filters.provincia)
        }

        if (filters?.municipio) {
            query = query.eq('municipio', filters.municipio)
        }

        if (filters?.search) {
            query = query.or(`nome.ilike.%${filters.search}%,municipio.ilike.%${filters.search}%,provincia.ilike.%${filters.search}%,email.ilike.%${filters.search}%`)
        }

        const { data, error } = await query.order('created_at', { ascending: false })

        console.log('🔍 fetchAllDirecoesMunicipais result:', { data, error, filters })

        if (error) throw error

        return data || []
    } catch (error) {
        console.error('❌ Error fetching direções municipais:', error)
        throw error
    }
}

/**
 * Activate a direção municipal.
 * If there is no valid license yet, keep the account active but blocked
 * so the next login opens the subscription / payment modal.
 */
export async function activateDirecaoMunicipal(direcaoId: string): Promise<void> {
    try {
        const { error: approveError } = await supabase.rpc('aprovar_direcao_municipal', {
            p_direcao_id: direcaoId,
            p_aprovar: true,
            p_motivo_rejeicao: null,
        })

        if (approveError) {
            console.warn('aprovar_direcao_municipal unavailable, using direct activate:', approveError.message)
            const { error } = await supabase
                .from('direcoes_municipais')
                .update({ ativo: true })
                .eq('id', direcaoId)
            if (error) throw error
        }

        const licenseBlock = await direcaoNeedsSubscriptionBlock('DIRECAO_MUNICIPAL', direcaoId)
        if (licenseBlock) {
            const { error: blockError } = await supabase
                .from('direcoes_municipais')
                .update({
                    bloqueado: true,
                    bloqueado_motivo: licenseBlock,
                    bloqueado_em: new Date().toISOString(),
                })
                .eq('id', direcaoId)
            if (blockError) throw blockError
        }

        await logSuperAdminAction('ACTIVATE_DIRECAO_MUNICIPAL', null, {
            action: 'Direção Municipal activated',
            direcao_id: direcaoId,
            pending_subscription: Boolean(licenseBlock),
        })
    } catch (error) {
        console.error('Error activating direção municipal:', error)
        throw error
    }
}

/**
 * Deactivate a direção municipal
 */
export async function deactivateDirecaoMunicipal(direcaoId: string): Promise<void> {
    try {
        const { error } = await supabase
            .from('direcoes_municipais')
            .update({ ativo: false })
            .eq('id', direcaoId)

        if (error) throw error

        // Log the action
        await logSuperAdminAction('DEACTIVATE_DIRECAO_MUNICIPAL', null, {
            action: 'Direção Municipal deactivated',
            direcao_id: direcaoId
        })
    } catch (error) {
        console.error('Error deactivating direção municipal:', error)
        throw error
    }
}

/**
 * Block a direção municipal with reason
 */
export async function blockDirecaoMunicipal(direcaoId: string, motivo: string): Promise<void> {
    try {
        const { data: { user } } = await supabase.auth.getUser()

        const { error } = await supabase
            .from('direcoes_municipais')
            .update({
                bloqueado: true,
                bloqueado_motivo: motivo,
                bloqueado_em: new Date().toISOString(),
                bloqueado_por: user?.id
            })
            .eq('id', direcaoId)

        if (error) throw error

        // Log the action
        await logSuperAdminAction('BLOCK_DIRECAO_MUNICIPAL', null, {
            action: 'Direção Municipal blocked',
            direcao_id: direcaoId,
            motivo: motivo
        })
    } catch (error) {
        console.error('Error blocking direção municipal:', error)
        throw error
    }
}

/**
 * Unblock a direção municipal
 */
export async function unblockDirecaoMunicipal(direcaoId: string): Promise<void> {
    try {
        const { error } = await supabase
            .from('direcoes_municipais')
            .update({
                bloqueado: false,
                bloqueado_motivo: null,
                bloqueado_em: null,
                bloqueado_por: null
            })
            .eq('id', direcaoId)

        if (error) throw error

        // Log the action
        await logSuperAdminAction('UNBLOCK_DIRECAO_MUNICIPAL', null, {
            action: 'Direção Municipal unblocked',
            direcao_id: direcaoId
        })
    } catch (error) {
        console.error('Error unblocking direção municipal:', error)
        throw error
    }
}

// ============================================
// DIREÇÃO PROVINCIAL MANAGEMENT FUNCTIONS
// ============================================

export interface DirecaoProvincial {
    id: string
    user_id: string | null
    nome: string
    provincia: string
    email: string
    telefone: string | null
    cargo: string
    numero_funcionario: string | null
    ativo: boolean
    bloqueado: boolean
    bloqueado_motivo: string | null
    bloqueado_em: string | null
    bloqueado_por: string | null
    created_at: string
    updated_at: string
}

/**
 * Fetch all direções provinciais with optional filters
 */
export async function fetchAllDirecoesProvinciais(filters?: {
    ativo?: boolean
    bloqueado?: boolean
    provincia?: string
    search?: string
    needsAttention?: boolean
}): Promise<DirecaoProvincial[]> {
    try {
        // Log session info for debugging RLS issues
        const { data: { user } } = await supabase.auth.getUser()
        console.log('🔐 fetchAllDirecoesProvinciais - Current user:', user?.id)

        let query = supabase.from('direcoes_provinciais').select('*')

        if (filters?.needsAttention) {
            // Needs attention: inactive OR blocked
            query = query.or('ativo.eq.false,bloqueado.eq.true')
        } else {
            if (filters?.ativo !== undefined) {
                query = query.eq('ativo', filters.ativo)
            }

            if (filters?.bloqueado !== undefined) {
                query = query.eq('bloqueado', filters.bloqueado)
            }
        }

        if (filters?.provincia) {
            query = query.eq('provincia', filters.provincia)
        }

        if (filters?.search) {
            query = query.or(`nome.ilike.%${filters.search}%,provincia.ilike.%${filters.search}%,email.ilike.%${filters.search}%`)
        }

        const { data, error } = await query.order('created_at', { ascending: false })

        console.log('🔍 fetchAllDirecoesProvinciais result:', { data, error, filters })

        if (error) throw error

        return data || []
    } catch (error) {
        console.error('❌ Error fetching direções provinciais:', error)
        throw error
    }
}

/**
 * Activate a direção provincial.
 * If there is no valid license yet, keep the account active but blocked
 * so the next login opens the subscription / payment modal.
 */
export async function activateDirecaoProvincial(direcaoId: string): Promise<void> {
    try {
        const { error: approveError } = await supabase.rpc('aprovar_direcao_provincial', {
            p_direcao_id: direcaoId,
            p_aprovar: true,
            p_motivo_rejeicao: null,
        })

        if (approveError) {
            console.warn('aprovar_direcao_provincial unavailable, using direct activate:', approveError.message)
            const { error } = await supabase
                .from('direcoes_provinciais')
                .update({ ativo: true })
                .eq('id', direcaoId)
            if (error) throw error
        }

        const licenseBlock = await direcaoNeedsSubscriptionBlock('DIRECAO_PROVINCIAL', direcaoId)
        if (licenseBlock) {
            const { error: blockError } = await supabase
                .from('direcoes_provinciais')
                .update({
                    bloqueado: true,
                    bloqueado_motivo: licenseBlock,
                    bloqueado_em: new Date().toISOString(),
                })
                .eq('id', direcaoId)
            if (blockError) throw blockError
        }

        await logSuperAdminAction('ACTIVATE_DIRECAO_PROVINCIAL', null, {
            action: 'Direção Provincial activated',
            direcao_id: direcaoId,
            pending_subscription: Boolean(licenseBlock),
        })
    } catch (error) {
        console.error('Error activating direção provincial:', error)
        throw error
    }
}

/**
 * Deactivate a direção provincial
 */
export async function deactivateDirecaoProvincial(direcaoId: string): Promise<void> {
    try {
        const { error } = await supabase
            .from('direcoes_provinciais')
            .update({ ativo: false })
            .eq('id', direcaoId)

        if (error) throw error

        // Log the action
        await logSuperAdminAction('DEACTIVATE_DIRECAO_PROVINCIAL', null, {
            action: 'Direção Provincial deactivated',
            direcao_id: direcaoId
        })
    } catch (error) {
        console.error('Error deactivating direção provincial:', error)
        throw error
    }
}

/**
 * Block a direção provincial with reason
 */
export async function blockDirecaoProvincial(direcaoId: string, motivo: string): Promise<void> {
    try {
        const { data: { user } } = await supabase.auth.getUser()

        const { error } = await supabase
            .from('direcoes_provinciais')
            .update({
                bloqueado: true,
                bloqueado_motivo: motivo,
                bloqueado_em: new Date().toISOString(),
                bloqueado_por: user?.id
            })
            .eq('id', direcaoId)

        if (error) throw error

        // Log the action
        await logSuperAdminAction('BLOCK_DIRECAO_PROVINCIAL', null, {
            action: 'Direção Provincial blocked',
            direcao_id: direcaoId,
            motivo: motivo
        })
    } catch (error) {
        console.error('Error blocking direção provincial:', error)
        throw error
    }
}

/**
 * Unblock a direção provincial
 */
export async function unblockDirecaoProvincial(direcaoId: string): Promise<void> {
    try {
        const { error } = await supabase
            .from('direcoes_provinciais')
            .update({
                bloqueado: false,
                bloqueado_motivo: null,
                bloqueado_em: null,
                bloqueado_por: null
            })
            .eq('id', direcaoId)

        if (error) throw error

        // Log the action
        await logSuperAdminAction('UNBLOCK_DIRECAO_PROVINCIAL', null, {
            action: 'Direção Provincial unblocked',
            direcao_id: direcaoId
        })
    } catch (error) {
        console.error('Error unblocking direção provincial:', error)
        throw error
    }
}

// ============================================
// BROADCAST NOTIFICATIONS
// ============================================

export type SuperAdminNotifAudience =
    | 'escolas'
    | 'direcoes_municipais'
    | 'direcoes_provinciais'

export interface SuperAdminBroadcastResult {
    success: boolean
    enviadas: number
    escolas: number
    direcoes_municipais: number
    direcoes_provinciais: number
    message?: string
    error?: string
}

export interface SuperAdminAudienceCounts {
    escolas: number
    direcoes_municipais: number
    direcoes_provinciais: number
}

export interface SuperAdminNotifTarget {
    id: string
    nome: string
    subtitle: string
    tipo: SuperAdminNotifAudience
}

export interface SuperAdminNotifTargets {
    escolas: SuperAdminNotifTarget[]
    direcoes_municipais: SuperAdminNotifTarget[]
    direcoes_provinciais: SuperAdminNotifTarget[]
}

/**
 * Lista destinatários activos (exclui seeds) para selecção particular.
 */
export async function fetchSuperAdminNotificationTargets(): Promise<SuperAdminNotifTargets> {
    const [escolasRes, dmRes, dpRes] = await Promise.all([
        supabase
            .from('escolas')
            .select('id, nome, codigo_escola, provincia, municipio, configuracoes, user_id, ativo, bloqueado')
            .eq('ativo', true)
            .eq('bloqueado', false)
            .order('nome', { ascending: true }),
        supabase
            .from('direcoes_municipais')
            .select('id, nome, email, numero_funcionario, provincia, municipio, user_id, ativo, bloqueado')
            .eq('ativo', true)
            .eq('bloqueado', false)
            .order('nome', { ascending: true }),
        supabase
            .from('direcoes_provinciais')
            .select('id, nome, email, numero_funcionario, provincia, user_id, ativo, bloqueado')
            .eq('ativo', true)
            .eq('bloqueado', false)
            .order('nome', { ascending: true }),
    ])

    if (escolasRes.error) throw escolasRes.error
    if (dmRes.error) throw dmRes.error
    if (dpRes.error) throw dpRes.error

    const escolasReais = (escolasRes.data || []).filter((e) => !isSeedEscola(e))
    const escolaIds = escolasReais.map((e) => e.id)
    const comPerfil = new Set<string>()

    if (escolaIds.length > 0) {
        const { data: profiles, error: profilesError } = await supabase
            .from('user_profiles')
            .select('escola_id')
            .eq('tipo_perfil', 'ESCOLA')
            .eq('ativo', true)
            .in('escola_id', escolaIds)

        if (profilesError) throw profilesError
        for (const p of profiles || []) {
            if (p.escola_id) comPerfil.add(p.escola_id)
        }
    }

    return {
        escolas: escolasReais
            .filter((e) => comPerfil.has(e.id) || Boolean(e.user_id))
            .map((e) => ({
                id: e.id,
                nome: e.nome,
                subtitle: [e.codigo_escola, e.municipio, e.provincia].filter(Boolean).join(' · '),
                tipo: 'escolas' as const,
            })),
        direcoes_municipais: (dmRes.data || [])
            .filter((d) => d.user_id && !isSeedDirecao(d))
            .map((d) => ({
                id: d.id,
                nome: d.nome,
                subtitle: [d.municipio, d.provincia, d.email].filter(Boolean).join(' · '),
                tipo: 'direcoes_municipais' as const,
            })),
        direcoes_provinciais: (dpRes.data || [])
            .filter((d) => d.user_id && !isSeedDirecao(d))
            .map((d) => ({
                id: d.id,
                nome: d.nome,
                subtitle: [d.provincia, d.email].filter(Boolean).join(' · '),
                tipo: 'direcoes_provinciais' as const,
            })),
    }
}

/**
 * Contagem aproximada de destinatários activos (exclui seeds).
 */
export async function fetchSuperAdminAudienceCounts(): Promise<SuperAdminAudienceCounts> {
    const targets = await fetchSuperAdminNotificationTargets()
    return {
        escolas: targets.escolas.length,
        direcoes_municipais: targets.direcoes_municipais.length,
        direcoes_provinciais: targets.direcoes_provinciais.length,
    }
}

/**
 * Envia notificação in-app para escolas / DMs / DPs (SUPERADMIN).
 * Sem IDs = broadcast por audiência; com IDs = envio particular.
 */
export async function broadcastSuperAdminNotification(params: {
    titulo: string
    mensagem: string
    audiencias: SuperAdminNotifAudience[]
    tipo?: string
    link?: string
    escolaIds?: string[]
    direcaoMunicipalIds?: string[]
    direcaoProvincialIds?: string[]
}): Promise<SuperAdminBroadcastResult> {
    const titulo = params.titulo.trim()
    const mensagem = params.mensagem.trim()
    const escolaIds = [...new Set((params.escolaIds || []).filter(Boolean))]
    const dmIds = [...new Set((params.direcaoMunicipalIds || []).filter(Boolean))]
    const dpIds = [...new Set((params.direcaoProvincialIds || []).filter(Boolean))]
    const hasParticular = escolaIds.length > 0 || dmIds.length > 0 || dpIds.length > 0

    const audiencias = [...new Set(params.audiencias)]
    if (escolaIds.length > 0 && !audiencias.includes('escolas')) audiencias.push('escolas')
    if (dmIds.length > 0 && !audiencias.includes('direcoes_municipais')) audiencias.push('direcoes_municipais')
    if (dpIds.length > 0 && !audiencias.includes('direcoes_provinciais')) audiencias.push('direcoes_provinciais')

    if (!titulo) {
        return { success: false, enviadas: 0, escolas: 0, direcoes_municipais: 0, direcoes_provinciais: 0, error: 'Indique um título.' }
    }
    if (!mensagem) {
        return { success: false, enviadas: 0, escolas: 0, direcoes_municipais: 0, direcoes_provinciais: 0, error: 'Indique a mensagem.' }
    }
    if (!hasParticular && audiencias.length === 0) {
        return { success: false, enviadas: 0, escolas: 0, direcoes_municipais: 0, direcoes_provinciais: 0, error: 'Seleccione pelo menos um destinatário.' }
    }
    if (hasParticular && escolaIds.length === 0 && dmIds.length === 0 && dpIds.length === 0) {
        return { success: false, enviadas: 0, escolas: 0, direcoes_municipais: 0, direcoes_provinciais: 0, error: 'Seleccione pelo menos uma entidade.' }
    }

    const { data, error } = await supabase.rpc('superadmin_broadcast_notification', {
        p_titulo: titulo,
        p_mensagem: mensagem,
        p_audiencias: audiencias,
        p_tipo: params.tipo || 'sistema',
        p_link: params.link || null,
        p_incluir_seeds: false,
        p_escola_ids: escolaIds.length > 0 ? escolaIds : null,
        p_direcao_municipal_ids: dmIds.length > 0 ? dmIds : null,
        p_direcao_provincial_ids: dpIds.length > 0 ? dpIds : null,
    })

    if (error) {
        console.error('superadmin_broadcast_notification:', error)
        return {
            success: false,
            enviadas: 0,
            escolas: 0,
            direcoes_municipais: 0,
            direcoes_provinciais: 0,
            error: error.message || 'Falha ao enviar notificações. Confirme se a migração foi aplicada.',
        }
    }

    const payload = (data || {}) as SuperAdminBroadcastResult
    return {
        success: payload.success !== false,
        enviadas: Number(payload.enviadas || 0),
        escolas: Number(payload.escolas || 0),
        direcoes_municipais: Number(payload.direcoes_municipais || 0),
        direcoes_provinciais: Number(payload.direcoes_provinciais || 0),
        message: payload.message,
        error: payload.error,
    }
}

// ============================================
// RECIBOS DE ASSINATURA / LICENÇA (SUPERADMIN)
// ============================================

export type SuperAdminReciboEstadoFilter =
    | 'sucesso'
    | 'pendente'
    | 'cancelado'
    | 'falha'
    | 'todos'

export interface SuperAdminReciboAssinatura {
    id: string
    licenca_id?: string | null
    escola_id?: string | null
    tipo_instituicao?: string | null
    instituicao_id?: string | null
    provider: string
    provider_transaction_id?: string | null
    valor: number
    estado: string
    metodo_pagamento?: string | null
    moeda?: string | null
    descricao?: string | null
    metadata?: Record<string, any> | null
    created_at: string
    updated_at?: string
    instituicao_nome?: string | null
    instituicao_codigo?: string | null
    plano?: string | null
    numero_documento?: string | null
    numero_recibo?: string | null
    agt_fr?: Record<string, any> | null
    escolas?: {
        id: string
        nome: string
        codigo_escola?: string | null
        endereco?: string | null
        telefone?: string | null
        email?: string | null
        municipio?: string | null
        provincia?: string | null
        configuracoes?: Record<string, any> | null
    } | null
    licencas?: {
        id: string
        plano?: string | null
        estado?: string | null
        data_inicio?: string | null
        data_fim?: string | null
    } | null
    direcao_municipal?: { id: string; nome: string } | null
    direcao_provincial?: { id: string; nome: string } | null
}

function normalizeSuperAdminReciboAssinatura(row: any): SuperAdminReciboAssinatura {
    const escola = row.escolas || null
    const dm = row.direcao_municipal || null
    const dp = row.direcao_provincial || null
    const licenca = row.licencas || null
    const meta = (row.metadata || {}) as Record<string, any>
    const agt = row.agt_fr || meta.agt_fr || null

    return {
        ...row,
        metadata: meta,
        agt_fr: agt,
        instituicao_nome:
            row.instituicao_nome ??
            escola?.nome ??
            dm?.nome ??
            dp?.nome ??
            null,
        instituicao_codigo: row.instituicao_codigo ?? escola?.codigo_escola ?? null,
        plano: row.plano ?? meta.plano ?? licenca?.plano ?? agt?.plano ?? null,
        numero_documento:
            row.numero_documento ??
            agt?.numero_documento ??
            meta.reference ??
            row.provider_transaction_id ??
            null,
        numero_recibo: row.numero_recibo ?? agt?.numero_recibo ?? null,
        escolas: escola,
        licencas: licenca,
        direcao_municipal: dm,
        direcao_provincial: dp,
    } as SuperAdminReciboAssinatura
}

/**
 * Lista facturas-recibo / pagamentos de assinatura das instituições.
 */
export async function fetchSuperAdminRecibos(filters?: {
    estado?: SuperAdminReciboEstadoFilter
    tipoInstituicao?: string
    search?: string
    limit?: number
}): Promise<SuperAdminReciboAssinatura[]> {
    const estado = filters?.estado ?? 'sucesso'
    const limit = filters?.limit ?? 100
    const search = filters?.search?.trim() || undefined

    try {
        const { data: rpcData, error: rpcError } = await supabase.rpc('listar_recibos_assinatura_admin', {
            p_estado: estado,
            p_tipo_instituicao: filters?.tipoInstituicao || null,
            p_search: search || null,
            p_limit: limit,
        })

        if (!rpcError && Array.isArray(rpcData)) {
            return rpcData.map(normalizeSuperAdminReciboAssinatura)
        }

        if (rpcError) {
            console.warn(
                'listar_recibos_assinatura_admin unavailable, falling back to direct query:',
                rpcError.message
            )
        }
    } catch (err) {
        console.warn('listar_recibos_assinatura_admin failed, falling back to direct query:', err)
    }

    let query = supabase
        .from('transacoes_pagamento')
        .select(`
            *,
            escolas(id, nome, codigo_escola, endereco, telefone, email, municipio, provincia, configuracoes),
            licencas(id, plano, estado, data_inicio, data_fim)
        `)
        .order('created_at', { ascending: false })
        .limit(search ? Math.max(limit, 300) : limit)

    if (estado !== 'todos') {
        query = query.eq('estado', estado)
    }
    if (filters?.tipoInstituicao) {
        query = query.eq('tipo_instituicao', filters.tipoInstituicao)
    }

    const { data, error } = await query
    if (error) throw error

    let rows = (data || []).map(normalizeSuperAdminReciboAssinatura)

    // Completar nomes DM/DP quando o join escolas não cobre
    const missingDm = rows.filter(
        (r) => r.tipo_instituicao === 'DIRECAO_MUNICIPAL' && r.instituicao_id && !r.instituicao_nome
    )
    const missingDp = rows.filter(
        (r) => r.tipo_instituicao === 'DIRECAO_PROVINCIAL' && r.instituicao_id && !r.instituicao_nome
    )

    if (missingDm.length > 0) {
        const ids = [...new Set(missingDm.map((r) => r.instituicao_id!).filter(Boolean))]
        const { data: dms } = await supabase.from('direcoes_municipais').select('id, nome').in('id', ids)
        const map = new Map((dms || []).map((d: any) => [d.id, d.nome]))
        rows = rows.map((r) =>
            r.tipo_instituicao === 'DIRECAO_MUNICIPAL' && r.instituicao_id && map.has(r.instituicao_id)
                ? { ...r, instituicao_nome: map.get(r.instituicao_id)! }
                : r
        )
    }

    if (missingDp.length > 0) {
        const ids = [...new Set(missingDp.map((r) => r.instituicao_id!).filter(Boolean))]
        const { data: dps } = await supabase.from('direcoes_provinciais').select('id, nome').in('id', ids)
        const map = new Map((dps || []).map((d: any) => [d.id, d.nome]))
        rows = rows.map((r) =>
            r.tipo_instituicao === 'DIRECAO_PROVINCIAL' && r.instituicao_id && map.has(r.instituicao_id)
                ? { ...r, instituicao_nome: map.get(r.instituicao_id)! }
                : r
        )
    }

    if (search) {
        const q = search.toLowerCase()
        rows = rows
            .filter((r) => {
                const hay = [
                    r.instituicao_nome,
                    r.instituicao_codigo,
                    r.numero_documento,
                    r.numero_recibo,
                    r.plano,
                    r.descricao,
                    r.provider_transaction_id,
                    r.metadata?.reference,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase()
                return hay.includes(q)
            })
            .slice(0, limit)
    }

    return rows
}

/**
 * Elimina um pagamento / factura-recibo de assinatura (SUPERADMIN).
 */
export async function eliminarReciboSuperAdmin(reciboId: string, motivo: string): Promise<void> {
    const motivoTrim = motivo.trim()
    if (motivoTrim.length < 5) {
        throw new Error('É obrigatório indicar um motivo válido (mínimo 5 caracteres).')
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc('superadmin_eliminar_recibo_assinatura', {
        p_id: reciboId,
        p_motivo: motivoTrim,
    })

    if (!rpcError && rpcData) {
        return
    }

    if (rpcError && !/schema cache|could not find|does not exist|PGRST202/i.test(rpcError.message || '')) {
        throw new Error(rpcError.message || 'Erro ao eliminar recibo de assinatura')
    }

    const { data: existing, error: fetchError } = await supabase
        .from('transacoes_pagamento')
        .select('*')
        .eq('id', reciboId)
        .single()

    if (fetchError) throw fetchError

    const { error: deleteError } = await supabase
        .from('transacoes_pagamento')
        .delete()
        .eq('id', reciboId)

    if (deleteError) {
        throw new Error(
            deleteError.message.includes('policy') || deleteError.code === '42501'
                ? 'Eliminação bloqueada pela política RLS. Aplique a migration: npm run db:apply-superadmin-recibos'
                : deleteError.message
        )
    }

    const escolaId =
        existing.escola_id ||
        (existing.tipo_instituicao === 'ESCOLA' ? existing.instituicao_id : null)

    await logSuperAdminAction('DELETE_RECIBO_ASSINATURA', escolaId, {
        transacao_id: reciboId,
        valor: existing.valor,
        estado_anterior: existing.estado,
        numero_documento: existing.metadata?.agt_fr?.numero_documento || existing.metadata?.reference,
        motivo: motivoTrim,
        via: 'direct',
    })
}

/**
 * Persiste metadados FR na transação e devolve a linha actualizada.
 */
export async function persistLicenseFrMetaOnTransaction(
    transacaoId: string,
    frMeta: Record<string, any>,
    currentMetadata?: Record<string, any> | null
): Promise<Record<string, any>> {
    const nextMeta = {
        ...(currentMetadata || {}),
        agt_fr: frMeta,
        plano: frMeta.plano || currentMetadata?.plano,
    }

    const { error } = await supabase
        .from('transacoes_pagamento')
        .update({ metadata: nextMeta })
        .eq('id', transacaoId)

    if (error) throw error
    return nextMeta
}
