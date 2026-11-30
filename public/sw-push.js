/* Web Push handlers — imported by the Workbox-generated service worker */
/* eslint-disable no-undef */

self.addEventListener('push', (event) => {
    let data = {
        title: 'EduGest Angola',
        body: '',
        url: '/',
        tag: 'edugest-notification',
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
        },
        vibrate: [120, 60, 120],
    }

    event.waitUntil(self.registration.showNotification(data.title || 'EduGest Angola', options))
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
