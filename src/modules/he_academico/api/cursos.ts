import { supabase } from '../../../lib/supabaseClient'
import type { HeCiclo, HeCurso, HeRegime, HeUnidadeOrganica, HeUnidadeTipo } from '../types'

export async function listUnidadesOrganicas(escolaId: string): Promise<HeUnidadeOrganica[]> {
    const { data, error } = await supabase
        .from('he_unidades_organicas')
        .select('*')
        .eq('escola_id', escolaId)
        .eq('ativo', true)
        .order('nome')
    if (error) throw error
    return (data || []) as HeUnidadeOrganica[]
}

export async function createUnidadeOrganica(input: {
    escola_id: string
    nome: string
    codigo: string
    tipo?: HeUnidadeTipo
}): Promise<HeUnidadeOrganica> {
    const { data, error } = await supabase
        .from('he_unidades_organicas')
        .insert({
            escola_id: input.escola_id,
            nome: input.nome.trim(),
            codigo: input.codigo.trim().toUpperCase(),
            tipo: input.tipo || 'FACULDADE',
        })
        .select('*')
        .single()
    if (error) throw error
    return data as HeUnidadeOrganica
}

export async function listCursos(escolaId: string, regime?: HeRegime): Promise<HeCurso[]> {
    let q = supabase
        .from('he_cursos')
        .select('*, he_unidades_organicas(id, nome, codigo)')
        .eq('escola_id', escolaId)
        .eq('ativo', true)
        .order('nome')
    if (regime) q = q.eq('regime', regime)
    const { data, error } = await q
    if (error) throw error
    return (data || []) as HeCurso[]
}

export async function createCurso(input: {
    escola_id: string
    nome: string
    codigo: string
    regime: HeRegime
    ciclo: HeCiclo
    unidade_organica_id?: string | null
    duracao_meses?: number | null
}): Promise<HeCurso> {
    const { data, error } = await supabase
        .from('he_cursos')
        .insert({
            escola_id: input.escola_id,
            nome: input.nome.trim(),
            codigo: input.codigo.trim().toUpperCase(),
            regime: input.regime,
            ciclo: input.ciclo,
            unidade_organica_id: input.unidade_organica_id || null,
            duracao_meses: input.duracao_meses ?? null,
        })
        .select('*, he_unidades_organicas(id, nome, codigo)')
        .single()
    if (error) throw error
    return data as HeCurso
}

export async function updateCurso(
    cursoId: string,
    patch: Partial<{
        nome: string
        codigo: string
        ciclo: HeCiclo
        unidade_organica_id: string | null
        duracao_meses: number | null
    }>
): Promise<HeCurso> {
    const payload: Record<string, unknown> = {}
    if (patch.nome != null) payload.nome = patch.nome.trim()
    if (patch.codigo != null) payload.codigo = patch.codigo.trim().toUpperCase()
    if (patch.ciclo != null) payload.ciclo = patch.ciclo
    if (patch.unidade_organica_id !== undefined) {
        payload.unidade_organica_id = patch.unidade_organica_id
    }
    if (patch.duracao_meses !== undefined) payload.duracao_meses = patch.duracao_meses

    const { data, error } = await supabase
        .from('he_cursos')
        .update(payload)
        .eq('id', cursoId)
        .select('*, he_unidades_organicas(id, nome, codigo)')
        .single()
    if (error) throw error
    return data as HeCurso
}

export async function deactivateCurso(cursoId: string): Promise<void> {
    const { error } = await supabase.from('he_cursos').update({ ativo: false }).eq('id', cursoId)
    if (error) throw error
}
