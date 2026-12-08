/**
 * Motor de geração de grelhas semanais de horário (MED + HE).
 * Distribui carga horária semanal por dias lectivos e blocos do turno,
 * com reorganização aleatória opcional e prioridades pedagógicas MED/INADE.
 */

import type { DiaLectivo, HorarioEscolaConfig, Turno } from '../types'

export interface HorarioDisciplinaInput {
    id: string
    nome: string
    codigo?: string
    cargaSemanal: number
    professorId: string
    professorNome?: string
    kind: 'disciplina' | 'pacote_item'
}

export interface HorarioBlocoTemplate {
    indice_bloco: number
    hora_inicio: string
    hora_fim: string
}

export interface HorarioSlotGerado {
    dia_semana: DiaLectivo
    indice_bloco: number
    hora_inicio: string
    hora_fim: string
    disciplina_id?: string | null
    pacote_item_id?: string | null
    professor_id: string
    disciplina_nome: string
    professor_nome?: string
    trancado?: boolean
}

export interface HorarioSlotOcupado {
    dia_semana: DiaLectivo
    indice_bloco?: number
    hora_inicio: string
    hora_fim: string
    professor_id: string
    grelha_id?: string
}

export interface HorarioGeracaoResult {
    slots: HorarioSlotGerado[]
    avisos: string[]
    horasEmFalta: { id: string; nome: string; faltam: number }[]
    conflitos: string[]
}

/** Preferência pedagógica de faixa horária (prática escolar MED/INADE). */
export type FaixaPrioridadeHorario = 'cedo' | 'neutro' | 'tarde'

/**
 * Perfil de carga cognitiva / prática — Regime Jurídico do Ensino Geral:
 * critérios de complexidade da disciplina e coeficiente de fadiga.
 */
export type PerfilCargaPedagogica = 'complexa' | 'pratica' | 'media'

const DIA_LABELS: Record<number, string> = {
    1: 'Segunda',
    2: 'Terça',
    3: 'Quarta',
    4: 'Quinta',
    5: 'Sexta',
    6: 'Sábado',
}

/** Disciplinas cognitivas — preferência pelos primeiros tempos. */
const CODIGOS_PRIMEIROS_TEMPOS = new Set([
    'LP',
    'MAT',
    'ING',
    'CN',
    'BIO',
    'FIS',
    'QUI',
    'HIS',
    'GEO',
    'FIL',
    'EMC',
    'EM',
])

/** Disciplinas práticas / motoras — preferência pelos últimos tempos. */
const CODIGOS_ULTIMOS_TEMPOS = new Set(['EF', 'EMP', 'EMUS', 'EVP', 'ELE'])

/**
 * Alta complexidade / fadiga cognitiva (não devem ficar em tempos seguidos entre si).
 * MAT, FIS, QUI, BIO, LP — núcleo mais exigente do plano curricular.
 */
const CODIGOS_COMPLEXAS = new Set(['LP', 'MAT', 'FIS', 'QUI', 'BIO', 'CN'])

/**
 * Tempos lectivos duplos previstos no Regime Jurídico (≥1×/semana):
 * Língua Portuguesa, Matemática e Educação Visual e Plástica.
 * Restantes ocorrências não devem ir em dias nem tempos seguidos (I Ciclo).
 */
const CODIGOS_TEMPOS_DUPLOS = new Set(['LP', 'MAT', 'EVP'])

/** Prática intensa (EF) — espaçar; preferir não colar a outra prática. */
const CODIGOS_PRATICA_INTENSA = new Set(['EF'])

function normalizarCodigo(codigo?: string): string {
    return String(codigo || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
}

export function labelDiaLectivo(dia: number): string {
    return DIA_LABELS[dia] || `Dia ${dia}`
}

/**
 * Prioridade de faixa conforme prática pedagógica e planos curriculares MED/INADE:
 * conteúdos cognitivos nos primeiros tempos; práticas (EF, artes, laboral) mais tarde.
 */
export function prioridadeFaixaHorario(codigo?: string, nome?: string): FaixaPrioridadeHorario {
    const c = normalizarCodigo(codigo)
    const n = String(nome || '')
    if (
        CODIGOS_ULTIMOS_TEMPOS.has(c) ||
        /educa[cç][aã]o f[ií]sica|pl[aá]stica|musical|laboral|empreendedor/i.test(n)
    ) {
        return 'tarde'
    }
    if (
        CODIGOS_PRIMEIROS_TEMPOS.has(c) ||
        /l[ií]ngua portuguesa|matem[aá]tica|ci[eê]ncias|hist[oó]ria|geografia|filosofia|moral|c[ií]vica|estudo do meio|ingl[eê]s|biologia|f[ií]sica|qu[ií]mica/i.test(
            n
        )
    ) {
        return 'cedo'
    }
    return 'neutro'
}

/** Classifica complexidade / prática para espaçamento (Regime Jurídico — fadiga). */
export function perfilCargaPedagogica(
    codigo?: string,
    nome?: string
): PerfilCargaPedagogica {
    const c = normalizarCodigo(codigo)
    const n = String(nome || '')
    if (
        CODIGOS_PRATICA_INTENSA.has(c) ||
        CODIGOS_ULTIMOS_TEMPOS.has(c) ||
        /educa[cç][aã]o f[ií]sica|manual e pl[aá]stica|educa[cç][aã]o musical|visual e pl[aá]stica|laboral|empreendedor/i.test(
            n
        )
    ) {
        return 'pratica'
    }
    // Alta exigência cognitiva (MED): exact codes + nomes canónicos — não marcar UCs HE genéricas.
    if (CODIGOS_COMPLEXAS.has(c)) return 'complexa'
    if (
        /^(matem[aá]tica|f[ií]sica|qu[ií]mica|biologia|l[ií]ngua portuguesa|ci[eê]ncias da natureza)\b/i.test(
            n.trim()
        )
    ) {
        return 'complexa'
    }
    return 'media'
}

export function permiteTemposDuplos(codigo?: string, nome?: string): boolean {
    const c = normalizarCodigo(codigo)
    if (CODIGOS_TEMPOS_DUPLOS.has(c)) return true
    return /l[ií]ngua portuguesa|matem[aá]tica|visual e pl[aá]stica|educa[cç][aã]o visual/i.test(
        String(nome || '')
    )
}

export function shuffleInPlace<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const tmp = arr[i]
        arr[i] = arr[j]
        arr[j] = tmp
    }
    return arr
}

function parseTimeToMinutes(t: string): number {
    const parts = String(t || '').slice(0, 8).split(':')
    const h = Number(parts[0] || 0)
    const m = Number(parts[1] || 0)
    return h * 60 + m
}

function minutesToTime(mins: number): string {
    const h = Math.floor(mins / 60)
    const m = mins % 60
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function turnoWindow(
    config: Pick<
        HorarioEscolaConfig,
        | 'inicio_manha'
        | 'fim_manha'
        | 'inicio_tarde'
        | 'fim_tarde'
        | 'inicio_noite'
        | 'fim_noite'
    >,
    turno: Turno
): { inicio: string; fim: string } {
    if (turno === 'tarde') return { inicio: config.inicio_tarde, fim: config.fim_tarde }
    if (turno === 'noite') return { inicio: config.inicio_noite, fim: config.fim_noite }
    return { inicio: config.inicio_manha, fim: config.fim_manha }
}

/** Expande a janela do turno em blocos de N minutos (+ intervalo). */
export function expandirBlocosTurno(
    config: Pick<
        HorarioEscolaConfig,
        | 'duracao_bloco_minutos'
        | 'intervalo_minutos'
        | 'inicio_manha'
        | 'fim_manha'
        | 'inicio_tarde'
        | 'fim_tarde'
        | 'inicio_noite'
        | 'fim_noite'
    >,
    turno: Turno
): HorarioBlocoTemplate[] {
    const { inicio, fim } = turnoWindow(config, turno)
    const start = parseTimeToMinutes(inicio)
    const end = parseTimeToMinutes(fim)
    const dur = config.duracao_bloco_minutos
    const gap = config.intervalo_minutos || 0
    const blocos: HorarioBlocoTemplate[] = []
    let cursor = start
    let i = 0
    while (cursor + dur <= end) {
        blocos.push({
            indice_bloco: i,
            hora_inicio: minutesToTime(cursor),
            hora_fim: minutesToTime(cursor + dur),
        })
        cursor += dur + gap
        i += 1
        if (i > 24) break
    }
    return blocos
}

export function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
    const as = parseTimeToMinutes(aStart)
    const ae = parseTimeToMinutes(aEnd)
    const bs = parseTimeToMinutes(bStart)
    const be = parseTimeToMinutes(bEnd)
    return as < be && bs < ae
}

/** Verifica se o docente já tem tempo lectivo no mesmo dia com sobreposição de horas. */
export function encontrarConflitoProfessor(
    ocupados: HorarioSlotOcupado[],
    professorId: string,
    dia: DiaLectivo,
    horaInicio: string,
    horaFim: string
): HorarioSlotOcupado | undefined {
    if (!professorId) return undefined
    return ocupados.find(
        (o) =>
            o.professor_id === professorId &&
            o.dia_semana === dia &&
            overlaps(o.hora_inicio, o.hora_fim, horaInicio, horaFim)
    )
}

/** Máximo de tempos da mesma disciplina num único dia lectivo. */
export const MAX_TEMPOS_MESMA_DISCIPLINA_POR_DIA = 2

/**
 * Se a disciplina já tem tempos no mesmo dia, o novo bloco só é válido se
 * ficar contíguo (adjacente ou a tapar um buraco), nunca separado por outras disciplinas.
 */
export function blocoMantemDisciplinaContiguaNoDia(
    indicesExistentes: number[],
    indiceCandidato: number
): boolean {
    if (indicesExistentes.length === 0) return true
    const sorted = [...new Set(indicesExistentes)].sort((a, b) => a - b)
    const adjAAlgum = sorted.some((i) => Math.abs(i - indiceCandidato) === 1)
    if (!adjAAlgum) return false
    // Após adicionar, o conjunto tem de formar um único bloco contínuo (sem buracos).
    const next = [...sorted, indiceCandidato].sort((a, b) => a - b)
    for (let i = 1; i < next.length; i++) {
        if (next[i] !== next[i - 1] + 1) return false
    }
    return true
}

/** Hard: no máximo 2 tempos da mesma disciplina por dia. */
export function podeAdicionarDisciplinaNoDia(
    temposJaNoDia: number,
    maxPorDia: number = MAX_TEMPOS_MESMA_DISCIPLINA_POR_DIA
): boolean {
    return temposJaNoDia < maxPorDia
}

/**
 * Distribui N aulas pelos dias (round-robin) para evitar concentrar a disciplina num só dia.
 * Com `aleatorio`, embaralha a ordem dos dias base.
 */
export function distribuirCargaPorDias(
    carga: number,
    dias: DiaLectivo[],
    aleatorio = false
): DiaLectivo[] {
    if (carga <= 0 || dias.length === 0) return []
    const base = aleatorio ? shuffleInPlace([...dias]) : [...dias]
    const result: DiaLectivo[] = []
    for (let i = 0; i < carga; i++) {
        result.push(base[i % base.length])
    }
    if (aleatorio) shuffleInPlace(result)
    return result
}

/** Ordena blocos preferindo primeiros ou últimos tempos conforme a faixa. */
function ordenarBlocosPorFaixa(
    blocos: HorarioBlocoTemplate[],
    faixa: FaixaPrioridadeHorario,
    aleatorio: boolean
): HorarioBlocoTemplate[] {
    const copy = [...blocos]
    if (faixa === 'cedo') {
        copy.sort((a, b) => a.indice_bloco - b.indice_bloco)
        // Nos primeiros ~40% embaralha ligeiramente; resto depois
        const corte = Math.max(1, Math.ceil(copy.length * 0.4))
        const early = copy.slice(0, corte)
        const rest = copy.slice(corte)
        if (aleatorio) shuffleInPlace(early)
        return [...early, ...rest]
    }
    if (faixa === 'tarde') {
        copy.sort((a, b) => b.indice_bloco - a.indice_bloco)
        const corte = Math.max(1, Math.ceil(copy.length * 0.4))
        const late = copy.slice(0, corte)
        const rest = copy.slice(corte)
        if (aleatorio) shuffleInPlace(late)
        return [...late, ...rest]
    }
    return aleatorio ? shuffleInPlace(copy) : copy
}

function ordenarDisciplinasPorPrioridade(
    disciplinas: HorarioDisciplinaInput[],
    aleatorio: boolean
): HorarioDisciplinaInput[] {
    const rank = (d: HorarioDisciplinaInput) => {
        const f = prioridadeFaixaHorario(d.codigo, d.nome)
        if (f === 'cedo') return 0
        if (f === 'neutro') return 1
        return 2
    }
    const groups: HorarioDisciplinaInput[][] = [[], [], []]
    for (const d of disciplinas) {
        groups[rank(d)].push(d)
    }
    if (aleatorio) {
        groups.forEach((g) => shuffleInPlace(g))
    }
    return [...groups[0], ...groups[1], ...groups[2]]
}

export function gerarHorarioSemanal(input: {
    config: HorarioEscolaConfig
    turno: Turno
    disciplinas: HorarioDisciplinaInput[]
    ocupadosExternos?: HorarioSlotOcupado[]
    /** Células já ocupadas nesta grelha (ex.: trancadas) — não são reescritas. */
    celulasReservadas?: { dia_semana: DiaLectivo; indice_bloco: number }[]
    /** Embaralha dias e ordem dentro da faixa normativa a cada geração. */
    aleatorio?: boolean
    /** Respeitar prioridades MED (primeiros/últimos tempos). Default true. */
    respeitarNormativos?: boolean
}): HorarioGeracaoResult {
    const avisos: string[] = []
    const conflitos: string[] = []
    const horasEmFalta: { id: string; nome: string; faltam: number }[] = []
    const slots: HorarioSlotGerado[] = []
    const aleatorio = Boolean(input.aleatorio)
    const respeitarNormativos = input.respeitarNormativos !== false

    const dias = (input.config.dias_lectivos || []).filter(
        (d): d is DiaLectivo => d >= 1 && d <= 6
    )
    if (dias.length === 0) {
        return {
            slots: [],
            avisos: ['Configure pelo menos um dia lectivo.'],
            horasEmFalta: [],
            conflitos: [],
        }
    }

    const blocos = expandirBlocosTurno(input.config, input.turno)
    if (blocos.length === 0) {
        return {
            slots: [],
            avisos: ['A janela do turno não comporta nenhum bloco com a duração configurada.'],
            horasEmFalta: [],
            conflitos: [],
        }
    }

    const ocupadoLocal = new Map<string, Set<number>>()
    const markOccupied = (dia: number, idx: number) => {
        if (!ocupadoLocal.has(String(dia))) ocupadoLocal.set(String(dia), new Set())
        ocupadoLocal.get(String(dia))!.add(idx)
    }
    const isOccupied = (dia: number, idx: number) =>
        ocupadoLocal.get(String(dia))?.has(idx) === true

    for (const r of input.celulasReservadas || []) {
        markOccupied(r.dia_semana, r.indice_bloco)
    }

    const professorOcupado = (input.ocupadosExternos || []).slice()

    const semProfessor = input.disciplinas.filter((d) => !d.professorId)
    if (semProfessor.length > 0) {
        return {
            slots: [],
            avisos: [
                `Atribua professor a todas as disciplinas/UCs antes de gerar: ${semProfessor
                    .map((d) => d.nome)
                    .join(', ')}`,
            ],
            horasEmFalta: [],
            conflitos: [],
        }
    }

    const semCarga = input.disciplinas.filter((d) => !d.cargaSemanal || d.cargaSemanal <= 0)
    if (semCarga.length > 0) {
        avisos.push(
            `Ignoradas (sem carga horária): ${semCarga.map((d) => d.nome).join(', ')}`
        )
    }

    const disciplinasOrdenadas = respeitarNormativos
        ? ordenarDisciplinasPorPrioridade(input.disciplinas, aleatorio)
        : aleatorio
          ? shuffleInPlace([...input.disciplinas])
          : [...input.disciplinas]

    if (respeitarNormativos) {
        avisos.push(
            'Normativos aplicados (Regime Jurídico do Ensino Geral): complexidade, coeficiente de fadiga, espaçamento de disciplinas complexas/práticas e tempos duplos (LP/MAT/EVP). No mesmo dia: no máximo 2 tempos da mesma disciplina, sempre seguidos.'
        )
    } else {
        avisos.push(
            'Regras aplicadas: no máximo 2 tempos da mesma disciplina por dia; se repetirem, ficam seguidos (sem outras disciplinas no meio).'
        )
    }

    /** Metadados por slot já colocado — para regras de adjacência / fadiga. */
    type SlotMeta = HorarioSlotGerado & {
        discKey: string
        perfil: PerfilCargaPedagogica
    }
    const slotsMeta: SlotMeta[] = []
    const duplosUsados = new Set<string>() // disc.id que já usou o par consecutivo permitido

    const discKeyOf = (d: HorarioDisciplinaInput) => d.id

    /**
     * Pontuação: quanto menor, melhor.
     * Soft/hard conforme Regime Jurídico — complexidade, fadiga, tempos duplos.
     */
    const pontuarCandidato = (
        disc: HorarioDisciplinaInput,
        dia: DiaLectivo,
        bloco: HorarioBlocoTemplate,
        permitirRestricoesFolego: boolean,
        motivoRejeicao?: { professorOcupado: boolean }
    ): number | null => {
        if (isOccupied(dia, bloco.indice_bloco)) return null

        // Hard constraint: docente não pode estar em duas turmas/disciplinas no mesmo dia e hora.
        const conflitoExt = encontrarConflitoProfessor(
            professorOcupado,
            disc.professorId,
            dia,
            bloco.hora_inicio,
            bloco.hora_fim
        )
        if (conflitoExt) {
            if (motivoRejeicao) motivoRejeicao.professorOcupado = true
            return null
        }
        const conflitoInt = slotsMeta.find(
            (s) =>
                s.professor_id === disc.professorId &&
                s.dia_semana === dia &&
                overlaps(s.hora_inicio, s.hora_fim, bloco.hora_inicio, bloco.hora_fim)
        )
        if (conflitoInt) {
            if (motivoRejeicao) motivoRejeicao.professorOcupado = true
            return null
        }

        const key = discKeyOf(disc)
        const mesmaNoMesmoDia = slotsMeta.filter(
            (s) => s.discKey === key && s.dia_semana === dia
        )
        // Hard: no máximo 2 tempos da mesma disciplina por dia.
        if (!podeAdicionarDisciplinaNoDia(mesmaNoMesmoDia.length)) {
            return null
        }
        // Hard: no mesmo dia, a mesma disciplina só pode repetir-se em tempos seguidos.
        if (
            !blocoMantemDisciplinaContiguaNoDia(
                mesmaNoMesmoDia.map((s) => s.indice_bloco),
                bloco.indice_bloco
            )
        ) {
            return null
        }

        if (!respeitarNormativos) {
            // Preferir espalhar por dias; se repetir no dia, o par contíguo já está garantido.
            let scoreLivre = 0
            if (mesmaNoMesmoDia.length > 0) scoreLivre += 8
            return scoreLivre
        }

        const perfil = perfilCargaPedagogica(disc.codigo, disc.nome)
        const permiteDuplo = permiteTemposDuplos(disc.codigo, disc.nome)
        const jaTemDuplo = duplosUsados.has(key)
        const estendeMesma =
            mesmaNoMesmoDia.length > 0 &&
            mesmaNoMesmoDia.some(
                (s) => Math.abs(s.indice_bloco - bloco.indice_bloco) === 1
            )

        // Preferir outro dia; 2.º tempo no mesmo dia só como bloco seguido (duplo).
        if (estendeMesma) {
            if (permiteDuplo && !jaTemDuplo) {
                // Par seguido previsto (LP/MAT/EVP) — aceitar com ligeira preferência a espalhar.
            } else if (permitirRestricoesFolego) {
                // Em modo estrito, evitar 2.º tempo no mesmo dia excepto tempos duplos normativos.
                return null
            }
        }

        const vizinhosMesmoDia = slotsMeta.filter(
            (s) =>
                s.dia_semana === dia &&
                Math.abs(s.indice_bloco - bloco.indice_bloco) === 1
        )

        let score = 0

        for (const v of vizinhosMesmoDia) {
            const mesmaDisc = v.discKey === key
            if (mesmaDisc) {
                // Tempos seguidos: padrão correcto quando há 2 no mesmo dia
                if (permiteDuplo && !jaTemDuplo) {
                    score += 2
                } else {
                    score += 15 // permitido só após relaxar — ainda preferir dias distintos
                }
            } else {
                // Complexas ou práticas não devem ficar seguidas (coeficiente de fadiga)
                if (
                    (perfil === 'complexa' && v.perfil === 'complexa') ||
                    (perfil === 'pratica' && v.perfil === 'pratica')
                ) {
                    if (permitirRestricoesFolego) return null
                    score += 100
                } else if (perfil === 'complexa' && v.perfil === 'pratica') {
                    score += 40
                } else if (perfil === 'pratica' && v.perfil === 'complexa') {
                    score += 40
                } else if (perfil === 'complexa' || v.perfil === 'complexa') {
                    score += 18
                } else if (perfil === 'pratica' || v.perfil === 'pratica') {
                    score += 15
                }
            }
        }

        // Preferir células com vizinhos livres (intervalo “respirável”)
        const vizinhosIdx = [bloco.indice_bloco - 1, bloco.indice_bloco + 1].filter(
            (i) => i >= 0 && i < blocos.length
        )
        for (const vi of vizinhosIdx) {
            if (!isOccupied(dia, vi)) score -= 6
        }

        // Já há tempo desta disciplina neste dia: preferir outro dia (o candidato já é contíguo).
        if (mesmaNoMesmoDia.length > 0) {
            score += 28 * mesmaNoMesmoDia.length
        }

        // Dias consecutivos com a mesma disciplina (I Ciclo — evitar seguidos)
        const diasComMesma = new Set(
            slotsMeta.filter((s) => s.discKey === key).map((s) => s.dia_semana)
        )
        for (const d0 of diasComMesma) {
            if (Math.abs(d0 - dia) === 1) {
                if (permitirRestricoesFolego) {
                    score += 55
                } else {
                    score += 25
                }
            }
        }

        // Preferir espalhar por dias distintos
        if (diasComMesma.has(dia)) score += 12

        // Bónus de faixa preferida
        const faixa = prioridadeFaixaHorario(disc.codigo, disc.nome)
        const maxIdx = Math.max(0, blocos.length - 1)
        const corte = Math.max(1, Math.ceil(blocos.length * 0.4))
        if (faixa === 'cedo' && bloco.indice_bloco < corte) score -= 8
        if (faixa === 'tarde' && bloco.indice_bloco > maxIdx - corte) score -= 8
        if (faixa === 'cedo' && bloco.indice_bloco > maxIdx - corte) score += 12
        if (faixa === 'tarde' && bloco.indice_bloco < corte) score += 12

        return score
    }

    const colocarMelhor = (
        disc: HorarioDisciplinaInput,
        diasPreferidos: DiaLectivo[],
        ordemBlocos: HorarioBlocoTemplate[],
        estrito: boolean
    ): { ok: boolean; bloqueadoPorProfessor: boolean } => {
        type Cand = { dia: DiaLectivo; bloco: HorarioBlocoTemplate; score: number }
        const cands: Cand[] = []
        const diasOrdem = [...diasPreferidos]
        let bloqueadoPorProfessor = false
        for (const dia of diasOrdem) {
            for (const bloco of ordemBlocos) {
                const motivo = { professorOcupado: false }
                const score = pontuarCandidato(disc, dia, bloco, estrito, motivo)
                if (motivo.professorOcupado) bloqueadoPorProfessor = true
                if (score == null) continue
                cands.push({ dia, bloco, score })
            }
        }
        if (cands.length === 0) return { ok: false, bloqueadoPorProfessor }
        cands.sort((a, b) => a.score - b.score || a.bloco.indice_bloco - b.bloco.indice_bloco)
        // Empate: se aleatório, escolher entre os 3 melhores
        let escolhido = cands[0]
        if (aleatorio && cands.length > 1) {
            const top = cands.slice(0, Math.min(3, cands.length))
            escolhido = top[Math.floor(Math.random() * top.length)]
        }

        const { dia, bloco } = escolhido
        const perfil = perfilCargaPedagogica(disc.codigo, disc.nome)
        const key = discKeyOf(disc)

        // Registar uso de bloco duplo se ficou adjacente à mesma disciplina
        const adjMesma = slotsMeta.some(
            (s) =>
                s.discKey === key &&
                s.dia_semana === dia &&
                Math.abs(s.indice_bloco - bloco.indice_bloco) === 1
        )
        if (adjMesma && permiteTemposDuplos(disc.codigo, disc.nome)) {
            duplosUsados.add(key)
        }

        markOccupied(dia, bloco.indice_bloco)
        const slot: SlotMeta = {
            dia_semana: dia,
            indice_bloco: bloco.indice_bloco,
            hora_inicio: bloco.hora_inicio,
            hora_fim: bloco.hora_fim,
            disciplina_id: disc.kind === 'disciplina' ? disc.id : null,
            pacote_item_id: disc.kind === 'pacote_item' ? disc.id : null,
            professor_id: disc.professorId,
            disciplina_nome: disc.nome,
            professor_nome: disc.professorNome,
            discKey: key,
            perfil,
        }
        slotsMeta.push(slot)
        slots.push(slot)
        // Marca o docente como ocupado globalmente (outras disciplinas desta e de outras turmas).
        professorOcupado.push({
            dia_semana: dia,
            hora_inicio: bloco.hora_inicio,
            hora_fim: bloco.hora_fim,
            professor_id: disc.professorId,
        })
        return { ok: true, bloqueadoPorProfessor: false }
    }

    for (const disc of disciplinasOrdenadas) {
        const carga = Math.max(0, Math.floor(Number(disc.cargaSemanal) || 0))
        if (carga <= 0) continue

        const faixa = respeitarNormativos
            ? prioridadeFaixaHorario(disc.codigo, disc.nome)
            : 'neutro'
        const blocosPreferidos = ordenarBlocosPorFaixa(blocos, faixa, aleatorio)
        // Espalhar primeiro por dias distintos (complexidade / fadiga)
        const diasAlvo = distribuirCargaPorDias(carga, dias, aleatorio)
        let colocadas = 0
        let horasBloqueadasPorProfessor = 0

        for (let i = 0; i < carga; i++) {
            const preferDia = diasAlvo[i] ?? dias[i % dias.length]
            const diasPreferidos: DiaLectivo[] = [
                preferDia,
                ...dias.filter((d) => d !== preferDia),
            ]
            if (aleatorio && diasPreferidos.length > 2) {
                const rest = diasPreferidos.slice(1)
                shuffleInPlace(rest)
                diasPreferidos.splice(1, rest.length, ...rest)
            }

            // 1) tentativa estrita (espaçamento normativo)
            let result = colocarMelhor(disc, diasPreferidos, blocosPreferidos, true)
            // 2) relaxar restrições de fadiga se não couber
            if (!result.ok) result = colocarMelhor(disc, diasPreferidos, blocosPreferidos, false)
            // 3) qualquer ordem de blocos
            if (!result.ok) result = colocarMelhor(disc, dias, blocos, false)
            if (result.ok) {
                colocadas += 1
            } else if (result.bloqueadoPorProfessor) {
                horasBloqueadasPorProfessor += 1
            }
        }

        if (colocadas < carga) {
            const faltam = carga - colocadas
            horasEmFalta.push({
                id: disc.id,
                nome: disc.nome,
                faltam,
            })
            if (horasBloqueadasPorProfessor > 0) {
                conflitos.push(
                    `${disc.nome}: ${horasBloqueadasPorProfessor}h não colocada(s) — ${disc.professorNome || 'docente'} já tem outra turma/disciplina no mesmo dia e hora.`
                )
                if (faltam > horasBloqueadasPorProfessor) {
                    avisos.push(
                        `${disc.nome}: ${faltam - horasBloqueadasPorProfessor}h semanal(is) sem espaço na grelha do turno.`
                    )
                }
            } else {
                avisos.push(
                    `${disc.nome}: ${faltam}h semanal(is) sem espaço na grelha do turno.`
                )
            }
        }
    }

    return { slots, avisos, horasEmFalta, conflitos: [...new Set(conflitos)] }
}
