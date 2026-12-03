import { supabase } from '../../../lib/supabaseClient'
import type { HePacote, HePacoteItem } from '../types'

export async function listPacotes(escolaId: string, cursoId?: string): Promise<HePacote[]> {
    let q = supabase
        .from('he_pacotes')
        .select('*, he_cursos(id, nome, codigo, regime)')
        .eq('escola_id', escolaId)
        .order('ano_lectivo', { ascending: false })
    if (cursoId) q = q.eq('curso_id', cursoId)
    const { data, error } = await q
    if (error) throw error
    return (data || []) as HePacote[]
}

export async function createPacote(input: {
    escola_id: string
    curso_id: string
    ano_lectivo: string
    periodo: number
    nome: string
}): Promise<HePacote> {
    const { data, error } = await supabase
        .from('he_pacotes')
        .insert({
            escola_id: input.escola_id,
            curso_id: input.curso_id,
            ano_lectivo: input.ano_lectivo.trim(),
            periodo: input.periodo,
            nome: input.nome.trim(),
            estado: 'RASCUNHO',
        })
        .select('*, he_cursos(id, nome, codigo, regime)')
        .single()
    if (error) throw error
    return data as HePacote
}

export async function listPacoteItens(pacoteId: string): Promise<HePacoteItem[]> {
    const { data, error } = await supabase
        .from('he_pacote_itens')
        .select('*, professores(id, nome_completo)')
        .eq('pacote_id', pacoteId)
        .order('ordem')
    if (error) throw error
    return (data || []) as HePacoteItem[]
}

export async function addPacoteItem(input: {
    pacote_id: string
    codigo_uc: string
    nome: string
    ordem: number
    professor_id: string
    carga_horaria?: number | null
}): Promise<HePacoteItem> {
    const { data, error } = await supabase
        .from('he_pacote_itens')
        .insert({
            pacote_id: input.pacote_id,
            codigo_uc: input.codigo_uc.trim().toUpperCase(),
            nome: input.nome.trim(),
            ordem: input.ordem,
            professor_id: input.professor_id,
            carga_horaria: input.carga_horaria ?? null,
        })
        .select('*, professores(id, nome_completo)')
        .single()
    if (error) throw error
    return data as HePacoteItem
}

export async function removePacoteItem(itemId: string): Promise<void> {
    const { error } = await supabase.from('he_pacote_itens').delete().eq('id', itemId)
    if (error) throw error
}

export async function updatePacoteItem(
    itemId: string,
    patch: Partial<{
        nome: string
        codigo_uc: string
        professor_id: string
        carga_horaria: number | null
        ordem: number
    }>
): Promise<HePacoteItem> {
    const payload: Record<string, unknown> = {}
    if (patch.nome != null) payload.nome = patch.nome.trim()
    if (patch.codigo_uc != null) payload.codigo_uc = patch.codigo_uc.trim().toUpperCase()
    if (patch.professor_id != null) payload.professor_id = patch.professor_id
    if (patch.carga_horaria !== undefined) payload.carga_horaria = patch.carga_horaria
    if (patch.ordem != null) payload.ordem = patch.ordem

    const { data, error } = await supabase
        .from('he_pacote_itens')
        .update(payload)
        .eq('id', itemId)
        .select('*, professores(id, nome_completo)')
        .single()
    if (error) throw error
    return data as HePacoteItem
}

export async function arquivarPacote(pacoteId: string): Promise<void> {
    const { error } = await supabase
        .from('he_pacotes')
        .update({ estado: 'FECHADO' })
        .eq('id', pacoteId)
        .eq('estado', 'PUBLICADO')
    if (error) throw error
}

export async function publicarPacote(pacoteId: string): Promise<{
    ok: boolean
    pacote_id: string
    turma_id: string
    itens: number
}> {
    const { data, error } = await supabase.rpc('he_publicar_pacote', {
        p_pacote_id: pacoteId,
    })
    if (error) throw error
    return data as { ok: boolean; pacote_id: string; turma_id: string; itens: number }
}
