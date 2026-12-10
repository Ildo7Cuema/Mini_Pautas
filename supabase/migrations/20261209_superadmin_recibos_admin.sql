-- Superadmin: listar e eliminar facturas-recibo de assinaturas (licenças)
-- Fonte: transacoes_pagamento (pagamentos de plano EduGest pelas instituições)

DROP POLICY IF EXISTS "SUPERADMIN can delete transacoes" ON transacoes_pagamento;
CREATE POLICY "SUPERADMIN can delete transacoes"
    ON transacoes_pagamento FOR DELETE
    USING (is_superadmin());

CREATE OR REPLACE FUNCTION listar_recibos_assinatura_admin(
    p_estado TEXT DEFAULT 'sucesso',
    p_tipo_instituicao TEXT DEFAULT NULL,
    p_search TEXT DEFAULT NULL,
    p_limit INTEGER DEFAULT 100
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_result JSONB;
    v_search TEXT;
BEGIN
    BEGIN
        PERFORM assert_is_superadmin();
    EXCEPTION
        WHEN undefined_function THEN
            IF NOT COALESCE(is_superadmin(), false) THEN
                RAISE EXCEPTION 'Acesso negado: apenas SUPERADMIN';
            END IF;
        WHEN OTHERS THEN
            IF SQLERRM ILIKE 'Acesso negado%' OR SQLERRM ILIKE '%SUPERADMIN%' THEN
                RAISE;
            END IF;
            IF NOT COALESCE(is_superadmin(), false) THEN
                RAISE EXCEPTION 'Acesso negado: apenas SUPERADMIN';
            END IF;
    END;

    IF p_estado IS NOT NULL AND p_estado NOT IN (
        'sucesso', 'pendente', 'processando', 'falha', 'cancelado', 'reembolsado', 'todos'
    ) THEN
        RAISE EXCEPTION 'Estado inválido.';
    END IF;

    v_search := NULLIF(trim(COALESCE(p_search, '')), '');

    SELECT COALESCE(jsonb_agg(row_data ORDER BY sort_at DESC), '[]'::jsonb)
    INTO v_result
    FROM (
        SELECT
            jsonb_build_object(
                'id', t.id,
                'licenca_id', t.licenca_id,
                'escola_id', t.escola_id,
                'tipo_instituicao', t.tipo_instituicao,
                'instituicao_id', t.instituicao_id,
                'provider', t.provider,
                'provider_transaction_id', t.provider_transaction_id,
                'valor', t.valor,
                'estado', t.estado,
                'metodo_pagamento', t.metodo_pagamento,
                'moeda', t.moeda,
                'descricao', t.descricao,
                'metadata', t.metadata,
                'created_at', t.created_at,
                'updated_at', t.updated_at,
                'instituicao_nome', COALESCE(e.nome, dm.nome, dp.nome),
                'instituicao_codigo', e.codigo_escola,
                'plano', COALESCE(
                    t.metadata->>'plano',
                    l.plano,
                    t.metadata->'agt_fr'->>'plano'
                ),
                'numero_documento', COALESCE(
                    t.metadata->'agt_fr'->>'numero_documento',
                    t.metadata->>'reference',
                    t.provider_transaction_id
                ),
                'numero_recibo', t.metadata->'agt_fr'->>'numero_recibo',
                'agt_fr', t.metadata->'agt_fr',
                'escolas', CASE
                    WHEN e.id IS NULL THEN NULL
                    ELSE jsonb_build_object(
                        'id', e.id,
                        'nome', e.nome,
                        'codigo_escola', e.codigo_escola,
                        'endereco', e.endereco,
                        'telefone', e.telefone,
                        'email', e.email,
                        'municipio', e.municipio,
                        'provincia', e.provincia,
                        'configuracoes', e.configuracoes
                    )
                END,
                'licencas', CASE
                    WHEN l.id IS NULL THEN NULL
                    ELSE jsonb_build_object(
                        'id', l.id,
                        'plano', l.plano,
                        'estado', l.estado,
                        'data_inicio', l.data_inicio,
                        'data_fim', l.data_fim
                    )
                END
            ) AS row_data,
            t.created_at AS sort_at
        FROM transacoes_pagamento t
        LEFT JOIN licencas l ON l.id = t.licenca_id
        LEFT JOIN escolas e ON (
            (t.tipo_instituicao = 'ESCOLA' AND e.id = t.instituicao_id)
            OR (t.tipo_instituicao IS NULL AND e.id = t.escola_id)
            OR (t.tipo_instituicao IS NULL AND e.id = t.instituicao_id)
        )
        LEFT JOIN direcoes_municipais dm ON t.tipo_instituicao = 'DIRECAO_MUNICIPAL' AND dm.id = t.instituicao_id
        LEFT JOIN direcoes_provinciais dp ON t.tipo_instituicao = 'DIRECAO_PROVINCIAL' AND dp.id = t.instituicao_id
        WHERE (p_estado IS NULL OR p_estado = 'todos' OR t.estado = p_estado)
          AND (p_tipo_instituicao IS NULL OR t.tipo_instituicao = p_tipo_instituicao)
          AND (
              v_search IS NULL
              OR COALESCE(e.nome, dm.nome, dp.nome, '') ILIKE '%' || v_search || '%'
              OR COALESCE(e.codigo_escola, '') ILIKE '%' || v_search || '%'
              OR COALESCE(t.metadata->'agt_fr'->>'numero_documento', '') ILIKE '%' || v_search || '%'
              OR COALESCE(t.metadata->'agt_fr'->>'numero_recibo', '') ILIKE '%' || v_search || '%'
              OR COALESCE(t.metadata->>'reference', '') ILIKE '%' || v_search || '%'
              OR COALESCE(t.provider_transaction_id, '') ILIKE '%' || v_search || '%'
              OR COALESCE(t.descricao, '') ILIKE '%' || v_search || '%'
          )
        ORDER BY t.created_at DESC
        LIMIT GREATEST(COALESCE(p_limit, 100), 1)
    ) sub;

    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION superadmin_eliminar_recibo_assinatura(
    p_id UUID,
    p_motivo TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row transacoes_pagamento%ROWTYPE;
    v_motivo TEXT;
    v_snapshot JSONB;
    v_escola_id UUID;
BEGIN
    BEGIN
        PERFORM assert_is_superadmin();
    EXCEPTION
        WHEN undefined_function THEN
            IF NOT COALESCE(is_superadmin(), false) THEN
                RAISE EXCEPTION 'Acesso negado: apenas SUPERADMIN';
            END IF;
        WHEN OTHERS THEN
            IF SQLERRM ILIKE 'Acesso negado%' OR SQLERRM ILIKE '%SUPERADMIN%' THEN
                RAISE;
            END IF;
            IF NOT COALESCE(is_superadmin(), false) THEN
                RAISE EXCEPTION 'Acesso negado: apenas SUPERADMIN';
            END IF;
    END;

    v_motivo := trim(COALESCE(p_motivo, ''));
    IF length(v_motivo) < 5 THEN
        RAISE EXCEPTION 'É obrigatório indicar um motivo válido (mínimo 5 caracteres).';
    END IF;

    SELECT * INTO v_row FROM transacoes_pagamento WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transação / recibo de assinatura não encontrado.';
    END IF;

    v_snapshot := to_jsonb(v_row);
    v_escola_id := COALESCE(v_row.escola_id, CASE WHEN v_row.tipo_instituicao = 'ESCOLA' THEN v_row.instituicao_id ELSE NULL END);

    DELETE FROM transacoes_pagamento WHERE id = p_id;

    BEGIN
        PERFORM log_superadmin_action(
            'DELETE_RECIBO_ASSINATURA',
            v_escola_id,
            jsonb_build_object(
                'transacao_id', p_id,
                'valor', v_snapshot->'valor',
                'estado_anterior', v_snapshot->>'estado',
                'numero_documento', COALESCE(
                    v_snapshot->'metadata'->'agt_fr'->>'numero_documento',
                    v_snapshot->'metadata'->>'reference'
                ),
                'motivo', v_motivo,
                'snapshot', v_snapshot
            )
        );
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN jsonb_build_object(
        'success', true,
        'id', p_id,
        'deleted', true
    );
END;
$$;

GRANT EXECUTE ON FUNCTION listar_recibos_assinatura_admin(TEXT, TEXT, TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION superadmin_eliminar_recibo_assinatura(UUID, TEXT) TO authenticated;

COMMENT ON FUNCTION listar_recibos_assinatura_admin IS
    'Lista facturas-recibo / pagamentos de assinatura para SUPERADMIN';
COMMENT ON FUNCTION superadmin_eliminar_recibo_assinatura IS
    'Elimina transação de pagamento de assinatura (SUPERADMIN)';
