import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

/**
 * Authenticated manual subscription request (ESCOLA / DM / DP).
 * Replaces insecure client INSERT on transacoes_pagamento.
 */

type TipoInst = 'ESCOLA' | 'DIRECAO_MUNICIPAL' | 'DIRECAO_PROVINCIAL'
type Plano = 'trimestral' | 'semestral' | 'anual'

interface Body {
    tipo_instituicao: TipoInst
    instituicao_id: string
    plano: Plano
    codigo_referencia?: string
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

serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }
    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
            status: 405,
            headers: corsHeaders,
        })
    }

    try {
        const authHeader = req.headers.get('Authorization')
        if (!authHeader) {
            return new Response(JSON.stringify({ success: false, error: 'Não autenticado' }), {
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
            return new Response(JSON.stringify({ success: false, error: 'Sessão inválida' }), {
                status: 401,
                headers: corsHeaders,
            })
        }

        const body = (await req.json()) as Body
        const tipo = body.tipo_instituicao
        const instituicaoId = String(body.instituicao_id || '').trim()
        const plano = body.plano

        if (!['ESCOLA', 'DIRECAO_MUNICIPAL', 'DIRECAO_PROVINCIAL'].includes(tipo)) {
            return new Response(JSON.stringify({ success: false, error: 'tipo_instituicao inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }
        if (!isUuid(instituicaoId)) {
            return new Response(JSON.stringify({ success: false, error: 'instituicao_id inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }
        if (!['trimestral', 'semestral', 'anual'].includes(plano)) {
            return new Response(JSON.stringify({ success: false, error: 'Plano inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }

        const { data: isSa } = await userClient.rpc('is_superadmin')
        let authorized = !!isSa
        let nome = 'Instituição'
        let codigo = body.codigo_referencia || instituicaoId.slice(0, 8).toUpperCase()

        if (tipo === 'ESCOLA') {
            const { data } = await admin
                .from('escolas')
                .select('id, nome, codigo_escola, user_id')
                .eq('id', instituicaoId)
                .maybeSingle()
            if (!data) {
                return new Response(JSON.stringify({ success: false, error: 'Escola não encontrada' }), {
                    status: 404,
                    headers: corsHeaders,
                })
            }
            nome = data.nome
            codigo = data.codigo_escola
            if (!authorized) {
                const { data: profile } = await admin
                    .from('user_profiles')
                    .select('escola_id')
                    .eq('user_id', userData.user.id)
                    .maybeSingle()
                authorized =
                    profile?.escola_id === instituicaoId || data.user_id === userData.user.id
            }
        } else if (tipo === 'DIRECAO_MUNICIPAL') {
            const { data } = await admin
                .from('direcoes_municipais')
                .select('id, nome, municipio, user_id')
                .eq('id', instituicaoId)
                .maybeSingle()
            if (!data) {
                return new Response(
                    JSON.stringify({ success: false, error: 'Direção Municipal não encontrada' }),
                    { status: 404, headers: corsHeaders },
                )
            }
            nome = data.nome
            codigo = `DM-${(data.municipio || data.id).toString().slice(0, 8).toUpperCase()}`
            if (!authorized) authorized = data.user_id === userData.user.id
        } else {
            const { data } = await admin
                .from('direcoes_provinciais')
                .select('id, nome, provincia, user_id')
                .eq('id', instituicaoId)
                .maybeSingle()
            if (!data) {
                return new Response(
                    JSON.stringify({ success: false, error: 'Direção Provincial não encontrada' }),
                    { status: 404, headers: corsHeaders },
                )
            }
            nome = data.nome
            codigo = `DP-${(data.provincia || data.id).toString().slice(0, 8).toUpperCase()}`
            if (!authorized) authorized = data.user_id === userData.user.id
        }

        if (!authorized) {
            return new Response(JSON.stringify({ success: false, error: 'Sem permissão' }), {
                status: 403,
                headers: corsHeaders,
            })
        }

        const { data: activeLic } = await admin
            .from('licencas')
            .select('id, valor')
            .eq('tipo_instituicao', tipo)
            .eq('instituicao_id', instituicaoId)
            .eq('estado', 'ativa')
            .maybeSingle()
        // Licença de teste (valor simbólico <= 1) pode ser substituída por assinatura paga
        if (activeLic && Number(activeLic.valor ?? 0) > 1) {
            return new Response(
                JSON.stringify({
                    success: false,
                    error: 'Já existe uma licença activa. Aguarde a expiração ou contacte o suporte.',
                }),
                { status: 400, headers: corsHeaders },
            )
        }

        const { data: pending } = await admin
            .from('transacoes_pagamento')
            .select('id')
            .eq('tipo_instituicao', tipo)
            .eq('instituicao_id', instituicaoId)
            .eq('provider', 'manual')
            .eq('estado', 'pendente')
            .maybeSingle()
        if (pending) {
            return new Response(
                JSON.stringify({
                    success: false,
                    error: 'Já existe um pedido de pagamento pendente.',
                    transaction_id: pending.id,
                }),
                { status: 400, headers: corsHeaders },
            )
        }

        let valor = DEFAULT_PRICES[plano]
        const { data: resolved } = await admin.rpc('resolver_preco_licenca', {
            p_tipo_instituicao: tipo,
            p_instituicao_id: instituicaoId,
            p_plano: plano,
        })
        if (resolved != null) {
            const n =
                typeof resolved === 'number'
                    ? resolved
                    : Number((resolved as { valor?: number })?.valor ?? resolved)
            if (!Number.isNaN(n) && n > 0) valor = n
        }

        const timestamp = Date.now().toString(36).toUpperCase()
        const random = Math.random().toString(36).substring(2, 6).toUpperCase()
        const reference = `${codigo}-${timestamp}-${random}`
        const escolaId = tipo === 'ESCOLA' ? instituicaoId : null

        const { data: transacao, error: txErr } = await admin
            .from('transacoes_pagamento')
            .insert({
                escola_id: escolaId,
                tipo_instituicao: tipo,
                instituicao_id: instituicaoId,
                provider: 'manual',
                provider_transaction_id: reference,
                valor,
                estado: 'pendente',
                metodo_pagamento: 'transferencia',
                moeda: 'AOA',
                descricao: `Licença ${plano} - ${nome} (${codigo})`,
                metadata: {
                    plano,
                    reference,
                    tipo: 'manual_subscription_request',
                    tipo_instituicao: tipo,
                    solicitado_em: new Date().toISOString(),
                    solicitado_por: userData.user.id,
                    preco_origem: 'resolver_preco_licenca',
                },
            })
            .select('id')
            .single()

        if (txErr) {
            console.error('request-manual-subscription insert error', txErr)
            return new Response(
                JSON.stringify({ success: false, error: 'Não foi possível registar o pedido' }),
                { status: 500, headers: corsHeaders },
            )
        }

        return new Response(
            JSON.stringify({
                success: true,
                transaction_id: transacao.id,
                reference,
                valor,
                moeda: 'AOA',
            }),
            { headers: corsHeaders },
        )
    } catch (error) {
        console.error('request-manual-subscription error', error)
        return new Response(JSON.stringify({ success: false, error: 'Erro interno do servidor' }), {
            status: 500,
            headers: corsHeaders,
        })
    }
})
