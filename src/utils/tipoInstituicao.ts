/**
 * Gate de perfil institucional: MED (ensino geral) | IES | CFP.
 * Default MED preserva comportamento actual das escolas existentes.
 */

export type TipoInstituicao = 'MED' | 'IES' | 'CFP'

export const TIPO_INSTITUICAO_OPTIONS: Array<{
    value: TipoInstituicao
    label: string
    description: string
}> = [
    {
        value: 'MED',
        label: 'Ensino Geral (MED)',
        description: 'Ensino primário e secundário — trimestres, pautas e tutela DME/DPE.',
    },
    {
        value: 'IES',
        label: 'Ensino Superior (IES)',
        description: 'Graduação e pós-graduação — semestres, UC, TFC/dissertação.',
    },
    {
        value: 'CFP',
        label: 'Formação Profissional (CFP)',
        description: 'Centros de formação — edições, módulos e certificação.',
    },
]

function normalizeToken(value: string): string {
    return value
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
}

/** Resolve o tipo a partir de `escolas.configuracoes`. Default: MED. */
export function getTipoInstituicao(
    configuracoes?: Record<string, unknown> | null
): TipoInstituicao {
    const raw = configuracoes?.tipo_instituicao
    if (raw == null || raw === '') return 'MED'
    const t = normalizeToken(String(raw))
    if (t === 'ies' || t.includes('ensino_superior') || t.includes('universit')) return 'IES'
    if (t === 'cfp' || t.includes('formacao_profissional') || t.includes('inefop')) return 'CFP'
    if (t === 'med' || t.includes('ensino_geral')) return 'MED'
    return 'MED'
}

export function isMedInstituicao(configuracoes?: Record<string, unknown> | null): boolean {
    return getTipoInstituicao(configuracoes) === 'MED'
}

export function isIesInstituicao(configuracoes?: Record<string, unknown> | null): boolean {
    return getTipoInstituicao(configuracoes) === 'IES'
}

export function isCfpInstituicao(configuracoes?: Record<string, unknown> | null): boolean {
    return getTipoInstituicao(configuracoes) === 'CFP'
}

export function isHigherEdInstituicao(configuracoes?: Record<string, unknown> | null): boolean {
    const t = getTipoInstituicao(configuracoes)
    return t === 'IES' || t === 'CFP'
}

/** Label do período lectivo conforme o tipo. */
export function labelPeriodo(
    periodo: number,
    configuracoes?: Record<string, unknown> | null
): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'IES') return `${periodo}.º Semestre`
    if (tipo === 'CFP') return `Fase ${periodo}`
    return `${periodo}.º Trimestre`
}

export function labelDocente(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'CFP') return 'Formador'
    if (tipo === 'IES') return 'Docente'
    return 'Professor'
}

export function labelDocentes(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'CFP') return 'Formadores'
    if (tipo === 'IES') return 'Docentes'
    return 'Professores'
}

export function labelEstudante(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'CFP') return 'Formando'
    if (tipo === 'IES') return 'Estudante'
    return 'Aluno'
}

export function labelEstudantes(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'CFP') return 'Formandos'
    if (tipo === 'IES') return 'Estudantes'
    return 'Alunos'
}

export function labelUnidadeCurricular(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'CFP') return 'Módulo'
    if (tipo === 'IES') return 'Unidade Curricular'
    return 'Disciplina'
}

export function labelPeriodoLectivo(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'IES') return 'Semestre'
    if (tipo === 'CFP') return 'Fase'
    return 'Trimestre'
}

export function labelTurma(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'CFP') return 'Turma / Edição'
    if (tipo === 'IES') return 'Turma'
    return 'Turma'
}

export function labelInstituicao(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'CFP') return 'Centro de formação'
    if (tipo === 'IES') return 'Instituição'
    return 'Escola'
}

export function labelResponsavelContacto(configuracoes?: Record<string, unknown> | null): string {
    return isHigherEdInstituicao(configuracoes) ? 'Contacto de emergência' : 'Encarregado de Educação'
}

/** Placeholder do nome da turma conforme o subsistema. */
export function placeholderNomeTurma(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'IES') return 'Ex.: Direito — 1.º Ano A'
    if (tipo === 'CFP') return 'Ex.: Soldadura — Edição 2026/1'
    return 'Ex.: 10ª Classe A'
}

export function placeholderClasseAnterior(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'IES') return 'Ex.: 12.ª classe / Bacharelato'
    if (tipo === 'CFP') return 'Ex.: 9.ª classe / curso anterior'
    return '5ª Classe'
}

export function placeholderEscolaAnterior(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'IES') return 'Nome da instituição de origem'
    if (tipo === 'CFP') return 'Nome do centro / escola de origem'
    return 'Nome da escola de origem'
}

export function placeholderNomeEstudante(configuracoes?: Record<string, unknown> | null): string {
    return `Nome completo do ${labelEstudante(configuracoes).toLowerCase()}`
}

/** Níveis de ensino disponíveis no formulário de turma. */
export function niveisEnsinoOptions(
    configuracoes?: Record<string, unknown> | null
): Array<{ value: string; label: string }> {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'IES') {
        return [
            { value: 'Ensino Superior', label: 'Ensino Superior' },
            { value: 'Licenciatura', label: 'Licenciatura' },
            { value: 'Mestrado', label: 'Mestrado' },
            { value: 'Doutoramento', label: 'Doutoramento' },
            { value: 'Especialização', label: 'Especialização / Pós-graduação' },
        ]
    }
    if (tipo === 'CFP') {
        return [
            { value: 'Formação Profissional', label: 'Formação Profissional' },
            { value: 'Capacitação', label: 'Capacitação' },
            { value: 'Especialização', label: 'Especialização técnica' },
        ]
    }
    return [
        { value: 'Ensino Primário', label: 'Ensino Primário' },
        { value: 'Ensino Secundário', label: 'Ensino Secundário' },
        { value: 'Educação de Adultos', label: 'Educação de Adultos' },
    ]
}

export function defaultNivelEnsino(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'IES') return 'Ensino Superior'
    if (tipo === 'CFP') return 'Formação Profissional'
    return 'Ensino Primário'
}

/** Texto de ajuda curto para a escala de notas conforme o perfil. */
export function helpEscalaNotas(configuracoes?: Record<string, unknown> | null): string {
    const tipo = getTipoInstituicao(configuracoes)
    if (tipo === 'IES') return 'Escala habitual 0–20 no ensino superior angolano.'
    if (tipo === 'CFP') return 'Escala habitual 0–20 na formação profissional.'
    return 'Pública / Público-privada: Primário 1–10, Secundário 0–20.'
}

/** Perfil completo para IES/CFP (não exige tipo_escola MED). */
export function isPerfilInstituicaoCompleto(
    configuracoes?: Record<string, unknown> | null
): boolean {
    const cfg = configuracoes || {}
    const natureza = String(cfg.natureza || '')
    const naturezaOk =
        natureza === 'publica' || natureza === 'publico_privada' || natureza === 'privada'
    if (!cfg.perfil_configurado || !naturezaOk) return false

    const tipo = getTipoInstituicao(cfg)
    if (tipo === 'IES' || tipo === 'CFP') return true

    const tipoRaw = String(
        cfg.tipo_escola || cfg.tipo_escola_seed || cfg.tipo_estabelecimento || ''
    ).toLowerCase()
    return (
        tipoRaw.includes('primar') ||
        tipoRaw.includes('secund') ||
        tipoRaw.includes('complexo') ||
        tipoRaw.includes('misto')
    )
}
