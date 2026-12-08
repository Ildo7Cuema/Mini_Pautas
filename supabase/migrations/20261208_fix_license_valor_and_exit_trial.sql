-- ============================================
-- Fix: valor da licença + saída do modo de teste
-- ============================================
-- 1) criar_licenca_manual: resolve preço via resolver_preco_licenca (segmento/override)
-- 2) aprovar_pagamento_manual: garante valor correcto e limpa trial
-- 3) purgar + trigger: desactiva trial.ativo de forma fiável após assinatura paga
-- ============================================

CREATE OR REPLACE FUNCTION criar_licenca_manual(
    p_escola_id UUID,
    p_plano TEXT,
    p_valor NUMERIC DEFAULT NULL,
    p_motivo TEXT DEFAULT 'Licença criada manualmente pelo SUPERADMIN',
    p_tipo_instituicao TEXT DEFAULT 'ESCOLA',
    p_instituicao_id UUID DEFAULT NULL
)
RETURNS licencas AS $$
DECLARE
    v_valor NUMERIC;
    v_data_inicio DATE := CURRENT_DATE;
    v_data_fim DATE;
    v_licenca licencas%ROWTYPE;
    v_tipo TEXT := COALESCE(NULLIF(p_tipo_instituicao, ''), 'ESCOLA');
    v_inst UUID := COALESCE(p_instituicao_id, p_escola_id);
    v_escola UUID;
BEGIN
    IF NOT is_superadmin() THEN
        RAISE EXCEPTION 'Apenas SUPERADMIN pode criar licenças manualmente';
    END IF;

    IF v_tipo NOT IN ('ESCOLA', 'DIRECAO_MUNICIPAL', 'DIRECAO_PROVINCIAL') THEN
        RAISE EXCEPTION 'tipo_instituicao inválido';
    END IF;

    IF v_inst IS NULL THEN
        RAISE EXCEPTION 'instituicao_id é obrigatório';
    END IF;

    v_escola := CASE WHEN v_tipo = 'ESCOLA' THEN v_inst ELSE NULL END;

    IF p_valor IS NOT NULL AND p_valor > 0 THEN
        v_valor := p_valor;
    ELSE
        v_valor := resolver_preco_licenca(v_tipo, v_inst, p_plano);
        IF v_valor IS NULL OR v_valor <= 0 THEN
            v_valor := CASE p_plano
                WHEN 'trimestral' THEN 15000
                WHEN 'semestral' THEN 27000
                WHEN 'anual' THEN 48000
                ELSE NULL
            END;
        END IF;
    END IF;

    IF v_valor IS NULL OR v_valor <= 0 THEN
        RAISE EXCEPTION 'Não foi possível determinar o valor da licença para o plano %', p_plano;
    END IF;

    v_data_fim := calcular_data_fim_licenca(v_data_inicio, p_plano);

    UPDATE licencas
    SET estado = 'cancelada', updated_at = NOW()
    WHERE estado = 'ativa'
      AND (
          (tipo_instituicao = v_tipo AND instituicao_id = v_inst)
          OR (v_escola IS NOT NULL AND escola_id = v_escola)
      );

    INSERT INTO licencas (
        escola_id, tipo_instituicao, instituicao_id,
        plano, data_inicio, data_fim, estado, valor, data_ultimo_pagamento, criado_por
    ) VALUES (
        v_escola, v_tipo, v_inst,
        p_plano, v_data_inicio, v_data_fim, 'ativa', v_valor, NOW(), auth.uid()
    )
    RETURNING * INTO v_licenca;

    INSERT INTO transacoes_pagamento (
        escola_id, tipo_instituicao, instituicao_id,
        licenca_id, provider, valor, estado, descricao
    ) VALUES (
        v_escola, v_tipo, v_inst,
        v_licenca.id, 'manual', v_valor, 'sucesso', p_motivo
    );

    PERFORM desbloquear_instituicao(v_tipo, v_inst);

    IF v_tipo = 'ESCOLA' AND v_escola IS NOT NULL AND v_valor > 1 THEN
        PERFORM purgar_dados_periodo_teste_escola(v_escola);
    END IF;

    RETURN v_licenca;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION aprovar_pagamento_manual(
    p_transacao_id UUID,
    p_plano TEXT,
    p_motivo TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_transacao transacoes_pagamento%ROWTYPE;
    v_licenca licencas%ROWTYPE;
    v_data_inicio DATE := CURRENT_DATE;
    v_data_fim DATE;
    v_motivo TEXT;
    v_tipo TEXT;
    v_inst UUID;
    v_escola UUID;
    v_valor NUMERIC;
    v_plano_meta TEXT;
BEGIN
    IF NOT is_superadmin() THEN
        RAISE EXCEPTION 'Apenas SUPERADMIN pode aprovar pagamentos';
    END IF;

    SELECT * INTO v_transacao
    FROM transacoes_pagamento
    WHERE id = p_transacao_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transação não encontrada';
    END IF;

    IF v_transacao.estado <> 'pendente' THEN
        RAISE EXCEPTION 'Transação não está pendente';
    END IF;

    v_tipo := COALESCE(v_transacao.tipo_instituicao, 'ESCOLA');
    v_inst := COALESCE(v_transacao.instituicao_id, v_transacao.escola_id);
    v_escola := CASE WHEN v_tipo = 'ESCOLA' THEN v_inst ELSE NULL END;

    v_plano_meta := NULLIF(TRIM(COALESCE(v_transacao.metadata->>'plano', '')), '');

    -- Preferir valor da transação quando o plano aprovado coincide; senão resolver preço do plano
    IF COALESCE(v_transacao.valor, 0) > 0
       AND (v_plano_meta IS NULL OR v_plano_meta = p_plano) THEN
        v_valor := v_transacao.valor;
    ELSE
        v_valor := resolver_preco_licenca(v_tipo, v_inst, p_plano);
        IF v_valor IS NULL OR v_valor <= 0 THEN
            v_valor := COALESCE(NULLIF(v_transacao.valor, 0), CASE p_plano
                WHEN 'trimestral' THEN 15000
                WHEN 'semestral' THEN 27000
                WHEN 'anual' THEN 48000
                ELSE NULL
            END);
        END IF;
    END IF;

    IF v_valor IS NULL OR v_valor <= 0 THEN
        RAISE EXCEPTION 'Não foi possível determinar o valor da licença para o plano %', p_plano;
    END IF;

    v_motivo := COALESCE(
        NULLIF(TRIM(p_motivo), ''),
        format('Pagamento confirmado - Ref: %s', COALESCE(v_transacao.metadata->>'reference', v_transacao.id::text))
    );

    v_data_fim := calcular_data_fim_licenca(v_data_inicio, p_plano);

    UPDATE licencas
    SET estado = 'cancelada', updated_at = NOW()
    WHERE estado = 'ativa'
      AND (
          (tipo_instituicao = v_tipo AND instituicao_id = v_inst)
          OR (v_escola IS NOT NULL AND escola_id = v_escola)
      );

    INSERT INTO licencas (
        escola_id, tipo_instituicao, instituicao_id,
        plano, data_inicio, data_fim, estado, valor,
        data_ultimo_pagamento, criado_por
    ) VALUES (
        v_escola, v_tipo, v_inst,
        p_plano, v_data_inicio, v_data_fim, 'ativa',
        v_valor, NOW(), auth.uid()
    )
    RETURNING * INTO v_licenca;

    UPDATE transacoes_pagamento
    SET
        estado = 'sucesso',
        licenca_id = v_licenca.id,
        tipo_instituicao = v_tipo,
        instituicao_id = v_inst,
        escola_id = v_escola,
        valor = v_valor,
        descricao = v_motivo,
        updated_at = NOW(),
        metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
            'aprovado_em', NOW(),
            'plano_aprovado', p_plano,
            'valor_aprovado', v_valor,
            'pagamento_confirmado', true
        )
    WHERE id = p_transacao_id;

    PERFORM desbloquear_instituicao(v_tipo, v_inst);

    IF v_tipo = 'ESCOLA' AND v_escola IS NOT NULL AND v_valor > 1 THEN
        PERFORM purgar_dados_periodo_teste_escola(v_escola);
    END IF;

    INSERT INTO historico_licencas (
        licenca_id, escola_id, tipo_instituicao, instituicao_id,
        estado_anterior, estado_novo, motivo, alterado_por
    ) VALUES (
        v_licenca.id, v_escola, v_tipo, v_inst,
        'pendente', 'ativa', v_motivo, auth.uid()
    );

    RETURN jsonb_build_object(
        'success', true,
        'licenca', to_jsonb(v_licenca)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Garantir que trial.ativo=false mesmo se os dados demo já tinham sido purgados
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

    IF NOT COALESCE((v_cfg->>'trial_usado')::boolean, false)
       AND NOT COALESCE((v_trial->>'usado')::boolean, false) THEN
        RETURN jsonb_build_object('success', true, 'skipped', true, 'message', 'Sem período de teste');
    END IF;

    -- Já purgado: garantir que o modo teste fica desligado
    IF COALESCE((v_trial->>'dados_purgados')::boolean, false) THEN
        IF COALESCE((v_trial->>'ativo')::boolean, false) THEN
            v_trial := v_trial || jsonb_build_object('ativo', false);
            v_cfg := v_cfg || jsonb_build_object('trial', v_trial);
            UPDATE escolas
            SET configuracoes = v_cfg, updated_at = NOW()
            WHERE id = p_escola_id;
        END IF;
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

CREATE OR REPLACE FUNCTION public.trg_purgar_dados_teste_apos_assinatura()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_escola_id UUID;
BEGIN
    IF NEW.estado = 'ativa'
       AND COALESCE(NEW.valor, 0) > 1 THEN
        v_escola_id := COALESCE(
            NEW.escola_id,
            CASE
                WHEN COALESCE(NEW.tipo_instituicao, 'ESCOLA') = 'ESCOLA'
                THEN NEW.instituicao_id
                ELSE NULL
            END
        );
        IF v_escola_id IS NOT NULL
           AND COALESCE(NEW.tipo_instituicao, 'ESCOLA') = 'ESCOLA' THEN
            PERFORM purgar_dados_periodo_teste_escola(v_escola_id);
        END IF;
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

-- Corrigir escolas que já têm licença paga mas trial.ativo ainda true
UPDATE escolas e
SET configuracoes = jsonb_set(
        COALESCE(e.configuracoes, '{}'::jsonb),
        '{trial,ativo}',
        'false'::jsonb,
        true
    ),
    updated_at = NOW()
WHERE COALESCE((e.configuracoes->'trial'->>'ativo')::boolean, false) = true
  AND EXISTS (
      SELECT 1
      FROM licencas l
      WHERE l.estado = 'ativa'
        AND COALESCE(l.valor, 0) > 1
        AND l.data_fim >= CURRENT_DATE
        AND (
            l.escola_id = e.id
            OR (COALESCE(l.tipo_instituicao, 'ESCOLA') = 'ESCOLA' AND l.instituicao_id = e.id)
        )
  );

COMMENT ON FUNCTION criar_licenca_manual(UUID, TEXT, NUMERIC, TEXT, TEXT, UUID) IS
    'Cria licença manual com valor resolvido (override/segmento) e encerra modo teste se aplicável';
COMMENT ON FUNCTION aprovar_pagamento_manual(UUID, TEXT, TEXT) IS
    'Aprova pagamento manual com valor correcto do plano e encerra modo teste da escola';
