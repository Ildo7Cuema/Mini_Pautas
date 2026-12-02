/**
 * QR Code AGT para documentos impressos (Facturação Electrónica).
 *
 * Spec oficial:
 * https://quiosqueagt.minfin.gov.ao/doc-agt/doc-agt/2/qrcode.html
 *
 * URL:
 * https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor={NIF}&document={nº documento}
 * Espaços no documentNo → %20
 */
import QRCode from 'qrcode'

/** Base oficial do Quiosque AGT — consulta de factura electrónica */
export const AGT_CONSULTA_FE_BASE =
    'https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe'

/**
 * Constrói a URL de consulta AGT (NIF do emissor + número do documento).
 * O número deve ser o exibido no documento (ex.: "FR 2026/000015").
 */
export function buildAgtConsultaUrl(nifEmissor: string, documentNo: string): string {
    const nif = String(nifEmissor || '')
        .replace(/\s+/g, '')
        .trim()
    if (!nif) {
        throw new Error('NIF do emissor é obrigatório para o QR Code AGT')
    }
    const doc = String(documentNo || '').trim()
    if (!doc) {
        throw new Error('Número do documento é obrigatório para o QR Code AGT')
    }
    // Spec AGT: espaços → %20; restantes caracteres seguros via encodeURIComponent
    const documentEncoded = encodeURIComponent(doc).replace(/%20/g, '%20')
    return `${AGT_CONSULTA_FE_BASE}?emissor=${encodeURIComponent(nif)}&document=${documentEncoded}`
}

export interface AgtQrOptions {
    /** Tamanho PNG em px (spec AGT: 350) */
    width?: number
    /** Nível de correção (spec AGT: M = 15%) */
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H'
    /** Forçar versão mínima (spec: 4 = 33×33). A biblioteca sobe se os dados exigirem. */
    version?: number
}

/**
 * Gera PNG (data URL) do QR Code AGT para embutir no PDF (jsPDF.addImage).
 */
export async function generateAgtQrDataUrl(
    nifEmissor: string,
    documentNo: string,
    options: AgtQrOptions = {}
): Promise<{ dataUrl: string; url: string }> {
    const url = buildAgtConsultaUrl(nifEmissor, documentNo)
    const width = options.width ?? 350
    const errorCorrectionLevel = options.errorCorrectionLevel ?? 'M'

    const baseOpts = {
        errorCorrectionLevel,
        type: 'image/png' as const,
        width,
        margin: 1,
        color: {
            dark: '#000000',
            light: '#FFFFFF',
        },
    }

    // Spec AGT indica versão 4; se a URL exceder a capacidade, a lib escolhe a versão necessária.
    let dataUrl: string
    try {
        dataUrl = await QRCode.toDataURL(url, {
            ...baseOpts,
            version: options.version ?? 4,
        })
    } catch {
        dataUrl = await QRCode.toDataURL(url, baseOpts)
    }

    return { dataUrl, url }
}
