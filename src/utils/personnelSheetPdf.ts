import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { HeaderConfig } from './headerConfigUtils'
import { resolveMapHeaderColor } from './headerConfigUtils'
import { renderOfficialSchoolHeader } from './receiptGenerator'
import { applyStandardPdfFooters } from './pdfFooter'

export function sheetText(value: unknown): string {
    if (value == null) return ''
    const text = String(value).trim()
    return text
}

export function sheetDate(value?: string | null): string {
    if (!value) return ''
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
    if (!match) return value
    return `${match[3]}/${match[2]}/${match[1]}`
}

export function sheetBool(value?: boolean | null): string {
    if (value === true) return 'Sim'
    if (value === false) return 'Não'
    return ''
}

export function sheetGenero(value?: string | null): string {
    if (value === 'M') return 'Masculino'
    if (value === 'F') return 'Feminino'
    return value || ''
}

export function sheetAtivo(value?: boolean | null): string {
    if (value === true) return 'Activo'
    if (value === false) return 'Inactivo'
    return ''
}

function hexToRgb(hex: string): [number, number, number] {
    const clean = hex.replace('#', '')
    if (clean.length !== 6) return [30, 64, 175]
    return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
    ]
}

export interface PersonnelSheetPdfOptions {
    title: string
    filename: string
    /** Rótulos das colunas escolhidas, por esta ordem. A coluna Nº é acrescentada. */
    columns: string[]
    rows: string[][]
    headerConfig?: HeaderConfig | null
    escola?: { nome: string; provincia?: string | null; municipio?: string | null }
    /** Linha sob o título, por exemplo o total e o filtro aplicado. */
    subtitle?: string
    /** Índice da coluna de dados (0 = primeira escolhida) a repetir quando a folha parte na horizontal. */
    repeatDataColumn?: number
}

/**
 * Lista em PDF no formato de folha de cálculo: cabeçalho institucional,
 * grelha com linhas e colunas, e quebra horizontal quando há muitos campos.
 */
export async function exportPersonnelSheetPdf(options: PersonnelSheetPdfOptions): Promise<void> {
    const {
        title,
        filename,
        columns,
        rows,
        headerConfig,
        escola,
        subtitle,
        repeatDataColumn = 0,
    } = options

    if (!columns.length) {
        throw new Error('Seleccione pelo menos um campo para imprimir.')
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    const pageWidth = doc.internal.pageSize.getWidth()
    const margin = 8

    const escolaHeader =
        escola?.nome && escola.provincia
            ? {
                  nome: escola.nome,
                  provincia: escola.provincia,
                  municipio: escola.municipio || '',
              }
            : undefined

    let y = margin
    if (headerConfig?.nome_escola || escolaHeader) {
        y = await renderOfficialSchoolHeader(
            doc,
            headerConfig,
            escolaHeader,
            pageWidth,
            margin,
            { compact: true },
        )
    } else if (escola?.nome) {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(11)
        doc.text(escola.nome, pageWidth / 2, y + 4, { align: 'center' })
        y += 10
    }

    doc.setTextColor(15, 23, 42)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text(title, pageWidth / 2, y, { align: 'center' })
    y += 5

    if (subtitle) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        doc.setTextColor(71, 85, 105)
        doc.text(subtitle, pageWidth / 2, y, { align: 'center' })
        y += 4
    }

    const headRgb = hexToRgb(resolveMapHeaderColor(headerConfig))
    const fontSize = columns.length > 12 ? 6.5 : columns.length > 8 ? 7 : 8
    const repeatIndex = 1 + repeatDataColumn

    autoTable(doc, {
        startY: y + 1,
        margin: { top: 10, left: margin, right: margin, bottom: 16 },
        head: [['Nº', ...columns]],
        body: rows.map((row, index) => [String(index + 1), ...columns.map((_, i) => row[i] || '')]),
        theme: 'grid',
        showHead: 'everyPage',
        horizontalPageBreak: true,
        horizontalPageBreakRepeat: repeatIndex > 0 ? [0, repeatIndex] : [0],
        styles: {
            font: 'helvetica',
            fontSize,
            cellPadding: 1.3,
            lineColor: [148, 163, 184],
            lineWidth: 0.15,
            textColor: [15, 23, 42],
            overflow: 'linebreak',
            valign: 'middle',
        },
        headStyles: {
            fillColor: headRgb,
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            halign: 'center',
            fontSize,
            lineColor: headRgb,
            lineWidth: 0.15,
        },
        alternateRowStyles: {
            fillColor: [241, 245, 249],
        },
        columnStyles: {
            0: { halign: 'center', cellWidth: 12 },
        },
    })

    applyStandardPdfFooters(doc, { dateOnly: true })
    doc.save(filename)
}
