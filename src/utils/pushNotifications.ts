import { supabase } from '../lib/supabaseClient'

export type PushPermissionState = NotificationPermission | 'unsupported'

let cachedVapidPublicKey: string | null =
    (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() || null

export function isPushSupported(): boolean {
    return (
        typeof window !== 'undefined' &&
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window
    )
}

export function isStandalonePwa(): boolean {
    if (typeof window === 'undefined') return false
    const nav = window.navigator as Navigator & { standalone?: boolean }
    return (
        window.matchMedia('(display-mode: standalone)').matches ||
        nav.standalone === true
    )
}

/** iOS Safari only delivers Web Push when the PWA is installed to the home screen. */
export function needsInstallForPush(): boolean {
    if (typeof navigator === 'undefined') return false
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent)
    return isIOS && !isStandalonePwa()
}

export function getPushPermission(): PushPermissionState {
    if (!isPushSupported()) return 'unsupported'
    return Notification.permission
}

/** Preference defaults to ON for every profile unless the user turns it off. */
function preferenceKey(userId: string) {
    return `edugest_push_pref_enabled_${userId}`
}

export function isPushPreferenceEnabled(userId: string): boolean {
    if (typeof localStorage === 'undefined') return true
    try {
        const raw = localStorage.getItem(preferenceKey(userId))
        if (raw === null) return true
        return raw !== '0' && raw !== 'false'
    } catch {
        return true
    }
}

export function setPushPreferenceEnabled(userId: string, enabled: boolean): void {
    if (typeof localStorage === 'undefined') return
    try {
        localStorage.setItem(preferenceKey(userId), enabled ? '1' : '0')
    } catch {
        /* ignore */
    }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
    const raw = atob(base64)
    const output = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) {
        output[i] = raw.charCodeAt(i)
    }
    return output
}

function subscriptionKeys(sub: PushSubscription): { p256dh: string; auth: string } | null {
    const json = sub.toJSON()
    const p256dh = json.keys?.p256dh
    const auth = json.keys?.auth
    if (!p256dh || !auth) return null
    return { p256dh, auth }
}

/**
 * Resolve VAPID public key: Vite env first, then Edge Function (production-safe).
 */
export async function resolveVapidPublicKey(): Promise<string | null> {
    if (cachedVapidPublicKey) return cachedVapidPublicKey

    const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '')
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
    if (!supabaseUrl || !anonKey) return null

    try {
        const res = await fetch(`${supabaseUrl}/functions/v1/send-web-push`, {
            method: 'GET',
            headers: {
                apikey: anonKey,
                Authorization: `Bearer ${anonKey}`,
            },
        })
        if (!res.ok) {
            console.warn('[push] failed to fetch VAPID public key:', res.status)
            return null
        }
        const data = (await res.json()) as { publicKey?: string }
        const key = data.publicKey?.trim()
        if (key) {
            cachedVapidPublicKey = key
            return key
        }
    } catch (err) {
        console.warn('[push] VAPID public key fetch error:', err)
    }
    return null
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
    if (!isPushSupported()) return null
    const registration = await navigator.serviceWorker.ready
    return registration.pushManager.getSubscription()
}

/**
 * Request permission, subscribe to Web Push, and persist the endpoint for the user.
 */
export async function enablePushNotifications(
    userId: string,
): Promise<{ ok: boolean; error?: string }> {
    if (!isPushSupported()) {
        return { ok: false, error: 'Este dispositivo não suporta notificações push.' }
    }
    if (needsInstallForPush()) {
        return {
            ok: false,
            error: 'No iPhone/iPad, instale o EduGest no ecrã inicial (Partilhar → Adicionar ao Ecrã de Início) e active depois as notificações.',
        }
    }

    const vapidPublicKey = await resolveVapidPublicKey()
    if (!vapidPublicKey) {
        return {
            ok: false,
            error: 'Chave VAPID não disponível. Em produção configure VITE_VAPID_PUBLIC_KEY na Vercel (ou faça redeploy com a versão que obtém a chave da Edge Function).',
        }
    }

    let permission = Notification.permission
    if (permission === 'default') {
        permission = await Notification.requestPermission()
    }
    if (permission !== 'granted') {
        return {
            ok: false,
            error: 'Permissão de notificações negada. Active-a nas definições do browser/sistema.',
        }
    }

    try {
        const registration = await navigator.serviceWorker.ready
        let subscription = await registration.pushManager.getSubscription()
        if (!subscription) {
            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
            })
        }

        const keys = subscriptionKeys(subscription)
        if (!keys) {
            return { ok: false, error: 'Não foi possível ler as chaves da subscrição.' }
        }

        const { error } = await supabase.from('push_subscriptions').upsert(
            {
                user_id: userId,
                endpoint: subscription.endpoint,
                p256dh: keys.p256dh,
                auth: keys.auth,
                user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : null,
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'endpoint' },
        )

        if (error) {
            console.error('[push] upsert failed:', error)
            return { ok: false, error: 'Falha ao guardar a subscrição no servidor.' }
        }

        return { ok: true }
    } catch (err) {
        console.error('[push] enable failed:', err)
        return {
            ok: false,
            error: err instanceof Error ? err.message : 'Falha ao activar notificações push.',
        }
    }
}

/**
 * Unsubscribe locally and remove the endpoint from Supabase.
 */
export async function disablePushNotifications(
    userId: string,
): Promise<{ ok: boolean; error?: string }> {
    try {
        const subscription = await getExistingPushSubscription()
        const endpoint = subscription?.endpoint

        if (subscription) {
            await subscription.unsubscribe()
        }

        if (endpoint) {
            await supabase
                .from('push_subscriptions')
                .delete()
                .eq('user_id', userId)
                .eq('endpoint', endpoint)
        } else {
            await supabase.from('push_subscriptions').delete().eq('user_id', userId)
        }

        return { ok: true }
    } catch (err) {
        console.error('[push] disable failed:', err)
        return {
            ok: false,
            error: err instanceof Error ? err.message : 'Falha ao desactivar notificações.',
        }
    }
}

/**
 * If permission is already granted, ensure the subscription is registered (e.g. after login / SW update).
 */
export async function syncPushSubscriptionIfGranted(userId: string): Promise<void> {
    if (!isPushSupported()) return
    if (!isPushPreferenceEnabled(userId)) return
    if (needsInstallForPush()) return
    if (Notification.permission !== 'granted') return

    try {
        await enablePushNotifications(userId)
    } catch (err) {
        console.warn('[push] sync skipped:', err)
    }
}

/**
 * Default-ON: try to activate push for this user.
 * Browsers/iOS may require a user gesture for the first permission prompt —
 * in that case we arm a one-time pointer/keydown listener.
 */
export async function ensurePushEnabledByDefault(userId: string): Promise<void> {
    if (!userId || !isPushSupported()) return
    if (!isPushPreferenceEnabled(userId)) return
    if (needsInstallForPush()) return
    if (Notification.permission === 'denied') return

    const tryEnable = async () => {
        if (!isPushPreferenceEnabled(userId)) return
        const result = await enablePushNotifications(userId)
        if (result.ok) return true
        return false
    }

    const ok = await tryEnable()
    if (ok) return
    if (Notification.permission === 'denied') return

    // First interaction after login satisfies iOS/Chrome user-activation rules
    const onGesture = async () => {
        window.removeEventListener('pointerdown', onGesture, true)
        window.removeEventListener('keydown', onGesture, true)
        await tryEnable()
    }
    window.addEventListener('pointerdown', onGesture, true)
    window.addEventListener('keydown', onGesture, true)
}
