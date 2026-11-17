import {
    calcularTempoServicoReforma,
    formatDatePt,
    type TempoServicoReformaResult,
} from './tempoServicoReforma'
import { REFORMA_JANELA_ALERTA_MESES } from './reformaDocs'

export type ReformaStaffFonte =
    | 'professor'
    | 'funcionario_escola'
    | 'pessoal_municipal'
    | 'pessoal_provincial'

export interface ReformaCandidatoBase {
    id: string
    fonte: ReformaStaffFonte
    nome: string
    cargo?: string | null
    unidade?: string | null
    escola_id?: string | null
    genero?: string | null
    data_nascimento?: string | null
    data_inicio_servico?: string | null
    numero_filhos?: number | null
    ativo: boolean
    /** Campos opcionais para minutas / upload */
    user_id?: string | null
    numero_bi?: string | null
    numero_agente?: string | null
    numero_funcionario?: string | null
    email?: string | null
    telefone?: string | null
    endereco?: string | null
    iban?: string | null
    banco?: string | null
}

export interface ReformaCandidatoAvaliacao extends ReformaCandidatoBase {
    calculo: TempoServicoReformaResult
    /** Elegível agora ou com ≤ 12 meses até à previsão. */
    naJanelaAlerta: boolean
    mesesRestantes: number | null
    dataPrevistaLabel: string
    urgencia: 'elegivel' | 'urgente' | 'proxima' | 'fora'
}

/** Dentro da janela de alerta: já elegível OU faltam ≤ 12 meses. */
export function isNaJanelaAlertaReforma(calculo: TempoServicoReformaResult): boolean {
    if (calculo.incompleto) return false
    if (calculo.previsao.elegivelAgora) return true
    const meses = calculo.previsao.tempoRestante?.totalMeses
    return typeof meses === 'number' && meses <= REFORMA_JANELA_ALERTA_MESES
}

export function avaliarCandidatoReforma(c: ReformaCandidatoBase): ReformaCandidatoAvaliacao {
    const calculo = calcularTempoServicoReforma({
        dataNascimento: c.data_nascimento,
        dataInicioServico: c.data_inicio_servico,
        genero: c.genero,
        numeroFilhos: c.numero_filhos,
    })
    const mesesRestantes = calculo.previsao.elegivelAgora
        ? 0
        : (calculo.previsao.tempoRestante?.totalMeses ?? null)
    const naJanelaAlerta = isNaJanelaAlertaReforma(calculo)

    let urgencia: ReformaCandidatoAvaliacao['urgencia'] = 'fora'
    if (calculo.previsao.elegivelAgora) urgencia = 'elegivel'
    else if (mesesRestantes !== null && mesesRestantes <= 6) urgencia = 'urgente'
    else if (naJanelaAlerta) urgencia = 'proxima'

    return {
        ...c,
        calculo,
        naJanelaAlerta,
        mesesRestantes,
        dataPrevistaLabel: formatDatePt(calculo.previsao.dataPrevista),
        urgencia,
    }
}

export function filtrarProvaveisReformas(
    candidatos: ReformaCandidatoBase[],
): ReformaCandidatoAvaliacao[] {
    return candidatos
        .filter((c) => c.ativo)
        .map(avaliarCandidatoReforma)
        .filter((c) => c.naJanelaAlerta)
        .sort((a, b) => {
            const ma = a.mesesRestantes ?? 0
            const mb = b.mesesRestantes ?? 0
            if (ma !== mb) return ma - mb
            return a.nome.localeCompare(b.nome, 'pt')
        })
}

export function urgenciaLabel(u: ReformaCandidatoAvaliacao['urgencia']): string {
    switch (u) {
        case 'elegivel':
            return 'Já elegível'
        case 'urgente':
            return '≤ 6 meses'
        case 'proxima':
            return '≤ 12 meses'
        default:
            return 'Fora da janela'
    }
}

export function fonteLabel(f: ReformaStaffFonte): string {
    switch (f) {
        case 'professor':
            return 'Docente'
        case 'funcionario_escola':
            return 'Funcionário escolar'
        case 'pessoal_municipal':
            return 'Pessoal municipal'
        case 'pessoal_provincial':
            return 'Pessoal provincial'
        default:
            return 'Funcionário'
    }
}
