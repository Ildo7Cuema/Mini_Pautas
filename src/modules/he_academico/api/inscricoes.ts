import { supabase } from '../../../lib/supabaseClient'
import type { HeCurso } from '../types'

export interface HeMatriculaCurso {
    id: string
    escola_id: string
    curso_id: string
    aluno_id: string
    ano_ingresso: string
    estado: 'ACTIVA' | 'CONCLUIDA' | 'CANCELADA' | 'SUSPENSA'
    created_at: string
    he_cursos?: Pick<HeCurso, 'id' | 'nome' | 'codigo' | 'regime'> | null
    alunos?: { id: string; nome_completo: string; numero_processo: string } | null
}

export interface HeInscricaoPacote {
    id: string
    escola_id: string
    matricula_curso_id: string
    pacote_id: string
    estado: 'ACTIVA' | 'ANULADA'
    inscrito_em: string
    he_pacotes?: { id: string; nome: string; ano_lectivo: string; periodo: number; estado: string } | null
}

export async function listAlunosDaEscola(
    escolaId: string
): Promise<Array<{ id: string; nome_completo: string; numero_processo: string }>> {
    const { data: turmas, error: turmasError } = await supabase
        .from('turmas')
        .select('id')
        .eq('escola_id', escolaId)
    if (turmasError) throw turmasError
    const turmaIds = (turmas || []).map((t) => t.id)
    if (turmaIds.length === 0) return []

    const { data, error } = await supabase
        .from('alunos')
        .select('id, nome_completo, numero_processo')
        .in('turma_id', turmaIds)
        .eq('ativo', true)
        .order('nome_completo')
    if (error) throw error
    return (data || []) as Array<{ id: string; nome_completo: string; numero_processo: string }>
}

export async function listMatriculasCurso(escolaId: string, cursoId?: string): Promise<HeMatriculaCurso[]> {
    let q = supabase
        .from('he_matriculas_curso')
        .select('*, he_cursos(id, nome, codigo, regime), alunos(id, nome_completo, numero_processo)')
        .eq('escola_id', escolaId)
        .eq('estado', 'ACTIVA')
        .order('created_at', { ascending: false })
    if (cursoId) q = q.eq('curso_id', cursoId)
    const { data, error } = await q
    if (error) throw error
    return (data || []) as HeMatriculaCurso[]
}

export async function createMatriculaCurso(input: {
    escola_id: string
    curso_id: string
    aluno_id: string
    ano_ingresso: string
}): Promise<HeMatriculaCurso> {
    const { data, error } = await supabase
        .from('he_matriculas_curso')
        .insert({
            escola_id: input.escola_id,
            curso_id: input.curso_id,
            aluno_id: input.aluno_id,
            ano_ingresso: input.ano_ingresso.trim(),
            estado: 'ACTIVA',
        })
        .select('*, he_cursos(id, nome, codigo, regime), alunos(id, nome_completo, numero_processo)')
        .single()
    if (error) throw error
    return data as HeMatriculaCurso
}

export async function listInscricoesPacote(matriculaCursoId: string): Promise<HeInscricaoPacote[]> {
    const { data, error } = await supabase
        .from('he_inscricoes_pacote')
        .select('*, he_pacotes(id, nome, ano_lectivo, periodo, estado)')
        .eq('matricula_curso_id', matriculaCursoId)
        .eq('estado', 'ACTIVA')
        .order('inscrito_em', { ascending: false })
    if (error) throw error
    return (data || []) as HeInscricaoPacote[]
}

export interface HeInscricaoPacoteComAluno extends HeInscricaoPacote {
    he_matriculas_curso?: {
        id: string
        aluno_id: string
        curso_id: string
        alunos?: { id: string; nome_completo: string; numero_processo: string } | null
    } | null
}

/** Inscrições activas de um pacote (com dados do estudante). */
export async function listInscricoesPorPacote(
    pacoteId: string
): Promise<HeInscricaoPacoteComAluno[]> {
    const { data, error } = await supabase
        .from('he_inscricoes_pacote')
        .select(
            '*, he_pacotes(id, nome, ano_lectivo, periodo, estado), he_matriculas_curso(id, aluno_id, curso_id, alunos(id, nome_completo, numero_processo))'
        )
        .eq('pacote_id', pacoteId)
        .eq('estado', 'ACTIVA')
        .order('inscrito_em', { ascending: false })
    if (error) throw error
    return (data || []) as HeInscricaoPacoteComAluno[]
}

/** Garante matrícula activa no curso e inscreve no pacote. */
export async function matricularEInscreverPacote(input: {
    escola_id: string
    curso_id: string
    aluno_id: string
    ano_ingresso: string
    pacote_id: string
}): Promise<{ ok: boolean; inscricao_id: string; itens: number; matricula_id: string }> {
    const existentes = await listMatriculasCurso(input.escola_id, input.curso_id)
    let matricula = existentes.find((m) => m.aluno_id === input.aluno_id) || null
    if (!matricula) {
        matricula = await createMatriculaCurso({
            escola_id: input.escola_id,
            curso_id: input.curso_id,
            aluno_id: input.aluno_id,
            ano_ingresso: input.ano_ingresso,
        })
    }
    const result = await inscreverPacote(matricula.id, input.pacote_id)
    return { ...result, matricula_id: matricula.id }
}

export async function inscreverPacote(
    matriculaCursoId: string,
    pacoteId: string
): Promise<{ ok: boolean; inscricao_id: string; itens: number }> {
    const { data, error } = await supabase.rpc('he_inscrever_pacote', {
        p_matricula_curso_id: matriculaCursoId,
        p_pacote_id: pacoteId,
    })
    if (error) throw error
    return data as { ok: boolean; inscricao_id: string; itens: number }
}

export async function anularInscricaoPacote(inscricaoId: string): Promise<void> {
    const { error } = await supabase
        .from('he_inscricoes_pacote')
        .update({ estado: 'ANULADA' })
        .eq('id', inscricaoId)
        .eq('estado', 'ACTIVA')
    if (error) throw error
}

export async function cancelarMatriculaCurso(matriculaId: string): Promise<void> {
    const { error } = await supabase
        .from('he_matriculas_curso')
        .update({ estado: 'CANCELADA' })
        .eq('id', matriculaId)
        .eq('estado', 'ACTIVA')
    if (error) throw error
}
