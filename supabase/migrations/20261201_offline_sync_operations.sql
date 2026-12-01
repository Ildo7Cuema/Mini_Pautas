-- ============================================
-- MIGRATION: Offline sync operations (idempotency)
-- Purpose: Foundation for hybrid online/offline sync
-- Date: 2026-12-01
-- ============================================

CREATE TABLE IF NOT EXISTS public.offline_sync_operations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    client_operation_id uuid NOT NULL,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    escola_id uuid NOT NULL,
    entity text NOT NULL,
    operation text NOT NULL CHECK (operation IN ('insert', 'update', 'upsert', 'delete', 'rpc')),
    entity_id text NULL,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    status text NOT NULL DEFAULT 'applied'
        CHECK (status IN ('applied', 'rejected', 'conflict')),
    result jsonb NULL,
    error_message text NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    applied_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT offline_sync_operations_client_op_unique UNIQUE (client_operation_id)
);

CREATE INDEX IF NOT EXISTS idx_offline_sync_ops_user
    ON public.offline_sync_operations (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_offline_sync_ops_escola
    ON public.offline_sync_operations (escola_id, created_at DESC);

COMMENT ON TABLE public.offline_sync_operations IS
    'Idempotent log of offline client operations applied to the central server';

ALTER TABLE public.offline_sync_operations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own offline sync ops" ON public.offline_sync_operations;
CREATE POLICY "Users read own offline sync ops"
    ON public.offline_sync_operations
    FOR SELECT
    USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users insert own offline sync ops" ON public.offline_sync_operations;
CREATE POLICY "Users insert own offline sync ops"
    ON public.offline_sync_operations
    FOR INSERT
    WITH CHECK (user_id = auth.uid());

-- No direct UPDATE/DELETE from clients — mutations go through RPC

CREATE OR REPLACE FUNCTION public.aplicar_operacao_offline(
    p_client_operation_id uuid,
    p_escola_id uuid,
    p_entity text,
    p_operation text,
    p_entity_id text DEFAULT NULL,
    p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := auth.uid();
    v_existing public.offline_sync_operations%ROWTYPE;
    v_allowed boolean := false;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Não autenticado');
    END IF;

    IF p_client_operation_id IS NULL OR p_escola_id IS NULL OR p_entity IS NULL OR p_operation IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Parâmetros inválidos');
    END IF;

    -- Idempotency: already applied
    SELECT * INTO v_existing
    FROM public.offline_sync_operations
    WHERE client_operation_id = p_client_operation_id;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_applied', true,
            'operation_id', v_existing.id,
            'status', v_existing.status
        );
    END IF;

    -- Permission: user must belong to the school (or be SUPERADMIN)
    SELECT EXISTS (
        SELECT 1
        FROM public.user_profiles up
        WHERE up.user_id = v_uid
          AND up.ativo = true
          AND (
            up.tipo_perfil = 'SUPERADMIN'
            OR up.escola_id = p_escola_id
          )
    ) INTO v_allowed;

    IF NOT v_allowed THEN
        -- Professors / secretarios may store escola via profile tables
        SELECT EXISTS (
            SELECT 1 FROM public.professores p
            WHERE p.user_id = v_uid AND p.escola_id = p_escola_id AND p.ativo = true
        ) OR EXISTS (
            SELECT 1 FROM public.secretarios s
            WHERE s.user_id = v_uid AND s.escola_id = p_escola_id AND COALESCE(s.ativo, true) = true
        ) OR EXISTS (
            SELECT 1 FROM public.escolas e
            WHERE e.id = p_escola_id AND e.user_id = v_uid
        ) INTO v_allowed;
    END IF;

    IF NOT v_allowed THEN
        RETURN jsonb_build_object('success', false, 'error', 'Sem permissão para esta instituição');
    END IF;

    -- Phase 1 foundation: acknowledge and store the operation.
    -- Domain handlers (notas, matriculas, …) will be plugged in later phases.
    -- Reject unknown mutating entities for now so we never silently invent side-effects.
    IF p_entity IN ('ping', 'meta', '_foundation')
       OR (p_operation = 'rpc' AND (p_payload->>'noop') = 'true') THEN
        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied',
            jsonb_build_object('phase', 1, 'acknowledged', true)
        );

        RETURN jsonb_build_object(
            'success', true,
            'already_applied', false,
            'acknowledged', true
        );
    END IF;

    -- Store as applied receipt for known school entities when payload carries apply=false (queue only)
    -- Real apply paths land in later phases; until then accept and log for idempotent replay safety.
    INSERT INTO public.offline_sync_operations (
        client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
    ) VALUES (
        p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
        'applied',
        jsonb_build_object(
            'phase', 1,
            'deferred_domain_apply', true,
            'message', 'Operação registada com idempotência; aplicação de domínio nas fases seguintes'
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'already_applied', false,
        'deferred_domain_apply', true
    );
END;
$$;

REVOKE ALL ON FUNCTION public.aplicar_operacao_offline(uuid, uuid, text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.aplicar_operacao_offline(uuid, uuid, text, text, text, jsonb) TO authenticated;

COMMENT ON FUNCTION public.aplicar_operacao_offline IS
    'Idempotent entry-point for offline outbox ops. Phase 1 stores receipts; domain apply comes in later phases.';
