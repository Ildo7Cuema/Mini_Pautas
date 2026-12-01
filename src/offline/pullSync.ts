/**
 * Phase 2 — pull school catalog from Supabase into IndexedDB for offline consultation.
 * Scoped strictly by escolaId. Does not mutate server data.
 */

import { supabase } from '../lib/supabaseClient'
import { getMeta, setMeta } from './db'
import { addSyncLog } from './outbox'
import { replaceTableSnapshot } from './entityStore'
import { OFFLINE_META_KEYS } from './types'
import { getConnectivitySnapshot } from './connectivity'
import { mergeCriticalTable, notaMirrorId } from './conflicts'
import { cacheGpoPropinasEnabled } from './financePolicy'
import { isEscolaPropinasOnlineEnabled } from '../utils/escolaGpo'

export type PullResult = {
    ok: boolean
    escolaId: string
    counts: Record<string, number>
    conflicts?: number
    error?: string
}

function asRows(data: unknown): Record<string, unknown>[] {
    return Array.isArray(data) ? (data as Record<string, unknown>[]) : []
}

function toMirrorRows(rows: Record<string, unknown>[]) {
    return rows
        .filter((r) => typeof r.id === 'string' && r.id.length > 0)
        .map((r) => ({
            id: String(r.id),
            data: r,
            updatedAt: typeof r.updated_at === 'string' ? r.updated_at : undefined,
        }))
}

/**
 * Download reference data the authenticated user can access for one school.
 */
export async function pullSchoolCatalog(escolaId: string): Promise<PullResult> {
    const counts: Record<string, number> = {}
    if (!escolaId) {
        return { ok: false, escolaId, counts, error: 'escolaId em falta' }
    }

    const probe = getConnectivitySnapshot()
    if (!probe.browserOnline || !probe.serverReachable) {
        return { ok: false, escolaId, counts, error: 'Sem ligação ao servidor' }
    }

    try {
        // 0) Cache GPO finance policy (online-only finance only when GPO is enabled)
        try {
            const gpoOn = await isEscolaPropinasOnlineEnabled(escolaId)
            await cacheGpoPropinasEnabled(escolaId, gpoOn)
            counts.gpo_propinas_enabled = gpoOn ? 1 : 0
        } catch {
            counts.gpo_propinas_enabled = -1
        }

        // 1) Escola
        const { data: escola, error: escolaErr } = await supabase
            .from('escolas')
            .select('id, nome, codigo_escola, provincia, municipio, endereco, telefone, email, configuracoes, ativo, bloqueado, bloqueado_motivo, updated_at')
            .eq('id', escolaId)
            .maybeSingle()
        if (escolaErr) throw escolaErr
        if (escola?.id) {
            counts.escolas = await replaceTableSnapshot(escolaId, 'escolas', toMirrorRows([escola as Record<string, unknown>]))
        }

        // 2) Professores
        const { data: professores, error: profErr } = await supabase
            .from('professores')
            .select('*')
            .eq('escola_id', escolaId)
            .order('nome_completo')
        if (profErr) throw profErr
        counts.professores = await replaceTableSnapshot(escolaId, 'professores', toMirrorRows(asRows(professores)))

        // 3) Turmas (explicit escola scope — do not rely on RLS alone for mirror)
        const { data: turmas, error: turmasErr } = await supabase
            .from('turmas')
            .select('*')
            .eq('escola_id', escolaId)
            .order('nome')
        if (turmasErr) throw turmasErr
        const turmaRows = asRows(turmas)
        counts.turmas = await replaceTableSnapshot(escolaId, 'turmas', toMirrorRows(turmaRows))
        const turmaIds = turmaRows.map((t) => String(t.id)).filter(Boolean)

        // 4) Disciplinas + alunos + turma_professores via turma ids
        if (turmaIds.length === 0) {
            counts.disciplinas = await replaceTableSnapshot(escolaId, 'disciplinas', [])
            counts.alunos = await replaceTableSnapshot(escolaId, 'alunos', [])
            counts.turma_professores = await replaceTableSnapshot(escolaId, 'turma_professores', [])
            counts.notas = await replaceTableSnapshot(escolaId, 'notas', [])
        } else {
            const [{ data: disciplinas, error: discErr }, { data: alunos, error: alunosErr }, { data: tp, error: tpErr }] =
                await Promise.all([
                    supabase.from('disciplinas').select('*').in('turma_id', turmaIds).order('nome'),
                    supabase
                        .from('alunos')
                        .select(`
                            id,
                            nome_completo,
                            numero_processo,
                            turma_id,
                            data_nascimento,
                            genero,
                            nacionalidade,
                            naturalidade,
                            tipo_documento,
                            numero_documento,
                            nome_pai,
                            nome_mae,
                            nome_encarregado,
                            parentesco_encarregado,
                            telefone_encarregado,
                            email_encarregado,
                            profissao_encarregado,
                            provincia,
                            municipio,
                            bairro,
                            rua,
                            endereco,
                            ano_ingresso,
                            escola_anterior,
                            classe_anterior,
                            observacoes_academicas,
                            tipo_deficiencia,
                            primeira_matricula_na_classe,
                            frequentou_pre_escolar,
                            frequencia_anual,
                            tipo_exame,
                            ativo,
                            updated_at,
                            turmas(nome)
                        `)
                        .in('turma_id', turmaIds)
                        .order('nome_completo'),
                    supabase.from('turma_professores').select('*').in('turma_id', turmaIds),
                ])

            if (discErr) throw discErr
            if (alunosErr) throw alunosErr
            if (tpErr) throw tpErr

            // Reference data: server wins
            counts.disciplinas = await replaceTableSnapshot(escolaId, 'disciplinas', toMirrorRows(asRows(disciplinas)))
            counts.turma_professores = await replaceTableSnapshot(
                escolaId,
                'turma_professores',
                toMirrorRows(asRows(tp)),
            )

            // Alunos: merge with conflict detection (frequencia / dados pedagógicos)
            const alunoMerge = await mergeCriticalTable({
                escolaId,
                table: 'alunos',
                remoteRows: toMirrorRows(asRows(alunos)),
                compareFields: [
                    'frequencia_anual',
                    'nome_completo',
                    'turma_id',
                    'numero_processo',
                    'tipo_exame',
                ],
            })
            counts.alunos = alunoMerge.merged
            counts.alunos_conflicts = alunoMerge.conflicts

            // Notas: merge with conflict detection (never blind last-write for critical grades)
            const { data: notas, error: notasErr } = await supabase
                .from('notas')
                .select('id, aluno_id, componente_id, turma_id, trimestre, valor, lancado_por, data_lancamento, updated_at')
                .in('turma_id', turmaIds)
            if (notasErr) throw notasErr
            const notaRows = asRows(notas).map((r) => ({
                id: notaMirrorId(r as { id?: string; aluno_id?: string; componente_id?: string; trimestre?: number }),
                data: r,
                updatedAt: typeof r.updated_at === 'string' ? r.updated_at : undefined,
            }))
            const notaMerge = await mergeCriticalTable({
                escolaId,
                table: 'notas',
                remoteRows: notaRows,
                compareFields: ['valor', 'lancado_por', 'trimestre'],
            })
            counts.notas = notaMerge.merged
            counts.notas_conflicts = notaMerge.conflicts

            // Componentes de avaliação via disciplinas da escola
            const disciplinaIds = asRows(disciplinas).map((d) => String(d.id)).filter(Boolean)
            if (disciplinaIds.length > 0) {
                const { data: componentes, error: compErr } = await supabase
                    .from('componentes_avaliacao')
                    .select('*')
                    .in('disciplina_id', disciplinaIds)
                if (!compErr) {
                    counts.componentes_avaliacao = await replaceTableSnapshot(
                        escolaId,
                        'componentes_avaliacao',
                        toMirrorRows(asRows(componentes)),
                    )
                }
            } else {
                counts.componentes_avaliacao = await replaceTableSnapshot(
                    escolaId,
                    'componentes_avaliacao',
                    [],
                )
            }
        }

        // Matrículas + propinas (consulta / sync desk payments when GPO off)
        const [{ data: matriculas, error: matErr }, { data: propConfig, error: pcErr }, { data: pagamentos, error: pagErr }] =
            await Promise.all([
                supabase.from('matriculas').select('*').eq('escola_id', escolaId),
                supabase.from('propinas_config').select('*, turmas(id, nome, codigo_turma)').eq('escola_id', escolaId),
                supabase
                    .from('pagamentos_propinas')
                    .select('*')
                    .eq('escola_id', escolaId)
                    .order('data_pagamento', { ascending: false })
                    .limit(2000),
            ])

        if (!matErr) {
            counts.matriculas = await replaceTableSnapshot(escolaId, 'matriculas', toMirrorRows(asRows(matriculas)))
        }
        if (!pcErr) {
            counts.propinas_config = await replaceTableSnapshot(
                escolaId,
                'propinas_config',
                toMirrorRows(asRows(propConfig)),
            )
        }
        if (!pagErr) {
            // Server wins for payments already confirmed (pending local kept via merge-like put)
            const remotePays = toMirrorRows(asRows(pagamentos))
            // Keep local pending offline payments
            const { listEntities, putEntities } = await import('./entityStore')
            const localPays = await listEntities<Record<string, unknown>>(escolaId, 'pagamentos_propinas')
            const pendingLocal = localPays.filter((p) => p._pending_sync || String(p.numero_recibo || '').startsWith('OFF-'))
            await replaceTableSnapshot(escolaId, 'pagamentos_propinas', remotePays)
            if (pendingLocal.length) {
                await putEntities(
                    escolaId,
                    'pagamentos_propinas',
                    pendingLocal
                        .filter((p) => typeof p.id === 'string')
                        .map((p) => ({
                            id: String(p.id),
                            data: p,
                            syncStatus: 'pending' as const,
                        })),
                )
            }
            counts.pagamentos_propinas = remotePays.length + pendingLocal.length
        }

        const stamp = new Date().toISOString()
        await setMeta(`${OFFLINE_META_KEYS.lastPullWatermark}:${escolaId}`, stamp)
        await setMeta(OFFLINE_META_KEYS.lastSyncAt, stamp)

        const conflictTotal = (counts.alunos_conflicts || 0) + (counts.notas_conflicts || 0)
        const total = Object.values(counts).reduce((a, b) => a + b, 0)
        await addSyncLog({
            at: stamp,
            direction: 'pull',
            status: conflictTotal > 0 ? 'partial' : 'ok',
            processed: total,
            failed: conflictTotal,
            message: `Catálogo local actualizado (${Object.entries(counts)
                .map(([k, v]) => `${k}:${v}`)
                .join(', ')})${conflictTotal ? ` · ${conflictTotal} conflito(s)` : ''}`,
        })

        return { ok: true, escolaId, counts, conflicts: conflictTotal }
    } catch (err) {
        const message = err instanceof Error ? err.message : 'Falha ao descarregar dados offline'
        await addSyncLog({
            at: new Date().toISOString(),
            direction: 'pull',
            status: 'error',
            processed: 0,
            failed: 1,
            message,
        })
        return { ok: false, escolaId, counts, error: message }
    }
}

export async function getLastPullAt(escolaId: string): Promise<string | null> {
    return getMeta<string>(`${OFFLINE_META_KEYS.lastPullWatermark}:${escolaId}`)
}
