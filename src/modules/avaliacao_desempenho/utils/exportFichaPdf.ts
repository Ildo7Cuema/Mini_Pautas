/**
 * PDF das fichas de avaliação — modelos oficiais do DP 28/22 Anexos II–IV.
 *
 *   Anexo II  — Trimestral (Educador / Professor) · DR p. 978–983
 *   Anexo III — Anual (Educador / Professor) · DR p. 984–986
 *   Anexo IV  — Técnico Pedagógico / Especialista Admin. · DR p. 987–990
 *
 * Fonte: Diário da República I Série n.º 18 de 27/01/2022.
 */

import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { applyStandardPdfFooters } from '../../../utils/pdfFooter'
import { renderOfficialSchoolHeader } from '../../../utils/receiptGenerator'
import type { HeaderConfig } from '../../../utils/headerConfigUtils'
import { labelMencao } from './classificacao'
import {
    findIndicadorOficial,
    formatCr,
    naturezaAnexo,
    resolveAnexoCodigo,
    tituloFichaOficial,
    type AnexoCodigo,
} from './anexosOficiais'
import { PERIODO_LABELS } from './indicadoresSeed'
import type {
    AdAvaliacao,
    InstrumentoCodigo,
    MencaoClassificacao,
    PeriodoAvaliacao,
} from '../types'

export interface FichaPdfMeta {
    escolaNome: string
    escolaCodigo?: string | null
    provincia?: string | null
    municipio?: string | null
    /** Cabeçalho das Configurações da escola — obrigatório quando existir. */
    headerConfig?: HeaderConfig | null
    /**
     * Para Anexo III (anual): pontuações trimestrais por código de indicador.
     * Chaves: codigo do indicador → { TRIM1?, TRIM2?, TRIM3? } (graduação ou valor).
     */
    trimestraisPorIndicador?: Record<
        string,
        Partial<Record<'TRIM1' | 'TRIM2' | 'TRIM3', number | null>>
    >
    /** Nome do avaliador (assinatura). */
    avaliadorNome?: string | null
    /** Função do avaliador. */
    avaliadorFuncao?: string | null
}

export interface AnexoOficialInfo {
    codigo: Exclude<AnexoCodigo, 'I'>
    tituloAnexo: string
    natureza: string
    instrumento: InstrumentoCodigo
    tituloFicha: string
}

/** Resolve o anexo oficial conforme instrumento + período (Art. 17.º n.º 3). */
export function resolveAnexoOficial(avaliacao: AdAvaliacao): AnexoOficialInfo {
    const codigo = resolveAnexoCodigo({
        instrumento: avaliacao.instrumento_codigo,
        periodo: avaliacao.periodo,
    })
    return {
        codigo,
        tituloAnexo: `Anexo ${codigo}`,
        natureza: naturezaAnexo(codigo),
        instrumento: avaliacao.instrumento_codigo,
        tituloFicha: tituloFichaOficial(codigo),
    }
}

/** Alíneas a), b), c) do cabeçalho do modelo oficial. */
function alineasIdentificacao(anexo: Exclude<AnexoCodigo, 'I'>): {
    a: string
    b: string
    c: string
    legenda: [string, string, string]
} {
    if (anexo === 'IV') {
        return {
            a: 'Órgão de Direcção',
            b: 'Órgão Dependente',
            c: 'Outro',
            legenda: ['a) Órgão de Direcção', 'b) Órgão Dependente', 'c) Outro'],
        }
    }
    return {
        a: 'Província',
        b: 'Município',
        c: 'Escola',
        legenda: ['a) Província', 'b) Município', 'c) Escola'],
    }
}

function drawFieldRow(
    doc: jsPDF,
    x: number,
    y: number,
    label: string,
    value: string,
    labelW: number,
    valueW: number,
    h: number,
) {
    doc.setDrawColor(40, 40, 40)
    doc.setLineWidth(0.2)
    doc.rect(x, y, labelW + valueW, h)
    doc.line(x + labelW, y, x + labelW, y + h)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.text(label, x + 1.5, y + h / 2 + 1.1)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    const lines = doc.splitTextToSize(value || '—', valueW - 3)
    doc.text(lines[0] || '—', x + labelW + 1.5, y + h / 2 + 1.1)
}

/** Cores da menção qualitativa no PDF (Bom+ azul · Suficiente castanho · Mau vermelho). */
function corMencaoRgb(
    mencao: MencaoClassificacao | null | undefined,
): [number, number, number] {
    switch (mencao) {
        case 'MUITO_BOM':
        case 'BOM':
            return [37, 99, 235] // azul
        case 'SUFICIENTE':
            return [146, 64, 14] // castanho
        case 'MAU':
            return [185, 28, 28] // vermelho
        default:
            return [20, 20, 20]
    }
}

function formatDatePt(iso?: string | null): string {
    if (!iso) return '____/____/________'
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return '____/____/________'
    const dd = String(d.getDate()).padStart(2, '0')
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const yyyy = String(d.getFullYear())
    return `${dd}/${mm}/${yyyy}`
}

function pad2(n: number): string {
    return String(n).padStart(2, '0')
}

function formatYmd(y: number, m: number, d: number): string {
    return `${pad2(d)}/${pad2(m)}/${y}`
}

/**
 * Intervalo automático do período (modelo «De … a …»).
 * Ano lectivo «2025/2026» → Set–Jul; ano civil «2026» → Jan–Dez.
 */
export function resolverIntervaloPeriodo(params: {
    periodo: PeriodoAvaliacao
    anoReferencia?: string | null
    tipoPeriodo?: 'ANO_LECTIVO' | 'ANO_CIVIL' | null
}): { de: string; ate: string; rotulo: string } {
    const anoRef = (params.anoReferencia || '').trim()
    const lectivoMatch = anoRef.match(/^(\d{4})\s*[/–-]\s*(\d{4})$/)
    const civilMatch = anoRef.match(/^(\d{4})$/)
    const isLectivo =
        params.tipoPeriodo === 'ANO_LECTIVO' ||
        (!params.tipoPeriodo && !!lectivoMatch)

    let y1: number
    let y2: number
    if (lectivoMatch) {
        y1 = Number(lectivoMatch[1])
        y2 = Number(lectivoMatch[2])
    } else if (civilMatch) {
        y1 = Number(civilMatch[1])
        y2 = y1
    } else {
        const now = new Date().getFullYear()
        y1 = isLectivo ? now : now
        y2 = isLectivo ? now + 1 : now
    }

    const rotulo = PERIODO_LABELS[params.periodo]

    if (isLectivo || lectivoMatch) {
        // Ano lectivo angolano típico: Setembro → Julho
        switch (params.periodo) {
            case 'TRIM1':
                return { de: formatYmd(y1, 9, 1), ate: formatYmd(y1, 12, 31), rotulo }
            case 'TRIM2':
                return { de: formatYmd(y2, 1, 1), ate: formatYmd(y2, 3, 31), rotulo }
            case 'TRIM3':
                return { de: formatYmd(y2, 4, 1), ate: formatYmd(y2, 7, 31), rotulo }
            case 'ANUAL':
            default:
                return { de: formatYmd(y1, 9, 1), ate: formatYmd(y2, 7, 31), rotulo }
        }
    }

    // Ano civil (técnicos / admin)
    switch (params.periodo) {
        case 'TRIM1':
            return { de: formatYmd(y1, 1, 1), ate: formatYmd(y1, 3, 31), rotulo }
        case 'TRIM2':
            return { de: formatYmd(y1, 4, 1), ate: formatYmd(y1, 6, 30), rotulo }
        case 'TRIM3':
            return { de: formatYmd(y1, 7, 1), ate: formatYmd(y1, 9, 30), rotulo }
        case 'ANUAL':
        default:
            return { de: formatYmd(y1, 1, 1), ate: formatYmd(y1, 12, 31), rotulo }
    }
}

/**
 * Gera e descarrega o PDF da ficha no modelo do anexo correspondente.
 * Cabeçalho: usa a configuração da página Configurações (logo, República, órgão, escola).
 */
export async function exportFichaAvaliacaoPdf(
    avaliacao: AdAvaliacao,
    meta: FichaPdfMeta,
): Promise<void> {
    const anexo = resolveAnexoOficial(avaliacao)
    const alineas = alineasIdentificacao(anexo.codigo)
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const margin = 14
    const contentW = pageWidth - margin * 2

    const escolaFallback = {
        nome: meta.escolaNome,
        provincia: meta.provincia || meta.headerConfig?.provincia || '',
        municipio: meta.municipio || meta.headerConfig?.municipio || '',
    }

    let y = await renderOfficialSchoolHeader(
        doc,
        meta.headerConfig,
        escolaFallback,
        pageWidth,
        margin,
    )

    // —— Título do instrumento (modelo ministerial) ——
    doc.setTextColor(20, 20, 20)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.text(
        `${anexo.tituloAnexo} a que se refere o n.º 3 do artigo 17.º do DP n.º 28/22`,
        pageWidth / 2,
        y,
        { align: 'center' },
    )
    y += 4

    doc.setFontSize(9)
    const tituloLines = doc.splitTextToSize(anexo.tituloFicha, contentW)
    doc.text(tituloLines, pageWidth / 2, y, { align: 'center' })
    y += tituloLines.length * 4 + 2

    if (anexo.codigo === 'II') {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(9)
        doc.text(
            `TRIMESTRE: ${PERIODO_LABELS[avaliacao.periodo]}`,
            pageWidth / 2,
            y,
            { align: 'center' },
        )
        y += 4
    } else if (anexo.codigo === 'IV') {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(9)
        doc.text(
            `ANO: ${avaliacao.ciclo?.ano_referencia || '________'}`,
            pageWidth / 2,
            y,
            { align: 'center' },
        )
        y += 4
    }

    // —— Identificação: alíneas a), b), c) + dados pessoais (p. 978 / 984 / 987) ——
    const provincia =
        meta.provincia || meta.headerConfig?.provincia || '—'
    const municipio =
        meta.municipio || meta.headerConfig?.municipio || '—'
    const escolaNome =
        meta.headerConfig?.nome_escola || meta.escolaNome || '—'

    // Anexo II/III: a) Província b) Município c) Escola
    // Anexo IV: a) Órgão de Direcção b) Órgão Dependente c) Outro
    const valorA = provincia
    const valorB = municipio
    const valorC =
        anexo.codigo === 'IV'
            ? [escolaNome, meta.escolaCodigo].filter(Boolean).join(' · ') || '—'
            : escolaNome

    const nome =
        avaliacao.avaliado_tipo === 'PROFESSOR'
            ? avaliacao.professor?.nome_completo
            : avaliacao.funcionario?.nome_completo
    const categoria =
        avaliacao.avaliado_tipo === 'PROFESSOR'
            ? anexo.natureza
            : [avaliacao.funcionario?.categoria, avaliacao.funcionario?.cargo]
                  .filter(Boolean)
                  .join(' — ') || anexo.natureza
    const numeroAgente =
        avaliacao.professor?.numero_agente ||
        avaliacao.funcionario?.numero_funcionario ||
        '—'
    const anoRef = avaliacao.ciclo?.ano_referencia || '—'
    const periodoLabel = PERIODO_LABELS[avaliacao.periodo]
    const dataAvaliacao = formatDatePt(
        avaliacao.assinado_em || avaliacao.updated_at || avaliacao.created_at,
    )

    const labelW = 42
    const valueW = contentW - labelW
    const rowH = 6.5

    drawFieldRow(doc, margin, y, `a) ${alineas.a}`, valorA, labelW, valueW, rowH)
    y += rowH
    drawFieldRow(doc, margin, y, `b) ${alineas.b}`, valorB, labelW, valueW, rowH)
    y += rowH
    drawFieldRow(doc, margin, y, `c) ${alineas.c}`, valorC, labelW, valueW, rowH)
    y += rowH
    drawFieldRow(doc, margin, y, 'Nome Completo', nome || '—', labelW, valueW, rowH)
    y += rowH
    drawFieldRow(doc, margin, y, 'Categoria', categoria, labelW, valueW, rowH)
    y += rowH
    drawFieldRow(doc, margin, y, 'Agente n.º', String(numeroAgente), labelW, valueW, rowH)
    y += rowH
    drawFieldRow(doc, margin, y, 'Data de Avaliação', dataAvaliacao, labelW, valueW, rowH)
    y += rowH + 3

    // Período a que respeita a avaliação (preenchimento automático, centrado)
    const intervalo = resolverIntervaloPeriodo({
        periodo: avaliacao.periodo,
        anoReferencia: anoRef !== '—' ? anoRef : null,
        tipoPeriodo: avaliacao.ciclo?.tipo_periodo || null,
    })
    doc.setDrawColor(40, 40, 40)
    doc.setLineWidth(0.2)
    const periodoBoxH = 14
    doc.rect(margin, y, contentW, periodoBoxH)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.text('Período a que respeita a avaliação', pageWidth / 2, y + 4.5, {
        align: 'center',
    })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.text(
        `De ${intervalo.de}  a  ${intervalo.ate}`,
        pageWidth / 2,
        y + 10.5,
        { align: 'center' },
    )
    y += periodoBoxH + 3

    doc.setFont('helvetica', 'italic')
    doc.setFontSize(7)
    doc.setTextColor(60, 60, 60)
    doc.text(
        'Caro avaliador, leia com atenção a ficha de avaliação de desempenho e siga as instruções indicadas.',
        margin,
        y,
        { maxWidth: contentW },
    )
    doc.setTextColor(0, 0, 0)
    y += 6

    const scores = (avaliacao.scores || [])
        .slice()
        .sort(
            (a, b) =>
                (a.indicador?.ordem || 0) - (b.indicador?.ordem || 0),
        )

    const ensureSpace = (need: number) => {
        if (y + need > pageHeight - 28) {
            doc.addPage()
            y = 16
        }
    }

    // —— Tabela de indicadores ——
    if (anexo.codigo === 'III') {
        y = drawTabelaAnual(doc, margin, y, scores, meta)
    } else if (anexo.codigo === 'IV') {
        y = drawTabelaTecnicoDetalhada(doc, margin, y, scores, avaliacao.instrumento_codigo)
    } else {
        y = drawTabelaTrimestralDetalhada(doc, margin, y, scores, avaliacao.instrumento_codigo)
    }

    // —— Resumo classificação (modelo p. 982) ——
    ensureSpace(48)
    y = drawResumoClassificacao(doc, margin, y, contentW, avaliacao, scores)

    // —— Objectivos (Art. 22.º) — presente no fluxo digital; útil no PDF ——
    ensureSpace(28)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('OBJECTIVOS DO PERÍODO (Art. 22.º)', margin, y)
    y += 2
    doc.setDrawColor(40, 40, 40)
    doc.setLineWidth(0.2)
    const objText = avaliacao.objectivos_texto?.trim() || '—'
    const objLines = doc.splitTextToSize(objText, contentW - 4)
    const objH = Math.max(14, objLines.length * 4 + 4)
    doc.rect(margin, y, contentW, objH)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.text(objLines, margin + 2, y + 4)
    y += objH + 5

    // —— Apreciação Geral (Comentários dos Avaliadores) ——
    ensureSpace(28)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('APRECIAÇÃO GERAL (Comentários dos Avaliadores)', margin, y)
    y += 2
    const obsText = avaliacao.observacoes?.trim() || '—'
    const obsLines = doc.splitTextToSize(obsText, contentW - 4)
    const obsH = Math.max(18, obsLines.length * 4 + 4)
    doc.rect(margin, y, contentW, obsH)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.text(obsLines, margin + 2, y + 4)
    y += obsH + 8

    // —— Assinaturas: Avaliador (p. 982 / 986 / 990) ——
    // Nome = linha em branco para assinatura/manuscrito; Função pode vir preenchida.
    ensureSpace(40)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('ASSINATURAS', margin, y)
    y += 6

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.text('Nome:', margin, y)
    doc.setLineWidth(0.25)
    // Linha de assinatura: quase ao meio da página (ligeiramente antes do centro)
    const nomeLinhaFim = pageWidth / 2 - 6
    doc.line(margin + 14, y + 0.5, nomeLinhaFim, y + 0.5)
    y += 7
    doc.text('Função: Director(a) / Entidade avaliadora', margin, y)
    y += 6
    doc.text('Data: ____/____/________', margin, y)
    y += 12
    doc.setLineWidth(0.3)
    doc.line(margin + 20, y, margin + contentW - 20, y)
    y += 4
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('O Avaliador', pageWidth / 2, y, { align: 'center' })
    y += 10

    // —— Concordância com Avaliação (Art. 25.º) ——
    ensureSpace(36)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('Concordância com Avaliação', pageWidth / 2, y, { align: 'center' })
    y += 6

    const markConcorda = avaliacao.concordancia_avaliado === true ? 'X' : ' '
    const markNao = avaliacao.concordancia_avaliado === false ? 'X' : ' '
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.text(`Concordo  [ ${markConcorda} ]`, margin + 20, y)
    doc.text(`Não concordo  [ ${markNao} ]`, pageWidth - margin - 8, y, {
        align: 'right',
    })
    y += 12
    doc.line(margin + 20, y, margin + contentW - 20, y)
    y += 4
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('O Avaliado', pageWidth / 2, y, { align: 'center' })
    y += 5
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    const dataAssinatura = avaliacao.assinado_em
        ? `Data: ${formatDatePt(avaliacao.assinado_em)}`
        : 'Data: ____/____/________'
    doc.text(dataAssinatura, pageWidth / 2, y, { align: 'center' })
    y += 12

    // —— O HOMOLOGANTE (p. 983 / 986 / 990) ——
    ensureSpace(28)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.text('O HOMOLOGANTE', pageWidth / 2, y, { align: 'center' })
    y += 10
    doc.setLineWidth(0.3)
    doc.line(margin + 25, y, margin + contentW - 25, y)
    y += 4
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(80, 80, 80)
    doc.text(
        'Art. 26.º — Homologação pelo responsável máximo da Administração Local da Educação',
        pageWidth / 2,
        y,
        { align: 'center' },
    )
    doc.setTextColor(0, 0, 0)
    y += 10

    // —— Legenda das alíneas a), b), c) (rodapé do modelo) ——
    ensureSpace(18)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.text('Referências das alíneas:', margin, y)
    y += 4
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    for (const L of alineas.legenda) {
        doc.text(L, margin + 2, y)
        y += 4
    }

    y += 4
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(7)
    doc.setTextColor(80, 80, 80)
    doc.text(
        'Documento gerado nos termos do Decreto Presidencial n.º 28/22 — Regime Jurídico da Avaliação de Desempenho dos Agentes de Educação.',
        pageWidth / 2,
        y,
        { align: 'center', maxWidth: contentW },
    )
    doc.setTextColor(0, 0, 0)

    applyStandardPdfFooters(doc, { dateLocale: 'pt-AO' })

    const safeNome = (nome || 'avaliado')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .slice(0, 40)
    const filename = `ficha_anexo-${anexo.codigo}_${periodoLabel.replace(/\./g, '')}_${safeNome}.pdf`
    doc.save(filename)
}

/** Resumo Nº / Indicadores / Pontos + Classificação quantitativa/qualitativa. */
function drawResumoClassificacao(
    doc: jsPDF,
    margin: number,
    y: number,
    contentW: number,
    avaliacao: AdAvaliacao,
    scores: NonNullable<AdAvaliacao['scores']>,
): number {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('CLASSIFICAÇÃO TOTAL', margin, y)
    y += 2

    const body = scores.map((s, i) => [
        String(i + 1),
        s.indicador?.nome || '—',
        s.valor != null
            ? String(s.valor)
            : s.graduacao != null
              ? String(s.graduacao)
              : '—',
    ])
    if (body.length === 0) {
        body.push(['—', 'Sem indicadores registados', '—'])
    }

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['N.º', 'Indicadores', 'Pontos']],
        body,
        styles: {
            fontSize: 8,
            cellPadding: 1.5,
            lineColor: [40, 40, 40],
            lineWidth: 0.2,
            textColor: [20, 20, 20],
            valign: 'middle',
        },
        headStyles: {
            fillColor: [245, 245, 245],
            textColor: [20, 20, 20],
            fontStyle: 'bold',
            halign: 'center',
        },
        columnStyles: {
            0: { cellWidth: 12, halign: 'center' },
            1: { cellWidth: 'auto' },
            2: { cellWidth: 22, halign: 'center' },
        },
        theme: 'grid',
    })

    const lastTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
    y = (lastTable?.finalY ?? y) + 4

    const cf =
        avaliacao.classificacao_final != null
            ? Number(avaliacao.classificacao_final).toFixed(2)
            : '—'
    const mencao = labelMencao(avaliacao.mencao)
    const corQualitativa = corMencaoRgb(avaliacao.mencao)

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        body: [
            ['Classificação Quantitativa', cf],
            [
                'Classificação Qualitativa',
                {
                    content: mencao,
                    styles: {
                        textColor: corQualitativa,
                        fontStyle: 'bold',
                        halign: 'center',
                        fontSize: 11,
                    },
                },
            ],
        ],
        styles: {
            fontSize: 9,
            cellPadding: 2,
            lineColor: [40, 40, 40],
            lineWidth: 0.25,
            textColor: [20, 20, 20],
            valign: 'middle',
        },
        columnStyles: {
            0: { cellWidth: contentW * 0.55, fontStyle: 'bold' },
            1: { cellWidth: contentW * 0.45, halign: 'center', fontStyle: 'bold' },
        },
        theme: 'grid',
    })

    const last2 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
    return (last2?.finalY ?? y) + 6
}

/** Célula CR com rowSpan — cobre todas as observações do indicador, centrada. */
function celulaCrSpan(cr: string, rowSpan: number) {
    return {
        content: cr,
        rowSpan,
        styles: {
            halign: 'center' as const,
            valign: 'middle' as const,
            fontStyle: 'bold' as const,
            fontSize: 9,
        },
    }
}

/**
 * Anexo II — pontuação com CR, descritores e coluna Marcar (p. 979–981).
 * O CR ocupa verticalmente o bloco do indicador (título + 4 graduções).
 */
function drawTabelaTrimestralDetalhada(
    doc: jsPDF,
    margin: number,
    y: number,
    scores: NonNullable<AdAvaliacao['scores']>,
    instrumento: InstrumentoCodigo,
): number {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('PONTUAÇÃO DOS INDICADORES DE AVALIAÇÃO', margin, y)
    y += 2

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const body: any[][] = []
    scores.forEach((s, idx) => {
        const ind = s.indicador
        const def = ind?.codigo
            ? findIndicadorOficial(instrumento, ind.codigo)
            : undefined
        const cr =
            ind?.coeficiente_ponderacao != null
                ? formatCr(Number(ind.coeficiente_ponderacao))
                : def
                  ? formatCr(def.cr)
                  : '—'
        const titulo = `${idx + 1}. ${ind?.nome || '—'}`
        const descGeral = def?.descricao || ''
        const niveis = [5, 10, 15, 20] as const
        // 1 linha de título + 4 níveis → CR cobre o bloco inteiro
        const span = 1 + niveis.length

        body.push([
            celulaCrSpan(cr, span),
            {
                content: `${titulo}${descGeral ? `\n${descGeral}` : ''}`,
                styles: { fontStyle: 'bold' as const, valign: 'middle' as const },
            },
            { content: '', styles: { valign: 'middle' as const } },
            { content: '', styles: { valign: 'middle' as const } },
        ])

        for (const g of niveis) {
            const desc = def?.descritores[g] || `Graduação ${g}`
            const marcada = s.graduacao === g ? '●' : ''
            // Sem coluna CR — já coberta pelo rowSpan
            body.push([
                { content: desc, styles: { valign: 'middle' as const } },
                {
                    content: String(g),
                    styles: { halign: 'center' as const, valign: 'middle' as const },
                },
                {
                    content: marcada,
                    styles: { halign: 'center' as const, valign: 'middle' as const },
                },
            ])
        }
    })

    if (body.length === 0) {
        body.push(['—', 'Sem indicadores registados', '—', ''])
    }

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['CR', 'Descrição', 'Pontuação', 'Marcar']],
        body,
        styles: {
            fontSize: 7,
            cellPadding: 1.2,
            lineColor: [40, 40, 40],
            lineWidth: 0.15,
            textColor: [20, 20, 20],
            valign: 'middle',
        },
        headStyles: {
            fillColor: [245, 245, 245],
            textColor: [20, 20, 20],
            fontStyle: 'bold',
            halign: 'center',
            valign: 'middle',
        },
        columnStyles: {
            0: { cellWidth: 14, halign: 'center', valign: 'middle' },
            1: { cellWidth: 'auto' },
            2: { cellWidth: 18, halign: 'center', valign: 'middle' },
            3: { cellWidth: 14, halign: 'center', valign: 'middle' },
        },
        theme: 'grid',
    })

    const lastTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
    return (lastTable?.finalY ?? y) + 6
}

/** Anexo IV — indicadores com CR 0,1 e níveis (p. 987–989). */
function drawTabelaTecnicoDetalhada(
    doc: jsPDF,
    margin: number,
    y: number,
    scores: NonNullable<AdAvaliacao['scores']>,
    instrumento: InstrumentoCodigo,
): number {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('CLASSIFICAÇÃO DOS INDICADORES', margin, y)
    y += 2

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const body: any[][] = []
    scores.forEach((s, idx) => {
        const ind = s.indicador
        const def = ind?.codigo
            ? findIndicadorOficial(instrumento, ind.codigo)
            : undefined
        const cr =
            ind?.coeficiente_ponderacao != null
                ? formatCr(Number(ind.coeficiente_ponderacao))
                : '0,1'
        const niveis = [20, 15, 10, 5] as const
        const span = 1 + niveis.length

        body.push([
            celulaCrSpan(cr, span),
            {
                content: `${idx + 1}- ${ind?.nome || '—'}`,
                styles: { fontStyle: 'bold' as const, valign: 'middle' as const },
            },
            { content: '', styles: { valign: 'middle' as const } },
        ])

        for (const g of niveis) {
            const desc = def?.descritores[g] || `Nível ${g}`
            const marcada = s.graduacao === g ? '●' : ''
            body.push([
                { content: desc, styles: { valign: 'middle' as const } },
                {
                    content: `${g}${marcada ? '  ●' : ''}`,
                    styles: { halign: 'center' as const, valign: 'middle' as const },
                },
            ])
        }
    })

    if (body.length === 0) {
        body.push(['—', 'Sem indicadores registados', '—'])
    }

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Coeficiente de Reparação', 'Indicadores', 'Pontuação']],
        body,
        styles: {
            fontSize: 7,
            cellPadding: 1.2,
            lineColor: [40, 40, 40],
            lineWidth: 0.15,
            textColor: [20, 20, 20],
            valign: 'middle',
        },
        headStyles: {
            fillColor: [245, 245, 245],
            textColor: [20, 20, 20],
            fontStyle: 'bold',
            halign: 'center',
            valign: 'middle',
        },
        columnStyles: {
            0: { cellWidth: 28, halign: 'center', valign: 'middle' },
            1: { cellWidth: 'auto' },
            2: { cellWidth: 22, halign: 'center', valign: 'middle' },
        },
        theme: 'grid',
    })

    const lastTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
    return (lastTable?.finalY ?? y) + 6
}

/** Anexo III — colunas Iº / IIº / IIIº Trim + Média (p. 984). */
function drawTabelaAnual(
    doc: jsPDF,
    margin: number,
    y: number,
    scores: NonNullable<AdAvaliacao['scores']>,
    meta: FichaPdfMeta,
): number {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.text('Classificação dos Indicadores Anual / Trimestral', margin, y)
    y += 2

    const trimMap = meta.trimestraisPorIndicador || {}

    const body = scores.map((s, i) => {
        const ind = s.indicador
        const codigo = ind?.codigo || ''
        const t = trimMap[codigo] || {}
        const t1 = t.TRIM1 != null ? String(t.TRIM1) : '—'
        const t2 = t.TRIM2 != null ? String(t.TRIM2) : '—'
        const t3 = t.TRIM3 != null ? String(t.TRIM3) : '—'
        const vals = [t.TRIM1, t.TRIM2, t.TRIM3].filter(
            (v): v is number => v != null && !Number.isNaN(v),
        )
        const media =
            vals.length > 0
                ? (
                      Math.round(
                          (vals.reduce((a, b) => a + b, 0) / vals.length) * 100,
                      ) / 100
                  ).toFixed(2)
                : s.graduacao != null
                  ? String(s.graduacao)
                  : '—'
        return [String(i + 1), ind?.nome || '—', t1, t2, t3, media]
    })

    if (body.length === 0) {
        body.push(['—', 'Sem indicadores registados', '—', '—', '—', '—'])
    }

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['N.º', 'Indicadores', 'Iº Trim', 'IIº Trim', 'IIIº Trim', 'Média']],
        body,
        styles: {
            fontSize: 8,
            cellPadding: 1.6,
            lineColor: [40, 40, 40],
            lineWidth: 0.2,
            textColor: [20, 20, 20],
            valign: 'middle',
        },
        headStyles: {
            fillColor: [245, 245, 245],
            textColor: [20, 20, 20],
            fontStyle: 'bold',
            halign: 'center',
        },
        columnStyles: {
            0: { cellWidth: 10, halign: 'center' },
            1: { cellWidth: 'auto' },
            2: { cellWidth: 18, halign: 'center' },
            3: { cellWidth: 18, halign: 'center' },
            4: { cellWidth: 18, halign: 'center' },
            5: { cellWidth: 18, halign: 'center' },
        },
        theme: 'grid',
    })

    const lastTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
    y = (lastTable?.finalY ?? y) + 4

    doc.setFont('helvetica', 'italic')
    doc.setFontSize(7)
    doc.setTextColor(80, 80, 80)
    doc.text(
        'Nota (Anexo III): a pontuação trimestral é a nota atribuída pelo avaliador, resultado da soma de todos os indicadores; a média final é a soma dos trimestres dividida pelo n.º de trimestres.',
        margin,
        y,
        { maxWidth: doc.internal.pageSize.getWidth() - margin * 2 },
    )
    doc.setTextColor(0, 0, 0)
    return y + 10
}

/** Descritor oficial do nível marcado (para UI / PDF auxiliar). */
export function descritorGraduacao(
    instrumento: InstrumentoCodigo,
    indicadorCodigo: string,
    graduacao: number,
): string | null {
    const def = findIndicadorOficial(instrumento, indicadorCodigo)
    if (!def) return null
    return def.descritores[graduacao as 5 | 10 | 15 | 20] || null
}

export type { PeriodoAvaliacao }
