/**
 * Bloco fiscal AGT compacto para Factura-Recibo (1 página).
 * QR + NIF + nº documento numa caixa baixa; hash/controlo/certificação em linhas curtas.
 */
import type jsPDF from 'jspdf'
import { generateAgtQrDataUrl } from './agtQrCode'

function formatHashControlAgT(hash?: string | null, fallback?: string | null): string {
    if (hash && hash.length >= 31) {
        return `${hash[0]}${hash[10]}${hash[20]}${hash[30]}`
    }
    return (fallback || 'XXXX').slice(0, 4).toUpperCase()
}

const COLORS = {
    ink: [15, 23, 42] as [number, number, number],
    muted: [100, 116, 139] as [number, number, number],
    line: [203, 213, 225] as [number, number, number],
    headerBg: [30, 64, 175] as [number, number, number],
    softBand: [241, 245, 249] as [number, number, number],
}

export interface AgtFiscalBlockParams {
    doc: jsPDF
    startY: number
    margin: number
    pageWidth: number
    pageHeight: number
    nifEmissor: string
    numeroDocumento: string
    hash?: string | null
    hashControl?: string | null
    sistemaCertificado?: string | null
    viaLabel: string
    emitenteNome: string
    sectionTitle?: string
    /**
     * Se false (omissão), desenha só a caixa QR+NIF.
     * O rodapé hash/certificação fica para depois das assinaturas.
     */
    includeCertFooter?: boolean
}

/** Altura aproximada da caixa QR compacta (mm). */
export const AGT_QR_BOX_H = 22
/** Altura do rodapé hash/cert (mm). */
export const AGT_CERT_FOOTER_H = 14
/** Altura do bloco de assinaturas compacto (mm). */
export const SIGNATURE_BLOCK_H = 26

/**
 * Caixa de validação AGT compacta (texto + QR pequeno). Sem salto de página.
 */
export async function renderAgtValidationBox(params: AgtFiscalBlockParams): Promise<number> {
    const {
        doc,
        margin,
        pageWidth,
        nifEmissor,
        numeroDocumento,
        sectionTitle = '4. VALIDAÇÃO AGT',
    } = params

    const contentWidth = pageWidth - margin * 2
    const qrSize = 18
    const boxPad = 2.2
    const boxH = AGT_QR_BOX_H

    const { dataUrl: qrDataUrl, url: consultaUrl } = await generateAgtQrDataUrl(
        String(nifEmissor),
        numeroDocumento,
        { width: 220 }
    )

    let y = params.startY + 1.5
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(...COLORS.headerBg)
    doc.text(sectionTitle, margin, y)
    y += 2.8

    const boxY = y
    doc.setFillColor(...COLORS.softBand)
    doc.setDrawColor(...COLORS.line)
    doc.setLineWidth(0.3)
    doc.roundedRect(margin, boxY, contentWidth, boxH, 1, 1, 'FD')

    const textMaxW = contentWidth - qrSize - boxPad * 3 - 4
    let textY = boxY + boxPad + 3.2

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.5)
    doc.setTextColor(...COLORS.ink)
    doc.text('Consulta AGT (QR)', margin + boxPad, textY)
    textY += 3.2

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6)
    doc.setTextColor(...COLORS.ink)
    doc.text(`NIF emissor: ${nifEmissor}`, margin + boxPad, textY)
    textY += 2.8
    doc.text(`N.º documento: ${numeroDocumento}`, margin + boxPad, textY)
    textY += 3

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5)
    doc.setTextColor(...COLORS.muted)
    const urlLines = doc.splitTextToSize(consultaUrl, textMaxW)
    doc.text(urlLines.slice(0, 2), margin + boxPad, textY)

    const qrX = pageWidth - margin - boxPad - qrSize
    const qrY = boxY + (boxH - qrSize) / 2
    doc.setFillColor(255, 255, 255)
    doc.setDrawColor(...COLORS.line)
    doc.roundedRect(qrX - 1, qrY - 1, qrSize + 2, qrSize + 2, 0.8, 0.8, 'FD')
    doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize)

    return boxY + boxH + 4
}

/** Rodapé técnico compacto (hash, controlo, menção) — após assinaturas. */
export function renderAgtCertFooter(params: AgtFiscalBlockParams): number {
    const { doc, margin, pageWidth, viaLabel, emitenteNome } = params
    const contentWidth = pageWidth - margin * 2
    const hashControl = formatHashControlAgT(params.hash, params.hashControl)

    let y = params.startY + 1.5
    doc.setDrawColor(...COLORS.line)
    doc.setLineWidth(0.3)
    doc.setLineDashPattern([1, 1], 0)
    doc.line(margin, y, pageWidth - margin, y)
    doc.setLineDashPattern([], 0)
    y += 3.2

    const hashText = params.hash || '—'
    doc.setFont('courier', 'normal')
    doc.setFontSize(5.5)
    doc.setTextColor(...COLORS.muted)
    const hashLines = doc.splitTextToSize(`Hash: ${hashText}`, contentWidth * 0.7)
    doc.text(hashLines.slice(0, 1), margin, y)
    doc.setFont('courier', 'bold')
    doc.text(`Controlo: ${hashControl}`, pageWidth - margin, y, { align: 'right' })
    y += 3.2

    const certBase =
        (params.sistemaCertificado && params.sistemaCertificado.trim()) ||
        'Processado por programa validado n.º 000/AGT/2024'
    const certText = `${hashControl}-${certBase.replace(
        /^Processado por programa válido/,
        'Processado por programa validado'
    )}`
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.5)
    doc.setTextColor(...COLORS.ink)
    const certLines = doc.splitTextToSize(certText, contentWidth - 2)
    doc.text(certLines.slice(0, 2), pageWidth / 2, y, { align: 'center' })
    y += Math.min(certLines.length, 2) * 2.8 + 1.5

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5.5)
    doc.setTextColor(...COLORS.muted)
    doc.text(
        `${viaLabel} · ${new Date().toLocaleString('pt-AO')} · ${emitenteNome}`,
        pageWidth / 2,
        y,
        { align: 'center' }
    )
    return y + 2
}

/** Compat: caixa QR + (opcional) rodapé. Sem criar nova página. */
export async function renderAgtFiscalBlock(params: AgtFiscalBlockParams): Promise<number> {
    let y = await renderAgtValidationBox(params)
    if (params.includeCertFooter !== false) {
        y = renderAgtCertFooter({ ...params, startY: y })
    }
    return y
}
