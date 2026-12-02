/**
 * Factura-Recibo (FR) de assinatura / licença do software EduGest.
 * Emitente: Horizonte Digital Angola, Lda. (produtor)
 * Adquirente: escola / direcção (cliente)
 *
 * Alinhado a DP 71/25 art. 10.º + QR Code AGT (consulta FE).
 */
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { TransacaoPagamento, EscolaProfile, PlanoLicenca } from '../types'
import { valorPorExtenso } from './valorPorExtenso'
import { formatDocumentoFr, formatHashControlAgT } from './receiptGenerator'
import {
    AGT_CERT_FOOTER_H,
    AGT_QR_BOX_H,
    SIGNATURE_BLOCK_H,
    renderAgtCertFooter,
    renderAgtValidationBox,
} from './agtFiscalPdfBlock'
import { PLANO_ASSINATURA_LABELS } from './license'

const COLORS = {
    ink: [15, 23, 42] as [number, number, number],
    muted: [100, 116, 139] as [number, number, number],
    line: [203, 213, 225] as [number, number, number],
    headerBg: [30, 64, 175] as [number, number, number],
    rowAlt: [248, 250, 252] as [number, number, number],
    totalBg: [236, 253, 245] as [number, number, number],
    totalInk: [6, 95, 70] as [number, number, number],
    softBand: [241, 245, 249] as [number, number, number],
}

/** Dados fiscais do produtor (software house) — placeholders até NIF oficial. */
export const SOFTWARE_HOUSE = {
    nome: 'Horizonte Digital Angola, Lda.',
    nomeComercial: 'Horizonte Digital',
    nif: '5000999900',
    sede: 'Luanda, Angola',
    email: 'facturacao@horizontedigital.ao',
    telefone: '+244900000000',
    produto: 'EduGest Angola',
    productId: 'EduGest/AO',
    sistemaCertificado: 'Processado por programa validado n.º 000/AGT/2024',
}

export interface LicenseFrMeta {
    numero_documento: string
    numero_recibo: string
    tipo_documento: 'FR'
    serie: string
    sequencia: string
    ano: number
    hash: string
    hash_control: string
    data_emissao: string
    nif_emissor: string
    nif_adquirente: string
    plano?: string
    seed_marker?: string
}

function formatCurrencyAo(valor: number): string {
    return new Intl.NumberFormat('pt-AO', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(valor)
}

function metodoLabel(trans: TransacaoPagamento): string {
    const m = trans.metodo_pagamento || trans.provider
    const map: Record<string, string> = {
        numerario: 'Numerário',
        transferencia: 'Transferência bancária',
        referencia: 'Referência / Multicaixa',
        multicaixa_express: 'Multicaixa Express',
        emis_gpo: 'Pagamento online (GPO)',
        manual: 'Pagamento manual',
        proxypay: 'ProxyPay',
        appypay: 'AppyPay',
    }
    return map[String(m)] || String(m || '—')
}

/**
 * Garante metadados fiscais FR na transação (metadata JSON).
 * Se já existirem, reutiliza; senão gera sequência a partir do created_at + id.
 */
export function ensureLicenseFrMeta(
    trans: TransacaoPagamento,
    opts?: { nifAdquirente?: string; plano?: string }
): LicenseFrMeta {
    const meta = (trans.metadata || {}) as Record<string, unknown>
    const existing = meta.agt_fr as LicenseFrMeta | undefined
    if (existing?.numero_documento && existing?.hash) {
        return existing
    }

    const data = new Date(trans.created_at || Date.now())
    const ano = data.getFullYear()
    // Sequência determinística a partir do timestamp (6 dígitos) — demo / seed
    const seqNum = Math.abs(
        Array.from(String(trans.id || ''))
            .reduce((h, c) => (Math.imul(31, h) + c.charCodeAt(0)) | 0, ano)
    ) % 900000 + 100000
    const sequencia = String(seqNum).padStart(6, '0')
    const numeroExibicao = `FR ${ano}/${sequencia}`
    const numeroRecibo = `HD-LIC-${ano}-${sequencia}`

    const canonical = [
        data.toISOString().slice(0, 10),
        data.toISOString().slice(0, 10),
        numeroRecibo,
        Number(trans.valor).toFixed(2),
        '0000000000000000000000000000000000000000',
    ].join(';')

    // Hash demo (SHA-1 simulado via FNV-like hex) — produção: trigger/servidor
    let h = 0x811c9dc5
    for (let i = 0; i < canonical.length; i++) {
        h ^= canonical.charCodeAt(i)
        h = Math.imul(h, 0x01000193)
    }
    const hash = (h >>> 0).toString(16).padStart(8, '0') +
        Array.from(canonical)
            .slice(0, 16)
            .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
            .join('')
            .slice(0, 32)
    const hashFull = hash.slice(0, 40).padEnd(40, '0')
    const hash_control = formatHashControlAgT(hashFull, hashFull.slice(0, 4))

    return {
        numero_documento: numeroExibicao,
        numero_recibo: numeroRecibo,
        tipo_documento: 'FR',
        serie: 'A',
        sequencia,
        ano,
        hash: hashFull,
        hash_control,
        data_emissao: data.toISOString(),
        nif_emissor: SOFTWARE_HOUSE.nif,
        nif_adquirente: opts?.nifAdquirente || '999999999',
        plano: opts?.plano,
    }
}

export interface GenerateLicenseReceiptOptions {
    via?: 'original' | 'segunda'
    nifAdquirente?: string
    plano?: PlanoLicenca | string
    escola?: Pick<EscolaProfile, 'nome' | 'codigo_escola' | 'endereco' | 'telefone' | 'email' | 'municipio' | 'provincia' | 'configuracoes'> | null
}

/**
 * Emite PDF Factura-Recibo da assinatura do software (pagamento de licença).
 */
export async function generateLicenseReceiptPDF(
    trans: TransacaoPagamento,
    options: GenerateLicenseReceiptOptions = {}
): Promise<LicenseFrMeta> {
    if (trans.estado !== 'sucesso') {
        throw new Error('Só é possível emitir Factura-Recibo de transações com estado «sucesso».')
    }

    const escola = options.escola || (trans.escola as GenerateLicenseReceiptOptions['escola']) || null
    const nifAdquirente =
        options.nifAdquirente ||
        (escola?.configuracoes as { nif?: string } | undefined)?.nif ||
        '999999999'
    const plano =
        options.plano ||
        (trans.licenca as { plano?: string } | undefined)?.plano ||
        (trans.metadata as { plano?: string } | undefined)?.plano ||
        'anual'
    const planoLabel = PLANO_ASSINATURA_LABELS[plano as PlanoLicenca] || String(plano)

    const fr = ensureLicenseFrMeta(trans, { nifAdquirente, plano: String(plano) })
    const via = options.via || 'original'
    const viaLabel =
        via === 'segunda' ? '2.ª via, em conformidade com a original' : 'Original'

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()
    const margin = 12
    const contentWidth = pageWidth - margin * 2
    const bottomLimit = pageHeight - margin - AGT_CERT_FOOTER_H
    const labelCol = contentWidth * 0.28
    const tablePad = { top: 0.9, bottom: 0.9, left: 2, right: 2 }
    const sectionGap = 4.5

    let currentY = 12

    // Cabeçalho emitente compacto
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(...COLORS.ink)
    doc.text(SOFTWARE_HOUSE.nome.toUpperCase(), pageWidth / 2, currentY, { align: 'center' })
    currentY += 3.5
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6)
    doc.setTextColor(...COLORS.muted)
    doc.text(
        `NIF ${SOFTWARE_HOUSE.nif} · ${SOFTWARE_HOUSE.sede} · ${SOFTWARE_HOUSE.email}`,
        pageWidth / 2,
        currentY,
        { align: 'center' }
    )
    currentY += 2.8
    doc.text(`Produto: ${SOFTWARE_HOUSE.produto} (${SOFTWARE_HOUSE.productId})`, pageWidth / 2, currentY, {
        align: 'center',
    })
    currentY += 3
    doc.setDrawColor(...COLORS.headerBg)
    doc.setLineWidth(0.8)
    doc.line(margin, currentY, pageWidth - margin, currentY)
    currentY += 4.5

    const titleH = 9
    doc.setFillColor(...COLORS.softBand)
    doc.rect(margin, currentY, contentWidth, titleH, 'F')
    doc.setDrawColor(...COLORS.line)
    doc.setLineWidth(0.25)
    doc.rect(margin, currentY, contentWidth, titleH, 'S')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(...COLORS.ink)
    doc.text('FACTURA-RECIBO', margin + 2.5, currentY + 5.8)
    doc.setFontSize(11)
    doc.setTextColor(...COLORS.headerBg)
    doc.text('FR', pageWidth - margin - 2.5, currentY + 5.8, { align: 'right' })
    currentY += titleH + 2.5

    const docMeta = formatDocumentoFr(fr.numero_recibo, fr.ano, 'FR')
    const dataEmissao = new Date(fr.data_emissao)
    const dataFmt = dataEmissao.toLocaleDateString('pt-AO', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    })
    const horaFmt = dataEmissao.toLocaleTimeString('pt-AO', { hour: '2-digit', minute: '2-digit' })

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
    doc.text(fr.numero_documento || docMeta.numeroExibicao, margin + 2.5, currentY + 7.5)

    doc.rect(margin + contentWidth * 0.66, currentY, contentWidth * 0.34, metaH, 'FD')
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5.5)
    doc.setTextColor(...COLORS.muted)
    doc.text('DATA / HORA', margin + contentWidth * 0.66 + 2.5, currentY + 3)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...COLORS.ink)
    doc.text(`${dataFmt} ${horaFmt}`, margin + contentWidth * 0.66 + 2.5, currentY + 7.5)
    currentY += metaH + 1.5

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(5.5)
    doc.setTextColor(...COLORS.muted)
    doc.text(
        `Série ${fr.serie} · Ref. ${fr.numero_recibo} · ${viaLabel} · Assinatura software`,
        margin,
        currentY
    )
    doc.text('Estado: PAGO', pageWidth - margin, currentY, { align: 'right' })
    currentY += 4

    const adquirenteNome = escola?.nome || trans.instituicao_nome || 'Cliente'
    const sectionTitle = (t: string) => {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7.5)
        doc.setTextColor(...COLORS.headerBg)
        doc.text(t, margin, currentY)
        currentY += 2.2
    }

    sectionTitle('1. ADQUIRENTE')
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
            1: { cellWidth: contentWidth - labelCol, fontStyle: 'bold' },
        },
        body: [
            ['Nome', adquirenteNome],
            ['NIF', nifAdquirente],
            ['Código', escola?.codigo_escola || '—'],
            [
                'Morada',
                [escola?.endereco, escola?.municipio, escola?.provincia].filter(Boolean).join(' · ') || '—',
            ],
            ['Contacto', [escola?.telefone, escola?.email].filter(Boolean).join(' · ') || '—'],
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
        head: [['Descrição', 'Qtd.', 'Preço unit. (Kz)', 'Total (Kz)']],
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
            `Assinatura ${SOFTWARE_HOUSE.produto} — plano ${planoLabel}`,
            '1',
            formatCurrencyAo(trans.valor),
            formatCurrencyAo(trans.valor),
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
                content: formatCurrencyAo(trans.valor),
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
    const obs = trans.descricao?.trim() || 'Licença de uso do EduGest Angola'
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
        body: [
            ['Base tributável', formatCurrencyAo(trans.valor)],
            ['IVA', 'Regime a confirmar pelo contabilista do emitente'],
            ['Total / Por extenso', `${formatCurrencyAo(trans.valor)} · ${valorPorExtenso(trans.valor)}`],
            ['Pagamento', `${metodoLabel(trans)} · Pago`],
            ['Observação', obs.length > 90 ? `${obs.slice(0, 87)}...` : obs],
        ],
    })
    currentY = ((doc as any).lastAutoTable?.finalY || currentY) + sectionGap

    const reserve = AGT_QR_BOX_H + 8 + SIGNATURE_BLOCK_H + AGT_CERT_FOOTER_H + 4
    if (currentY + reserve > bottomLimit) {
        currentY = Math.min(currentY, bottomLimit - reserve)
    }

    currentY = await renderAgtValidationBox({
        doc,
        startY: currentY,
        margin,
        pageWidth,
        pageHeight,
        nifEmissor: SOFTWARE_HOUSE.nif,
        numeroDocumento: fr.numero_documento,
        hash: fr.hash,
        hashControl: fr.hash_control,
        sistemaCertificado: SOFTWARE_HOUSE.sistemaCertificado,
        viaLabel,
        emitenteNome: SOFTWARE_HOUSE.nome,
        sectionTitle: '4. VALIDAÇÃO AGT',
        includeCertFooter: false,
    })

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
    doc.text('O(A) Representante da Escola', leftSigCenter, lineY + 3.5, { align: 'center' })
    doc.text('O Emitente / Horizonte Digital', rightSigCenter, lineY + 3.5, { align: 'center' })
    doc.setFontSize(5.5)
    doc.text(SOFTWARE_HOUSE.nomeComercial, rightSigCenter, lineY + 6.2, { align: 'center' })

    renderAgtCertFooter({
        doc,
        startY: sigY + sigH + 1,
        margin,
        pageWidth,
        pageHeight,
        nifEmissor: SOFTWARE_HOUSE.nif,
        numeroDocumento: fr.numero_documento,
        hash: fr.hash,
        hashControl: fr.hash_control,
        sistemaCertificado: SOFTWARE_HOUSE.sistemaCertificado,
        viaLabel,
        emitenteNome: SOFTWARE_HOUSE.nome,
    })

    doc.save(`FR_LIC_${fr.sequencia}_${fr.numero_recibo}.pdf`)
    return fr
}
