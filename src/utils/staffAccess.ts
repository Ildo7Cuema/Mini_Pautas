/**
 * School staff access profiles (login via secretarios + tipo_perfil SECRETARIO).
 *
 * Internal codes keep DIRECTOR_* / TECNICO_SECRETARIA for DB / RLS / invites.
 * Display labels adapt to the institutional profile (MED | IES | CFP).
 *
 * - MED: Subdirector Pedagógico / Administrativo (organização escolar MED)
 * - IES: Vice-Reitor(a) Académico / Administrativo (ensino superior)
 * - CFP: Coordenador Pedagógico / Director Administrativo (formação profissional)
 */

import {
    getTipoInstituicao,
    isHigherEdInstituicao,
    type TipoInstituicao,
} from './tipoInstituicao'

export type StaffLoginCargo =
    | 'TECNICO_SECRETARIA'
    | 'DIRECTOR_PEDAGOGICO'
    | 'DIRECTOR_ADMINISTRATIVO'

/** @deprecated Prefer getStaffCargoLabel(cargo, configuracoes) — MED default. */
export const STAFF_CARGO_LABELS: Record<StaffLoginCargo, string> = {
    TECNICO_SECRETARIA: 'Técnico de Secretaria',
    DIRECTOR_PEDAGOGICO: 'Subdirector Pedagógico',
    DIRECTOR_ADMINISTRATIVO: 'Subdirector Administrativo',
}

const STAFF_CARGO_LABELS_BY_TIPO: Record<TipoInstituicao, Record<StaffLoginCargo, string>> = {
    MED: {
        DIRECTOR_PEDAGOGICO: 'Subdirector Pedagógico',
        DIRECTOR_ADMINISTRATIVO: 'Subdirector Administrativo',
        TECNICO_SECRETARIA: 'Técnico de Secretaria',
    },
    IES: {
        DIRECTOR_PEDAGOGICO: 'Vice-Reitor(a) Académico',
        DIRECTOR_ADMINISTRATIVO: 'Vice-Reitor(a) Administrativo',
        TECNICO_SECRETARIA: 'Secretário(a)-Geral',
    },
    CFP: {
        DIRECTOR_PEDAGOGICO: 'Coordenador(a) Pedagógico',
        DIRECTOR_ADMINISTRATIVO: 'Director(a) Administrativo',
        TECNICO_SECRETARIA: 'Secretário(a) do Centro',
    },
}

const STAFF_AREA_LABELS_BY_TIPO: Record<TipoInstituicao, Record<StaffLoginCargo, string>> = {
    MED: {
        DIRECTOR_PEDAGOGICO: 'Área Pedagógica',
        DIRECTOR_ADMINISTRATIVO: 'Área Administrativa',
        TECNICO_SECRETARIA: 'Área de Secretaria',
    },
    IES: {
        DIRECTOR_PEDAGOGICO: 'Área Académica',
        DIRECTOR_ADMINISTRATIVO: 'Área Administrativa',
        TECNICO_SECRETARIA: 'Secretaria-Geral',
    },
    CFP: {
        DIRECTOR_PEDAGOGICO: 'Área Pedagógica / Formação',
        DIRECTOR_ADMINISTRATIVO: 'Área Administrativa',
        TECNICO_SECRETARIA: 'Secretaria',
    },
}

/** @deprecated Prefer getStaffAreaLabel(cargo, configuracoes) */
export const STAFF_AREA_LABELS: Record<StaffLoginCargo, string> = STAFF_AREA_LABELS_BY_TIPO.MED

/** Module names shown in menus for each cargo (user-facing) — MED default */
export const STAFF_AREA_MODULES: Record<StaffLoginCargo, string[]> = {
    DIRECTOR_PEDAGOGICO: [
        'Dashboard',
        'Turmas',
        'Relatórios',
        'Avaliação de Desempenho',
        'Minha avaliação',
        'Matrículas',
        'Configurações',
    ],
    DIRECTOR_ADMINISTRATIVO: [
        'Dashboard',
        'Professores',
        'Pagamentos',
        'Turmas',
        'Avaliação de Desempenho',
        'Minha avaliação',
        'Matrículas',
        'Configurações',
    ],
    TECNICO_SECRETARIA: ['Dashboard', 'Pagamentos', 'Minha avaliação', 'Configurações'],
}

function resolveTipo(configuracoes?: Record<string, unknown> | null): TipoInstituicao {
    return getTipoInstituicao(configuracoes)
}

export function normalizeStaffCargo(cargo?: string | null): StaffLoginCargo {
    if (cargo === 'DIRECTOR_PEDAGOGICO') return 'DIRECTOR_PEDAGOGICO'
    if (cargo === 'DIRECTOR_ADMINISTRATIVO') return 'DIRECTOR_ADMINISTRATIVO'
    if (cargo === 'TECNICO_SECRETARIA') return 'TECNICO_SECRETARIA'
    return 'TECNICO_SECRETARIA'
}

export function getStaffCargoLabel(
    cargo?: string | null,
    configuracoes?: Record<string, unknown> | null
): string {
    const tipo = resolveTipo(configuracoes)
    return STAFF_CARGO_LABELS_BY_TIPO[tipo][normalizeStaffCargo(cargo)]
}

export function getStaffAreaLabel(
    cargo?: string | null,
    configuracoes?: Record<string, unknown> | null
): string {
    const tipo = resolveTipo(configuracoes)
    return STAFF_AREA_LABELS_BY_TIPO[tipo][normalizeStaffCargo(cargo)]
}

export function getStaffAreaModules(
    cargo?: string | null,
    configuracoes?: Record<string, unknown> | null
): string[] {
    const c = normalizeStaffCargo(cargo)
    const tipo = resolveTipo(configuracoes)
    const isHE = tipo === 'IES' || tipo === 'CFP'

    if (c === 'DIRECTOR_PEDAGOGICO') {
        if (tipo === 'IES') {
            return [
                'Dashboard',
                'Cursos',
                'Pacotes',
                'Inscrições',
                'Trabalhos finais',
                'Turmas / Cadastro',
                'Notas',
                'Relatórios',
                'Avaliação de Desempenho',
                'Minha avaliação',
                'Configurações',
            ]
        }
        if (tipo === 'CFP') {
            return [
                'Dashboard',
                'Cursos',
                'Pacotes',
                'Inscrições',
                'Turmas / Cadastro',
                'Notas',
                'Relatórios',
                'Avaliação de Desempenho',
                'Minha avaliação',
                'Configurações',
            ]
        }
        return STAFF_AREA_MODULES.DIRECTOR_PEDAGOGICO
    }

    if (c === 'DIRECTOR_ADMINISTRATIVO') {
        if (isHE) {
            return [
                'Dashboard',
                tipo === 'CFP' ? 'Formadores' : 'Docentes',
                'Pagamentos',
                'Turmas / Cadastro',
                'Avaliação de Desempenho',
                'Minha avaliação',
                'Configurações',
            ]
        }
        return STAFF_AREA_MODULES.DIRECTOR_ADMINISTRATIVO
    }

    return STAFF_AREA_MODULES.TECNICO_SECRETARIA
}

export function formatStaffAccessSummary(
    cargo?: string | null,
    configuracoes?: Record<string, unknown> | null
): string {
    const area = getStaffAreaLabel(cargo, configuracoes)
    const modules = getStaffAreaModules(cargo, configuracoes)
    return `${area}: ${modules.join(', ')}`
}

export function getStaffDepartamentoDefault(
    cargo?: string | null,
    configuracoes?: Record<string, unknown> | null
): string {
    const c = normalizeStaffCargo(cargo)
    const tipo = resolveTipo(configuracoes)
    if (c === 'DIRECTOR_PEDAGOGICO') {
        if (tipo === 'IES') return 'Vice-Reitoria Académica'
        if (tipo === 'CFP') return 'Coordenação Pedagógica'
        return 'Direcção Pedagógica'
    }
    if (c === 'DIRECTOR_ADMINISTRATIVO') {
        if (tipo === 'IES') return 'Vice-Reitoria Administrativa'
        if (tipo === 'CFP') return 'Direcção Administrativa'
        return 'Direcção Administrativa'
    }
    if (tipo === 'IES') return 'Secretaria-Geral'
    if (tipo === 'CFP') return 'Secretaria'
    return 'Secretaria'
}

/** Subcategorias HR (sem login obrigatório) conforme o subsistema. */
export function getStaffSubcategoriasPorCategoria(
    configuracoes?: Record<string, unknown> | null
): Record<string, { value: string; label: string }[]> {
    const tipo = resolveTipo(configuracoes)
    const ped = getStaffCargoLabel('DIRECTOR_PEDAGOGICO', configuracoes)
    const adm = getStaffCargoLabel('DIRECTOR_ADMINISTRATIVO', configuracoes)
    const tec = getStaffCargoLabel('TECNICO_SECRETARIA', configuracoes)

    if (tipo === 'IES') {
        return {
            DIRECAO: [
                { value: 'DIRECTOR_PEDAGOGICO', label: ped },
                { value: 'DIRECTOR_ADMINISTRATIVO', label: adm },
                { value: 'DIRECTOR_GERAL', label: 'Reitor(a) / Director(a)-Geral' },
            ],
            COORDENACAO: [
                { value: 'COORDENADOR_CURSO', label: 'Coordenador(a) de Curso' },
                { value: 'COORDENADOR_DEPARTAMENTO', label: 'Chefe de Departamento' },
                { value: 'COORDENADOR_PEDAGOGICO', label: 'Coordenador(a) Académico' },
                { value: 'COORDENADOR_TURNO', label: 'Coordenador(a) de Turno' },
            ],
            ADMINISTRATIVO: [
                { value: 'TECNICO_SECRETARIA', label: tec },
                { value: 'AUXILIAR_ADMINISTRATIVO', label: 'Auxiliar Administrativo' },
                { value: 'RECEPCIONISTA', label: 'Recepcionista' },
                { value: 'TESOUREIRO', label: 'Tesoureiro(a)' },
            ],
            APOIO: [
                { value: 'AUXILIAR_LIMPEZA', label: 'Auxiliar de Limpeza' },
                { value: 'SEGURANCA', label: 'Segurança' },
                { value: 'MOTORISTA', label: 'Motorista' },
                { value: 'CONTINUO', label: 'Contínuo' },
                { value: 'JARDINEIRO', label: 'Jardineiro' },
            ],
        }
    }

    if (tipo === 'CFP') {
        return {
            DIRECAO: [
                { value: 'DIRECTOR_PEDAGOGICO', label: ped },
                { value: 'DIRECTOR_ADMINISTRATIVO', label: adm },
                { value: 'DIRECTOR_GERAL', label: 'Director(a) do Centro' },
            ],
            COORDENACAO: [
                { value: 'COORDENADOR_CURSO', label: 'Coordenador(a) de Curso' },
                { value: 'COORDENADOR_MODULO', label: 'Coordenador(a) de Módulo' },
                { value: 'COORDENADOR_PEDAGOGICO', label: 'Coordenador(a) de Formação' },
                { value: 'COORDENADOR_TURNO', label: 'Coordenador(a) de Turno' },
            ],
            ADMINISTRATIVO: [
                { value: 'TECNICO_SECRETARIA', label: tec },
                { value: 'AUXILIAR_ADMINISTRATIVO', label: 'Auxiliar Administrativo' },
                { value: 'RECEPCIONISTA', label: 'Recepcionista' },
                { value: 'TESOUREIRO', label: 'Tesoureiro(a)' },
            ],
            APOIO: [
                { value: 'AUXILIAR_LIMPEZA', label: 'Auxiliar de Limpeza' },
                { value: 'SEGURANCA', label: 'Segurança' },
                { value: 'MOTORISTA', label: 'Motorista' },
                { value: 'CONTINUO', label: 'Contínuo' },
                { value: 'JARDINEIRO', label: 'Jardineiro' },
            ],
        }
    }

    return {
        DIRECAO: [
            { value: 'DIRECTOR_PEDAGOGICO', label: ped },
            { value: 'DIRECTOR_ADMINISTRATIVO', label: adm },
            { value: 'DIRECTOR_GERAL', label: 'Subdirector Geral' },
        ],
        COORDENACAO: [
            { value: 'COORDENADOR_CLASSE', label: 'Coordenador de Classe' },
            { value: 'COORDENADOR_DISCIPLINA', label: 'Coordenador de Disciplina' },
            { value: 'COORDENADOR_PEDAGOGICO', label: 'Coordenador Pedagógico' },
            { value: 'COORDENADOR_TURNO', label: 'Coordenador de Turno' },
        ],
        ADMINISTRATIVO: [
            { value: 'TECNICO_SECRETARIA', label: tec },
            { value: 'AUXILIAR_ADMINISTRATIVO', label: 'Auxiliar Administrativo' },
            { value: 'RECEPCIONISTA', label: 'Recepcionista' },
            { value: 'TESOUREIRO', label: 'Tesoureiro' },
        ],
        APOIO: [
            { value: 'AUXILIAR_LIMPEZA', label: 'Auxiliar de Limpeza' },
            { value: 'SEGURANCA', label: 'Segurança' },
            { value: 'MOTORISTA', label: 'Motorista' },
            { value: 'CONTINUO', label: 'Contínuo' },
            { value: 'JARDINEIRO', label: 'Jardineiro' },
        ],
    }
}

export function isDirectorPedagogico(cargo?: string | null): boolean {
    return normalizeStaffCargo(cargo) === 'DIRECTOR_PEDAGOGICO'
}

export function isDirectorAdministrativo(cargo?: string | null): boolean {
    return normalizeStaffCargo(cargo) === 'DIRECTOR_ADMINISTRATIVO'
}

export function isTecnicoSecretaria(cargo?: string | null): boolean {
    return normalizeStaffCargo(cargo) === 'TECNICO_SECRETARIA'
}

/** Tuition / payments operational area */
export function staffCanManagePayments(cargo?: string | null): boolean {
    const c = normalizeStaffCargo(cargo)
    return c === 'TECNICO_SECRETARIA' || c === 'DIRECTOR_ADMINISTRATIVO'
}

/** Pedagogical reports, pautas, class oversight */
export function staffCanAccessPedagogical(cargo?: string | null): boolean {
    return normalizeStaffCargo(cargo) === 'DIRECTOR_PEDAGOGICO'
}

/** Class list / student admin context */
export function staffCanAccessClasses(cargo?: string | null): boolean {
    const c = normalizeStaffCargo(cargo)
    return c === 'DIRECTOR_PEDAGOGICO' || c === 'DIRECTOR_ADMINISTRATIVO'
}

/** Year transitions / matrículas MED */
export function staffCanAccessMatriculas(
    cargo?: string | null,
    configuracoes?: Record<string, unknown> | null
): boolean {
    if (isHigherEdInstituicao(configuracoes)) return false
    const c = normalizeStaffCargo(cargo)
    return c === 'DIRECTOR_PEDAGOGICO' || c === 'DIRECTOR_ADMINISTRATIVO'
}

/** Cadastro e gestão de professores (área administrativa) */
export function staffCanManageTeachers(cargo?: string | null): boolean {
    return normalizeStaffCargo(cargo) === 'DIRECTOR_ADMINISTRATIVO'
}

/** Pages allowed for a staff login cargo */
export function staffAllowedPages(
    cargo?: string | null,
    configuracoes?: Record<string, unknown> | null
): string[] {
    const c = normalizeStaffCargo(cargo)
    const base = ['dashboard', 'settings']
    const propriaAvaliacao = ['minhas-avaliacoes']
    const isHE = isHigherEdInstituicao(configuracoes)
    const tipo = resolveTipo(configuracoes)

    if (c === 'DIRECTOR_PEDAGOGICO') {
        if (isHE) {
            const hePages = [
                ...base,
                'he-cursos',
                'he-avaliacao',
                'he-pacotes',
                'he-inscricoes',
                'classes',
                'class-details',
                'grades',
                'reports',
                'avaliacao-desempenho',
                'avaliacao-desempenho-mapa',
                ...propriaAvaliacao,
            ]
            if (tipo === 'IES') hePages.splice(5, 0, 'he-trabalhos-finais')
            return hePages
        }
        return [
            ...base,
            'classes',
            'class-details',
            'reports',
            'matriculas',
            'grades',
            'avaliacao-desempenho',
            'avaliacao-desempenho-mapa',
            ...propriaAvaliacao,
        ]
    }
    if (c === 'DIRECTOR_ADMINISTRATIVO') {
        if (isHE) {
            return [
                ...base,
                'teachers',
                'propinas',
                'tuition',
                'classes',
                'class-details',
                'avaliacao-desempenho',
                'avaliacao-desempenho-mapa',
                ...propriaAvaliacao,
            ]
        }
        return [
            ...base,
            'teachers',
            'propinas',
            'tuition',
            'classes',
            'class-details',
            'matriculas',
            'avaliacao-desempenho',
            'avaliacao-desempenho-mapa',
            ...propriaAvaliacao,
        ]
    }
    return [...base, 'propinas', 'tuition', ...propriaAvaliacao]
}

export function staffCanOpenPage(
    cargo: string | null | undefined,
    page: string,
    configuracoes?: Record<string, unknown> | null
): boolean {
    return staffAllowedPages(cargo, configuracoes).includes(page)
}

/** Invite URL for staff login registration (perfil reflected on the welcome page) */
export function buildStaffInviteLink(
    origin: string,
    email: string,
    cargo?: string | null
): string {
    const params = new URLSearchParams()
    params.set('email', email)
    const normalized = normalizeStaffCargo(cargo)
    params.set('cargo', normalized)
    return `${origin}/register-secretary?${params.toString()}`
}

/** Resolve cargo from invite URL param or free-text HR values */
export function resolveStaffCargoFromInvite(
    cargoParam?: string | null,
    subcategoria?: string | null,
    cargoField?: string | null
): StaffLoginCargo {
    const fromParam = (cargoParam || '').trim().toUpperCase()
    if (
        fromParam === 'DIRECTOR_PEDAGOGICO' ||
        fromParam === 'DIRECTOR_ADMINISTRATIVO' ||
        fromParam === 'TECNICO_SECRETARIA'
    ) {
        return fromParam
    }
    const sub = (subcategoria || '').trim().toUpperCase()
    if (sub === 'SECRETARIO') return 'TECNICO_SECRETARIA'
    if (
        sub === 'DIRECTOR_PEDAGOGICO' ||
        sub === 'DIRECTOR_ADMINISTRATIVO' ||
        sub === 'TECNICO_SECRETARIA'
    ) {
        return sub
    }
    const field = (cargoField || '').trim().toUpperCase()
    if (
        field === 'DIRECTOR_PEDAGOGICO' ||
        field === 'DIRECTOR_ADMINISTRATIVO' ||
        field === 'TECNICO_SECRETARIA'
    ) {
        return field
    }
    const raw = cargoField || ''
    if (
        /pedag[oó]gic|acad[eé]mic|vice-?reitor.*acad|coordenador.*pedag|coordenador.*forma/i.test(
            raw
        ) &&
        /director|diretor|subdirector|subdiretor|vice-?reitor|coordenador/i.test(raw)
    ) {
        return 'DIRECTOR_PEDAGOGICO'
    }
    if (
        /administrativ|vice-?reitor.*admin/i.test(raw) &&
        /director|diretor|subdirector|subdiretor|vice-?reitor/i.test(raw)
    ) {
        return 'DIRECTOR_ADMINISTRATIVO'
    }
    if (/t[eé]cnico.*secretaria|secretaria-?geral|secret[aá]rio/i.test(raw)) {
        return 'TECNICO_SECRETARIA'
    }
    return normalizeStaffCargo(null)
}

/** All known display labels for a role (any tipo) — for matching existing records. */
export function getAllStaffCargoLabelVariants(role: StaffLoginCargo): string[] {
    const labels = new Set<string>()
    for (const tipo of Object.keys(STAFF_CARGO_LABELS_BY_TIPO) as TipoInstituicao[]) {
        labels.add(STAFF_CARGO_LABELS_BY_TIPO[tipo][role])
    }
    if (role === 'DIRECTOR_PEDAGOGICO') {
        labels.add('Director Pedagógico')
        labels.add('Diretor Pedagógico')
        labels.add('Subdirector Pedagógico')
    }
    if (role === 'DIRECTOR_ADMINISTRATIVO') {
        labels.add('Director Administrativo')
        labels.add('Diretor Administrativo')
        labels.add('Subdirector Administrativo')
    }
    return [...labels]
}
