/**
 * Modo de teste (trial) — 5 dias.
 * Escolas: dados demo + quotas. DM/DP: só acesso temporal (sem seed).
 */

import { supabase } from '../lib/supabaseClient'
import type { EscolaConfiguracoes, TipoInstituicaoAssinatura } from '../types'
import { useTrialUiStore } from '../stores/trialUiStore'

const TRIAL_TIPOS: TipoInstituicaoAssinatura[] = [
    'ESCOLA',
    'DIRECAO_MUNICIPAL',
    'DIRECAO_PROVINCIAL',
]

function normalizeTrialTipo(
    tipo?: TipoInstituicaoAssinatura | null
): TipoInstituicaoAssinatura {
    return tipo && TRIAL_TIPOS.includes(tipo) ? tipo : 'ESCOLA'
}

function instituicaoTable(tipo: TipoInstituicaoAssinatura): string {
    if (tipo === 'DIRECAO_MUNICIPAL') return 'direcoes_municipais'
    if (tipo === 'DIRECAO_PROVINCIAL') return 'direcoes_provinciais'
    return 'escolas'
}

export const TRIAL_DAYS = 5
export const TRIAL_TURMAS = 5
export const TRIAL_ALUNOS_POR_TURMA = 10
export const TRIAL_PROFESSORES_SEED = 5
/** Novos alunos permitidos no total da escola (todas as turmas), além do seed. */
export const TRIAL_EXTRA_ALUNOS = 2
export const TRIAL_EXTRA_PROFESSORES = 1
/** Novos funcionários permitidos, além do seed. */
export const TRIAL_EXTRA_FUNCIONARIOS = 2
/** Máximo de alunos distintos com notas (todas as turmas/classes). */
export const TRIAL_MAX_ALUNOS_COM_NOTAS = 5

export type TrialLimitKind = 'aluno' | 'professor' | 'funcionario' | 'nota'

export interface TrialConfig {
    ativo?: boolean
    usado?: boolean
    iniciado_em?: string
    data_inicio?: string
    data_fim?: string
    licenca_id?: string
    seed_concluido?: boolean
    dias?: number
    dados_purgados?: boolean
    dados_purgados_em?: string
    baseline?: {
        alunos?: number
        professores?: number
        funcionarios?: number
    }
    limites?: {
        extra_alunos?: number
        extra_professores?: number
        extra_funcionarios?: number
        alunos_com_notas?: number
    }
}

export class TrialLimitError extends Error {
    readonly kind: TrialLimitKind
    readonly code = 'TRIAL_LIMIT'

    constructor(kind: TrialLimitKind, message: string) {
        super(message)
        this.name = 'TrialLimitError'
        this.kind = kind
    }
}

export function readTrialConfig(
    configuracoes?: EscolaConfiguracoes | Record<string, unknown> | null
): TrialConfig | null {
    if (!configuracoes || typeof configuracoes !== 'object') return null
    const trial = (configuracoes as Record<string, unknown>).trial
    if (!trial || typeof trial !== 'object') return null
    return trial as TrialConfig
}

/** Trial activo (ainda dentro do prazo e marcado como activo). */
export function isTrialActive(
    configuracoes?: EscolaConfiguracoes | Record<string, unknown> | null
): boolean {
    const trial = readTrialConfig(configuracoes)
    if (!trial?.ativo || !trial?.usado) return false
    if (trial.dados_purgados) return false
    if (!trial.data_fim) return Boolean(trial.ativo)
    const fim = new Date(`${trial.data_fim}T23:59:59`)
    return fim.getTime() >= Date.now()
}

/** Licença simbólica do período de teste (valor <= 1). */
export function isTrialLicenseValor(valor: number | string | null | undefined): boolean {
    const n = Number(valor ?? 0)
    return Number.isFinite(n) && n > 0 && n <= 1
}

/**
 * Verifica no servidor se o trial ainda deve estar activo.
 * Se já existir licença paga, encerra o modo teste e devolve false.
 */
export async function resolveIsTrialActive(
    instituicaoId: string,
    configuracoes?: EscolaConfiguracoes | Record<string, unknown> | null,
    tipo: TipoInstituicaoAssinatura = 'ESCOLA'
): Promise<boolean> {
    if (!instituicaoId) return false
    if (!isTrialActive(configuracoes)) return false

    const resolvedTipo = normalizeTrialTipo(tipo)
    const { data: licenca } = await supabase
        .from('licencas')
        .select('id, valor, estado')
        .eq('tipo_instituicao', resolvedTipo)
        .eq('instituicao_id', instituicaoId)
        .eq('estado', 'ativa')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

    const valor = Number(licenca?.valor ?? 0)
    if (licenca && valor > 1) {
        if (resolvedTipo === 'ESCOLA') {
            await purgeTrialDemoDataIfNeeded(instituicaoId)
        }
        return false
    }

    return true
}

export function getTrialDaysRemaining(
    configuracoes?: EscolaConfiguracoes | Record<string, unknown> | null
): number {
    const trial = readTrialConfig(configuracoes)
    if (!trial?.data_fim) return 0
    const fim = new Date(`${trial.data_fim}T23:59:59`)
    const ms = fim.getTime() - Date.now()
    if (ms <= 0) return 0
    const days = Math.max(1, Math.ceil(ms / (1000 * 60 * 60 * 24)))
    const cap = trial.dias || TRIAL_DAYS
    return Math.min(days, cap)
}

async function instituicaoHasPaidLicenseHistory(
    instituicaoId: string,
    tipo: TipoInstituicaoAssinatura = 'ESCOLA'
): Promise<boolean> {
    const resolvedTipo = normalizeTrialTipo(tipo)

    const { data: byRpc, error: rpcError } = await supabase.rpc('instituicao_teve_licenca_paga', {
        p_tipo: resolvedTipo,
        p_instituicao_id: instituicaoId,
    })
    if (!rpcError && typeof byRpc === 'boolean') return byRpc

    const { data: paid } = await supabase
        .from('licencas')
        .select('id')
        .eq('tipo_instituicao', resolvedTipo)
        .eq('instituicao_id', instituicaoId)
        .gt('valor', 1)
        .limit(1)
        .maybeSingle()
    if (paid?.id) return true

    // Legacy escola rows may still be keyed only by escola_id
    if (resolvedTipo === 'ESCOLA') {
        const { data: legacy } = await supabase
            .from('licencas')
            .select('id')
            .eq('escola_id', instituicaoId)
            .gt('valor', 1)
            .limit(1)
            .maybeSingle()
        return Boolean(legacy?.id)
    }

    return false
}

/**
 * Trial once per institution, never after a real payment (valor > 1).
 * Applies to ESCOLA, DIRECAO_MUNICIPAL and DIRECAO_PROVINCIAL.
 */
export async function canActivateTrial(
    instituicaoId: string,
    tipo: TipoInstituicaoAssinatura = 'ESCOLA'
): Promise<boolean> {
    if (!instituicaoId) return false
    const resolvedTipo = normalizeTrialTipo(tipo)
    try {
        // Client-side gate first: renewal after payment must never show trial
        if (await instituicaoHasPaidLicenseHistory(instituicaoId, resolvedTipo)) return false

        const { data, error } = await supabase.rpc('instituicao_pode_activar_periodo_teste', {
            p_tipo: resolvedTipo,
            p_instituicao_id: instituicaoId,
        })
        if (error) {
            // Fallback to escola wrapper when generic RPC is not yet migrated
            if (resolvedTipo === 'ESCOLA') {
                const { data: escolaData, error: escolaError } = await supabase.rpc(
                    'escola_pode_activar_periodo_teste',
                    { p_escola_id: instituicaoId }
                )
                if (!escolaError) return escolaData === true
            }

            console.warn('canActivateTrial RPC:', error.message)
            const { data: row } = await supabase
                .from(instituicaoTable(resolvedTipo))
                .select('configuracoes')
                .eq('id', instituicaoId)
                .maybeSingle()
            const cfg = (row?.configuracoes || {}) as Record<string, unknown>
            if (cfg.trial_usado === true) return false
            const trial = readTrialConfig(cfg)
            if (trial?.usado) return false
            return true
        }
        return data === true
    } catch (err) {
        console.warn('canActivateTrial:', err)
        return false
    }
}

export async function activateTrialPeriod(
    instituicaoId: string,
    tipo: TipoInstituicaoAssinatura = 'ESCOLA'
): Promise<{
    success: boolean
    data_fim?: string
    message?: string
    error?: string
}> {
    const resolvedTipo = normalizeTrialTipo(tipo)

    if (await instituicaoHasPaidLicenseHistory(instituicaoId, resolvedTipo)) {
        return {
            success: false,
            error: 'O período de teste não está disponível após um pagamento. Renove a assinatura.',
        }
    }

    let data: unknown
    let error: { message: string } | null = null

    const generic = await supabase.rpc('ativar_periodo_teste_instituicao', {
        p_tipo: resolvedTipo,
        p_instituicao_id: instituicaoId,
    })
    data = generic.data
    error = generic.error

    if (error && resolvedTipo === 'ESCOLA') {
        const escolaRpc = await supabase.rpc('ativar_periodo_teste_escola', {
            p_escola_id: instituicaoId,
        })
        data = escolaRpc.data
        error = escolaRpc.error
    }

    if (error) {
        return { success: false, error: error.message }
    }

    const result = (data || {}) as {
        success?: boolean
        data_fim?: string
        message?: string
        error?: string
    }

    if (!result.success) {
        return { success: false, error: result.error || 'Não foi possível activar o período de teste' }
    }

    return {
        success: true,
        data_fim: result.data_fim,
        message: result.message,
    }
}

function openPlansUpsell(message: string) {
    useTrialUiStore.getState().openPlansModal(message)
}

async function countAlunosDaEscola(escolaId: string): Promise<number> {
    const { data: turmas, error } = await supabase
        .from('turmas')
        .select('id')
        .eq('escola_id', escolaId)
    if (error) throw error
    const turmaIds = (turmas || []).map((t) => t.id)
    if (turmaIds.length === 0) return 0

    const { count, error: cErr } = await supabase
        .from('alunos')
        .select('id', { count: 'exact', head: true })
        .in('turma_id', turmaIds)
        .eq('ativo', true)
    if (cErr) throw cErr
    return count || 0
}

async function countProfessores(escolaId: string): Promise<number> {
    const { count, error } = await supabase
        .from('professores')
        .select('id', { count: 'exact', head: true })
        .eq('escola_id', escolaId)
        .eq('ativo', true)
    if (error) throw error
    return count || 0
}

async function countFuncionarios(escolaId: string): Promise<number> {
    const { count, error } = await supabase
        .from('funcionarios_escola')
        .select('id', { count: 'exact', head: true })
        .eq('escola_id', escolaId)
        .eq('ativo', true)
    if (error) throw error
    return count || 0
}

async function countAlunosComNotas(escolaId: string): Promise<number> {
    const { data: turmas, error } = await supabase
        .from('turmas')
        .select('id')
        .eq('escola_id', escolaId)
    if (error) throw error
    const turmaIds = (turmas || []).map((t) => t.id)
    if (turmaIds.length === 0) return 0

    const { data: notas, error: nErr } = await supabase
        .from('notas')
        .select('aluno_id')
        .in('turma_id', turmaIds)
    if (nErr) throw nErr

    return new Set((notas || []).map((n) => n.aluno_id).filter(Boolean)).size
}

async function loadEscolaTrial(escolaId: string): Promise<{
    configuracoes: Record<string, unknown>
    trial: TrialConfig | null
} | null> {
    const { data, error } = await supabase
        .from('escolas')
        .select('configuracoes')
        .eq('id', escolaId)
        .maybeSingle()
    if (error || !data) return null
    const configuracoes = (data.configuracoes || {}) as Record<string, unknown>
    return { configuracoes, trial: readTrialConfig(configuracoes) }
}

async function countAlunosEmTurmasTrial(escolaId: string): Promise<number> {
    const { data: turmas, error } = await supabase
        .from('turmas')
        .select('id')
        .eq('escola_id', escolaId)
        .ilike('codigo_turma', '%-TRIAL-%')
    if (error) throw error
    const ids = (turmas || []).map((t) => t.id)
    if (!ids.length) return 0
    const { count, error: cErr } = await supabase
        .from('alunos')
        .select('id', { count: 'exact', head: true })
        .in('turma_id', ids)
        .eq('ativo', true)
    if (cErr) throw cErr
    return count || 0
}

async function resolveBaselines(escolaId: string, trial: TrialConfig) {
    const extraAlunos = trial.limites?.extra_alunos ?? TRIAL_EXTRA_ALUNOS
    const extraProfs = trial.limites?.extra_professores ?? TRIAL_EXTRA_PROFESSORES
    const extraFuncs = trial.limites?.extra_funcionarios ?? TRIAL_EXTRA_FUNCIONARIOS
    const maxNotasAlunos = trial.limites?.alunos_com_notas ?? TRIAL_MAX_ALUNOS_COM_NOTAS

    let baselineAlunos = trial.baseline?.alunos
    if (typeof baselineAlunos !== 'number' || baselineAlunos <= 0) {
        // Seed incompleto / baseline 0: usar alunos das turmas TRIAL como base
        baselineAlunos = await countAlunosEmTurmasTrial(escolaId)
        if (baselineAlunos <= 0) {
            baselineAlunos = TRIAL_TURMAS * TRIAL_ALUNOS_POR_TURMA
        }
    }

    const baselineProfs = trial.baseline?.professores ?? TRIAL_PROFESSORES_SEED
    const baselineFuncs = trial.baseline?.funcionarios ?? 0

    return {
        baselineAlunos,
        baselineProfs,
        baselineFuncs,
        extraAlunos,
        extraProfs,
        extraFuncs,
        maxNotasAlunos,
        maxAlunos: baselineAlunos + extraAlunos,
        maxProfs: baselineProfs + extraProfs,
        maxFuncs: baselineFuncs + extraFuncs,
    }
}

export type TrialQuotaSnapshot = {
    active: boolean
    kind: TrialLimitKind
    current: number
    max: number
    remaining: number
    allowed: boolean
    message: string
}

/**
 * Estado da quota (escola inteira — todas as turmas/classes).
 * Útil para bloquear o botão "Novo" antes de abrir o formulário.
 */
export async function getTrialQuota(
    escolaId: string,
    kind: TrialLimitKind,
    configuracoes?: EscolaConfiguracoes | Record<string, unknown> | null
): Promise<TrialQuotaSnapshot> {
    const inactive: TrialQuotaSnapshot = {
        active: false,
        kind,
        current: 0,
        max: Number.POSITIVE_INFINITY,
        remaining: Number.POSITIVE_INFINITY,
        allowed: true,
        message: '',
    }
    if (!escolaId) return inactive

    // Preferir servidor (limites actualizados); fallback ao perfil em cache
    const loaded = await loadEscolaTrial(escolaId)
    const cfg = loaded?.configuracoes ?? configuracoes
    if (!(await resolveIsTrialActive(escolaId, cfg))) return inactive
    const trial = readTrialConfig(cfg)
    if (!trial) return inactive

    const b = await resolveBaselines(escolaId, trial)

    if (kind === 'aluno') {
        const current = await countAlunosDaEscola(escolaId)
        const remaining = Math.max(0, b.maxAlunos - current)
        const allowed = current < b.maxAlunos
        return {
            active: true,
            kind,
            current,
            max: b.maxAlunos,
            remaining,
            allowed,
            message: allowed
                ? `Modo teste: restam ${remaining} de ${b.extraAlunos} alunos novos (todas as turmas).`
                : `Limite do modo teste atingido: já cadastrou os ${b.extraAlunos} alunos permitidos no total da escola. Não pode cadastrar noutro aluno em nenhuma turma/classe. Adquira uma assinatura.`,
        }
    }

    if (kind === 'funcionario') {
        const current = await countFuncionarios(escolaId)
        const remaining = Math.max(0, b.maxFuncs - current)
        const allowed = current < b.maxFuncs
        return {
            active: true,
            kind,
            current,
            max: b.maxFuncs,
            remaining,
            allowed,
            message: allowed
                ? `Modo teste: restam ${remaining} de ${b.extraFuncs} funcionários novos.`
                : `Limite do modo teste atingido: já cadastrou os ${b.extraFuncs} funcionários permitidos. Adquira uma assinatura.`,
        }
    }

    if (kind === 'professor') {
        const current = await countProfessores(escolaId)
        const remaining = Math.max(0, b.maxProfs - current)
        const allowed = current < b.maxProfs
        return {
            active: true,
            kind,
            current,
            max: b.maxProfs,
            remaining,
            allowed,
            message: allowed
                ? `Modo teste: restam ${remaining} professores novos.`
                : 'Limite do modo teste atingido para professores. Adquira uma assinatura.',
        }
    }

    // notas — quota de alunos distintos com notas em TODA a escola
    const current = await countAlunosComNotas(escolaId)
    const remaining = Math.max(0, b.maxNotasAlunos - current)
    const allowed = current < b.maxNotasAlunos
    return {
        active: true,
        kind,
        current,
        max: b.maxNotasAlunos,
        remaining,
        allowed,
        message: allowed
            ? `Modo teste: pode lançar notas para mais ${remaining} aluno(s) (máx. ${b.maxNotasAlunos} no total da escola).`
            : `Limite do modo teste atingido: já lançou notas para ${b.maxNotasAlunos} alunos. Não pode lançar notas a mais alunos em nenhuma turma/classe. Adquira uma assinatura.`,
    }
}

/**
 * Valida quotas do modo teste (globais à escola).
 * Se exceder, abre o modal de planos e lança TrialLimitError.
 */
export async function assertTrialAllowance(input: {
    escolaId: string
    kind: TrialLimitKind
    /** Aluno IDs que vão receber notas neste save */
    incomingAlunoIds?: string[]
    configuracoes?: EscolaConfiguracoes | Record<string, unknown> | null
}): Promise<void> {
    const { escolaId, kind, incomingAlunoIds } = input
    if (!escolaId) return

    // Sempre revalidar no servidor — limites são da escola inteira
    const loaded = await loadEscolaTrial(escolaId)
    const cfg = loaded?.configuracoes ?? input.configuracoes
    if (!(await resolveIsTrialActive(escolaId, cfg))) return
    const trial = readTrialConfig(cfg)
    if (!trial) return

    const b = await resolveBaselines(escolaId, trial)

    if (kind === 'aluno') {
        const current = await countAlunosDaEscola(escolaId)
        if (current >= b.maxAlunos) {
            const msg =
                `Limite do modo teste: só pode cadastrar ${b.extraAlunos} alunos no total da escola (qualquer turma/classe). Adquira uma assinatura para continuar.`
            openPlansUpsell(msg)
            throw new TrialLimitError('aluno', msg)
        }
        return
    }

    if (kind === 'professor') {
        const current = await countProfessores(escolaId)
        if (current >= b.maxProfs) {
            const msg =
                'Limite do período de teste atingido para novos professores. Adquira uma assinatura para continuar.'
            openPlansUpsell(msg)
            throw new TrialLimitError('professor', msg)
        }
        return
    }

    if (kind === 'funcionario') {
        const current = await countFuncionarios(escolaId)
        if (current >= b.maxFuncs) {
            const msg =
                `Limite do modo teste: só pode cadastrar ${b.extraFuncs} funcionários. Adquira uma assinatura para continuar.`
            openPlansUpsell(msg)
            throw new TrialLimitError('funcionario', msg)
        }
        return
    }

    if (kind === 'nota') {
        const { data: turmas } = await supabase.from('turmas').select('id').eq('escola_id', escolaId)
        const turmaIds = (turmas || []).map((t) => t.id)
        let alreadyGraded = new Set<string>()
        if (turmaIds.length > 0) {
            const { data: notas } = await supabase
                .from('notas')
                .select('aluno_id')
                .in('turma_id', turmaIds)
            alreadyGraded = new Set((notas || []).map((n) => String(n.aluno_id)))
        }

        const existing = alreadyGraded.size
        const incoming = new Set((incomingAlunoIds || []).map(String))
        let newDistinct = 0
        for (const id of incoming) {
            if (!alreadyGraded.has(id)) newDistinct += 1
        }
        // Permitir actualizar notas de alunos já lançados; bloquear só novos alunos
        if (newDistinct > 0 && existing + newDistinct > b.maxNotasAlunos) {
            const msg =
                `Limite do modo teste: só pode lançar notas para ${b.maxNotasAlunos} alunos no total da escola (qualquer turma/classe). Não pode lançar a mais alunos noutra turma/classe. Adquira uma assinatura para continuar.`
            openPlansUpsell(msg)
            throw new TrialLimitError('nota', msg)
        }
    }
}

/** Abre o modal de planos se a quota do modo teste estiver esgotada. */
export async function guardTrialCreate(
    escolaId: string,
    kind: Exclude<TrialLimitKind, 'nota'>,
    configuracoes?: EscolaConfiguracoes | Record<string, unknown> | null
): Promise<boolean> {
    const quota = await getTrialQuota(escolaId, kind, configuracoes)
    if (!quota.active || quota.allowed) return true
    openPlansUpsell(quota.message)
    return false
}

/**
 * Quando existe assinatura paga, elimina dados demo do período de teste.
 */
export async function purgeTrialDemoDataIfNeeded(escolaId: string): Promise<{
    purged: boolean
    message?: string
}> {
    if (!escolaId) return { purged: false }

    const loaded = await loadEscolaTrial(escolaId)
    if (!loaded) return { purged: false }

    const trial = loaded.trial
    if (!trial?.usado || trial.dados_purgados) return { purged: false }

    // Só purgar se já não estiver em trial activo com licença simbólica
    const { data: licenca } = await supabase
        .from('licencas')
        .select('id, valor, estado')
        .eq('tipo_instituicao', 'ESCOLA')
        .eq('instituicao_id', escolaId)
        .eq('estado', 'ativa')
        .maybeSingle()

    const valor = Number(licenca?.valor ?? 0)
    if (!licenca || valor <= 1) return { purged: false }

    const { data, error } = await supabase.rpc('purgar_dados_periodo_teste_escola', {
        p_escola_id: escolaId,
    })
    if (error) {
        console.warn('purgeTrialDemoDataIfNeeded:', error.message)
        return { purged: false, message: error.message }
    }
    const result = (data || {}) as { success?: boolean; skipped?: boolean; message?: string }
    return {
        purged: result.success === true && result.skipped !== true,
        message: result.message,
    }
}
