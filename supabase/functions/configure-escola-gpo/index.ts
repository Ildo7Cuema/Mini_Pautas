import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

/**
 * Edge Function: Configure Escola GPO (propinas online)
 * POST /configure-escola-gpo
 *
 * Actions: get / save
 * Auth: ESCOLA admin for their escola_id, or SUPERADMIN
 *
 * Public fields upserted to escola_gpo_config.
 * Secrets upserted to payment_provider_secrets (escopo='escola').
 * Never returns secrets in clear — masked on output.
 */

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Content-Type': 'application/json',
}

type Provider = 'emis_gpo' | 'proxypay' | 'appypay'

interface Body {
    action?: 'get' | 'save'
    escola_id: string
    pagamento_online_habilitado?: boolean
    provider_ativo?: Provider
    ambiente?: 'sandbox' | 'producao'
    modo_integracao?: 'api' | 'webframe'
    merchant_id?: string
    client_id?: string
    client_secret?: string
    webhook_secret?: string
    api_url?: string
}

function mask(v: string | null | undefined): string | null {
    if (!v) return null
    if (v.length <= 4) return '****'
    return `${'*'.repeat(Math.min(8, v.length - 4))}${v.slice(-4)}`
}

function isUuid(v: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)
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

        const body: Body =
            req.method === 'GET' ? { escola_id: '' } : ((await req.json().catch(() => ({}))) as Body)
        const action = body.action || (req.method === 'GET' ? 'get' : 'save')

        if (!body.escola_id || !isUuid(body.escola_id)) {
            return new Response(JSON.stringify({ success: false, error: 'escola_id inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }

        // Authorization: SUPERADMIN or ESCOLA admin for their own escola_id
        const { data: isSa } = await userClient.rpc('is_superadmin')
        if (!isSa) {
            const { data: prof } = await admin
                .from('user_profiles')
                .select('tipo_perfil, escola_id')
                .eq('user_id', userData.user.id)
                .eq('ativo', true)
                .maybeSingle()
            if (!prof || prof.tipo_perfil !== 'ESCOLA' || prof.escola_id !== body.escola_id) {
                return new Response(
                    JSON.stringify({ success: false, error: 'Sem permissão para esta escola' }),
                    { status: 403, headers: corsHeaders },
                )
            }
        }

        const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
        const webhookUrl = `${supabaseUrl}/functions/v1/tuition-webhook`

        // ── GET ──────────────────────────────────────────────────────────────
        if (action === 'get') {
            const { data: gpoRow } = await admin
                .from('escola_gpo_config')
                .select('*')
                .eq('escola_id', body.escola_id)
                .maybeSingle()

            const provider = (gpoRow?.provider_ativo || 'emis_gpo') as string

            const { data: secrets } = await admin
                .from('payment_provider_secrets')
                .select('client_id, client_secret, merchant_id, webhook_secret, api_url')
                .eq('escopo', 'escola')
                .eq('escola_id', body.escola_id)
                .eq('provider', provider)
                .maybeSingle()

            const credenciais = !!(secrets?.client_id && secrets?.client_secret && secrets?.merchant_id)

            return new Response(
                JSON.stringify({
                    success: true,
                    config: {
                        escola_id: body.escola_id,
                        pagamento_online_habilitado: gpoRow?.pagamento_online_habilitado ?? false,
                        provider_ativo: provider,
                        ambiente: gpoRow?.ambiente || 'sandbox',
                        modo_integracao:
                            gpoRow?.modo_integracao === 'webframe' ||
                            gpoRow?.modo_integracao === 'iframe'
                                ? 'webframe'
                                : 'api',
                        merchant_id: secrets?.merchant_id || gpoRow?.merchant_id || '',
                        credenciais_configuradas: credenciais,
                        client_id_masked: mask(secrets?.client_id),
                        client_secret_masked: mask(secrets?.client_secret),
                        webhook_secret_masked: mask(secrets?.webhook_secret),
                        api_url: secrets?.api_url || '',
                        webhook_url: webhookUrl,
                    },
                }),
                { headers: corsHeaders },
            )
        }

        // ── SAVE ─────────────────────────────────────────────────────────────
        const provider = (body.provider_ativo || 'emis_gpo') as Provider
        if (!['emis_gpo', 'proxypay', 'appypay'].includes(provider)) {
            return new Response(JSON.stringify({ success: false, error: 'Provider inválido' }), {
                status: 400,
                headers: corsHeaders,
            })
        }

        // Load existing secrets to merge (escopo=escola, escola_id)
        const { data: existing } = await admin
            .from('payment_provider_secrets')
            .select('*')
            .eq('escopo', 'escola')
            .eq('escola_id', body.escola_id)
            .eq('provider', provider)
            .maybeSingle()

        const nextSecrets = {
            escopo: 'escola',
            escola_id: body.escola_id,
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

        const online = !!body.pagamento_online_habilitado
        if (online && !credenciaisOk) {
            return new Response(
                JSON.stringify({
                    success: false,
                    error: 'Não é possível activar pagamento online sem credenciais (Client ID, Secret e Merchant ID).',
                }),
                { status: 400, headers: corsHeaders },
            )
        }

        // Upsert secrets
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

        const modoIntegracao =
            body.modo_integracao === 'webframe' || body.modo_integracao === 'api'
                ? body.modo_integracao
                : 'api'

        // Upsert escola_gpo_config (public fields — never credentials)
        const { error: gpoErr } = await admin.from('escola_gpo_config').upsert(
            {
                escola_id: body.escola_id,
                pagamento_online_habilitado: online,
                provider_ativo: provider,
                ambiente: body.ambiente || 'sandbox',
                modo_integracao: modoIntegracao,
                merchant_id: nextSecrets.merchant_id || null,
                updated_at: new Date().toISOString(),
                updated_by: userData.user.id,
            },
            { onConflict: 'escola_id' },
        )
        if (gpoErr) throw gpoErr

        return new Response(
            JSON.stringify({
                success: true,
                config: {
                    escola_id: body.escola_id,
                    pagamento_online_habilitado: online,
                    provider_ativo: provider,
                    ambiente: body.ambiente || 'sandbox',
                    modo_integracao: modoIntegracao,
                    merchant_id: nextSecrets.merchant_id || '',
                    credenciais_configuradas: credenciaisOk,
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
        console.error('configure-escola-gpo error:', error)
        return new Response(
            JSON.stringify({
                success: false,
                error: error instanceof Error ? error.message : 'Erro interno',
            }),
            { status: 500, headers: corsHeaders },
        )
    }
})
