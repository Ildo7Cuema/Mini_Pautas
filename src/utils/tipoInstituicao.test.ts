import { describe, expect, it } from 'vitest'
import {
    getTipoInstituicao,
    isHigherEdInstituicao,
    isPerfilInstituicaoCompleto,
    labelEstudante,
    labelPeriodo,
    labelPeriodoLectivo,
    niveisEnsinoOptions,
    placeholderNomeTurma,
} from './tipoInstituicao'

describe('tipoInstituicao', () => {
    it('defaults to MED when missing', () => {
        expect(getTipoInstituicao(null)).toBe('MED')
        expect(getTipoInstituicao({})).toBe('MED')
    })

    it('resolves IES and CFP', () => {
        expect(getTipoInstituicao({ tipo_instituicao: 'IES' })).toBe('IES')
        expect(getTipoInstituicao({ tipo_instituicao: 'CFP' })).toBe('CFP')
        expect(isHigherEdInstituicao({ tipo_instituicao: 'IES' })).toBe(true)
    })

    it('labels periods by tipo', () => {
        expect(labelPeriodo(1, { tipo_instituicao: 'MED' })).toContain('Trimestre')
        expect(labelPeriodo(1, { tipo_instituicao: 'IES' })).toContain('Semestre')
        expect(labelPeriodo(2, { tipo_instituicao: 'CFP' })).toContain('Fase')
        expect(labelPeriodoLectivo({ tipo_instituicao: 'IES' })).toBe('Semestre')
        expect(labelEstudante({ tipo_instituicao: 'IES' })).toBe('Estudante')
        expect(labelEstudante({ tipo_instituicao: 'CFP' })).toBe('Formando')
        expect(placeholderNomeTurma({ tipo_instituicao: 'IES' })).not.toContain('Classe')
        expect(niveisEnsinoOptions({ tipo_instituicao: 'CFP' })[0].value).toContain('Formação')
    })

    it('completes IES/CFP profile without tipo_escola MED', () => {
        expect(
            isPerfilInstituicaoCompleto({
                perfil_configurado: true,
                natureza: 'privada',
                tipo_instituicao: 'IES',
            })
        ).toBe(true)
        expect(
            isPerfilInstituicaoCompleto({
                perfil_configurado: true,
                natureza: 'publica',
                tipo_instituicao: 'MED',
            })
        ).toBe(false)
        expect(
            isPerfilInstituicaoCompleto({
                perfil_configurado: true,
                natureza: 'publica',
                tipo_instituicao: 'MED',
                tipo_escola: 'primario',
            })
        ).toBe(true)
    })
})
