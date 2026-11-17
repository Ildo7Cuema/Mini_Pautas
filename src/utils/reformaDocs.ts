/**
 * Documentos e orientações para o processo de reforma dos agentes da educação
 * em Angola — síntese dos normativos aplicáveis (não substitui instrução oficial).
 *
 * O EduGest gera e imprime minutas a partir dos dados já cadastrados.
 * Documentos não gerados no sistema são listados a título informativo
 * (apresentar em suporte físico / balcão INSS).
 *
 * Fontes: DP 299/20 Arts. 14.º–15.º; DP 219/20 Art. 5.º; Despacho n.º 3/09.
 */

export const REFORMA_JANELA_ALERTA_MESES = 12

export const REFORMA_ORIENTACAO_RESUMO = [
    'A reforma por velhice aplica-se aos 60 anos de idade ou 420 meses (35 anos) de contribuições (DP 299/20).',
    'Mães trabalhadoras: redução de 1 ano de idade por filho nascido, até ao máximo de 5 anos.',
    'O processo deve ser instruído pelos serviços de RH da entidade empregadora e remetido ao INSS.',
    'O despacho de desvinculação do titular do órgão integra o processo (Despacho n.º 3/09).',
    'Minutas imprimíveis no EduGest; demais anexos (BI, IBAN, etc.) devem ser preparados fora do sistema e juntos ao processo.',
].join(' ')

/** imprimivel = minuta no EduGest; informativo = não é gerado/impresso no sistema */
export type ReformaDocModo = 'imprimivel' | 'informativo'

export interface ReformaDocumentoItem {
    id: string
    titulo: string
    descricao: string
    obrigatorio: boolean
    emitidoPor: 'funcionario' | 'entidade' | 'ambos'
    baseLegal: string
    modo: ReformaDocModo
    /** Orientação curta quando o documento não é impresso no sistema. */
    orientacaoExterna?: string
}

export const REFORMA_DOCUMENTOS: ReformaDocumentoItem[] = [
    {
        id: 'requerimento',
        titulo: 'Requerimento de reforma por velhice',
        descricao:
            'Minuta dirigida ao titular do órgão, preenchida com os dados do funcionário no sistema.',
        obrigatorio: true,
        emitidoPor: 'funcionario',
        baseLegal: 'Despacho n.º 3/09; DP 299/20 Art. 14.º',
        modo: 'imprimivel',
    },
    {
        id: 'contagem-tempo',
        titulo: 'Certidão de contagem de tempo de serviço',
        descricao:
            'Minuta emitida pelo RH / titular, com datas e tempo de serviço do cadastro.',
        obrigatorio: true,
        emitidoPor: 'entidade',
        baseLegal: 'DP 299/20 Art. 14.º b); DP 219/20 Art. 5.º c)',
        modo: 'imprimivel',
    },
    {
        id: 'remuneracoes',
        titulo: 'Declaração de remunerações e contribuições',
        descricao:
            'Minuta de capa para o processo (últimos 12 meses — funcionários públicos / INSS).',
        obrigatorio: true,
        emitidoPor: 'entidade',
        baseLegal: 'DP 299/20 Art. 14.º c); requisitos INSS',
        modo: 'imprimivel',
    },
    {
        id: 'desvinculacao',
        titulo: 'Despacho de desvinculação',
        descricao:
            'Minuta do despacho do titular do órgão para instrução do processo de reforma.',
        obrigatorio: true,
        emitidoPor: 'entidade',
        baseLegal: 'DP 219/20 Art. 5.º b); Despacho n.º 3/09',
        modo: 'imprimivel',
    },
    {
        id: 'bi',
        titulo: 'Cópia do Bilhete de Identidade (ou certidão de nascimento)',
        descricao: 'Documento de identificação válido do segurado.',
        obrigatorio: true,
        emitidoPor: 'funcionario',
        baseLegal: 'DP 299/20 Art. 14.º a); DP 219/20 Art. 5.º a)',
        modo: 'informativo',
        orientacaoExterna:
            'Não é impresso no EduGest. O funcionário deve apresentar cópia física (ou digital autenticada) junto do processo / balcão INSS.',
    },
    {
        id: 'iban',
        titulo: 'IBAN / comprovativo de conta bancária',
        descricao: 'Dados bancários para pagamento da pensão, em nome do segurado.',
        obrigatorio: true,
        emitidoPor: 'funcionario',
        baseLegal: 'DP 219/20 Art. 5.º e); requisitos INSS',
        modo: 'informativo',
        orientacaoExterna:
            'Não é impresso no EduGest. Solicitar comprovativo bancário ao funcionário e anexar ao processo físico.',
    },
    {
        id: 'habilitacoes',
        titulo: 'Certificado / diploma de habilitações literárias',
        descricao: 'Cópia autenticada das habilitações (prática administrativa MED / SIPE).',
        obrigatorio: false,
        emitidoPor: 'funcionario',
        baseLegal: 'Prática administrativa MED / SIPE',
        modo: 'informativo',
        orientacaoExterna:
            'Não é gerado no sistema. Obter cópia autenticada junto do funcionário ou arquivo da instituição.',
    },
    {
        id: 'folha-salario',
        titulo: 'Cópia da última folha de salário / título de vencimento',
        descricao: 'Comprovativo recente da remuneração processada.',
        obrigatorio: false,
        emitidoPor: 'ambos',
        baseLegal: 'Prática administrativa / requisitos INSS',
        modo: 'informativo',
        orientacaoExterna:
            'Não é impresso no EduGest. Extrair do processamento salarial / arquivo de RH e juntar ao processo.',
    },
    {
        id: 'termo-inicio',
        titulo: 'Termo de início de funções / vínculo',
        descricao: 'Comprova a data de admissão e o vínculo com a instituição.',
        obrigatorio: false,
        emitidoPor: 'entidade',
        baseLegal: 'Prática administrativa MED',
        modo: 'informativo',
        orientacaoExterna:
            'Documento de arquivo da instituição — consultar o processo individual do funcionário no RH.',
    },
    {
        id: 'procuracao',
        titulo: 'Procuração (se representado)',
        descricao: 'Quando o pedido for apresentado por representante legal.',
        obrigatorio: false,
        emitidoPor: 'funcionario',
        baseLegal: 'Requisitos INSS',
        modo: 'informativo',
        orientacaoExterna:
            'Só se aplicável. Original da procuração reconhecida em cartório — não é emitida pelo EduGest.',
    },
    {
        id: 'formulario-inss',
        titulo: 'Modelo de requerimento próprio do INSS (pensão de velhice)',
        descricao: 'Formulário oficial obtido no balcão / SIAC do INSS.',
        obrigatorio: true,
        emitidoPor: 'funcionario',
        baseLegal: 'Requisitos INSS / SIAC',
        modo: 'informativo',
        orientacaoExterna:
            'O INSS não publica este formulário online. Deve ser obtido no balcão ou SIAC; a minuta do EduGest não o substitui.',
    },
]

export const REFORMA_DOCS_IMPRIMIVEIS = REFORMA_DOCUMENTOS.filter((d) => d.modo === 'imprimivel')
export const REFORMA_DOCS_INFORMATIVOS = REFORMA_DOCUMENTOS.filter((d) => d.modo === 'informativo')

export const REFORMA_LINKS_NORMAIS = [
    {
        id: 'dp-299-20',
        titulo: 'Decreto Presidencial n.º 299/20 — Protecção Social na Velhice',
        url: 'https://lex.ao/docs/presidente-da-republica/2020/decreto-presidencial-n-o-299-20-de-23-de-novembro/',
    },
    {
        id: 'dp-219-20',
        titulo: 'Decreto Presidencial n.º 219/20 — Instrução de processos de reforma',
        url: 'https://lex.ao/docs/presidente-da-republica/2020/decreto-presidencial-n-o-219-20-de-26-de-agosto/',
    },
    {
        id: 'despacho-3-09',
        titulo: 'Despacho n.º 3/09 — Procedimentos para a aposentação',
        url: 'https://www.angolex.com/paginas/despachos/procedimentos-para-aposentacao-do-funcionario-publico-3a-09a.html',
    },
] as const

export function labelEmitidoPor(v: ReformaDocumentoItem['emitidoPor']): string {
    if (v === 'funcionario') return 'Funcionário'
    if (v === 'entidade') return 'RH / Titular do órgão'
    return 'Funcionário e RH'
}

export function labelModoDoc(modo: ReformaDocModo): string {
    return modo === 'imprimivel' ? 'Imprimível no sistema' : 'Fora do sistema'
}
