import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { HeaderConfig, getOrgaoEducacao } from './headerConfigUtils'
import { imageUrlToBase64, getImageFormat } from './imageUtils'
import { PagamentoPropina, EscolaProfile } from '../types'
import { formatarValor, getNomeMes, getMetodoPagamentoLabel } from './tuitionPayments'
import { valorPorExtenso } from './valorPorExtenso'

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
    margin: number
): Promise<number> {
    let currentY = 14

    if (headerConfig) {
        if (headerConfig.logo_url) {
            try {
                const base64Image = await imageUrlToBase64(headerConfig.logo_url)
                const imageFormat = getImageFormat(headerConfig.logo_url)

                const maxLogoSize = 22
                const logoWidthPx = headerConfig.logo_width || 50
                const logoHeightPx = headerConfig.logo_height || 50

                let logoWidth = logoWidthPx * 0.26
                let logoHeight = logoHeightPx * 0.26

                if (logoWidth > maxLogoSize || logoHeight > maxLogoSize) {
                    const scale = Math.min(maxLogoSize / logoWidth, maxLogoSize / logoHeight)
                    logoWidth *= scale
                    logoHeight *= scale
                }

                const logoX = (pageWidth - logoWidth) / 2
                doc.addImage(base64Image, imageFormat, logoX, currentY, logoWidth, logoHeight)
                currentY += logoHeight + 3
            } catch (err) {
                console.error('Error adding logo to PDF:', err)
            }
        }

        const fontSize = Math.min(headerConfig.tamanho_fonte_outros || 9, 10)
        doc.setFontSize(fontSize)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(...COLORS.ink)

        if (headerConfig.mostrar_republica && headerConfig.texto_republica) {
            doc.text(headerConfig.texto_republica, pageWidth / 2, currentY, { align: 'center' })
            currentY += fontSize * 0.45
        }

        if (headerConfig.mostrar_governo_provincial && headerConfig.provincia) {
            doc.text(`Governo Provincial da ${headerConfig.provincia}`, pageWidth / 2, currentY, { align: 'center' })
            currentY += fontSize * 0.45
        }

        if (headerConfig.mostrar_orgao_educacao && headerConfig.nivel_ensino) {
            const orgaoText = getOrgaoEducacao(
                headerConfig.nivel_ensino,
                headerConfig.provincia,
                headerConfig.municipio
            )
            doc.text(orgaoText, pageWidth / 2, currentY, { align: 'center' })
            currentY += fontSize * 0.45
        }

        doc.setFontSize(12)
        doc.setFont('helvetica', 'bold')
        doc.text(headerConfig.nome_escola, pageWidth / 2, currentY, { align: 'center' })
        currentY += 5

        if (headerConfig.municipio || headerConfig.provincia) {
            doc.setFontSize(8)
            doc.setFont('helvetica', 'normal')
            doc.setTextColor(...COLORS.muted)
            const local = [headerConfig.municipio, headerConfig.provincia].filter(Boolean).join(' · ')
            doc.text(local, pageWidth / 2, currentY, { align: 'center' })
            currentY += 4
        }
    } else if (escola) {
        doc.setFontSize(9)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(...COLORS.ink)
        doc.text('REPÚBLICA DE ANGOLA', pageWidth / 2, currentY, { align: 'center' })
        currentY += 4.5
        doc.text(`GOVERNO PROVINCIAL DE ${escola.provincia.toUpperCase()}`, pageWidth / 2, currentY, { align: 'center' })
        currentY += 5

        doc.setFontSize(12)
        doc.setFont('helvetica', 'bold')
        doc.text(escola.nome.toUpperCase(), pageWidth / 2, currentY, { align: 'center' })
        currentY += 4

        doc.setFontSize(8)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(...COLORS.muted)
        doc.text(`${escola.municipio} · ${escola.provincia}`, pageWidth / 2, currentY, { align: 'center' })
        currentY += 4
    }

    doc.setDrawColor(...COLORS.headerBg)
    doc.setLineWidth(1.1)
    doc.line(margin, currentY, pageWidth - margin, currentY)
    doc.setLineWidth(0.3)
    doc.line(margin, currentY + 1.6, pageWidth - margin, currentY + 1.6)
    currentY += 8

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
    const margin = 16
    const contentWidth = pageWidth - margin * 2

    const escolaData = escola
        ? {
            nome: escola.nome,
            provincia: escola.provincia,
            municipio: escola.municipio
        }
        : undefined

    let currentY = await renderOfficialSchoolHeader(doc, headerConfig, escolaData, pageWidth, margin)

    if (pagamento.estado === 'anulado') {
        doc.saveGraphicsState()
        doc.setTextColor(255, 210, 210)
        doc.setFontSize(48)
        doc.setFont('helvetica', 'bold')
        doc.text('ANULADO', pageWidth / 2, pageHeight / 2, {
            angle: 45,
            align: 'center',
            renderingMode: 'fill'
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
        (escola as any)?.nif ||
        (escola?.configuracoes as any)?.nif ||
        null
    const escolaContacto = [
        escolaNif ? `NIF ${escolaNif}` : null,
        escola?.endereco || null,
        escola?.telefone || null,
        escola?.email || null
    ].filter(Boolean).join(' · ')

    const alunoNome = pagamento.aluno?.nome_completo || '—'
    const processo = pagamento.aluno?.numero_processo || '—'
    const turmaInfo =
        (pagamento.aluno as any)?.turmas ||
        (pagamento.aluno as any)?.turma ||
        null
    const turmaNome = turmaInfo
        ? [turmaInfo.nome, turmaInfo.codigo_turma ? `(${turmaInfo.codigo_turma})` : null]
            .filter(Boolean)
            .join(' ')
        : '—'

    const adquirenteNome =
        pagamento.aluno?.nome_encarregado?.trim() ||
        'Consumidor final'
    const adquirenteNif = 'Consumidor final'

    const dataPagamento = new Date(pagamento.data_pagamento)
    const dataFmt = dataPagamento.toLocaleDateString('pt-AO', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    })
    const dataLonga = dataPagamento.toLocaleDateString('pt-AO', {
        day: '2-digit',
        month: 'long',
        year: 'numeric'
    })
    const horaFmt = dataPagamento.toLocaleTimeString('pt-AO', {
        hour: '2-digit',
        minute: '2-digit'
    })
    const localPrestacao = [
        headerConfig?.municipio || escola?.municipio,
        headerConfig?.provincia || escola?.provincia
    ].filter(Boolean).join(', ') || 'Angola'

    const periodo = `${getNomeMes(pagamento.mes_referencia)} ${pagamento.ano_referencia}`
    const metodo = getMetodoPagamentoLabel(pagamento.metodo_pagamento)
    const valorExtenso = valorPorExtenso(pagamento.valor)
    const hashControl = formatHashControlAgT(pagamento.hash, pagamento.hash_control)
    const viaLabel =
        via === 'segunda'
            ? '2.ª via, em conformidade com a original'
            : 'Original'

    // Emitente (contactos sob o cabeçalho institucional)
    if (escolaContacto) {
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(7)
        doc.setTextColor(...COLORS.muted)
        const contactoLines = doc.splitTextToSize(escolaContacto, contentWidth)
        doc.text(contactoLines, pageWidth / 2, currentY, { align: 'center' })
        currentY += contactoLines.length * 3.2 + 2
    }

    // Título FACTURA-RECIBO
    doc.setFillColor(...COLORS.softBand)
    doc.rect(margin, currentY, contentWidth, 14, 'F')
    doc.setDrawColor(...COLORS.line)
    doc.setLineWidth(0.3)
    doc.rect(margin, currentY, contentWidth, 14, 'S')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(...COLORS.ink)
    doc.text('FACTURA-RECIBO', margin + 3, currentY + 6)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(14)
    doc.setTextColor(...COLORS.headerBg)
    doc.text(docMeta.tipo, pageWidth - margin - 3, currentY + 6.5, { align: 'right' })

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...COLORS.muted)
    doc.text(
        'Documento que comprova a prestação e o pagamento no acto (DP 71/25)',
        margin + 3,
        currentY + 11
    )
    currentY += 17

    // Meta: número / série / datas / estado
    const metaH = 16
    doc.setDrawColor(...COLORS.line)
    doc.setFillColor(255, 255, 255)
    doc.rect(margin, currentY, contentWidth * 0.62, metaH, 'FD')

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...COLORS.muted)
    doc.text('N.º DO DOCUMENTO', margin + 3, currentY + 3.5)
    doc.setFont('courier', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(...COLORS.headerBg)
    doc.text(docMeta.numeroExibicao, margin + 3, currentY + 8.2)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...COLORS.muted)
    doc.text(
        `Série ${docMeta.serie}  ·  Ref. interna: ${pagamento.numero_recibo}`,
        margin + 3,
        currentY + 13
    )

    const estadoW = contentWidth * 0.38
    const estadoX = margin + contentWidth * 0.62
    doc.setFillColor(...(isAnulado ? COLORS.annulBg : COLORS.totalBg))
    doc.rect(estadoX, currentY, estadoW, metaH, 'F')
    doc.setDrawColor(...(isAnulado ? COLORS.annulInk : COLORS.totalInk))
    doc.rect(estadoX, currentY, estadoW, metaH, 'S')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(...(isAnulado ? COLORS.annulInk : COLORS.totalInk))
    doc.text(
        isAnulado ? 'ANULADO' : 'PAGO',
        estadoX + estadoW / 2,
        currentY + 6.5,
        { align: 'center' }
    )
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.text(viaLabel, estadoX + estadoW / 2, currentY + 11.5, { align: 'center' })
    currentY += metaH + 4

    // Datas / local
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...COLORS.ink)
    doc.text(`Data de emissão: ${dataFmt} ${horaFmt}`, margin, currentY)
    doc.text(`Local: ${localPrestacao}`, pageWidth - margin, currentY, { align: 'right' })
    currentY += 4
    doc.setTextColor(...COLORS.muted)
    doc.setFontSize(7)
    doc.text(
        `Data/hora da prestação do serviço: ${dataLonga} · ${horaFmt}`,
        margin,
        currentY
    )
    currentY += 6

    const tablePad = { top: 1.15, bottom: 1.15, left: 2.5, right: 2.5 }
    const sectionGap = 4

    // 1. Adquirente / Encarregado + aluno
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...COLORS.headerBg)
    doc.text('1. ADQUIRENTE / ENCARREGADO', margin, currentY)
    currentY += 1.5

    autoTable(doc, {
        startY: currentY,
        margin: { left: margin, right: margin },
        tableWidth: contentWidth,
        theme: 'grid',
        styles: {
            font: 'helvetica',
            fontSize: 8.5,
            cellPadding: tablePad,
            lineColor: COLORS.line,
            lineWidth: 0.25,
            textColor: COLORS.ink,
            valign: 'middle',
            minCellHeight: 5.2
        },
        columnStyles: {
            0: { cellWidth: contentWidth * 0.32, fillColor: COLORS.rowAlt, fontStyle: 'bold', textColor: COLORS.muted, fontSize: 7.5 },
            1: { cellWidth: contentWidth * 0.68, fontStyle: 'bold' }
        },
        body: [
            ['Nome', adquirenteNome],
            ['NIF', adquirenteNif],
            ['Aluno', alunoNome],
            ['N.º de processo', processo],
            ['Turma', turmaNome],
            ['Emitente', escolaNome]
        ],
        didParseCell: (data) => {
            if (data.section === 'body' && data.column.index === 0) {
                data.cell.styles.fontStyle = 'bold'
                data.cell.styles.textColor = COLORS.muted
                data.cell.styles.fillColor = COLORS.rowAlt
            }
        }
    })

    currentY = ((doc as any).lastAutoTable?.finalY || currentY) + sectionGap

    // 2. Linhas do documento
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...COLORS.headerBg)
    doc.text('2. DISCRIMINAÇÃO DO SERVIÇO', margin, currentY)
    currentY += 1.5

    autoTable(doc, {
        startY: currentY,
        margin: { left: margin, right: margin },
        tableWidth: contentWidth,
        theme: 'grid',
        styles: {
            font: 'helvetica',
            fontSize: 8.5,
            cellPadding: { top: 1.3, bottom: 1.3, left: 2.5, right: 2.5 },
            lineColor: COLORS.line,
            lineWidth: 0.25,
            textColor: COLORS.ink,
            valign: 'middle',
            minCellHeight: 5.4
        },
        head: [['Descrição', 'Qtd.', 'Preço unit. (Kz)', 'Total (Kz)']],
        headStyles: {
            fillColor: COLORS.headerBg,
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 7.5,
            halign: 'center',
            cellPadding: { top: 1.2, bottom: 1.2, left: 2, right: 2 },
            minCellHeight: 5
        },
        columnStyles: {
            0: { cellWidth: contentWidth * 0.44, halign: 'left' },
            1: { cellWidth: contentWidth * 0.12, halign: 'center' },
            2: { cellWidth: contentWidth * 0.22, halign: 'right' },
            3: { cellWidth: contentWidth * 0.22, halign: 'right', fontStyle: 'bold' }
        },
        body: [[
            `Propina / comparticipação — ${periodo}`,
            '1',
            formatarValor(pagamento.valor),
            formatarValor(pagamento.valor)
        ]],
        foot: [[
            {
                content: 'TOTAL A PAGAR',
                colSpan: 3,
                styles: {
                    fontStyle: 'bold',
                    fillColor: COLORS.totalBg,
                    textColor: COLORS.totalInk,
                    cellPadding: { top: 1.4, bottom: 1.4, left: 2.5, right: 2.5 }
                }
            },
            {
                content: formatarValor(pagamento.valor),
                styles: {
                    fontStyle: 'bold',
                    fillColor: COLORS.totalBg,
                    textColor: COLORS.totalInk,
                    halign: 'right',
                    fontSize: 9.5,
                    cellPadding: { top: 1.4, bottom: 1.4, left: 2.5, right: 2.5 }
                }
            }
        ]]
    })

    currentY = ((doc as any).lastAutoTable?.finalY || currentY) + sectionGap

    // 3. Totais / IVA / pagamento
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...COLORS.headerBg)
    doc.text('3. TOTAIS, IVA E PAGAMENTO', margin, currentY)
    currentY += 1.5

    autoTable(doc, {
        startY: currentY,
        margin: { left: margin, right: margin },
        tableWidth: contentWidth,
        theme: 'grid',
        styles: {
            font: 'helvetica',
            fontSize: 8,
            cellPadding: tablePad,
            lineColor: COLORS.line,
            lineWidth: 0.25,
            textColor: COLORS.ink,
            valign: 'middle',
            minCellHeight: 5
        },
        columnStyles: {
            0: { cellWidth: contentWidth * 0.32, fillColor: COLORS.rowAlt, fontStyle: 'bold', textColor: COLORS.muted, fontSize: 7.5 },
            1: { cellWidth: contentWidth * 0.68 }
        },
        body: [
            ['Base tributável', formatarValor(pagamento.valor)],
            [
                'IVA',
                'Não liquidado — serviços de educação / enquadramento da instituição (a confirmar pelo contabilista)'
            ],
            ['Total a pagar', formatarValor(pagamento.valor)],
            ['Por extenso', valorExtenso],
            ['Meio de pagamento', metodo],
            ['Estado do pagamento', isAnulado ? 'Anulado' : 'Pago (FR comprova o pagamento)'],
            ['Observação', pagamento.observacao?.trim() || '—']
        ],
        didParseCell: (data) => {
            if (data.section === 'body' && data.column.index === 0) {
                data.cell.styles.fontStyle = 'bold'
                data.cell.styles.textColor = COLORS.muted
                data.cell.styles.fillColor = COLORS.rowAlt
            }
            if (data.section === 'body' && data.row.index === 2 && data.column.index === 1) {
                data.cell.styles.fontStyle = 'bold'
                data.cell.styles.textColor = COLORS.totalInk
            }
        }
    })

    currentY = ((doc as any).lastAutoTable?.finalY || currentY) + 3.5

    if (isAnulado && pagamento.motivo_anulacao) {
        doc.setFillColor(...COLORS.annulBg)
        doc.setDrawColor(...COLORS.annulInk)
        doc.roundedRect(margin, currentY, contentWidth, 14, 1.2, 1.2, 'FD')
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7.5)
        doc.setTextColor(...COLORS.annulInk)
        doc.text('DETALHES DA ANULAÇÃO', margin + 2.5, currentY + 4)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(...COLORS.ink)
        const motivoLines = doc.splitTextToSize(`Motivo: ${pagamento.motivo_anulacao}`, contentWidth - 5)
        doc.setFontSize(7.5)
        doc.text(motivoLines, margin + 2.5, currentY + 8)
        currentY += 16
    }

    // Assinaturas
    const footerReserve = 48
    const signatureBlockHeight = 38
    const footerTop = pageHeight - footerReserve
    let sigY = currentY + 6
    const signaturesEnd = sigY + signatureBlockHeight
    if (signaturesEnd > footerTop - 4) {
        const roomAfterContent = footerTop - 4 - signatureBlockHeight
        if (roomAfterContent > currentY + 3) {
            sigY = roomAfterContent
        }
    }

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...COLORS.headerBg)
    doc.text('4. ASSINATURAS', margin, sigY)
    sigY += 4

    doc.setDrawColor(...COLORS.line)
    doc.setLineWidth(0.25)
    doc.line(margin, sigY, pageWidth - margin, sigY)
    sigY += 4

    const sigWidth = (contentWidth - 14) / 2
    const leftSigCenter = margin + sigWidth / 2
    const rightSigCenter = margin + sigWidth + 14 + sigWidth / 2
    const lineY = sigY + 18

    doc.setDrawColor(...COLORS.line)
    doc.setFillColor(255, 255, 255)
    doc.setLineWidth(0.3)
    doc.roundedRect(margin, sigY, sigWidth, 28, 1.2, 1.2, 'S')
    doc.roundedRect(margin + sigWidth + 14, sigY, sigWidth, 28, 1.2, 1.2, 'S')

    doc.setDrawColor(...COLORS.muted)
    doc.setLineWidth(0.35)
    doc.line(margin + 8, lineY, margin + sigWidth - 8, lineY)
    doc.line(margin + sigWidth + 22, lineY, pageWidth - margin - 8, lineY)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...COLORS.muted)
    doc.text('O(A) Encarregado / Pagador', leftSigCenter, lineY + 5, { align: 'center' })
    doc.text('A Direcção / Tesouraria', rightSigCenter, lineY + 5, { align: 'center' })
    doc.setFontSize(6.5)
    doc.text(escolaNome, rightSigCenter, lineY + 9, { align: 'center' })

    // Rodapé AGT
    const hashText = pagamento.hash || '—'
    doc.setFont('courier', 'normal')
    doc.setFontSize(6)
    const hashLines: string[] = doc.splitTextToSize(`Hash: ${hashText}`, contentWidth - 40)
    const hashBlockH = Math.max(hashLines.length, 1) * 2.9
    const footerY = footerTop + 4

    doc.setDrawColor(...COLORS.line)
    doc.setLineWidth(0.35)
    doc.setLineDashPattern([1.2, 1.2], 0)
    doc.line(margin, footerTop, pageWidth - margin, footerTop)
    doc.setLineDashPattern([], 0)

    doc.setTextColor(...COLORS.muted)
    doc.text(hashLines, margin, footerY)

    doc.setFont('courier', 'bold')
    doc.text(`Controlo: ${hashControl}`, pageWidth - margin, footerY, { align: 'right' })

    const certBase =
        (pagamento.sistema_certificado && pagamento.sistema_certificado.trim()) ||
        'Processado por programa validado n.º 000/AGT/2024'
    // Formato típico AGT: "PbRc-Processado por programa validado n.º …"
    const certText = `${hashControl}-${certBase.replace(/^Processado por programa válido/, 'Processado por programa validado')}`
    const certY = footerY + hashBlockH + 3.2

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(...COLORS.ink)
    const certLines = doc.splitTextToSize(certText, contentWidth - 8)
    doc.text(certLines, pageWidth / 2, certY, { align: 'center' })

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...COLORS.muted)
    doc.text(
        `${viaLabel} · Emitido em ${new Date().toLocaleString('pt-AO')} · ${escolaNome}`,
        pageWidth / 2,
        certY + certLines.length * 3.4 + 2,
        { align: 'center' }
    )

    doc.save(`FR_${docMeta.sequencia}_${pagamento.numero_recibo}.pdf`)
}
