-- ============================================
-- Trial: limites 2 alunos / 2 funcionários / 5 notas
-- + purge automático dos dados demo ao assinar
-- ============================================

-- Actualizar limites na activação do trial
CREATE OR REPLACE FUNCTION public.ativar_periodo_teste_escola(p_escola_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_escola RECORD;
    v_cfg JSONB;
    v_trial JSONB;
    v_inicio DATE := CURRENT_DATE;
    v_fim DATE := CURRENT_DATE + 4;
    v_licenca_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Não autenticado');
    END IF;

    IF p_escola_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Escola inválida');
    END IF;

    SELECT e.id, e.user_id, e.nome, e.configuracoes, e.bloqueado
    INTO v_escola
    FROM escolas e
    WHERE e.id = p_escola_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Escola não encontrada');
    END IF;

    IF v_escola.user_id IS DISTINCT FROM v_uid THEN
        IF NOT EXISTS (
            SELECT 1 FROM user_profiles up
            WHERE up.user_id = v_uid
              AND up.tipo_perfil = 'ESCOLA'
              AND up.escola_id = p_escola_id
              AND COALESCE(up.ativo, true) = true
        ) THEN
            RETURN jsonb_build_object('success', false, 'error', 'Sem permissão para activar o período de teste');
        END IF;
    END IF;

    v_cfg := COALESCE(v_escola.configuracoes, '{}'::jsonb);
    v_trial := COALESCE(v_cfg->'trial', '{}'::jsonb);

    IF COALESCE((v_cfg->>'trial_usado')::boolean, false)
       OR COALESCE((v_trial->>'usado')::boolean, false) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'O período de teste já foi utilizado nesta instituição'
        );
    END IF;

    IF instituicao_tem_licenca_valida('ESCOLA', p_escola_id) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'A instituição já possui uma licença activa'
        );
    END IF;

    UPDATE licencas
    SET estado = 'expirada', updated_at = NOW()
    WHERE tipo_instituicao = 'ESCOLA'
      AND instituicao_id = p_escola_id
      AND estado = 'ativa';

    INSERT INTO licencas (
        escola_id, tipo_instituicao, instituicao_id,
        plano, data_inicio, data_fim, estado, valor, criado_por
    ) VALUES (
        p_escola_id, 'ESCOLA', p_escola_id,
        'trimestral', v_inicio, v_fim, 'ativa', 1, v_uid
    )
    RETURNING id INTO v_licenca_id;

    v_trial := jsonb_build_object(
        'ativo', true,
        'usado', true,
        'iniciado_em', NOW(),
        'data_inicio', v_inicio,
        'data_fim', v_fim,
        'licenca_id', v_licenca_id,
        'seed_concluido', false,
        'dias', 5,
        'limites', jsonb_build_object(
            'extra_alunos', 2,
            'extra_professores', 1,
            'extra_funcionarios', 2,
            'alunos_com_notas', 5
        )
    );

    v_cfg := v_cfg || jsonb_build_object('trial_usado', true, 'trial', v_trial);

    UPDATE escolas
    SET
        configuracoes = v_cfg,
        bloqueado = false,
        bloqueado_motivo = NULL,
        bloqueado_em = NULL,
        updated_at = NOW()
    WHERE id = p_escola_id;

    RETURN jsonb_build_object(
        'success', true,
        'licenca_id', v_licenca_id,
        'data_inicio', v_inicio,
        'data_fim', v_fim,
        'dias', 5,
        'message', 'Período de teste activado por 5 dias'
    );
END;
$$;

-- Actualizar limites em escolas já em trial
UPDATE escolas
SET configuracoes = jsonb_set(
    jsonb_set(
        COALESCE(configuracoes, '{}'::jsonb),
        '{trial,limites}',
        jsonb_build_object(
            'extra_alunos', 2,
            'extra_professores', 1,
            'extra_funcionarios', 2,
            'alunos_com_notas', 5
        ),
        true
    ),
    '{trial,ativo}',
    COALESCE(configuracoes->'trial'->'ativo', 'true'::jsonb),
    true
)
WHERE COALESCE((configuracoes->>'trial_usado')::boolean, false) = true
  AND COALESCE((configuracoes->'trial'->>'ativo')::boolean, false) = true;

-- ============================================
-- Purge dados demo do período de teste
-- ============================================
CREATE OR REPLACE FUNCTION public.purgar_dados_periodo_teste_escola(p_escola_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cfg JSONB;
    v_trial JSONB;
    v_turma_ids UUID[];
    v_deleted_turmas INT := 0;
    v_deleted_alunos INT := 0;
    v_deleted_profs INT := 0;
    v_deleted_funcs INT := 0;
    v_deleted_notas INT := 0;
BEGIN
    IF p_escola_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Escola inválida');
    END IF;

    SELECT COALESCE(configuracoes, '{}'::jsonb) INTO v_cfg
    FROM escolas WHERE id = p_escola_id FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Escola não encontrada');
    END IF;

    v_trial := COALESCE(v_cfg->'trial', '{}'::jsonb);

    -- Sem trial usado → nada a limpar
    IF NOT COALESCE((v_cfg->>'trial_usado')::boolean, false)
       AND NOT COALESCE((v_trial->>'usado')::boolean, false) THEN
        RETURN jsonb_build_object('success', true, 'skipped', true, 'message', 'Sem período de teste');
    END IF;

    -- Já purgado
    IF COALESCE((v_trial->>'dados_purgados')::boolean, false) THEN
        RETURN jsonb_build_object('success', true, 'skipped', true, 'message', 'Dados de teste já foram eliminados');
    END IF;

    SELECT COALESCE(ARRAY_AGG(id), ARRAY[]::UUID[]) INTO v_turma_ids
    FROM turmas
    WHERE escola_id = p_escola_id
      AND codigo_turma ILIKE '%-TRIAL-%';

    IF cardinality(v_turma_ids) > 0 THEN
        DELETE FROM notas WHERE turma_id = ANY(v_turma_ids);
        GET DIAGNOSTICS v_deleted_notas = ROW_COUNT;

        DELETE FROM notas_finais WHERE turma_id = ANY(v_turma_ids);
        DELETE FROM turma_professores WHERE turma_id = ANY(v_turma_ids);

        DELETE FROM alunos WHERE turma_id = ANY(v_turma_ids);
        GET DIAGNOSTICS v_deleted_alunos = ROW_COUNT;

        DELETE FROM componentes_avaliacao
        WHERE disciplina_id IN (
            SELECT id FROM disciplinas WHERE turma_id = ANY(v_turma_ids)
        );
        DELETE FROM disciplinas WHERE turma_id = ANY(v_turma_ids);

        DELETE FROM turmas WHERE id = ANY(v_turma_ids);
        GET DIAGNOSTICS v_deleted_turmas = ROW_COUNT;
    END IF;

    DELETE FROM professores
    WHERE escola_id = p_escola_id
      AND (
          email ILIKE '%@trial.edugest.local'
          OR numero_agente ILIKE 'TRIAL-%'
      );
    GET DIAGNOSTICS v_deleted_profs = ROW_COUNT;

    DELETE FROM funcionarios_escola
    WHERE escola_id = p_escola_id
      AND (
          email ILIKE '%@trial.edugest.local'
          OR numero_funcionario ILIKE 'TRIAL-F%'
      );
    GET DIAGNOSTICS v_deleted_funcs = ROW_COUNT;

    v_trial := v_trial
        || jsonb_build_object(
            'ativo', false,
            'dados_purgados', true,
            'dados_purgados_em', NOW(),
            'purge', jsonb_build_object(
                'turmas', v_deleted_turmas,
                'alunos', v_deleted_alunos,
                'professores', v_deleted_profs,
                'funcionarios', v_deleted_funcs,
                'notas', v_deleted_notas
            )
        );

    v_cfg := v_cfg || jsonb_build_object('trial', v_trial);

    UPDATE escolas
    SET configuracoes = v_cfg, updated_at = NOW()
    WHERE id = p_escola_id;

    RETURN jsonb_build_object(
        'success', true,
        'turmas', v_deleted_turmas,
        'alunos', v_deleted_alunos,
        'professores', v_deleted_profs,
        'funcionarios', v_deleted_funcs,
        'notas', v_deleted_notas,
        'message', 'Dados do período de teste eliminados'
    );
END;
$$;

COMMENT ON FUNCTION public.purgar_dados_periodo_teste_escola(UUID) IS
    'Elimina turmas/alunos/professores/funcionários demo do período de teste após assinatura paga.';

GRANT EXECUTE ON FUNCTION public.purgar_dados_periodo_teste_escola(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.purgar_dados_periodo_teste_escola(UUID) TO service_role;

-- Trigger: qualquer licença paga activa (valor > 1) limpa o demo
CREATE OR REPLACE FUNCTION public.trg_purgar_dados_teste_apos_assinatura()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.tipo_instituicao = 'ESCOLA'
       AND NEW.estado = 'ativa'
       AND NEW.escola_id IS NOT NULL
       AND COALESCE(NEW.valor, 0) > 1 THEN
        PERFORM purgar_dados_periodo_teste_escola(NEW.escola_id);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_purgar_dados_teste_apos_assinatura ON licencas;
CREATE TRIGGER trigger_purgar_dados_teste_apos_assinatura
    AFTER INSERT OR UPDATE OF estado, valor
    ON licencas
    FOR EACH ROW
    EXECUTE FUNCTION trg_purgar_dados_teste_apos_assinatura();
