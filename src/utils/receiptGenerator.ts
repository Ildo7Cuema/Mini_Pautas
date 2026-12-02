import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { HeaderConfig, getOrgaoEducacao } from './headerConfigUtils'
import { imageUrlToBase64, getImageFormat } from './imageUtils'
import { PagamentoPropina, EscolaProfile } from '../types'
import { formatarValor, getNomeMes, getMetodoPagamentoLabel } from './tuitionPayments'
import { valorPorExtenso } from './valorPorExtenso'
import {
    AGT_CERT_FOOTER_H,
    AGT_QR_BOX_H,
    SIGNATURE_BLOCK_H,
    renderAgtCertFooter,
    renderAgtValidationBox,
} from './agtFiscalPdfBlock'

const COLORS = {
    ink: [15, 23, 42] as [number, number, number],
    muted: [100, 116, 139] as [number, number, number],
    line: [203, 213, 225] as [number, number, number],
    headerBg: [30, 64, 175] as [number, number, number],
    rowAlt: [248, 250, 252] as [number, number, number],
    totalBg: [236, 253, 245] as [number, number, number],
    totalInk: [6, 95, 70] as [number, number, number],
    annulBg: [254, 226, 226] as [number, number, number],
    annulInk: [185, 28, 28] as [number, number, number],
    softBand: [241, 245, 249] as [number, number, number],
}

/** Controlo impresso AGT: chars nas posições 1.ª, 11.ª, 21.ª e 31.ª do hash. */
export function formatHashControlAgT(hash?: string | null, fallback?: string | null): string {
    if (hash && hash.length >= 31) {
        return `${hash[0]}${hash[10]}${hash[20]}${hash[30]}`
    }
    return (fallback || 'XXXX').slice(0, 4).toUpperCase()
}

export function formatDocumentoFr(
    numeroRecibo: string,
    anoReferencia: number,
    tipoDocumento?: string | null
): { tipo: string; numeroExibicao: string; serie: string; sequencia: string } {
    const rawTipo = (tipoDocumento || 'FR').toUpperCase()
    const tipo = rawTipo === 'RG' ? 'FR' : rawTipo
    const seqMatch = numeroRecibo?.match(/(\d+)$/)
    const sequencia = (seqMatch?.[1] || '0').padStart(6, '0')
    const ano = anoReferencia || new Date().getFullYear()
    return {
        tipo,
        serie: 'A',
        sequencia,
        numeroExibicao: `${tipo} ${ano}/${sequencia}`
    }
}

/**
 * Official school header for tuition PDFs (receipts, reports)
 */
export async function renderOfficialSchoolHeader(
    doc: jsPDF,
    headerConfig: HeaderConfig | null | undefined,
    escola: { nome: string; provincia: string; municipio: string } | undefined,
    pageWidth: number,
    margin: number,
    options?: { compact?: boolean }
): Promise<number> {
    const compact = options?.compact === true
    let currentY = compact ? 8 : 14
    const maxLogoSize = compact ? 12 : 22
    const nameSize = compact ? 10 : 12
    const metaSize = compact ? 7 : Math.min(headerConfig?.tamanho_fonte_outros || 9, 10)
    const lineGap = compact ? 0.38 : 0.45

    if (headerConfig) {
        if (headerConfig.logo_url) {
            try {
                const base64Image = await imageUrlToBase64(headerConfig.logo_url)
                const imageFormat = getImageFormat(headerConfig.logo_url)

                const logoWidthPx = headerConfig.logo_width || 50
                const logoHeightPx = headerConfig.logo_height || 50

                let logoWidth = logoWidthPx * (compact ? 0.2 : 0.26)
                let logoHeight = logoHeightPx * (compact ? 0.2 : 0.26)

                if (logoWidth > maxLogoSize || logoHeight > maxLogoSize) {
                    const scale = Math.min(maxLogoSize / logoWidth, maxLogoSize / logoHeight)
                    logoWidth *= scale
                    logoHeight *= scale
                }

                const logoX = (pageWidth - logoWidth) / 2
                doc.addImage(base64Image, imageFormat, logoX, currentY, logoWidth, logoHeight)
                currentY += logoHeight + (compact ? 1.5 : 3)
            } catch (err) {
                console.error('Error adding logo to PDF:', err)
            }
        }

        doc.setFontSize(metaSize)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(...COLORS.ink)

        if (headerConfig.mostrar_republica && headerConfig.texto_republica) {
            doc.text(headerConfig.texto_republica, pageWidth / 2, currentY, { align: 'center' })
            currentY += metaSize * lineGap
        }

        if (headerConfig.mostrar_governo_provincial && headerConfig.provincia) {
            doc.text(`Governo Provincial da ${headerConfig.provincia}`, pageWidth / 2, currentY, { align: 'center' })
            currentY += metaSize * lineGap
        }

        if (headerConfig.mostrar_orgao_educacao && headerConfig.nivel_ensino) {
            const orgaoText = getOrgaoEducacao(
                headerConfig.nivel_ensino,
                headerConfig.provincia,
                headerConfig.municipio
            )
            doc.text(orgaoText, pageWidth / 2, currentY, { align: 'center' })
            currentY += metaSize * lineGap
        }

        doc.setFontSize(nameSize)
        doc.setFont('helvetica', 'bold')
        doc.text(headerConfig.nome_escola, pageWidth / 2, currentY, { align: 'center' })
        currentY += compact ? 3.5 : 5

        if (headerConfig.municipio || headerConfig.provincia) {
            doc.setFontSize(compact ? 6.5 : 8)
            doc.setFont('helvetica', 'normal')
            doc.setTextColor(...COLORS.muted)
            const local = [headerConfig.municipio, headerConfig.provincia].filter(Boolean).join(' · ')
            doc.text(local, pageWidth / 2, currentY, { align: 'center' })
            currentY += compact ? 2.5 : 4
        }
    } else if (escola) {
        doc.setFontSize(compact ? 7.5 : 9)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(...COLORS.ink)
        doc.text('REPÚBLICA DE ANGOLA', pageWidth / 2, currentY, { align: 'center' })
        currentY += compact ? 3.2 : 4.5
        doc.text(`GOVERNO PROVINCIAL DE ${escola.provincia.toUpperCase()}`, pageWidth / 2, currentY, { align: 'center' })
        currentY += compact ? 3.5 : 5

        doc.setFontSize(nameSize)
        doc.setFont('helvetica', 'bold')
        doc.text(escola.nome.toUpperCase(), pageWidth / 2, currentY, { align: 'center' })
        currentY += compact ? 3 : 4

        doc.setFontSize(compact ? 6.5 : 8)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(...COLORS.muted)
        doc.text(`${escola.municipio} · ${escola.provincia}`, pageWidth / 2, currentY, { align: 'center' })
        currentY += compact ? 2.5 : 4
    }

    doc.setDrawColor(...COLORS.headerBg)
    doc.setLineWidth(compact ? 0.8 : 1.1)
    doc.line(margin, currentY, pageWidth - margin, currentY)
    doc.setLineWidth(0.25)
    doc.line(margin, currentY + 1.2, pageWidth - margin, currentY + 1.2)
    currentY += compact ? 4.5 : 8

    return currentY
}

export interface GenerateReceiptOptions {
    /** 1.ª via (original) ou reimpressão */
    via?: 'original' | 'segunda'
}

/**
 * Factura-Recibo (FR) de propina — modelo EduGest alinhado ao DP 71/25 art. 10.º
 */
export async function generateReceiptPDF(
    pagamento: PagamentoPropina,
    headerConfig: HeaderConfig | null,
    escola: EscolaProfile | undefined,
    options: GenerateReceiptOptions = {}
): Promise<void> {
    const via = options.via || 'original'
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const margin = 12
    const contentWidth = pageWidth - margin * 2
    const bottomLimit = pageHeight - margin - AGT_CERT_FOOTER_H

    const escolaData = escola
        ? { nome: escola.nome, provincia: escola.provincia, municipio: escola.municipio }
        : undefined

    let currentY = await renderOfficialSchoolHeader(doc, headerConfig, escolaData, pageWidth, margin, {
        compact: true,
    })

    if (pagamento.estado === 'anulado') {
        doc.saveGraphicsState()
        doc.setTextColor(255, 210, 210)
        doc.setFontSize(42)
        doc.setFont('helvetica', 'bold')
        doc.text('ANULADO', pageWidth / 2, pageHeight / 2, {
            angle: 45,
            align: 'center',
            renderingMode: 'fill',
        })
        doc.restoreGraphicsState()
    }

    const docMeta = formatDocumentoFr(
        pagamento.numero_recibo,
        pagamento.ano_referencia,
        pagamento.tipo_documento
    )
    const isAnulado = pagamento.estado === 'anulado'
    const escolaNome = headerConfig?.nome_escola || escola?.nome || 'Escola'
    const escolaNif =
        (escola as any)?.nif || (escola?.configuracoes as any)?.nif || null
    if (!escolaNif) {
        throw new Error(
            'NIF do emitente em falta. Configure o NIF da escola (configurações) para emitir a Factura-Recibo com QR Code AGT.'
        )
    }
    const escolaContacto = [
        `NIF ${escolaNif}`,
        escola?.endereco || null,
        escola?.telefone || null,
        escola?.email || null,
    ]
        .filter(Boolean)
        .join(' · ')

    const alunoNome = pagamento.aluno?.nome_completo || '—'
    const processo = pagamento.aluno?.numero_processo || '—'
    const turmaInfo =
        (pagamento.aluno as any)?.turmas || (pagamento.aluno as any)?.turma || null
    const turmaNome = turmaInfo
        ? [turmaInfo.nome, turmaInfo.codigo_turma ? `(${turmaInfo.codigo_turma})` : null]
              .filter(Boolean)
              .join(' ')
        : '—'
    const adquirenteNome = pagamento.aluno?.nome_encarregado?.trim() || 'Consumidor final'
    const dataPagamento = new Date(pagamento.data_pagamento)
    const dataFmt = dataPagamento.toLocaleDateString('pt-AO', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    })
    const horaFmt = dataPagamento.toLocaleTimeString('pt-AO', {
        hour: '2-digit',
        minute: '2-digit',
    })
    const localPrestacao =
        [headerConfig?.municipio || escola?.municipio, headerConfig?.provincia || escola?.provincia]
            .filter(Boolean)
            .join(', ') || 'Angola'
    const periodo = `${getNomeMes(pagamento.mes_referencia)} ${pagamento.ano_referencia}`
    const metodo = getMetodoPagamentoLabel(pagamento.metodo_pagamento)
    const valorExtenso = valorPorExtenso(pagamento.valor)
    const hashControl = formatHashControlAgT(pagamento.hash, pagamento.hash_control)
    const viaLabel =
        via === 'segunda' ? '2.ª via, em conformidade com a original' : 'Original'

    if (escolaContacto) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(6)
        doc.setTextColor(...COLORS.muted)
        const contactoLines = doc.splitTextToSize(escolaContacto, contentWidth)
        doc.text(contactoLines.slice(0, 2), pageWidth / 2, currentY, { align: 'center' })
        currentY += Math.min(contactoLines.length, 2) * 2.6 + 1.5
    }

    const titleH = 9
    doc.setFillColor(...COLORS.softBand)
    doc.rect(margin, currentY, contentWidth, titleH, 'F')
    doc.setDrawColor(...COLORS.line)
    doc.setLineWidth(0.25)
    doc.rect(margin, currentY, contentWidth, titleH, 'S')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(...COLORS.ink)
    doc.text('FACTURA-RECIBO', margin + 2.5, currentY + 6)
    doc.setFontSize(11)
    doc.setTextColor(...COLORS.headerBg)
    doc.text(docMeta.tipo, pageWidth - margin - 2.5, currentY + 6, { align: 'right' })
    currentY += titleH + 2.5

    const metaH = 11
    doc.setDrawColor(...COLORS.line)
    doc.setFillColor(255, 255, 255)
    doc.rect(margin, currentY, contentWidth * 0.66, metaH, 'FD')
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5.5)
    doc.setTextColor(...COLORS.muted)
    doc.text('N.º DO DOCUMENTO', margin + 2.5, currentY + 3)
    doc.setFont('courier', 'bold')
    doc.setFontSize(9.5)
    doc.setTextColor(...COLORS.headerBg)
    doc.text(docMeta.numeroExibicao, margin + 2.5, currentY + 7.5)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5.5)
    doc.setTextColor(...COLORS.muted)
    doc.text(
        `Série ${docMeta.serie} · Ref. ${pagamento.numero_recibo}`,
        margin + contentWidth * 0.34,
        currentY + 7.5
    )

    const estadoW = contentWidth * 0.34
    const estadoX = margin + contentWidth * 0.66
    doc.setFillColor(...(isAnulado ? COLORS.annulBg : COLORS.totalBg))
    doc.rect(estadoX, currentY, estadoW, metaH, 'F')
    doc.setDrawColor(...(isAnulado ? COLORS.annulInk : COLORS.totalInk))
    doc.rect(estadoX, currentY, estadoW, metaH, 'S')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...(isAnulado ? COLORS.annulInk : COLORS.totalInk))
    doc.text(isAnulado ? 'ANULADO' : 'PAGO', estadoX + estadoW / 2, currentY + 4.8, {
        align: 'center',
    })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5.5)
    doc.text(viaLabel, estadoX + estadoW / 2, currentY + 8.8, { align: 'center' })
    currentY += metaH + 2.5

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...COLORS.ink)
    doc.text(`Emissão: ${dataFmt} ${horaFmt} · Local: ${localPrestacao}`, margin, currentY)
    currentY += 4

    const tablePad = { top: 0.9, bottom: 0.9, left: 2, right: 2 }
    const sectionGap = 4.5
    const labelCol = contentWidth * 0.28

    const sectionTitle = (label: string) => {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7.5)
        doc.setTextColor(...COLORS.headerBg)
        doc.text(label, margin, currentY)
        currentY += 2.2
    }

    sectionTitle('1. ADQUIRENTE / ENCARREGADO')
    autoTable(doc, {
        startY: currentY,
        margin: { left: margin, right: margin },
        tableWidth: contentWidth,
        theme: 'grid',
        styles: {
            font: 'helvetica',
            fontSize: 7.5,
            cellPadding: tablePad,
            lineColor: COLORS.line,
            lineWidth: 0.2,
            textColor: COLORS.ink,
            valign: 'middle',
            minCellHeight: 4.4,
        },
        columnStyles: {
            0: {
                cellWidth: labelCol,
                fillColor: COLORS.rowAlt,
                fontStyle: 'bold',
                textColor: COLORS.muted,
                fontSize: 7,
            },
            1: { cellWidth: contentWidth - labelCol, fontStyle: 'bold', fontSize: 7.5 },
        },
        body: [
            ['Nome', adquirenteNome],
            ['NIF', 'Consumidor final'],
            ['Aluno / Processo', `${alunoNome} · ${processo}`],
            ['Turma', turmaNome],
        ],
    })
    currentY = ((doc as any).lastAutoTable?.finalY || currentY) + sectionGap

    sectionTitle('2. DISCRIMINAÇÃO DO SERVIÇO')
    autoTable(doc, {
        startY: currentY,
        margin: { left: margin, right: margin },
        tableWidth: contentWidth,
        theme: 'grid',
        styles: {
            font: 'helvetica',
            fontSize: 7.5,
            cellPadding: tablePad,
            lineColor: COLORS.line,
            lineWidth: 0.2,
            textColor: COLORS.ink,
            valign: 'middle',
            minCellHeight: 4.6,
        },
        head: [['Descrição', 'Qtd.', 'Preço (Kz)', 'Total (Kz)']],
        headStyles: {
            fillColor: COLORS.headerBg,
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 7,
            halign: 'center',
            cellPadding: tablePad,
            minCellHeight: 4.6,
        },
        columnStyles: {
            0: { cellWidth: contentWidth * 0.48, halign: 'left' },
            1: { cellWidth: contentWidth * 0.1, halign: 'center' },
            2: { cellWidth: contentWidth * 0.21, halign: 'right' },
            3: { cellWidth: contentWidth * 0.21, halign: 'right', fontStyle: 'bold' },
        },
        body: [[
            `Propina / comparticipação — ${periodo}`,
            '1',
            formatarValor(pagamento.valor),
            formatarValor(pagamento.valor),
        ]],
        foot: [[
            {
                content: 'TOTAL A PAGAR',
                colSpan: 3,
                styles: {
                    fontStyle: 'bold',
                    fillColor: COLORS.totalBg,
                    textColor: COLORS.totalInk,
                    fontSize: 7,
                    cellPadding: tablePad,
                },
            },
            {
                content: formatarValor(pagamento.valor),
                styles: {
                    fontStyle: 'bold',
                    fillColor: COLORS.totalBg,
                    textColor: COLORS.totalInk,
                    halign: 'right',
                    fontSize: 8,
                    cellPadding: tablePad,
                },
            },
        ]],
    })
    currentY = ((doc as any).lastAutoTable?.finalY || currentY) + sectionGap

    sectionTitle('3. TOTAIS, IVA E PAGAMENTO')
    const obs = pagamento.observacao?.trim()
    const totaisBody: string[][] = [
        ['Base tributável', formatarValor(pagamento.valor)],
        ['IVA', 'Não liquidado — serviços de educação'],
        ['Total / Por extenso', `${formatarValor(pagamento.valor)} · ${valorExtenso}`],
        ['Pagamento', `${metodo} · ${isAnulado ? 'Anulado' : 'Pago'}`],
    ]
    if (obs) totaisBody.push(['Observação', obs.length > 90 ? `${obs.slice(0, 87)}...` : obs])

    autoTable(doc, {
        startY: currentY,
        margin: { left: margin, right: margin },
        tableWidth: contentWidth,
        theme: 'grid',
        styles: {
            font: 'helvetica',
            fontSize: 7.5,
            cellPadding: tablePad,
            lineColor: COLORS.line,
            lineWidth: 0.2,
            textColor: COLORS.ink,
            valign: 'middle',
            minCellHeight: 4.4,
        },
        columnStyles: {
            0: {
                cellWidth: labelCol,
                fillColor: COLORS.rowAlt,
                fontStyle: 'bold',
                textColor: COLORS.muted,
                fontSize: 7,
            },
            1: { cellWidth: contentWidth - labelCol },
        },
        body: totaisBody,
        didParseCell: (data) => {
            if (data.section === 'body' && data.row.index === 2 && data.column.index === 1) {
                data.cell.styles.fontStyle = 'bold'
                data.cell.styles.textColor = COLORS.totalInk
            }
        },
    })
    currentY = ((doc as any).lastAutoTable?.finalY || currentY) + sectionGap

    if (isAnulado && pagamento.motivo_anulacao) {
        doc.setFillColor(...COLORS.annulBg)
        doc.setDrawColor(...COLORS.annulInk)
        doc.roundedRect(margin, currentY, contentWidth, 8, 1, 1, 'FD')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(6)
        doc.setTextColor(...COLORS.annulInk)
        doc.text('ANULAÇÃO', margin + 2, currentY + 3)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(...COLORS.ink)
        const motivoLines = doc.splitTextToSize(`Motivo: ${pagamento.motivo_anulacao}`, contentWidth - 6)
        doc.setFontSize(6)
        doc.text(motivoLines.slice(0, 1), margin + 2, currentY + 6.2)
        currentY += 10
    }

    const reserve = AGT_QR_BOX_H + 8 + SIGNATURE_BLOCK_H + AGT_CERT_FOOTER_H + 4
    if (currentY + reserve > bottomLimit) {
        currentY = Math.min(currentY, bottomLimit - reserve)
    }

    // 4. Validação AGT (antes das assinaturas)
    currentY = await renderAgtValidationBox({
        doc,
        startY: currentY,
        margin,
        pageWidth,
        pageHeight,
        nifEmissor: String(escolaNif),
        numeroDocumento: docMeta.numeroExibicao,
        hash: pagamento.hash,
        hashControl,
        sistemaCertificado: pagamento.sistema_certificado,
        viaLabel,
        emitenteNome: escolaNome,
        sectionTitle: '4. VALIDAÇÃO AGT',
        includeCertFooter: false,
    })

    // 5. Assinaturas — último bloco (mesma página)
    let sigY = currentY + 3
    const maxSigTop = bottomLimit - SIGNATURE_BLOCK_H - AGT_CERT_FOOTER_H
    if (sigY > maxSigTop) sigY = Math.max(margin + 2, maxSigTop)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(...COLORS.headerBg)
    doc.text('5. ASSINATURAS', margin, sigY)
    sigY += 2.8

    const sigH = 18
    const sigWidth = (contentWidth - 10) / 2
    const leftSigCenter = margin + sigWidth / 2
    const rightSigCenter = margin + sigWidth + 10 + sigWidth / 2
    const lineY = sigY + 10

    doc.setDrawColor(...COLORS.line)
    doc.setFillColor(255, 255, 255)
    doc.setLineWidth(0.25)
    doc.roundedRect(margin, sigY, sigWidth, sigH, 1, 1, 'S')
    doc.roundedRect(margin + sigWidth + 10, sigY, sigWidth, sigH, 1, 1, 'S')
    doc.setDrawColor(...COLORS.muted)
    doc.setLineWidth(0.3)
    doc.line(margin + 6, lineY, margin + sigWidth - 6, lineY)
    doc.line(margin + sigWidth + 16, lineY, pageWidth - margin - 6, lineY)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6)
    doc.setTextColor(...COLORS.muted)
    doc.text('O(A) Encarregado / Pagador', leftSigCenter, lineY + 3.5, { align: 'center' })
    doc.text('A Direcção / Tesouraria', rightSigCenter, lineY + 3.5, { align: 'center' })
    doc.setFontSize(5.5)
    doc.text(escolaNome, rightSigCenter, lineY + 6.2, { align: 'center' })

    renderAgtCertFooter({
        doc,
        startY: sigY + sigH + 1,
        margin,
        pageWidth,
        pageHeight,
        nifEmissor: String(escolaNif),
        numeroDocumento: docMeta.numeroExibicao,
        hash: pagamento.hash,
        hashControl,
        sistemaCertificado: pagamento.sistema_certificado,
        viaLabel,
        emitenteNome: escolaNome,
    })

    doc.save(`FR_${docMeta.sequencia}_${pagamento.numero_recibo}.pdf`)
}
