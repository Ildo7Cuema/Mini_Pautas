import { defineConfig, loadEnv, type Plugin, type Connect } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { superadminDeleteEscola } from './scripts/superadmin-delete-escola-core.mjs'
import { getSuperAdminUsageStats } from './scripts/superadmin-usage-stats-core.mjs'

function isLocalDevRequest(req: Connect.IncomingMessage): boolean {
    const ip = req.socket?.remoteAddress || ''
    return (
        ip === '127.0.0.1' ||
        ip === '::1' ||
        ip === '::ffff:127.0.0.1' ||
        ip.endsWith('127.0.0.1')
    )
}

function setLocalDevCors(res: Connect.ServerResponse) {
    res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:3000')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
    res.setHeader('Vary', 'Origin')
}

/** Security headers for Vite dev/preview (defense in depth). */
function securityHeadersPlugin(): Plugin {
    const apply = (res: Connect.ServerResponse) => {
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('X-Frame-Options', 'DENY')
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
        // CSP report-friendly baseline; Supabase + fonts + Vite HMR
        res.setHeader(
            'Content-Security-Policy',
            [
                "default-src 'self'",
                "base-uri 'self'",
                "object-src 'none'",
                "frame-ancestors 'none'",
                "img-src 'self' data: blob: https:",
                "font-src 'self' https://fonts.gstatic.com data:",
                "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
                "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
                "connect-src 'self' https://*.supabase.co wss://*.supabase.co http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*",
            ].join('; '),
        )
    }

    return {
        name: 'security-headers',
        configureServer(server) {
            server.middlewares.use((_req, res, next) => {
                apply(res)
                next()
            })
        },
        configurePreviewServer(server) {
            server.middlewares.use((_req, res, next) => {
                apply(res)
                next()
            })
        },
    }
}

/**
 * Dev-only API: eliminates school + responsável auth accounts.
 * Production should rely on migration 20261102_delete_escola_with_responsavel.sql
 * and/or the Edge Function superadmin-delete-escola.
 */
function superadminDeleteEscolaApi(): Plugin {
    return {
        name: 'superadmin-delete-escola-api',
        configureServer(server) {
            server.middlewares.use(async (req, res, next) => {
                if (req.method === 'OPTIONS' && req.url?.startsWith('/api/superadmin-delete-escola')) {
                    if (!isLocalDevRequest(req)) {
                        res.statusCode = 403
                        res.end('Forbidden')
                        return
                    }
                    res.statusCode = 204
                    setLocalDevCors(res)
                    res.end()
                    return
                }

                if (req.method !== 'POST' || req.url?.split('?')[0] !== '/api/superadmin-delete-escola') {
                    next()
                    return
                }

                if (!isLocalDevRequest(req)) {
                    res.statusCode = 403
                    res.setHeader('Content-Type', 'application/json')
                    res.end(JSON.stringify({ success: false, error: 'Dev API only on localhost' }))
                    return
                }

                try {
                    const env = loadEnv(server.config.mode, server.config.root, '')
                    const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
                    const serviceKey =
                        env.SUPABASE_SECRET_KEY ||
                        env.SUPABASE_SERVICE_ROLE_KEY ||
                        process.env.SUPABASE_SECRET_KEY ||
                        process.env.SUPABASE_SERVICE_ROLE_KEY ||
                        ''
                    const anonKey = env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''

                    const chunks: Uint8Array[] = []
                    for await (const chunk of req) {
                        chunks.push(chunk instanceof Uint8Array ? chunk : new TextEncoder().encode(String(chunk)))
                    }
                    const total = chunks.reduce((n, c) => n + c.length, 0)
                    const merged = new Uint8Array(total)
                    let offset = 0
                    for (const c of chunks) {
                        merged.set(c, offset)
                        offset += c.length
                    }
                    const body = JSON.parse(new TextDecoder().decode(merged) || '{}')
                    const authHeader = String(req.headers.authorization || '')
                    const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim()

                    if (!url || !serviceKey) {
                        res.statusCode = 500
                        res.setHeader('Content-Type', 'application/json')
                        res.end(JSON.stringify({ success: false, error: 'Server misconfigured (missing Supabase secrets)' }))
                        return
                    }
                    if (!accessToken) {
                        res.statusCode = 401
                        res.setHeader('Content-Type', 'application/json')
                        res.end(JSON.stringify({ success: false, error: 'Não autenticado' }))
                        return
                    }

                    const result = await superadminDeleteEscola({
                        url,
                        serviceKey,
                        anonKey,
                        accessToken,
                        escolaId: String(body.escola_id || ''),
                        motivo: String(body.motivo || ''),
                        createBackup: body.create_backup !== false,
                    })

                    res.statusCode = result.status || (result.success ? 200 : 500)
                    res.setHeader('Content-Type', 'application/json')
                    res.end(JSON.stringify(result))
                } catch (err) {
                    res.statusCode = 500
                    res.setHeader('Content-Type', 'application/json')
                    res.end(JSON.stringify({
                        success: false,
                        error: err instanceof Error ? err.message : String(err),
                    }))
                }
            })
        },
    }
}

/**
 * Dev-only API: estatísticas de utilização SUPERADMIN (service role).
 * Produção: aplicar supabase/migrations/20261106_superadmin_system_usage_stats.sql
 */
function superadminUsageStatsApi(): Plugin {
    return {
        name: 'superadmin-usage-stats-api',
        configureServer(server) {
            server.middlewares.use(async (req, res, next) => {
                if (req.method === 'OPTIONS' && req.url?.startsWith('/api/superadmin-usage-stats')) {
                    if (!isLocalDevRequest(req)) {
                        res.statusCode = 403
                        res.end('Forbidden')
                        return
                    }
                    res.statusCode = 204
                    setLocalDevCors(res)
                    res.end()
                    return
                }

                const pathOnly = req.url?.split('?')[0]
                if (
                    (req.method !== 'GET' && req.method !== 'POST') ||
                    pathOnly !== '/api/superadmin-usage-stats'
                ) {
                    next()
                    return
                }

                if (!isLocalDevRequest(req)) {
                    res.statusCode = 403
                    res.setHeader('Content-Type', 'application/json')
                    res.end(JSON.stringify({ success: false, error: 'Dev API only on localhost' }))
                    return
                }

                try {
                    const env = loadEnv(server.config.mode, server.config.root, '')
                    const url =
                        env.SUPABASE_URL ||
                        env.VITE_SUPABASE_URL ||
                        process.env.SUPABASE_URL ||
                        process.env.VITE_SUPABASE_URL ||
                        ''
                    const serviceKey =
                        env.SUPABASE_SECRET_KEY ||
                        env.SUPABASE_SERVICE_ROLE_KEY ||
                        process.env.SUPABASE_SECRET_KEY ||
                        process.env.SUPABASE_SERVICE_ROLE_KEY ||
                        ''
                    const anonKey = env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
                    const authHeader = String(req.headers.authorization || '')
                    const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim()

                    let diasActividade = 14
                    let limiteEscolas = 200
                    if (req.method === 'POST') {
                        const chunks: Uint8Array[] = []
                        for await (const chunk of req) {
                            chunks.push(
                                chunk instanceof Uint8Array
                                    ? chunk
                                    : new TextEncoder().encode(String(chunk)),
                            )
                        }
                        const total = chunks.reduce((n, c) => n + c.length, 0)
                        const merged = new Uint8Array(total)
                        let offset = 0
                        for (const c of chunks) {
                            merged.set(c, offset)
                            offset += c.length
                        }
                        const body = JSON.parse(new TextDecoder().decode(merged) || '{}')
                        diasActividade = Number(body.dias_actividade) || 14
                        limiteEscolas = Number(body.limite_escolas) || 200
                    } else {
                        const q = new URL(req.url || '', 'http://localhost').searchParams
                        diasActividade = Number(q.get('dias_actividade')) || 14
                        limiteEscolas = Number(q.get('limite_escolas')) || 200
                    }

                    if (!url || !serviceKey) {
                        res.statusCode = 500
                        res.setHeader('Content-Type', 'application/json')
                        res.end(
                            JSON.stringify({
                                success: false,
                                error: 'Server misconfigured (missing Supabase secrets)',
                            }),
                        )
                        return
                    }

                    const result = await getSuperAdminUsageStats({
                        url,
                        serviceKey,
                        anonKey,
                        accessToken,
                        diasActividade,
                        limiteEscolas,
                    })

                    res.statusCode = result.status || (result.success ? 200 : 500)
                    res.setHeader('Content-Type', 'application/json')
                    res.end(JSON.stringify(result))
                } catch (err) {
                    res.statusCode = 500
                    res.setHeader('Content-Type', 'application/json')
                    res.end(
                        JSON.stringify({
                            success: false,
                            error: err instanceof Error ? err.message : String(err),
                        }),
                    )
                }
            })
        },
    }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
    test: {
        environment: 'node',
        include: ['src/**/*.{test,spec}.{ts,tsx}'],
    },
    plugins: [
        react(),
        securityHeadersPlugin(),
        superadminDeleteEscolaApi(),
        superadminUsageStatsApi(),
        VitePWA({
            registerType: 'prompt',
            injectRegister: 'auto',
            includeAssets: [
                'favicon.ico',
                'robots.txt',
                'apple-touch-icon.png',
                'favicon.png',
                'pwa-192x192.png',
                'pwa-512x512.png',
                'pwa-maskable-192x192.png',
                'pwa-maskable-512x512.png',
            ],
            manifest: {
                id: '/',
                name: 'EduGest Angola',
                short_name: 'EduGest',
                description: 'Sistema de Gestão Escolar para Professores Angolanos',
                theme_color: '#2563eb',
                background_color: '#ffffff',
                display: 'standalone',
                display_override: ['window-controls-overlay', 'standalone'],
                orientation: 'any',
                start_url: '/',
                scope: '/',
                lang: 'pt-AO',
                categories: ['education', 'productivity'],
                icons: [
                    {
                        src: 'pwa-192x192.png',
                        sizes: '192x192',
                        type: 'image/png',
                        purpose: 'any',
                    },
                    {
                        src: 'pwa-512x512.png',
                        sizes: '512x512',
                        type: 'image/png',
                        purpose: 'any',
                    },
                    {
                        src: 'pwa-maskable-192x192.png',
                        sizes: '192x192',
                        type: 'image/png',
                        purpose: 'maskable',
                    },
                    {
                        src: 'pwa-maskable-512x512.png',
                        sizes: '512x512',
                        type: 'image/png',
                        purpose: 'maskable',
                    },
                ],
            },
            // Enable SW + manifest in Vite dev so desktop install can be tested locally
            devOptions: {
                enabled: true,
                type: 'module',
            },
            workbox: {
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
                // SPA shell available when offline
                navigateFallback: '/index.html',
                navigateFallbackDenylist: [/^\/api\//, /^\/supabase\//],
                // Handlers for Web Push (OS notifications with the PWA closed)
                importScripts: ['sw-push.js'],
                runtimeCaching: [
                    // Never cache authenticated Supabase API / realtime / storage / auth
                    {
                        urlPattern: ({ url }) =>
                            url.hostname.endsWith('supabase.co') ||
                            url.pathname.includes('/rest/v1/') ||
                            url.pathname.includes('/auth/v1/') ||
                            url.pathname.includes('/realtime/v1/') ||
                            url.pathname.includes('/storage/v1/') ||
                            url.pathname.includes('/functions/v1/'),
                        handler: 'NetworkOnly',
                    },
                    {
                        urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
                        handler: 'CacheFirst',
                        options: {
                            cacheName: 'google-fonts-cache',
                            expiration: {
                                maxEntries: 10,
                                maxAgeSeconds: 60 * 60 * 24 * 365 // 1 ano
                            },
                            cacheableResponse: {
                                statuses: [0, 200]
                            }
                        }
                    },
                    {
                        urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
                        handler: 'CacheFirst',
                        options: {
                            cacheName: 'google-fonts-webfonts',
                            expiration: {
                                maxEntries: 20,
                                maxAgeSeconds: 60 * 60 * 24 * 365
                            },
                            cacheableResponse: {
                                statuses: [0, 200]
                            }
                        }
                    }
                ]
            }
        })
    ],
    server: {
        port: 3000,
        // Evita expor o Vite (e APIs com service role) na rede local por omissão
        host: '127.0.0.1',
        strictPort: true,
    },
    preview: {
        port: 3000,
        host: '127.0.0.1',
    },
    build: {
        outDir: 'dist',
        // Sourcemaps em produção facilitam engenharia reversa
        sourcemap: mode !== 'production',
        // Optimize chunk splitting for better caching
        rollupOptions: {
            output: {
                manualChunks: {
                    // Vendor chunks - cached separately from app code
                    'vendor-react': ['react', 'react-dom'],
                    'vendor-supabase': ['@supabase/supabase-js'],
                    'vendor-charts': ['recharts'],
                    'vendor-pdf': ['jspdf', 'jspdf-autotable'],
                    'vendor-utils': ['date-fns', 'zustand', 'papaparse', 'xlsx', 'jszip', 'dexie'],
                }
            }
        },
        // Increase chunk size warning limit (we're intentionally splitting)
        chunkSizeWarningLimit: 500,
    },
}))
