import { readFileSync, existsSync } from 'fs'
import { join, dirname, resolve } from 'path'
import { fileURLToPath } from 'url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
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

const sql = readFileSync(
    join(ROOT, 'supabase/migrations/20261208_reject_symbolic_valor_manual_license.sql'),
    'utf8'
)
const token = process.env.SUPABASE_ACCESS_TOKEN
if (!token) throw new Error('SUPABASE_ACCESS_TOKEN em falta')

const res = await fetch(
    'https://api.supabase.com/v1/projects/afueujnyeglgnaylaxmp/database/query',
    {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: sql }),
    }
)
const text = await res.text()
if (!res.ok) {
    console.error(res.status, text)
    process.exit(1)
}
console.log('✅ criar_licenca_manual rejeita valor simbólico (<=1)')
