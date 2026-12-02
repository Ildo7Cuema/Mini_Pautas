#!/usr/bin/env node
/**
 * Aplica só a regra: Web Push não dispara para seeds (excepto teste explícito).
 *
 *   node scripts/apply-web-push-skip-seed.mjs
 *
 * Autenticação: DATABASE_URL ou SUPABASE_ACCESS_TOKEN + SUPABASE_URL
 */
import { readFileSync, existsSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join, resolve } from 'path'
import pg from 'pg'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')
const migrationPath = join(
    ROOT,
    'supabase',
    'migrations',
    '20261202_web_push_skip_seed.sql',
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
const sql = readFileSync(migrationPath, 'utf8')

async function applyViaPostgres() {
    const client = new pg.Client({
        connectionString: databaseUrl,
        ssl: { rejectUnauthorized: false },
    })
    await client.connect()
    try {
        await client.query(sql)
    } finally {
        await client.end().catch(() => {})
    }
}

async function applyViaManagementApi() {
    const res = await fetch(
        `https://api.supabase.com/v1/projects/${projectRef}/database/query`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: 'application/json',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ query: sql }),
        },
    )
    const text = await res.text()
    if (!res.ok) {
        throw new Error(`Management API ${res.status}: ${text.slice(0, 500)}`)
    }
}

if (!databaseUrl && !(accessToken && projectRef)) {
    console.error('❌ Defina DATABASE_URL ou SUPABASE_ACCESS_TOKEN + SUPABASE_URL.')
    console.error(`Alternativa: SQL Editor → ${migrationPath}`)
    process.exit(1)
}

try {
    console.log('🔧 A aplicar 20261202_web_push_skip_seed.sql ...')
    if (databaseUrl) {
        await applyViaPostgres()
    } else {
        await applyViaManagementApi()
    }
    console.log('✅ Trigger Web Push actualizado: seeds sem push (excepto teste explícito).')
} catch (err) {
    console.error('❌ Falha:', err.message || err)
    process.exit(1)
}
