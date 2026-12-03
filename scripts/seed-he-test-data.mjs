#!/usr/bin/env node
/**
 * Seed IES + CFP — EduGest Angola
 *
 * Cria instituições de Ensino Superior e Formação Profissional com:
 * admin, docentes/formadores, turmas, UC/módulos, estudantes, notas finais,
 * cursos/pacotes HE — sem alterar a seed MED existente.
 *
 * Uso:
 *   npm run seed:he
 *   npm run seed:he -- --force
 *   npm run seed:he:clean
 */
import {
    ANO_LECTIVO,
    SEED_MARKER,
    createAuthUser,
    createServiceClient,
    log,
    sleep,
    withRetry,
} from './seed/_shared.mjs'
import {
    HE_COMPONENTES,
    HE_INSTITUICOES,
    HE_STUDENTS_PER_TURMA,
    buildHeAdminPlan,
    buildHeStudent,
    buildHeTeacherPlan,
    heFinalNota,
} from './seed/he-catalog.mjs'

const force = process.argv.includes('--force')
const cleanOnly = process.argv.includes('--clean')

const HE_CODIGOS = HE_INSTITUICOES.map((i) => i.codigo_escola)

async function listHeEscolas(supabase) {
    return withRetry('listHeEscolas', async () => {
        const { data, error } = await supabase
            .from('escolas')
            .select('id, nome, codigo_escola, email, user_id, configuracoes')
            .in('codigo_escola', HE_CODIGOS)
        if (error) throw new Error(error.message)
        return data || []
    })
}

async function listHeAuthEmails() {
    const emails = []
    for (const inst of HE_INSTITUICOES) {
        emails.push(`${inst.adminLocal}@seed.edugest.test`)
        for (let i = 1; i <= inst.teacherSpecialties.length; i++) {
            emails.push(`${inst.teacherPrefix}.${i}@seed.edugest.test`)
        }
    }
    return emails
}

async function cleanHeSeed(supabase, { silent = false } = {}) {
    const say = silent ? () => {} : log
    console.log('\n🧹 EduGest — Limpeza seed IES/CFP\n')

    const escolas = await listHeEscolas(supabase)
    say('escolas', `${escolas.length} instituição(ões) HE encontradas`)

    for (const escola of escolas) {
        const { error } = await supabase.from('escolas').delete().eq('id', escola.id)
        if (error) throw new Error(`Apagar ${escola.codigo_escola}: ${error.message}`)
        say('delete', `Apagada ${escola.codigo_escola} · ${escola.nome}`)
    }

    const wanted = new Set((await listHeAuthEmails()).map((e) => e.toLowerCase()))
    const { listSeedAuthUsers } = await import('./seed/_shared.mjs')
    const users = await listSeedAuthUsers(supabase)
    let deletedUsers = 0
    for (const user of users) {
        const email = (user.email || '').toLowerCase()
        if (!wanted.has(email)) continue
        const { error } = await supabase.auth.admin.deleteUser(user.id)
        if (error) console.warn(`! auth ${email}: ${error.message}`)
        else {
            deletedUsers += 1
            await sleep(60)
        }
    }

    console.log(`\n✅ Limpeza HE concluída · instituições ${escolas.length} · users ${deletedUsers}\n`)
    return { escolas: escolas.length, users: deletedUsers }
}

async function createLicense(supabase, escolaId) {
    const start = new Date()
    const end = new Date(start)
    end.setFullYear(end.getFullYear() + 1)
    const { error } = await supabase.from('licencas').insert({
        escola_id: escolaId,
        tipo_instituicao: 'ESCOLA',
        instituicao_id: escolaId,
        plano: 'anual',
        data_inicio: start.toISOString().slice(0, 10),
        data_fim: end.toISOString().slice(0, 10),
        estado: 'ativa',
        valor: 72000,
        data_ultimo_pagamento: start.toISOString(),
    })
    if (error) throw new Error(`licencas: ${error.message}`)
}

async function seedHeInstitution(supabase, inst) {
    log(inst.key, `=== ${inst.nome} (${inst.tipo_instituicao}) ===`)

    const admin = buildHeAdminPlan(inst)
    const adminUser = await withRetry(`auth(${admin.email})`, () =>
        createAuthUser(supabase, {
            email: admin.email,
            password: admin.password,
            fullName: admin.nome,
            role: 'ESCOLA',
        })
    )
    log(inst.key, `Admin: ${admin.email}`)

    const escola = await withRetry(`escolas(${inst.codigo_escola})`, async () => {
        const { data, error } = await supabase
            .from('escolas')
            .insert({
                nome: inst.nome,
                codigo_escola: inst.codigo_escola,
                provincia: inst.provincia,
                municipio: inst.municipio,
                endereco: inst.endereco,
                telefone: inst.telefone,
                email: admin.email,
                user_id: adminUser.id,
                ativo: true,
                bloqueado: false,
                configuracoes: {
                    seed: true,
                    seed_marker: SEED_MARKER,
                    seed_kind: 'he',
                    perfil_configurado: true,
                    data_configuracao: new Date().toISOString(),
                    tipo_instituicao: inst.tipo_instituicao,
                    natureza: 'privada',
                },
            })
            .select('id, codigo_escola, nome')
            .single()
        if (error) throw new Error(error.message)
        return data
    })
    log(inst.key, `Instituição criada: ${escola.codigo_escola}`)

    await withRetry(`licencas(${inst.codigo_escola})`, () => createLicense(supabase, escola.id))

    // Catálogo normativo AC/EX/NF (mesma fonte que he_publicar_pacote)
    await withRetry(`he_catalogo(${inst.codigo_escola})`, async () => {
        const { error } = await supabase.rpc('ensure_he_componentes_catalogo', {
            p_escola_id: escola.id,
        })
        if (error) throw new Error(error.message)
    })
    const { data: catalogRows, error: catErr } = await supabase
        .from('he_componentes_catalogo')
        .select('*')
        .eq('escola_id', escola.id)
        .eq('ativo', true)
        .order('ordem', { ascending: true })
    if (catErr) throw new Error(catErr.message)
    const componentesCatalog =
        catalogRows?.length > 0
            ? catalogRows.map((c) => ({
                  nome: c.nome,
                  codigo_componente: c.codigo_componente,
                  peso_percentual: Number(c.peso_percentual),
                  ordem: c.ordem,
                  is_calculated: c.is_calculated === true,
                  formula_expression: c.formula_expression,
                  tipo_calculo: c.tipo_calculo || 'trimestral',
              }))
            : HE_COMPONENTES
    log(inst.key, `Catálogo avaliação: ${componentesCatalog.length} componentes`)

    // Unidade orgânica + cursos HE
    const uo = await withRetry(`he_uo(${inst.unidade.codigo})`, async () => {
        const { data, error } = await supabase
            .from('he_unidades_organicas')
            .insert({
                escola_id: escola.id,
                nome: inst.unidade.nome,
                codigo: inst.unidade.codigo,
                tipo: inst.unidade.tipo,
                ativo: true,
            })
            .select('id')
            .single()
        if (error) throw new Error(error.message)
        return data
    })

    const teachersPlan = buildHeTeacherPlan(inst)
    const teachers = []
    for (const t of teachersPlan) {
        const user = await withRetry(`auth(${t.email})`, () =>
            createAuthUser(supabase, {
                email: t.email,
                password: t.password,
                fullName: t.nome_completo,
                role: 'PROFESSOR',
            })
        )
        await sleep(150)
        const professor = await withRetry(`professores(${t.email})`, async () => {
            const { data, error } = await supabase
                .from('professores')
                .insert({
                    escola_id: escola.id,
                    user_id: user.id,
                    nome_completo: t.nome_completo,
                    email: t.email,
                    telefone: t.telefone,
                    numero_agente: t.numero_agente,
                    especialidade: t.especialidade,
                    funcoes: [inst.tipo_instituicao === 'CFP' ? 'Formador' : 'Docente'],
                    ativo: true,
                    genero: t.genero,
                    data_nascimento: t.data_nascimento,
                    nacionalidade: t.nacionalidade,
                    estado_civil: t.estado_civil,
                    categoria_docente: t.categoria_docente,
                    grau_academico: t.grau_academico,
                    area_formacao: t.area_formacao,
                    categoria_laboral: t.categoria_laboral,
                    data_inicio_funcoes: t.data_inicio_funcoes,
                    provincia_residencia: t.provincia_residencia,
                    municipio_residencia: t.municipio_residencia,
                    bairro_residencia: t.bairro_residencia,
                    endereco_completo: t.endereco_completo,
                    nome_pai: 'Pai Seed HE',
                    nome_mae: 'Mãe Seed HE',
                    numero_bi: `${t.numero_agente.replace(/[^A-Z0-9]/gi, '')}BI`,
                    naturalidade: inst.municipio,
                })
                .select('id, email, nome_completo')
                .single()
            if (error) throw new Error(error.message)
            return data
        })
        teachers.push(professor)
    }
    log(inst.key, `${inst.tipo_instituicao === 'CFP' ? 'Formadores' : 'Docentes'}: ${teachers.length}`)

    let studentTotal = 0
    let notasFinaisTotal = 0
    // Prefixo distinto da seed MED (1/2/3) e de processos reais (ex. 9xxxx)
    const schoolPrefix = inst.key === 'ies' ? 'HEI' : 'HEC'

    for (let tIdx = 0; tIdx < inst.turmas.length; tIdx++) {
        const turmaDef = inst.turmas[tIdx]
        const responsible = teachers[turmaDef.teacherIndex % teachers.length]
        const codigoTurma = `${inst.codigo_escola}-T${tIdx + 1}-${ANO_LECTIVO}`

        const turma = await withRetry(`turma(${turmaDef.nome})`, async () => {
            const { data, error } = await supabase
                .from('turmas')
                .insert({
                    escola_id: escola.id,
                    professor_id: responsible.id,
                    nome: turmaDef.nome,
                    codigo_turma: codigoTurma,
                    ano_lectivo: ANO_LECTIVO,
                    trimestre: 1,
                    nivel_ensino: turmaDef.nivel_ensino,
                    turno: turmaDef.turno,
                    capacidade_maxima: 40,
                    sala: tIdx + 1,
                })
                .select('id, nome')
                .single()
            if (error) throw new Error(error.message)
            return data
        })

        // Curso HE
        const curso = await withRetry(`he_cursos(${turmaDef.cursoCodigo})`, async () => {
            const { data, error } = await supabase
                .from('he_cursos')
                .insert({
                    escola_id: escola.id,
                    unidade_organica_id: uo.id,
                    nome: turmaDef.curso,
                    codigo: turmaDef.cursoCodigo,
                    regime: inst.tipo_instituicao,
                    ciclo: turmaDef.ciclo,
                    duracao_meses: inst.tipo_instituicao === 'IES' ? 48 : 6,
                    ativo: true,
                })
                .select('id')
                .single()
            if (error) throw new Error(error.message)
            return data
        })

        // Pacote período 1 (publicado) ligado à turma
        const pacote = await withRetry(`he_pacotes(${turmaDef.cursoCodigo})`, async () => {
            const { data, error } = await supabase
                .from('he_pacotes')
                .insert({
                    escola_id: escola.id,
                    curso_id: curso.id,
                    ano_lectivo: ANO_LECTIVO,
                    periodo: 1,
                    nome: `${turmaDef.curso} · ${inst.tipo_instituicao === 'IES' ? '1.º Semestre' : 'Fase 1'}`,
                    estado: 'PUBLICADO',
                    turma_id: turma.id,
                })
                .select('id')
                .single()
            if (error) throw new Error(error.message)
            return data
        })

        // Disciplinas (UC / módulos) + componentes + itens do pacote
        const discIds = []
        for (const uc of turmaDef.ucs) {
            const prof = teachers[(turmaDef.teacherIndex + uc.ordem) % teachers.length]
            const disc = await withRetry(`disciplinas(${uc.codigo})`, async () => {
                const { data, error } = await supabase
                    .from('disciplinas')
                    .insert({
                        turma_id: turma.id,
                        professor_id: prof.id,
                        nome: uc.nome,
                        codigo_disciplina: uc.codigo,
                        carga_horaria: uc.carga,
                        ordem: uc.ordem,
                    })
                    .select('id')
                    .single()
                if (error) throw new Error(error.message)
                return data
            })
            discIds.push({ ...uc, id: disc.id, professor_id: prof.id })

            const compRows = []
            for (const periodo of inst.periodos) {
                for (const c of componentesCatalog) {
                    compRows.push({
                        disciplina_id: disc.id,
                        turma_id: turma.id,
                        nome: c.nome,
                        codigo_componente: c.codigo_componente,
                        peso_percentual: c.peso_percentual,
                        escala_minima: 0,
                        escala_maxima: 20,
                        obrigatorio: true,
                        ordem: c.ordem,
                        trimestre: periodo,
                        is_calculated: c.is_calculated === true,
                        formula_expression: c.is_calculated ? c.formula_expression : null,
                        depends_on_components: [],
                        tipo_calculo: c.tipo_calculo || 'trimestral',
                        descricao: `${c.codigo_componente} · ${inst.tipo_instituicao === 'IES' ? 'Semestre' : 'Fase'} ${periodo}`,
                    })
                }
            }
            await withRetry(`componentes(${uc.codigo})`, async () => {
                const { error } = await supabase.from('componentes_avaliacao').insert(compRows)
                if (error) throw new Error(error.message)
            })

            await withRetry(`he_pacote_itens(${uc.codigo})`, async () => {
                const { error } = await supabase.from('he_pacote_itens').insert({
                    pacote_id: pacote.id,
                    codigo_uc: uc.codigo,
                    nome: uc.nome,
                    ordem: uc.ordem,
                    carga_horaria: uc.carga,
                    professor_id: prof.id,
                    disciplina_id: disc.id,
                })
                if (error) throw new Error(error.message)
            })

            await withRetry(`turma_professores(${uc.codigo})`, async () => {
                const { error } = await supabase.from('turma_professores').upsert(
                    {
                        turma_id: turma.id,
                        professor_id: prof.id,
                        disciplina_id: disc.id,
                    },
                    { onConflict: 'turma_id,professor_id,disciplina_id' }
                )
                if (error) throw new Error(error.message)
            })
            await sleep(80)
        }

        // Estudantes
        const alunosRows = []
        const baseIndex = inst.key === 'ies' ? 8000 : 9000
        for (let n = 0; n < HE_STUDENTS_PER_TURMA; n++) {
            const globalIndex = baseIndex + tIdx * HE_STUDENTS_PER_TURMA + n
            const numero = `${schoolPrefix}-${ANO_LECTIVO}-${tIdx + 1}${String(n).padStart(3, '0')}`
            alunosRows.push({
                turma_id: turma.id,
                numero_processo: numero,
                ...buildHeStudent(inst, turmaDef, globalIndex),
            })
        }
        await withRetry(`alunos(${turma.nome})`, async () => {
            const { error } = await supabase.from('alunos').insert(alunosRows)
            if (error) throw new Error(error.message)
        })
        studentTotal += alunosRows.length

        const { data: alunosDb, error: alListErr } = await supabase
            .from('alunos')
            .select('id, numero_processo')
            .eq('turma_id', turma.id)
            .order('numero_processo')
        if (alListErr) throw new Error(alListErr.message)

        // Componentes por disciplina (para lançar notas AC/EX)
        const { data: comps } = await supabase
            .from('componentes_avaliacao')
            .select('id, disciplina_id, codigo_componente, trimestre, is_calculated')
            .eq('turma_id', turma.id)

        const notasRows = []
        const finaisRows = []
        for (let aIdx = 0; aIdx < (alunosDb || []).length; aIdx++) {
            const aluno = alunosDb[aIdx]
            const studentIndex = baseIndex + tIdx * HE_STUDENTS_PER_TURMA + aIdx
            for (const uc of discIds) {
                for (const periodo of inst.periodos) {
                    const grades = heFinalNota(studentIndex, uc.ordem, periodo)
                    const compsPeriodo = (comps || []).filter(
                        (c) =>
                            c.disciplina_id === uc.id &&
                            Number(c.trimestre) === periodo &&
                            !c.is_calculated
                    )
                    for (const comp of compsPeriodo) {
                        const valor =
                            String(comp.codigo_componente).toUpperCase() === 'AC'
                                ? grades.ac
                                : grades.ex
                        notasRows.push({
                            aluno_id: aluno.id,
                            componente_id: comp.id,
                            turma_id: turma.id,
                            trimestre: periodo,
                            valor,
                            observacao: null,
                            lancado_por: responsible.id,
                        })
                    }
                    finaisRows.push({
                        aluno_id: aluno.id,
                        turma_id: turma.id,
                        disciplina_id: uc.id,
                        trimestre: periodo,
                        nota_final: grades.nf,
                        classificacao: grades.classificacao,
                        data_calculo: new Date().toISOString(),
                    })
                }
            }
        }

        for (let i = 0; i < notasRows.length; i += 80) {
            const slice = notasRows.slice(i, i + 80)
            await withRetry(`notas(${turma.nome}/${i})`, async () => {
                const { error } = await supabase.from('notas').upsert(slice, {
                    onConflict: 'aluno_id,componente_id,trimestre',
                    ignoreDuplicates: false,
                })
                if (error) {
                    // fallback insert
                    const { error: iErr } = await supabase.from('notas').insert(slice)
                    if (iErr) throw new Error(iErr.message)
                }
            })
            await sleep(40)
        }

        for (let i = 0; i < finaisRows.length; i += 80) {
            const slice = finaisRows.slice(i, i + 80)
            await withRetry(`notas_finais(${turma.nome}/${i})`, async () => {
                const { error } = await supabase.from('notas_finais').upsert(slice, {
                    onConflict: 'aluno_id,turma_id,disciplina_id,trimestre',
                    ignoreDuplicates: false,
                })
                if (error) {
                    const { error: iErr } = await supabase.from('notas_finais').insert(slice)
                    if (iErr) throw new Error(iErr.message)
                }
            })
            await sleep(40)
        }
        notasFinaisTotal += finaisRows.length

        log(
            inst.key,
            `Turma ${turma.nome}: ${HE_STUDENTS_PER_TURMA} estudantes · ${turmaDef.ucs.length} UC/módulos · pacote publicado`
        )
    }

    return {
        codigo: escola.codigo_escola,
        nome: escola.nome,
        tipo: inst.tipo_instituicao,
        admin: admin.email,
        teachers: teachers.length,
        students: studentTotal,
        notasFinais: notasFinaisTotal,
        turmas: inst.turmas.length,
    }
}

async function main() {
    const supabase = createServiceClient()

    if (cleanOnly) {
        await cleanHeSeed(supabase)
        return
    }

    console.log('\n🌱 EduGest — Seed IES / CFP\n')

    const existing = await listHeEscolas(supabase)
    if (existing.length) {
        if (!force) {
            console.error('Já existe seed HE:')
            for (const e of existing) console.error(`  - ${e.codigo_escola} · ${e.nome}`)
            console.error('\nExecute: npm run seed:he -- --force')
            console.error('Ou limpe:  npm run seed:he:clean\n')
            process.exit(1)
        }
        await cleanHeSeed(supabase)
    }

    const summaries = []
    for (const inst of HE_INSTITUICOES) {
        summaries.push(await seedHeInstitution(supabase, inst))
    }

    console.log('\n✅ Seed HE concluída\n')
    for (const s of summaries) {
        console.log(`  ${s.codigo} (${s.tipo})`)
        console.log(`    Admin: ${s.admin}`)
        console.log(
            `    ${s.teachers} docentes/formadores · ${s.turmas} turmas · ${s.students} estudantes · ${s.notasFinais} notas finais`
        )
    }
    console.log('\nPassword comum: SeedTest@2026!')
    console.log('Documentação: docs/SEED_HE_TEST_CREDENTIALS.md\n')
}

const isDirectRun =
    process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('seed-he-test-data.mjs')

if (isDirectRun) {
    main().catch((err) => {
        console.error('\n❌ Seed HE falhou:', err?.message || err)
        process.exit(1)
    })
}

export { cleanHeSeed, main as seedHe }
