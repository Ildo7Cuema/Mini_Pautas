import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

/**
 * Edge Function: Configure Payment Gateway (plataforma — SUPERADMIN only)
 * POST /configure-payment-gateway
 */

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Content-Type': 'application/json',
}

type Provider = 'emis_gpo' | 'proxypay' | 'appypay'
type ProviderAtivo = Provider | 'manual'

interface Body {
    action?: 'get' | 'save'
    pagamento_online_habilitado?: boolean
    provider_ativo?: ProviderAtivo
    ambiente?: 'sandbox' | 'producao'
    modo_integracao?: 'api' | 'webframe'
    merchant_id?: string
    mensagem_modo_manual?: string
    client_id?: string
    client_secret?: string
    webhook_secret?: string
    api_url?: string
    dados_bancarios?: Record<string, string>
    superadmin_whatsapp?: Record<string, string>
}

function mask(v: string | null | undefined): string | null {
    if (!v) return null
    if (v.length <= 4) return '****'
    return `${'*'.repeat(Math.min(8, v.length - 4))}${v.slice(-4)}`
}

serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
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

        const { data: isSa, error: saErr } = await userClient.rpc('is_superadmin')
        if (saErr || !isSa) {
            // fallback role_cache
            const { data: rc } = await admin
                .from('role_cache')
                .select('is_superadmin, tipo_perfil')
                .eq('user_id', userData.user.id)
                .maybeSingle()
            if (!rc?.is_superadmin && rc?.tipo_perfil !== 'SUPERADMIN') {
                return new Response(JSON.stringify({ success: false, error: 'Apenas SUPERADMIN' }), {
                    status: 403,
                    headers: corsHeaders,
                })
            }
        }

        const body: Body =
            req.method === 'GET' ? { action: 'get' } : ((await req.json().catch(() => ({}))) as Body)
        const action = body.action || (req.method === 'GET' ? 'get' : 'save')

        const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
        const webhookUrl = `${supabaseUrl}/functions/v1/payment-webhook`

        if (action === 'get') {
            const { data: modoRow } = await admin
                .from('configuracoes_sistema')
                .select('valor')
                .eq('chave', 'modo_pagamento')
                .maybeSingle()
            const { data: bancoRow } = await admin
                .from('configuracoes_sistema')
                .select('valor')
                .eq('chave', 'dados_bancarios')
                .maybeSingle()
            const { data: waRow } = await admin
                .from('configuracoes_sistema')
                .select('valor')
                .eq('chave', 'superadmin_whatsapp')
                .maybeSingle()

            const modo = (modoRow?.valor || {}) as Record<string, unknown>
            const providerAtivo = (modo.provider_ativo as string) || 'emis_gpo'
            const secretsProvider =
                providerAtivo === 'manual' ? 'emis_gpo' : providerAtivo

            const { data: secrets } = await admin
                .from('payment_provider_secrets')
                .select('client_id, client_secret, merchant_id, webhook_secret, api_url, provider')
                .eq('escopo', 'plataforma')
                .eq('provider', secretsProvider)
                .maybeSingle()

            const credenciais =
                !!(secrets?.client_id && secrets?.client_secret && secrets?.merchant_id) ||
                !!(
                    Deno.env.get('EMIS_CLIENT_ID') &&
                    Deno.env.get('EMIS_CLIENT_SECRET') &&
                    Deno.env.get('EMIS_MERCHANT_ID')
                )

            return new Response(
                JSON.stringify({
                    success: true,
                    config: {
                        ...modo,
                        credenciais_configuradas: credenciais,
                        merchant_id: secrets?.merchant_id || modo.merchant_id || '',
                        client_id_masked: mask(secrets?.client_id),
                        client_secret_masked: mask(secrets?.client_secret),
                        webhook_secret_masked: mask(secrets?.webhook_secret),
                        api_url: secrets?.api_url || '',
                        webhook_url: webhookUrl,
                    },
                    dados_bancarios: bancoRow?.valor || null,
                    superadmin_whatsapp: waRow?.valor || null,
                }),
                { headers: corsHeaders },
            )
        }

        // SAVE
        const requestedProvider = (body.provider_ativo || 'emis_gpo') as string
        if (!['emis_gpo', 'proxypay', 'appypay', 'manual'].includes(requestedProvider)) {
            return new Response(JSON.stringify({ success: false, error: 'Provider inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }

        const isManual = requestedProvider === 'manual'
        const provider = (isManual ? 'emis_gpo' : requestedProvider) as Provider

        // Load existing secrets to merge (only for real gateways)
        const { data: existing } = await admin
            .from('payment_provider_secrets')
            .select('*')
            .eq('escopo', 'plataforma')
            .eq('provider', provider)
            .maybeSingle()

        const nextSecrets = {
            escopo: 'plataforma',
            escola_id: null,
            provider,
            client_id:
                body.client_id && body.client_id.trim()
                    ? body.client_id.trim()
                    : existing?.client_id || null,
            client_secret:
                body.client_secret && body.client_secret.trim() && !body.client_secret.includes('*')
                    ? body.client_secret.trim()
                    : existing?.client_secret || null,
            merchant_id:
                body.merchant_id && body.merchant_id.trim()
                    ? body.merchant_id.trim()
                    : existing?.merchant_id || null,
            webhook_secret:
                body.webhook_secret &&
                body.webhook_secret.trim() &&
                !body.webhook_secret.includes('*')
                    ? body.webhook_secret.trim()
                    : existing?.webhook_secret || null,
            api_url:
                body.api_url && body.api_url.trim()
                    ? body.api_url.trim()
                    : existing?.api_url ||
                      (body.ambiente === 'sandbox'
                          ? 'https://sandbox.gpo.emis.co.ao/api/v1'
                          : 'https://gpo.emis.co.ao/api/v1'),
            updated_at: new Date().toISOString(),
            updated_by: userData.user.id,
        }

        const credenciaisOk = !!(
            nextSecrets.client_id &&
            nextSecrets.client_secret &&
            nextSecrets.merchant_id
        )

        // Manual mode always disables online payments
        let online = isManual ? false : !!body.pagamento_online_habilitado
        if (online && !credenciaisOk) {
            return new Response(
                JSON.stringify({
                    success: false,
                    error: 'Não é possível activar pagamento online sem credenciais do provider (Client ID, Secret e Merchant ID).',
                }),
                { status: 400, headers: corsHeaders },
            )
        }

        // Persist secrets only when configuring a real gateway (not "manual")
        if (!isManual) {
            if (existing?.id) {
                const { error } = await admin
                    .from('payment_provider_secrets')
                    .update(nextSecrets)
                    .eq('id', existing.id)
                if (error) throw error
            } else if (nextSecrets.client_id || nextSecrets.merchant_id) {
                const { error } = await admin.from('payment_provider_secrets').insert(nextSecrets)
                if (error) throw error
            }
        }

        const { data: modoRow } = await admin
            .from('configuracoes_sistema')
            .select('valor')
            .eq('chave', 'modo_pagamento')
            .maybeSingle()
        const prev = (modoRow?.valor || {}) as Record<string, unknown>

        const modoIntegracao =
            body.modo_integracao === 'webframe' || body.modo_integracao === 'api'
                ? body.modo_integracao
                : (prev.modo_integracao as string) === 'webframe' ||
                    (prev.modo_integracao as string) === 'iframe'
                  ? 'webframe'
                  : 'api'

        const modoValor = {
            ...prev,
            modo_atual: online ? 'online' : 'manual',
            pagamento_online_habilitado: online,
            // Persist UI selection including "manual"
            provider_ativo: isManual ? 'manual' : provider,
            ambiente: body.ambiente || prev.ambiente || 'sandbox',
            modo_integracao: modoIntegracao,
            merchant_id: isManual
                ? (prev.merchant_id as string) || ''
                : nextSecrets.merchant_id || '',
            credenciais_configuradas: isManual
                ? !!(prev.credenciais_configuradas as boolean)
                : credenciaisOk,
            providers_configurados:
                !isManual && credenciaisOk
                    ? Array.from(
                          new Set([
                              ...((prev.providers_configurados as string[]) || []),
                              provider,
                          ]),
                      )
                    : (prev.providers_configurados as string[]) || [],
            mensagem_modo_manual:
                body.mensagem_modo_manual ||
                (prev.mensagem_modo_manual as string) ||
                'Pagamento por transferência bancária. Envie o comprovativo pelo WhatsApp.',
        }

        const { error: modoErr } = await admin.from('configuracoes_sistema').upsert(
            {
                chave: 'modo_pagamento',
                valor: modoValor,
                descricao: 'Configuração do modo de pagamento do sistema (manual ou online)',
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'chave' },
        )
        if (modoErr) throw modoErr

        if (body.dados_bancarios) {
            await admin.from('configuracoes_sistema').upsert(
                {
                    chave: 'dados_bancarios',
                    valor: body.dados_bancarios,
                    descricao: 'Dados bancários para transferências e pagamentos manuais',
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'chave' },
            )
        }

        if (body.superadmin_whatsapp) {
            await admin.from('configuracoes_sistema').upsert(
                {
                    chave: 'superadmin_whatsapp',
                    valor: body.superadmin_whatsapp,
                    descricao: 'Contato WhatsApp do SuperAdmin para receber comprovativos',
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'chave' },
            )
        }

        return new Response(
            JSON.stringify({
                success: true,
                config: {
                    ...modoValor,
                    client_id_masked: mask(nextSecrets.client_id),
                    client_secret_masked: mask(nextSecrets.client_secret),
                    webhook_secret_masked: mask(nextSecrets.webhook_secret),
                    api_url: nextSecrets.api_url,
                    webhook_url: webhookUrl,
                },
            }),
            { headers: corsHeaders },
        )
    } catch (error) {
        console.error('configure-payment-gateway error:', error)
        return new Response(
            JSON.stringify({
                success: false,
                error: error instanceof Error ? error.message : 'Erro interno',
            }),
            { status: 500, headers: corsHeaders },
        )
    }
})
