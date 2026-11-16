#!/usr/bin/env node
/**
 * Aplica hardening: anti privilege-escalation em user_profiles + fecha INSERT
 * aberto em transacoes_pagamento.
 *
 * Preferência: DATABASE_URL (pg directo).
 * Fallback: SUPABASE_ACCESS_TOKEN + Management API database/query.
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
    '20261116_security_harden_profile_payments.sql',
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
        const value = line.slice(i + 1).trim()
        if (!(key in process.env)) process.env[key] = value
    }
}

loadEnvFile()

const sql = readFileSync(migrationPath, 'utf8')
const databaseUrl =
    process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL
const accessToken = process.env.SUPABASE_ACCESS_TOKEN

async function applyViaPg() {
    const client = new pg.Client({
        connectionString: databaseUrl,
        ssl: { rejectUnauthorized: false },
    })
    console.log('🔧 A aplicar via DATABASE_URL ...')
    await client.connect()
    try {
        await client.query(sql)
    } finally {
        await client.end().catch(() => {})
    }
}

async function applyViaManagementApi() {
    if (!accessToken) {
        throw new Error(
            'Defina DATABASE_URL ou SUPABASE_ACCESS_TOKEN. Alternativa: SQL Editor → ' +
                migrationPath,
        )
    }
    console.log('🔧 A aplicar via Supabase Management API ...')
    const res = await fetch(
        `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ query: sql }),
        },
    )
    const text = await res.text()
    if (!res.ok) {
        throw new Error(`Management API HTTP ${res.status}: ${text.slice(0, 400)}`)
    }
}

try {
    if (databaseUrl) await applyViaPg()
    else await applyViaManagementApi()
    console.log('✅ Hardening perfil + pagamentos aplicado.')
    process.exit(0)
} catch (err) {
    console.error('❌ Falha ao aplicar migração:', err.message)
    process.exit(1)
}
