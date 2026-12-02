#!/usr/bin/env node
/**
 * Seed / teste de Web Push
 *
 * Insere uma notificação de teste para um utilizador (qualquer perfil).
 * O trigger em `notificacoes` dispara Web Push para o destinatario_id —
 * Escola, Professor, Secretário, Aluno, Encarregado, DM, DP, funcionários
 * e SUPERADMIN — desde que esse utilizador tenha activado push no dispositivo.
 *
 * Uso:
 *   npm run seed:web-push
 *   node scripts/seed-web-push-test.mjs
 *   node scripts/seed-web-push-test.mjs --email=admin.primaria@seed.edugest.test
 *   node scripts/seed-web-push-test.mjs --email=prof.primaria.1@seed.edugest.test --direct
 *   node scripts/seed-web-push-test.mjs --direct          # chama a Edge Function directamente
 *   node scripts/seed-web-push-test.mjs --list-subs       # só lista subscrições
 *   node scripts/seed-web-push-test.mjs --clean           # apaga notificações de teste push
 */
import { createServiceClient, findAuthUserByEmail, loadEnv, log, seedEmail } from './seed/_shared.mjs'

const DEFAULT_EMAIL = seedEmail('admin.primaria')
const TEST_TIPO = 'sistema'
const TEST_MARKER = 'web-push-seed-test'

function argValue(prefix) {
    const hit = process.argv.find((a) => a.startsWith(prefix))
    return hit ? hit.slice(prefix.length) : null
}

const emailArg = argValue('--email=')
const targetEmail = (emailArg || DEFAULT_EMAIL).trim().toLowerCase()
const listOnly = process.argv.includes('--list-subs')
const direct = process.argv.includes('--direct')
const clean = process.argv.includes('--clean')

async function tableExists(supabase, table) {
    const { error } = await supabase.from(table).select('*', { count: 'exact', head: true }).limit(1)
    if (!error) return true
    if (/does not exist|schema cache|Could not find/i.test(error.message)) return false
    // other errors (RLS etc.) still mean the table exists
    return true
}

async function resolveUser(supabase) {
    const user = await findAuthUserByEmail(supabase, targetEmail)
    if (!user) {
        console.error(`\n❌ Utilizador não encontrado: ${targetEmail}`)
        console.error('   Corra primeiro: npm run seed:test')
        console.error('   Ou passe --email=outro@dominio\n')
        process.exit(1)
    }
    return user
}

async function cleanTestNotifications(supabase, userId) {
    const { data, error } = await supabase
        .from('notificacoes')
        .delete()
        .eq('destinatario_id', userId)
        .contains('dados_adicionais', { seed_marker: TEST_MARKER })
        .select('id')

    if (error) throw new Error(`clean: ${error.message}`)
    log('clean', `Removidas ${data?.length || 0} notificação(ões) de teste push.`)
}

async function listSubscriptions(supabase, userId) {
    const exists = await tableExists(supabase, 'push_subscriptions')
    if (!exists) {
        console.error('\n❌ Tabela push_subscriptions inexistente.')
        console.error('   Aplique: npm run db:apply-web-push\n')
        return []
    }

    const { data, error } = await supabase
        .from('push_subscriptions')
        .select('id, endpoint, user_agent, created_at, updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })

    if (error) throw new Error(`push_subscriptions: ${error.message}`)
    return data || []
}

async function checkDispatchSettings(supabase) {
    const exists = await tableExists(supabase, 'push_dispatch_settings')
    if (!exists) {
        return { ok: false, reason: 'tabela push_dispatch_settings inexistente' }
    }
    const { data, error } = await supabase
        .from('push_dispatch_settings')
        .select('id, supabase_url, updated_at')
        .eq('id', 1)
        .maybeSingle()

    if (error) {
        // service role should read; if RLS blocks, still report
        return { ok: false, reason: error.message }
    }
    if (!data?.supabase_url) {
        return { ok: false, reason: 'settings vazias — corra npm run db:apply-web-push' }
    }
    return { ok: true, url: data.supabase_url, updated_at: data.updated_at }
}

async function insertTestNotification(supabase, userId) {
    const stamp = new Date().toLocaleString('pt-AO', { timeZone: 'Africa/Luanda' })
    const row = {
        destinatario_id: userId,
        tipo: TEST_TIPO,
        titulo: '🔔 Teste Web Push',
        mensagem: `Notificação de teste gerada às ${stamp}. Se viu isto no telemóvel com a app fechada, o push está a funcionar.`,
        link: 'settings',
        lida: false,
        dados_adicionais: {
            seed_marker: TEST_MARKER,
            force_push: true,
            source: 'seed-web-push-test',
            at: new Date().toISOString(),
        },
    }

    const { data, error } = await supabase.from('notificacoes').insert(row).select('id, created_at').single()
    if (error) throw new Error(`insert notificacao: ${error.message}`)
    return data
}

async function invokeEdgeDirect(userId, notif) {
    const { url, serviceKey } = loadEnv()
    const env = { ...process.env }
    // reload .env keys already in process via loadEnv side-effect on createServiceClient path
    const dispatchSecret = env.PUSH_DISPATCH_SECRET || ''

    const body = {
        destinatario_id: userId,
        titulo: '🔔 Teste Web Push (direct)',
        mensagem: 'Chamada directa à Edge Function send-web-push.',
        link: 'settings',
        tipo: TEST_TIPO,
        notificacao_id: notif?.id,
    }

    const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
    }
    if (dispatchSecret) headers['x-push-secret'] = dispatchSecret

    const endpoint = `${url.replace(/\/$/, '')}/functions/v1/send-web-push`
    log('direct', `POST ${endpoint}`)

    const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
    })
    const text = await res.text()
    let json
    try {
        json = JSON.parse(text)
    } catch {
        json = { raw: text }
    }
    return { status: res.status, json }
}

async function main() {
    const supabase = createServiceClient()
    const user = await resolveUser(supabase)

    console.log('')
    console.log('══ Web Push test seed ══')
    console.log(`  Destinatário: ${targetEmail}`)
    console.log(`  user_id:      ${user.id}`)
    console.log('')

    if (clean) {
        await cleanTestNotifications(supabase, user.id)
        return
    }

    const dispatch = await checkDispatchSettings(supabase)
    if (dispatch.ok) {
        log('check', `Dispatch settings OK → ${dispatch.url}`)
    } else {
        log('check', `Dispatch settings: ${dispatch.reason}`)
        log('hint', 'Sem settings o INSERT em notificacoes não dispara o push (só in-app).')
        log('hint', 'Corra: npm run db:apply-web-push')
    }

    const subs = await listSubscriptions(supabase, user.id)
    if (subs.length === 0) {
        console.log('')
        console.log('⚠️  Nenhuma subscrição push para este utilizador.')
        console.log('   1. Entre no app com esta conta (PWA / telemóvel).')
        console.log('   2. Configurações → Notificações push → activar.')
        console.log('   3. Volte a correr: npm run seed:web-push')
        console.log('')
        if (listOnly) return
        log('seed', 'A criar notificação in-app na mesma (útil para ver o painel).')
    } else {
        log('subs', `${subs.length} dispositivo(s) registado(s):`)
        for (const s of subs) {
            const short = String(s.endpoint || '').slice(-48)
            console.log(`     • …${short}`)
            console.log(`       ua: ${(s.user_agent || '—').slice(0, 80)}`)
            console.log(`       updated: ${s.updated_at}`)
        }
    }

    if (listOnly) {
        console.log('')
        return
    }

    const notif = await insertTestNotification(supabase, user.id)
    log('seed', `Notificação criada: ${notif.id}`)
    log('seed', 'O trigger DB deve chamar send-web-push (se dispatch settings + secrets OK).')

    if (direct) {
        const result = await invokeEdgeDirect(user.id, notif)
        log('direct', `HTTP ${result.status} → ${JSON.stringify(result.json)}`)
        if (result.status >= 400) {
            console.error('\n❌ Edge Function falhou. Verifique deploy e secrets VAPID / PUSH_DISPATCH_SECRET.\n')
            process.exit(1)
        }
    }

    console.log('')
    console.log('Próximo passo:')
    console.log('  • Feche a app no telemóvel e confirme se a notificação do sistema aparece.')
    console.log('  • Se não aparecer: npm run seed:web-push -- --direct')
    console.log('  • Limpar testes: npm run seed:web-push -- --clean')
    console.log('')
}

main().catch((err) => {
    console.error('\n❌', err.message || err)
    process.exit(1)
})
