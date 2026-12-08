-- Impedir que criar_licenca_manual grave valor simbólico de teste (<= 1)
-- como se fosse assinatura paga.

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

    IF p_valor IS NOT NULL AND p_valor > 1 THEN
        v_valor := p_valor;
    ELSE
        v_valor := resolver_preco_licenca(v_tipo, v_inst, p_plano);
        IF v_valor IS NULL OR v_valor <= 1 THEN
            v_valor := CASE p_plano
                WHEN 'trimestral' THEN 15000
                WHEN 'semestral' THEN 27000
                WHEN 'anual' THEN 48000
                ELSE NULL
            END;
        END IF;
    END IF;

    IF v_valor IS NULL OR v_valor <= 1 THEN
        RAISE EXCEPTION 'Valor da licença paga inválido (deve ser > 1). Valor simbólico 1 é reservado ao modo de teste.';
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
