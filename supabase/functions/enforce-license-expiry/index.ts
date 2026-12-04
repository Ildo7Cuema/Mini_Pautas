/**
 * Edge Function: Enforce License Expiry
 *
 * POST /enforce-license-expiry
 *
 * Runs `verificar_licencas_expiradas` to mark expired licenses and block
 * Escola / DM / DP without a valid subscription. Intended for daily cron
 * (Supabase Dashboard → Edge Functions → Schedules, or external cron).
 *
 * Auth (one of):
 *   Authorization: Bearer <CRON_SECRET>   // preferred for scheduled callers
 *   Authorization: Bearer <SERVICE_ROLE_KEY>
 *
 * Deploy:
 *   supabase functions deploy enforce-license-expiry
 *   supabase secrets set CRON_SECRET=<random-strong-secret>
 *
 * Schedule example (curl from cron):
 *   curl -X POST "$SUPABASE_URL/functions/v1/enforce-license-expiry" \
 *     -H "Authorization: Bearer $CRON_SECRET"
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function timingSafeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false
    let mismatch = 0
    for (let i = 0; i < a.length; i++) {
        mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
    }
    return mismatch === 0
}

function extractBearer(req: Request): string | null {
    const header = req.headers.get('Authorization') || ''
    const match = header.match(/^Bearer\s+(.+)$/i)
    return match?.[1]?.trim() || null
}

function isAuthorized(token: string | null): boolean {
    if (!token) return false

    const cronSecret = Deno.env.get('CRON_SECRET') || ''
    const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''

    if (cronSecret && timingSafeEqual(token, cronSecret)) return true
    if (serviceRole && timingSafeEqual(token, serviceRole)) return true
    return false
}

serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: corsHeaders })
    }

    if (req.method !== 'POST') {
        return new Response(JSON.stringify({ error: 'Method not allowed' }), {
            status: 405,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
    }

    try {
        const token = extractBearer(req)
        if (!isAuthorized(token)) {
            return new Response(JSON.stringify({ error: 'Unauthorized' }), {
                status: 401,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            })
        }

        const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
        const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

        if (!supabaseUrl || !serviceRole) {
            return new Response(JSON.stringify({ error: 'Server misconfigured' }), {
                status: 500,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            })
        }

        const admin = createClient(supabaseUrl, serviceRole, {
            auth: { persistSession: false, autoRefreshToken: false },
        })

        const { data, error } = await admin.rpc('verificar_licencas_expiradas')

        if (error) {
            console.error('verificar_licencas_expiradas error:', error)
            return new Response(
                JSON.stringify({ success: false, error: error.message }),
                {
                    status: 500,
                    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
                }
            )
        }

        const rows = Array.isArray(data) ? data : []
        return new Response(
            JSON.stringify({
                success: true,
                checked_at: new Date().toISOString(),
                affected_count: rows.length,
                affected: rows,
            }),
            {
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
        )
    } catch (error) {
        console.error('enforce-license-expiry error:', error)
        return new Response(
            JSON.stringify({
                success: false,
                error: error instanceof Error ? error.message : 'Erro interno',
            }),
            {
                status: 500,
                headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
        )
    }
})
