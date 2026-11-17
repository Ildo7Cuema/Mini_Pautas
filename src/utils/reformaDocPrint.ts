import {
    generatePDF,
    type DocumentData,
    type TemplateConfig,
} from './documentGenerator'
import { REFORMA_MODELOS_IMPRIMIVEIS, temModeloImprimivel } from './reformaDocTemplates'
import type { ReformaCandidatoAvaliacao } from './reformaPrevisao'
import { fonteLabel, urgenciaLabel } from './reformaPrevisao'
import { formatDatePt } from './tempoServicoReforma'
import { supabase } from '../lib/supabaseClient'

export interface ReformaPrintContext {
    municipio: string
    provincia: string
    /** Nome da pessoa titular do órgão (nunca o nome da instituição). */
    directorNome: string
    orgaoNome?: string
}

function formatIsoDatePt(value?: string | null): string {
    if (!value) return '—'
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim())
    if (m) return `${m[3]}/${m[2]}/${m[1]}`
    try {
        return formatDatePt(new Date(value))
    } catch {
        return String(value)
    }
}

function valorCadastro(value?: string | null, fallback = '—'): string {
    const v = (value || '').trim()
    return v || fallback
}

function injectExtras(html: string, c: ReformaCandidatoAvaliacao): string {
    const tempo =
        c.calculo.tempoServico?.label ||
        c.calculo.previsao.tempoRestanteLabel ||
        '—'
    return html
        .replace(/\{\{DATA_PREVISTA_REFORMA\}\}/g, c.dataPrevistaLabel || '—')
        .replace(/\{\{TEMPO_SERVICO_LABEL\}\}/g, tempo)
        .replace(/\{\{URGENCIA_LABEL\}\}/g, urgenciaLabel(c.urgencia))
        .replace(/\{\{FONTE_LABEL\}\}/g, fonteLabel(c.fonte))
}

function buildDocumentData(
    c: ReformaCandidatoAvaliacao,
    ctx: ReformaPrintContext,
    tipoTitulo: string,
): DocumentData {
    return {
        funcionario: {
            nome: c.nome,
            cargo: valorCadastro(c.cargo, fonteLabel(c.fonte)),
            escola: valorCadastro(c.unidade, ctx.orgaoNome || 'Instituição de Educação'),
            genero: c.genero === 'F' || c.genero === 'M' ? c.genero : undefined,
            numero_funcionario: valorCadastro(c.numero_agente || c.numero_funcionario),
            data_nascimento: formatIsoDatePt(c.data_nascimento),
            data_inicio_funcoes: formatIsoDatePt(c.data_inicio_servico),
            numero_bi: valorCadastro(c.numero_bi),
            nacionalidade: 'Angolana',
            endereco_completo: valorCadastro(c.endereco),
            iban: valorCadastro(c.iban),
            banco: valorCadastro(c.banco),
            email: valorCadastro(c.email),
            telefone: valorCadastro(c.telefone),
        },
        documento: {
            tipo: tipoTitulo,
            assunto: `Processo de reforma — ${c.nome}`,
            data_solicitacao: new Date().toISOString(),
            numero_protocolo: `REF-${c.id.slice(0, 8).toUpperCase()}`,
        },
        direcao: {
            municipio: ctx.municipio || '—',
            provincia: ctx.provincia || '—',
            director_nome: valorCadastro(ctx.directorNome, '________________________________'),
        },
    }
}

function prepareTemplate(docId: string, c: ReformaCandidatoAvaliacao): TemplateConfig | null {
    const base = REFORMA_MODELOS_IMPRIMIVEIS[docId]
    if (!base) return null
    return {
        ...base,
        conteudoFontSize: 12,
        conteudo_html: injectExtras(base.conteudo_html, c),
        cabecalho: {
            ...base.cabecalho,
            fontSize: base.cabecalho.fontSize ?? 10,
            fontStyle: base.cabecalho.fontStyle ?? 'normal',
            texto: injectExtras(base.cabecalho.texto, c),
        },
        rodape: {
            ...base.rodape,
            texto: injectExtras(base.rodape.texto, c),
        },
    }
}

const TITULO_POR_DOC: Record<string, string> = {
    requerimento: 'Requerimento de Reforma por Velhice',
    'contagem-tempo': 'Certidão de Contagem de Tempo de Serviço',
    remuneracoes: 'Declaração de Remunerações e Contribuições',
    desvinculacao: 'Despacho de Desvinculação',
}

/** Indica se o texto parece nome de instituição e não de pessoa. */
export function pareceNomeInstituicao(nome?: string | null): boolean {
    if (!nome) return true
    return /direc[cç][aã]o|escola|governo|administra[cç][aã]o|instituto|minist[eé]rio/i.test(
        nome,
    )
}

/**
 * Resolve o nome do titular do órgão a partir da sessão e, na escola,
 * do director administrativo/pedagógico cadastrado.
 */
export async function resolverNomeTitularOrgao(params: {
    escolaId?: string | null
    fallbackNome?: string | null
}): Promise<string> {
    const { data: auth } = await supabase.auth.getUser()
    const meta = (auth.user?.user_metadata || {}) as Record<string, unknown>
    const fromMeta = [
        meta.full_name,
        meta.nome_completo,
        meta.nome,
        meta.name,
        meta.display_name,
    ]
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .find((v) => v && !pareceNomeInstituicao(v))

    if (fromMeta) return fromMeta

    if (params.escolaId) {
        const { data: secs } = await supabase
            .from('secretarios')
            .select('nome_completo, cargo, ativo')
            .eq('escola_id', params.escolaId)
            .eq('ativo', true)

        const prefer = ['DIRECTOR_ADMINISTRATIVO', 'DIRECTOR_PEDAGOGICO']
        for (const cargo of prefer) {
            const hit = (secs || []).find(
                (s) => String(s.cargo || '').toUpperCase() === cargo && s.nome_completo,
            )
            if (hit?.nome_completo) return String(hit.nome_completo).trim()
        }

        const { data: funcs } = await supabase
            .from('funcionarios_escola')
            .select('nome_completo, cargo, ativo')
            .eq('escola_id', params.escolaId)
            .eq('ativo', true)

        const directorFunc = (funcs || []).find((f) =>
            /director|diretor/i.test(String(f.cargo || '')),
        )
        if (directorFunc?.nome_completo) return String(directorFunc.nome_completo).trim()
    }

    const fb = (params.fallbackNome || '').trim()
    if (fb && !pareceNomeInstituicao(fb)) return fb

    return '________________________________'
}

/** Gera PDF da minuta e abre diálogo de impressão (ou download se popup bloqueado). */
export async function imprimirModeloReforma(
    docId: string,
    candidato: ReformaCandidatoAvaliacao,
    ctx: ReformaPrintContext,
): Promise<void> {
    if (!temModeloImprimivel(docId)) {
        throw new Error('Não existe minuta imprimível para este documento.')
    }

    const template = prepareTemplate(docId, candidato)
    if (!template) throw new Error('Modelo em falta.')

    const titulo = TITULO_POR_DOC[docId] || 'Documento de Reforma'
    const data = buildDocumentData(candidato, ctx, titulo)
    const blob = await generatePDF(data, template)
    const url = URL.createObjectURL(blob)
    const win = window.open(url, '_blank')

    if (win) {
        win.onload = () => {
            win.focus()
            setTimeout(() => win.print(), 400)
        }
    } else {
        const a = document.createElement('a')
        a.href = url
        a.download = `${titulo.replace(/\s+/g, '_')}_${candidato.nome}.pdf`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
    }

    setTimeout(() => URL.revokeObjectURL(url), 15000)
}

export { temModeloImprimivel }
