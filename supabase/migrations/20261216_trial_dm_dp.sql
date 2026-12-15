-- ============================================
-- Período de teste (5 dias) para DM / DP
-- Mesmas regras das escolas: uma vez, nunca após pagamento real (valor > 1).
-- Sem seed de dados demo — só acesso temporal com licença simbólica.
-- ============================================

ALTER TABLE direcoes_municipais
    ADD COLUMN IF NOT EXISTS configuracoes JSONB DEFAULT '{}'::jsonb;

ALTER TABLE direcoes_provinciais
    ADD COLUMN IF NOT EXISTS configuracoes JSONB DEFAULT '{}'::jsonb;

COMMENT ON COLUMN direcoes_municipais.configuracoes IS
    'Configurações da DM (inclui trial / trial_usado)';
COMMENT ON COLUMN direcoes_provinciais.configuracoes IS
    'Configurações da DP (inclui trial / trial_usado)';

CREATE OR REPLACE FUNCTION public.instituicao_teve_licenca_paga(
    p_tipo TEXT,
    p_instituicao_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_instituicao_id IS NULL OR p_tipo IS NULL THEN
        RETURN false;
    END IF;

    IF p_tipo = 'ESCOLA' THEN
        RETURN EXISTS (
            SELECT 1 FROM licencas l
            WHERE COALESCE(l.valor, 0) > 1
              AND (
                  l.escola_id = p_instituicao_id
                  OR (
                      COALESCE(l.tipo_instituicao, 'ESCOLA') = 'ESCOLA'
                      AND l.instituicao_id = p_instituicao_id
                  )
              )
        );
    END IF;

    RETURN EXISTS (
        SELECT 1 FROM licencas l
        WHERE COALESCE(l.valor, 0) > 1
          AND l.tipo_instituicao = p_tipo
          AND l.instituicao_id = p_instituicao_id
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.instituicao_pode_activar_periodo_teste(
    p_tipo TEXT,
    p_instituicao_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cfg JSONB;
BEGIN
    IF p_instituicao_id IS NULL OR p_tipo IS NULL THEN
        RETURN false;
    END IF;

    IF p_tipo NOT IN ('ESCOLA', 'DIRECAO_MUNICIPAL', 'DIRECAO_PROVINCIAL') THEN
        RETURN false;
    END IF;

    IF p_tipo = 'ESCOLA' THEN
        SELECT COALESCE(configuracoes, '{}'::jsonb) INTO v_cfg
        FROM escolas WHERE id = p_instituicao_id;
    ELSIF p_tipo = 'DIRECAO_MUNICIPAL' THEN
        SELECT COALESCE(configuracoes, '{}'::jsonb) INTO v_cfg
        FROM direcoes_municipais WHERE id = p_instituicao_id;
    ELSE
        SELECT COALESCE(configuracoes, '{}'::jsonb) INTO v_cfg
        FROM direcoes_provinciais WHERE id = p_instituicao_id;
    END IF;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    IF COALESCE((v_cfg->>'trial_usado')::boolean, false) THEN
        RETURN false;
    END IF;

    IF COALESCE(((v_cfg->'trial')->>'usado')::boolean, false) THEN
        RETURN false;
    END IF;

    IF instituicao_teve_licenca_paga(p_tipo, p_instituicao_id) THEN
        RETURN false;
    END IF;

    IF instituicao_tem_licenca_valida(p_tipo, p_instituicao_id) THEN
        RETURN false;
    END IF;

    RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.ativar_periodo_teste_instituicao(
    p_tipo TEXT,
    p_instituicao_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_cfg JSONB;
    v_trial JSONB;
    v_inicio DATE := CURRENT_DATE;
    v_fim DATE := CURRENT_DATE + 4;
    v_licenca_id UUID;
    v_user_id UUID;
    v_ok BOOLEAN := false;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Não autenticado');
    END IF;

    IF p_instituicao_id IS NULL OR p_tipo IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Instituição inválida');
    END IF;

    IF p_tipo NOT IN ('ESCOLA', 'DIRECAO_MUNICIPAL', 'DIRECAO_PROVINCIAL') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Tipo de instituição inválido');
    END IF;

    IF p_tipo = 'ESCOLA' THEN
        SELECT user_id, COALESCE(configuracoes, '{}'::jsonb)
        INTO v_user_id, v_cfg
        FROM escolas WHERE id = p_instituicao_id FOR UPDATE;

        IF NOT FOUND THEN
            RETURN jsonb_build_object('success', false, 'error', 'Escola não encontrada');
        END IF;

        v_ok := (v_user_id IS NOT DISTINCT FROM v_uid) OR EXISTS (
            SELECT 1 FROM user_profiles up
            WHERE up.user_id = v_uid
              AND up.tipo_perfil = 'ESCOLA'
              AND up.escola_id = p_instituicao_id
              AND COALESCE(up.ativo, true) = true
        );
    ELSIF p_tipo = 'DIRECAO_MUNICIPAL' THEN
        SELECT user_id, COALESCE(configuracoes, '{}'::jsonb)
        INTO v_user_id, v_cfg
        FROM direcoes_municipais WHERE id = p_instituicao_id FOR UPDATE;

        IF NOT FOUND THEN
            RETURN jsonb_build_object('success', false, 'error', 'Direção Municipal não encontrada');
        END IF;

        v_ok := (v_user_id IS NOT DISTINCT FROM v_uid) OR EXISTS (
            SELECT 1 FROM user_profiles up
            WHERE up.user_id = v_uid
              AND up.tipo_perfil IN ('DIRECAO_MUNICIPAL', 'SUPERADMIN')
              AND COALESCE(up.ativo, true) = true
        );
    ELSE
        SELECT user_id, COALESCE(configuracoes, '{}'::jsonb)
        INTO v_user_id, v_cfg
        FROM direcoes_provinciais WHERE id = p_instituicao_id FOR UPDATE;

        IF NOT FOUND THEN
            RETURN jsonb_build_object('success', false, 'error', 'Direção Provincial não encontrada');
        END IF;

        v_ok := (v_user_id IS NOT DISTINCT FROM v_uid) OR EXISTS (
            SELECT 1 FROM user_profiles up
            WHERE up.user_id = v_uid
              AND up.tipo_perfil IN ('DIRECAO_PROVINCIAL', 'SUPERADMIN')
              AND COALESCE(up.ativo, true) = true
        );
    END IF;

    IF NOT v_ok THEN
        RETURN jsonb_build_object('success', false, 'error', 'Sem permissão para activar o período de teste');
    END IF;

    v_trial := COALESCE(v_cfg->'trial', '{}'::jsonb);

    IF COALESCE((v_cfg->>'trial_usado')::boolean, false)
       OR COALESCE((v_trial->>'usado')::boolean, false) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'O período de teste já foi utilizado nesta instituição'
        );
    END IF;

    IF instituicao_teve_licenca_paga(p_tipo, p_instituicao_id) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'O período de teste não está disponível após um pagamento. Renove a assinatura.'
        );
    END IF;

    IF instituicao_tem_licenca_valida(p_tipo, p_instituicao_id) THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'A instituição já possui uma licença activa'
        );
    END IF;

    UPDATE licencas
    SET estado = 'expirada', updated_at = NOW()
    WHERE tipo_instituicao = p_tipo
      AND instituicao_id = p_instituicao_id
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
        CASE WHEN p_tipo = 'ESCOLA' THEN p_instituicao_id ELSE NULL END,
        p_tipo,
        p_instituicao_id,
        'trimestral',
        v_inicio,
        v_fim,
        'ativa',
        1,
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
        'seed_concluido', p_tipo <> 'ESCOLA',
        'dias', 5,
        'limites', CASE
            WHEN p_tipo = 'ESCOLA' THEN jsonb_build_object(
                'extra_alunos', 2,
                'extra_professores', 1,
                'extra_funcionarios', 2,
                'alunos_com_notas', 5
            )
            ELSE jsonb_build_object()
        END
    );

    v_cfg := v_cfg || jsonb_build_object('trial_usado', true, 'trial', v_trial);

    IF p_tipo = 'ESCOLA' THEN
        UPDATE escolas
        SET configuracoes = v_cfg, updated_at = NOW()
        WHERE id = p_instituicao_id;
    ELSIF p_tipo = 'DIRECAO_MUNICIPAL' THEN
        UPDATE direcoes_municipais
        SET configuracoes = v_cfg, updated_at = NOW()
        WHERE id = p_instituicao_id;
    ELSE
        UPDATE direcoes_provinciais
        SET configuracoes = v_cfg, updated_at = NOW()
        WHERE id = p_instituicao_id;
    END IF;

    PERFORM desbloquear_instituicao(p_tipo, p_instituicao_id);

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

-- Manter wrappers de escola apontando para a lógica genérica
CREATE OR REPLACE FUNCTION public.escola_pode_activar_periodo_teste(p_escola_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN instituicao_pode_activar_periodo_teste('ESCOLA', p_escola_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.ativar_periodo_teste_escola(p_escola_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN ativar_periodo_teste_instituicao('ESCOLA', p_escola_id);
END;
$$;

-- Marcar trial_usado em qualquer tipo após pagamento real
CREATE OR REPLACE FUNCTION public.trg_marcar_trial_usado_apos_pagamento()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tipo TEXT;
    v_id UUID;
    v_cfg JSONB;
BEGIN
    IF NEW.estado = 'ativa' AND COALESCE(NEW.valor, 0) > 1 THEN
        v_tipo := COALESCE(NEW.tipo_instituicao, 'ESCOLA');
        v_id := COALESCE(
            NEW.instituicao_id,
            CASE WHEN v_tipo = 'ESCOLA' THEN NEW.escola_id ELSE NULL END
        );

        IF v_id IS NULL THEN
            RETURN NEW;
        END IF;

        IF v_tipo = 'ESCOLA' THEN
            SELECT COALESCE(configuracoes, '{}'::jsonb) INTO v_cfg FROM escolas WHERE id = v_id;
            IF FOUND AND NOT COALESCE((v_cfg->>'trial_usado')::boolean, false) THEN
                UPDATE escolas
                SET configuracoes = v_cfg || jsonb_build_object('trial_usado', true),
                    updated_at = NOW()
                WHERE id = v_id;
            END IF;
        ELSIF v_tipo = 'DIRECAO_MUNICIPAL' THEN
            SELECT COALESCE(configuracoes, '{}'::jsonb) INTO v_cfg FROM direcoes_municipais WHERE id = v_id;
            IF FOUND AND NOT COALESCE((v_cfg->>'trial_usado')::boolean, false) THEN
                UPDATE direcoes_municipais
                SET configuracoes = v_cfg || jsonb_build_object('trial_usado', true),
                    updated_at = NOW()
                WHERE id = v_id;
            END IF;
        ELSIF v_tipo = 'DIRECAO_PROVINCIAL' THEN
            SELECT COALESCE(configuracoes, '{}'::jsonb) INTO v_cfg FROM direcoes_provinciais WHERE id = v_id;
            IF FOUND AND NOT COALESCE((v_cfg->>'trial_usado')::boolean, false) THEN
                UPDATE direcoes_provinciais
                SET configuracoes = v_cfg || jsonb_build_object('trial_usado', true),
                    updated_at = NOW()
                WHERE id = v_id;
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_marcar_trial_usado_apos_pagamento ON licencas;
CREATE TRIGGER trigger_marcar_trial_usado_apos_pagamento
    AFTER INSERT OR UPDATE OF estado, valor
    ON licencas
    FOR EACH ROW
    EXECUTE FUNCTION trg_marcar_trial_usado_apos_pagamento();

-- Backfill trial_usado para DM/DP que já pagaram
UPDATE direcoes_municipais d
SET
    configuracoes = COALESCE(d.configuracoes, '{}'::jsonb)
        || jsonb_build_object('trial_usado', true),
    updated_at = NOW()
WHERE COALESCE((d.configuracoes->>'trial_usado')::boolean, false) = false
  AND instituicao_teve_licenca_paga('DIRECAO_MUNICIPAL', d.id);

UPDATE direcoes_provinciais d
SET
    configuracoes = COALESCE(d.configuracoes, '{}'::jsonb)
        || jsonb_build_object('trial_usado', true),
    updated_at = NOW()
WHERE COALESCE((d.configuracoes->>'trial_usado')::boolean, false) = false
  AND instituicao_teve_licenca_paga('DIRECAO_PROVINCIAL', d.id);

GRANT EXECUTE ON FUNCTION public.instituicao_teve_licenca_paga(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.instituicao_pode_activar_periodo_teste(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ativar_periodo_teste_instituicao(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.escola_pode_activar_periodo_teste(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ativar_periodo_teste_escola(UUID) TO authenticated;
