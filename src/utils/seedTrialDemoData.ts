/**
 * Dados demo do período de teste: 5 turmas × 10 alunos, professores, funcionários, sem notas.
 * Idempotente: pode retomar após reload interrompido.
 */

import { supabase } from '../lib/supabaseClient'
import { applyMedCurriculumTemplates } from './applyMedCurriculumTemplates'
import {
    TRIAL_ALUNOS_POR_TURMA,
    TRIAL_PROFESSORES_SEED,
    TRIAL_TURMAS,
    readTrialConfig,
    type TrialConfig,
} from './trialMode'

const ANO_LECTIVO = String(new Date().getFullYear())

const FIRST_NAMES_M = [
    'João', 'Carlos', 'Pedro', 'Miguel', 'António', 'Francisco', 'Manuel', 'José', 'Paulo', 'André',
]
const FIRST_NAMES_F = [
    'Maria', 'Ana', 'Isabel', 'Catarina', 'Sofia', 'Beatriz', 'Helena', 'Carla', 'Laura', 'Marta',
]
const LAST_NAMES = [
    'Silva', 'Costa', 'Santos', 'Ferreira', 'Pereira', 'Oliveira', 'Rodrigues', 'Almeida', 'Monteiro', 'Mendes',
]

const TURMA_DEFS = [
    { nome: '1ª Classe A', classe: '1ª Classe', nivel_ensino: 'Ensino Primário', turno: 'manhã' },
    { nome: '2ª Classe A', classe: '2ª Classe', nivel_ensino: 'Ensino Primário', turno: 'manhã' },
    { nome: '3ª Classe A', classe: '3ª Classe', nivel_ensino: 'Ensino Primário', turno: 'tarde' },
    { nome: '4ª Classe A', classe: '4ª Classe', nivel_ensino: 'Ensino Primário', turno: 'manhã' },
    { nome: '5ª Classe A', classe: '5ª Classe', nivel_ensino: 'Ensino Primário', turno: 'tarde' },
] as const

const FUNCIONARIOS_DEFS = [
    {
        nome_completo: 'Ana Direção Demo',
        categoria: 'DIRECAO' as const,
        subcategoria: 'DIRECTOR_PEDAGOGICO',
        cargo: 'Director Pedagógico (demo)',
        departamento: 'Direção Pedagógica',
    },
    {
        nome_completo: 'Carlos Secretaria Demo',
        categoria: 'ADMINISTRATIVO' as const,
        subcategoria: 'TECNICO_SECRETARIA',
        cargo: 'Técnico de Secretaria (demo)',
        departamento: 'Secretaria',
    },
]

function personName(index: number, gender: 'M' | 'F') {
    const first =
        gender === 'M'
            ? FIRST_NAMES_M[index % FIRST_NAMES_M.length]
            : FIRST_NAMES_F[index % FIRST_NAMES_F.length]
    const last1 = LAST_NAMES[index % LAST_NAMES.length]
    const last2 = LAST_NAMES[(index * 3 + 1) % LAST_NAMES.length]
    return `${first} ${last1} ${last2}`
}

function trialEmail(escolaId: string, kind: string, index: number) {
    return `${kind}.${index}.${String(escolaId).replace(/-/g, '').slice(0, 10)}@trial.edugest.local`
}

async function markSeedComplete(
    escolaId: string,
    baseline: { alunos: number; professores: number; funcionarios: number }
) {
    const { data: escola, error } = await supabase
        .from('escolas')
        .select('configuracoes')
        .eq('id', escolaId)
        .single()
    if (error) throw error

    const cfg = { ...((escola?.configuracoes || {}) as Record<string, unknown>) }
    const prev = readTrialConfig(cfg) || ({} as TrialConfig)
    cfg.trial = {
        ...prev,
        seed_concluido: true,
        baseline,
        limites: {
            extra_alunos: 2,
            extra_professores: 1,
            extra_funcionarios: 2,
            alunos_com_notas: 5,
        },
    }
    cfg.trial_usado = true

    const { error: upErr } = await supabase
        .from('escolas')
        .update({ configuracoes: cfg })
        .eq('id', escolaId)
    if (upErr) throw upErr
}

async function ensureProfessores(escolaId: string, codigoEscola: string): Promise<{ id: string }[]> {
    const prefix = `TRIAL-${String(codigoEscola || 'ESC').slice(0, 8)}-P`
    const { data: existing } = await supabase
        .from('professores')
        .select('id, numero_agente, email')
        .eq('escola_id', escolaId)
        .eq('ativo', true)

    const byAgente = new Map((existing || []).map((p) => [String(p.numero_agente || ''), p.id]))
    const out: { id: string }[] = []

    for (let i = 0; i < TRIAL_PROFESSORES_SEED; i++) {
        const agente = `${prefix}${i + 1}`
        const found = byAgente.get(agente)
        if (found) {
            out.push({ id: found })
            continue
        }

        const gender: 'M' | 'F' = i % 2 === 0 ? 'M' : 'F'
        const { data: prof, error: pErr } = await supabase
            .from('professores')
            .insert({
                escola_id: escolaId,
                nome_completo: `Prof. ${personName(i + 10, gender)}`,
                numero_agente: agente,
                email: trialEmail(escolaId, 'prof', i + 1),
                telefone: `+2449${String(26010000 + i).padStart(8, '0')}`,
                especialidade: i < 4 ? 'Ensino Primário' : 'Matemática / Ciências',
                funcoes: ['Docente'],
                ativo: true,
                genero: gender,
                nacionalidade: 'Angolana',
            })
            .select('id')
            .single()

        if (pErr) {
            // Possível corrida / unique: tentar ler de novo
            const { data: again } = await supabase
                .from('professores')
                .select('id')
                .eq('escola_id', escolaId)
                .eq('numero_agente', agente)
                .maybeSingle()
            if (again?.id) {
                out.push({ id: again.id })
                continue
            }
            throw new Error(`professor: ${pErr.message}`)
        }
        out.push(prof)
    }

    return out
}

async function ensureFuncionarios(escolaId: string): Promise<number> {
    const { data: existing } = await supabase
        .from('funcionarios_escola')
        .select('id, email')
        .eq('escola_id', escolaId)
        .eq('ativo', true)

    const emails = new Set((existing || []).map((f) => String(f.email || '').toLowerCase()))
    let created = 0

    for (let i = 0; i < FUNCIONARIOS_DEFS.length; i++) {
        const def = FUNCIONARIOS_DEFS[i]
        const email = trialEmail(escolaId, 'func', i + 1)
        if (emails.has(email.toLowerCase())) continue

        const { error } = await supabase.from('funcionarios_escola').insert({
            escola_id: escolaId,
            nome_completo: def.nome_completo,
            email,
            telefone: `+2449${String(27010000 + i).padStart(8, '0')}`,
            numero_funcionario: `TRIAL-F${i + 1}`,
            categoria: def.categoria,
            subcategoria: def.subcategoria,
            cargo: def.cargo,
            departamento: def.departamento,
            data_admissao: `${ANO_LECTIVO}-01-15`,
            ativo: true,
        })
        if (error) {
            console.warn('seed funcionario:', error.message)
            continue
        }
        created += 1
    }

    const { count } = await supabase
        .from('funcionarios_escola')
        .select('id', { count: 'exact', head: true })
        .eq('escola_id', escolaId)
        .eq('ativo', true)

    return count || created
}

async function ensureTurmasEAlunos(
    escola: {
        id: string
        codigo_escola: string
        provincia?: string | null
        municipio?: string | null
        endereco?: string | null
    },
    professores: { id: string }[]
): Promise<{ turmas: number; alunos: number }> {
    const { data: turmasExist } = await supabase
        .from('turmas')
        .select('id, nome, codigo_turma')
        .eq('escola_id', escola.id)

    const byNome = new Map((turmasExist || []).map((t) => [String(t.nome), t]))
    const turmasCriadas: { id: string; classe: string; nome: string }[] = []

    for (let i = 0; i < TURMA_DEFS.length; i++) {
        const def = TURMA_DEFS[i]
        const existing = byNome.get(def.nome)
        if (existing) {
            turmasCriadas.push({ id: existing.id, classe: def.classe, nome: def.nome })
            continue
        }

        const responsible = professores[i % professores.length]
        const codigo = `${escola.codigo_escola}-TRIAL-${def.nome.replace(/\s+/g, '')}-${ANO_LECTIVO}`

        const { data: turma, error: tErr } = await supabase
            .from('turmas')
            .insert({
                escola_id: escola.id,
                professor_id: responsible.id,
                nome: def.nome,
                codigo_turma: codigo,
                ano_lectivo: ANO_LECTIVO,
                trimestre: 1,
                nivel_ensino: def.nivel_ensino,
                turno: def.turno,
                capacidade_maxima: 40,
                sala: i + 1,
            })
            .select('id')
            .single()

        if (tErr) {
            const { data: again } = await supabase
                .from('turmas')
                .select('id')
                .eq('escola_id', escola.id)
                .eq('nome', def.nome)
                .maybeSingle()
            if (again?.id) {
                turmasCriadas.push({ id: again.id, classe: def.classe, nome: def.nome })
                continue
            }
            throw new Error(`turma ${def.nome}: ${tErr.message}`)
        }

        const { error: aErr } = await supabase.rpc('apply_all_class_templates_to_turma', {
            p_turma_id: turma.id,
            p_classe: def.classe,
            p_professor_id: responsible.id,
        })
        if (aErr) {
            console.warn(`apply templates ${def.nome}:`, aErr.message)
        }

        turmasCriadas.push({ id: turma.id, classe: def.classe, nome: def.nome })
    }

    let alunoTotal = 0
    const provincia = escola.provincia || 'Luanda'
    const municipio = escola.municipio || 'Belas'
    const endereco = escola.endereco || 'Endereço demo período de teste'

    for (let tIdx = 0; tIdx < turmasCriadas.length; tIdx++) {
        const turma = turmasCriadas[tIdx]
        const def = TURMA_DEFS[tIdx]
        const { count: existingAlunos } = await supabase
            .from('alunos')
            .select('id', { count: 'exact', head: true })
            .eq('turma_id', turma.id)
            .eq('ativo', true)

        if ((existingAlunos || 0) >= TRIAL_ALUNOS_POR_TURMA) {
            alunoTotal += existingAlunos || 0
            continue
        }

        const rows = []
        for (let n = 0; n < TRIAL_ALUNOS_POR_TURMA; n++) {
            const globalIndex = tIdx * TRIAL_ALUNOS_POR_TURMA + n
            const gender: 'M' | 'F' = globalIndex % 2 === 0 ? 'F' : 'M'
            const year = 2014 + (globalIndex % 6)
            const month = String((globalIndex % 12) + 1).padStart(2, '0')
            const day = String((globalIndex % 27) + 1).padStart(2, '0')
                const escolaTag = String(escola.id).replace(/-/g, '').slice(0, 6).toUpperCase()
                rows.push({
                    turma_id: turma.id,
                    numero_processo: `${escolaTag}${tIdx + 1}${String(n + 1).padStart(2, '0')}`,
                    nome_completo: personName(globalIndex + 50, gender),
                genero: gender,
                data_nascimento: `${year}-${month}-${day}`,
                nacionalidade: 'Angolana',
                naturalidade: municipio,
                tipo_documento: 'BI',
                numero_documento: `TRIAL${String(escola.id).replace(/-/g, '').slice(0, 4)}${String(globalIndex).padStart(4, '0')}LA`,
                nome_pai: `Sr. ${personName(globalIndex + 300, 'M')}`,
                nome_mae: `Sra. ${personName(globalIndex + 400, 'F')}`,
                nome_encarregado: personName(globalIndex + 200, gender === 'F' ? 'M' : 'F'),
                parentesco_encarregado: gender === 'F' ? 'Pai' : 'Mãe',
                telefone_encarregado: `+2449${String(25000000 + globalIndex).padStart(8, '0')}`,
                endereco,
                provincia,
                municipio,
                bairro: 'Demo Teste',
                ano_ingresso: Number(ANO_LECTIVO),
                classe_anterior: def.classe,
                observacoes_academicas: 'Aluno demo do período de teste — sem notas lançadas.',
                frequencia_anual: 85,
                ativo: true,
            })
        }

        // Se já existem alguns alunos, só completar o em falta
        const start = existingAlunos || 0
        const toInsert = rows.slice(start)
        if (toInsert.length) {
            const { error: alErr } = await supabase.from('alunos').insert(toInsert)
            if (alErr) throw new Error(`alunos ${def.nome}: ${alErr.message}`)
        }
        alunoTotal += start + toInsert.length
    }

    return { turmas: turmasCriadas.length, alunos: alunoTotal }
}

/**
 * Semear dados de demonstração para o período de teste.
 * Idempotente: se seed_concluido ou já existirem turmas trial, completa o que faltar.
 */
export async function seedTrialDemoData(escolaId: string): Promise<{
    ok: boolean
    skipped?: boolean
    message: string
}> {
    if (!escolaId) {
        return { ok: false, message: 'Escola inválida' }
    }

    const { data: escola, error: eErr } = await supabase
        .from('escolas')
        .select('id, nome, codigo_escola, provincia, municipio, endereco, configuracoes')
        .eq('id', escolaId)
        .single()

    if (eErr || !escola) {
        return { ok: false, message: eErr?.message || 'Escola não encontrada' }
    }

    const expectedAlunos = TRIAL_TURMAS * TRIAL_ALUNOS_POR_TURMA
    const trial = readTrialConfig(escola.configuracoes as Record<string, unknown>)

    // Só saltar se o seed estiver realmente completo (turmas + alunos + professores)
    if (trial?.seed_concluido) {
        const { count: turmaCount } = await supabase
            .from('turmas')
            .select('id', { count: 'exact', head: true })
            .eq('escola_id', escolaId)
        const { data: turmaRows } = await supabase.from('turmas').select('id').eq('escola_id', escolaId)
        const turmaIds = (turmaRows || []).map((t) => t.id)
        let alunoCount = 0
        if (turmaIds.length) {
            const { count } = await supabase
                .from('alunos')
                .select('id', { count: 'exact', head: true })
                .in('turma_id', turmaIds)
                .eq('ativo', true)
            alunoCount = count || 0
        }
        const { count: profCount } = await supabase
            .from('professores')
            .select('id', { count: 'exact', head: true })
            .eq('escola_id', escolaId)
            .eq('ativo', true)
        const { count: funcCount } = await supabase
            .from('funcionarios_escola')
            .select('id', { count: 'exact', head: true })
            .eq('escola_id', escolaId)
            .eq('ativo', true)

        if (
            (turmaCount || 0) >= TRIAL_TURMAS &&
            alunoCount >= expectedAlunos &&
            (profCount || 0) >= TRIAL_PROFESSORES_SEED &&
            (funcCount || 0) >= 1
        ) {
            return { ok: true, skipped: true, message: 'Dados de teste já existem' }
        }
        // seed_concluido mas incompleto → completar abaixo
    }

    try {
        try {
            await applyMedCurriculumTemplates({
                supabase,
                escolaId,
                tipoEscola: 'primario',
                natureza: 'publica',
                mode: 'fill_missing',
            })
        } catch (tplErr) {
            console.warn('seedTrialDemoData templates:', tplErr)
        }

        const professores = await ensureProfessores(escolaId, escola.codigo_escola)
        const funcionarios = await ensureFuncionarios(escolaId)
        const { turmas, alunos } = await ensureTurmasEAlunos(escola, professores)

        if (turmas < TRIAL_TURMAS || alunos < expectedAlunos) {
            return {
                ok: false,
                message: `Seed incompleto: ${turmas} turmas, ${alunos} alunos (esperado ${TRIAL_TURMAS}×${TRIAL_ALUNOS_POR_TURMA})`,
            }
        }

        await markSeedComplete(escolaId, {
            alunos,
            professores: professores.length,
            funcionarios,
        })

        return {
            ok: true,
            message: `Dados de teste criados: ${turmas} turmas, ${alunos} alunos, ${professores.length} professores, ${funcionarios} funcionários (sem notas).`,
        }
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Falha ao criar dados de teste'
        console.error('seedTrialDemoData:', err)
        return { ok: false, message }
    }
}
