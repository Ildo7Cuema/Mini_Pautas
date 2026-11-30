import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { encode as base64Encode } from 'https://deno.land/std@0.168.0/encoding/base64.ts'

/**
 * Edge Function: Create Payment (GPO Plataforma)
 * POST /create-payment
 * Body: { tipo_instituicao?, instituicao_id?, escola_id?, plano, provider? }
 */

type TipoInst = 'ESCOLA' | 'DIRECAO_MUNICIPAL' | 'DIRECAO_PROVINCIAL'
type Plano = 'trimestral' | 'semestral' | 'anual'
type Provider = 'emis_gpo' | 'proxypay' | 'appypay'

interface CreatePaymentRequest {
    escola_id?: string
    tipo_instituicao?: TipoInst
    instituicao_id?: string
    plano: Plano
    provider?: Provider
}

interface PaymentProviderResponse {
    payment_url?: string
    reference?: string
    provider_transaction_id?: string
    expires_at?: string
}

interface ProviderSecrets {
    client_id: string | null
    client_secret: string | null
    merchant_id: string | null
    webhook_secret: string | null
    api_url: string | null
}

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Content-Type': 'application/json',
}

const DEFAULT_PRICES: Record<Plano, number> = {
    trimestral: 15000,
    semestral: 27000,
    anual: 48000,
}

function isUuid(v: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)
}

async function loadPlataformaSecrets(
    admin: ReturnType<typeof createClient>,
    provider: string,
): Promise<ProviderSecrets | null> {
    const { data } = await admin
        .from('payment_provider_secrets')
        .select('client_id, client_secret, merchant_id, webhook_secret, api_url')
        .eq('escopo', 'plataforma')
        .eq('provider', provider)
        .maybeSingle()

    if (data) return data as ProviderSecrets

    // Fallback env (legado)
    if (provider === 'emis_gpo') {
        const client_id = Deno.env.get('EMIS_CLIENT_ID')
        const client_secret = Deno.env.get('EMIS_CLIENT_SECRET')
        const merchant_id = Deno.env.get('EMIS_MERCHANT_ID')
        if (client_id && client_secret && merchant_id) {
            return {
                client_id,
                client_secret,
                merchant_id,
                webhook_secret: Deno.env.get('EMIS_GPO_WEBHOOK_SECRET'),
                api_url: Deno.env.get('EMIS_API_URL') || 'https://gpo.emis.co.ao/api/v1',
            }
        }
    }
    return null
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

async function initializePaymentEMIS(
    secrets: ProviderSecrets,
    instituicao_id: string,
    valor: number,
    descricao: string,
    metadataExtra: Record<string, unknown>,
): Promise<PaymentProviderResponse> {
    const apiUrl = secrets.api_url || 'https://gpo.emis.co.ao/api/v1'
    const frontendUrl = Deno.env.get('FRONTEND_URL') || 'https://edugest.vercel.app'
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    if (!secrets.merchant_id) throw new Error('EMIS_MERCHANT_ID não configurado')

    const accessToken = await getEMISToken(secrets)
    const reference = `EDU-${instituicao_id.slice(0, 8)}-${Date.now()}`

    const paymentPayload = {
        merchant_id: secrets.merchant_id,
        amount: valor,
        currency: 'AOA',
        reference,
        description: descricao,
        callback_url: `${supabaseUrl}/functions/v1/payment-webhook`,
        return_url: `${frontendUrl}/?payment=success&ref=${reference}`,
        cancel_url: `${frontendUrl}/?payment=cancelled&ref=${reference}`,
        expiry_minutes: 1440,
        metadata: { ...metadataExtra, instituicao_id, system: 'edugest_angola' },
    }

    const response = await fetch(`${apiUrl}/payments`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
            'X-Request-Id': reference,
        },
        body: JSON.stringify(paymentPayload),
    })

    if (!response.ok) {
        console.error('EMIS create payment error:', await response.text())
        throw new Error(`Falha ao criar pagamento EMIS: ${response.status}`)
    }

    const payment = await response.json()
    return {
        reference,
        payment_url: payment.checkout_url,
        provider_transaction_id: payment.transaction_id,
        expires_at: payment.expires_at || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }
}

async function initializePayment(
    provider: Provider,
    secrets: ProviderSecrets,
    instituicao_id: string,
    valor: number,
    descricao: string,
    metadataExtra: Record<string, unknown>,
): Promise<PaymentProviderResponse> {
    if (provider === 'emis_gpo') {
        return await initializePaymentEMIS(secrets, instituicao_id, valor, descricao, metadataExtra)
    }
    // Stubs for other providers when secrets exist (sandbox placeholders)
    const prefix = provider === 'proxypay' ? 'PP' : 'AP'
    return {
        reference: `${prefix}-${Date.now()}`,
        payment_url: `https://checkout.example/${provider}/${Date.now()}`,
        provider_transaction_id: `${prefix}-${Date.now()}`,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }
}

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

        const body: CreatePaymentRequest = await req.json()
        const tipo: TipoInst =
            body.tipo_instituicao ||
            (body.escola_id ? 'ESCOLA' : undefined) ||
            'ESCOLA'
        const instituicaoId = String(body.instituicao_id || body.escola_id || '').trim()
        const plano = body.plano

        if (!isUuid(instituicaoId)) {
            return new Response(JSON.stringify({ error: 'instituicao_id inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }
        if (!['trimestral', 'semestral', 'anual'].includes(plano)) {
            return new Response(JSON.stringify({ error: 'Plano inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }
        if (!['ESCOLA', 'DIRECAO_MUNICIPAL', 'DIRECAO_PROVINCIAL'].includes(tipo)) {
            return new Response(JSON.stringify({ error: 'tipo_instituicao inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }

        // Online mode gate
        const { data: modoRow } = await admin
            .from('configuracoes_sistema')
            .select('valor')
            .eq('chave', 'modo_pagamento')
            .maybeSingle()
        const modo = (modoRow?.valor || {}) as Record<string, unknown>
        if (!modo.pagamento_online_habilitado) {
            return new Response(
                JSON.stringify({
                    error: 'Pagamento online não está habilitado. Utilize o pagamento manual.',
                }),
                { status: 400, headers: corsHeaders },
            )
        }

        const provider = (body.provider ||
            (modo.provider_ativo as Provider) ||
            'emis_gpo') as Provider
        if (!['emis_gpo', 'proxypay', 'appypay'].includes(provider)) {
            return new Response(JSON.stringify({ error: 'Provider inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }

        const secrets = await loadPlataformaSecrets(admin, provider)
        if (!secrets?.client_id || !secrets?.client_secret || !secrets?.merchant_id) {
            return new Response(
                JSON.stringify({
                    error: 'Credenciais do gateway não configuradas. Contacte o SuperAdmin.',
                }),
                { status: 400, headers: corsHeaders },
            )
        }

        // Resolve institution
        let nome = 'Instituição'
        let codigo = instituicaoId.slice(0, 8).toUpperCase()
        if (tipo === 'ESCOLA') {
            const { data, error } = await admin
                .from('escolas')
                .select('id, nome, codigo_escola')
                .eq('id', instituicaoId)
                .maybeSingle()
            if (error || !data) {
                return new Response(JSON.stringify({ error: 'Escola não encontrada' }), {
                    status: 404,
                    headers: corsHeaders,
                })
            }
            nome = data.nome
            codigo = data.codigo_escola
        } else if (tipo === 'DIRECAO_MUNICIPAL') {
            const { data, error } = await admin
                .from('direcoes_municipais')
                .select('id, nome, municipio')
                .eq('id', instituicaoId)
                .maybeSingle()
            if (error || !data) {
                return new Response(JSON.stringify({ error: 'Direção Municipal não encontrada' }), {
                    status: 404,
                    headers: corsHeaders,
                })
            }
            nome = data.nome
            codigo = `DM-${(data.municipio || '').slice(0, 6).toUpperCase() || data.id.slice(0, 6)}`
        } else {
            const { data, error } = await admin
                .from('direcoes_provinciais')
                .select('id, nome, provincia')
                .eq('id', instituicaoId)
                .maybeSingle()
            if (error || !data) {
                return new Response(JSON.stringify({ error: 'Direção Provincial não encontrada' }), {
                    status: 404,
                    headers: corsHeaders,
                })
            }
            nome = data.nome
            codigo = `DP-${(data.provincia || '').slice(0, 6).toUpperCase() || data.id.slice(0, 6)}`
        }

        // Price via RPC if available
        let valor = DEFAULT_PRICES[plano]
        const { data: resolved } = await admin.rpc('resolver_preco_licenca', {
            p_tipo_instituicao: tipo,
            p_instituicao_id: instituicaoId,
            p_plano: plano,
        })
        if (resolved != null) {
            const n = typeof resolved === 'number' ? resolved : Number((resolved as any)?.valor ?? resolved)
            if (!Number.isNaN(n) && n > 0) valor = n
        } else {
            const { data: precoData } = await admin
                .from('precos_licenca')
                .select('valor')
                .eq('plano', plano)
                .eq('ativo', true)
                .maybeSingle()
            if (precoData?.valor) valor = Number(precoData.valor)
        }

        const escolaId = tipo === 'ESCOLA' ? instituicaoId : null
        const descricao = `Licença ${plano} - ${nome} (${codigo})`

        const providerResponse = await initializePayment(
            provider,
            secrets,
            instituicaoId,
            valor,
            descricao,
            { tipo_instituicao: tipo, plano },
        )

        const { data: transacao, error: transacaoError } = await admin
            .from('transacoes_pagamento')
            .insert({
                escola_id: escolaId,
                tipo_instituicao: tipo,
                instituicao_id: instituicaoId,
                licenca_id: null,
                provider,
                provider_transaction_id: providerResponse.provider_transaction_id,
                valor,
                estado: 'pendente',
                metodo_pagamento: 'multicaixa_express',
                moeda: 'AOA',
                descricao,
                metadata: {
                    plano,
                    reference: providerResponse.reference,
                    expires_at: providerResponse.expires_at,
                    tipo: 'online_subscription',
                    tipo_instituicao: tipo,
                    solicitado_por: userData.user.id,
                    solicitado_em: new Date().toISOString(),
                },
                ip_address:
                    req.headers.get('x-real-ip') ||
                    req.headers.get('x-forwarded-for') ||
                    'unknown',
            })
            .select('id')
            .single()

        if (transacaoError) {
            console.error('Error creating transaction:', transacaoError)
            return new Response(JSON.stringify({ error: 'Erro ao criar transação de pagamento' }), {
                status: 500,
                headers: corsHeaders,
            })
        }

        const modoIntegracao =
            modo.modo_integracao === 'webframe' || modo.modo_integracao === 'iframe'
                ? 'webframe'
                : 'api'

        return new Response(
            JSON.stringify({
                success: true,
                transaction_id: transacao.id,
                payment_url: providerResponse.payment_url,
                reference: providerResponse.reference,
                expires_at: providerResponse.expires_at,
                valor,
                moeda: 'AOA',
                plano,
                tipo_instituicao: tipo,
                instituicao_id: instituicaoId,
                modo_integracao: modoIntegracao,
            }),
            { headers: corsHeaders },
        )
    } catch (error) {
        console.error('create-payment error:', error)
        return new Response(
            JSON.stringify({
                error: error instanceof Error ? error.message : 'Erro interno do servidor',
            }),
            { status: 500, headers: corsHeaders },
        )
    }
})
