import { supabase } from '../lib/supabaseClient'

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export type PushPermissionState = NotificationPermission | 'unsupported'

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
    if (!VAPID_PUBLIC_KEY) {
        return {
            ok: false,
            error: 'Chave VAPID não configurada (VITE_VAPID_PUBLIC_KEY).',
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
                applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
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
            // Fallback: clear all for this user on this device if endpoint unknown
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
    if (!isPushSupported() || !VAPID_PUBLIC_KEY) return
    if (needsInstallForPush()) return
    if (Notification.permission !== 'granted') return

    try {
        await enablePushNotifications(userId)
    } catch (err) {
        console.warn('[push] sync skipped:', err)
    }
}
