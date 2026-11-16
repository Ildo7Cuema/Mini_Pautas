#!/usr/bin/env node
import { readFileSync, existsSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join, resolve } from 'path'
import pg from 'pg'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const migrationPath = join(
    ROOT,
    'supabase',
    'migrations',
    '20261114_ad_divulgacao_concordancia_acesso.sql',
)
const PROJECT_REF = 'afueujnyeglgnaylaxmp'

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
const sql = readFileSync(migrationPath, 'utf8')
const databaseUrl =
    process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL

if (databaseUrl) {
    const client = new pg.Client({
        connectionString: databaseUrl,
        ssl: { rejectUnauthorized: false },
    })
    await client.connect()
    try {
        await client.query(sql)
        console.log('✅ Migração divulgação/concordância aplicada via DATABASE_URL')
    } finally {
        await client.end().catch(() => {})
    }
} else {
    const token = process.env.SUPABASE_ACCESS_TOKEN
    if (!token) throw new Error('Sem DATABASE_URL nem SUPABASE_ACCESS_TOKEN')
    const res = await fetch(
        `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ query: sql }),
        },
    )
    const text = await res.text()
    if (!res.ok) throw new Error(`Management API ${res.status}: ${text}`)
    console.log('✅ Migração divulgação/concordância aplicada via Management API')
}
