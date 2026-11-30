/**
 * App icon badge (home screen) — Badging API
 * Supported on installed PWAs: Chrome/Android, Safari iOS 16.4+.
 */

type BadgeNavigator = Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>
    clearAppBadge?: () => Promise<void>
}

export function isAppBadgeSupported(): boolean {
    if (typeof navigator === 'undefined') return false
    const nav = navigator as BadgeNavigator
    return typeof nav.setAppBadge === 'function'
}

/** Show unread count on the home-screen app icon (0 clears). */
export async function setAppIconBadge(count: number): Promise<void> {
    if (!isAppBadgeSupported()) return
    const nav = navigator as BadgeNavigator
    try {
        // iOS: badges only appear with notification permission, and only on Home Screen PWAs
        if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
            return
        }
        const n = Math.max(0, Math.floor(Number(count) || 0))
        if (n > 0) {
            await nav.setAppBadge?.(n)
        } else {
            await nav.clearAppBadge?.()
        }
        // Also ask the SW (helps some iOS builds keep badge in sync)
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.ready.catch(() => null)
            reg?.active?.postMessage({ type: 'SET_APP_BADGE', count: n })
        }
    } catch (err) {
        console.warn('[badge] setAppIconBadge failed:', err)
    }
}

export async function clearAppIconBadge(): Promise<void> {
    await setAppIconBadge(0)
}
