/**
 * Phase 3 — offline-aware school mutations.
 * Online: normal Supabase path + local mirror.
 * Offline: local mirror + outbox (synced later via aplicar_operacao_offline).
 */

import { supabase } from '../lib/supabaseClient'
import { getConnectivitySnapshot } from './connectivity'
import { enqueueOperation } from './outbox'
import { getEntity, putEntities } from './entityStore'
import { getSyncState, syncNow } from './syncEngine'
import { assertManualFinanceAllowed } from './financePolicy'
import type { MetodoPagamentoPropina, PagamentoPropina, RegistarPagamentoRequest } from '../types'

export type MutationResult = {
    offline: boolean
    operationId?: string
    message: string
}

async function requireSessionUserId(): Promise<string> {
    const { data: { session } } = await supabase.auth.getSession()
    if (session?.user?.id) return session.user.id
    const { data: { user } } = await supabase.auth.getUser()
    if (user?.id) return user.id
    throw new Error('Utilizador não autenticado')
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
 * Save grades: online upsert, or queue offline with local mirror.
 */
export async function saveNotasMutation(input: {
    escolaId: string
    rows: NotaUpsertRow[]
}): Promise<MutationResult> {
    const { escolaId, rows } = input
    if (!escolaId) throw new Error('escolaId em falta')
    if (!rows.length) throw new Error('Nenhuma nota para guardar')

    if (canReachServer()) {
        const { error } = await supabase.from('notas').upsert(rows, {
            onConflict: 'aluno_id,componente_id,trimestre',
            ignoreDuplicates: false,
        })
        if (error) throw error

        await putEntities(
            escolaId,
            'notas',
            rows.map((r) => ({
                id: `${r.aluno_id}_${r.componente_id}_${r.trimestre}`,
                data: r as unknown as Record<string, unknown>,
                updatedAt: r.data_lancamento,
            })),
        )

        return { offline: false, message: `${rows.length} nota(s) guardada(s) no servidor` }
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
        rows.map((r) => ({
            id: `${r.aluno_id}_${r.componente_id}_${r.trimestre}`,
            data: { ...r, _pending_sync: true },
            updatedAt: r.data_lancamento,
        })),
    )

    // Best-effort: if connectivity returns while UI is open, sync starts via monitor
    void getSyncState()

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
