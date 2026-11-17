import { supabase } from '../lib/supabaseClient'
import { fetchPessoalMunicipal } from '../modules/municipal_education/api/pessoalMunicipal'
import { fetchPessoalProvincial } from '../modules/provincial_education/api/pessoalProvincial'
import type { ReformaCandidatoBase } from './reformaPrevisao'

async function fetchStaffEscolas(escolaIds: string[], escolaNomeMap: Map<string, string>) {
    const out: ReformaCandidatoBase[] = []
    if (escolaIds.length === 0) return out

    const { data: professores } = await supabase
        .from('professores')
        .select(
            'id, user_id, nome_completo, especialidade, ativo, genero, data_nascimento, data_inicio_funcoes, numero_filhos, escola_id, numero_agente, numero_bi, email, telefone, iban, banco, endereco_completo',
        )
        .in('escola_id', escolaIds)
        .eq('ativo', true)

    for (const p of professores || []) {
        out.push({
            id: p.id,
            fonte: 'professor',
            nome: p.nome_completo,
            cargo: p.especialidade || 'Professor',
            unidade: escolaNomeMap.get(p.escola_id) || null,
            escola_id: p.escola_id,
            genero: p.genero,
            data_nascimento: p.data_nascimento,
            data_inicio_servico: p.data_inicio_funcoes,
            numero_filhos: p.numero_filhos ?? 0,
            ativo: !!p.ativo,
            user_id: p.user_id,
            numero_agente: p.numero_agente,
            numero_bi: p.numero_bi,
            email: p.email,
            telefone: p.telefone,
            iban: p.iban,
            banco: p.banco,
            endereco: p.endereco_completo,
        })
    }

    const { data: funcionarios } = await supabase
        .from('funcionarios_escola')
        .select(
            'id, user_id, nome_completo, cargo, categoria, ativo, genero, data_nascimento, data_admissao, numero_filhos, escola_id, numero_funcionario, email, telefone',
        )
        .in('escola_id', escolaIds)
        .eq('ativo', true)

    for (const f of funcionarios || []) {
        out.push({
            id: f.id,
            fonte: 'funcionario_escola',
            nome: f.nome_completo,
            cargo: f.cargo || f.categoria || 'Funcionário',
            unidade: escolaNomeMap.get(f.escola_id) || null,
            escola_id: f.escola_id,
            genero: f.genero,
            data_nascimento: f.data_nascimento,
            data_inicio_servico: f.data_admissao,
            numero_filhos: f.numero_filhos ?? 0,
            ativo: !!f.ativo,
            user_id: f.user_id,
            numero_funcionario: f.numero_funcionario,
            email: f.email,
            telefone: f.telefone,
        })
    }

    return out
}

export async function fetchCandidatosReformaEscola(
    escolaId: string,
    escolaNome?: string | null,
): Promise<ReformaCandidatoBase[]> {
    const map = new Map<string, string>([[escolaId, escolaNome || 'Escola']])
    return fetchStaffEscolas([escolaId], map)
}

export async function fetchCandidatosReformaMunicipio(
    municipio: string,
    direcaoMunicipalId?: string | null,
): Promise<ReformaCandidatoBase[]> {
    const { data: escolas } = await supabase
        .from('escolas')
        .select('id, nome')
        .eq('municipio', municipio)

    const escolaIds = (escolas || []).map((e) => e.id)
    const escolaMap = new Map((escolas || []).map((e) => [e.id, e.nome]))
    const out = await fetchStaffEscolas(escolaIds, escolaMap)

    if (direcaoMunicipalId) {
        const pessoal = await fetchPessoalMunicipal(direcaoMunicipalId)
        for (const p of pessoal) {
            if (!p.ativo) continue
            out.push({
                id: p.id,
                fonte: 'pessoal_municipal',
                nome: p.nome,
                cargo: p.cargo || p.departamento,
                unidade: 'Direcção Municipal',
                genero: p.genero,
                data_nascimento: p.data_nascimento,
                data_inicio_servico: p.data_admissao,
                numero_filhos: p.numero_filhos ?? 0,
                ativo: !!p.ativo,
                user_id: p.user_id,
                numero_funcionario: p.numero_funcionario,
                email: p.email,
                telefone: p.telefone,
            })
        }
    }

    return out
}

export async function fetchCandidatosReformaProvincia(
    provincia: string,
    direcaoProvincialId?: string | null,
): Promise<ReformaCandidatoBase[]> {
    const { data: escolas } = await supabase
        .from('escolas')
        .select('id, nome')
        .eq('provincia', provincia)

    const escolaIds = (escolas || []).map((e) => e.id)
    const escolaMap = new Map((escolas || []).map((e) => [e.id, e.nome]))
    const out = await fetchStaffEscolas(escolaIds, escolaMap)

    if (direcaoProvincialId) {
        const pessoal = await fetchPessoalProvincial(direcaoProvincialId)
        for (const p of pessoal) {
            if (!p.ativo) continue
            out.push({
                id: p.id,
                fonte: 'pessoal_provincial',
                nome: p.nome,
                cargo: p.cargo || p.departamento,
                unidade: 'Direcção Provincial',
                genero: p.genero,
                data_nascimento: p.data_nascimento,
                data_inicio_servico: p.data_admissao,
                numero_filhos: p.numero_filhos ?? 0,
                ativo: !!p.ativo,
                user_id: p.user_id,
                numero_funcionario: p.numero_funcionario,
                email: p.email,
                telefone: p.telefone,
            })
        }
    }

    return out
}
