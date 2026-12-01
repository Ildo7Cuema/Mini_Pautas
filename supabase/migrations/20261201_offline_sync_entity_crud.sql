-- ============================================
-- MIGRATION: Offline sync — generic school entity CRUD
-- Extends aplicar_operacao_offline for alunos/turmas/professores/…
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
    v_id uuid;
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
            'status', v_existing.status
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
    -- Domain: notas upsert (unchanged)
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
            jsonb_build_object('phase', 4, 'applied_rows', v_count)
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
            ativo = COALESCE((p_payload->'patch'->>'ativo')::boolean, a.ativo),
            updated_at = now()
        WHERE a.id = p_entity_id::uuid;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied',
            jsonb_build_object('phase', 4, 'aluno_id', p_entity_id)
        );

        RETURN jsonb_build_object('success', true, 'already_applied', false, 'aluno_id', p_entity_id);
    END IF;

    ------------------------------------------------------------------
    -- Domain: alunos insert
    ------------------------------------------------------------------
    IF p_entity = 'alunos' AND p_operation = 'insert' THEN
        v_row := COALESCE(p_payload->'row', p_payload);
        IF v_row IS NULL OR v_row->>'turma_id' IS NULL OR v_row->>'nome_completo' IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'Payload de inserção de aluno inválido');
        END IF;

        SELECT t.escola_id INTO v_turma_escola
        FROM public.turmas t
        WHERE t.id = (v_row->>'turma_id')::uuid;

        IF v_turma_escola IS DISTINCT FROM p_escola_id THEN
            RETURN jsonb_build_object('success', false, 'error', 'Turma fora da instituição');
        END IF;

        v_id := COALESCE((v_row->>'id')::uuid, gen_random_uuid());

        INSERT INTO public.alunos (
            id, turma_id, nome_completo, numero_processo, data_nascimento, genero,
            nacionalidade, naturalidade, tipo_documento, numero_documento,
            nome_pai, nome_mae, nome_encarregado, parentesco_encarregado,
            telefone_encarregado, email_encarregado, profissao_encarregado,
            provincia, municipio, bairro, rua, endereco,
            ano_ingresso, escola_anterior, classe_anterior, observacoes_academicas,
            tipo_deficiencia, primeira_matricula_na_classe, frequentou_pre_escolar,
            frequencia_anual, tipo_exame, ativo
        ) VALUES (
            v_id,
            (v_row->>'turma_id')::uuid,
            v_row->>'nome_completo',
            v_row->>'numero_processo',
            NULLIF(v_row->>'data_nascimento', '')::date,
            v_row->>'genero',
            v_row->>'nacionalidade',
            v_row->>'naturalidade',
            v_row->>'tipo_documento',
            v_row->>'numero_documento',
            v_row->>'nome_pai',
            v_row->>'nome_mae',
            v_row->>'nome_encarregado',
            v_row->>'parentesco_encarregado',
            v_row->>'telefone_encarregado',
            v_row->>'email_encarregado',
            v_row->>'profissao_encarregado',
            v_row->>'provincia',
            v_row->>'municipio',
            v_row->>'bairro',
            v_row->>'rua',
            v_row->>'endereco',
            NULLIF(v_row->>'ano_ingresso', '')::int,
            v_row->>'escola_anterior',
            v_row->>'classe_anterior',
            v_row->>'observacoes_academicas',
            v_row->>'tipo_deficiencia',
            COALESCE((v_row->>'primeira_matricula_na_classe')::boolean, true),
            COALESCE((v_row->>'frequentou_pre_escolar')::boolean, false),
            NULLIF(v_row->>'frequencia_anual', '')::numeric,
            v_row->>'tipo_exame',
            COALESCE((v_row->>'ativo')::boolean, true)
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, v_id::text, p_payload,
            'applied',
            jsonb_build_object('phase', 4, 'aluno_id', v_id)
        );

        RETURN jsonb_build_object('success', true, 'already_applied', false, 'aluno_id', v_id);
    END IF;

    ------------------------------------------------------------------
    -- Domain: alunos delete → soft (ativo=false)
    ------------------------------------------------------------------
    IF p_entity = 'alunos' AND p_operation = 'delete' THEN
        IF p_entity_id IS NULL THEN
            RETURN jsonb_build_object('success', false, 'error', 'entity_id em falta');
        END IF;

        SELECT a.turma_id INTO v_aluno_turma
        FROM public.alunos a WHERE a.id = p_entity_id::uuid;

        SELECT t.escola_id INTO v_turma_escola
        FROM public.turmas t WHERE t.id = v_aluno_turma;

        IF v_turma_escola IS DISTINCT FROM p_escola_id THEN
            RETURN jsonb_build_object('success', false, 'error', 'Aluno fora da instituição');
        END IF;

        UPDATE public.alunos SET ativo = false, updated_at = now()
        WHERE id = p_entity_id::uuid;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied',
            jsonb_build_object('phase', 4, 'soft_deleted', true)
        );

        RETURN jsonb_build_object('success', true, 'already_applied', false, 'soft_deleted', true);
    END IF;

    ------------------------------------------------------------------
    -- Domain: turmas insert / update / delete(soft via ativo if column exists)
    ------------------------------------------------------------------
    IF p_entity = 'turmas' AND p_operation = 'insert' THEN
        v_row := COALESCE(p_payload->'row', p_payload);
        IF (v_row->>'escola_id') IS DISTINCT FROM p_escola_id::text THEN
            RETURN jsonb_build_object('success', false, 'error', 'escola_id inválido');
        END IF;
        v_id := COALESCE((v_row->>'id')::uuid, gen_random_uuid());
        INSERT INTO public.turmas (
            id, escola_id, nome, codigo_turma, ano_lectivo, nivel_ensino, capacidade
        ) VALUES (
            v_id,
            p_escola_id,
            v_row->>'nome',
            v_row->>'codigo_turma',
            v_row->>'ano_lectivo',
            v_row->>'nivel_ensino',
            NULLIF(v_row->>'capacidade', '')::int
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, v_id::text, p_payload,
            'applied', jsonb_build_object('phase', 4, 'turma_id', v_id)
        );
        RETURN jsonb_build_object('success', true, 'already_applied', false, 'turma_id', v_id);
    END IF;

    IF p_entity = 'turmas' AND p_operation = 'update' THEN
        UPDATE public.turmas t
        SET
            nome = COALESCE(p_payload->'patch'->>'nome', t.nome),
            codigo_turma = COALESCE(p_payload->'patch'->>'codigo_turma', t.codigo_turma),
            ano_lectivo = COALESCE(p_payload->'patch'->>'ano_lectivo', t.ano_lectivo),
            nivel_ensino = COALESCE(p_payload->'patch'->>'nivel_ensino', t.nivel_ensino),
            capacidade = COALESCE(NULLIF(p_payload->'patch'->>'capacidade', '')::int, t.capacidade)
        WHERE t.id = p_entity_id::uuid AND t.escola_id = p_escola_id;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied', jsonb_build_object('phase', 4, 'turma_id', p_entity_id)
        );
        RETURN jsonb_build_object('success', true, 'already_applied', false, 'turma_id', p_entity_id);
    END IF;

    IF p_entity = 'turmas' AND p_operation = 'delete' THEN
        -- Prefer soft behaviour: refuse hard delete offline if alunos exist
        IF EXISTS (SELECT 1 FROM public.alunos a WHERE a.turma_id = p_entity_id::uuid AND COALESCE(a.ativo, true)) THEN
            RETURN jsonb_build_object('success', false, 'error', 'Turma com alunos activos — remova/mova os alunos primeiro');
        END IF;
        DELETE FROM public.turmas WHERE id = p_entity_id::uuid AND escola_id = p_escola_id;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied', jsonb_build_object('phase', 4, 'deleted', true)
        );
        RETURN jsonb_build_object('success', true, 'already_applied', false, 'deleted', true);
    END IF;

    ------------------------------------------------------------------
    -- Domain: professores insert/update/delete(soft)
    ------------------------------------------------------------------
    IF p_entity = 'professores' AND p_operation = 'insert' THEN
        v_row := COALESCE(p_payload->'row', p_payload);
        IF (v_row->>'escola_id') IS DISTINCT FROM p_escola_id::text THEN
            RETURN jsonb_build_object('success', false, 'error', 'escola_id inválido');
        END IF;
        v_id := COALESCE((v_row->>'id')::uuid, gen_random_uuid());
        INSERT INTO public.professores (
            id, escola_id, nome_completo, email, telefone, especialidade, ativo
        ) VALUES (
            v_id,
            p_escola_id,
            v_row->>'nome_completo',
            v_row->>'email',
            v_row->>'telefone',
            v_row->>'especialidade',
            COALESCE((v_row->>'ativo')::boolean, true)
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, v_id::text, p_payload,
            'applied', jsonb_build_object('phase', 4, 'professor_id', v_id)
        );
        RETURN jsonb_build_object('success', true, 'already_applied', false, 'professor_id', v_id);
    END IF;

    IF p_entity = 'professores' AND p_operation = 'update' THEN
        UPDATE public.professores p
        SET
            nome_completo = COALESCE(p_payload->'patch'->>'nome_completo', p.nome_completo),
            email = COALESCE(p_payload->'patch'->>'email', p.email),
            telefone = COALESCE(p_payload->'patch'->>'telefone', p.telefone),
            especialidade = COALESCE(p_payload->'patch'->>'especialidade', p.especialidade),
            ativo = COALESCE((p_payload->'patch'->>'ativo')::boolean, p.ativo)
        WHERE p.id = p_entity_id::uuid AND p.escola_id = p_escola_id;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied', jsonb_build_object('phase', 4, 'professor_id', p_entity_id)
        );
        RETURN jsonb_build_object('success', true, 'already_applied', false, 'professor_id', p_entity_id);
    END IF;

    IF p_entity = 'professores' AND p_operation = 'delete' THEN
        UPDATE public.professores SET ativo = false
        WHERE id = p_entity_id::uuid AND escola_id = p_escola_id;

        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied', jsonb_build_object('phase', 4, 'soft_deleted', true)
        );
        RETURN jsonb_build_object('success', true, 'already_applied', false, 'soft_deleted', true);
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
            jsonb_build_object('phase', 4, 'rpc', 'confirmar_matricula')
        );

        RETURN jsonb_build_object('success', true, 'already_applied', false, 'rpc', 'confirmar_matricula');
    END IF;

    ------------------------------------------------------------------
    -- Foundation no-ops
    ------------------------------------------------------------------
    IF p_entity IN ('ping', 'meta', '_foundation')
       OR (p_operation = 'rpc' AND (p_payload->>'noop') = 'true') THEN
        INSERT INTO public.offline_sync_operations (
            client_operation_id, user_id, escola_id, entity, operation, entity_id, payload, status, result
        ) VALUES (
            p_client_operation_id, v_uid, p_escola_id, p_entity, p_operation, p_entity_id, p_payload,
            'applied',
            jsonb_build_object('phase', 4, 'acknowledged', true)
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
    'Idempotent offline outbox applicator — Phase 4: notas, alunos CRUD, turmas CRUD, professores CRUD, confirmar_matricula';
