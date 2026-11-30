/* Web Push handlers — imported by the Workbox-generated service worker */
/* eslint-disable no-undef */

/**
 * iOS/WebKit: use self.navigator.setAppBadge, and never await it before
 * showNotification() — awaiting can hang on some Safari builds.
 */
function applyAppBadge(count) {
    try {
        const nav = self.navigator
        if (!nav || typeof nav.setAppBadge !== 'function') return Promise.resolve()

        const n = Math.max(0, Math.floor(Number(count) || 0))
        const p =
            n > 0
                ? nav.setAppBadge(n)
                : typeof nav.clearAppBadge === 'function'
                  ? nav.clearAppBadge()
                  : nav.setAppBadge(0)

        return Promise.resolve(p).catch((err) => {
            console.warn('[sw-push] badge failed', err)
        })
    } catch (err) {
        console.warn('[sw-push] badge error', err)
        return Promise.resolve()
    }
}

function parsePushData(event) {
    const fallback = {
        title: 'EduGest Angola',
        body: '',
        url: '/',
        tag: 'edugest-notification',
        unreadCount: undefined,
        app_badge: undefined,
    }

    if (!event.data) return fallback

    try {
        const parsed = event.data.json()
        // Declarative Web Push (Safari 18.4+): { web_push: 8030, notification, app_badge }
        if (parsed && parsed.notification && typeof parsed.notification === 'object') {
            const n = parsed.notification
            return {
                ...fallback,
                ...parsed,
                title: n.title || parsed.title || fallback.title,
                body: n.body || parsed.body || '',
                url: n.navigate || parsed.url || fallback.url,
                tag: n.tag || parsed.tag || fallback.tag,
                app_badge: parsed.app_badge,
                unreadCount: parsed.unreadCount ?? parsed.app_badge,
            }
        }
        return { ...fallback, ...parsed }
    } catch {
        try {
            const text = event.data.text()
            if (text) return { ...fallback, body: text }
        } catch {
            /* ignore */
        }
        return fallback
    }
}

self.addEventListener('push', (event) => {
    const data = parsePushData(event)

    const options = {
        body: data.body || '',
        icon: '/favicon.png',
        badge: '/favicon.png',
        tag: data.tag || 'edugest-notification',
        renotify: true,
        data: {
            url: data.url || (data.link ? `/?page=${encodeURIComponent(data.link)}` : '/'),
            unreadCount: data.unreadCount ?? data.app_badge,
        },
        vibrate: [120, 60, 120],
    }

    event.waitUntil(
        (async () => {
            // 1) Notification first (required on iOS — silent pushes revoke subscription)
            await self.registration.showNotification(data.title || 'EduGest Angola', options)

            // 2) Badge after (do not block notification path)
            const raw = data.app_badge ?? data.unreadCount
            if (raw != null && raw !== '') {
                await applyAppBadge(raw)
            } else {
                await applyAppBadge(1)
            }
        })(),
    )
})

self.addEventListener('notificationclick', (event) => {
    event.notification.close()

    const targetUrl =
        (event.notification.data && event.notification.data.url) || '/'

    event.waitUntil(
        (async () => {
            const allClients = await self.clients.matchAll({
                type: 'window',
                includeUncontrolled: true,
            })

            for (const client of allClients) {
                if ('focus' in client) {
                    try {
                        if ('navigate' in client) {
                            await client.navigate(targetUrl)
                        }
                    } catch {
                        /* some browsers disallow navigate */
                    }
                    return client.focus()
                }
            }

            if (self.clients.openWindow) {
                return self.clients.openWindow(targetUrl)
            }
        })(),
    )
})

self.addEventListener('message', (event) => {
    const data = event.data || {}
    if (data && data.type === 'SET_APP_BADGE') {
        event.waitUntil(applyAppBadge(data.count))
    }
})
