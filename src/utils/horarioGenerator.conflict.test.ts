import { describe, expect, it } from 'vitest'
import {
    blocoMantemDisciplinaContiguaNoDia,
    encontrarConflitoProfessor,
    gerarHorarioSemanal,
    podeAdicionarDisciplinaNoDia,
    type HorarioDisciplinaInput,
} from './horarioGenerator'
import type { HorarioEscolaConfig } from '../types'

const configBase: HorarioEscolaConfig = {
    id: 'cfg',
    escola_id: 'esc',
    dias_lectivos: [1, 2, 3, 4, 5],
    duracao_bloco_minutos: 45,
    intervalo_minutos: 5,
    inicio_manha: '07:30',
    fim_manha: '12:30',
    inicio_tarde: '13:00',
    fim_tarde: '17:30',
    inicio_noite: '18:00',
    fim_noite: '21:30',
    created_at: '',
    updated_at: '',
}

describe('conflitos de docente multi-turma', () => {
    it('detecta sobreposição no mesmo dia e hora', () => {
        const hit = encontrarConflitoProfessor(
            [
                {
                    dia_semana: 1,
                    hora_inicio: '07:30',
                    hora_fim: '08:15',
                    professor_id: 'p1',
                },
            ],
            'p1',
            1,
            '07:30',
            '08:15'
        )
        expect(hit).toBeTruthy()
    })

    it('não marca conflito em dias diferentes', () => {
        const hit = encontrarConflitoProfessor(
            [
                {
                    dia_semana: 1,
                    hora_inicio: '07:30',
                    hora_fim: '08:15',
                    professor_id: 'p1',
                },
            ],
            'p1',
            2,
            '07:30',
            '08:15'
        )
        expect(hit).toBeUndefined()
    })

    it('não atribui o mesmo bloco a um docente já ocupado noutra turma', () => {
        const disc: HorarioDisciplinaInput[] = [
            {
                id: 'd1',
                nome: 'Matemática',
                codigo: 'MAT',
                cargaSemanal: 1,
                professorId: 'prof-a',
                professorNome: 'Prof A',
                kind: 'disciplina',
            },
        ]

        const result = gerarHorarioSemanal({
            config: configBase,
            turno: 'manhã',
            disciplinas: disc,
            aleatorio: false,
            respeitarNormativos: false,
            ocupadosExternos: [
                {
                    dia_semana: 1,
                    hora_inicio: '07:30',
                    hora_fim: '08:15',
                    professor_id: 'prof-a',
                    grelha_id: 'outra-turma',
                },
                {
                    dia_semana: 2,
                    hora_inicio: '07:30',
                    hora_fim: '08:15',
                    professor_id: 'prof-a',
                    grelha_id: 'outra-turma',
                },
                {
                    dia_semana: 3,
                    hora_inicio: '07:30',
                    hora_fim: '08:15',
                    professor_id: 'prof-a',
                    grelha_id: 'outra-turma',
                },
                {
                    dia_semana: 4,
                    hora_inicio: '07:30',
                    hora_fim: '08:15',
                    professor_id: 'prof-a',
                    grelha_id: 'outra-turma',
                },
                {
                    dia_semana: 5,
                    hora_inicio: '07:30',
                    hora_fim: '08:15',
                    professor_id: 'prof-a',
                    grelha_id: 'outra-turma',
                },
            ],
        })

        expect(result.slots).toHaveLength(1)
        const slot = result.slots[0]
        // Não pode cair no 1.º bloco (07:30–08:15) de nenhum dia — todos ocupados.
        expect(slot.hora_inicio).not.toBe('07:30')
        expect(
            result.slots.some(
                (s) => s.hora_inicio === '07:30' && s.hora_fim === '08:15'
            )
        ).toBe(false)
    })

    it('evita choque interno do mesmo docente em duas disciplinas da turma', () => {
        const disc: HorarioDisciplinaInput[] = [
            {
                id: 'd1',
                nome: 'Matemática',
                codigo: 'MAT',
                cargaSemanal: 5,
                professorId: 'prof-a',
                professorNome: 'Prof A',
                kind: 'disciplina',
            },
            {
                id: 'd2',
                nome: 'Física',
                codigo: 'FIS',
                cargaSemanal: 5,
                professorId: 'prof-a',
                professorNome: 'Prof A',
                kind: 'disciplina',
            },
        ]

        const result = gerarHorarioSemanal({
            config: configBase,
            turno: 'manhã',
            disciplinas: disc,
            aleatorio: false,
            respeitarNormativos: false,
        })

        const keys = new Set(
            result.slots.map((s) => `${s.dia_semana}|${s.hora_inicio}|${s.hora_fim}`)
        )
        expect(keys.size).toBe(result.slots.length)
    })
})

describe('tempos da mesma disciplina no mesmo dia', () => {
    it('só aceita extensão contígua (sem buracos)', () => {
        expect(blocoMantemDisciplinaContiguaNoDia([], 2)).toBe(true)
        expect(blocoMantemDisciplinaContiguaNoDia([1], 2)).toBe(true)
        expect(blocoMantemDisciplinaContiguaNoDia([1], 0)).toBe(true)
        expect(blocoMantemDisciplinaContiguaNoDia([1], 3)).toBe(false)
        expect(blocoMantemDisciplinaContiguaNoDia([1, 2], 3)).toBe(true)
        expect(blocoMantemDisciplinaContiguaNoDia([1, 2], 4)).toBe(false)
        expect(blocoMantemDisciplinaContiguaNoDia([0, 2], 1)).toBe(true)
    })

    it('não permite mais de 2 tempos da mesma disciplina no mesmo dia', () => {
        expect(podeAdicionarDisciplinaNoDia(0)).toBe(true)
        expect(podeAdicionarDisciplinaNoDia(1)).toBe(true)
        expect(podeAdicionarDisciplinaNoDia(2)).toBe(false)
        expect(podeAdicionarDisciplinaNoDia(3)).toBe(false)
    })

    it('se a disciplina repetir no mesmo dia, os tempos ficam seguidos', () => {
        const disc: HorarioDisciplinaInput[] = [
            {
                id: 'mat',
                nome: 'Matemática',
                codigo: 'MAT',
                cargaSemanal: 6, // 5 dias → pelo menos um dia com 2 tempos
                professorId: 'prof-mat',
                professorNome: 'Prof Mat',
                kind: 'disciplina',
            },
            {
                id: 'lp',
                nome: 'Língua Portuguesa',
                codigo: 'LP',
                cargaSemanal: 5,
                professorId: 'prof-lp',
                professorNome: 'Prof LP',
                kind: 'disciplina',
            },
            {
                id: 'ef',
                nome: 'Educação Física',
                codigo: 'EF',
                cargaSemanal: 2,
                professorId: 'prof-ef',
                professorNome: 'Prof EF',
                kind: 'disciplina',
            },
        ]

        const result = gerarHorarioSemanal({
            config: configBase,
            turno: 'manhã',
            disciplinas: disc,
            aleatorio: false,
            respeitarNormativos: true,
        })

        const byDiscDay = new Map<string, number[]>()
        for (const s of result.slots) {
            const key = `${s.disciplina_id}|${s.dia_semana}`
            if (!byDiscDay.has(key)) byDiscDay.set(key, [])
            byDiscDay.get(key)!.push(s.indice_bloco)
        }

        for (const indices of byDiscDay.values()) {
            expect(indices.length).toBeLessThanOrEqual(2)
            if (indices.length < 2) continue
            const sorted = [...indices].sort((a, b) => a - b)
            for (let i = 1; i < sorted.length; i++) {
                expect(sorted[i]).toBe(sorted[i - 1] + 1)
            }
        }
    })

    it('nunca coloca 3 tempos da mesma disciplina no mesmo dia', () => {
        const disc: HorarioDisciplinaInput[] = [
            {
                id: 'mat',
                nome: 'Matemática',
                codigo: 'MAT',
                cargaSemanal: 8,
                professorId: 'prof-mat',
                professorNome: 'Prof Mat',
                kind: 'disciplina',
            },
        ]

        const result = gerarHorarioSemanal({
            config: configBase,
            turno: 'manhã',
            disciplinas: disc,
            aleatorio: false,
            respeitarNormativos: false,
        })

        const porDia = new Map<number, number>()
        for (const s of result.slots) {
            porDia.set(s.dia_semana, (porDia.get(s.dia_semana) || 0) + 1)
        }
        for (const n of porDia.values()) {
            expect(n).toBeLessThanOrEqual(2)
        }
    })
})
