import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

/**
 * Edge Function: Tuition Webhook
 *
 * POST /tuition-webhook
 *
 * Receives GPO payment callbacks for propinas.
 * On sucesso:
 *   - INSERT pagamentos_propinas (AGT compliant: hash placeholder, trigger overwrites)
 *   - generate numero_recibo via RPC gerar_numero_recibo(escola_id)
 *   - link pagamento_propina_id on the online transaction
 * Idempotent if already sucesso.
 *
 * Headers:
 *   x-provider   – payment provider (emis_gpo | proxypay | appypay)
 *   x-signature  – HMAC-SHA256 hex of raw body (or sha256=<hex>)
 *
 * Dev: SKIP_WEBHOOK_VERIFICATION=true (blocked in production)
 */

const ALLOWED_PROVIDERS = new Set(['emis_gpo', 'proxypay', 'appypay'])

interface WebhookPayload {
    transaction_id?: string
    reference?: string
    status: string
    amount?: number
    currency?: string
    provider_data?: Record<string, unknown>
}

function timingSafeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false
    let mismatch = 0
    for (let i = 0; i < a.length; i++) {
        mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
    }
    return mismatch === 0
}

function normalizeHex(input: string): string {
    return input.trim().toLowerCase().replace(/^sha256=/i, '')
}

async function hmacSha256Hex(secret: string, body: string): Promise<string> {
    const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
    )
    const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
    return Array.from(new Uint8Array(signature))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
}

async function verifyWebhookSignature(
    provider: string,
    signature: string | null,
    body: string,
    admin: ReturnType<typeof createClient>,
    escolaId: string | null,
): Promise<boolean> {
    const isProduction =
        (
            Deno.env.get('ENVIRONMENT') ||
            Deno.env.get('DENO_ENV') ||
            Deno.env.get('NODE_ENV') ||
            ''
        ).toLowerCase() === 'production'

    if (Deno.env.get('SKIP_WEBHOOK_VERIFICATION') === 'true') {
        if (isProduction) {
            console.error('SKIP_WEBHOOK_VERIFICATION is forbidden in production')
            return false
        }
        console.log('Webhook verification skipped (development mode)')
        return true
    }

    if (!ALLOWED_PROVIDERS.has(provider)) {
        console.error('Unknown payment provider:', provider)
        return false
    }

    // Try escola-scoped secret first (payment_provider_secrets escopo=escola)
    let secret: string | null = null
    if (escolaId) {
        const { data } = await admin
            .from('payment_provider_secrets')
            .select('webhook_secret')
            .eq('escopo', 'escola')
            .eq('escola_id', escolaId)
            .eq('provider', provider)
            .maybeSingle()
        secret = data?.webhook_secret || null
    }

    // Fallback to env
    if (!secret) {
        const envMap: Record<string, string> = {
            emis_gpo: Deno.env.get('EMIS_GPO_WEBHOOK_SECRET') || '',
            proxypay: Deno.env.get('PROXYPAY_WEBHOOK_SECRET') || '',
            appypay: Deno.env.get('APPYPAY_WEBHOOK_SECRET') || '',
        }
        secret = envMap[provider] || ''
    }

    if (!secret) {
        console.error('Missing webhook secret for provider:', provider)
        return false
    }

    if (!signature) {
        console.error('Missing signature for provider:', provider)
        return false
    }

    const expected = await hmacSha256Hex(secret, body)
    const provided = normalizeHex(signature)
    return timingSafeEqual(expected, provided)
}

function mapProviderStatus(provider: string, providerStatus: string): string {
    const statusMaps: Record<string, Record<string, string>> = {
        emis_gpo: {
            PAID: 'sucesso',
            APPROVED: 'sucesso',
            FAILED: 'falha',
            CANCELLED: 'cancelado',
            PENDING: 'processando',
            EXPIRED: 'cancelado',
            success: 'sucesso',
            failed: 'falha',
            cancelled: 'cancelado',
            pending: 'processando',
        },
        proxypay: {
            paid: 'sucesso',
            pending: 'processando',
            failed: 'falha',
            deleted: 'cancelado',
            success: 'sucesso',
            cancelled: 'cancelado',
        },
        appypay: {
            completed: 'sucesso',
            processing: 'processando',
            failed: 'falha',
            cancelled: 'cancelado',
            success: 'sucesso',
            pending: 'processando',
        },
    }
    return statusMaps[provider]?.[providerStatus] || providerStatus
}

function isSafeRef(value: string): boolean {
    return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
}

serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', {
            headers: {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'POST, OPTIONS',
                'Access-Control-Allow-Headers':
                    'authorization, x-client-info, apikey, content-type, x-provider, x-signature',
            },
        })
    }

    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: { 'Content-Type': 'application/json' },
        })
    }

    try {
        const provider = (req.headers.get('x-provider') || 'emis_gpo').toLowerCase()
        const signature = req.headers.get('x-signature')
        const rawBody = await req.text()

        const admin = createClient(
            Deno.env.get('SUPABASE_URL') ?? '',
            Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
        )

        const payload: WebhookPayload = JSON.parse(rawBody)

        const ref = payload.transaction_id || payload.reference
        if (!ref || !isSafeRef(String(ref))) {
            return new Response(
                JSON.stringify({ error: 'Missing or invalid transaction_id / reference' }),
                { status: 400, headers: { 'Content-Type': 'application/json' } },
            )
        }
        const safeRef = String(ref)

        // Locate the transaction in transacoes_propinas_online
        let transacao: Record<string, unknown> | null = null

        {
            const { data } = await admin
                .from('transacoes_propinas_online')
                .select('*')
                .eq('provider', provider)
                .eq('provider_transaction_id', safeRef)
                .maybeSingle()
            if (data) transacao = data
        }

        if (!transacao) {
            const { data } = await admin
                .from('transacoes_propinas_online')
                .select('*')
                .eq('provider', provider)
                .contains('metadata', { reference: safeRef })
                .maybeSingle()
            if (data) transacao = data
        }

        if (!transacao && /^[0-9a-f-]{36}$/i.test(safeRef)) {
            const { data } = await admin
                .from('transacoes_propinas_online')
                .select('*')
                .eq('id', safeRef)
                .maybeSingle()
            if (data) transacao = data
        }

        if (!transacao) {
            console.error('Tuition transaction not found:', safeRef)
            return new Response(JSON.stringify({ error: 'Transação de propina não encontrada' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json' },
            })
        }

        const escolaId = transacao.escola_id as string

        // Verify signature (escola-scoped secret or env fallback)
        if (!(await verifyWebhookSignature(provider, signature, rawBody, admin, escolaId))) {
            console.error('Tuition webhook signature verification failed for provider:', provider)
            return new Response(JSON.stringify({ error: 'Invalid signature' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            })
        }

        const internalStatus = mapProviderStatus(provider, payload.status)

        // Amount sanity check
        if (
            payload.amount != null &&
            transacao.valor != null &&
            Number(payload.amount) !== Number(transacao.valor)
        ) {
            console.error('Tuition webhook amount mismatch', {
                expected: transacao.valor,
                received: payload.amount,
            })
            return new Response(JSON.stringify({ error: 'Amount mismatch' }), {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            })
        }

        // Update transaction status
        const { error: updateErr } = await admin
            .from('transacoes_propinas_online')
            .update({
                estado: internalStatus,
                provider_transaction_id:
                    payload.transaction_id || transacao.provider_transaction_id,
                metadata: {
                    ...(transacao.metadata as Record<string, unknown> || {}),
                    webhook_received_at: new Date().toISOString(),
                    provider_data: payload.provider_data,
                },
                updated_at: new Date().toISOString(),
            })
            .eq('id', transacao.id as string)

        if (updateErr) {
            console.error('Error updating tuition transaction:', updateErr)
            return new Response(JSON.stringify({ error: 'Erro ao actualizar transação' }), {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
            })
        }

        let pagamentoPrpinaIdOut: string | null =
            (transacao.pagamento_propina_id as string) || null

        // On sucesso: insert pagamento_propina and link it
        if (internalStatus === 'sucesso' && transacao.estado !== 'sucesso') {
            const alunoId = transacao.aluno_id as string
            const mesRef = transacao.mes_referencia as number
            const anoRef = transacao.ano_referencia as number
            const valor = Number(transacao.valor)

            // Check idempotent: does a valid payment already exist for this month?
            const { data: existing } = await admin
                .from('pagamentos_propinas')
                .select('id')
                .eq('aluno_id', alunoId)
                .eq('mes_referencia', mesRef)
                .eq('ano_referencia', anoRef)
                .eq('estado', 'valido')
                .maybeSingle()

            let pagamentoPrpinaId: string | null = existing?.id || null

            if (!existing) {
                // Generate receipt number via RPC (retries handled in RPC)
                const { data: numeroRecibo, error: reciboErr } = await admin.rpc(
                    'gerar_numero_recibo',
                    { p_escola_id: escolaId },
                )

                if (reciboErr || !numeroRecibo) {
                    console.error('Error generating receipt number for tuition:', reciboErr)
                    // Fail webhook so provider retries — FR AGT is mandatory on success
                    return new Response(
                        JSON.stringify({
                            error: 'Falha ao emitir Factura-Recibo AGT (número de recibo)',
                        }),
                        { status: 500, headers: { 'Content-Type': 'application/json' } },
                    )
                }

                const dataPagamento = new Date().toISOString()
                // Placeholder hash — trigger generate_hash_chained overwrites on INSERT
                const hashInput = `${dataPagamento}${numeroRecibo}${valor.toFixed(2)}`
                const simpleHash = btoa(hashInput).replace(/[^a-zA-Z0-9]/g, '').substring(0, 100)
                const hash = `AGT:${simpleHash}`.padEnd(60, 'X')
                const hash_control = simpleHash.substring(0, 4).toUpperCase()

                const { data: novoPag, error: pagErr } = await admin
                    .from('pagamentos_propinas')
                    .insert({
                        aluno_id: alunoId,
                        escola_id: escolaId,
                        mes_referencia: mesRef,
                        ano_referencia: anoRef,
                        valor,
                        metodo_pagamento: 'multicaixa_express',
                        numero_recibo: numeroRecibo,
                        data_pagamento: dataPagamento,
                        estado: 'valido',
                        hash,
                        hash_control,
                        sistema_certificado: 'Processado por programa válido n31.1/AGT20',
                        tipo_documento: 'FR',
                        observacao: `Pagamento online via ${provider} - Ref: ${safeRef}`,
                    })
                    .select('id, numero_recibo, tipo_documento, hash_control')
                    .single()

                if (pagErr || !novoPag) {
                    console.error('Error inserting pagamento_propina from webhook:', pagErr)
                    return new Response(
                        JSON.stringify({
                            error: 'Falha ao emitir Factura-Recibo AGT (inserção)',
                        }),
                        { status: 500, headers: { 'Content-Type': 'application/json' } },
                    )
                }
                pagamentoPrpinaId = novoPag.id
            }

            // Link pagamento to the online transaction
            if (pagamentoPrpinaId) {
                await admin
                    .from('transacoes_propinas_online')
                    .update({ pagamento_propina_id: pagamentoPrpinaId })
                    .eq('id', transacao.id as string)
                pagamentoPrpinaIdOut = pagamentoPrpinaId
            }

            console.log('Tuition payment confirmed and FR AGT inserted:', {
                aluno_id: alunoId,
                mes: mesRef,
                ano: anoRef,
                pagamento_id: pagamentoPrpinaId,
            })
        }

        return new Response(
            JSON.stringify({
                success: true,
                transaction_id: transacao.id,
                status: internalStatus,
                pagamento_propina_id: pagamentoPrpinaIdOut || undefined,
                message:
                    internalStatus === 'sucesso'
                        ? 'Pagamento confirmado e Factura-Recibo AGT emitida'
                        : `Status actualizado para: ${internalStatus}`,
            }),
            {
                headers: {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                },
            },
        )
    } catch (error) {
        console.error('tuition-webhook error:', error)
        return new Response(
            JSON.stringify({
                error: error instanceof Error ? error.message : 'Erro interno do servidor',
            }),
            {
                status: 500,
                headers: {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                },
            },
        )
    }
})
