#!/usr/bin/env node
import { readFileSync, existsSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join, resolve } from 'path'
import pg from 'pg'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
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

const databaseUrl =
    process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || process.env.POSTGRES_URL
const sql = `
NOTIFY pgrst, 'reload schema';
SELECT to_regclass('public.horario_escola_config') AS config_tbl,
       to_regclass('public.horario_grelhas') AS grelhas_tbl,
       to_regclass('public.horario_slots') AS slots_tbl;
`

async function main() {
    if (databaseUrl) {
        const client = new pg.Client({
            connectionString: databaseUrl,
            ssl: { rejectUnauthorized: false },
        })
        await client.connect()
        const r = await client.query(sql)
        console.log(r.rows)
        await client.end()
        return
    }
    const token = process.env.SUPABASE_ACCESS_TOKEN
    if (!token) throw new Error('Defina DATABASE_URL ou SUPABASE_ACCESS_TOKEN')
    const res = await fetch(
        `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ query: sql }),
        }
    )
    console.log(res.status, await res.text())
}

main().catch((e) => {
    console.error(e.message || e)
    process.exit(1)
})
