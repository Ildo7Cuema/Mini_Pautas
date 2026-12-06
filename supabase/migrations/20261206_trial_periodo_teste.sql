-- ============================================
-- Período de teste (5 dias) para escolas novas
-- ============================================
-- Activa licença trial + marca configuracoes.trial / trial_usado.
-- Dados demo (turmas/alunos/professores) são semeados no cliente após a RPC.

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
    -- 5 dias de calendário inclusivos (hoje … hoje+4)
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

    -- Apenas o administrador da escola (ou perfil ESCOLA ligado)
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

    -- Expirar licenças activas residuais (defesa) antes de criar a trial
    UPDATE licencas
    SET estado = 'expirada', updated_at = NOW()
    WHERE tipo_instituicao = 'ESCOLA'
      AND instituicao_id = p_escola_id
      AND estado = 'ativa';

    INSERT INTO licencas (
        escola_id,
        tipo_instituicao,
        instituicao_id,
        plano,
        data_inicio,
        data_fim,
        estado,
        valor,
        criado_por
    ) VALUES (
        p_escola_id,
        'ESCOLA',
        p_escola_id,
        'trimestral',
        v_inicio,
        v_fim,
        'ativa',
        1, -- check_valor_positivo exige > 0; trial é simbólico
        v_uid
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
            'extra_alunos', 1,
            'extra_professores', 1,
            'extra_funcionarios', 1,
            'alunos_com_notas', 5
        )
    );

    v_cfg := v_cfg
        || jsonb_build_object(
            'trial_usado', true,
            'trial', v_trial
        );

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

COMMENT ON FUNCTION public.ativar_periodo_teste_escola(UUID) IS
    'Activa licença de teste de 5 dias para a escola do administrador autenticado (uma vez).';

GRANT EXECUTE ON FUNCTION public.ativar_periodo_teste_escola(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.escola_pode_activar_periodo_teste(p_escola_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cfg JSONB;
BEGIN
    IF p_escola_id IS NULL THEN
        RETURN false;
    END IF;

    SELECT COALESCE(configuracoes, '{}'::jsonb) INTO v_cfg
    FROM escolas WHERE id = p_escola_id;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    IF COALESCE((v_cfg->>'trial_usado')::boolean, false) THEN
        RETURN false;
    END IF;

    IF COALESCE(((v_cfg->'trial')->>'usado')::boolean, false) THEN
        RETURN false;
    END IF;

    IF instituicao_tem_licenca_valida('ESCOLA', p_escola_id) THEN
        RETURN false;
    END IF;

    RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.escola_pode_activar_periodo_teste(UUID) TO authenticated;
