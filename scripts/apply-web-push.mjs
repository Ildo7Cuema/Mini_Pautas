#!/usr/bin/env node
/**
 * Aplica a migração Web Push e grava push_dispatch_settings.
 *
 *   node scripts/apply-web-push.mjs
 *
 * Autenticação (uma das opções):
 *   A) DATABASE_URL / SUPABASE_DB_URL / POSTGRES_URL  (Postgres directo)
 *   B) SUPABASE_ACCESS_TOKEN + SUPABASE_URL           (Management API)
 *
 * Também precisa de:
 *   VITE_SUPABASE_URL ou SUPABASE_URL
 *   PUSH_DISPATCH_SECRET (opcional — gera se faltar)
 *
 * Nota: SUPABASE_URL (https://xxx.supabase.co) NÃO é a connection string Postgres.
 */
import { readFileSync, existsSync } from 'fs'
import { randomBytes } from 'crypto'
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

function projectRefFromUrl(url) {
    try {
        const host = new URL(url).hostname
        const m = host.match(/^([a-z0-9-]+)\.supabase\.co$/i)
        return m ? m[1] : null
    } catch {
        return null
    }
}

/** Escape a literal for use inside PostgreSQL dollar-quoted string $tag$...$tag$ */
function sqlLiteral(value) {
    return String(value).replace(/'/g, "''")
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

const accessToken = process.env.SUPABASE_ACCESS_TOKEN || ''
const projectRef = projectRefFromUrl(supabaseUrl)

if (!supabaseUrl) {
    console.error('❌ Defina VITE_SUPABASE_URL ou SUPABASE_URL.')
    process.exit(1)
}

if (!databaseUrl && !(accessToken && projectRef)) {
    console.error('❌ Falta forma de ligar à base de dados.')
    console.error('')
    console.error('SUPABASE_URL (https://….supabase.co) NÃO serve como DATABASE_URL.')
    console.error('Use uma destas opções:')
    console.error('  1) DATABASE_URL=postgresql://postgres.…@db.<ref>.supabase.co:5432/postgres')
    console.error('     (Dashboard → Project Settings → Database → Connection string)')
    console.error('  2) SUPABASE_ACCESS_TOKEN=sbp_…  (já usa a Management API com o project ref)')
    console.error(`Alternativa: SQL Editor → ${migrationPath}`)
    process.exit(1)
}

const dispatchSecret =
    process.env.PUSH_DISPATCH_SECRET || randomBytes(24).toString('hex')

const migrationSql = readFileSync(migrationPath, 'utf8')
const fixAuthPath = join(
    ROOT,
    'supabase',
    'migrations',
    '20261130_web_push_dispatch_auth_headers.sql',
)
const fixAuthSql = existsSync(fixAuthPath) ? readFileSync(fixAuthPath, 'utf8') : ''

const skipSeedPath = join(
    ROOT,
    'supabase',
    'migrations',
    '20261202_web_push_skip_seed.sql',
)
const skipSeedSql = existsSync(skipSeedPath) ? readFileSync(skipSeedPath, 'utf8') : ''

const anonKey =
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''

const settingsSql = `
INSERT INTO public.push_dispatch_settings (id, supabase_url, dispatch_secret, anon_key, updated_at)
VALUES (
  1,
  '${sqlLiteral(supabaseUrl)}',
  '${sqlLiteral(dispatchSecret)}',
  ${anonKey ? `'${sqlLiteral(anonKey)}'` : 'NULL'},
  NOW()
)
ON CONFLICT (id) DO UPDATE
SET supabase_url = EXCLUDED.supabase_url,
    dispatch_secret = EXCLUDED.dispatch_secret,
    anon_key = COALESCE(EXCLUDED.anon_key, public.push_dispatch_settings.anon_key),
    updated_at = NOW();
`

async function applyViaPostgres() {
    const client = new pg.Client({
        connectionString: databaseUrl,
        ssl: { rejectUnauthorized: false },
    })
    await client.connect()
    try {
        await client.query(migrationSql)
        if (fixAuthSql) await client.query(fixAuthSql)
        if (skipSeedSql) await client.query(skipSeedSql)
        await client.query(settingsSql)
    } finally {
        await client.end().catch(() => {})
    }
}

async function runManagementSql(query) {
    const res = await fetch(
        `https://api.supabase.com/v1/projects/${projectRef}/database/query`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: 'application/json',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ query }),
        },
    )
    const text = await res.text()
    if (!res.ok) {
        throw new Error(`Management API ${res.status}: ${text.slice(0, 500)}`)
    }
    return text
}

async function applyViaManagementApi() {
    console.log(`🔗 A usar Management API (project ${projectRef})…`)
    await runManagementSql(migrationSql)
    if (fixAuthSql) {
        console.log('🔧 A aplicar fix Authorization headers no trigger…')
        await runManagementSql(fixAuthSql)
    }
    if (skipSeedSql) {
        console.log('🔧 A aplicar skip push para seeds…')
        await runManagementSql(skipSeedSql)
    }
    await runManagementSql(settingsSql)
}

try {
    console.log('🔧 A aplicar 20261130_web_push_subscriptions.sql ...')
    if (databaseUrl) {
        console.log('🔗 A usar DATABASE_URL (Postgres directo)…')
        await applyViaPostgres()
    } else {
        await applyViaManagementApi()
    }

    console.log('✅ Web Push: tabela, trigger (skip seed), e push_dispatch_settings aplicados.')
    console.log('')
    console.log('Próximos passos:')
    console.log('  1. npm run generate:vapid  (se ainda não tiver chaves VAPID)')
    console.log('  2. Garantir VITE_VAPID_PUBLIC_KEY no .env')
    console.log('  3. Deploy da Edge Function:')
    console.log('       npx supabase functions deploy send-web-push --project-ref ' + projectRef)
    console.log('  4. Secrets da função:')
    console.log(`       npx supabase secrets set PUSH_DISPATCH_SECRET="${dispatchSecret}" --project-ref ${projectRef}`)
    console.log('       npx supabase secrets set VAPID_PUBLIC_KEY="..." VAPID_PRIVATE_KEY="..." --project-ref ' + projectRef)
    if (!process.env.PUSH_DISPATCH_SECRET) {
        console.log('')
        console.log(`ℹ️  PUSH_DISPATCH_SECRET gerado: ${dispatchSecret}`)
        console.log('   Guarde-o — o mesmo valor tem de estar nos secrets da Edge Function.')
    }
} catch (err) {
    console.error('❌ Falha ao aplicar Web Push:', err.message)
    process.exit(1)
}
