/**
 * Minutas institucionais para o processo de reforma.
 *
 * Tipografia: Cambria — cabeçalho 10 pt normal, título 13 pt, corpo 12 pt, justificado.
 * Dados preenchidos a partir do cadastro; assinatura do órgão = nome do titular.
 *
 * Nota: o INSS não publica PDF do requerimento online (só no balcão/SIAC).
 */

import { ANGOLA_EMBLEM_URL, type TemplateConfig } from './documentGenerator'

const STYLE_CORPO =
    'font-family: Cambria, Georgia, serif; line-height: 1.55; font-size: 12pt; text-align: justify;'
/**
 * Evitar text-transform/font-weight bold no título: o html2canvas/jsPDF
 * sobrepõe glifos em maiúsculas negritadas. Título já em maiúsculas no HTML.
 */
const STYLE_TITULO =
    'font-family: Cambria, Georgia, serif; text-align: center; font-size: 13pt; font-weight: 400; letter-spacing: 0.4pt; line-height: 1.35; margin: 0 0 16px 0; padding: 0;'
const STYLE_P =
    'font-family: Cambria, Georgia, serif; font-size: 12pt; text-align: justify; text-indent: 30px; margin: 0 0 10px 0;'
const STYLE_DATA =
    'font-family: Cambria, Georgia, serif; font-size: 12pt; text-align: center; margin-top: 28px;'
const STYLE_ASSINATURA =
    'font-family: Cambria, Georgia, serif; font-size: 12pt; text-align: center; margin-top: 40px;'

const cabecalhoPadrao = (orgaoLinha: string): TemplateConfig['cabecalho'] => ({
    mostrar: true,
    texto:
        'REPÚBLICA DE ANGOLA\n' +
        'GOVERNO DA PROVÍNCIA DE {{PROVINCIA}}\n' +
        orgaoLinha,
    logo_url: ANGOLA_EMBLEM_URL,
    alinhamento: 'center',
    fontSize: 10,
    fontStyle: 'normal',
})

const rodapePadrao: TemplateConfig['rodape'] = {
    mostrar: true,
    texto: 'Processo de reforma - DP 299/20 e DP 219/20 (minuta institucional; nao substitui o formulario oficial do INSS)',
    alinhamento: 'center',
}

/** Requerimento ao titular do órgão (Despacho n.º 3/09). */
export const MODELO_REQUERIMENTO_REFORMA: TemplateConfig = {
    cabecalho: cabecalhoPadrao('DIRECÇÃO MUNICIPAL / PROVINCIAL DA EDUCAÇÃO DE {{MUNICIPIO}}'),
    rodape: rodapePadrao,
    conteudo_html: `
    <div style="${STYLE_CORPO}">
        <p style="${STYLE_TITULO}">REQUERIMENTO DE REFORMA POR VELHICE</p>
        <p style="font-family: Cambria, Georgia, serif; font-size: 12pt; text-align: right; margin-bottom: 16px;">
            Exmo(a). Senhor(a)<br/>
            Titular do Órgão / Director(a)
        </p>
        <p style="${STYLE_P}">
            Eu, <strong>{{NOME_FUNCIONARIO}}</strong>, de nacionalidade {{NACIONALIDADE}},
            nascido(a) a {{DATA_NASCIMENTO}}, portador(a) do Bilhete de Identidade n.º
            <strong>{{NUMERO_BI}}</strong>, residente em {{ENDERECO_COMPLETO}},
            funcionário(a) no exercício das funções de <strong>{{CARGO}}</strong>,
            colocado(a) em <strong>{{ESCOLA}}</strong>, com o n.º de agente/funcionário
            <strong>{{NUMERO_FUNCIONARIO}}</strong>, admitido(a) em {{DATA_INICIO_FUNCOES}},
            venho, nos termos do Despacho n.º 3/09 e do Decreto Presidencial n.º 299/20,
            requerer a V. Exa. a autorização para passagem à situação de
            <strong>reforma por velhice</strong>.
        </p>
        <p style="${STYLE_P}">
            Previsão indicativa do direito: <strong>{{DATA_PREVISTA_REFORMA}}</strong>
            ({{TEMPO_SERVICO_LABEL}}). Critério / urgência: {{URGENCIA_LABEL}}.
        </p>
        <p style="${STYLE_P}">
            Solicito ainda que os serviços de Recursos Humanos procedam à instrução do
            respectivo processo e o remetam à Entidade Gestora da Protecção Social
            Obrigatória (INSS), nos termos dos Arts. 14.º e 15.º do DP 299/20.
        </p>
        <p style="${STYLE_P}">
            Junta: documentação pessoal e profissional exigida pelos diplomas aplicáveis
            (apresentada em suporte físico junto do processo).
        </p>
        <p style="${STYLE_DATA}">{{MUNICIPIO}}, aos {{DATA_ATUAL}}</p>
        <div style="${STYLE_ASSINATURA}">
            <p style="margin:0;">O(A) Requerente</p>
            <p style="margin: 36px 0 0 0;"><strong>{{NOME_FUNCIONARIO}}</strong></p>
        </div>
    </div>
    `,
}

/** Certidão de contagem de tempo (emitida pela entidade — DP 299/20 Art. 14.º b). */
export const MODELO_CONTAGEM_TEMPO: TemplateConfig = {
    cabecalho: cabecalhoPadrao('ADMINISTRAÇÃO MUNICIPAL DE {{MUNICIPIO}}\nDIRECÇÃO MUNICIPAL DA EDUCAÇÃO'),
    rodape: rodapePadrao,
    conteudo_html: `
    <div style="${STYLE_CORPO}">
        <p style="${STYLE_TITULO}">CERTIDÃO DE CONTAGEM DE TEMPO DE SERVIÇO</p>
        <p style="${STYLE_P}">
            Para efeitos de reforma por velhice (Decreto Presidencial n.º 299/20, Art. 14.º,
            alínea b); Decreto Presidencial n.º 219/20, Art. 5.º, alínea c)), certifica-se que
            <strong>{{NOME_FUNCIONARIO}}</strong>, portador(a) do B.I. n.º
            <strong>{{NUMERO_BI}}</strong>, exerce funções de <strong>{{CARGO}}</strong>
            na instituição <strong>{{ESCOLA}}</strong>, com o n.º
            <strong>{{NUMERO_FUNCIONARIO}}</strong>.
        </p>
        <p style="${STYLE_P}">
            Data de início de funções / admissão: <strong>{{DATA_INICIO_FUNCOES}}</strong>.
            Data de nascimento: <strong>{{DATA_NASCIMENTO}}</strong>.
            Tempo de serviço contabilizado até à data: <strong>{{TEMPO_SERVICO_LABEL}}</strong>.
        </p>
        <p style="${STYLE_P}">
            Eventuais períodos prestados noutras instituições devem ser comprovados por
            certidões autónomas a anexar a este processo.
        </p>
        <p style="${STYLE_P}">
            Por ser verdade e me ter sido solicitado para efeitos de reforma, mandei passar
            a presente certidão, que vai por mim assinada e autenticada com o carimbo em uso
            neste órgão.
        </p>
        <p style="${STYLE_DATA}">{{MUNICIPIO}}, aos {{DATA_ATUAL}}</p>
        <div style="${STYLE_ASSINATURA}">
            <p style="margin:0;">O Titular do Órgão</p>
            <p style="margin: 36px 0 0 0;"><strong>{{NOME_DIRECTOR}}</strong></p>
        </div>
    </div>
    `,
}

/** Declaração de remunerações (12 meses — funcionários públicos / INSS). */
export const MODELO_REMUNERACOES: TemplateConfig = {
    cabecalho: cabecalhoPadrao('ADMINISTRAÇÃO MUNICIPAL DE {{MUNICIPIO}}\nDIRECÇÃO MUNICIPAL DA EDUCAÇÃO'),
    rodape: rodapePadrao,
    conteudo_html: `
    <div style="${STYLE_CORPO}">
        <p style="${STYLE_TITULO}">DECLARAÇÃO DE REMUNERAÇÕES E CONTRIBUIÇÕES</p>
        <p style="${STYLE_P}">
            Nos termos do Decreto Presidencial n.º 299/20 (Art. 14.º, alínea c) e Art. 11.º)
            e dos requisitos do INSS para funcionários públicos (últimos 12 meses), declara-se que
            <strong>{{NOME_FUNCIONARIO}}</strong>, B.I. n.º <strong>{{NUMERO_BI}}</strong>,
            n.º de agente <strong>{{NUMERO_FUNCIONARIO}}</strong>, auferiu as remunerações
            processadas pela entidade empregadora e foram efectuadas as respectivas contribuições
            para a Protecção Social Obrigatória no período dos últimos doze (12) meses.
        </p>
        <p style="${STYLE_P}">
            IBAN registado no sistema: <strong>{{IBAN}}</strong>.
            Banco: <strong>{{BANCO}}</strong>.
        </p>
        <p style="${STYLE_P}">
            Nota: anexar folhas de remuneração / extractos oficiais do processamento salarial
            que detalhem mês a mês os valores. Esta declaração é minuta de capa do processo.
        </p>
        <p style="${STYLE_DATA}">{{MUNICIPIO}}, aos {{DATA_ATUAL}}</p>
        <div style="${STYLE_ASSINATURA}">
            <p style="margin:0;">O Titular do Órgão</p>
            <p style="margin: 36px 0 0 0;"><strong>{{NOME_DIRECTOR}}</strong></p>
        </div>
    </div>
    `,
}

/** Minuta de despacho de desvinculação (DP 219/20 Art. 5.º b; Despacho 3/09). */
export const MODELO_DESVINCULACAO: TemplateConfig = {
    cabecalho: cabecalhoPadrao('ADMINISTRAÇÃO MUNICIPAL DE {{MUNICIPIO}}\nDIRECÇÃO MUNICIPAL DA EDUCAÇÃO'),
    rodape: rodapePadrao,
    conteudo_html: `
    <div style="${STYLE_CORPO}">
        <p style="${STYLE_TITULO}">DESPACHO DE DESVINCULAÇÃO PARA EFEITOS DE REFORMA</p>
        <p style="${STYLE_P}">
            Nos termos do Despacho n.º 3/09 e do Decreto Presidencial n.º 219/20, Art. 5.º,
            alínea b), e considerando o requerimento apresentado por
            <strong>{{NOME_FUNCIONARIO}}</strong>, B.I. n.º <strong>{{NUMERO_BI}}</strong>,
            n.º <strong>{{NUMERO_FUNCIONARIO}}</strong>, no exercício das funções de
            <strong>{{CARGO}}</strong> em <strong>{{ESCOLA}}</strong>,
            <strong>determino</strong> a desvinculação do referido funcionário da Função Pública /
            vínculo com esta instituição, para efeitos de instrução do processo de pensão de
            reforma por velhice junto do Instituto Nacional de Segurança Social (INSS).
        </p>
        <p style="${STYLE_P}">
            Os serviços de Recursos Humanos ficam incumbidos de organizar e remeter o processo
            completo à Entidade Gestora da Protecção Social Obrigatória, nos termos do
            Art. 15.º do Decreto Presidencial n.º 299/20.
        </p>
        <p style="${STYLE_DATA}">{{MUNICIPIO}}, aos {{DATA_ATUAL}}</p>
        <div style="${STYLE_ASSINATURA}">
            <p style="margin:0;">O Titular do Órgão</p>
            <p style="margin: 36px 0 0 0;"><strong>{{NOME_DIRECTOR}}</strong></p>
        </div>
    </div>
    `,
}

export const REFORMA_MODELOS_IMPRIMIVEIS: Record<string, TemplateConfig> = {
    requerimento: MODELO_REQUERIMENTO_REFORMA,
    'contagem-tempo': MODELO_CONTAGEM_TEMPO,
    remuneracoes: MODELO_REMUNERACOES,
    desvinculacao: MODELO_DESVINCULACAO,
}

export function temModeloImprimivel(docId: string): boolean {
    return Boolean(REFORMA_MODELOS_IMPRIMIVEIS[docId])
}
