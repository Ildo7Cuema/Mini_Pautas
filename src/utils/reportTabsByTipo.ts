/**
 * Relatórios e Pautas — abas visíveis por perfil institucional.
 * MED: pacote actual intacto. IES/CFP: documentos alinhados aos normativos respectivos.
 */

import type { TipoInstituicao } from './tipoInstituicao'

/** Abas existentes (MED) + extras IES/CFP. */
export type ReportTabId =
    | 'mini-pauta'
    | 'pauta-geral'
    | 'termo-frequencia'
    | 'mapa-aproveitamento'
    | 'boletim-notas'
    | 'conselho-notas'
    | 'quadro-honra'
    | 'historico-academico'
    | 'declaracao-notas'
    | 'relatorio-curso'
    | 'certificado-formacao'

export type ReportTabAccent = 'blue' | 'indigo' | 'emerald' | 'amber' | 'slate' | 'teal' | 'violet'

export interface ReportTabDef {
    id: ReportTabId
    label: string
    /** Professor only sees tabs with professorOk */
    professorOk?: boolean
    accent: ReportTabAccent
    description?: string
}

const MED_TABS: ReportTabDef[] = [
    { id: 'mini-pauta', label: 'Mini-Pauta', professorOk: true, accent: 'blue' },
    { id: 'pauta-geral', label: 'Pauta-Geral', accent: 'blue' },
    { id: 'termo-frequencia', label: 'Termo de Frequência', accent: 'blue' },
    { id: 'boletim-notas', label: 'Boletim de Notas', accent: 'indigo' },
    { id: 'mapa-aproveitamento', label: 'Mapa de Aproveitamento', accent: 'emerald' },
    { id: 'quadro-honra', label: 'Quadro de Honra', accent: 'amber' },
    { id: 'conselho-notas', label: 'Conselho de Notas', accent: 'slate' },
]

/** IES — DP 193/18 + prática académica (pauta UC, histórico, declarações).
 *  Sem Mapa de Aproveitamento MED (modelo secundário / trimestres). */
const IES_TABS: ReportTabDef[] = [
    {
        id: 'mini-pauta',
        label: 'Pauta por UC',
        professorOk: true,
        accent: 'blue',
        description: 'Pauta / mini-pauta por unidade curricular e semestre (época ordinária).',
    },
    {
        id: 'historico-academico',
        label: 'Histórico académico',
        accent: 'teal',
        description: 'Percurso do estudante: UC, classificações e situação.',
    },
    {
        id: 'declaracao-notas',
        label: 'Declaração de notas',
        accent: 'indigo',
        description: 'Declaração com notas para serviços académicos / exteriores.',
    },
]

/** CFP — DE 513/21 (dossier: pauta, relatório final, certificado).
 *  Sem Mapa de Aproveitamento MED (modelo secundário / trimestres). */
const CFP_TABS: ReportTabDef[] = [
    {
        id: 'mini-pauta',
        label: 'Pauta de avaliação',
        professorOk: true,
        accent: 'blue',
        description: 'Pauta por módulo / turma (apto / classificação).',
    },
    {
        id: 'relatorio-curso',
        label: 'Relatório do curso',
        accent: 'violet',
        description: 'Estatísticas do curso/edição e pauta consolidada (apto / não apto).',
    },
    {
        id: 'certificado-formacao',
        label: 'Certificado de formação',
        accent: 'teal',
        description: 'Minuta de certificado (homologação INEFOP à parte).',
    },
]

export function getReportTabsForTipo(
    tipo: TipoInstituicao,
    opts?: { isProfessor?: boolean }
): ReportTabDef[] {
    const base = tipo === 'IES' ? IES_TABS : tipo === 'CFP' ? CFP_TABS : MED_TABS
    if (opts?.isProfessor) {
        return base.filter((t) => t.professorOk)
    }
    return base
}

export function isValidReportTab(
    tab: string | undefined | null,
    tipo: TipoInstituicao,
    opts?: { isProfessor?: boolean }
): tab is ReportTabId {
    if (!tab) return false
    return getReportTabsForTipo(tipo, opts).some((t) => t.id === tab)
}

export function defaultReportTab(
    tipo: TipoInstituicao,
    opts?: { isProfessor?: boolean }
): ReportTabId {
    return getReportTabsForTipo(tipo, opts)[0]?.id || 'mini-pauta'
}

export const REPORT_TAB_ACCENT_ACTIVE: Record<ReportTabAccent, string> = {
    blue: 'bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-md shadow-blue-500/25',
    indigo: 'bg-gradient-to-r from-indigo-600 to-indigo-700 text-white shadow-md shadow-indigo-500/25',
    emerald: 'bg-gradient-to-r from-emerald-600 to-emerald-700 text-white shadow-md shadow-emerald-500/25',
    amber: 'bg-gradient-to-r from-amber-500 to-amber-700 text-white shadow-md shadow-amber-500/25',
    slate: 'bg-gradient-to-r from-slate-700 to-blue-800 text-white shadow-md shadow-slate-500/25',
    teal: 'bg-gradient-to-r from-teal-600 to-teal-700 text-white shadow-md shadow-teal-500/25',
    violet: 'bg-gradient-to-r from-violet-600 to-violet-700 text-white shadow-md shadow-violet-500/25',
}
