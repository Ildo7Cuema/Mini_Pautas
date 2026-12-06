/**
 * Phase 2 — pull school catalog from Supabase into IndexedDB for offline consultation.
 * Scoped strictly by escolaId. Does not mutate server data.
 */

import { supabase } from '../lib/supabaseClient'
import { getMeta, setMeta } from './db'
import { addSyncLog } from './outbox'
import { countEntities, replaceTableSnapshot } from './entityStore'
import { OFFLINE_META_KEYS } from './types'
import { getConnectivitySnapshot, refreshConnectivity } from './connectivity'
import { mergeCriticalTable, notaMirrorId } from './conflicts'
import { cacheGpoPropinasEnabled } from './financePolicy'
import { isEscolaPropinasOnlineEnabled } from '../utils/escolaGpo'
import { fetchAllInChunks, fetchAllPaged } from './supabasePaged'

export type PullResult = {
    ok: boolean
    escolaId: string
    counts: Record<string, number>
    conflicts?: number
    error?: string
}

export type PullProgressCallback = (update: {
    step: number
    total: number
    label: string
}) => void | Promise<void>

/** Stable step count for UI progress during catalog download */
export const PULL_CATALOG_STEPS = 9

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
export async function pullSchoolCatalog(
    escolaId: string,
    options?: { onProgress?: PullProgressCallback },
): Promise<PullResult> {
    const counts: Record<string, number> = {}
    if (!escolaId) {
        return { ok: false, escolaId, counts, error: 'escolaId em falta' }
    }

    const stepTotal = PULL_CATALOG_STEPS
    let step = 0
    const report = async (label: string) => {
        step += 1
        await options?.onProgress?.({ step, total: stepTotal, label })
    }

    await refreshConnectivity()
    const probe = getConnectivitySnapshot()
    if (!probe.browserOnline || !probe.serverReachable) {
        return { ok: false, escolaId, counts, error: 'Sem ligação ao servidor' }
    }

    const {
        data: { session },
    } = await supabase.auth.getSession()
    if (!session) {
        return {
            ok: false,
            escolaId,
            counts,
            error:
                'Sessão necessária para descarregar o catálogo. Sem JWT o servidor devolve listas vazias e os dados offline locais seriam apagados.',
        }
    }

    try {
        await report('A preparar descarregamento…')

        // 0) Cache GPO finance policy (online-only finance only when GPO is enabled)
        try {
            const gpoOn = await isEscolaPropinasOnlineEnabled(escolaId)
            await cacheGpoPropinasEnabled(escolaId, gpoOn)
            counts.gpo_propinas_enabled = gpoOn ? 1 : 0
        } catch {
            counts.gpo_propinas_enabled = -1
        }
        await report('A descarregar dados da escola…')

        // 1) Escola — soft-fail: some roles may only see nested school data
        {
            const { data: escola, error: escolaErr } = await supabase
                .from('escolas')
                .select(
                    'id, nome, codigo_escola, provincia, municipio, endereco, telefone, email, configuracoes, ativo, bloqueado, bloqueado_motivo, updated_at',
                )
                .eq('id', escolaId)
                .maybeSingle()
            if (escolaErr) {
                console.warn('[offline] pull escolas:', escolaErr.message)
                counts.escolas = 0
            } else if (escola?.id) {
                counts.escolas = await replaceTableSnapshot(
                    escolaId,
                    'escolas',
                    toMirrorRows([escola as Record<string, unknown>]),
                )
            }
        }

        // 2) Professores
        await report('A descarregar professores…')
        {
            const { data: professores, error: profErr } = await supabase
                .from('professores')
                .select('*')
                .eq('escola_id', escolaId)
                .order('nome_completo')
            if (profErr) {
                console.warn('[offline] pull professores:', profErr.message)
                counts.professores = 0
            } else {
                const profRows = asRows(professores)
                if (profRows.length === 0) {
                    const localProf = await countEntities(escolaId, 'professores')
                    if (localProf > 0) {
                        console.warn(
                            '[offline] pull professores vazio com catálogo local — a preservar dados locais',
                        )
                        counts.professores = localProf
                    } else {
                        counts.professores = await replaceTableSnapshot(escolaId, 'professores', [])
                    }
                } else {
                    counts.professores = await replaceTableSnapshot(
                        escolaId,
                        'professores',
                        toMirrorRows(profRows),
                    )
                }
            }
        }

        // 3) Turmas — critical for offline work; fail hard if this fails
        await report('A descarregar turmas…')
        const { data: turmas, error: turmasErr } = await supabase
            .from('turmas')
            .select('*')
            .eq('escola_id', escolaId)
            .order('nome')
        if (turmasErr) throw turmasErr
        const turmaRows = asRows(turmas)
        // Guard: empty remote + existing local usually means RLS/auth glitch — never wipe
        if (turmaRows.length === 0) {
            const localTurmas = await countEntities(escolaId, 'turmas')
            if (localTurmas > 0) {
                throw new Error(
                    'Servidor devolveu 0 turmas mas este dispositivo já tem catálogo local — download abortado para não apagar dados offline',
                )
            }
        }
        counts.turmas = await replaceTableSnapshot(escolaId, 'turmas', toMirrorRows(turmaRows))
        const turmaIds = turmaRows.map((t) => String(t.id)).filter(Boolean)

        // 4) Disciplinas + alunos + turma_professores via turma ids
        await report('A descarregar alunos e disciplinas…')
        if (turmaIds.length === 0) {
            // Genuinely empty school (no local turmas either) — clear dependents
            counts.disciplinas = await replaceTableSnapshot(escolaId, 'disciplinas', [])
            counts.alunos = await replaceTableSnapshot(escolaId, 'alunos', [])
            counts.turma_professores = await replaceTableSnapshot(escolaId, 'turma_professores', [])
            counts.notas = await replaceTableSnapshot(escolaId, 'notas', [])
            await report('Sem turmas — notas em falta…')
            await report('Sem turmas — componentes em falta…')
        } else {
            // Prefer resilient paged selects — PostgREST truncates at ~1000 rows
            const alunoSelectFull = `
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
                            observacao_transicao,
                            motivo_retencao,
                            matricula_condicional,
                            ativo,
                            updated_at
                        `
            const [
                { data: disciplinas, error: discErr },
                alunosPaged,
                { data: tp, error: tpErr },
            ] = await Promise.all([
                fetchAllInChunks<Record<string, unknown>>(
                    turmaIds,
                    (chunk) =>
                        supabase.from('disciplinas').select('*').in('turma_id', chunk).order('id'),
                    { chunkSize: 40 },
                ),
                fetchAllInChunks<Record<string, unknown>>(
                    turmaIds,
                    (chunk) =>
                        supabase
                            .from('alunos')
                            .select(alunoSelectFull)
                            .in('turma_id', chunk)
                            .order('id'),
                    { chunkSize: 20 },
                ),
                fetchAllInChunks<Record<string, unknown>>(
                    turmaIds,
                    (chunk) =>
                        supabase.from('turma_professores').select('*').in('turma_id', chunk).order('id'),
                    { chunkSize: 40 },
                ),
            ])

            let alunos: Record<string, unknown>[] = alunosPaged.data
            let alunosErr = alunosPaged.error
            if (alunosErr) {
                console.warn('[offline] pull alunos (full):', alunosErr.message)
                const fallback = await fetchAllInChunks<Record<string, unknown>>(
                    turmaIds,
                    (chunk) =>
                        supabase
                            .from('alunos')
                            .select(
                                'id, nome_completo, numero_processo, turma_id, genero, ativo, frequencia_anual, tipo_exame, observacao_transicao, motivo_retencao, matricula_condicional, updated_at',
                            )
                            .in('turma_id', chunk)
                            .order('id'),
                    { chunkSize: 20 },
                )
                alunos = fallback.data
                alunosErr = fallback.error
            }

            if (discErr) throw discErr
            if (alunosErr) throw alunosErr
            if (tpErr) {
                console.warn('[offline] pull turma_professores:', tpErr.message)
            }

            // Reference data: server wins
            counts.disciplinas = await replaceTableSnapshot(
                escolaId,
                'disciplinas',
                toMirrorRows(disciplinas || []),
            )
            counts.turma_professores = await replaceTableSnapshot(
                escolaId,
                'turma_professores',
                toMirrorRows(tpErr ? [] : tp || []),
            )

            // Alunos: merge with conflict detection (frequencia / dados pedagógicos)
            const alunoMerge = await mergeCriticalTable({
                escolaId,
                table: 'alunos',
                remoteRows: toMirrorRows(alunos || []),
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

            // Notas: paginate + chunk by turma (PostgREST caps ~1000 rows/request)
            await report('A descarregar notas…')
            const notaSelect =
                'id, aluno_id, componente_id, turma_id, trimestre, valor, lancado_por, data_lancamento, updated_at'
            const { data: allNotaRows, error: notasErr } = await fetchAllInChunks<Record<string, unknown>>(
                turmaIds,
                (chunk) =>
                    supabase
                        .from('notas')
                        .select(notaSelect)
                        .in('turma_id', chunk)
                        .order('id'),
                { chunkSize: 20, pageSize: 1000 },
            )
            if (notasErr) throw notasErr
            const notaRows = allNotaRows.map((r) => ({
                id: notaMirrorId(r as { id?: string; aluno_id?: string; componente_id?: string; trimestre?: number }),
                data: r,
                updatedAt: typeof r.updated_at === 'string' ? r.updated_at : undefined,
            }))
            const notaMerge = await mergeCriticalTable({
                escolaId,
                table: 'notas',
                remoteRows: notaRows,
                compareFields: ['valor', 'lancado_por', 'trimestre'],
                pruneMissing: true, // full school snapshot — safe to prune after complete page drain
            })
            counts.notas = notaMerge.merged
            counts.notas_conflicts = notaMerge.conflicts
            console.info(`[offline] pull notas: ${notaRows.length} linhas para escola ${escolaId}`)

            // Componentes de avaliação via disciplinas da escola (chunked + paged)
            await report('A descarregar componentes de avaliação…')
            const disciplinaIds = asRows(disciplinas).map((d) => String(d.id)).filter(Boolean)
            if (disciplinaIds.length > 0) {
                const { data: componentes, error: compErr } = await fetchAllInChunks<Record<string, unknown>>(
                    disciplinaIds,
                    (chunk) =>
                        supabase
                            .from('componentes_avaliacao')
                            .select('*')
                            .in('disciplina_id', chunk)
                            .order('id'),
                    { chunkSize: 40, pageSize: 1000 },
                )
                if (!compErr) {
                    counts.componentes_avaliacao = await replaceTableSnapshot(
                        escolaId,
                        'componentes_avaliacao',
                        toMirrorRows(componentes),
                    )
                } else {
                    console.warn('[offline] pull componentes_avaliacao:', compErr.message)
                }
            } else {
                counts.componentes_avaliacao = await replaceTableSnapshot(
                    escolaId,
                    'componentes_avaliacao',
                    [],
                )
            }
        }

        // Staff / secretaria (consulta offline)
        await report('A descarregar funcionários…')
        {
            const [{ data: funcs, error: funcErr }, { data: secs, error: secErr }, { data: templates, error: tplErr }] =
                await Promise.all([
                    supabase
                        .from('funcionarios_escola')
                        .select('*')
                        .eq('escola_id', escolaId)
                        .order('nome_completo'),
                    supabase
                        .from('secretarios')
                        .select('*')
                        .eq('escola_id', escolaId)
                        .order('nome_completo'),
                    supabase
                        .from('disciplinas_template')
                        .select('*')
                        .eq('escola_id', escolaId)
                        .order('ordem', { ascending: true }),
                ])
            if (!funcErr) {
                counts.funcionarios_escola = await replaceTableSnapshot(
                    escolaId,
                    'funcionarios_escola',
                    toMirrorRows(asRows(funcs)),
                )
            } else {
                console.warn('[offline] pull funcionarios_escola:', funcErr.message)
            }
            if (!secErr) {
                counts.secretarios = await replaceTableSnapshot(
                    escolaId,
                    'secretarios',
                    toMirrorRows(asRows(secs)),
                )
            } else {
                console.warn('[offline] pull secretarios:', secErr.message)
            }
            if (!tplErr) {
                counts.disciplinas_template = await replaceTableSnapshot(
                    escolaId,
                    'disciplinas_template',
                    toMirrorRows(asRows(templates)),
                )
            }
        }

        // Matrículas + propinas (consulta / sync desk payments when GPO off)
        await report('A descarregar matrículas e propinas…')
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

        await options?.onProgress?.({
            step: stepTotal,
            total: stepTotal,
            label: 'Descarregamento concluído',
        })

        const stamp = new Date().toISOString()
        await setMeta(`${OFFLINE_META_KEYS.lastPullWatermark}:${escolaId}`, stamp)
        await setMeta(OFFLINE_META_KEYS.lastSyncAt, stamp)

        const conflictTotal = (counts.alunos_conflicts || 0) + (counts.notas_conflicts || 0)
        const processedTotal = Object.values(counts).reduce((a, b) => a + b, 0)
        await addSyncLog({
            at: stamp,
            direction: 'pull',
            status: conflictTotal > 0 ? 'partial' : 'ok',
            processed: processedTotal,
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
