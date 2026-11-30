import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

/**
 * Edge Function: send-web-push
 *
 * Called by DB trigger (x-push-secret) or service role after a row is
 * inserted into notificacoes. Sends Web Push ONLY to device subscriptions
 * of that row's destinatario_id — never a broadcast to all profiles.
 *
 * Targeting is decided when the notification is created (e.g. escola_nova
 * inserts rows only for SUPERADMIN). This function just delivers to that user.
 *
 * Secrets (supabase secrets set ...):
 *   VAPID_PUBLIC_KEY
 *   VAPID_PRIVATE_KEY
 *   VAPID_SUBJECT          optional, default mailto:noreply@edugest.ao
 *   PUSH_DISPATCH_SECRET   shared with push_dispatch_settings.dispatch_secret
 *   FRONTEND_URL           optional, for declarative navigate URLs
 */

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':
        'authorization, x-client-info, apikey, content-type, x-push-secret',
}

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    })
}

interface PushPayload {
    destinatario_id?: string
    titulo?: string
    mensagem?: string
    link?: string
    tipo?: string
    notificacao_id?: string
}

interface SubscriptionRow {
    id: string
    endpoint: string
    p256dh: string
    auth: string
}

function isAuthorized(req: Request): boolean {
    const pushSecret = Deno.env.get('PUSH_DISPATCH_SECRET') || ''
    const headerSecret = req.headers.get('x-push-secret') || ''
    if (pushSecret && headerSecret && headerSecret === pushSecret) {
        return true
    }

    const auth = req.headers.get('Authorization') || ''
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
    if (serviceKey && auth === `Bearer ${serviceKey}`) {
        return true
    }

    return false
}

serve(async (req) => {
    if (req.method === 'OPTIONS') {
        return new Response('ok', { headers: CORS_HEADERS })
    }

    // Public: VAPID public key only (safe to expose; needed by the browser Push API)
    if (req.method === 'GET') {
        const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')
        if (!vapidPublic) {
            return json({ error: 'VAPID public key not configured' }, 503)
        }
        return json({ publicKey: vapidPublic })
    }

    if (req.method !== 'POST') {
        return json({ error: 'Method not allowed' }, 405)
    }

    if (!isAuthorized(req)) {
        return json({ error: 'Unauthorized' }, 401)
    }

    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:noreply@edugest.ao'
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!vapidPublic || !vapidPrivate) {
        return json({ error: 'VAPID keys not configured', sent: 0 }, 503)
    }
    if (!supabaseUrl || !serviceKey) {
        return json({ error: 'Supabase env missing', sent: 0 }, 503)
    }

    let body: PushPayload
    try {
        body = await req.json()
    } catch {
        return json({ error: 'Invalid JSON' }, 400)
    }

    const destinatarioId = String(body.destinatario_id || '').trim()
    if (!destinatarioId) {
        return json({ error: 'destinatario_id required' }, 400)
    }

    const titulo = String(body.titulo || 'EduGest Angola').slice(0, 120)
    const mensagem = String(body.mensagem || '').slice(0, 240)
    const link = String(body.link || '').trim()
    const page = link && !link.startsWith('http') ? link.replace(/^\//, '') : ''
    const openUrl = page ? `/?page=${encodeURIComponent(page)}` : '/'

    const admin = createClient(supabaseUrl, serviceKey)
    const { data: subs, error: subErr } = await admin
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .eq('user_id', destinatarioId)

    if (subErr) {
        console.error('push_subscriptions query failed:', subErr.message)
        return json({ error: subErr.message, sent: 0 }, 500)
    }

    const rows = (subs || []) as SubscriptionRow[]
    if (rows.length === 0) {
        return json({ sent: 0, skipped: 'no_subscriptions' })
    }

    // Unread count for home-screen app icon badge (Badging API via service worker)
    let unreadCount = 1
    try {
        const { count, error: countErr } = await admin
            .from('notificacoes')
            .select('*', { count: 'exact', head: true })
            .eq('destinatario_id', destinatarioId)
            .eq('lida', false)
        if (!countErr && typeof count === 'number') {
            unreadCount = Math.max(1, count)
        }
    } catch (err) {
        console.warn('unread count failed:', err)
    }

    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate)

    const frontendBase = (
        Deno.env.get('FRONTEND_URL') ||
        'https://mini-pautas.vercel.app'
    ).replace(/\/$/, '')
    const absoluteNavigate = `${frontendBase}${openUrl.startsWith('/') ? openUrl : `/${openUrl}`}`
    const notifTag = body.notificacao_id ? `notif-${body.notificacao_id}` : 'edugest-notification'

    // Classic SW fields + Safari Declarative Web Push (web_push: 8030 + app_badge)
    const payload = JSON.stringify({
        web_push: 8030,
        title: titulo,
        body: mensagem,
        url: openUrl,
        link: page || undefined,
        tag: notifTag,
        tipo: body.tipo || undefined,
        unreadCount,
        app_badge: unreadCount,
        notification: {
            title: titulo,
            body: mensagem,
            navigate: absoluteNavigate,
            tag: notifTag,
            icon: `${frontendBase}/favicon.png`,
        },
    })

    let sent = 0
    const staleIds: string[] = []

    await Promise.all(
        rows.map(async (row) => {
            try {
                await webpush.sendNotification(
                    {
                        endpoint: row.endpoint,
                        keys: { p256dh: row.p256dh, auth: row.auth },
                    },
                    payload,
                    { TTL: 60 * 60 * 12, urgency: 'normal' },
                )
                sent += 1
            } catch (err: unknown) {
                const statusCode =
                    err && typeof err === 'object' && 'statusCode' in err
                        ? Number((err as { statusCode?: number }).statusCode)
                        : 0
                if (statusCode === 404 || statusCode === 410) {
                    staleIds.push(row.id)
                } else {
                    console.error('web-push send failed:', row.id, err)
                }
            }
        }),
    )

    if (staleIds.length > 0) {
        await admin.from('push_subscriptions').delete().in('id', staleIds)
    }

    return json({ sent, removed_stale: staleIds.length })
})
