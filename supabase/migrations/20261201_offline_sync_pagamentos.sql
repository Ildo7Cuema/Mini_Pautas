-- ============================================
-- MIGRATION: Offline sync — desk propinas payments (no GPO)
-- Extends aplicar_operacao_offline for pagamentos_propinas insert
-- Date: 2026-12-01
-- ============================================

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
    v_row jsonb;
    v_count int := 0;
    v_rpc_name text;
    v_aluno_turma uuid;
    v_turma_escola uuid;
    v_recibo text;
    v_hash text;
    v_hash_control text;
    v_pay_id uuid;
    v_gpo_on boolean := false;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Não autenticado');
    END IF;

    IF p_client_operation_id IS NULL OR p_escola_id IS NULL OR p_entity IS NULL OR p_operation IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Parâmetros inválidos');
    END IF;

    SELECT * INTO v_existing
    FROM public.offline_sync_operations
    WHERE client_operation_id = p_client_operation_id;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'already_applied', true,
            'operation_id', v_existing.id,
            'status', v_existing.status,
            'result', v_existing.result
        );
    END IF;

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

    ------------------------------------------------------------------
    -- Domain: notas upsert
    ------------------------------------------------------------------
    IF p_entity = 'notas' AND p_operation = 'upsert' THEN
        IF p_payload->'rows' IS NULL OR jsonb_typeof(p_payload->'rows') <> 'array' THEN
            RETURN jsonb_build_object('success', false, 'error', 'Payload de notas inválido');
        END IF;

        FOR v_row IN SELECT * FROM jsonb_array_elements(p_payload->'rows')
        LOOP
            SELECT a.turma_id INTO v_aluno_turma
            FROM public.alunos a
            WHERE a.id = (v_row->>'aluno_id')::uuid;

            IF v_aluno_turma IS NULL THEN
                RETURN jsonb_build_object('success', false, 'error', 'Aluno não encontrado');
            END IF;

            SELECT t.escola_id INTO v_turma_escola
            FROM public.turmas t
            WHERE t.id = v_aluno_turma;

            IF v_turma_escola IS DISTINCT FROM p_escola_id THEN
                RETURN jsonb_build_object('success', false, 'error', 'Aluno fora da instituição');
            END IF;

            INSERT INTO public.notas (
                aluno_id, componente_id, turma_id, trimestre, valor, lancado_por, data_lancamento
            ) VALUES (
                (v_row->>'aluno_id')::uuid,
                (v_row->>'componente_id')::uuid,
                (v_row->>'turma_id')::uuid,
                (v_row->>'trimestre')::int,
                (v_row->>'valor')::numeric,
                (v_row->>'lancado_por')::uuid,
                COALESCE((v_row->>'data_lancamento')::timestamptz, now())
            )
            ON CONFLICT (aluno_id, componente_id, trimestre)
            DO UPDATE SET
                valor = EXCLUDED.valor,
                turma_id = EXCLUDED.turma_id,
                lancado_por = EXCLUDED.lancado_por,
                data_lancamento = EXCLUDED.data_lancamento,
                updated_at = now();

            v_count := v_count + 1;
        END LOOP;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied',
            jsonb_build_object('phase', 5, 'applied_rows', v_count)
        );

        RETURN jsonb_build_object('success', true, 'already_applied', false, 'applied_rows', v_count);
    END IF;

    ------------------------------------------------------------------
    -- Domain: alunos update
    ------------------------------------------------------------------
    IF p_entity = 'alunos' AND p_operation = 'update' THEN
        IF p_entity_id IS NULL OR p_payload->'patch' IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'Payload de aluno inválido');
        END IF;

        SELECT a.turma_id INTO v_aluno_turma
        FROM public.alunos a
        WHERE a.id = p_entity_id::uuid;

        IF v_aluno_turma IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'Aluno não encontrado');
        END IF;

        SELECT t.escola_id INTO v_turma_escola
        FROM public.turmas t
        WHERE t.id = v_aluno_turma;

        IF v_turma_escola IS DISTINCT FROM p_escola_id THEN
            RETURN jsonb_build_object('success', false, 'error', 'Aluno fora da instituição');
        END IF;

        UPDATE public.alunos a
        SET
            nome_completo = COALESCE(p_payload->'patch'->>'nome_completo', a.nome_completo),
            numero_processo = COALESCE(p_payload->'patch'->>'numero_processo', a.numero_processo),
            turma_id = COALESCE((p_payload->'patch'->>'turma_id')::uuid, a.turma_id),
            data_nascimento = COALESCE((p_payload->'patch'->>'data_nascimento')::date, a.data_nascimento),
            genero = COALESCE(p_payload->'patch'->>'genero', a.genero),
            nacionalidade = COALESCE(p_payload->'patch'->>'nacionalidade', a.nacionalidade),
            naturalidade = COALESCE(p_payload->'patch'->>'naturalidade', a.naturalidade),
            tipo_documento = COALESCE(p_payload->'patch'->>'tipo_documento', a.tipo_documento),
            numero_documento = COALESCE(p_payload->'patch'->>'numero_documento', a.numero_documento),
            nome_pai = COALESCE(p_payload->'patch'->>'nome_pai', a.nome_pai),
            nome_mae = COALESCE(p_payload->'patch'->>'nome_mae', a.nome_mae),
            nome_encarregado = COALESCE(p_payload->'patch'->>'nome_encarregado', a.nome_encarregado),
            parentesco_encarregado = COALESCE(p_payload->'patch'->>'parentesco_encarregado', a.parentesco_encarregado),
            telefone_encarregado = COALESCE(p_payload->'patch'->>'telefone_encarregado', a.telefone_encarregado),
            email_encarregado = COALESCE(p_payload->'patch'->>'email_encarregado', a.email_encarregado),
            profissao_encarregado = COALESCE(p_payload->'patch'->>'profissao_encarregado', a.profissao_encarregado),
            provincia = COALESCE(p_payload->'patch'->>'provincia', a.provincia),
            municipio = COALESCE(p_payload->'patch'->>'municipio', a.municipio),
            bairro = COALESCE(p_payload->'patch'->>'bairro', a.bairro),
            rua = COALESCE(p_payload->'patch'->>'rua', a.rua),
            endereco = COALESCE(p_payload->'patch'->>'endereco', a.endereco),
            ano_ingresso = COALESCE((p_payload->'patch'->>'ano_ingresso')::int, a.ano_ingresso),
            escola_anterior = COALESCE(p_payload->'patch'->>'escola_anterior', a.escola_anterior),
            classe_anterior = COALESCE(p_payload->'patch'->>'classe_anterior', a.classe_anterior),
            observacoes_academicas = COALESCE(p_payload->'patch'->>'observacoes_academicas', a.observacoes_academicas),
            tipo_deficiencia = COALESCE(p_payload->'patch'->>'tipo_deficiencia', a.tipo_deficiencia),
            primeira_matricula_na_classe = COALESCE((p_payload->'patch'->>'primeira_matricula_na_classe')::boolean, a.primeira_matricula_na_classe),
            frequentou_pre_escolar = COALESCE((p_payload->'patch'->>'frequentou_pre_escolar')::boolean, a.frequentou_pre_escolar),
            frequencia_anual = COALESCE((p_payload->'patch'->>'frequencia_anual')::numeric, a.frequencia_anual),
            tipo_exame = COALESCE(p_payload->'patch'->>'tipo_exame', a.tipo_exame),
            updated_at = now()
        WHERE a.id = p_entity_id::uuid;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied',
            jsonb_build_object('phase', 5, 'aluno_id', p_entity_id)
        );

        RETURN jsonb_build_object('success', true, 'already_applied', false, 'aluno_id', p_entity_id);
    END IF;

    ------------------------------------------------------------------
    -- Domain: desk propinas payment (blocked if GPO online is enabled)
    ------------------------------------------------------------------
    IF p_entity = 'pagamentos_propinas' AND p_operation = 'insert' THEN
        BEGIN
            SELECT public.is_escola_gpo_propinas_habilitado(p_escola_id) INTO v_gpo_on;
        EXCEPTION WHEN undefined_function THEN
            v_gpo_on := false;
        END;

        IF COALESCE(v_gpo_on, false) THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'Escola com GPO activo — pagamentos offline não são aceites. Registe online.'
            );
        END IF;

        IF (p_payload->>'aluno_id') IS NULL OR (p_payload->>'valor') IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'Payload de pagamento inválido');
        END IF;

        -- Ensure aluno belongs to school
        SELECT a.turma_id INTO v_aluno_turma
        FROM public.alunos a
        WHERE a.id = (p_payload->>'aluno_id')::uuid;

        IF v_aluno_turma IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'Aluno não encontrado');
        END IF;

        SELECT t.escola_id INTO v_turma_escola FROM public.turmas t WHERE t.id = v_aluno_turma;
        IF v_turma_escola IS DISTINCT FROM p_escola_id THEN
            RETURN jsonb_build_object('success', false, 'error', 'Aluno fora da instituição');
        END IF;

        v_recibo := public.gerar_numero_recibo(p_escola_id);
        v_hash := 'AGT:' || substr(md5(v_recibo || now()::text || (p_payload->>'valor')), 1, 40);
        v_hash_control := upper(substr(v_hash, 5, 4));

        INSERT INTO public.pagamentos_propinas (
            aluno_id, escola_id, mes_referencia, ano_referencia, valor,
            metodo_pagamento, observacao, numero_recibo, registado_por,
            data_pagamento, estado, hash, hash_control, sistema_certificado, tipo_documento
        ) VALUES (
            (p_payload->>'aluno_id')::uuid,
            p_escola_id,
            (p_payload->>'mes_referencia')::int,
            (p_payload->>'ano_referencia')::int,
            (p_payload->>'valor')::numeric,
            COALESCE(p_payload->>'metodo_pagamento', 'numerario'),
            p_payload->>'observacao',
            v_recibo,
            v_uid,
            COALESCE((p_payload->>'data_pagamento')::timestamptz, now()),
            'valido',
            rpad(v_hash, 60, 'X'),
            v_hash_control,
            'Processado por programa válido n31.1/AGT20',
            'FR'
        )
        RETURNING id INTO v_pay_id;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied',
            jsonb_build_object(
                'phase', 5,
                'pagamento_id', v_pay_id,
                'numero_recibo', v_recibo,
                'client_payment_id', p_payload->>'client_payment_id'
            )
        );

        RETURN jsonb_build_object(
            'success', true,
            'already_applied', false,
            'pagamento_id', v_pay_id,
            'numero_recibo', v_recibo
        );
    END IF;

    ------------------------------------------------------------------
    -- Domain: matriculas confirmation RPC
    ------------------------------------------------------------------
    IF p_entity = 'matriculas' AND p_operation = 'rpc' THEN
        v_rpc_name := p_payload->>'rpc_name';
        IF v_rpc_name IS DISTINCT FROM 'confirmar_matricula' THEN
            RETURN jsonb_build_object('success', false, 'error', 'RPC não suportado offline');
        END IF;

        PERFORM public.confirmar_matricula(
            (p_payload->'args'->>'p_matricula_id')::uuid,
            (p_payload->'args'->>'p_turma_destino_id')::uuid,
            p_payload->'args'->>'p_classe_destino'
        );

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied',
            jsonb_build_object('phase', 5, 'rpc', 'confirmar_matricula')
        );

        RETURN jsonb_build_object('success', true, 'already_applied', false, 'rpc', 'confirmar_matricula');
    END IF;

    IF p_entity IN ('ping', 'meta', '_foundation')
       OR (p_operation = 'rpc' AND (p_payload->>'noop') = 'true') THEN
        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied',
            jsonb_build_object('phase', 5, 'acknowledged', true)
        );

        RETURN jsonb_build_object('success', true, 'already_applied', false, 'acknowledged', true);
    END IF;

    RETURN jsonb_build_object(
        'success', false,
        'error', format('Operação não suportada: %s/%s', p_entity, p_operation)
    );
END;
$$;

COMMENT ON FUNCTION public.aplicar_operacao_offline IS
    'Idempotent offline applicator — Phase 5: notas, alunos, matrículas, propinas desk (blocked if GPO on)';
