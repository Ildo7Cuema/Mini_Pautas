#!/usr/bin/env node
/**
 * Seed AGT — Facturas-Recibo (FR) para certificação de software
 *
 * Gera documentos fiscais de prestação de contas (Factura-Recibo) no módulo
 * de propinas do EduGest Angola, alinhados a:
 *   - DP 71/25 (factura-recibo, menções obrigatórias)
 *   - Cadeia de hash + imutabilidade (triggers AGT)
 *   - Exportação SAF-T (AO) por período (mês anterior + mês actual)
 *
 * Pré-requisito: escolas SEED-* criadas com `npm run seed:test`
 *   (recomendado: --skip-notas se só precisar do módulo fiscal).
 *
 * Uso:
 *   npm run seed:agt
 *   node scripts/seed-agt-certificacao.mjs
 *   node scripts/seed-agt-certificacao.mjs --force   # anula/apaga FR AGT e recria
 *   node scripts/seed-agt-certificacao.mjs --clean   # só limpa FR desta seed
 *   node scripts/seed-agt-certificacao.mjs --escola=SEED-PRI-2026
 *
 * Após a seed: entrar como admin da escola → Propinas → imprimir FR (PDF)
 * e exportar SAF-T AO para o mês anterior e o mês actual.
 */
import { writeFileSync, mkdirSync, existsSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import {
    ANO_LECTIVO,
    SEED_MARKER,
    createServiceClient,
    listSeedEscolas,
    log,
    sleep,
    withRetry,
} from './seed/_shared.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

export const AGT_SEED_MARKER = 'edugest-agt-cert-seed'
export const AGT_OBS_PREFIX = `[AGT-CERT] ${AGT_SEED_MARKER}`

const force = process.argv.includes('--force')
const cleanOnly = process.argv.includes('--clean')
const escolaArg = process.argv.find((a) => a.startsWith('--escola='))?.slice('--escola='.length)

/** NIF de demonstração por código de escola (ambiente de testes / formação AGT). */
const DEMO_NIF_BY_CODIGO = {
    'SEED-PRI-2026': '5417001001',
    'SEED-SEC-2026': '5417001002',
    'SEED-CMP-2026': '5417001003',
}

/** Mensalidade AOA por tipo de escola seed. */
const VALOR_BY_CODIGO = {
    'SEED-PRI-2026': 12000,
    'SEED-SEC-2026': 25000,
    'SEED-CMP-2026': 18000,
}

const METODOS = ['numerario', 'transferencia', 'deposito', 'multicaixa_express', 'numerario']

const MESES_PT = [
    '',
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
]

function periodContext(now = new Date()) {
    const currentYear = now.getFullYear()
    const currentMonth = now.getMonth() + 1 // 1-12
    const prev = new Date(currentYear, now.getMonth() - 1, 1)
    const prevYear = prev.getFullYear()
    const prevMonth = prev.getMonth() + 1
    return {
        now,
        current: { year: currentYear, month: currentMonth, label: MESES_PT[currentMonth] },
        previous: { year: prevYear, month: prevMonth, label: MESES_PT[prevMonth] },
    }
}

/** Datas de emissão cronológicas dentro do mês de referência (para cadeia de hash / SAF-T). */
function emissionDatesForMonth(year, month, count, { endOfMonth = false } = {}) {
    const lastDay = new Date(year, month, 0).getDate()
    const baseDay = endOfMonth ? Math.min(lastDay, 28) : Math.min(12, lastDay)
    const dates = []
    for (let i = 0; i < count; i++) {
        const day = Math.min(lastDay, baseDay + i)
        const hour = 9 + (i % 6)
        const minute = 10 + i * 3
        const iso = new Date(Date.UTC(year, month - 1, day, hour, minute, 0)).toISOString()
        dates.push(iso)
    }
    return dates
}

function emissionDatesCurrentMonth(year, month, count, now) {
    const day = Math.max(1, Math.min(now.getUTCDate(), new Date(year, month, 0).getDate()))
    const dates = []
    for (let i = 0; i < count; i++) {
        const hour = Math.min(20, 8 + i)
        const minute = 5 + i * 4
        // Se for dia 1 e queremos “mês actual”, usar o dia de hoje (UTC) com horas escalonadas
        const iso = new Date(Date.UTC(year, month - 1, day, hour, minute, 15 + i)).toISOString()
        dates.push(iso)
    }
    return dates
}

async function listAgtSeedPagamentos(supabase) {
    const { data, error } = await supabase
        .from('pagamentos_propinas')
        .select(
            'id, estado, numero_recibo, escola_id, aluno_id, mes_referencia, ano_referencia, valor, data_pagamento, metodo_pagamento, observacao, hash, hash_control, tipo_documento, registado_por'
        )
        .ilike('observacao', `%${AGT_SEED_MARKER}%`)
        .order('data_pagamento', { ascending: true })

    if (error) throw new Error(`list AGT FR: ${error.message}`)
    return data || []
}

/**
 * AGT: FR válidos não se apagam — anular primeiro, depois DELETE.
 */
/** NIF demo do produtor (Horizonte Digital) — alinhar com licenseReceiptGenerator.ts */
const SOFTWARE_HOUSE_NIF = '5000999900'

async function listAgtSeedLicenseTx(supabase) {
    const { data, error } = await supabase
        .from('transacoes_pagamento')
        .select('id, escola_id, valor, estado, created_at, metadata, metodo_pagamento, provider, descricao')
        .contains('metadata', { seed_marker: AGT_SEED_MARKER })
    if (error) throw new Error(`list AGT license TX: ${error.message}`)
    return data || []
}

function buildLicenseFrMeta({ sequencia, ano, dataIso, valor, nifAdquirente, plano }) {
    const numero_documento = `FR ${ano}/${String(sequencia).padStart(6, '0')}`
    const numero_recibo = `HD-LIC-${ano}-${String(sequencia).padStart(6, '0')}`
    const canonical = `${dataIso.slice(0, 10)};${dataIso.slice(0, 10)};${numero_recibo};${Number(valor).toFixed(2)};0000000000000000000000000000000000000000`
    let h = 0x811c9dc5
    for (let i = 0; i < canonical.length; i++) {
        h ^= canonical.charCodeAt(i)
        h = Math.imul(h, 0x01000193)
    }
    const hash =
        (h >>> 0).toString(16).padStart(8, '0') +
        Array.from(canonical)
            .slice(0, 16)
            .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
            .join('')
            .slice(0, 32)
    const hashFull = hash.slice(0, 40).padEnd(40, '0')
    const consultaUrl = `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=${encodeURIComponent(SOFTWARE_HOUSE_NIF)}&document=${encodeURIComponent(numero_documento)}`
    return {
        numero_documento,
        numero_recibo,
        tipo_documento: 'FR',
        serie: 'A',
        sequencia: String(sequencia).padStart(6, '0'),
        ano,
        hash: hashFull,
        hash_control: `${hashFull[0]}${hashFull[10]}${hashFull[20]}${hashFull[30]}`,
        data_emissao: dataIso,
        nif_emissor: SOFTWARE_HOUSE_NIF,
        nif_adquirente: nifAdquirente,
        plano,
        seed_marker: AGT_SEED_MARKER,
        consulta_agt_url: consultaUrl,
    }
}

export async function cleanAgtCertSeed(supabase, { silent = false } = {}) {
    const say = silent ? () => {} : log

    const licenseTx = await listAgtSeedLicenseTx(supabase)
    if (licenseTx.length) {
        const { error: delLic } = await supabase
            .from('transacoes_pagamento')
            .delete()
            .in(
                'id',
                licenseTx.map((t) => t.id)
            )
        if (delLic) throw new Error(`apagar TX licença AGT-seed: ${delLic.message}`)
        say('clean', `${licenseTx.length} Factura-Recibo(s) de assinatura (TX) removido(s)`)
    }

    const pagos = await listAgtSeedPagamentos(supabase)
    if (!pagos.length) {
        say('clean', 'Nenhum Factura-Recibo de propinas AGT-seed encontrado')
        return licenseTx.length
    }

    const validos = pagos.filter((p) => p.estado === 'valido')
    if (validos.length) {
        const { error: fkErr } = await supabase
            .from('pagamentos_propinas')
            .update({ registado_por: null, anulado_por: null })
            .in(
                'id',
                validos.map((p) => p.id)
            )
        if (fkErr) console.warn(`! limpar FKs: ${fkErr.message}`)

        const { error: anulErr } = await supabase
            .from('pagamentos_propinas')
            .update({
                estado: 'anulado',
                motivo_anulacao: 'Seed AGT certificação — limpeza automática antes de recriar/remover',
                data_anulacao: new Date().toISOString(),
            })
            .in(
                'id',
                validos.map((p) => p.id)
            )
        if (anulErr) throw new Error(`anular FR AGT-seed: ${anulErr.message}`)
        say('clean', `${validos.length} FR válido(s) anulado(s)`)
    }

    const ids = pagos.map((p) => p.id)
    const { error: delErr, count } = await supabase
        .from('pagamentos_propinas')
        .delete({ count: 'exact' })
        .in('id', ids)

    if (delErr) throw new Error(`apagar FR AGT-seed: ${delErr.message}`)
    const removed = count ?? 0
    if (removed < ids.length) {
        console.warn(
            `! ${ids.length - removed} FR anulado(s) não apagados. Aplique: node scripts/apply-agt-receipt-delete-fix.mjs`
        )
    } else {
        say('clean', `${removed} Factura-Recibo(s) AGT-seed removido(s)`)
    }
    return removed
}

async function ensureEscolaNif(supabase, escola) {
    const nif = DEMO_NIF_BY_CODIGO[escola.codigo_escola] || `54170${String(Math.abs(hashCode(escola.codigo_escola))).slice(0, 5)}`
    const cfg = { ...(escola.configuracoes || {}) }
    const next = {
        ...cfg,
        nif,
        seed: true,
        seed_marker: SEED_MARKER,
        agt_cert_seed: true,
        agt_cert_marker: AGT_SEED_MARKER,
        regime_iva: 'ise',
        regime_iva_nota: 'IVA não liquidado — serviços de educação (isenção a confirmar pelo contabilista)',
    }

    const { error } = await supabase.from('escolas').update({ configuracoes: next }).eq('id', escola.id)
    if (error) throw new Error(`actualizar NIF ${escola.codigo_escola}: ${error.message}`)
    return nif
}

function hashCode(str) {
    let h = 0
    for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0
    return h
}

async function ensurePropinasConfig(supabase, escolaId, valor, months) {
    const ano = String(ANO_LECTIVO)
    const { data: existing, error: qErr } = await supabase
        .from('propinas_config')
        .select('id, valor_mensalidade, meses_lectivos')
        .eq('escola_id', escolaId)
        .eq('ano_lectivo', ano)
        .is('turma_id', null)
        .eq('ativo', true)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (qErr) throw new Error(`propinas_config query: ${qErr.message}`)

    const meses = Array.from(new Set([...(existing?.meses_lectivos || []), ...months])).sort((a, b) => a - b)

    if (existing?.id) {
        const { error } = await supabase
            .from('propinas_config')
            .update({
                valor_mensalidade: valor,
                meses_lectivos: meses,
                descricao: `Configuração AGT-cert · mensalidade ${valor} AOA · ${AGT_SEED_MARKER}`,
                ativo: true,
            })
            .eq('id', existing.id)
        if (error) throw new Error(`propinas_config update: ${error.message}`)
        return { id: existing.id, valor, meses }
    }

    const { data, error } = await supabase
        .from('propinas_config')
        .insert({
            escola_id: escolaId,
            turma_id: null,
            ano_lectivo: ano,
            valor_mensalidade: valor,
            meses_lectivos: meses,
            descricao: `Configuração AGT-cert · mensalidade ${valor} AOA · ${AGT_SEED_MARKER}`,
            ativo: true,
        })
        .select('id')
        .single()

    if (error) throw new Error(`propinas_config insert: ${error.message}`)
    return { id: data.id, valor, meses }
}

async function pickAlunos(supabase, escolaId, limit) {
    const { data: turmas, error: tErr } = await supabase
        .from('turmas')
        .select('id, nome')
        .eq('escola_id', escolaId)
        .order('nome', { ascending: true })
        .limit(3)

    if (tErr) throw new Error(`turmas: ${tErr.message}`)
    if (!turmas?.length) throw new Error(`Escola ${escolaId} sem turmas — execute npm run seed:test`)

    const alunos = []
    for (const turma of turmas) {
        const { data, error } = await supabase
            .from('alunos')
            .select(
                'id, nome_completo, numero_processo, nome_encarregado, telefone_encarregado, turma_id, turmas(id, nome, codigo_turma)'
            )
            .eq('turma_id', turma.id)
            .eq('ativo', true)
            .order('numero_processo', { ascending: true })
            .limit(Math.ceil(limit / turmas.length) + 2)

        if (error) throw new Error(`alunos(${turma.nome}): ${error.message}`)
        for (const a of data || []) alunos.push(a)
        if (alunos.length >= limit) break
    }

    return alunos.slice(0, limit)
}

async function emitirFr(supabase, payload) {
    return withRetry(`FR ${payload.mes_referencia}/${payload.ano_referencia}`, async () => {
        const { data: numero, error: nErr } = await supabase.rpc('gerar_numero_recibo', {
            p_escola_id: payload.escola_id,
        })
        if (nErr) throw new Error(`gerar_numero_recibo: ${nErr.message}`)

        const placeholderHash = 'PENDING_AGT_SEED'.padEnd(40, '0')
        const { data, error } = await supabase
            .from('pagamentos_propinas')
            .insert({
                aluno_id: payload.aluno_id,
                escola_id: payload.escola_id,
                mes_referencia: payload.mes_referencia,
                ano_referencia: payload.ano_referencia,
                valor: payload.valor,
                metodo_pagamento: payload.metodo_pagamento,
                observacao: payload.observacao,
                numero_recibo: String(numero),
                registado_por: payload.registado_por || null,
                data_pagamento: payload.data_pagamento,
                estado: 'valido',
                hash: placeholderHash,
                hash_control: 'XXXX',
                sistema_certificado: 'Processado por programa válido n31.1/AGT20',
                tipo_documento: 'FR',
            })
            .select(
                'id, numero_recibo, mes_referencia, ano_referencia, valor, data_pagamento, metodo_pagamento, estado, hash, hash_control, tipo_documento, sistema_certificado, observacao'
            )
            .single()

        if (error) throw new Error(`insert FR: ${error.message}`)
        return data
    })
}

async function anularFrDemo(supabase, pagamentoId, registadoPor) {
    const { error } = await supabase
        .from('pagamentos_propinas')
        .update({
            estado: 'anulado',
            motivo_anulacao:
                'Demonstração AGT — anulação controlada (<24h) para evidenciar imutabilidade e estado N no SAF-T',
            data_anulacao: new Date().toISOString(),
            anulado_por: registadoPor || null,
        })
        .eq('id', pagamentoId)
        .eq('estado', 'valido')

    if (error) throw new Error(`anular demo FR: ${error.message}`)
}

function writeManifest(manifest) {
    const outDir = resolve(ROOT, 'docs')
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true })
    const path = resolve(outDir, 'agt-certificacao-manifest.json')
    writeFileSync(path, JSON.stringify(manifest, null, 2), 'utf8')
    return path
}

async function seedEscolaAgt(supabase, escola, period) {
    const codigo = escola.codigo_escola
    const valor = VALOR_BY_CODIGO[codigo] || 15000
    const monthsNeeded = [period.previous.month, period.current.month]

    log(codigo, `=== ${escola.nome} ===`)
    const nif = await ensureEscolaNif(supabase, escola)
    log(codigo, `NIF demonstração: ${nif}`)

    await ensurePropinasConfig(supabase, escola.id, valor, monthsNeeded)
    log(codigo, `Propinas: ${valor.toFixed(2)} AOA · meses ${monthsNeeded.join(', ')}`)

    // 5 FR mês anterior + 5 FR mês actual + 1 FR a anular (mês actual)
    const needAlunos = METODOS.length + METODOS.length + 1
    const alunos = await pickAlunos(supabase, escola.id, needAlunos)
    if (alunos.length < needAlunos) {
        throw new Error(
            `${codigo}: só ${alunos.length} alunos (precisa ${needAlunos}). Execute npm run seed:test`
        )
    }

    const emitted = []
    const prevDates = emissionDatesForMonth(period.previous.year, period.previous.month, METODOS.length)
    const currDates = emissionDatesCurrentMonth(
        period.current.year,
        period.current.month,
        METODOS.length + 1,
        period.now
    )

    // --- Mês anterior (cronológico) ---
    for (let i = 0; i < METODOS.length; i++) {
        const aluno = alunos[i]
        const fr = await emitirFr(supabase, {
            escola_id: escola.id,
            aluno_id: aluno.id,
            mes_referencia: period.previous.month,
            ano_referencia: period.previous.year,
            valor,
            metodo_pagamento: METODOS[i],
            data_pagamento: prevDates[i],
            registado_por: escola.user_id,
            observacao: `${AGT_OBS_PREFIX} · Propina ${period.previous.label} ${period.previous.year} · ${METODOS[i]} · aluno ${aluno.numero_processo}`,
        })
        emitted.push({
            ...fr,
            periodo: 'anterior',
            aluno_nome: aluno.nome_completo,
            aluno_processo: aluno.numero_processo,
            encarregado: aluno.nome_encarregado,
            turma: aluno.turmas?.nome || null,
            anulado_demo: false,
        })
        log(codigo, `FR ${fr.numero_recibo} · ${period.previous.label} · ${METODOS[i]} · ctrl ${fr.hash_control}`)
        await sleep(60)
    }

    // --- Mês actual ---
    for (let i = 0; i < METODOS.length; i++) {
        const aluno = alunos[METODOS.length + i]
        const fr = await emitirFr(supabase, {
            escola_id: escola.id,
            aluno_id: aluno.id,
            mes_referencia: period.current.month,
            ano_referencia: period.current.year,
            valor,
            metodo_pagamento: METODOS[i],
            data_pagamento: currDates[i],
            registado_por: escola.user_id,
            observacao: `${AGT_OBS_PREFIX} · Propina ${period.current.label} ${period.current.year} · ${METODOS[i]} · aluno ${aluno.numero_processo}`,
        })
        emitted.push({
            ...fr,
            periodo: 'actual',
            aluno_nome: aluno.nome_completo,
            aluno_processo: aluno.numero_processo,
            encarregado: aluno.nome_encarregado,
            turma: aluno.turmas?.nome || null,
            anulado_demo: false,
        })
        log(codigo, `FR ${fr.numero_recibo} · ${period.current.label} · ${METODOS[i]} · ctrl ${fr.hash_control}`)
        await sleep(60)
    }

    // --- Um FR anulado (evidência AGT: não apagar; estado N no SAF-T) ---
    const alunoAnular = alunos[METODOS.length * 2]
    const frAnular = await emitirFr(supabase, {
        escola_id: escola.id,
        aluno_id: alunoAnular.id,
        mes_referencia: period.current.month,
        ano_referencia: period.current.year,
        valor,
        metodo_pagamento: 'numerario',
        data_pagamento: currDates[METODOS.length],
        registado_por: escola.user_id,
        observacao: `${AGT_OBS_PREFIX} · DEMO-ANULACAO · ${period.current.label} ${period.current.year} · aluno ${alunoAnular.numero_processo}`,
    })
    await anularFrDemo(supabase, frAnular.id, escola.user_id)
    emitted.push({
        ...frAnular,
        estado: 'anulado',
        periodo: 'actual',
        aluno_nome: alunoAnular.nome_completo,
        aluno_processo: alunoAnular.numero_processo,
        encarregado: alunoAnular.nome_encarregado,
        turma: alunoAnular.turmas?.nome || null,
        anulado_demo: true,
    })
    log(codigo, `FR ${frAnular.numero_recibo} · ANULADO (demo AGT)`)

    // --- FR de assinatura do software (emitente = Horizonte Digital) ---
    const licenseDocs = await seedLicenseFrs(supabase, escola, nif, period)

    return {
        escola: {
            id: escola.id,
            codigo: codigo,
            nome: escola.nome,
            nif,
            admin_email: escola.email,
        },
        valor_mensalidade: valor,
        documentos: emitted,
        documentos_assinatura: licenseDocs,
    }
}

/**
 * Facturas-Recibo de licença/assinatura EduGest (mês anterior + actual).
 * Persistidas em transacoes_pagamento.metadata.agt_fr para impressão na Subscrição.
 */
async function seedLicenseFrs(supabase, escola, nifAdquirente, period) {
    const { data: licenca } = await supabase
        .from('licencas')
        .select('id, plano, valor')
        .eq('escola_id', escola.id)
        .eq('estado', 'ativa')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

    const plano = licenca?.plano || 'anual'
    const valor = Number(licenca?.valor) || 48000
    const docs = []

    const plans = [
        {
            periodo: 'anterior',
            year: period.previous.year,
            month: period.previous.month,
            label: period.previous.label,
            dataIso: emissionDatesForMonth(period.previous.year, period.previous.month, 1)[0],
            metodo: 'transferencia',
            seqBase: 100000 + period.previous.month * 100,
        },
        {
            periodo: 'actual',
            year: period.current.year,
            month: period.current.month,
            label: period.current.label,
            dataIso: emissionDatesCurrentMonth(period.current.year, period.current.month, 1, period.now)[0],
            metodo: 'multicaixa_express',
            seqBase: 200000 + period.current.month * 100,
        },
    ]

    // Offset por escola para n.º FR únicos (série do produtor)
    const schoolOffset =
        escola.codigo_escola?.includes('PRI') ? 1 : escola.codigo_escola?.includes('SEC') ? 2 : 3

    for (const p of plans) {
        const seq = p.seqBase + schoolOffset
        const fr = buildLicenseFrMeta({
            sequencia: seq,
            ano: p.year,
            dataIso: p.dataIso,
            valor,
            nifAdquirente,
            plano,
        })

        const { data, error } = await supabase
            .from('transacoes_pagamento')
            .insert({
                escola_id: escola.id,
                tipo_instituicao: 'ESCOLA',
                instituicao_id: escola.id,
                licenca_id: licenca?.id || null,
                provider: 'manual',
                provider_transaction_id: `AGT-SEED-${fr.numero_recibo}`,
                valor,
                estado: 'sucesso',
                metodo_pagamento: p.metodo,
                moeda: 'AOA',
                descricao: `${AGT_OBS_PREFIX} · Assinatura EduGest · ${plano} · ${p.label}/${p.year}`,
                metadata: {
                    seed_marker: AGT_SEED_MARKER,
                    tipo: 'agt_cert_license_fr',
                    plano,
                    periodo: p.periodo,
                    agt_fr: fr,
                    reference: fr.numero_recibo,
                },
                created_at: p.dataIso,
                updated_at: p.dataIso,
            })
            .select('id, valor, estado, created_at, metadata')
            .single()

        if (error) throw new Error(`TX licença FR (${escola.codigo_escola}): ${error.message}`)

        docs.push({
            id: data.id,
            periodo: p.periodo,
            mes: p.month,
            ano: p.year,
            valor,
            metodo_pagamento: p.metodo,
            ...fr,
        })
        log(
            escola.codigo_escola,
            `FR assinatura ${fr.numero_documento} · ${p.label} · QR → AGT (NIF ${SOFTWARE_HOUSE_NIF})`
        )
        await sleep(40)
    }

    return docs
}

async function main() {
    console.log('\n🧾 EduGest — Seed AGT (Facturas-Recibo para certificação)\n')
    const supabase = createServiceClient()
    const period = periodContext()

    console.log(
        `Períodos: ${period.previous.label}/${period.previous.year} (anterior) + ${period.current.label}/${period.current.year} (actual)\n`
    )

    if (cleanOnly) {
        await cleanAgtCertSeed(supabase)
        console.log('\n✅ Limpeza AGT-seed concluída\n')
        return
    }

    const existingPays = await listAgtSeedPagamentos(supabase)
    const existingLic = await listAgtSeedLicenseTx(supabase)
    const existingCount = existingPays.length + existingLic.length
    if (existingCount && !force) {
        console.error(`Já existem documentos desta seed AGT (${existingPays.length} propinas + ${existingLic.length} assinatura).`)
        console.error('Execute: npm run seed:agt -- --force')
        console.error('Ou limpe:  npm run seed:agt:clean\n')
        process.exit(1)
    }
    if (existingCount && force) {
        log('force', 'A limpar FR AGT-seed antes de recriar...')
        await cleanAgtCertSeed(supabase)
    }

    let escolas = await listSeedEscolas(supabase)
    if (escolaArg) {
        escolas = escolas.filter((e) => e.codigo_escola === escolaArg)
        if (!escolas.length) {
            console.error(`Escola ${escolaArg} não encontrada entre SEED-*.`)
            process.exit(1)
        }
    }

    if (!escolas.length) {
        console.error('Nenhuma escola SEED-* encontrada.')
        console.error('Primeiro execute: npm run seed:test -- --skip-notas')
        console.error('Depois:           npm run seed:agt\n')
        process.exit(1)
    }

    const results = []
    for (const escola of escolas) {
        const r = await seedEscolaAgt(supabase, escola, period)
        results.push(r)
    }

    const manifest = {
        gerado_em: new Date().toISOString(),
        produto: 'EduGest/AO',
        versao: '1.0.0',
        marker: AGT_SEED_MARKER,
        objecto: 'Documentos fiscais (Factura-Recibo FR) para processo de certificação AGT',
        base_normativa: ['DP 71/25', 'SAF-T AO 1.01_01', 'Regras validação software MinFin/AGT'],
        periodos: {
            anterior: period.previous,
            actual: period.current,
        },
        qr_code_agt: {
            spec: 'https://quiosqueagt.minfin.gov.ao/doc-agt/doc-agt/2/qrcode.html',
            url_template:
                'https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor={NIF}&document={numero}',
            nota: 'O QR no PDF abre esta URL com NIF do emissor e n.º do documento (espaços → %20).',
        },
        instrucoes_impressao: [
            'Autenticar como administrador da escola seed (ver docs/SEED_TEST_CREDENTIALS.md).',
            'Propinas → imprimir cada FR (PDF) — confirmar QR Code AGT + hash + controlo.',
            'Subscrição → Histórico → Imprimir FR das transações de assinatura (mês anterior + actual).',
            'Validar o QR: NIF emissor (escola nas propinas; 5000999900 na assinatura) + n.º FR.',
            'Exportar SAF-T (AO) XML para o mês anterior e o mês actual (propinas).',
            'Anexar exemplares PDF + XML ao dossier AGT_CREDENCIAMENTO_PACOTE_SUBMISSAO.md (checklist §8).',
        ],
        escolas: results.map((r) => ({
            ...r.escola,
            valor_mensalidade: r.valor_mensalidade,
            totais: {
                fr_validos: r.documentos.filter((d) => d.estado === 'valido').length,
                fr_anulados: r.documentos.filter((d) => d.estado === 'anulado' || d.anulado_demo).length,
                fr_mes_anterior: r.documentos.filter((d) => d.periodo === 'anterior').length,
                fr_mes_actual: r.documentos.filter((d) => d.periodo === 'actual').length,
                fr_assinatura: (r.documentos_assinatura || []).length,
            },
            documentos: r.documentos.map((d) => ({
                numero_recibo: d.numero_recibo,
                tipo_documento: d.tipo_documento || 'FR',
                estado: d.estado,
                periodo: d.periodo,
                mes_referencia: d.mes_referencia,
                ano_referencia: d.ano_referencia,
                data_pagamento: d.data_pagamento,
                valor: d.valor,
                metodo_pagamento: d.metodo_pagamento,
                hash_control: d.hash_control,
                hash: d.hash,
                aluno: d.aluno_nome,
                processo: d.aluno_processo,
                encarregado: d.encarregado,
                turma: d.turma,
                anulado_demo: d.anulado_demo,
                consulta_agt_url: `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor=${encodeURIComponent(r.escola.nif)}&document=${encodeURIComponent(`FR ${d.ano_referencia}/${String(d.numero_recibo).match(/(\d+)$/)?.[1]?.padStart(6, '0') || '000000'}`)}`,
            })),
            documentos_assinatura: (r.documentos_assinatura || []).map((d) => ({
                numero_documento: d.numero_documento,
                numero_recibo: d.numero_recibo,
                periodo: d.periodo,
                mes: d.mes,
                ano: d.ano,
                valor: d.valor,
                metodo_pagamento: d.metodo_pagamento,
                hash_control: d.hash_control,
                hash: d.hash,
                nif_emissor: d.nif_emissor,
                nif_adquirente: d.nif_adquirente,
                consulta_agt_url: d.consulta_agt_url,
            })),
        })),
    }

    const manifestPath = writeManifest(manifest)
    const totalFr = results.reduce((n, r) => n + r.documentos.length, 0)
    const totalLic = results.reduce((n, r) => n + (r.documentos_assinatura?.length || 0), 0)

    console.log('\n✅ Seed AGT concluída')
    console.log(`   Escolas: ${results.length}`)
    console.log(`   FR propinas: ${totalFr}`)
    console.log(`   FR assinatura software: ${totalLic}`)
    console.log(`   Manifesto: ${manifestPath}`)
    console.log('\nPróximos passos (certificação):')
    console.log('  1. Propinas → imprimir FR (confirmar QR Code AGT no PDF)')
    console.log('  2. Subscrição → Imprimir FR das assinaturas (mês anterior + actual)')
    console.log(
        `  3. Exportar SAF-T AO · ${period.previous.label}/${period.previous.year} e ${period.current.label}/${period.current.year}`
    )
    console.log('  4. Juntar PDFs + XML ao pacote AGT_CREDENCIAMENTO_PACOTE_SUBMISSAO.md\n')
}

const isDirectRun =
    process.argv[1] &&
    resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()

if (isDirectRun) {
    main().catch((err) => {
        console.error('\n❌ Seed AGT falhou:', err?.message || err)
        process.exit(1)
    })
}
