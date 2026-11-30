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
        const n = Math.max(0, Math.floor(Number(count) || 0))
        if (n > 0) {
            await nav.setAppBadge?.(n)
        } else {
            await nav.clearAppBadge?.()
        }
    } catch (err) {
        console.warn('[badge] setAppIconBadge failed:', err)
    }
}

export async function clearAppIconBadge(): Promise<void> {
    await setAppIconBadge(0)
}
