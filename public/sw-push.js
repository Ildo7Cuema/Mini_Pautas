/* Web Push handlers — imported by the Workbox-generated service worker */
/* eslint-disable no-undef */

async function setAppIconBadge(count) {
    try {
        const n = Math.max(0, Math.floor(Number(count) || 0))
        if (typeof navigator !== 'undefined' && typeof navigator.setAppBadge === 'function') {
            if (n > 0) await navigator.setAppBadge(n)
            else if (typeof navigator.clearAppBadge === 'function') await navigator.clearAppBadge()
            return
        }
        // Fallback some Chromium builds expose on the registration
        if (self.registration && typeof self.registration.setAppBadge === 'function') {
            if (n > 0) await self.registration.setAppBadge(n)
            else if (typeof self.registration.clearAppBadge === 'function') {
                await self.registration.clearAppBadge()
            }
        }
    } catch (err) {
        console.warn('[sw-push] badge failed', err)
    }
}

self.addEventListener('push', (event) => {
    let data = {
        title: 'EduGest Angola',
        body: '',
        url: '/',
        tag: 'edugest-notification',
        unreadCount: undefined,
    }

    try {
        if (event.data) {
            const parsed = event.data.json()
            data = { ...data, ...parsed }
        }
    } catch {
        try {
            const text = event.data && event.data.text()
            if (text) data.body = text
        } catch {
            /* ignore */
        }
    }

    const options = {
        body: data.body || '',
        icon: '/favicon.png',
        badge: '/favicon.png',
        tag: data.tag || 'edugest-notification',
        renotify: true,
        data: {
            url: data.url || (data.link ? `/?page=${encodeURIComponent(data.link)}` : '/'),
            unreadCount: data.unreadCount,
        },
        vibrate: [120, 60, 120],
    }

    event.waitUntil(
        (async () => {
            const tasks = [self.registration.showNotification(data.title || 'EduGest Angola', options)]

            if (data.unreadCount != null && data.unreadCount !== '') {
                tasks.push(setAppIconBadge(data.unreadCount))
            } else {
                // Without explicit count, at least show a badge dot / bump to 1+
                tasks.push(
                    (async () => {
                        try {
                            // Prefer incrementing visible badge when count unknown
                            if (typeof navigator !== 'undefined' && typeof navigator.setAppBadge === 'function') {
                                await navigator.setAppBadge(1)
                            }
                        } catch {
                            /* ignore */
                        }
                    })(),
                )
            }

            await Promise.all(tasks)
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

// Allow the page to ask the SW to sync the badge (e.g. after mark-as-read)
self.addEventListener('message', (event) => {
    const data = event.data || {}
    if (data && data.type === 'SET_APP_BADGE') {
        event.waitUntil(setAppIconBadge(data.count))
    }
})
