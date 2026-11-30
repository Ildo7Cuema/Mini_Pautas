#!/usr/bin/env node
/**
 * Aplica a correcção de gerar_numero_recibo (colisão UNIQUE).
 *
 *   node scripts/apply-fix-gerar-numero-recibo.mjs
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
    '20261130_fix_gerar_numero_recibo_unique.sql'
)
const PROJECT_REF = 'afueujnyeglgnaylaxmp'

function loadEnvFile(name = '.env') {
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

const sql = readFileSync(migrationPath, 'utf8')
const databaseUrl =
    process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL

async function applyViaPg(url) {
    const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
    console.log('🔧 A aplicar via DATABASE_URL ...')
    await client.connect()
    try {
        await client.query(sql)
    } finally {
        await client.end().catch(() => {})
    }
}

async function applyViaManagementApi() {
    const token = process.env.SUPABASE_ACCESS_TOKEN
    if (!token) {
        throw new Error(
            'Defina DATABASE_URL ou SUPABASE_ACCESS_TOKEN. Alternativa: SQL Editor → ' +
                migrationPath
        )
    }
    console.log('🔧 A aplicar via Management API ...')
    const res = await fetch(
        `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ query: sql })
        }
    )
    const body = await res.text()
    if (!res.ok) {
        throw new Error(`Management API ${res.status}: ${body}`)
    }
    console.log(body.slice(0, 500))
}

try {
    if (databaseUrl) {
        await applyViaPg(databaseUrl)
    } else {
        await applyViaManagementApi()
    }
    console.log('✅ gerar_numero_recibo corrigido.')
} catch (err) {
    console.error('❌ Falha:', err.message)
    process.exit(1)
}
