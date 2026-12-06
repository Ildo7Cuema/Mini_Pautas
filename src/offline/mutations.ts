/**
 * Phase 3 — offline-aware school mutations.
 * Online: normal Supabase path + local mirror.
 * Offline: local mirror + outbox (synced later via aplicar_operacao_offline).
 */

import { supabase } from '../lib/supabaseClient'
import { getConnectivitySnapshot, isNetworkError, refreshConnectivity } from './connectivity'
import { enqueueOperation } from './outbox'
import { getEntity, putEntities } from './entityStore'
import { offlineDb } from './db'
import { refreshSyncState, syncNow } from './syncEngine'
import { assertManualFinanceAllowed } from './financePolicy'
import { isOfflineCrudTable, type OfflineCrudTable } from './offlinePolicy'
import { notaMirrorId } from './conflicts'
import { assertTrialAllowance } from '../utils/trialMode'
import type { MetodoPagamentoPropina, PagamentoPropina, RegistarPagamentoRequest } from '../types'

export type MutationResult = {
    offline: boolean
    operationId?: string
    message: string
}

async function requireSessionUserId(): Promise<string> {
    const { data: { session } } = await supabase.auth.getSession()
    if (session?.user?.id) return session.user.id
    try {
        const { data: { user } } = await supabase.auth.getUser()
        if (user?.id) return user.id
    } catch {
        // getUser may fail offline — session above is preferred
    }
    throw new Error('Utilizador não autenticado (sessão necessária para guardar offline)')
}

function canReachServer(): boolean {
    const probe = getConnectivitySnapshot()
    return probe.browserOnline && probe.serverReachable
}

export type NotaUpsertRow = {
    aluno_id: string
    componente_id: string
    turma_id: string
    trimestre: number
    valor: number
    lancado_por: string
    data_lancamento: string
}

/**
 * Prefer existing mirror id (server UUID from pull) so offline edits update the same row.
 */
async function resolveNotaMirrorIds(
    escolaId: string,
    rows: NotaUpsertRow[],
): Promise<Array<{ row: NotaUpsertRow; id: string }>> {
    const locals = await offlineDb.entities.where('[escolaId+table]').equals([escolaId, 'notas']).toArray()
    return rows.map((row) => {
        const match = locals.find((local) => {
            const d = local.data || {}
            return (
                String(d.aluno_id || '') === String(row.aluno_id) &&
                String(d.componente_id || '') === String(row.componente_id) &&
                Number(d.trimestre) === Number(row.trimestre)
            )
        })
        return { row, id: match?.id || notaMirrorId(row) }
    })
}

/**
 * Save grades: online upsert, or queue offline with local mirror.
 * Network failures while "online" fall back to the outbox (never lose the lançamento).
 */
export async function saveNotasMutation(input: {
    escolaId: string
    rows: NotaUpsertRow[]
}): Promise<MutationResult> {
    const { escolaId, rows } = input
    if (!escolaId) throw new Error('escolaId em falta')
    if (!rows.length) throw new Error('Nenhuma nota para guardar')

    await assertTrialAllowance({
        escolaId,
        kind: 'nota',
        incomingAlunoIds: rows.map((r) => r.aluno_id),
    })

    await refreshConnectivity()

    const resolved = await resolveNotaMirrorIds(escolaId, rows)
    const mirrorRows = resolved.map(({ row, id }) => ({
        id,
        data: row as unknown as Record<string, unknown>,
        updatedAt: row.data_lancamento,
    }))

    if (canReachServer()) {
        try {
            const { error } = await supabase.from('notas').upsert(rows, {
                onConflict: 'aluno_id,componente_id,trimestre',
                ignoreDuplicates: false,
            })
            if (error) {
                if (!isNetworkError(error)) throw error
                // fall through to offline queue
            } else {
                await putEntities(escolaId, 'notas', mirrorRows)
                return { offline: false, message: `${rows.length} nota(s) guardada(s) no servidor` }
            }
        } catch (err) {
            if (!isNetworkError(err)) throw err
            // fall through to offline queue
        }
    }

    const userId = await requireSessionUserId()
    const op = await enqueueOperation({
        userId,
        escolaId,
        entity: 'notas',
        operation: 'upsert',
        payload: { rows },
    })

    await putEntities(
        escolaId,
        'notas',
        resolved.map(({ row, id }) => ({
            id,
            data: { ...row, _pending_sync: true },
            updatedAt: row.data_lancamento,
            syncStatus: 'pending' as const,
        })),
    )

    await refreshSyncState()

    return {
        offline: true,
        operationId: op.id,
        message:
            'Notas guardadas neste dispositivo. Serão sincronizadas automaticamente quando houver Internet.',
    }
}

/**
 * Update aluno (includes frequencia_anual and other pedagogical fields).
 */
export async function updateAlunoMutation(input: {
    escolaId: string
    alunoId: string
    patch: Record<string, unknown>
}): Promise<MutationResult> {
    const { escolaId, alunoId, patch } = input
    if (!escolaId || !alunoId) throw new Error('Parâmetros em falta')

    if (canReachServer()) {
        const { error } = await supabase.from('alunos').update(patch).eq('id', alunoId)
        if (error) throw error

        const existing = (await getEntity<Record<string, unknown>>('alunos', alunoId)) || { id: alunoId }
        await putEntities(escolaId, 'alunos', [
            {
                id: alunoId,
                data: { ...existing, ...patch, id: alunoId },
            },
        ])

        return { offline: false, message: 'Aluno actualizado no servidor' }
    }

    const userId = await requireSessionUserId()
    const op = await enqueueOperation({
        userId,
        escolaId,
        entity: 'alunos',
        operation: 'update',
        entityId: alunoId,
        payload: { patch },
    })

    const existing = (await getEntity<Record<string, unknown>>('alunos', alunoId)) || { id: alunoId }
    await putEntities(escolaId, 'alunos', [
        {
            id: alunoId,
            data: { ...existing, ...patch, id: alunoId, _pending_sync: true },
        },
    ])

    return {
        offline: true,
        operationId: op.id,
        message:
            'Alterações guardadas neste dispositivo. Serão sincronizadas automaticamente quando houver Internet.',
    }
}

/**
 * Confirm enrollment via RPC — online immediate, offline queued.
 */
export async function confirmarMatriculaMutation(input: {
    escolaId: string
    matriculaId: string
    turmaDestinoId: string
    classeDestino?: string | null
}): Promise<MutationResult> {
    const { escolaId, matriculaId, turmaDestinoId, classeDestino } = input
    if (!escolaId || !matriculaId || !turmaDestinoId) throw new Error('Parâmetros em falta')

    if (canReachServer()) {
        const { error } = await supabase.rpc('confirmar_matricula', {
            p_matricula_id: matriculaId,
            p_turma_destino_id: turmaDestinoId,
            p_classe_destino: classeDestino ?? null,
        })
        if (error) throw error
        void syncNow({ escolaId, reason: 'auto' })
        return { offline: false, message: 'Matrícula confirmada no servidor' }
    }

    const userId = await requireSessionUserId()
    const op = await enqueueOperation({
        userId,
        escolaId,
        entity: 'matriculas',
        operation: 'rpc',
        entityId: matriculaId,
        payload: {
            rpc_name: 'confirmar_matricula',
            args: {
                p_matricula_id: matriculaId,
                p_turma_destino_id: turmaDestinoId,
                p_classe_destino: classeDestino ?? null,
            },
        },
    })

    return {
        offline: true,
        operationId: op.id,
        message:
            'Confirmação de matrícula guardada neste dispositivo. Será enviada ao servidor quando houver Internet.',
    }
}

/**
 * Manual tuition payment (desk).
 * Online-only when GPO is configured for the school; otherwise queueable offline.
 */
export async function registarPagamentoMutation(
    request: RegistarPagamentoRequest,
): Promise<{ offline: boolean; pagamento: PagamentoPropina; message: string }> {
    const mode = await assertManualFinanceAllowed(request.escola_id)

    if (mode === 'online') {
        // Caller still uses existing online path for full AGT/recibo behaviour
        throw new Error('ONLINE_PATH')
    }

    const userId = await requireSessionUserId()
    const localId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `pay_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`

    const dataPagamento = new Date().toISOString()
    const provisionalRecibo = `OFF-${Date.now().toString().slice(-8)}`

    // Local validation against mirrored config / payments when possible
    const configs = await (await import('./entityStore')).listEntities<{
        id: string
        valor_mensalidade?: number
        ano_lectivo?: string | number
        ativo?: boolean
    }>(request.escola_id, 'propinas_config')
    const config = configs.find(
        (c) => String(c.ano_lectivo) === String(request.ano_referencia) && c.ativo !== false,
    )
    const valorMensal = config?.valor_mensalidade || 0
    const existing = (
        await (await import('./entityStore')).listEntities<PagamentoPropina>(
            request.escola_id,
            'pagamentos_propinas',
        )
    ).filter(
        (p) =>
            p.aluno_id === request.aluno_id &&
            Number(p.mes_referencia) === Number(request.mes_referencia) &&
            Number(p.ano_referencia) === Number(request.ano_referencia) &&
            p.estado === 'valido',
    )
    const totalPago = existing.reduce((sum, p) => sum + Number(p.valor || 0), 0)
    if (valorMensal > 0 && totalPago >= valorMensal) {
        throw new Error('A mensalidade deste mês já se encontra totalmente liquidada.')
    }
    if (valorMensal > 0 && totalPago + request.valor > valorMensal) {
        throw new Error(
            `O valor excede o montante em dívida. Valor restante: ${(valorMensal - totalPago).toFixed(2)} AOA`,
        )
    }

    const pagamento: PagamentoPropina = {
        id: localId,
        aluno_id: request.aluno_id,
        escola_id: request.escola_id,
        mes_referencia: request.mes_referencia,
        ano_referencia: request.ano_referencia,
        valor: request.valor,
        metodo_pagamento: request.metodo_pagamento as MetodoPagamentoPropina,
        observacao: request.observacao,
        numero_recibo: provisionalRecibo,
        registado_por: userId,
        data_pagamento: dataPagamento,
        created_at: dataPagamento,
        updated_at: dataPagamento,
        estado: 'valido',
        hash: 'OFFLINE-PENDING',
        hash_control: 'OFFL',
        sistema_certificado: 'Pendente de sincronização',
        tipo_documento: 'FR',
    }

    const op = await enqueueOperation({
        id: localId,
        userId,
        escolaId: request.escola_id,
        entity: 'pagamentos_propinas',
        operation: 'insert',
        entityId: localId,
        payload: {
            client_payment_id: localId,
            aluno_id: request.aluno_id,
            escola_id: request.escola_id,
            mes_referencia: request.mes_referencia,
            ano_referencia: request.ano_referencia,
            valor: request.valor,
            metodo_pagamento: request.metodo_pagamento,
            observacao: request.observacao || null,
            data_pagamento: dataPagamento,
        },
    })

    await putEntities(request.escola_id, 'pagamentos_propinas', [
        {
            id: localId,
            data: { ...pagamento, _pending_sync: true } as unknown as Record<string, unknown>,
            syncStatus: 'pending',
        },
    ])

    void getSyncState()

    void op

    return {
        offline: true,
        pagamento,
        message:
            'Pagamento guardado neste dispositivo. O recibo definitivo (AGT) será emitido na sincronização.',
    }
}

function newClientId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID()
    }
    return `ent_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Generic school-domain CRUD: online write + mirror, or local mirror + outbox.
 * Supported tables: see OFFLINE_CRUD_TABLES in offlinePolicy.
 */
export async function mutateEntity(input: {
    escolaId: string
    table: OfflineCrudTable | string
    operation: 'insert' | 'update' | 'delete'
    /** Required for update/delete; for insert generated if omitted */
    entityId?: string
    /** Full row for insert, or fields for update */
    data?: Record<string, unknown>
    /** Prefer calling this when online for table-specific validation */
    onlineWrite?: () => Promise<{ id?: string } | void>
}): Promise<MutationResult & { entityId: string }> {
    const { escolaId, table, operation, data } = input
    if (!escolaId) throw new Error('escolaId em falta')
    if (!isOfflineCrudTable(table)) {
        throw new Error(`Tabela não suportada offline: ${table}`)
    }

    if (operation === 'insert') {
        if (table === 'alunos') {
            await assertTrialAllowance({ escolaId, kind: 'aluno' })
        } else if (table === 'professores') {
            await assertTrialAllowance({ escolaId, kind: 'professor' })
        } else if (table === 'funcionarios_escola' || table === 'secretarios') {
            await assertTrialAllowance({ escolaId, kind: 'funcionario' })
        }
    }

    await refreshConnectivity()
    const entityId = input.entityId || (operation === 'insert' ? newClientId() : '')
    if (!entityId) throw new Error('entityId em falta')

    if (canReachServer()) {
        try {
            if (input.onlineWrite) {
                const result = await input.onlineWrite()
                const id = (result && 'id' in result && result.id) || entityId
                if (operation === 'delete') {
                    await offlineDb.entities.delete(`${table}:${id}`)
                } else if (data) {
                    const existing =
                        (await getEntity<Record<string, unknown>>(table, String(id))) || {}
                    await putEntities(escolaId, table, [
                        {
                            id: String(id),
                            data: { ...existing, ...data, id: String(id) },
                        },
                    ])
                }
                return {
                    offline: false,
                    entityId: String(id),
                    message: 'Alteração guardada no servidor',
                }
            }

            if (operation === 'insert') {
                const row = { ...data, id: entityId }
                const { error } = await supabase.from(table).insert(row)
                if (error) throw error
                await putEntities(escolaId, table, [{ id: entityId, data: row as Record<string, unknown> }])
            } else if (operation === 'update') {
                const { error } = await supabase.from(table).update(data || {}).eq('id', entityId)
                if (error) throw error
                const existing = (await getEntity<Record<string, unknown>>(table, entityId)) || {}
                await putEntities(escolaId, table, [
                    { id: entityId, data: { ...existing, ...(data || {}), id: entityId } },
                ])
            } else {
                const { error } = await supabase.from(table).delete().eq('id', entityId)
                if (error) throw error
                await offlineDb.entities.delete(`${table}:${entityId}`)
            }
            return { offline: false, entityId, message: 'Alteração guardada no servidor' }
        } catch (err) {
            if (!isNetworkError(err)) throw err
            // fall through to offline queue
        }
    }

    const userId = await requireSessionUserId()
    const op = await enqueueOperation({
        userId,
        escolaId,
        entity: table,
        operation,
        entityId,
        payload:
            operation === 'insert'
                ? { row: { ...(data || {}), id: entityId } }
                : operation === 'update'
                  ? { patch: data || {} }
                  : { soft: true },
    })

    if (operation === 'delete') {
        const existing = (await getEntity<Record<string, unknown>>(table, entityId)) || { id: entityId }
        // Soft-hide locally until sync confirms hard delete / soft flag
        await putEntities(escolaId, table, [
            {
                id: entityId,
                data: { ...existing, id: entityId, ativo: false, _pending_sync: true, _deleted: true },
                syncStatus: 'pending',
            },
        ])
    } else {
        const existing = (await getEntity<Record<string, unknown>>(table, entityId)) || {}
        await putEntities(escolaId, table, [
            {
                id: entityId,
                data: {
                    ...existing,
                    ...(data || {}),
                    id: entityId,
                    _pending_sync: true,
                },
                syncStatus: 'pending',
            },
        ])
    }

    await refreshSyncState()

    return {
        offline: true,
        operationId: op.id,
        entityId,
        message:
            'Alteração guardada neste dispositivo. Será sincronizada automaticamente quando houver Internet.',
    }
}
