import { describe, expect, it } from 'vitest'
import {
    defaultReportTab,
    getReportTabsForTipo,
    isValidReportTab,
} from './reportTabsByTipo'

describe('reportTabsByTipo', () => {
    it('keeps full MED admin menu', () => {
        const tabs = getReportTabsForTipo('MED')
        expect(tabs.map((t) => t.id)).toEqual([
            'mini-pauta',
            'pauta-geral',
            'termo-frequencia',
            'boletim-notas',
            'mapa-aproveitamento',
            'quadro-honra',
            'conselho-notas',
        ])
        expect(tabs[0].label).toBe('Mini-Pauta')
    })

    it('restricts MED professor to mini-pauta', () => {
        const tabs = getReportTabsForTipo('MED', { isProfessor: true })
        expect(tabs.map((t) => t.id)).toEqual(['mini-pauta'])
    })

    it('exposes IES academic documents without MED secondary maps/council', () => {
        const tabs = getReportTabsForTipo('IES')
        const ids = tabs.map((t) => t.id)
        expect(ids).toEqual(['mini-pauta', 'historico-academico', 'declaracao-notas'])
        expect(ids).not.toContain('mapa-aproveitamento')
        expect(ids).not.toContain('conselho-notas')
        expect(ids).not.toContain('boletim-notas')
        expect(ids).not.toContain('pauta-geral')
        expect(tabs.find((t) => t.id === 'mini-pauta')?.label).toBe('Pauta por UC')
    })

    it('exposes CFP dossier documents without MED secondary map', () => {
        const tabs = getReportTabsForTipo('CFP')
        const ids = tabs.map((t) => t.id)
        expect(ids).toEqual(['mini-pauta', 'relatorio-curso', 'certificado-formacao'])
        expect(ids).not.toContain('mapa-aproveitamento')
        expect(ids).not.toContain('conselho-notas')
        expect(tabs.find((t) => t.id === 'mini-pauta')?.label).toBe('Pauta de avaliação')
    })

    it('validates and defaults tabs per tipo', () => {
        expect(isValidReportTab('conselho-notas', 'MED')).toBe(true)
        expect(isValidReportTab('conselho-notas', 'IES')).toBe(false)
        expect(defaultReportTab('IES')).toBe('mini-pauta')
        expect(defaultReportTab('CFP')).toBe('mini-pauta')
    })
})
