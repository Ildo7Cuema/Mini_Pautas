import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { encode as base64Encode } from 'https://deno.land/std@0.168.0/encoding/base64.ts'

/**
 * Edge Function: Create Tuition Payment (propinas GPO)
 * POST /create-tuition-payment
 *
 * Auth: ALUNO (alunos.user_id = auth.uid()) or ENCARREGADO (alunos.encarregado_user_id = auth.uid())
 * Body: { aluno_id, mes_referencia, ano_referencia, valor? }
 *
 * Does NOT insert pagamentos_propinas — that only happens after tuition-webhook confirms sucesso.
 */

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Content-Type': 'application/json',
}

interface CreateTuitionPaymentRequest {
    aluno_id: string
    mes_referencia: number
    ano_referencia: number
    valor?: number
}

interface ProviderSecrets {
    client_id: string | null
    client_secret: string | null
    merchant_id: string | null
    webhook_secret: string | null
    api_url: string | null
}

function isUuid(v: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)
}

async function getEMISToken(secrets: ProviderSecrets): Promise<string> {
    const apiUrl = secrets.api_url || 'https://gpo.emis.co.ao/api/v1'
    if (!secrets.client_id || !secrets.client_secret) {
        throw new Error('Credenciais EMIS não configuradas')
    }
    const credentials = base64Encode(`${secrets.client_id}:${secrets.client_secret}`)
    const response = await fetch(`${apiUrl}/oauth/token`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: `Basic ${credentials}`,
        },
        body: 'grant_type=client_credentials',
    })
    if (!response.ok) {
        console.error('EMIS auth error:', await response.text())
        throw new Error('Falha na autenticação EMIS GPO')
    }
    const data = await response.json()
    return data.access_token as string
}

const MESES_CURTO = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }
    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: corsHeaders,
        })
    }

    try {
        const authHeader = req.headers.get('Authorization')
        if (!authHeader) {
            return new Response(JSON.stringify({ error: 'Não autenticado' }), {
                status: 401,
                headers: corsHeaders,
            })
        }

        const userClient = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_ANON_KEY') ?? '',
            { global: { headers: { Authorization: authHeader } } },
        )
        const admin = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
        )

        const { data: userData, error: userErr } = await userClient.auth.getUser()
        if (userErr || !userData?.user) {
            return new Response(JSON.stringify({ error: 'Sessão inválida' }), {
                status: 401,
                headers: corsHeaders,
            })
        }

        const body: CreateTuitionPaymentRequest = await req.json()

        if (!body.aluno_id || !isUuid(body.aluno_id)) {
            return new Response(JSON.stringify({ error: 'aluno_id inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }
        if (!body.mes_referencia || body.mes_referencia < 1 || body.mes_referencia > 12) {
            return new Response(JSON.stringify({ error: 'mes_referencia inválido (1-12)' }), {
                status: 400,
                headers: corsHeaders,
            })
        }
        if (!body.ano_referencia || body.ano_referencia < 2000 || body.ano_referencia > 2100) {
            return new Response(JSON.stringify({ error: 'ano_referencia inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }

        // Load aluno — verify the caller is the student or their guardian
        const { data: aluno, error: alunoErr } = await admin
            .from('alunos')
            .select('id, escola_id, nome_completo, turma_id, user_id, encarregado_user_id')
            .eq('id', body.aluno_id)
            .maybeSingle()

        if (alunoErr || !aluno) {
            return new Response(JSON.stringify({ error: 'Aluno não encontrado' }), {
                status: 404,
                headers: corsHeaders,
            })
        }

        const uid = userData.user.id
        const isOwn = aluno.user_id === uid
        const isEncarregado = aluno.encarregado_user_id === uid

        if (!isOwn && !isEncarregado) {
            return new Response(JSON.stringify({ error: 'Sem permissão para este aluno' }), {
                status: 403,
                headers: corsHeaders,
            })
        }

        const escolaId = aluno.escola_id as string

        // Check pagamento online habilitado para esta escola
        const { data: gpoConfig } = await admin
            .from('escola_gpo_config')
            .select('pagamento_online_habilitado, provider_ativo, ambiente, modo_integracao')
            .eq('escola_id', escolaId)
            .maybeSingle()

        if (!gpoConfig?.pagamento_online_habilitado) {
            return new Response(
                JSON.stringify({
                    error: 'Pagamento online de propinas não está activado para esta escola.',
                }),
                { status: 400, headers: corsHeaders },
            )
        }

        const provider = (gpoConfig.provider_ativo || 'emis_gpo') as string

        // Load escola secrets (escopo=escola)
        const { data: secrets } = await admin
            .from('payment_provider_secrets')
            .select('client_id, client_secret, merchant_id, webhook_secret, api_url')
            .eq('escopo', 'escola')
            .eq('escola_id', escolaId)
            .eq('provider', provider)
            .maybeSingle()

        if (!secrets?.client_id || !secrets?.client_secret || !secrets?.merchant_id) {
            return new Response(
                JSON.stringify({
                    error: 'Gateway de pagamento não configurado. Contacte a escola.',
                }),
                { status: 400, headers: corsHeaders },
            )
        }

        // Idempotency: check for existing active transaction for same aluno+mes+ano
        const { data: existingTx } = await admin
            .from('transacoes_propinas_online')
            .select('id, estado, metadata')
            .eq('aluno_id', body.aluno_id)
            .eq('mes_referencia', body.mes_referencia)
            .eq('ano_referencia', body.ano_referencia)
            .in('estado', ['pendente', 'processando', 'sucesso'])
            .maybeSingle()

        if (existingTx) {
            if (existingTx.estado === 'sucesso') {
                return new Response(
                    JSON.stringify({ error: 'Esta propina já foi paga com sucesso.' }),
                    { status: 400, headers: corsHeaders },
                )
            }
            const paymentUrl = (existingTx.metadata as Record<string, unknown>)?.payment_url as string | undefined
            if (paymentUrl) {
                return new Response(
                    JSON.stringify({
                        success: true,
                        transaction_id: existingTx.id,
                        payment_url: paymentUrl,
                        reference: (existingTx.metadata as Record<string, unknown>)?.reference,
                        modo_integracao:
                            gpoConfig.modo_integracao === 'webframe' ||
                            gpoConfig.modo_integracao === 'iframe'
                                ? 'webframe'
                                : 'api',
                        message: 'Pagamento já iniciado. Use o link existente.',
                    }),
                    { headers: corsHeaders },
                )
            }
        }

        // Resolve valor from propinas_config if not provided
        let valor = (body.valor && body.valor > 0) ? body.valor : 0

        if (!valor) {
            const { data: config } = await admin
                .from('propinas_config')
                .select('valor_mensalidade')
                .eq('escola_id', escolaId)
                .eq('ano_lectivo', String(body.ano_referencia))
                .eq('ativo', true)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle()

            valor = config?.valor_mensalidade || 0
        }

        if (!valor || valor <= 0) {
            return new Response(
                JSON.stringify({ error: 'Valor de propina não configurado. Contacte a escola.' }),
                { status: 400, headers: corsHeaders },
            )
        }

        // Deduct already-paid value for this month
        const { data: pagamentos } = await admin
            .from('pagamentos_propinas')
            .select('valor')
            .eq('aluno_id', body.aluno_id)
            .eq('mes_referencia', body.mes_referencia)
            .eq('ano_referencia', body.ano_referencia)
            .eq('estado', 'valido')

        const totalPago = (pagamentos || []).reduce((s: number, p: { valor: number }) => s + Number(p.valor), 0)

        if (totalPago >= valor) {
            return new Response(
                JSON.stringify({ error: 'Esta propina já se encontra totalmente paga.' }),
                { status: 400, headers: corsHeaders },
            )
        }
        const valorPagar = valor - totalPago

        // Get escola details for description
        const { data: escola } = await admin
            .from('escolas')
            .select('nome, codigo_escola')
            .eq('id', escolaId)
            .maybeSingle()

        const mesDes = MESES_CURTO[(body.mes_referencia || 1) - 1] || String(body.mes_referencia)
        const descricao = `Propina ${mesDes}/${body.ano_referencia} - ${aluno.nome_completo} - ${escola?.nome || 'Escola'}`

        const apiUrl = (secrets as ProviderSecrets).api_url || 'https://gpo.emis.co.ao/api/v1'
        const frontendUrl = Deno.env.get('FRONTEND_URL') || 'https://edugest.vercel.app'
        const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''

        const accessToken = await getEMISToken(secrets as ProviderSecrets)
        const reference = `TUI-${body.aluno_id.slice(0, 8)}-${Date.now()}`

        const paymentPayload = {
            merchant_id: secrets.merchant_id,
            amount: valorPagar,
            currency: 'AOA',
            reference,
            description: descricao,
            callback_url: `${supabaseUrl}/functions/v1/tuition-webhook`,
            return_url: `${frontendUrl}/?tuition=success&ref=${reference}`,
            cancel_url: `${frontendUrl}/?tuition=cancelled&ref=${reference}`,
            expiry_minutes: 1440,
            metadata: {
                kind: 'tuition',
                aluno_id: body.aluno_id,
                escola_id: escolaId,
                mes_referencia: body.mes_referencia,
                ano_referencia: body.ano_referencia,
                solicitado_por: uid,
                solicitado_em: new Date().toISOString(),
                system: 'edugest_angola',
            },
        }

        const emisResp = await fetch(`${apiUrl}/payments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
                'X-Request-Id': reference,
            },
            body: JSON.stringify(paymentPayload),
        })

        if (!emisResp.ok) {
            console.error('EMIS create tuition payment error:', await emisResp.text())
            throw new Error(`Falha ao criar pagamento EMIS: ${emisResp.status}`)
        }

        const emisData = await emisResp.json()
        const paymentUrl = emisData.checkout_url as string
        const providerTxId = emisData.transaction_id as string
        const expiresAt =
            emisData.expires_at || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()

        // Insert transacao_propinas_online (service role)
        const { data: transacao, error: txErr } = await admin
            .from('transacoes_propinas_online')
            .insert({
                escola_id: escolaId,
                aluno_id: body.aluno_id,
                mes_referencia: body.mes_referencia,
                ano_referencia: body.ano_referencia,
                valor: valorPagar,
                provider,
                provider_transaction_id: providerTxId,
                estado: 'pendente',
                moeda: 'AOA',
                metadata: {
                    reference,
                    payment_url: paymentUrl,
                    expires_at: expiresAt,
                    kind: 'tuition',
                    solicitado_por: uid,
                },
            })
            .select('id')
            .single()

        if (txErr) {
            console.error('Error creating tuition transaction:', txErr)
            throw new Error('Erro ao registar transação de propina')
        }

        const modoIntegracao =
            gpoConfig.modo_integracao === 'webframe' || gpoConfig.modo_integracao === 'iframe'
                ? 'webframe'
                : 'api'

        return new Response(
            JSON.stringify({
                success: true,
                transaction_id: transacao.id,
                payment_url: paymentUrl,
                reference,
                expires_at: expiresAt,
                valor: valorPagar,
                moeda: 'AOA',
                modo_integracao: modoIntegracao,
            }),
            { headers: corsHeaders },
        )
    } catch (error) {
        console.error('create-tuition-payment error:', error)
        return new Response(
            JSON.stringify({
                error: error instanceof Error ? error.message : 'Erro interno do servidor',
            }),
            { status: 500, headers: corsHeaders },
        )
    }
})
