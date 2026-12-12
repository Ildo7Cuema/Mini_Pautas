#!/usr/bin/env node
import { readFileSync, existsSync, writeFileSync } from 'fs'
import { spawnSync } from 'child_process'
import { join, dirname, resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')
const PROJECT_REF = 'afueujnyeglgnaylaxmp'
const FUNCS = process.env.DEPLOY_FUNCS
    ? process.env.DEPLOY_FUNCS.split(',').map((s) => s.trim()).filter(Boolean)
    : [
          'configure-payment-gateway',
          'configure-escola-gpo',
          'create-payment',
          'create-tuition-payment',
          'tuition-webhook',
          'request-manual-subscription',
      ]

function loadEnv() {
    const envPath = join(ROOT, '.env')
    if (!existsSync(envPath)) throw new Error('.env missing')
    const env = {}
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
        if (!line || line.startsWith('#')) continue
        const i = line.indexOf('=')
        if (i <= 0) continue
        let v = line.slice(i + 1).trim()
        if (
            (v.startsWith('"') && v.endsWith('"')) ||
            (v.startsWith("'") && v.endsWith("'"))
        ) {
            v = v.slice(1, -1)
        }
        env[line.slice(0, i).trim()] = v
    }
    return env
}

function run(cmd, args, env) {
    console.log(`\n> ${cmd} ${args.join(' ')}`)
    const r = spawnSync(cmd, args, {
        cwd: ROOT,
        env: { ...process.env, ...env },
        encoding: 'utf8',
        shell: true,
    })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) {
        throw new Error(`Command failed (${r.status}): ${cmd} ${args.join(' ')}`)
    }
}

const envFile = loadEnv()
const token = envFile.SUPABASE_ACCESS_TOKEN
if (!token) {
    console.error('❌ SUPABASE_ACCESS_TOKEN em falta no .env')
    process.exit(1)
}
console.log(`✅ Token presente (len=${token.length})`)

const childEnv = {
    SUPABASE_ACCESS_TOKEN: token,
    SUPABASE_YES: '1',
}

writeFileSync(join(ROOT, 'supabase', '.temp', 'project-ref'), PROJECT_REF, 'utf8')

for (const name of FUNCS) {
    run(
        'npx',
        [
            '--yes',
            'supabase',
            'functions',
            'deploy',
            name,
            `--remote=${PROJECT_REF}`,
            '--no-verify-jwt',
            '--use-api',
            '--yes',
        ],
        childEnv,
    )
}

console.log('\n✅ Deploy concluído. A verificar OPTIONS...')
for (const name of FUNCS) {
    const res = await fetch(
        `https://${PROJECT_REF}.supabase.co/functions/v1/${name}`,
        {
            method: 'OPTIONS',
            headers: {
                Origin: 'http://127.0.0.1:3000',
                'Access-Control-Request-Method': 'POST',
                'Access-Control-Request-Headers':
                    'authorization,x-client-info,apikey,content-type',
            },
        },
    )
    console.log(`${name}: OPTIONS HTTP ${res.status}`)
}
