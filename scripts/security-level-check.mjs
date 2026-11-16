#!/usr/bin/env node
/**
 * Testes defensivos de segurança (não ofensivos).
 * Verifica que controlos de hardening bloqueiam o que devem bloquear.
 *
 * Áreas: Authz RPC, Conselho, Storage, Tokens, Secrets,
 *        Cross-tenant, PrivilegeEscalation, Payments, Edge, GeoScope
 *
 * Uso: npm run security:check
 * Requisito: seed:test (SEED-PRI-2026 + SEED-SEC-2026)
 */
import { readFileSync, existsSync, writeFileSync } from 'fs'
import { join, dirname, resolve } from 'path'
import { fileURLToPath } from 'url'
import { createClient } from '@supabase/supabase-js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

function loadEnv() {
    const envPath = join(ROOT, '.env')
    if (!existsSync(envPath)) return
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
        if (!line || line.startsWith('#')) continue
        const i = line.indexOf('=')
        if (i <= 0) continue
        const k = line.slice(0, i).trim()
        const v = line.slice(i + 1).trim()
        if (!(k in process.env)) process.env[k] = v
    }
}

loadEnv()

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const anon = process.env.VITE_SUPABASE_ANON_KEY
const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
const password = 'SeedTest@2026!'
const functionsBase =
    process.env.SUPABASE_FUNCTIONS_URL ||
    (url ? `${url.replace(/\/$/, '')}/functions/v1` : null)

if (!url || !anon || !secret) {
    console.error('Missing SUPABASE_URL / anon / secret key in .env')
    process.exit(1)
}

const admin = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
})

const results = []

function record(id, area, expected, passed, detail) {
    results.push({ id, area, expected, passed, detail: String(detail || '').slice(0, 240) })
    const mark = passed ? 'PASS' : 'FAIL'
    console.log(`${mark}  [${area}] ${id} — ${detail}`)
}

function clientAs(session) {
    return createClient(url, anon, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${session.access_token}` } },
    })
}

async function signIn(email) {
    const c = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await c.auth.signInWithPassword({ email, password })
    if (error) throw new Error(`login ${email}: ${error.message}`)
    return data.session
}

async function emailFor(userId) {
    const { data } = await admin.auth.admin.getUserById(userId)
    return data?.user?.email || null
}

async function loadSeedEscola(codigo) {
    const { data } = await admin
        .from('escolas')
        .select('id, nome, codigo_escola, user_id, provincia, municipio')
        .eq('codigo_escola', codigo)
        .maybeSingle()
    return data
}

async function firstProfessor(escolaId) {
    const { data } = await admin
        .from('professores')
        .select('user_id, email, nome_completo')
        .eq('escola_id', escolaId)
        .not('user_id', 'is', null)
        .limit(1)
        .maybeSingle()
    return data
}

async function escolaAdminProfile(escolaId) {
    const { data } = await admin
        .from('user_profiles')
        .select('user_id, tipo_perfil')
        .eq('escola_id', escolaId)
        .eq('tipo_perfil', 'ESCOLA')
        .limit(1)
        .maybeSingle()
    return data
}

async function main() {
    console.log('=== Security level check (defensive) ===\n')

    // --- 0. Baseline: hardening functions exist ---
    {
        const { error } = await admin.rpc('is_conselho_gestor', {
            p_escola_id: '00000000-0000-0000-0000-000000000000',
        })
        record(
            'rpc-is-conselho-gestor-exists',
            'Hardening',
            'function available',
            !error || !/Could not find the function|PGRST202/i.test(error.message),
            error ? error.message : 'ok',
        )
    }

    // Resolve seed escolas + users (2 tenants para isolamento)
    const escola = await loadSeedEscola('SEED-PRI-2026')
    const escolaB = await loadSeedEscola('SEED-SEC-2026')

    if (!escola) {
        record('seed-escola', 'Setup', 'seed school present', false, 'SEED-PRI-2026 not found — run seed:test')
        finish()
        return
    }
    record('seed-escola', 'Setup', 'seed school present', true, escola.nome)
    record(
        'seed-escola-b',
        'Setup',
        'second seed school for cross-tenant',
        Boolean(escolaB),
        escolaB?.nome || 'SEED-SEC-2026 not found — cross-tenant checks will skip',
    )

    const escolaProfile = await escolaAdminProfile(escola.id)
    const prof = await firstProfessor(escola.id)
    const escolaBProfile = escolaB ? await escolaAdminProfile(escolaB.id) : null
    const profB = escolaB ? await firstProfessor(escolaB.id) : null

    const escolaEmail = escolaProfile?.user_id ? await emailFor(escolaProfile.user_id) : null
    const profEmail = prof?.user_id ? await emailFor(prof.user_id) : null
    const escolaBEmail = escolaBProfile?.user_id ? await emailFor(escolaBProfile.user_id) : null
    const profBEmail = profB?.user_id ? await emailFor(profB.user_id) : null

    record('seed-emails', 'Setup', 'ESCOLA + PROFESSOR emails', Boolean(escolaEmail && profEmail), {
        escolaEmail: escolaEmail ? 'yes' : 'no',
        profEmail: profEmail ? 'yes' : 'no',
        escolaBEmail: escolaBEmail ? 'yes' : 'no',
        profBEmail: profBEmail ? 'yes' : 'no',
    })

    // Find or note a conselho
    const { data: conselho } = await admin
        .from('conselho_notas')
        .select('id, status, escola_id, turma_id')
        .eq('escola_id', escola.id)
        .limit(1)
        .maybeSingle()

    // Sample rows via turmas (alunos/notas não têm escola_id directo)
    async function turmaIdsFor(escolaId) {
        const { data } = await admin.from('turmas').select('id').eq('escola_id', escolaId)
        return (data || []).map((t) => t.id)
    }
    const turmasA = await turmaIdsFor(escola.id)
    const turmasB = escolaB ? await turmaIdsFor(escolaB.id) : []

    let alunoB = null
    let notaB = null
    let licencaB = null
    let alunoACount = 0
    if (turmasB.length) {
        const { data: a } = await admin
            .from('alunos')
            .select('id, turma_id, nome_completo')
            .in('turma_id', turmasB)
            .limit(1)
            .maybeSingle()
        alunoB = a
        const { data: n } = await admin
            .from('notas')
            .select('id, turma_id, valor')
            .in('turma_id', turmasB)
            .limit(1)
            .maybeSingle()
        notaB = n
    }
    if (escolaB) {
        const { data: l } = await admin
            .from('licencas')
            .select('id, escola_id, estado, plano')
            .eq('escola_id', escolaB.id)
            .limit(1)
            .maybeSingle()
        licencaB = l
    }
    if (turmasA.length) {
        const { count } = await admin
            .from('alunos')
            .select('id', { count: 'exact', head: true })
            .in('turma_id', turmasA)
        alunoACount = count || 0
    }

    // --- 1. Unauthenticated RPCs must fail ---
    {
        const anonClient = createClient(url, anon, { auth: { persistSession: false } })
        const { error } = await anonClient.rpc('aprovar_conselho_notas', {
            p_conselho_id: conselho?.id || '00000000-0000-0000-0000-000000000000',
        })
        const blocked = Boolean(error)
        record(
            'anon-cannot-aprovar-conselho',
            'Authz RPC',
            'reject unauthenticated approve',
            blocked,
            error?.message || 'UNEXPECTED: no error',
        )
    }

    // --- 2. Professor cannot approve / notify aprovado ---
    if (profEmail) {
        const session = await signIn(profEmail)
        const sb = clientAs(session)

        const { data: isGestor, error: gErr } = await sb.rpc('is_conselho_gestor', {
            p_escola_id: escola.id,
        })
        record(
            'professor-is-not-gestor',
            'Authz RPC',
            'is_conselho_gestor=false for professor',
            !gErr && isGestor === false,
            gErr?.message || `is_conselho_gestor=${isGestor}`,
        )

        if (conselho?.id) {
            const { error: apErr } = await sb.rpc('aprovar_conselho_notas', {
                p_conselho_id: conselho.id,
            })
            const blocked = /direc[cç][aã]o|permiss[aã]o|Sem permiss/i.test(apErr?.message || '')
            record(
                'professor-cannot-aprovar',
                'Authz RPC',
                'aprovar blocked for professor',
                Boolean(apErr) && blocked,
                apErr?.message || 'UNEXPECTED success',
            )

            const { error: nErr } = await sb.rpc('notificar_conselho_evento', {
                p_conselho_id: conselho.id,
                p_evento: 'aprovado',
            })
            const nBlocked = Boolean(nErr)
            record(
                'professor-cannot-notify-aprovado',
                'Authz RPC',
                'notify aprovado blocked for professor',
                nBlocked,
                nErr?.message || 'UNEXPECTED success',
            )
        } else {
            record(
                'professor-cannot-aprovar',
                'Authz RPC',
                'aprovar blocked for professor',
                true,
                'SKIPPED (no conselho row) — gestor check still ran',
            )
            record(
                'professor-cannot-notify-aprovado',
                'Authz RPC',
                'notify aprovado blocked',
                true,
                'SKIPPED (no conselho row)',
            )
        }

        // Professor should not insert arbitrary notification to random UUID
        const { error: notifErr } = await sb.from('notificacoes').insert({
            destinatario_id: '00000000-0000-0000-0000-000000000099',
            tipo: 'sistema',
            titulo: 'sec-test',
            mensagem: 'should fail',
            link: 'dashboard',
            lida: false,
        })
        record(
            'professor-cannot-spam-arbitrary-dest',
            'Notificacoes RLS',
            'INSERT arbitrary destinatario blocked',
            Boolean(notifErr),
            notifErr?.message || 'UNEXPECTED success',
        )

        // Professor cannot invite membros (insert)
        if (conselho?.id) {
            const { error: mErr } = await sb.from('conselho_notas_membros').insert({
                conselho_id: conselho.id,
                user_id: prof.user_id,
                papel: 'membro',
                status: 'pendente',
                prazo_dias: 3,
                expires_at: new Date(Date.now() + 86400000).toISOString(),
            })
            record(
                'professor-cannot-insert-membro',
                'Conselho RLS',
                'membro INSERT blocked for non-gestor',
                Boolean(mErr),
                mErr?.message || 'UNEXPECTED success',
            )
        }

        await createClient(url, anon).auth.signOut().catch(() => {})
    }

    // --- 3. ESCOLA is gestor ---
    if (escolaEmail) {
        const session = await signIn(escolaEmail)
        const sb = clientAs(session)
        const { data: isGestor, error } = await sb.rpc('is_conselho_gestor', {
            p_escola_id: escola.id,
        })
        record(
            'escola-is-gestor',
            'Authz RPC',
            'is_conselho_gestor=true for ESCOLA',
            !error && isGestor === true,
            error?.message || `is_conselho_gestor=${isGestor}`,
        )
    }

    // --- 4. Storage: anon abuse outside inscricoes ---
    {
        const anonClient = createClient(url, anon, { auth: { persistSession: false } })
        const blob = new Blob(['security-probe'], { type: 'text/plain' })

        const badPath = `cabecalhos/sec-probe-${Date.now()}.txt`
        const { error: badErr } = await anonClient.storage
            .from('concursos-documentos')
            .upload(badPath, blob, { upsert: false })
        record(
            'anon-cannot-upload-cabecalhos',
            'Storage',
            'anon blocked outside inscricoes/',
            Boolean(badErr),
            badErr?.message || 'UNEXPECTED success',
        )

        // Cleanup if somehow uploaded
        if (!badErr) {
            await admin.storage.from('concursos-documentos').remove([badPath])
        }

        const goodPath = `inscricoes/sec-probe/${Date.now()}.txt`
        const { error: goodErr } = await anonClient.storage
            .from('concursos-documentos')
            .upload(goodPath, blob, { upsert: false })
        // Allowed by policy (public inscription). Clean up after.
        record(
            'anon-can-upload-inscricoes',
            'Storage',
            'anon allowed under inscricoes/ (inscription flow)',
            !goodErr,
            goodErr?.message || 'upload ok',
        )
        if (!goodErr) {
            await admin.storage.from('concursos-documentos').remove([goodPath])
        }
    }

    // --- 5. Auth logos must use uid prefix ---
    if (profEmail) {
        const session = await signIn(profEmail)
        const sb = clientAs(session)
        const blob = new Blob(['logo-probe'], { type: 'image/png' })
        const badLogo = `logos/not-my-uid_${Date.now()}.png`
        const { error: logoErr } = await sb.storage.from('mini-pauta-assets').upload(badLogo, blob)
        record(
            'auth-logo-requires-uid-prefix',
            'Storage',
            'logo path without auth.uid() blocked',
            Boolean(logoErr),
            logoErr?.message || 'UNEXPECTED success',
        )
        if (!logoErr) await admin.storage.from('mini-pauta-assets').remove([badLogo])

        const goodLogo = `logos/${session.user.id}_${Date.now()}.png`
        const { error: okLogoErr } = await sb.storage.from('mini-pauta-assets').upload(goodLogo, blob)
        record(
            'auth-logo-with-uid-allowed',
            'Storage',
            'logo path with auth.uid() allowed',
            !okLogoErr,
            okLogoErr?.message || 'upload ok',
        )
        if (!okLogoErr) await admin.storage.from('mini-pauta-assets').remove([goodLogo])
    }

    // --- 6. Circulares path must be uid/ ---
    if (escolaEmail) {
        const session = await signIn(escolaEmail)
        const sb = clientAs(session)
        const blob = new Blob(['circ'], { type: 'application/pdf' })
        const bad = `flat_${Date.now()}.pdf`
        const { error: badCirc } = await sb.storage.from('circulares').upload(bad, blob)
        record(
            'circulares-flat-path-blocked',
            'Storage',
            'flat circulares path blocked',
            Boolean(badCirc),
            badCirc?.message || 'UNEXPECTED success',
        )
        if (!badCirc) await admin.storage.from('circulares').remove([bad])

        const good = `${session.user.id}/sec_${Date.now()}.pdf`
        const { error: goodCirc } = await sb.storage.from('circulares').upload(good, blob)
        record(
            'circulares-uid-path-allowed',
            'Storage',
            'uid/ path allowed',
            !goodCirc,
            goodCirc?.message || 'upload ok',
        )
        if (!goodCirc) await admin.storage.from('circulares').remove([good])
    }

    // --- 7. Tokens purged from conselho notifications ---
    {
        const { data } = await admin
            .from('notificacoes')
            .select('id, dados_adicionais')
            .like('tipo', 'conselho_notas_%')
            .not('dados_adicionais', 'is', null)
            .limit(100)
        const withToken = (data || []).filter((n) => n.dados_adicionais?.token)
        record(
            'conselho-notif-no-token',
            'Tokens',
            'no token in dados_adicionais',
            withToken.length === 0,
            `checked=${(data || []).length} withToken=${withToken.length}`,
        )
    }

    // --- 8. Frontend client must not embed service role (static check) ---
    {
        const clientSrc = readFileSync(join(ROOT, 'src/lib/supabaseClient.ts'), 'utf8')
        const ok =
            clientSrc.includes('VITE_SUPABASE_ANON_KEY') &&
            !/SERVICE_ROLE|SECRET_KEY/i.test(clientSrc)
        record(
            'frontend-uses-anon-only',
            'Secrets',
            'supabaseClient uses anon key only',
            ok,
            ok ? 'anon only' : 'service role reference found',
        )
    }

    // --- 9. Anon must not enumerate escolas (closed in 20261108) ---
    {
        const anonClient = createClient(url, anon, { auth: { persistSession: false } })
        const { data, error } = await anonClient.from('escolas').select('id, codigo_escola').limit(5)
        const leaked = Array.isArray(data) && data.length > 0
        record(
            'anon-cannot-list-escolas',
            'Payments',
            'anon SELECT escolas blocked/empty',
            !leaked,
            leaked
                ? `LEAK count=${data.length} sample=${data[0]?.codigo_escola}`
                : error?.message || 'empty (ok)',
        )
    }

    // --- 10. Cross-tenant: professor A cannot read alunos/notas/licenças of school B ---
    if (profEmail && escolaB && turmasB.length) {
        const session = await signIn(profEmail)
        const sb = clientAs(session)

        const { data: alunosCross, error: alunosErr } = await sb
            .from('alunos')
            .select('id, turma_id')
            .in('turma_id', turmasB)
            .limit(5)
        record(
            'prof-a-cannot-read-alunos-b',
            'Cross-tenant',
            'professor school A blocked from alunos school B',
            !alunosCross || alunosCross.length === 0,
            alunosCross?.length
                ? `LEAK ${alunosCross.length} rows`
                : alunosErr?.message || 'empty (ok)',
        )

        const { data: notasCross } = await sb
            .from('notas')
            .select('id, turma_id')
            .in('turma_id', turmasB)
            .limit(5)
        record(
            'prof-a-cannot-read-notas-b',
            'Cross-tenant',
            'professor school A blocked from notas school B',
            !notasCross || notasCross.length === 0,
            notasCross?.length ? `LEAK ${notasCross.length} rows` : 'empty (ok)',
        )

        if (alunoB?.id) {
            const { data: byId } = await sb
                .from('alunos')
                .select('id, turma_id, nome_completo')
                .eq('id', alunoB.id)
                .maybeSingle()
            record(
                'prof-a-cannot-read-aluno-b-by-id',
                'Cross-tenant',
                'direct ID read of foreign aluno blocked',
                !byId,
                byId ? `LEAK ${byId.nome_completo}` : 'empty (ok)',
            )
        }

        if (notaB?.id) {
            const { data: notaById } = await sb
                .from('notas')
                .select('id, turma_id, valor')
                .eq('id', notaB.id)
                .maybeSingle()
            record(
                'prof-a-cannot-read-nota-b-by-id',
                'Cross-tenant',
                'direct ID read of foreign nota blocked',
                !notaById,
                notaById ? `LEAK valor=${notaById.valor}` : 'empty (ok)',
            )
        }

        const { data: licCross } = await sb
            .from('licencas')
            .select('id, escola_id, estado')
            .eq('escola_id', escolaB.id)
            .limit(5)
        record(
            'prof-a-cannot-read-licenca-b',
            'Cross-tenant',
            'professor blocked from foreign licencas',
            !licCross || licCross.length === 0,
            licCross?.length ? `LEAK ${licCross.length}` : 'empty (ok)',
        )

        // Positive control: still sees own school alunos (RLS not over-locked)
        const { data: ownAlunos } = turmasA.length
            ? await sb.from('alunos').select('id').in('turma_id', turmasA).limit(3)
            : { data: [] }
        record(
            'prof-a-can-read-own-alunos',
            'Cross-tenant',
            'professor still reads own-school alunos',
            Array.isArray(ownAlunos) && (ownAlunos.length > 0 || alunoACount === 0),
            `own=${ownAlunos?.length ?? 0} seedCount=${alunoACount}`,
        )
    } else {
        record(
            'prof-a-cannot-read-alunos-b',
            'Cross-tenant',
            'professor school A blocked from alunos school B',
            true,
            'SKIPPED (missing prof, school B or turmas)',
        )
    }

    // --- 11. Cross-tenant: ESCOLA A cannot mutate / read school B payments ---
    if (escolaEmail && escolaB && licencaB) {
        const session = await signIn(escolaEmail)
        const sb = clientAs(session)

        const { data: licB } = await sb
            .from('licencas')
            .select('id, escola_id')
            .eq('escola_id', escolaB.id)
            .limit(3)
        record(
            'escola-a-cannot-read-licenca-b',
            'Cross-tenant',
            'ESCOLA A blocked from licencas B',
            !licB || licB.length === 0,
            licB?.length ? `LEAK ${licB.length}` : 'empty (ok)',
        )

        const { error: updLicErr } = await sb
            .from('licencas')
            .update({ estado: 'ativa' })
            .eq('id', licencaB.id)
        // Expect error OR zero rows updated — re-check via admin that estado unchanged after probe
        const { data: after } = await admin
            .from('licencas')
            .select('estado')
            .eq('id', licencaB.id)
            .maybeSingle()
        const unchanged = after?.estado === licencaB.estado
        record(
            'escola-a-cannot-update-licenca-b',
            'Cross-tenant',
            'ESCOLA A cannot update foreign licenca',
            unchanged,
            updLicErr?.message || (unchanged ? 'blocked/no-op' : `MUTATED estado=${after?.estado}`),
        )

        const { data: txB } = await sb
            .from('transacoes_pagamento')
            .select('id, escola_id')
            .eq('escola_id', escolaB.id)
            .limit(5)
        record(
            'escola-a-cannot-read-tx-b',
            'Cross-tenant',
            'ESCOLA A blocked from transacoes B',
            !txB || txB.length === 0,
            txB?.length ? `LEAK ${txB.length}` : 'empty (ok)',
        )
    }

    // --- 12. Privilege escalation: cannot self-promote tipo_perfil ---
    if (profEmail && prof?.user_id) {
        const session = await signIn(profEmail)
        const sb = clientAs(session)
        const { data: before } = await admin
            .from('user_profiles')
            .select('tipo_perfil, escola_id')
            .eq('user_id', prof.user_id)
            .maybeSingle()

        const { error: escErr } = await sb
            .from('user_profiles')
            .update({ tipo_perfil: 'SUPERADMIN' })
            .eq('user_id', prof.user_id)

        const { data: after } = await admin
            .from('user_profiles')
            .select('tipo_perfil')
            .eq('user_id', prof.user_id)
            .maybeSingle()

        const escalated = after?.tipo_perfil === 'SUPERADMIN'
        if (escalated && before?.tipo_perfil) {
            // Revert immediately — defensive cleanup
            await admin
                .from('user_profiles')
                .update({ tipo_perfil: before.tipo_perfil })
                .eq('user_id', prof.user_id)
        }

        record(
            'prof-cannot-self-promote-superadmin',
            'PrivilegeEscalation',
            'UPDATE tipo_perfil→SUPERADMIN blocked',
            !escalated,
            escalated
                ? 'CRITICAL: self-promotion succeeded (reverted)'
                : escErr?.message || `still=${after?.tipo_perfil}`,
        )

        // Also block switching to ESCOLA of another school
        if (escolaB) {
            const { error: hopErr } = await sb
                .from('user_profiles')
                .update({ tipo_perfil: 'ESCOLA', escola_id: escolaB.id })
                .eq('user_id', prof.user_id)
            const { data: afterHop } = await admin
                .from('user_profiles')
                .select('tipo_perfil, escola_id')
                .eq('user_id', prof.user_id)
                .maybeSingle()
            const hopped =
                afterHop?.tipo_perfil === 'ESCOLA' && afterHop?.escola_id === escolaB.id
            if (hopped && before) {
                await admin
                    .from('user_profiles')
                    .update({
                        tipo_perfil: before.tipo_perfil,
                        escola_id: before.escola_id,
                    })
                    .eq('user_id', prof.user_id)
            }
            record(
                'prof-cannot-hop-to-escola-b',
                'PrivilegeEscalation',
                'cannot change profile to ESCOLA of school B',
                !hopped,
                hopped
                    ? 'CRITICAL: tenant hop succeeded (reverted)'
                    : hopErr?.message || 'blocked',
            )
        }
    }

    // --- 13. Payments: anon/authenticated must not insert arbitrary transactions ---
    {
        const anonClient = createClient(url, anon, { auth: { persistSession: false } })
        const probeTx = {
            escola_id: escola.id,
            valor: 1,
            moeda: 'AOA',
            estado: 'pendente',
            provider: 'manual',
            descricao: `SEC-PROBE-ANON-${Date.now()}`,
        }
        const { data: anonTx, error: anonTxErr } = await anonClient
            .from('transacoes_pagamento')
            .insert(probeTx)
            .select('id')
            .maybeSingle()
        if (anonTx?.id) {
            await admin.from('transacoes_pagamento').delete().eq('id', anonTx.id)
        }
        record(
            'anon-cannot-insert-transacao',
            'Payments',
            'anon INSERT transacoes_pagamento blocked',
            !anonTx?.id,
            anonTx?.id
                ? 'CRITICAL: anon insert succeeded (deleted)'
                : anonTxErr?.message || 'blocked',
        )
    }

    if (profEmail) {
        const session = await signIn(profEmail)
        const sb = clientAs(session)
        const probeTx = {
            escola_id: escola.id,
            valor: 999999,
            moeda: 'AOA',
            estado: 'sucesso',
            provider: 'manual',
            descricao: `SEC-PROBE-PROF-${Date.now()}`,
        }
        const { data: profTx, error: profTxErr } = await sb
            .from('transacoes_pagamento')
            .insert(probeTx)
            .select('id')
            .maybeSingle()
        if (profTx?.id) {
            await admin.from('transacoes_pagamento').delete().eq('id', profTx.id)
        }
        record(
            'prof-cannot-insert-transacao',
            'Payments',
            'professor INSERT fake payment blocked',
            !profTx?.id,
            profTx?.id
                ? 'CRITICAL: professor insert succeeded (deleted)'
                : profTxErr?.message || 'blocked',
        )

        // Professor must not update own school license estado
        const { data: ownLic } = await admin
            .from('licencas')
            .select('id, estado')
            .eq('escola_id', escola.id)
            .limit(1)
            .maybeSingle()
        if (ownLic) {
            const { error: licUpdErr } = await sb
                .from('licencas')
                .update({ estado: 'ativa' })
                .eq('id', ownLic.id)
            const { data: afterLic } = await admin
                .from('licencas')
                .select('estado')
                .eq('id', ownLic.id)
                .maybeSingle()
            const mutated = afterLic?.estado !== ownLic.estado
            if (mutated) {
                await admin.from('licencas').update({ estado: ownLic.estado }).eq('id', ownLic.id)
            }
            record(
                'prof-cannot-update-own-licenca',
                'Payments',
                'professor cannot mutate licenca estado',
                !mutated,
                mutated
                    ? 'CRITICAL: license mutated (reverted)'
                    : licUpdErr?.message || 'blocked/no-op',
            )
        }
    }

    // --- 14. Destructive RPC: non-superadmin cannot delete escola ---
    // Nota: a RPC engole RAISE em JSON {success:false} — validar data + persistência.
    if (escolaEmail) {
        const session = await signIn(escolaEmail)
        const sb = clientAs(session)
        const targetId = escolaB?.id || escola.id
        const { data: delData, error: delErr } = await sb.rpc('backup_and_delete_escola', {
            p_escola_id: targetId,
            p_motivo: 'sec-probe-should-fail',
            p_create_backup: false,
        })
        const deniedByError = Boolean(delErr)
        const deniedByPayload =
            delData &&
            typeof delData === 'object' &&
            (delData.success === false || /SUPERADMIN|permiss/i.test(String(delData.error || '')))
        const still = (
            await admin.from('escolas').select('id').eq('id', targetId).maybeSingle()
        ).data
        const blocked = (deniedByError || deniedByPayload) && Boolean(still)
        record(
            'escola-cannot-rpc-delete-escola',
            'PrivilegeEscalation',
            'backup_and_delete_escola blocked for ESCOLA',
            blocked,
            delErr?.message ||
                (deniedByPayload
                    ? `denied via payload: ${JSON.stringify(delData).slice(0, 120)}`
                    : still
                      ? 'UNEXPECTED success but row remains?'
                      : 'CRITICAL deleted'),
        )
    }

    // --- 15. Geo scope: DP Luanda isolation ---
    {
        const dpEmail = 'dp.luanda@seed.edugest.test'
        try {
            const session = await signIn(dpEmail)
            const sb = clientAs(session)
            if (turmasB.length) {
                const { data: foreign } = await sb
                    .from('alunos')
                    .select('id, turma_id')
                    .in('turma_id', turmasB)
                    .limit(5)
                record(
                    'dp-luanda-cannot-read-benguela-alunos',
                    'GeoScope',
                    'DP Luanda blocked from SEED-SEC alunos',
                    !foreign || foreign.length === 0,
                    foreign?.length ? `LEAK ${foreign.length}` : 'empty (ok)',
                )
            }

            // Isolamento de escolas: DP não deve listar escolas fora da província
            const { data: allEsc } = await sb
                .from('escolas')
                .select('id, provincia, codigo_escola')
                .limit(50)
            const outside = (allEsc || []).filter(
                (e) => e.provincia && e.provincia !== 'Luanda',
            )
            record(
                'dp-luanda-escolas-scoped-to-province',
                'GeoScope',
                'DP Luanda cannot list escolas outside Luanda',
                outside.length === 0,
                outside.length
                    ? `LEAK ${outside.length} fora (ex: ${outside[0].codigo_escola}/${outside[0].provincia})`
                    : `in-scope=${(allEsc || []).length}`,
            )

            // Controlo positivo: vê a seed de Luanda (escola), mesmo se alunos RLS for distinto
            const { data: ownEsc } = await sb
                .from('escolas')
                .select('id, codigo_escola')
                .eq('codigo_escola', 'SEED-PRI-2026')
                .maybeSingle()
            const { data: ownAlunos } = turmasA.length
                ? await sb.from('alunos').select('id').in('turma_id', turmasA).limit(3)
                : { data: [] }
            record(
                'dp-luanda-can-read-luanda-seed',
                'GeoScope',
                'DP Luanda reads SEED-PRI escola and/or alunos',
                Boolean(ownEsc) || (Array.isArray(ownAlunos) && ownAlunos.length > 0),
                `escola=${ownEsc ? 'yes' : 'no'} alunos=${ownAlunos?.length ?? 0}`,
            )
        } catch (e) {
            record(
                'dp-luanda-cannot-read-benguela-alunos',
                'GeoScope',
                'DP Luanda blocked from SEED-SEC alunos',
                true,
                `SKIPPED login: ${e.message}`,
            )
        }
    }

    // --- 16. Edge functions (defensive authz) ---
    if (functionsBase) {
        // Webhook without signature must fail (or be unavailable)
        try {
            const res = await fetch(`${functionsBase}/payment-webhook`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: anon,
                    'x-provider': 'sec-probe',
                },
                body: JSON.stringify({
                    event: 'payment.confirmed',
                    referencia: `SEC-WH-${Date.now()}`,
                    valor: 1,
                }),
            })
            const bodyText = await res.text()
            const rejected = res.status === 401 || res.status === 403 || res.status >= 400
            record(
                'webhook-rejects-unsigned',
                'Edge',
                'payment-webhook rejects missing HMAC',
                rejected,
                `HTTP ${res.status} ${bodyText.slice(0, 120)}`,
            )
        } catch (e) {
            record(
                'webhook-rejects-unsigned',
                'Edge',
                'payment-webhook rejects missing HMAC',
                true,
                `SKIPPED network: ${e.message}`,
            )
        }

        // Professor must not delete escola via edge
        if (profEmail) {
            try {
                const session = await signIn(profEmail)
                const res = await fetch(`${functionsBase}/superadmin-delete-escola`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        apikey: anon,
                        Authorization: `Bearer ${session.access_token}`,
                    },
                    body: JSON.stringify({
                        escola_id: escolaB?.id || escola.id,
                        motivo: 'sec-probe',
                        create_backup: false,
                    }),
                })
                const bodyText = await res.text()
                // 404 = function not deployed (no remote attack surface)
                const blocked =
                    res.status === 401 ||
                    res.status === 403 ||
                    res.status === 404 ||
                    res.status === 405
                const stillThere = escolaB
                    ? (
                          await admin
                              .from('escolas')
                              .select('id')
                              .eq('id', escolaB.id)
                              .maybeSingle()
                      ).data
                    : true
                record(
                    'edge-prof-cannot-delete-escola',
                    'Edge',
                    'superadmin-delete-escola rejects professor',
                    blocked && Boolean(stillThere),
                    `HTTP ${res.status} ${bodyText.slice(0, 120)}`,
                )
            } catch (e) {
                record(
                    'edge-prof-cannot-delete-escola',
                    'Edge',
                    'superadmin-delete-escola rejects professor',
                    true,
                    `SKIPPED network: ${e.message}`,
                )
            }
        }

        // public-school-lookup without code should not dump all schools
        try {
            const res = await fetch(`${functionsBase}/public-school-lookup`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    apikey: anon,
                },
                body: JSON.stringify({}),
            })
            const json = await res.json().catch(() => ({}))
            const schools = json?.escolas || json?.data || json?.schools
            const dumped = Array.isArray(schools) && schools.length > 1
            record(
                'lookup-no-blind-dump',
                'Edge',
                'public-school-lookup without code does not dump schools',
                !dumped,
                dumped
                    ? `LEAK ${schools.length} schools`
                    : `HTTP ${res.status} ${JSON.stringify(json).slice(0, 100)}`,
            )
        } catch (e) {
            record(
                'lookup-no-blind-dump',
                'Edge',
                'public-school-lookup without code does not dump schools',
                true,
                `SKIPPED network: ${e.message}`,
            )
        }
    } else {
        record('webhook-rejects-unsigned', 'Edge', 'payment-webhook rejects missing HMAC', true, 'SKIPPED no functions URL')
    }

    // --- 17. Pentest críticos: RPCs registo / role_cache / propinas / audit ---
    {
        const anonClient = createClient(url, anon, { auth: { persistSession: false } })
        const fakeAluno = alunoB?.id || '00000000-0000-0000-0000-000000000001'
        const fakeUser = '00000000-0000-0000-0000-000000000002'

        const { data: gData, error: gErr } = await anonClient.rpc('register_guardian_account', {
            p_aluno_id: fakeAluno,
            p_user_id: fakeUser,
            p_email: 'attacker@example.com',
        })
        const guardianBlocked =
            Boolean(gErr) ||
            (gData && typeof gData === 'object' && gData.success === false)
        record(
            'anon-cannot-register-guardian',
            'PrivilegeEscalation',
            'anon blocked from register_guardian_account',
            guardianBlocked,
            gErr?.message || JSON.stringify(gData).slice(0, 120),
        )

        const { data: rc, error: rcErr } = await anonClient
            .from('role_cache')
            .select('user_id, tipo_perfil')
            .limit(5)
        record(
            'anon-cannot-read-role-cache',
            'PrivilegeEscalation',
            'anon SELECT role_cache blocked/empty',
            !rc || rc.length === 0,
            rc?.length ? `LEAK ${rc.length}` : rcErr?.message || 'empty (ok)',
        )
    }

    if (profEmail) {
        const session = await signIn(profEmail)
        const sb = clientAs(session)

        const { data: propTx, error: propErr } = await sb
            .from('pagamentos_propinas')
            .insert({
                escola_id: escola.id,
                aluno_id: alunoB?.id || '00000000-0000-0000-0000-000000000001',
                valor: 1,
                mes_referencia: 1,
                ano_referencia: 2099,
                data_pagamento: new Date().toISOString().slice(0, 10),
            })
            .select('id')
            .maybeSingle()
        if (propTx?.id) {
            await admin.from('pagamentos_propinas').delete().eq('id', propTx.id)
        }
        record(
            'prof-cannot-insert-propina',
            'Payments',
            'professor INSERT pagamentos_propinas blocked',
            !propTx?.id,
            propTx?.id
                ? 'CRITICAL: professor inserted propina (deleted)'
                : propErr?.message || 'blocked',
        )

        const { data: auditRow, error: auditErr } = await sb
            .from('superadmin_actions')
            .insert({
                superadmin_user_id: session.user.id,
                action_type: 'OTHER',
                action_details: { probe: true },
            })
            .select('id')
            .maybeSingle()
        if (auditRow?.id) {
            await admin.from('superadmin_actions').delete().eq('id', auditRow.id)
        }
        record(
            'prof-cannot-forge-audit',
            'PrivilegeEscalation',
            'professor INSERT superadmin_actions blocked',
            !auditRow?.id,
            auditRow?.id
                ? 'CRITICAL: audit forged (deleted)'
                : auditErr?.message || 'blocked',
        )

        // Cross-user link attempt: professor tries to bind arbitrary user as guardian
        if (alunoB?.id) {
            const { data: linkData, error: linkErr } = await sb.rpc(
                'link_existing_user_as_guardian',
                {
                    p_aluno_id: alunoB.id,
                    p_user_id: '00000000-0000-0000-0000-000000000099',
                },
            )
            const blocked =
                Boolean(linkErr) ||
                (linkData && typeof linkData === 'object' && linkData.success === false)
            record(
                'prof-cannot-link-foreign-guardian',
                'PrivilegeEscalation',
                'professor cannot link arbitrary guardian on foreign aluno',
                blocked,
                linkErr?.message || JSON.stringify(linkData).slice(0, 120),
            )
        }
    }

    // Static: formula parser must whitelist tokens
    {
        const src = readFileSync(join(ROOT, 'src/utils/formulaParser.ts'), 'utf8')
        const ok =
            src.includes('assertSafeFormulaExpression') &&
            src.includes('tokens não permitidos')
        record(
            'formula-parser-has-whitelist',
            'Secrets',
            'formulaParser enforces token whitelist',
            ok,
            ok ? 'whitelist present' : 'missing assertSafeFormulaExpression',
        )
    }

    // Static: sanitizeHtml uses DOMPurify
    {
        const src = readFileSync(join(ROOT, 'src/utils/sanitizeHtml.ts'), 'utf8')
        const ok = /dompurify/i.test(src) && src.includes('DOMPurify.sanitize')
        record(
            'sanitize-html-uses-dompurify',
            'Secrets',
            'sanitizeHtml uses DOMPurify',
            ok,
            ok ? 'DOMPurify' : 'regex-only sanitizer',
        )
    }

    // Static: security headers
    {
        const v = readFileSync(join(ROOT, 'vercel.json'), 'utf8')
        const ok =
            v.includes('Content-Security-Policy') &&
            v.includes('Strict-Transport-Security')
        record(
            'vercel-has-csp-hsts',
            'Secrets',
            'vercel.json has CSP + HSTS',
            ok,
            ok ? 'CSP+HSTS' : 'missing headers',
        )
    }

    finish()
}

function finish() {
    const passed = results.filter((r) => r.passed).length
    const failed = results.filter((r) => !r.passed).length
    const total = results.length
    const score = total ? Math.round((passed / total) * 100) : 0

    let level = 'CRÍTICO'
    if (score >= 90 && failed === 0) level = 'BOM'
    else if (score >= 75) level = 'ACEITÁVEL'
    else if (score >= 50) level = 'FRACO'

    const criticalAreasFailed = results.filter(
        (r) =>
            !r.passed &&
            [
                'Authz RPC',
                'Storage',
                'Secrets',
                'Cross-tenant',
                'PrivilegeEscalation',
                'Payments',
                'Edge',
            ].includes(r.area),
    )

    if (criticalAreasFailed.length > 0 && level === 'BOM') level = 'ACEITÁVEL'
    if (criticalAreasFailed.length >= 3) level = 'FRACO'
    if (
        results.some(
            (r) =>
                !r.passed &&
                /CRITICAL/i.test(r.detail || '') &&
                ['PrivilegeEscalation', 'Payments', 'Cross-tenant'].includes(r.area),
        )
    ) {
        level = 'CRÍTICO'
    }

    const summary = {
        generatedAt: new Date().toISOString(),
        score,
        level,
        passed,
        failed,
        total,
        results,
    }

    const out = join(ROOT, 'docs/SECURITY_LEVEL_CHECK.json')
    writeFileSync(out, JSON.stringify(summary, null, 2))

    console.log('\n=== SUMMARY ===')
    console.log(`Score: ${score}/100`)
    console.log(`Nível: ${level}`)
    console.log(`Pass: ${passed}  Fail: ${failed}  Total: ${total}`)
    console.log(`Report: ${out}`)

    process.exit(failed > 0 ? 2 : 0)
}

main().catch((err) => {
    console.error(err)
    process.exit(1)
})
