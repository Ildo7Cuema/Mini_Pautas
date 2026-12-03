/**
 * Catálogo da seed IES / CFP (ensino superior e formação profissional).
 */
import { ANO_LECTIVO, SEED_PASSWORD, seedEmail } from './_shared.mjs'
import {
    buildPersonName,
    buildStudentSeed,
    classificacaoFromNota,
    buildGradeValue,
} from './catalog.mjs'

export const HE_STUDENTS_PER_TURMA = 12

/** Componentes por período (semestre IES / fase CFP). */
/** Fallback alinhado a ensure_he_componentes_catalogo (IES). CFP usa rótulo EX distinto na RPC. */
export const HE_COMPONENTES = [
    {
        nome: 'Avaliação Contínua',
        codigo_componente: 'AC',
        peso_percentual: 40,
        ordem: 1,
        is_calculated: false,
    },
    {
        nome: 'Exame / Avaliação Final',
        codigo_componente: 'EX',
        peso_percentual: 60,
        ordem: 2,
        is_calculated: false,
    },
    {
        nome: 'Nota Final do Período',
        codigo_componente: 'NF',
        peso_percentual: 100,
        ordem: 3,
        is_calculated: true,
        formula_expression: '(AC * 0.4) + (EX * 0.6)',
        tipo_calculo: 'trimestral',
    },
]

const UCS_DIREITO = [
    { nome: 'Introdução ao Direito', codigo: 'DIR101', carga: 60, ordem: 1 },
    { nome: 'Direito Constitucional', codigo: 'DIR102', carga: 75, ordem: 2 },
    { nome: 'Teoria Geral do Estado', codigo: 'DIR103', carga: 45, ordem: 3 },
    { nome: 'Metodologia Jurídica', codigo: 'DIR104', carga: 45, ordem: 4 },
]

const UCS_GESTAO = [
    { nome: 'Introdução à Gestão', codigo: 'GES101', carga: 60, ordem: 1 },
    { nome: 'Contabilidade Geral', codigo: 'GES102', carga: 75, ordem: 2 },
    { nome: 'Economia Política', codigo: 'GES103', carga: 60, ordem: 3 },
    { nome: 'Matemática Aplicada', codigo: 'GES104', carga: 60, ordem: 4 },
]

const UCS_INFO = [
    { nome: 'Programação I', codigo: 'INF201', carga: 75, ordem: 1 },
    { nome: 'Bases de Dados', codigo: 'INF202', carga: 60, ordem: 2 },
    { nome: 'Redes de Computadores', codigo: 'INF203', carga: 60, ordem: 3 },
    { nome: 'Engenharia de Software', codigo: 'INF204', carga: 75, ordem: 4 },
]

const MODULOS_SOLDADURA = [
    { nome: 'Segurança no Trabalho', codigo: 'SOL01', carga: 40, ordem: 1 },
    { nome: 'Soldadura Eléctrica', codigo: 'SOL02', carga: 80, ordem: 2 },
    { nome: 'Soldadura TIG/MIG', codigo: 'SOL03', carga: 80, ordem: 3 },
    { nome: 'Leitura de Desenhos Técnicos', codigo: 'SOL04', carga: 40, ordem: 4 },
]

const MODULOS_ELECTRICIDADE = [
    { nome: 'Electricidade Básica', codigo: 'ELE01', carga: 60, ordem: 1 },
    { nome: 'Instalações Domésticas', codigo: 'ELE02', carga: 80, ordem: 2 },
    { nome: 'Quadros Eléctricos', codigo: 'ELE03', carga: 60, ordem: 3 },
    { nome: 'Normas e Segurança Eléctrica', codigo: 'ELE04', carga: 40, ordem: 4 },
]

/**
 * @type {Array<{
 *  key: string,
 *  tipo_instituicao: 'IES'|'CFP',
 *  nome: string,
 *  codigo_escola: string,
 *  provincia: string,
 *  municipio: string,
 *  endereco: string,
 *  telefone: string,
 *  adminLocal: string,
 *  adminNome: string,
 *  unidade: { nome: string, codigo: string, tipo: string },
 *  teacherSpecialties: string[],
 *  teacherPrefix: string,
 *  periodos: number[],
 *  turmas: Array<{
 *    nome: string,
 *    nivel_ensino: string,
 *    turno: string,
 *    teacherIndex: number,
 *    curso: string,
 *    cursoCodigo: string,
 *    ciclo: string,
 *    ucs: Array<{ nome: string, codigo: string, carga: number, ordem: number }>,
 *  }>,
 * }>}
 */
export const HE_INSTITUICOES = [
    {
        key: 'ies',
        tipo_instituicao: 'IES',
        nome: 'Instituto Superior Seed Luanda',
        codigo_escola: 'SEED-IES-2026',
        provincia: 'Luanda',
        municipio: 'Ingombota',
        endereco: 'Rua Ho Chi Minh, Ingombota, Luanda',
        telefone: '+244923000101',
        adminLocal: 'admin.ies',
        adminNome: 'Administrador Instituto Superior Seed',
        unidade: {
            nome: 'Faculdade de Ciências Sociais e Tecnologias',
            codigo: 'FCST',
            tipo: 'FACULDADE',
        },
        teacherSpecialties: [
            'Direito Público',
            'Gestão e Contabilidade',
            'Informática / Engenharia',
            'Economia',
        ],
        teacherPrefix: 'doc.ies',
        periodos: [1, 2],
        turmas: [
            {
                nome: 'Direito — 1.º Ano A',
                nivel_ensino: 'Licenciatura',
                turno: 'manhã',
                teacherIndex: 0,
                curso: 'Licenciatura em Direito',
                cursoCodigo: 'LIC-DIR',
                ciclo: 'LICENCIATURA',
                ucs: UCS_DIREITO,
            },
            {
                nome: 'Gestão — 1.º Ano A',
                nivel_ensino: 'Licenciatura',
                turno: 'tarde',
                teacherIndex: 1,
                curso: 'Licenciatura em Gestão',
                cursoCodigo: 'LIC-GES',
                ciclo: 'LICENCIATURA',
                ucs: UCS_GESTAO,
            },
            {
                nome: 'Informática — 2.º Ano A',
                nivel_ensino: 'Licenciatura',
                turno: 'manhã',
                teacherIndex: 2,
                curso: 'Licenciatura em Informática',
                cursoCodigo: 'LIC-INF',
                ciclo: 'LICENCIATURA',
                ucs: UCS_INFO,
            },
        ],
    },
    {
        key: 'cfp',
        tipo_instituicao: 'CFP',
        nome: 'Centro de Formação Profissional Seed Lobito',
        codigo_escola: 'SEED-CFP-2026',
        provincia: 'Benguela',
        municipio: 'Lobito',
        endereco: 'Bairro da Restinga, Lobito',
        telefone: '+244923000102',
        adminLocal: 'admin.cfp',
        adminNome: 'Administrador Centro de Formação Seed',
        unidade: {
            nome: 'Departamento de Formação Técnica',
            codigo: 'DFT',
            tipo: 'DEPARTAMENTO',
        },
        teacherSpecialties: [
            'Soldadura Industrial',
            'Electricidade Predial',
            'Segurança e Higiene',
        ],
        teacherPrefix: 'form.cfp',
        periodos: [1, 2],
        turmas: [
            {
                nome: 'Soldadura — Edição 2026/1',
                nivel_ensino: 'Formação Profissional',
                turno: 'manhã',
                teacherIndex: 0,
                curso: 'Curso de Soldadura',
                cursoCodigo: 'CFP-SOL',
                ciclo: 'CURSO_PROFISSIONAL',
                ucs: MODULOS_SOLDADURA,
            },
            {
                nome: 'Electricidade — Edição 2026/1',
                nivel_ensino: 'Formação Profissional',
                turno: 'tarde',
                teacherIndex: 1,
                curso: 'Curso de Electricidade',
                cursoCodigo: 'CFP-ELE',
                ciclo: 'CURSO_PROFISSIONAL',
                ucs: MODULOS_ELECTRICIDADE,
            },
        ],
    },
]

export function buildHeAdminPlan(inst) {
    return {
        email: seedEmail(inst.adminLocal),
        password: SEED_PASSWORD,
        nome: inst.adminNome,
    }
}

export function buildHeTeacherPlan(inst) {
    const title = inst.tipo_instituicao === 'CFP' ? 'Form.' : 'Doc.'
    return inst.teacherSpecialties.map((especialidade, index) => {
        const person = buildPersonName(index + 80 + inst.key.length * 10, index % 2 === 0 ? 'M' : 'F')
        const local = `${inst.teacherPrefix}.${index + 1}`
        return {
            index,
            email: seedEmail(local),
            password: SEED_PASSWORD,
            nome_completo: `${title} ${person.nome}`,
            genero: person.genero,
            especialidade,
            numero_agente: `SEED-${inst.key.toUpperCase()}-D${String(index + 1).padStart(2, '0')}`,
            telefone: `+2449${String(23100000 + index + (inst.key === 'ies' ? 100 : 200)).padStart(8, '0')}`,
            categoria_docente: index % 2 === 0 ? 'PROFESSOR_TITULAR' : 'PROFESSOR_AUXILIAR',
            grau_academico: inst.tipo_instituicao === 'IES' ? 'MESTRADO' : 'LICENCIATURA',
            area_formacao: especialidade,
            categoria_laboral: 'Quadro Definitivo',
            nacionalidade: 'Angolana',
            estado_civil: index % 2 === 0 ? 'Casado' : 'Solteiro',
            provincia_residencia: inst.provincia,
            municipio_residencia: inst.municipio,
            bairro_residencia: 'Centro',
            endereco_completo: inst.endereco,
            data_nascimento: `19${68 + (index % 20)}-0${(index % 8) + 1}-12`,
            data_inicio_funcoes: '2019-03-01',
        }
    })
}

export function buildHeStudent(inst, turmaDef, studentIndexGlobal) {
    const base = buildStudentSeed(
        {
            key: inst.key,
            municipio: inst.municipio,
            provincia: inst.provincia,
            endereco: inst.endereco,
        },
        {
            classe: turmaDef.nome,
            curso: turmaDef.curso,
        },
        studentIndexGlobal
    )
    // IES/CFP: contacto de emergência em vez de encarregado escolar obrigatório
    return {
        ...base,
        classe_anterior:
            inst.tipo_instituicao === 'IES' ? '12.ª Classe / Bacharelato' : '9.ª Classe',
        escola_anterior:
            studentIndexGlobal % 3 === 0
                ? inst.tipo_instituicao === 'IES'
                    ? 'Escola Secundária de Origem'
                    : 'Centro de Formação Anterior'
                : null,
        observacoes_academicas: `${turmaDef.curso}. Seed ${inst.tipo_instituicao} ${ANO_LECTIVO}.`,
    }
}

export function heFinalNota(studentIndex, ucOrdem, periodo) {
    const ac = buildGradeValue(studentIndex, ucOrdem, periodo, 1, 20)
    const ex = buildGradeValue(studentIndex, ucOrdem, periodo, 2, 20)
    const nf = Math.round((ac * 0.4 + ex * 0.6) * 10) / 10
    return {
        ac,
        ex,
        nf: Math.min(20, Math.max(0, nf)),
        classificacao: classificacaoFromNota(nf),
    }
}

export { ANO_LECTIVO, SEED_PASSWORD, classificacaoFromNota }
