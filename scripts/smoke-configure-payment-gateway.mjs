import { readFileSync } from 'fs'
import { join, dirname, resolve } from 'path'
import { fileURLToPath } from 'url'
import { createClient } from '@supabase/supabase-js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const env = {}
for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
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

const url = (env.VITE_SUPABASE_URL || env.SUPABASE_URL || '').replace(/\/$/, '')
const anon = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY
const service =
    env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY

if (!url || !anon || !service) {
    console.error('Missing URL/anon/service key')
    process.exit(1)
}

const fnUrl = `${url}/functions/v1/configure-payment-gateway`

// 1) Preflight
const opt = await fetch(fnUrl, {
    method: 'OPTIONS',
    headers: {
        Origin: 'http://127.0.0.1:3000',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers':
            'authorization,x-client-info,apikey,content-type',
    },
})
console.log('OPTIONS', opt.status, {
    origin: opt.headers.get('access-control-allow-origin'),
    methods: opt.headers.get('access-control-allow-methods'),
    headers: opt.headers.get('access-control-allow-headers'),
})

// 2) Find a SUPERADMIN user and mint a session via admin API
const admin = createClient(url, service, {
    auth: { autoRefreshToken: false, persistSession: false },
})

const { data: profiles, error: pErr } = await admin
    .from('user_profiles')
    .select('user_id')
    .eq('tipo_perfil', 'SUPERADMIN')
    .eq('ativo', true)
    .limit(1)

if (pErr) {
    console.error('user_profiles error', pErr.message)
    process.exit(1)
}

const saId = profiles?.[0]?.user_id
if (!saId) {
    console.error('No SUPERADMIN profile found')
    process.exit(1)
}

const { data: userData } = await admin.auth.admin.getUserById(saId)
const email = userData?.user?.email
if (!email) {
    console.error('SUPERADMIN without email')
    process.exit(1)
}

const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email,
})
if (linkErr) {
    console.error('generateLink error', linkErr.message)
    process.exit(1)
}

const hashed = linkData?.properties?.hashed_token
if (!hashed) {
    console.error('No hashed_token from generateLink')
    process.exit(1)
}

const userClient = createClient(url, anon, {
    auth: { autoRefreshToken: false, persistSession: false },
})
const { data: verified, error: vErr } = await userClient.auth.verifyOtp({
    token_hash: hashed,
    type: 'email',
})
if (vErr || !verified?.session?.access_token) {
    console.error('verifyOtp error', vErr?.message || 'no session')
    process.exit(1)
}

const token = verified.session.access_token
console.log('auth_ok', email)

// 3) GET config
const getRes = await fetch(fnUrl, {
    method: 'POST',
    headers: {
        Origin: 'http://127.0.0.1:3000',
        Authorization: `Bearer ${token}`,
        apikey: anon,
        'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'get' }),
})
const getBody = await getRes.text()
console.log('GET', getRes.status, getBody.slice(0, 220))

// 4) SAVE (noop-ish: keep current online flag / provider)
let parsed
try {
    parsed = JSON.parse(getBody)
} catch {
    parsed = null
}
const cfg = parsed?.config || {}
const saveRes = await fetch(fnUrl, {
    method: 'POST',
    headers: {
        Origin: 'http://127.0.0.1:3000',
        Authorization: `Bearer ${token}`,
        apikey: anon,
        'Content-Type': 'application/json',
    },
    body: JSON.stringify({
        action: 'save',
        pagamento_online_habilitado: !!cfg.pagamento_online_habilitado,
        provider_ativo: cfg.provider_ativo || 'emis_gpo',
        ambiente: cfg.ambiente || 'sandbox',
        modo_integracao: cfg.modo_integracao === 'webframe' ? 'webframe' : 'api',
        merchant_id: cfg.merchant_id || '',
        mensagem_modo_manual: cfg.mensagem_modo_manual || undefined,
    }),
})
const saveBody = await saveRes.text()
console.log('SAVE', saveRes.status, saveBody.slice(0, 220))

// Save with provider=manual (previously returned 400)
const manualRes = await fetch(fnUrl, {
    method: 'POST',
    headers: {
        Origin: 'http://127.0.0.1:3000',
        Authorization: `Bearer ${token}`,
        apikey: anon,
        'Content-Type': 'application/json',
    },
    body: JSON.stringify({
        action: 'save',
        pagamento_online_habilitado: false,
        provider_ativo: 'manual',
        ambiente: 'sandbox',
        dados_bancarios: { banco: 'BFA', conta: '123', iban: '', titular: 'Teste' },
    }),
})
const manualBody = await manualRes.text()
console.log('SAVE_MANUAL', manualRes.status, manualBody.slice(0, 220))

if (
    opt.status !== 200 ||
    getRes.status !== 200 ||
    saveRes.status !== 200 ||
    manualRes.status !== 200
) {
    process.exit(1)
}
console.log('✅ smoke OK')
