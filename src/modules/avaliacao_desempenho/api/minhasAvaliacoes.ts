import { supabase } from '../../../lib/supabaseClient'
import type { AdAvaliacao } from '../types'

const SELECT_DETALHE = `
    *,
    professor:professores(id, nome_completo, email, user_id, numero_agente, especialidade, funcoes),
    funcionario:funcionarios_escola(id, nome_completo, categoria, cargo, subcategoria, user_id, numero_funcionario, email),
    ciclo:ad_ciclos(id, ano_referencia, tipo_periodo, estado)
`

/**
 * Fichas do próprio avaliado via RPC (Art. 25.º).
 * Contorna falhas de RLS/joins que deixavam a lista vazia.
 */
export async function fetchMinhasAvaliacoes(_params?: {
    professorId?: string | null
    funcionarioId?: string | null
}): Promise<AdAvaliacao[]> {
    const { data: rows, error } = await supabase.rpc('ad_minhas_avaliacoes')
    if (error) throw error

    const list = (rows || []) as AdAvaliacao[]
    if (list.length === 0) return []

    // Enriquecer com joins (melhor esforço; se falhar, devolve linhas base)
    const ids = list.map(a => a.id)
    const { data: detalhe, error: detErr } = await supabase
        .from('ad_avaliacoes')
        .select(SELECT_DETALHE)
        .in('id', ids)

    if (detErr || !detalhe?.length) {
        console.warn('Minhas avaliações: detalhe parcial', detErr)
        return list
    }

    const byId = new Map((detalhe as AdAvaliacao[]).map(a => [a.id, a]))
    return ids
        .map(id => byId.get(id) || list.find(a => a.id === id)!)
        .filter(Boolean)
        .sort((a, b) => {
            const ta = a.updated_at ? new Date(a.updated_at).getTime() : 0
            const tb = b.updated_at ? new Date(b.updated_at).getTime() : 0
            return tb - ta
        })
}

/** @deprecated usar fetchMinhasAvaliacoes */
export async function fetchMinhasAvaliacoesProfessor(
    professorId: string,
): Promise<AdAvaliacao[]> {
    return fetchMinhasAvaliacoes({ professorId })
}

/** @deprecated usar fetchMinhasAvaliacoes */
export async function fetchMinhasAvaliacoesFuncionario(
    funcionarioId: string,
): Promise<AdAvaliacao[]> {
    return fetchMinhasAvaliacoes({ funcionarioId })
}

export async function resolveMeuFuncionarioId(_params: {
    userId: string
    escolaId?: string | null
    email?: string | null
}): Promise<string | null> {
    // Mantido por compatibilidade; a listagem usa RPC.
    return null
}
