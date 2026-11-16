/**
 * Modelos oficiais — Decreto Presidencial n.º 28/22
 * Diário da República I Série n.º 18 de 27/01/2022, p. 977 e ss.
 *
 * Anexo I  — Indicadores e Coeficiente de Reparação (CR) · Art. 19.º n.º 1
 * Anexo II — Ficha trimestral (Educador / Professor) · Art. 17.º n.º 3
 * Anexo III — Ficha anual (Educador / Professor) · Art. 17.º n.º 3
 * Anexo IV — Ficha Técnico Pedagógico / Especialista Admin. · Art. 17.º n.º 3
 */

import type {
    GraduacaoIndicador,
    InstrumentoCodigo,
    PeriodoAvaliacao,
} from '../types'

export type AnexoCodigo = 'I' | 'II' | 'III' | 'IV'

export interface IndicadorOficialDef {
    codigo: string
    nome: string
    /** Coeficiente de Reparação (CR) — Anexo I */
    cr: number
    ordem: number
    /** Descrição geral do indicador (quando o modelo a traz). */
    descricao?: string
    /** Descritores por graduação 5 | 10 | 15 | 20 */
    descritores: Record<GraduacaoIndicador, string>
}

/** Anexo I a) — Educador de Infância / Professor (CR oficiais). */
export const INDICADORES_DOCENTE_OFICIAIS: IndicadorOficialDef[] = [
    {
        codigo: 'QUALIDADE_EA',
        nome: 'Qualidade do processo de Ensino e Aprendizagem',
        cr: 0.2,
        ordem: 1,
        descricao:
            'Avalia os conhecimentos teóricos e práticos relacionados com a preparação da acção didáctica.',
        descritores: {
            5: 'Não planifica os conteúdos; não se esforça por cumprir a matéria programada; leccionou apenas 25% das aulas previstas.',
            10: 'Planifica às vezes; esforça-se pouco por cumprir a matéria programada; leccionou 50% das aulas previstas.',
            15: 'Planifica a matéria com regularidade; esforça-se por cumprir a matéria programada; leccionou até 75% da matéria programada.',
            20: 'Planifica sempre os conteúdos; esforça-se significativamente por cumprir a matéria programada; leccionou 100% da matéria programada.',
        },
    },
    {
        codigo: 'PROGRESSO_ALUNO',
        nome: 'Progresso do aluno ou desenvolvimento do aluno',
        cr: 0.3,
        ordem: 2,
        descricao:
            'O trabalho do professor resulta no progresso aceitável e mensurável do aluno em termos de capacidade de leitura, escrita, cálculo e reflexão.',
        descritores: {
            5: 'O trabalho do professor não resulta num crescimento aceitável do aluno; o nível de aprendizagem é muito fraco.',
            10: 'O trabalho do professor resulta num crescimento lento do aluno; o nível de aprendizagem é regular.',
            15: 'O trabalho do professor resulta num progresso aceitável e mensurável do desenvolvimento do aluno; o nível de aprendizagem é bom.',
            20: 'O trabalho do professor resulta num elevado nível de aproveitamento de todos os alunos; o nível de aprendizagem é muito bom.',
        },
    },
    {
        codigo: 'RESPONSABILIDADE',
        nome: 'Responsabilidade',
        cr: 0.2,
        ordem: 3,
        descricao:
            'Avalia a capacidade de prever, julgar e assumir as consequências dos actos e o dever patriótico.',
        descritores: {
            5: 'Normalmente não cumpre as normas disciplinares; falta capacidade de prever, julgar e assumir consequências; pouco sentido patriótico; atrasa e falta muito; quase nunca entrega trabalhos.',
            10: 'Normalmente falta disciplina e responsabilidade; atrasa e falta algumas vezes; entrega trabalhos sob pressão.',
            15: 'É disciplinado e assume as responsabilidades inerentes ao cargo; quase nunca atrasa e falta pouco; entrega trabalhos no prazo.',
            20: 'É muito disciplinado, assume plenamente as responsabilidades e manifesta elevado sentido patriótico; não atrasa nem falta; entrega trabalhos antes do prazo.',
        },
    },
    {
        codigo: 'APERFEICOAMENTO',
        nome: 'Aperfeiçoamento profissional e inovação pedagógica',
        cr: 0.1,
        ordem: 4,
        descricao:
            'Avalia o interesse em melhorar conhecimentos profissionais, corrigir pontos fracos e procurar soluções sem intervenção superior.',
        descritores: {
            5: 'Revela pouco interesse em adquirir novos conhecimentos; não participa em acções de formação; resiste à mudança; não ultrapassa a rotina.',
            10: 'Revela algum interesse em aumentar conhecimentos e melhorar o trabalho, mas hesita em situações pouco frequentes; resultados nem sempre adequados ou atempados.',
            15: 'Revela interesse em aumentar conhecimentos e melhorar o trabalho; participa em algumas acções de formação; adapta-se a novas exigências; sugestões normalmente adequadas e atempadas.',
            20: 'Revela interesse metódico e sistemático em melhorar conhecimentos e qualidade do trabalho; excelente adaptação à mudança; desenvolve novos métodos; soluções sempre adequadas e atempadas.',
        },
    },
    {
        codigo: 'RELACOES_HUMANAS',
        nome: 'Relações Humanas',
        cr: 0.2,
        ordem: 5,
        descricao:
            'Avalia a facilidade de estabelecer e manter boas relações, criar bom ambiente de trabalho e cooperar em grupo.',
        descritores: {
            5: 'Provoca atritos com frequência e contribui pouco para um bom ambiente de trabalho.',
            10: 'Contribui pouco para um bom ambiente; dificuldade em relacionar-se com colegas, alunos e encarregados; integração fraca; quase sempre passivo em trabalho de grupo.',
            15: 'Contribui sempre para um bom ambiente; relações cordiais com colegas, alunos e encarregados; integra-se com espírito de cooperação quando solicitado.',
            20: 'A sua forma de estar incentiva sempre um bom ambiente de trabalho; integra-se com grande facilidade no grupo e intervém com eficiência no desenvolvimento harmonioso do trabalho.',
        },
    },
]

/** Anexo I b) — Técnicos Pedagógicos e Especialistas da Administração. */
export const INDICADORES_TECNICO_OFICIAIS: IndicadorOficialDef[] = [
    {
        codigo: 'ANALISE_PROFISSIONAL',
        nome: 'Capacidade de análise profissional',
        cr: 0.1,
        ordem: 1,
        descritores: {
            5: 'Fraca capacidade de análise',
            10: 'Capacidade de análise razoável',
            15: 'Boa capacidade de análise',
            20: 'Excelente capacidade de análise',
        },
    },
    {
        codigo: 'INTERESSE',
        nome: 'Interesse',
        cr: 0.1,
        ordem: 2,
        descritores: {
            5: 'Desinteressado e fraco envolvimento no trabalho',
            10: 'Revela pouco interesse no trabalho',
            15: 'Revela algum interesse sistemático no trabalho',
            20: 'Revela muito interesse metódico e sistemático no trabalho',
        },
    },
    {
        codigo: 'CONHECIMENTOS',
        nome: 'Conhecimentos ligados ao trabalho',
        cr: 0.1,
        ordem: 3,
        descritores: {
            5: 'Não tem conhecimentos ligados ao trabalho',
            10: 'Poucos conhecimentos ligados ao trabalho',
            15: 'Bons conhecimentos ligados ao trabalho',
            20: 'Excelentes conhecimentos ligados ao trabalho',
        },
    },
    {
        codigo: 'ORGANIZACAO',
        nome: 'Organização',
        cr: 0.1,
        ordem: 4,
        descritores: {
            5: 'Desorganizado e irresponsável',
            10: 'Pouco organizado e pouca responsabilidade',
            15: 'Organizado e com grande sentido de responsabilidade',
            20: 'Muito organizado e elevado sentido de responsabilidade',
        },
    },
    {
        codigo: 'SIGILO',
        nome: 'Sigilo Profissional',
        cr: 0.1,
        ordem: 5,
        descritores: {
            5: 'Não tem sigilo',
            10: 'Pouco sigiloso',
            15: 'Sigiloso',
            20: 'Muito sigiloso',
        },
    },
    {
        codigo: 'CRIATIVIDADE',
        nome: 'Criatividade',
        cr: 0.1,
        ordem: 6,
        descritores: {
            5: 'Não tem criatividade',
            10: 'Pouco criativo',
            15: 'Muito criativo',
            20: 'Altamente criativo',
        },
    },
    {
        codigo: 'RELACIONAMENTO',
        nome: 'Relacionamento interpessoal',
        cr: 0.1,
        ordem: 7,
        descritores: {
            5: 'Provoca atritos com frequência; não incentiva ambiente de trabalho',
            10: 'Pouco interactivo e incentiva mau ambiente de trabalho',
            15: 'Interactivo e incentiva bom ambiente de trabalho',
            20: 'Muito interactivo e incentiva excelente ambiente de trabalho',
        },
    },
    {
        codigo: 'ATENCAO',
        nome: 'Atenção',
        cr: 0.1,
        ordem: 8,
        descritores: {
            5: 'Não tem atenção no trabalho',
            10: 'Pouca atenção no trabalho',
            15: 'Muita atenção no trabalho',
            20: 'Excelente atenção no trabalho',
        },
    },
    {
        codigo: 'PONTUALIDADE_ASSIDUIDADE',
        nome: 'Pontualidade e Assiduidade',
        cr: 0.1,
        ordem: 9,
        descritores: {
            5: 'Falta e atrasa muito',
            10: 'Falta e atrasa frequentemente',
            15: 'Falta e atrasa poucas vezes',
            20: 'Pontual e assíduo',
        },
    },
    {
        codigo: 'DISCIPLINA',
        nome: 'Disciplina',
        cr: 0.1,
        ordem: 10,
        descritores: {
            5: 'Indisciplinado',
            10: 'Ocasionalmente disciplinado',
            15: 'Disciplinado',
            20: 'Exemplar',
        },
    },
]

export function indicadoresOficiaisPorInstrumento(
    instrumento: InstrumentoCodigo,
): IndicadorOficialDef[] {
    return instrumento === 'FICHA_TECNICO_ADMIN'
        ? INDICADORES_TECNICO_OFICIAIS
        : INDICADORES_DOCENTE_OFICIAIS
}

export function findIndicadorOficial(
    instrumento: InstrumentoCodigo,
    codigo: string,
): IndicadorOficialDef | undefined {
    return indicadoresOficiaisPorInstrumento(instrumento).find(i => i.codigo === codigo)
}

/** CR no formato oficial português (0,2). */
export function formatCr(cr: number): string {
    return Number(cr).toLocaleString('pt-AO', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 4,
    })
}

export function tituloFichaOficial(
    anexo: Exclude<AnexoCodigo, 'I'>,
): string {
    if (anexo === 'II') {
        return 'FICHA DE AVALIAÇÃO DE DESEMPENHO TRIMESTRAL DO EDUCADOR DE INFÂNCIA E DO PROFESSOR DO ENSINO PRIMÁRIO E SECUNDÁRIO'
    }
    if (anexo === 'III') {
        return 'FICHA DE AVALIAÇÃO DE DESEMPENHO ANUAL DO EDUCADOR DE INFÂNCIA E DO PROFESSOR DO ENSINO PRIMÁRIO E SECUNDÁRIO'
    }
    return 'FICHA DE AVALIAÇÃO DE DESEMPENHO DO TÉCNICO PEDAGÓGICO E ESPECIALISTA DA ADMINISTRAÇÃO DA EDUCAÇÃO'
}

export function naturezaAnexo(anexo: Exclude<AnexoCodigo, 'I'>): string {
    if (anexo === 'IV') {
        return 'Técnico Pedagógico / Especialista da Administração da Educação'
    }
    return 'Educador de Infância / Professor do Ensino Primário e Secundário'
}

/**
 * Anexo II = trimestral docente · Anexo III = anual docente · Anexo IV = técnico/admin.
 * (Não distinguir Educador vs Professor — o modelo ministerial é o mesmo.)
 */
export function resolveAnexoCodigo(params: {
    instrumento: InstrumentoCodigo
    periodo: PeriodoAvaliacao
}): Exclude<AnexoCodigo, 'I'> {
    if (params.instrumento === 'FICHA_TECNICO_ADMIN') return 'IV'
    return params.periodo === 'ANUAL' ? 'III' : 'II'
}
