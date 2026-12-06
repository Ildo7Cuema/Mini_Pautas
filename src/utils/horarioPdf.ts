import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { HeaderConfig } from './headerConfigUtils'
import { getOrgaoEducacao } from './headerConfigUtils'
import { imageUrlToBase64, getImageFormat } from './imageUtils'
import { applyStandardPdfFooters } from './pdfFooter'
import { labelDiaLectivo } from './horarioGenerator'
import type { DiaLectivo } from '../types'

export interface HorarioPdfBloco {
    indice_bloco: number
    hora_inicio: string
    hora_fim: string
}

export interface HorarioPdfCelula {
    dia: DiaLectivo
    indice_bloco: number
    disciplina: string
    professor?: string
}

export interface HorarioPdfPage {
    titulo: string
    subtitulo?: string
    diasActivos: DiaLectivo[]
    blocos: HorarioPdfBloco[]
    celulas: HorarioPdfCelula[]
}

export interface HorarioPdfSharedOptions {
    headerConfig?: HeaderConfig | null
    escolaNomeFallback?: string
    /** Nomes opcionais sob as linhas de assinatura */
    directorPedagogico?: string
    directorEscola?: string
    filename?: string
    /** Abre diálogo de impressão do browser em vez de descarregar */
    autoPrint?: boolean
}

export type HorarioPdfOptions = HorarioPdfSharedOptions & HorarioPdfPage

async function renderInstitutionHeader(
    doc: jsPDF,
    headerConfig: HeaderConfig | null | undefined,
    escolaNomeFallback: string | undefined,
    pageWidth: number
): Promise<number> {
    const centerX = pageWidth / 2
    let y = 10

    if (headerConfig) {
        if (headerConfig.logo_url) {
            try {
                const logoBase64 = await imageUrlToBase64(headerConfig.logo_url)
                const imageFormat = getImageFormat(headerConfig.logo_url)
                const logoW = Math.min(headerConfig.logo_width || 14, 16)
                const logoH = Math.min(headerConfig.logo_height || 14, 16)
                doc.addImage(logoBase64, imageFormat, centerX - logoW / 2, 6, logoW, logoH)
                y = 6 + logoH + 2
            } catch {
                // logo opcional
            }
        }

        if (headerConfig.mostrar_republica && headerConfig.texto_republica) {
            doc.setFontSize(8)
            doc.setFont('helvetica', 'bold')
            doc.text(headerConfig.texto_republica.toUpperCase(), centerX, y, { align: 'center' })
            y += 3.5
        }

        if (headerConfig.mostrar_governo_provincial && headerConfig.provincia) {
            doc.setFontSize(7)
            doc.setFont('helvetica', 'normal')
            doc.text(`Governo Provincial da ${headerConfig.provincia}`, centerX, y, { align: 'center' })
            y += 3.2
        }

        if (headerConfig.mostrar_orgao_educacao && headerConfig.nivel_ensino) {
            doc.setFontSize(7)
            doc.setFont('helvetica', 'normal')
            doc.text(
                getOrgaoEducacao(headerConfig.nivel_ensino, headerConfig.provincia, headerConfig.municipio),
                centerX,
                y,
                { align: 'center' }
            )
            y += 3.2
        }

        if (headerConfig.nome_escola) {
            doc.setFontSize(9)
            doc.setFont('helvetica', 'bold')
            doc.text(headerConfig.nome_escola, centerX, y, { align: 'center' })
            y += 4
        }
    } else if (escolaNomeFallback) {
        doc.setFontSize(10)
        doc.setFont('helvetica', 'bold')
        doc.text(escolaNomeFallback.toUpperCase(), centerX, y, { align: 'center' })
        y += 5
    }

    doc.setDrawColor(80, 80, 80)
    doc.setLineWidth(0.3)
    doc.line(12, y, pageWidth - 12, y)
    return y + 4
}

function cellMap(celulas: HorarioPdfCelula[]): Map<string, HorarioPdfCelula> {
    const map = new Map<string, HorarioPdfCelula>()
    for (const c of celulas) {
        map.set(`${c.dia}-${c.indice_bloco}`, c)
    }
    return map
}

async function drawHorarioPage(
    doc: jsPDF,
    page: HorarioPdfPage,
    shared: HorarioPdfSharedOptions,
    opts?: { addNewPage?: boolean }
): Promise<void> {
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const marginX = 12

    if (opts?.addNewPage) doc.addPage()

    let y = await renderInstitutionHeader(
        doc,
        shared.headerConfig,
        shared.escolaNomeFallback,
        pageWidth
    )

    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    doc.text(page.titulo.toUpperCase(), pageWidth / 2, y, { align: 'center' })
    y += 5

    if (page.subtitulo) {
        doc.setFontSize(8)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(60, 60, 60)
        doc.text(page.subtitulo, pageWidth / 2, y, { align: 'center' })
        doc.setTextColor(0, 0, 0)
        y += 4
    }

    const byCell = cellMap(page.celulas)
    const head = ['Tempo / Dia', ...page.diasActivos.map((d) => labelDiaLectivo(d))]
    const body = page.blocos.map((b) => {
        const row: string[] = [`${b.hora_inicio}–${b.hora_fim}`]
        for (const dia of page.diasActivos) {
            const c = byCell.get(`${dia}-${b.indice_bloco}`)
            if (!c) {
                row.push('')
                continue
            }
            row.push(c.professor ? `${c.disciplina}\n${c.professor}` : c.disciplina)
        }
        return row
    })

    autoTable(doc, {
        startY: y,
        head: [head],
        body,
        theme: 'grid',
        margin: { left: marginX, right: marginX },
        styles: {
            font: 'helvetica',
            fontSize: 6.5,
            cellPadding: { top: 0.8, right: 0.8, bottom: 0.8, left: 0.8 },
            lineColor: [0, 0, 0],
            lineWidth: 0.1,
            textColor: [20, 20, 20],
            valign: 'middle',
            halign: 'center',
            overflow: 'linebreak',
            minCellHeight: 7,
        },
        headStyles: {
            fillColor: [226, 232, 240],
            textColor: [15, 23, 42],
            fontStyle: 'bold',
            fontSize: 7,
            halign: 'center',
            lineWidth: 0.15,
            lineColor: [0, 0, 0],
            cellPadding: { top: 1, right: 1, bottom: 1, left: 1 },
        },
        bodyStyles: {
            fillColor: [255, 255, 255],
        },
        alternateRowStyles: {
            fillColor: [248, 250, 252],
        },
        columnStyles: {
            0: {
                cellWidth: 28,
                fontStyle: 'bold',
                fillColor: [241, 245, 249],
                halign: 'center',
            },
        },
        didParseCell: (data) => {
            if (data.section === 'body' && data.column.index === 0) {
                data.cell.styles.fillColor = [241, 245, 249]
                data.cell.styles.fontStyle = 'bold'
            }
        },
    })

    const tableEndY =
        (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 40
    let sigY = tableEndY + 6

    doc.setFillColor(254, 249, 195)
    doc.setDrawColor(202, 138, 4)
    doc.setLineWidth(0.15)
    const noteH = 6
    if (sigY + noteH + 22 > pageHeight - 12) {
        doc.addPage()
        sigY = 14
    }
    doc.rect(marginX, sigY, pageWidth - marginX * 2, noteH, 'FD')
    doc.setFontSize(6.5)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(113, 63, 18)
    doc.text(
        'AFIXAÇÃO OBRIGATÓRIA — Após a publicação, este horário deve ser afixado na vitrina da instituição.',
        pageWidth / 2,
        sigY + 4,
        { align: 'center', maxWidth: pageWidth - marginX * 2 - 4 }
    )
    doc.setTextColor(0, 0, 0)
    sigY += noteH + 10

    // Linhas de assinatura curtas (estilo documentos institucionais)
    const sigW = 62
    const leftX = marginX + 18
    const rightX = pageWidth - marginX - 18 - sigW

    doc.setDrawColor(60, 60, 60)
    doc.setLineWidth(0.2)
    doc.line(leftX, sigY, leftX + sigW, sigY)
    doc.line(rightX, sigY, rightX + sigW, sigY)

    doc.setFontSize(6.5)
    doc.setFont('helvetica', 'bold')
    doc.text('Director Pedagógico / Director Administrativo', leftX + sigW / 2, sigY + 4, {
        align: 'center',
    })
    doc.text('Director da Escola', rightX + sigW / 2, sigY + 4, { align: 'center' })

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    if (shared.directorPedagogico?.trim()) {
        doc.text(shared.directorPedagogico.trim(), leftX + sigW / 2, sigY + 7.5, { align: 'center' })
    }
    if (shared.directorEscola?.trim()) {
        doc.text(shared.directorEscola.trim(), rightX + sigW / 2, sigY + 7.5, { align: 'center' })
    }

    const dataLocal = new Date().toLocaleDateString('pt-AO')
    doc.setFontSize(6)
    doc.setTextColor(100, 100, 100)
    doc.text(`Data: ${dataLocal}`, pageWidth / 2, sigY + 12, { align: 'center' })
    doc.setTextColor(0, 0, 0)
}

function finalizePdf(
    doc: jsPDF,
    options: Pick<HorarioPdfSharedOptions, 'filename' | 'autoPrint'>,
    defaultFilename: string
): void {
    applyStandardPdfFooters(doc, { dateOnly: true })

    if (options.autoPrint) {
        doc.autoPrint()
        const blobUrl = doc.output('bloburl')
        window.open(blobUrl, '_blank')
        return
    }

    doc.save(options.filename || defaultFilename)
}

/**
 * Exporta um horário semanal em PDF A4 paisagem.
 */
export async function generateHorarioSemanalPDF(options: HorarioPdfOptions): Promise<void> {
    const {
        headerConfig = null,
        escolaNomeFallback,
        titulo,
        subtitulo,
        diasActivos,
        blocos,
        celulas,
        directorPedagogico,
        directorEscola,
        filename,
        autoPrint,
    } = options

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    const shared: HorarioPdfSharedOptions = {
        headerConfig,
        escolaNomeFallback,
        directorPedagogico,
        directorEscola,
        filename,
        autoPrint,
    }

    await drawHorarioPage(doc, { titulo, subtitulo, diasActivos, blocos, celulas }, shared)

    const safeName =
        filename ||
        `horario_${titulo
            .toLowerCase()
            .replace(/[^a-z0-9]+/gi, '_')
            .replace(/^_|_$/g, '')
            .slice(0, 40)}_${new Date().toISOString().slice(0, 10)}.pdf`

    finalizePdf(doc, shared, safeName)
}

/**
 * Exporta/imprime vários horários num único PDF (uma grelha por página).
 */
export async function generateHorariosLotePDF(options: {
    pages: HorarioPdfPage[]
    headerConfig?: HeaderConfig | null
    escolaNomeFallback?: string
    directorPedagogico?: string
    directorEscola?: string
    filename?: string
    autoPrint?: boolean
}): Promise<{ total: number }> {
    const pages = options.pages.filter((p) => p.blocos.length > 0)
    if (pages.length === 0) {
        throw new Error('Nenhum horário com blocos para exportar.')
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    const shared: HorarioPdfSharedOptions = {
        headerConfig: options.headerConfig ?? null,
        escolaNomeFallback: options.escolaNomeFallback,
        directorPedagogico: options.directorPedagogico,
        directorEscola: options.directorEscola,
        filename: options.filename,
        autoPrint: options.autoPrint,
    }

    for (let i = 0; i < pages.length; i++) {
        await drawHorarioPage(doc, pages[i], shared, { addNewPage: i > 0 })
    }

    const date = new Date().toISOString().slice(0, 10)
    finalizePdf(
        doc,
        shared,
        options.filename || `horarios_lote_${pages.length}_grelhas_${date}.pdf`
    )

    return { total: pages.length }
}
