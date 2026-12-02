import { supabase } from '../lib/supabaseClient'
import { filtrarProvaveisReformas, type ReformaCandidatoBase } from './reformaPrevisao'
import {
    fetchCandidatosReformaEscola,
    fetchCandidatosReformaMunicipio,
    fetchCandidatosReformaProvincia,
} from './reformaStaffQuery'
import { REFORMA_JANELA_ALERTA_MESES } from './reformaDocs'
import { isSeedStaffEntity, SEED_MARKER } from './seedFilters'

const STORAGE_KEY = 'edugest_reforma_notif_last_sync'

function shouldThrottleClient(): boolean {
    try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return false
        const last = Number(raw)
        if (!Number.isFinite(last)) return false
        return Date.now() - last < 6 * 60 * 60 * 1000
    } catch {
        return false
    }
}

function markSynced() {
    try {
        localStorage.setItem(STORAGE_KEY, String(Date.now()))
    } catch {
        /* ignore */
    }
}

async function notificarCandidatos(
    candidatos: ReformaCandidatoBase[],
    linkPage: string,
): Promise<number> {
    const provaveis = filtrarProvaveisReformas(candidatos)
    if (provaveis.length === 0) return 0

    const itens = provaveis.map((c) => {
        const restante = c.calculo.previsao.elegivelAgora
            ? 'já reúne condições legais de reforma'
            : c.calculo.previsao.tempoRestanteLabel
        const isSeed = isSeedStaffEntity({
            email: c.email,
            numero_funcionario: c.numero_funcionario,
            numero_agente: c.numero_agente,
            nome: c.nome,
        })

        return {
            funcionario_id: c.id,
            fonte: c.fonte,
            nome: c.nome,
            titulo: `Previsão de reforma: ${c.nome}`,
            mensagem: `${c.nome}${c.cargo ? ` (${c.cargo})` : ''}${c.unidade ? ` — ${c.unidade}` : ''} — ${restante}. Prepare a documentação para entrada na Direcção (janela de ${REFORMA_JANELA_ALERTA_MESES} meses).`,
            link: linkPage,
            dados: {
                data_prevista: c.dataPrevistaLabel,
                urgencia: c.urgencia,
                meses_restantes: c.mesesRestantes,
                // Seed: in-app ok para testes; Web Push só em acções reais
                ...(isSeed
                    ? { suppress_push: true, seed_marker: SEED_MARKER, fonte_seed: true }
                    : {}),
            },
        }
    })

    const { data, error } = await supabase.rpc('criar_notificacoes_reforma_previsao', {
        p_itens: itens,
    })

    if (error) {
        console.error('criar_notificacoes_reforma_previsao:', error)
        return 0
    }

    return typeof data === 'number' ? data : Number(data) || 0
}

export type ReformaNotifScope = {
    role: 'ESCOLA' | 'DIRECAO_MUNICIPAL' | 'DIRECAO_PROVINCIAL'
    userId: string
    escolaId?: string | null
    escolaNome?: string | null
    municipio?: string | null
    direcaoMunicipalId?: string | null
    provincia?: string | null
    direcaoProvincialId?: string | null
}

/**
 * Gera notificações (com dedupe no servidor) para funcionários na janela de ≤ 12 meses.
 * Chamada no mount do DashboardLayout para perfis Escola / DM / DP.
 */
export async function syncReformaNotificacoes(scope: ReformaNotifScope): Promise<number> {
    if (!scope.userId) return 0
    if (shouldThrottleClient()) return 0

    try {
        let candidatos: ReformaCandidatoBase[] = []
        const link = 'reforma-previsao'

        if (scope.role === 'ESCOLA' && scope.escolaId) {
            candidatos = await fetchCandidatosReformaEscola(scope.escolaId, scope.escolaNome)
        } else if (scope.role === 'DIRECAO_MUNICIPAL' && scope.municipio) {
            candidatos = await fetchCandidatosReformaMunicipio(
                scope.municipio,
                scope.direcaoMunicipalId,
            )
        } else if (scope.role === 'DIRECAO_PROVINCIAL' && scope.provincia) {
            candidatos = await fetchCandidatosReformaProvincia(
                scope.provincia,
                scope.direcaoProvincialId,
            )
        } else {
            return 0
        }

        const criadas = await notificarCandidatos(candidatos, link)
        markSynced()
        return criadas
    } catch (err) {
        console.error('syncReformaNotificacoes:', err)
        return 0
    }
}
