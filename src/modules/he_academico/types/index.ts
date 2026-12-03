export type HeRegime = 'IES' | 'CFP'

export type HeCiclo =
    | 'BACHARELATO'
    | 'LICENCIATURA'
    | 'MESTRADO'
    | 'DOUTORAMENTO'
    | 'ESPECIALIZACAO'
    | 'CAPACITACAO'
    | 'CURSO_PROFISSIONAL'

export type HePacoteEstado = 'RASCUNHO' | 'PUBLICADO' | 'FECHADO'

export type HeComponenteTipoCalculo = 'trimestral' | 'anual' | 'custom'

export interface HeComponenteCatalogo {
    id: string
    escola_id: string
    nome: string
    codigo_componente: string
    peso_percentual: number
    ordem: number
    escala_minima: number
    escala_maxima: number
    obrigatorio: boolean
    is_calculated: boolean
    formula_expression?: string | null
    tipo_calculo: HeComponenteTipoCalculo
    ativo: boolean
    created_at: string
    updated_at: string
}

export type HeUnidadeTipo =
    | 'FACULDADE'
    | 'INSTITUTO'
    | 'ESCOLA_SUPERIOR'
    | 'DEPARTAMENTO'
    | 'OUTRO'

export interface HeUnidadeOrganica {
    id: string
    escola_id: string
    nome: string
    codigo: string
    tipo: HeUnidadeTipo
    ativo: boolean
    created_at: string
    updated_at: string
}

export interface HeCurso {
    id: string
    escola_id: string
    unidade_organica_id?: string | null
    nome: string
    codigo: string
    regime: HeRegime
    ciclo: HeCiclo
    duracao_meses?: number | null
    ativo: boolean
    created_at: string
    updated_at: string
    he_unidades_organicas?: Pick<HeUnidadeOrganica, 'id' | 'nome' | 'codigo'> | null
}

export interface HePacote {
    id: string
    escola_id: string
    curso_id: string
    ano_lectivo: string
    periodo: number
    nome: string
    estado: HePacoteEstado
    turma_id?: string | null
    created_at: string
    updated_at: string
    he_cursos?: Pick<HeCurso, 'id' | 'nome' | 'codigo' | 'regime'> | null
}

export interface HePacoteItem {
    id: string
    pacote_id: string
    codigo_uc: string
    nome: string
    ordem: number
    carga_horaria?: number | null
    carga_teorica?: number | null
    carga_pratica?: number | null
    professor_id: string
    disciplina_id?: string | null
    created_at: string
    updated_at: string
    professores?: { id: string; nome_completo: string } | null
}

export const HE_CICLO_LABELS: Record<HeCiclo, string> = {
    BACHARELATO: 'Bacharelato',
    LICENCIATURA: 'Licenciatura',
    MESTRADO: 'Mestrado',
    DOUTORAMENTO: 'Doutoramento',
    ESPECIALIZACAO: 'Especialização',
    CAPACITACAO: 'Capacitação',
    CURSO_PROFISSIONAL: 'Curso profissional',
}

export const HE_CICLOS_IES: HeCiclo[] = [
    'BACHARELATO',
    'LICENCIATURA',
    'MESTRADO',
    'DOUTORAMENTO',
    'ESPECIALIZACAO',
]

export const HE_CICLOS_CFP: HeCiclo[] = ['CURSO_PROFISSIONAL', 'CAPACITACAO', 'ESPECIALIZACAO']
