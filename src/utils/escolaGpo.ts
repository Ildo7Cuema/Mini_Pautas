import { supabase } from '../lib/supabaseClient'
import type { PagamentoPropina } from '../types'
import { generateReceiptPDF } from './receiptGenerator'
import { loadHeaderConfig } from './headerConfigUtils'

/**
 * Escola GPO utility — propinas online payments
 * All edge-function calls go via supabase.functions.invoke (matches existing patterns).
 */

export type ModoIntegracaoGpo = 'api' | 'webframe'

export interface EscolaGpoConfig {
    escola_id: string
    pagamento_online_habilitado: boolean
    provider_ativo: 'emis_gpo' | 'proxypay' | 'appypay'
    ambiente: 'sandbox' | 'producao'
    modo_integracao?: ModoIntegracaoGpo
    merchant_id?: string
    credenciais_configuradas?: boolean
    client_id_masked?: string | null
    client_secret_masked?: string | null
    webhook_secret_masked?: string | null
    api_url?: string
    webhook_url?: string
}

export interface SaveEscolaGpoPayload {
    escola_id: string
    pagamento_online_habilitado?: boolean
    provider_ativo?: 'emis_gpo' | 'proxypay' | 'appypay'
    ambiente?: 'sandbox' | 'producao'
    modo_integracao?: ModoIntegracaoGpo
    merchant_id?: string
    client_id?: string
    client_secret?: string
    webhook_secret?: string
    api_url?: string
}

export async function getEscolaGpoConfig(escolaId: string): Promise<EscolaGpoConfig | null> {
    const { data, error } = await supabase.functions.invoke('configure-escola-gpo', {
        body: { action: 'get', escola_id: escolaId },
    })
    if (error) throw new Error(error.message || 'Erro ao carregar configuração GPO')
    if (!data?.success) throw new Error(data?.error || 'Erro ao carregar configuração GPO')
    return data.config as EscolaGpoConfig
}

export async function saveEscolaGpoConfig(payload: SaveEscolaGpoPayload): Promise<EscolaGpoConfig> {
    const { data, error } = await supabase.functions.invoke('configure-escola-gpo', {
        body: { action: 'save', ...payload },
    })
    if (error) throw new Error(error.message || 'Erro ao guardar configuração GPO')
    if (!data?.success) throw new Error(data?.error || 'Erro ao guardar configuração GPO')
    return data.config as EscolaGpoConfig
}

/** Fast check using the DB function (no edge-function round-trip). */
export async function isEscolaPropinasOnlineEnabled(escolaId: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('is_escola_gpo_propinas_habilitado', {
        p_escola_id: escolaId,
    })
    if (error) return false
    return !!data
}

export interface CreateTuitionPaymentResult {
    success: boolean
    transaction_id: string
    payment_url: string
    reference: string
    expires_at?: string
    valor: number
    moeda: string
    modo_integracao?: ModoIntegracaoGpo
    message?: string
}

export async function createTuitionOnlinePayment(params: {
    aluno_id: string
    mes_referencia: number
    ano_referencia: number
    valor?: number
}): Promise<CreateTuitionPaymentResult> {
    // GPO checkout always requires live connectivity
    const { assertGpoCheckoutOnline } = await import('../offline/financePolicy')
    assertGpoCheckoutOnline()

    const { data, error } = await supabase.functions.invoke('create-tuition-payment', {
        body: params,
    })
    if (error) throw new Error(error.message || 'Erro ao criar pagamento online')
    if (!data?.payment_url && !data?.success) {
        throw new Error(data?.error || 'Erro ao criar pagamento online')
    }
    return data as CreateTuitionPaymentResult
}

export interface TuitionMonthStatus {
    mes: number
    ano: number
    pago: boolean
    valor_pago: number
    valor_devido: number
    online_pendente: boolean
    pagamento_propina_id?: string | null
    numero_recibo?: string | null
}

/**
 * Load a Factura-Recibo (FR) by id — aluno/encarregado RLS.
 */
export async function fetchFacturaReciboById(pagamentoId: string): Promise<PagamentoPropina | null> {
    const { data, error } = await supabase
        .from('pagamentos_propinas')
        .select(`
            *,
            alunos(
                id, nome_completo, numero_processo, turma_id,
                nome_encarregado, telefone_encarregado,
                turmas(id, nome, codigo_turma)
            )
        `)
        .eq('id', pagamentoId)
        .eq('estado', 'valido')
        .maybeSingle()

    if (error) throw new Error(error.message || 'Erro ao carregar Factura-Recibo')
    if (!data) return null

    const alunoRaw = data.alunos
    return {
        ...data,
        aluno: alunoRaw
            ? {
                  ...alunoRaw,
                  turma: alunoRaw.turmas || null,
                  turmas: alunoRaw.turmas || null,
              }
            : undefined,
    } as PagamentoPropina
}

/**
 * After GPO checkout: poll online transaction until sucesso + FR linked.
 */
export async function waitForOnlineTuitionReceipt(params: {
    aluno_id: string
    mes_referencia: number
    ano_referencia: number
    timeoutMs?: number
}): Promise<{ pagamento_propina_id: string; numero_recibo?: string } | null> {
    const timeoutMs = params.timeoutMs ?? 45000
    const started = Date.now()

    while (Date.now() - started < timeoutMs) {
        const { data: tx } = await supabase
            .from('transacoes_propinas_online')
            .select('id, estado, pagamento_propina_id')
            .eq('aluno_id', params.aluno_id)
            .eq('mes_referencia', params.mes_referencia)
            .eq('ano_referencia', params.ano_referencia)
            .in('estado', ['sucesso', 'pendente', 'processando'])
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()

        if (tx?.estado === 'sucesso' && tx.pagamento_propina_id) {
            const { data: pag } = await supabase
                .from('pagamentos_propinas')
                .select('id, numero_recibo')
                .eq('id', tx.pagamento_propina_id)
                .maybeSingle()
            return {
                pagamento_propina_id: tx.pagamento_propina_id,
                numero_recibo: pag?.numero_recibo,
            }
        }

        // Fallback: FR already exists for the month (webhook wrote it)
        const { data: fr } = await supabase
            .from('pagamentos_propinas')
            .select('id, numero_recibo')
            .eq('aluno_id', params.aluno_id)
            .eq('mes_referencia', params.mes_referencia)
            .eq('ano_referencia', params.ano_referencia)
            .eq('estado', 'valido')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()

        if (fr?.id) {
            return { pagamento_propina_id: fr.id, numero_recibo: fr.numero_recibo }
        }

        await new Promise((r) => setTimeout(r, 2000))
    }
    return null
}

/**
 * Print AGT Factura-Recibo PDF (DP 71/25) — original or 2.ª via.
 */
export async function imprimirFacturaReciboAGT(
    pagamentoId: string,
    escolaId: string,
    via: 'original' | 'segunda' = 'original',
): Promise<void> {
    const pagamento = await fetchFacturaReciboById(pagamentoId)
    if (!pagamento) throw new Error('Factura-Recibo não encontrada')

    const [{ data: escola }, headerConfig] = await Promise.all([
        supabase
            .from('escolas')
            .select('id, nome, provincia, municipio, configuracoes')
            .eq('id', escolaId)
            .maybeSingle(),
        loadHeaderConfig(escolaId),
    ])

    await generateReceiptPDF(
        pagamento,
        headerConfig,
        escola
            ? ({
                  id: escola.id,
                  nome: escola.nome,
                  provincia: escola.provincia,
                  municipio: escola.municipio,
                  configuracoes: escola.configuracoes,
              } as any)
            : undefined,
        { via },
    )
}

/**
 * List open (unpaid or partially paid) months for an aluno.
 * Uses the existing get_pagamentos_aluno_por_mes RPC + propinas_config.
 */
export async function listOpenTuitionMonths(
    alunoId: string,
    escolaId: string,
    ano: number,
): Promise<TuitionMonthStatus[]> {
    // Load config and payment status in parallel
    const [configResult, pagamentosResult] = await Promise.all([
        supabase
            .from('propinas_config')
            .select('valor_mensalidade, meses_lectivos')
            .eq('escola_id', escolaId)
            .eq('ano_lectivo', String(ano))
            .eq('ativo', true)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        supabase.rpc('get_pagamentos_aluno_por_mes', {
            p_aluno_id: alunoId,
            p_ano: ano,
        }),
    ])

    const valorMensal = configResult.data?.valor_mensalidade || 0
    const rawMeses: number[] = Array.isArray(configResult.data?.meses_lectivos)
        ? configResult.data!.meses_lectivos
        : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

    // Load pending online transactions for this student/year
    const { data: pendenteTx } = await supabase
        .from('transacoes_propinas_online')
        .select('mes_referencia, estado')
        .eq('aluno_id', alunoId)
        .eq('ano_referencia', ano)
        .in('estado', ['pendente', 'processando'])

    const pendenteMeses = new Set((pendenteTx || []).map((t: { mes_referencia: number }) => t.mes_referencia))

    // FR válidas do ano (para impressão AGT)
    const { data: frRows } = await supabase
        .from('pagamentos_propinas')
        .select('id, mes_referencia, numero_recibo, valor')
        .eq('aluno_id', alunoId)
        .eq('ano_referencia', ano)
        .eq('estado', 'valido')

    const frByMes: Record<number, { id: string; numero_recibo: string }> = {}
    for (const fr of frRows || []) {
        // keep latest per month
        frByMes[fr.mes_referencia] = { id: fr.id, numero_recibo: fr.numero_recibo }
    }

    const pagamentosMap: Record<number, number> = {}
    for (const p of pagamentosResult.data || []) {
        if (p.status === 'pago') pagamentosMap[p.mes] = valorMensal
        else if (p.total_pago) pagamentosMap[p.mes] = Number(p.total_pago)
    }

    const now = new Date()
    const mesAtual = now.getMonth() + 1
    const anoAtual = now.getFullYear()

    return rawMeses
        .filter((mes: number) => {
            // Only show months already due
            if (ano < anoAtual) return true
            if (ano > anoAtual) return false
            return mes <= mesAtual
        })
        .map((mes: number) => {
            const valorPago = pagamentosMap[mes] || 0
            const valorDevido = Math.max(0, valorMensal - valorPago)
            const fr = frByMes[mes]
            return {
                mes,
                ano,
                pago: valorDevido <= 0,
                valor_pago: valorPago,
                valor_devido: valorDevido,
                online_pendente: pendenteMeses.has(mes),
                pagamento_propina_id: fr?.id || null,
                numero_recibo: fr?.numero_recibo || null,
            }
        })
}
