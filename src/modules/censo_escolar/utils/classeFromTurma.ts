/** Extrai "Nª Classe" do nome da turma (ex.: "5ª A" ou "7ª Classe B"). */
export function extractClasseFromTurmaNome(turmaName: string): string | null {
    if (!turmaName) return null
    const withLabel = turmaName.match(/(\d+)\s*[ªº]\s*Classe/i)
    if (withLabel) return `${withLabel[1]}ª Classe`
    const short = turmaName.match(/(\d+)\s*[ªº]/i)
    if (short) return `${short[1]}ª Classe`
    return null
}

export function normalizeClasseLabel(classe: string): string {
    const m = classe.match(/(\d+)/)
    return m ? `${m[1]}ª Classe` : classe.trim()
}

function numeroDaClasseNoNome(turmaNome: string): number | null {
    const comRotulo = turmaNome.match(/(\d+)\s*[.ªºa]*\s*classe/i)
    if (comRotulo) return parseInt(comRotulo[1], 10)
    const ordinal = turmaNome.match(/(\d+)\s*[.]*\s*[ªº]/)
    if (ordinal) return parseInt(ordinal[1], 10)
    const curto = turmaNome.match(/(?:^|\s)(\d{1,2})\s*a(?:\s|$)/i)
    if (curto) return parseInt(curto[1], 10)
    return null
}

/**
 * A turma pertence à classe do template quando o nome indica a mesma classe
 * (ex.: "5ª Classe A", "5a A", "5.ª B") ou, nos módulos de adultos, o mesmo módulo.
 * "10ª" não conta como "1ª".
 */
export function turmaNomeCorrespondeAClasse(turmaNome: string, classe: string): boolean {
    const nome = (turmaNome || '').trim()
    const alvo = (classe || '').trim()
    if (!nome || !alvo) return false

    const numeroAlvo = alvo.match(/(\d+)\s*[.ªºa]*\s*classe/i) || alvo.match(/^(\d+)\s*[ªº]?/)
    const nAlvo = numeroAlvo ? parseInt(numeroAlvo[1], 10) : null
    if (nAlvo !== null && /classe/i.test(alvo)) {
        const nNome = numeroDaClasseNoNome(nome)
        return nNome !== null && nNome === nAlvo
    }

    const nomeNorm = nome.toLowerCase()
    const alvoNorm = alvo.toLowerCase()
    if (nomeNorm.includes(alvoNorm)) return true

    const modulo = alvo.match(/m[oó]dulo\s+[ivxlcdm0-9]+/i)
    if (!modulo) return false
    const prefixo = modulo[0].toLowerCase().replace(/ó/g, 'o')
    const nomeFold = nomeNorm.replace(/ó/g, 'o')
    const re = new RegExp(`(?:^|\\s)${prefixo.replace(/\s+/g, '\\s+')}(?:\\s|$)`, 'i')
    return re.test(nomeFold)
}
