#!/usr/bin/env node
/**
 * Aplica a migração de notificação aos docentes ao publicar horário.
 * Requer DATABASE_URL (Postgres do Supabase) ou SUPABASE_ACCESS_TOKEN.
 *
 * Uso:
 *   node scripts/apply-notify-horario-publicado.mjs
 *   npm run db:apply-notify-horario
 */
import { readFileSync, existsSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join, resolve } from 'path'
import pg from 'pg'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')
const PROJECT_REF = 'afueujnyeglgnaylaxmp'
const migrationPath = join(
    ROOT,
    'supabase',
    'migrations',
    '20261205_notify_horario_publicado.sql',
)

function loadEnvFile() {
    const envPath = join(ROOT, '.env')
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

loadEnvFile()

const databaseUrl =
    process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL

async function applySqlViaPostgres(sql, label) {
    const client = new pg.Client({
        connectionString: databaseUrl,
        ssl: { rejectUnauthorized: false },
    })
    console.log(`🔧 A aplicar via DATABASE_URL: ${label}`)
    await client.connect()
    try {
        await client.query(sql)
    } finally {
        await client.end().catch(() => {})
    }
}

async function applySqlViaManagementApi(sql, label) {
    const token = process.env.SUPABASE_ACCESS_TOKEN
    if (!token) {
        throw new Error('Defina DATABASE_URL ou SUPABASE_ACCESS_TOKEN')
    }
    console.log(`🔧 A aplicar via Management API: ${label}`)
    const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: sql }),
    })
    if (!res.ok) {
        const text = await res.text()
        throw new Error(`Management API ${res.status}: ${text}`)
    }
}

async function main() {
    if (!existsSync(migrationPath)) {
        throw new Error(`Migration não encontrada: ${migrationPath}`)
    }
    const sql = readFileSync(migrationPath, 'utf8')
    const label = '20261205_notify_horario_publicado.sql'
    if (databaseUrl) {
        await applySqlViaPostgres(sql, label)
    } else {
        await applySqlViaManagementApi(sql, label)
    }
    console.log('✅ Notificação de horário publicado → docentes aplicada.')
}

main().catch((err) => {
    console.error('❌ Falha ao aplicar migração:', err.message)
    console.error('')
    console.error('Alternativa: SQL Editor do Supabase → colar e executar:')
    console.error(`  ${migrationPath}`)
    process.exit(1)
})
