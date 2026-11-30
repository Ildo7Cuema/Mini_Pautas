#!/usr/bin/env node
/**
 * Aplica a migração Web Push e grava push_dispatch_settings.
 *
 *   node scripts/apply-web-push.mjs
 *
 * Requer:
 *   DATABASE_URL
 *   VITE_SUPABASE_URL (ou SUPABASE_URL)
 *   PUSH_DISPATCH_SECRET (ou gera um e imprime)
 */
import { readFileSync, existsSync, randomBytes } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join, resolve } from 'path'
import pg from 'pg'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')
const migrationPath = join(
    ROOT,
    'supabase',
    'migrations',
    '20261130_web_push_subscriptions.sql',
)

function loadEnvFile(name) {
    const envPath = join(ROOT, name)
    if (!existsSync(envPath)) return
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
        if (!line || line.startsWith('#')) continue
        const i = line.indexOf('=')
        if (i <= 0) continue
        const key = line.slice(0, i).trim()
        let value = line.slice(i + 1).trim()
        if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
        ) {
            value = value.slice(1, -1)
        }
        if (!(key in process.env)) process.env[key] = value
    }
}

loadEnvFile('.env')
loadEnvFile('.env.local')

const databaseUrl =
    process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL

const supabaseUrl = (
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
).replace(/\/$/, '')

if (!databaseUrl) {
    console.error('❌ Defina DATABASE_URL (connection string do Postgres no Supabase).')
    console.error(`Alternativa: SQL Editor → ${migrationPath}`)
    process.exit(1)
}

if (!supabaseUrl) {
    console.error('❌ Defina VITE_SUPABASE_URL ou SUPABASE_URL.')
    process.exit(1)
}

const dispatchSecret =
    process.env.PUSH_DISPATCH_SECRET || randomBytes(24).toString('hex')

const sql = readFileSync(migrationPath, 'utf8')
const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
})

try {
    console.log('🔧 A aplicar 20261130_web_push_subscriptions.sql ...')
    await client.connect()
    await client.query(sql)

    await client.query(
        `
        INSERT INTO public.push_dispatch_settings (id, supabase_url, dispatch_secret, updated_at)
        VALUES (1, $1, $2, NOW())
        ON CONFLICT (id) DO UPDATE
        SET supabase_url = EXCLUDED.supabase_url,
            dispatch_secret = EXCLUDED.dispatch_secret,
            updated_at = NOW()
        `,
        [supabaseUrl, dispatchSecret],
    )

    console.log('✅ Web Push: tabela, trigger e push_dispatch_settings aplicados.')
    console.log('')
    console.log('Próximos passos:')
    console.log('  1. node scripts/generate-vapid-keys.mjs')
    console.log('  2. Adicionar VITE_VAPID_PUBLIC_KEY ao .env')
    console.log('  3. Deploy da Edge Function:')
    console.log('       supabase functions deploy send-web-push')
    console.log('  4. Secrets da função:')
    console.log(`       supabase secrets set PUSH_DISPATCH_SECRET="${dispatchSecret}"`)
    console.log('       supabase secrets set VAPID_PUBLIC_KEY="..." VAPID_PRIVATE_KEY="..."')
    if (!process.env.PUSH_DISPATCH_SECRET) {
        console.log('')
        console.log(`ℹ️  PUSH_DISPATCH_SECRET gerado: ${dispatchSecret}`)
        console.log('   Guarde-o — o mesmo valor tem de estar nos secrets da Edge Function.')
    }
} catch (err) {
    console.error('❌ Falha ao aplicar Web Push:', err.message)
    process.exit(1)
} finally {
    await client.end().catch(() => {})
}
