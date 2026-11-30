/**
 * Converte montantes em Kwanza para português (AO), por extenso.
 * Usado em Factura-Recibo (DP 71/25 art. 10.º d)).
 */

const UNIDADES = [
    '', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
    'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezasseis', 'dezassete', 'dezoito', 'dezanove'
]

const DEZENAS = [
    '', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'
]

const CENTENAS = [
    '', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos',
    'seiscentos', 'setecentos', 'oitocentos', 'novecentos'
]

function ate999(n: number): string {
    if (n === 0) return ''
    if (n === 100) return 'cem'
    if (n < 20) return UNIDADES[n]

    if (n < 100) {
        const d = Math.floor(n / 10)
        const u = n % 10
        return u === 0 ? DEZENAS[d] : `${DEZENAS[d]} e ${UNIDADES[u]}`
    }

    const c = Math.floor(n / 100)
    const resto = n % 100
    if (resto === 0) return CENTENAS[c]
    return `${CENTENAS[c]} e ${ate999(resto)}`
}

function ate999999999(n: number): string {
    if (n === 0) return 'zero'

    const milhoes = Math.floor(n / 1_000_000)
    const milhares = Math.floor((n % 1_000_000) / 1000)
    const resto = n % 1000

    const partes: string[] = []

    if (milhoes > 0) {
        if (milhoes === 1) partes.push('um milhão')
        else partes.push(`${ate999(milhoes)} milhões`)
    }

    if (milhares > 0) {
        if (milhares === 1) partes.push('mil')
        else partes.push(`${ate999(milhares)} mil`)
    }

    if (resto > 0) {
        partes.push(ate999(resto))
    }

    if (partes.length === 1) return partes[0]
    if (partes.length === 2) return `${partes[0]} e ${partes[1]}`
    return `${partes[0]}, ${partes[1]} e ${partes[2]}`
}

/**
 * Ex.: 4500.5 → "quatro mil e quinhentos kwanzas e cinquenta cêntimos"
 */
export function valorPorExtenso(valor: number): string {
    if (!Number.isFinite(valor) || valor < 0) return '—'

    const totalCents = Math.round(valor * 100)
    const inteiro = Math.floor(totalCents / 100)
    const centimos = totalCents % 100

    let texto: string
    if (inteiro === 0) {
        texto = 'zero kwanzas'
    } else if (inteiro === 1) {
        texto = 'um kwanza'
    } else {
        texto = `${ate999999999(inteiro)} kwanzas`
    }

    if (centimos > 0) {
        const centTxt = centimos === 1 ? 'um cêntimo' : `${ate999(centimos)} cêntimos`
        texto = `${texto} e ${centTxt}`
    }

    return texto
}
