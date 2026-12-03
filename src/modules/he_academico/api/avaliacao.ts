import { supabase } from '../../../lib/supabaseClient'
import type { HeComponenteCatalogo } from '../types'

export type HeComponenteCatalogoInput = {
    nome: string
    codigo_componente: string
    peso_percentual: number
    ordem?: number
    escala_minima?: number
    escala_maxima?: number
    obrigatorio?: boolean
    is_calculated?: boolean
    formula_expression?: string | null
    tipo_calculo?: HeComponenteCatalogo['tipo_calculo']
    ativo?: boolean
}

export async function ensureHeComponentesCatalogo(escolaId: string): Promise<number> {
    const { data, error } = await supabase.rpc('ensure_he_componentes_catalogo', {
        p_escola_id: escolaId,
    })
    if (error) throw error
    return Number(data) || 0
}

export async function restoreHeComponentesCatalogoNormativo(escolaId: string): Promise<number> {
    const { data, error } = await supabase.rpc('restore_he_componentes_catalogo_normativo', {
        p_escola_id: escolaId,
    })
    if (error) throw error
    return Number(data) || 0
}

export async function listHeComponentesCatalogo(
    escolaId: string,
    { onlyActive = false }: { onlyActive?: boolean } = {}
): Promise<HeComponenteCatalogo[]> {
    await ensureHeComponentesCatalogo(escolaId)
    let q = supabase
        .from('he_componentes_catalogo')
        .select('*')
        .eq('escola_id', escolaId)
        .order('ordem', { ascending: true })
        .order('codigo_componente', { ascending: true })
    if (onlyActive) q = q.eq('ativo', true)
    const { data, error } = await q
    if (error) throw error
    return (data || []) as HeComponenteCatalogo[]
}

export async function createHeComponenteCatalogo(
    escolaId: string,
    input: HeComponenteCatalogoInput
): Promise<HeComponenteCatalogo> {
    const codigo = input.codigo_componente.trim().toUpperCase()
    const isCalc = input.is_calculated === true
    const formula = isCalc ? (input.formula_expression || '').trim() : null
    if (isCalc && !formula) {
        throw new Error('Componentes calculados precisam de fórmula')
    }

    const { data: maxOrd } = await supabase
        .from('he_componentes_catalogo')
        .select('ordem')
        .eq('escola_id', escolaId)
        .order('ordem', { ascending: false })
        .limit(1)
        .maybeSingle()

    const { data, error } = await supabase
        .from('he_componentes_catalogo')
        .insert({
            escola_id: escolaId,
            nome: input.nome.trim(),
            codigo_componente: codigo,
            peso_percentual: Number(input.peso_percentual) || 0,
            ordem: input.ordem ?? (Number(maxOrd?.ordem) || 0) + 1,
            escala_minima: input.escala_minima ?? 0,
            escala_maxima: input.escala_maxima ?? 20,
            obrigatorio: input.obrigatorio !== false,
            is_calculated: isCalc,
            formula_expression: formula,
            tipo_calculo: input.tipo_calculo || 'trimestral',
            ativo: input.ativo !== false,
        })
        .select('*')
        .single()
    if (error) throw error
    return data as HeComponenteCatalogo
}

export async function updateHeComponenteCatalogo(
    id: string,
    patch: Partial<HeComponenteCatalogoInput>
): Promise<HeComponenteCatalogo> {
    const payload: Record<string, unknown> = {}
    if (patch.nome != null) payload.nome = patch.nome.trim()
    if (patch.codigo_componente != null) {
        payload.codigo_componente = patch.codigo_componente.trim().toUpperCase()
    }
    if (patch.peso_percentual != null) payload.peso_percentual = Number(patch.peso_percentual)
    if (patch.ordem != null) payload.ordem = patch.ordem
    if (patch.escala_minima != null) payload.escala_minima = patch.escala_minima
    if (patch.escala_maxima != null) payload.escala_maxima = patch.escala_maxima
    if (patch.obrigatorio != null) payload.obrigatorio = patch.obrigatorio
    if (patch.tipo_calculo != null) payload.tipo_calculo = patch.tipo_calculo
    if (patch.ativo != null) payload.ativo = patch.ativo
    if (patch.is_calculated != null) payload.is_calculated = patch.is_calculated
    if (patch.formula_expression !== undefined || patch.is_calculated != null) {
        const isCalc =
            patch.is_calculated != null
                ? patch.is_calculated
                : undefined
        if (isCalc === false) {
            payload.formula_expression = null
            payload.is_calculated = false
        } else if (isCalc === true || patch.formula_expression !== undefined) {
            const formula = (patch.formula_expression || '').trim()
            if (isCalc === true && !formula) {
                throw new Error('Componentes calculados precisam de fórmula')
            }
            if (formula) {
                payload.formula_expression = formula
                payload.is_calculated = true
            } else if (patch.formula_expression !== undefined) {
                payload.formula_expression = null
            }
        }
    }

    const { data, error } = await supabase
        .from('he_componentes_catalogo')
        .update(payload)
        .eq('id', id)
        .select('*')
        .single()
    if (error) throw error
    return data as HeComponenteCatalogo
}

export async function deleteHeComponenteCatalogo(id: string): Promise<void> {
    const { error } = await supabase.from('he_componentes_catalogo').delete().eq('id', id)
    if (error) throw error
}

export async function reorderHeComponentesCatalogo(
    items: Array<{ id: string; ordem: number }>
): Promise<void> {
    for (const item of items) {
        const { error } = await supabase
            .from('he_componentes_catalogo')
            .update({ ordem: item.ordem })
            .eq('id', item.id)
        if (error) throw error
    }
}

/** Soma dos pesos dos componentes lançáveis activos (não calculados). */
export function sumPesosLancaveis(rows: HeComponenteCatalogo[]): number {
    return rows
        .filter((r) => r.ativo && !r.is_calculated)
        .reduce((acc, r) => acc + Number(r.peso_percentual || 0), 0)
}
