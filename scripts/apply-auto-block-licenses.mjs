#!/usr/bin/env node
/**
 * Aplica migrations de bloqueio automático por licença.
 *   node scripts/apply-auto-block-licenses.mjs
 */
import { readFileSync, existsSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join, resolve } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')
const migrations = [
    join(ROOT, 'supabase', 'migrations', '20261204_auto_block_expired_licenses.sql'),
    join(
        ROOT,
        'supabase',
        'migrations',
        '20261204_license_expiry_hourly_and_superadmin_sync.sql',
    ),
]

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

const supabaseUrl = (
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
).replace(/\/$/, '')
const accessToken = process.env.SUPABASE_ACCESS_TOKEN || ''
const projectRef = projectRefFromUrl(supabaseUrl)

if (!supabaseUrl || !accessToken || !projectRef) {
    console.error('❌ Precisa de SUPABASE_URL/VITE_SUPABASE_URL e SUPABASE_ACCESS_TOKEN')
    process.exit(1)
}

async function runSql(sql, label) {
    console.log(`🔧 A aplicar ${label} em ${projectRef}…`)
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
        throw new Error(`Management API ${res.status}: ${text.slice(0, 800)}`)
    }
    console.log('✅', label)
}

try {
    for (const migrationPath of migrations) {
        if (!existsSync(migrationPath)) {
            console.warn('⚠️  Em falta:', migrationPath)
            continue
        }
        await runSql(readFileSync(migrationPath, 'utf8'), migrationPath.split(/[\\/]/).pop())
    }
    console.log('')
    console.log('Próximo passo (opcional): deploy da edge function')
    console.log(`  npx supabase functions deploy enforce-license-expiry --project-ref ${projectRef}`)
    console.log('  npx supabase secrets set CRON_SECRET=<secret> --project-ref ' + projectRef)
} catch (err) {
    console.error('❌', err.message || err)
    process.exit(1)
}
