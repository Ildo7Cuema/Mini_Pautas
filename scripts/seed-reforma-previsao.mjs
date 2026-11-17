#!/usr/bin/env node
/**
 * Seed de previsão de reforma (≤ 12 meses) para testes.
 *
 * Pré-requisito: seed principal já criada (`npm run seed:test`).
 *
 * Uso:
 *   npm run seed:reforma
 *   npm run seed:reforma -- --force
 *   npm run seed:reforma:clean
 *
 * Cria funcionários (escola / DM / DP) com datas calculadas em relação a hoje,
 * cobrindo: já elegível, ≤6 meses, ≤12 meses, mãe com redução, contribuições 420 meses,
 * e um controlo fora da janela.
 */
import {
    createServiceClient,
    listSeedEscolas,
    listSeedDirecoesMunicipais,
    listSeedDirecoesProvinciais,
    log,
    SEED_MARKER,
    seedEmail,
} from './seed/_shared.mjs'

export const REFORMA_NUMERO_PREFIX = 'SEED-REF-'
export const REFORMA_OBS_MARKER = `[${SEED_MARKER}:reforma-previsao]`

function pad2(n) {
    return String(n).padStart(2, '0')
}

function formatDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function addMonths(date, months) {
    const d = startOfDay(date)
    const day = d.getDate()
    const result = new Date(d.getFullYear(), d.getMonth() + months, 1)
    const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()
    result.setDate(Math.min(day, lastDay))
    return result
}

function addYears(date, years) {
    const d = startOfDay(date)
    const result = new Date(d.getFullYear() + years, d.getMonth(), d.getDate())
    if (result.getMonth() !== d.getMonth()) result.setDate(0)
    return result
}

/** Nascimento para atingir `idadeAlvo` anos exactamente daqui a `mesesAte` meses. */
function nascimentoParaIdadeEm(mesesAte, idadeAlvo, referencia = new Date()) {
    const alvo = addMonths(referencia, mesesAte)
    return addYears(alvo, -idadeAlvo)
}

function buildScenarios(referencia = new Date()) {
    return [
        {
            key: 'elegivel-idade',
            nome: 'António Silva Seed Reforma Elegível',
            genero: 'M',
            numero_filhos: 0,
            data_nascimento: formatDate(addYears(referencia, -61)),
            data_inicio_servico: formatDate(addYears(referencia, -25)),
            cargo: 'Professor (seed reforma — já elegível por idade)',
            urgencia: 'elegivel',
            note: 'Já ≥ 60 anos',
        },
        {
            key: 'urgente-6m',
            nome: 'Maria João Seed Reforma Urgente',
            genero: 'F',
            numero_filhos: 0,
            data_nascimento: formatDate(nascimentoParaIdadeEm(3, 60, referencia)),
            data_inicio_servico: formatDate(addYears(referencia, -20)),
            cargo: 'Técnica de Secretaria (seed reforma — ≤ 6 meses)',
            urgencia: 'urgente',
            note: '~3 meses até aos 60 anos',
        },
        {
            key: 'proxima-12m',
            nome: 'Carlos Mendes Seed Reforma Próxima',
            genero: 'M',
            numero_filhos: 0,
            data_nascimento: formatDate(nascimentoParaIdadeEm(11, 60, referencia)),
            data_inicio_servico: formatDate(addYears(referencia, -18)),
            cargo: 'Subdirector Pedagógico (seed reforma — ≤ 12 meses)',
            urgencia: 'proxima',
            note: '~11 meses até aos 60 anos',
        },
        {
            key: 'mae-reducao',
            nome: 'Teresa Costa Seed Reforma Mãe',
            genero: 'F',
            numero_filhos: 3,
            // Idade efectiva de reforma = 57 (60−3). ~4 meses até lá.
            data_nascimento: formatDate(nascimentoParaIdadeEm(4, 57, referencia)),
            data_inicio_servico: formatDate(addYears(referencia, -22)),
            cargo: 'Coordenadora Pedagógica (seed reforma — mãe, redução 3 anos)',
            urgencia: 'urgente',
            note: 'Art. 4.º n.º 2 — 3 filhos → idade 57',
        },
        {
            key: 'contribuicoes-420',
            nome: 'Pedro Almeida Seed Reforma 35 Anos',
            genero: 'M',
            numero_filhos: 0,
            data_nascimento: formatDate(addYears(referencia, -55)),
            data_inicio_servico: formatDate(addMonths(referencia, -420)),
            cargo: 'Funcionário Administrativo (seed reforma — 420 meses)',
            urgencia: 'elegivel',
            note: 'Elegível por 35 anos de contribuições',
        },
        {
            key: 'fora-janela',
            nome: 'Sofia Pereira Seed Reforma Controlo',
            genero: 'F',
            numero_filhos: 1,
            data_nascimento: formatDate(addYears(referencia, -45)),
            data_inicio_servico: formatDate(addYears(referencia, -10)),
            cargo: 'Auxiliar Administrativa (seed reforma — fora da janela)',
            urgencia: 'fora',
            note: 'Controlo: NÃO deve aparecer na lista de alerta',
        },
    ]
}

async function cleanReformaSeed(supabase, { silent = false } = {}) {
    const say = silent ? () => {} : (s, m) => log(s, m)

    const { data: fe, error: e1 } = await supabase
        .from('funcionarios_escola')
        .delete()
        .like('numero_funcionario', `${REFORMA_NUMERO_PREFIX}%`)
        .select('id')
    if (e1) throw new Error(`clean funcionarios_escola: ${e1.message}`)
    say('clean', `${(fe || []).length} funcionário(s) escolar(es) seed-reforma removido(s)`)

    const { data: pm, error: e2 } = await supabase
        .from('pessoal_direcao_municipal')
        .delete()
        .like('numero_funcionario', `${REFORMA_NUMERO_PREFIX}%`)
        .select('id')
    if (e2) throw new Error(`clean pessoal_direcao_municipal: ${e2.message}`)
    say('clean', `${(pm || []).length} pessoal municipal seed-reforma removido(s)`)

    const { data: pp, error: e3 } = await supabase
        .from('pessoal_direcao_provincial')
        .delete()
        .like('numero_funcionario', `${REFORMA_NUMERO_PREFIX}%`)
        .select('id')
    if (e3) throw new Error(`clean pessoal_direcao_provincial: ${e3.message}`)
    say('clean', `${(pp || []).length} pessoal provincial seed-reforma removido(s)`)

    // Professores seed-reforma (sem login) — email SEED-REF
    const { data: profs, error: e4 } = await supabase
        .from('professores')
        .delete()
        .like('numero_agente', `${REFORMA_NUMERO_PREFIX}%`)
        .select('id')
    if (e4) throw new Error(`clean professores: ${e4.message}`)
    say('clean', `${(profs || []).length} professor(es) seed-reforma removido(s)`)

    return {
        funcionarios: (fe || []).length,
        municipal: (pm || []).length,
        provincial: (pp || []).length,
        professores: (profs || []).length,
    }
}

async function upsertFuncionarioEscola(supabase, escolaId, scenario, index) {
    const numero = `${REFORMA_NUMERO_PREFIX}ESC-${String(index + 1).padStart(2, '0')}`
    const email = seedEmail(`reforma.esc.${scenario.key}`)
    const row = {
        escola_id: escolaId,
        nome_completo: scenario.nome,
        email,
        telefone: `+24492390${String(100 + index).padStart(4, '0')}`,
        numero_funcionario: numero,
        categoria: index % 2 === 0 ? 'ADMINISTRATIVO' : 'DIRECAO',
        subcategoria: index % 2 === 0 ? 'TECNICO_SECRETARIA' : 'DIRECTOR_PEDAGOGICO',
        cargo: scenario.cargo,
        departamento: 'Recursos Humanos (seed reforma)',
        data_admissao: scenario.data_inicio_servico,
        data_nascimento: scenario.data_nascimento,
        genero: scenario.genero,
        numero_filhos: scenario.numero_filhos,
        ativo: true,
        observacoes: `${REFORMA_OBS_MARKER} ${scenario.note} · urgência=${scenario.urgencia}`,
    }

    const { data: existing } = await supabase
        .from('funcionarios_escola')
        .select('id')
        .eq('numero_funcionario', numero)
        .maybeSingle()

    if (existing?.id) {
        const { error } = await supabase.from('funcionarios_escola').update(row).eq('id', existing.id)
        if (error) throw new Error(`update funcionario ${numero}: ${error.message}`)
        return { id: existing.id, numero, action: 'updated' }
    }

    const { data, error } = await supabase.from('funcionarios_escola').insert(row).select('id').single()
    if (error) throw new Error(`insert funcionario ${numero}: ${error.message}`)
    return { id: data.id, numero, action: 'inserted' }
}

async function upsertProfessor(supabase, escolaId, scenario, index) {
    const numero = `${REFORMA_NUMERO_PREFIX}PROF-${String(index + 1).padStart(2, '0')}`
    const email = seedEmail(`reforma.prof.${scenario.key}`)

    // Alguns ambientes exigem user_id; tentamos inserir sem login (NULL).
    const row = {
        escola_id: escolaId,
        nome_completo: scenario.nome,
        email,
        telefone: `+24492391${String(100 + index).padStart(4, '0')}`,
        numero_agente: numero,
        especialidade: 'Ensino Primário (seed reforma)',
        ativo: true,
        genero: scenario.genero,
        data_nascimento: scenario.data_nascimento,
        data_inicio_funcoes: scenario.data_inicio_servico,
        numero_filhos: scenario.numero_filhos,
        grau_academico: 'LICENCIATURA',
        categoria_docente: 'PROFESSOR_TITULAR',
    }

    const { data: existing } = await supabase
        .from('professores')
        .select('id')
        .eq('numero_agente', numero)
        .maybeSingle()

    if (existing?.id) {
        const { error } = await supabase.from('professores').update(row).eq('id', existing.id)
        if (error) throw new Error(`update professor ${numero}: ${error.message}`)
        return { id: existing.id, numero, action: 'updated' }
    }

    const { data, error } = await supabase.from('professores').insert(row).select('id').single()
    if (error) {
        // Se user_id for obrigatório, regista aviso e segue só com funcionarios_escola
        if (/user_id|null value|not-null/i.test(error.message)) {
            log('skip', `professor ${numero} omitido (user_id obrigatório): ${error.message}`)
            return null
        }
        throw new Error(`insert professor ${numero}: ${error.message}`)
    }
    return { id: data.id, numero, action: 'inserted' }
}

async function upsertPessoalMunicipal(supabase, direcaoId, scenario, index) {
    const numero = `${REFORMA_NUMERO_PREFIX}DM-${String(index + 1).padStart(2, '0')}`
    const email = seedEmail(`reforma.dm.${scenario.key}`)
    const row = {
        direcao_municipal_id: direcaoId,
        nome: scenario.nome,
        email,
        telefone: `+24492392${String(100 + index).padStart(4, '0')}`,
        numero_funcionario: numero,
        departamento: 'PLANEAMENTO_RH',
        cargo: scenario.cargo,
        ativo: true,
        data_nascimento: scenario.data_nascimento,
        data_admissao: scenario.data_inicio_servico,
        genero: scenario.genero,
        numero_filhos: scenario.numero_filhos,
    }

    const { data: existing } = await supabase
        .from('pessoal_direcao_municipal')
        .select('id')
        .eq('numero_funcionario', numero)
        .maybeSingle()

    if (existing?.id) {
        const { error } = await supabase
            .from('pessoal_direcao_municipal')
            .update(row)
            .eq('id', existing.id)
        if (error) throw new Error(`update pessoal DM ${numero}: ${error.message}`)
        return { id: existing.id, numero, action: 'updated' }
    }

    const { data, error } = await supabase
        .from('pessoal_direcao_municipal')
        .insert(row)
        .select('id')
        .single()
    if (error) throw new Error(`insert pessoal DM ${numero}: ${error.message}`)
    return { id: data.id, numero, action: 'inserted' }
}

async function upsertPessoalProvincial(supabase, direcaoId, scenario, index) {
    const numero = `${REFORMA_NUMERO_PREFIX}DP-${String(index + 1).padStart(2, '0')}`
    const email = seedEmail(`reforma.dp.${scenario.key}`)
    const row = {
        direcao_provincial_id: direcaoId,
        nome: scenario.nome,
        email,
        telefone: `+24492393${String(100 + index).padStart(4, '0')}`,
        numero_funcionario: numero,
        departamento: 'PLANEAMENTO_RH',
        cargo: scenario.cargo,
        ativo: true,
        data_nascimento: scenario.data_nascimento,
        data_admissao: scenario.data_inicio_servico,
        genero: scenario.genero,
        numero_filhos: scenario.numero_filhos,
    }

    const { data: existing } = await supabase
        .from('pessoal_direcao_provincial')
        .select('id')
        .eq('numero_funcionario', numero)
        .maybeSingle()

    if (existing?.id) {
        const { error } = await supabase
            .from('pessoal_direcao_provincial')
            .update(row)
            .eq('id', existing.id)
        if (error) throw new Error(`update pessoal DP ${numero}: ${error.message}`)
        return { id: existing.id, numero, action: 'updated' }
    }

    const { data, error } = await supabase
        .from('pessoal_direcao_provincial')
        .insert(row)
        .select('id')
        .single()
    if (error) throw new Error(`insert pessoal DP ${numero}: ${error.message}`)
    return { id: data.id, numero, action: 'inserted' }
}

export async function seedReformaPrevisao(opts = {}) {
    const force = Boolean(opts.force)
    const supabase = createServiceClient()
    const scenarios = buildScenarios()

    console.log('\n🌱 EduGest — Seed previsão de reforma\n')

    const escolas = await listSeedEscolas(supabase)
    const escolaPri = escolas.find((e) => e.codigo_escola === 'SEED-PRI-2026')
    if (!escolaPri) {
        throw new Error(
            'Escola SEED-PRI-2026 não encontrada. Execute primeiro: npm run seed:test',
        )
    }

    const dms = await listSeedDirecoesMunicipais(supabase)
    const dmBelas = dms.find((d) => d.numero_funcionario === 'SEED-DM-BELAS')
    const dps = await listSeedDirecoesProvinciais(supabase)
    const dpLuanda = dps.find((d) => d.numero_funcionario === 'SEED-DP-LUANDA')

    if (force) {
        log('force', 'A limpar seed-reforma anterior…')
        await cleanReformaSeed(supabase)
    }

    const naJanela = scenarios.filter((s) => s.urgencia !== 'fora')
    const resultados = []

    // Escola Primária: todos os cenários como funcionários escolares
    log('escola', `A criar ${scenarios.length} funcionários em ${escolaPri.nome}`)
    for (let i = 0; i < scenarios.length; i++) {
        const r = await upsertFuncionarioEscola(supabase, escolaPri.id, scenarios[i], i)
        resultados.push({ ambito: 'escola', ...scenarios[i], ...r })
        log('ok', `${r.action} ${r.numero} · ${scenarios[i].key} · ${scenarios[i].urgencia}`)
    }

    // 2 professores (elegível + próxima) para a consulta DM ver também DOCENTE
    const profScenarios = [scenarios[0], scenarios[2]]
    log('escola', `A tentar ${profScenarios.length} professores seed-reforma`)
    for (let i = 0; i < profScenarios.length; i++) {
        const r = await upsertProfessor(supabase, escolaPri.id, profScenarios[i], i)
        if (r) {
            resultados.push({ ambito: 'professor', ...profScenarios[i], ...r })
            log('ok', `${r.action} ${r.numero} · ${profScenarios[i].key}`)
        }
    }

    if (dmBelas) {
        // 2 no pessoal DM (urgente + mãe)
        const dmScenarios = [scenarios[1], scenarios[3]]
        log('dm', `A criar ${dmScenarios.length} no pessoal de ${dmBelas.nome || 'Belas'}`)
        for (let i = 0; i < dmScenarios.length; i++) {
            const r = await upsertPessoalMunicipal(supabase, dmBelas.id, dmScenarios[i], i)
            resultados.push({ ambito: 'municipal', ...dmScenarios[i], ...r })
            log('ok', `${r.action} ${r.numero} · ${dmScenarios[i].key}`)
        }
    } else {
        log('skip', 'DM Belas não encontrada — salte pessoal municipal')
    }

    if (dpLuanda) {
        // 2 no pessoal DP (próxima + contribuições)
        const dpScenarios = [scenarios[2], scenarios[4]]
        log('dp', `A criar ${dpScenarios.length} no pessoal de ${dpLuanda.nome || 'Luanda'}`)
        for (let i = 0; i < dpScenarios.length; i++) {
            const r = await upsertPessoalProvincial(supabase, dpLuanda.id, dpScenarios[i], i)
            resultados.push({ ambito: 'provincial', ...dpScenarios[i], ...r })
            log('ok', `${r.action} ${r.numero} · ${dpScenarios[i].key}`)
        }
    } else {
        log('skip', 'DP Luanda não encontrada — salte pessoal provincial')
    }

    const alertas = resultados.filter((r) => r.urgencia !== 'fora')
    console.log('\n✅ Seed reforma concluída')
    console.log(`   Registos: ${resultados.length} · Na janela de alerta: ${alertas.length}`)
    console.log('   Controlo fora da janela: SEED-REF-ESC-06 (Sofia Pereira)')
    console.log('\n   Testar com:')
    console.log('   · Escola:  admin.primaria@seed.edugest.test')
    console.log('   · DM:      dm.belas@seed.edugest.test')
    console.log('   · DP:      dp.luanda@seed.edugest.test')
    console.log('   Password:  SeedTest@2026!')
    console.log('   Menu:      Reformas\n')

    return {
        total: resultados.length,
        naJanelaEsperada: naJanela.length,
        resultados,
    }
}

export async function unseedReformaPrevisao(opts = {}) {
    const supabase = createServiceClient()
    console.log('\n🧹 EduGest — Limpeza seed previsão de reforma\n')
    const summary = await cleanReformaSeed(supabase, opts)
    console.log('✅ Seed-reforma removida.\n')
    return summary
}

const argv = process.argv.slice(2)
const isDirect =
    process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('seed-reforma-previsao.mjs')

if (isDirect) {
    const cleanOnly = argv.includes('--clean') || argv.includes('clean')
    const force = argv.includes('--force')
    const run = cleanOnly
        ? unseedReformaPrevisao()
        : seedReformaPrevisao({ force })
    run.catch((err) => {
        console.error('\n❌ Seed reforma falhou:', err.message || err)
        process.exit(1)
    })
}

export default seedReformaPrevisao
