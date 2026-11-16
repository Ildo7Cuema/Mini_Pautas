/**
 * Notificação ao avaliado quando a ficha é divulgada (Art. 25.º).
 * Usa RPC SECURITY DEFINER para não falhar por RLS de INSERT em notificacoes.
 */

import { supabase } from '../../../lib/supabaseClient'
import type { AdAvaliacao } from '../types'

export async function notifyAvaliacaoDivulgada(
    avaliacao: AdAvaliacao,
): Promise<{ ok: boolean; aviso?: string }> {
    const { data, error } = await supabase.rpc('ad_notificar_divulgacao', {
        p_avaliacao_id: avaliacao.id,
    })

    if (error) {
        console.error('Falha ao notificar avaliado (RPC):', error)
        return {
            ok: false,
            aviso:
                'Ficha divulgada, mas a notificação ao avaliado falhou. Peça-lhe para abrir «Minha avaliação».',
        }
    }

    const result = data as { ok?: boolean; aviso?: string; destinatario_id?: string } | null
    if (!result?.ok) {
        return {
            ok: false,
            aviso:
                result?.aviso ||
                'O avaliado ainda não tem conta de acesso. Active o login para ele poder concordar.',
        }
    }

    return { ok: true }
}
