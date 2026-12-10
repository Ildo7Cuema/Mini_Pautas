#!/usr/bin/env node
/**
 * Aplica a correção: eliminar escola no SuperAdmin deixa de falhar
 * quando existem recibos de propinas AGT válidos.
 *
 * Requer DATABASE_URL (connection string Postgres do Supabase).
 *
 * Uso (PowerShell):
 *   $env:DATABASE_URL="postgresql://postgres.[REF]:[PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres"
 *   node scripts/apply-delete-escola-agt-recibos.mjs
 *
 * Alternativa: SQL Editor do Supabase → executar:
 *   supabase/migrations/20261210_fix_delete_escola_agt_recibos.sql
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
    '20261210_fix_delete_escola_agt_recibos.sql'
)

function loadEnvFile() {
    for (const file of [join(ROOT, '.env'), join(ROOT, '.env.local')]) {
        if (!existsSync(file)) continue
        for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
            const trimmed = line.trim()
            if (!trimmed || trimmed.startsWith('#')) continue
            const i = trimmed.indexOf('=')
            if (i <= 0) continue
            const key = trimmed.slice(0, i).trim()
            const value = trimmed.slice(i + 1).trim()
            if (!(key in process.env) || process.env[key] === '') process.env[key] = value
        }
    }
}

loadEnvFile()

const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL
const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/$/, '')
const accessToken = process.env.SUPABASE_ACCESS_TOKEN || ''
const sql = readFileSync(migrationPath, 'utf8')

function projectRefFromUrl(url) {
    try {
        const host = new URL(url).hostname
        const m = host.match(/^([a-z0-9]+)\.supabase\.co$/i)
        return m?.[1] || null
    } catch {
        return null
    }
}

async function applyViaPostgres(url) {
    const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
    await client.connect()
    try {
        await client.query(sql)
    } finally {
        await client.end().catch(() => {})
    }
}

async function applyViaManagementApi(projectRef, token) {
    const res = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: sql }),
    })
    if (!res.ok) {
        throw new Error(`Management API ${res.status}: ${await res.text()}`)
    }
}

try {
    console.log('🔧 A aplicar 20261210_fix_delete_escola_agt_recibos.sql ...')
    if (databaseUrl) {
        console.log('🔗 Via DATABASE_URL…')
        await applyViaPostgres(databaseUrl)
    } else {
        const projectRef = projectRefFromUrl(supabaseUrl)
        if (!accessToken || !projectRef) {
            console.error('❌ Defina DATABASE_URL ou SUPABASE_ACCESS_TOKEN + SUPABASE_URL.')
            console.error('')
            console.error('Alternativa: SQL Editor do Supabase → colar e executar:')
            console.error(`  ${migrationPath}`)
            process.exit(1)
        }
        console.log('🔗 Via Management API…')
        await applyViaManagementApi(projectRef, accessToken)
    }
    console.log('✅ Migração aplicada.')
    console.log('   Eliminar escola no SuperAdmin agora anula e remove recibos AGT antes do CASCADE.')
} catch (err) {
    console.error('❌ Falha ao aplicar migração:', err.message)
    console.error('')
    console.error('Aplique manualmente no SQL Editor:')
    console.error(`  ${migrationPath}`)
    process.exit(1)
}
