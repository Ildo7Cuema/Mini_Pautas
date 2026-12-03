import { supabase } from '../../../lib/supabaseClient'

export type HeTrabalhoTipo = 'TFC' | 'DISSERTACAO' | 'TESE'
export type HeTrabalhoEstado =
    | 'RASCUNHO'
    | 'TEMA_SUBMETIDO'
    | 'ORIENTADOR_ACEITE'
    | 'EM_REDACAO'
    | 'ENTREGUE'
    | 'PRE_DEFESA'
    | 'DEVOLVIDO'
    | 'APTA_DEFESA'
    | 'DEFENDIDO'
    | 'APROVADO'
    | 'REPROVADO'

export interface HeTrabalhoFinal {
    id: string
    escola_id: string
    curso_id: string
    aluno_id: string
    matricula_curso_id: string
    tipo: HeTrabalhoTipo
    titulo?: string | null
    estado: HeTrabalhoEstado
    orientador_professor_id?: string | null
    parecer_orientador?: boolean | null
    taxa_paga: boolean
    nota_escrito?: number | null
    nota_defesa?: number | null
    nota_final?: number | null
    created_at: string
    updated_at: string
    he_cursos?: { id: string; nome: string; codigo: string } | null
    alunos?: { id: string; nome_completo: string; numero_processo: string } | null
    professores?: { id: string; nome_completo: string } | null
}

export interface HeTrabalhoEvento {
    id: string
    trabalho_id: string
    de_estado?: string | null
    para_estado: string
    nota?: string | null
    created_at: string
}

export const HE_TRABALHO_ESTADO_LABELS: Record<HeTrabalhoEstado, string> = {
    RASCUNHO: 'Rascunho',
    TEMA_SUBMETIDO: 'Tema submetido',
    ORIENTADOR_ACEITE: 'Orientador aceite',
    EM_REDACAO: 'Em redacção',
    ENTREGUE: 'Entregue',
    PRE_DEFESA: 'Pré-defesa',
    DEVOLVIDO: 'Devolvido',
    APTA_DEFESA: 'Apta para defesa',
    DEFENDIDO: 'Defendida',
    APROVADO: 'Aprovado',
    REPROVADO: 'Reprovado',
}

/** Transições permitidas na UI (MVP). */
export const HE_TRANSICOES: Partial<Record<HeTrabalhoEstado, HeTrabalhoEstado[]>> = {
    RASCUNHO: ['TEMA_SUBMETIDO'],
    TEMA_SUBMETIDO: ['ORIENTADOR_ACEITE'],
    ORIENTADOR_ACEITE: ['EM_REDACAO'],
    EM_REDACAO: ['ENTREGUE'],
    ENTREGUE: ['PRE_DEFESA'],
    PRE_DEFESA: ['APTA_DEFESA', 'DEVOLVIDO'],
    DEVOLVIDO: ['EM_REDACAO'],
    APTA_DEFESA: ['DEFENDIDO'],
    DEFENDIDO: ['APROVADO', 'REPROVADO'],
}

export async function listTrabalhosFinais(escolaId: string): Promise<HeTrabalhoFinal[]> {
    const { data, error } = await supabase
        .from('he_trabalhos_finais')
        .select(
            '*, he_cursos(id, nome, codigo), alunos(id, nome_completo, numero_processo), professores:orientador_professor_id(id, nome_completo)'
        )
        .eq('escola_id', escolaId)
        .order('updated_at', { ascending: false })
    if (error) throw error
    return (data || []) as HeTrabalhoFinal[]
}

export async function createTrabalhoFinal(input: {
    escola_id: string
    curso_id: string
    aluno_id: string
    matricula_curso_id: string
    tipo: HeTrabalhoTipo
    titulo?: string
    orientador_professor_id?: string | null
}): Promise<HeTrabalhoFinal> {
    const { data, error } = await supabase
        .from('he_trabalhos_finais')
        .insert({
            escola_id: input.escola_id,
            curso_id: input.curso_id,
            aluno_id: input.aluno_id,
            matricula_curso_id: input.matricula_curso_id,
            tipo: input.tipo,
            titulo: input.titulo?.trim() || null,
            orientador_professor_id: input.orientador_professor_id || null,
            estado: 'RASCUNHO',
        })
        .select(
            '*, he_cursos(id, nome, codigo), alunos(id, nome_completo, numero_processo), professores:orientador_professor_id(id, nome_completo)'
        )
        .single()
    if (error) throw error
    return data as HeTrabalhoFinal
}

export async function updateTrabalhoCampos(
    id: string,
    patch: Partial<{
        titulo: string | null
        orientador_professor_id: string | null
        parecer_orientador: boolean | null
        taxa_paga: boolean
        nota_escrito: number | null
        nota_defesa: number | null
    }>
): Promise<void> {
    const { error } = await supabase.from('he_trabalhos_finais').update(patch).eq('id', id)
    if (error) throw error
}

export async function transitarTrabalho(
    trabalhoId: string,
    novoEstado: HeTrabalhoEstado,
    metadata: Record<string, unknown> = {}
): Promise<{ ok: boolean; nota_final?: number }> {
    const { data, error } = await supabase.rpc('he_transitar_trabalho_final', {
        p_trabalho_id: trabalhoId,
        p_novo_estado: novoEstado,
        p_metadata: metadata,
    })
    if (error) throw error
    return data as { ok: boolean; nota_final?: number }
}

export async function listEventosTrabalho(trabalhoId: string): Promise<HeTrabalhoEvento[]> {
    const { data, error } = await supabase
        .from('he_trabalho_eventos')
        .select('id, trabalho_id, de_estado, para_estado, nota, created_at')
        .eq('trabalho_id', trabalhoId)
        .order('created_at', { ascending: true })
    if (error) throw error
    return (data || []) as HeTrabalhoEvento[]
}
