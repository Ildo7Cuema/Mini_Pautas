-- ============================================
-- MIGRATION: GPO Plataforma — licenças multi-instituição
-- Purpose: Generalizar licenças/transações para ESCOLA, DM e DP;
--          secrets GPO plataforma; RPCs de activação/desbloqueio.
-- Date: 2026-11-30
-- ============================================

-- ============================================
-- 1. COLUMNS: licencas / transacoes / historico
-- ============================================

ALTER TABLE licencas
    ADD COLUMN IF NOT EXISTS tipo_instituicao TEXT,
    ADD COLUMN IF NOT EXISTS instituicao_id UUID;

ALTER TABLE transacoes_pagamento
    ADD COLUMN IF NOT EXISTS tipo_instituicao TEXT,
    ADD COLUMN IF NOT EXISTS instituicao_id UUID;

ALTER TABLE historico_licencas
    ADD COLUMN IF NOT EXISTS tipo_instituicao TEXT,
    ADD COLUMN IF NOT EXISTS instituicao_id UUID;

UPDATE licencas
SET tipo_instituicao = 'ESCOLA',
    instituicao_id = escola_id
WHERE tipo_instituicao IS NULL OR instituicao_id IS NULL;

UPDATE transacoes_pagamento
SET tipo_instituicao = 'ESCOLA',
    instituicao_id = escola_id
WHERE tipo_instituicao IS NULL OR instituicao_id IS NULL;

UPDATE historico_licencas
SET tipo_instituicao = 'ESCOLA',
    instituicao_id = escola_id
WHERE tipo_instituicao IS NULL OR instituicao_id IS NULL;

ALTER TABLE licencas
    ALTER COLUMN tipo_instituicao SET DEFAULT 'ESCOLA',
    ALTER COLUMN tipo_instituicao SET NOT NULL,
    ALTER COLUMN instituicao_id SET NOT NULL;

ALTER TABLE transacoes_pagamento
    ALTER COLUMN tipo_instituicao SET DEFAULT 'ESCOLA',
    ALTER COLUMN tipo_instituicao SET NOT NULL,
    ALTER COLUMN instituicao_id SET NOT NULL;

ALTER TABLE historico_licencas
    ALTER COLUMN tipo_instituicao SET DEFAULT 'ESCOLA',
    ALTER COLUMN tipo_instituicao SET NOT NULL,
    ALTER COLUMN instituicao_id SET NOT NULL;

ALTER TABLE licencas ALTER COLUMN escola_id DROP NOT NULL;
ALTER TABLE transacoes_pagamento ALTER COLUMN escola_id DROP NOT NULL;
ALTER TABLE historico_licencas ALTER COLUMN escola_id DROP NOT NULL;

DROP INDEX IF EXISTS idx_licenca_escola_ativa;
CREATE UNIQUE INDEX IF NOT EXISTS idx_licenca_instituicao_ativa
    ON licencas (tipo_instituicao, instituicao_id)
    WHERE estado = 'ativa';

ALTER TABLE licencas DROP CONSTRAINT IF EXISTS check_licenca_tipo_instituicao;
ALTER TABLE licencas DROP CONSTRAINT IF EXISTS check_licenca_instituicao_coerente;
ALTER TABLE licencas
    ADD CONSTRAINT check_licenca_tipo_instituicao
        CHECK (tipo_instituicao IN ('ESCOLA', 'DIRECAO_MUNICIPAL', 'DIRECAO_PROVINCIAL')),
    ADD CONSTRAINT check_licenca_instituicao_coerente
        CHECK (
            (tipo_instituicao = 'ESCOLA' AND escola_id IS NOT NULL AND escola_id = instituicao_id)
            OR (tipo_instituicao IN ('DIRECAO_MUNICIPAL', 'DIRECAO_PROVINCIAL') AND escola_id IS NULL)
        );

ALTER TABLE transacoes_pagamento DROP CONSTRAINT IF EXISTS check_transacao_tipo_instituicao;
ALTER TABLE transacoes_pagamento DROP CONSTRAINT IF EXISTS check_transacao_instituicao_coerente;
ALTER TABLE transacoes_pagamento
    ADD CONSTRAINT check_transacao_tipo_instituicao
        CHECK (tipo_instituicao IN ('ESCOLA', 'DIRECAO_MUNICIPAL', 'DIRECAO_PROVINCIAL')),
    ADD CONSTRAINT check_transacao_instituicao_coerente
        CHECK (
            (tipo_instituicao = 'ESCOLA' AND escola_id IS NOT NULL AND escola_id = instituicao_id)
            OR (tipo_instituicao IN ('DIRECAO_MUNICIPAL', 'DIRECAO_PROVINCIAL') AND escola_id IS NULL)
        );

CREATE INDEX IF NOT EXISTS idx_licencas_instituicao ON licencas (tipo_instituicao, instituicao_id);
CREATE INDEX IF NOT EXISTS idx_transacoes_instituicao ON transacoes_pagamento (tipo_instituicao, instituicao_id);

-- ============================================
-- 2. Trigger histórico
-- ============================================

CREATE OR REPLACE FUNCTION log_licenca_change()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.estado IS DISTINCT FROM NEW.estado THEN
        INSERT INTO historico_licencas (
            licenca_id, escola_id, tipo_instituicao, instituicao_id,
            estado_anterior, estado_novo, alterado_por
        )
        VALUES (
            NEW.id, NEW.escola_id, NEW.tipo_instituicao, NEW.instituicao_id,
            OLD.estado, NEW.estado, auth.uid()
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================
-- 3. Helpers instituição
-- ============================================

CREATE OR REPLACE FUNCTION desbloquear_instituicao(
    p_tipo TEXT,
    p_instituicao_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_tipo = 'ESCOLA' THEN
        UPDATE escolas
        SET bloqueado = false,
            bloqueado_motivo = NULL,
            bloqueado_em = NULL,
            bloqueado_por = NULL,
            ativo = true
        WHERE id = p_instituicao_id;
    ELSIF p_tipo = 'DIRECAO_MUNICIPAL' THEN
        UPDATE direcoes_municipais
        SET bloqueado = false,
            bloqueado_motivo = NULL,
            bloqueado_em = NULL,
            bloqueado_por = NULL,
            ativo = true
        WHERE id = p_instituicao_id;
    ELSIF p_tipo = 'DIRECAO_PROVINCIAL' THEN
        UPDATE direcoes_provinciais
        SET bloqueado = false,
            bloqueado_motivo = NULL,
            bloqueado_em = NULL,
            bloqueado_por = NULL,
            ativo = true
        WHERE id = p_instituicao_id;
    ELSE
        RAISE EXCEPTION 'tipo_instituicao inválido: %', p_tipo;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION bloquear_instituicao_licenca(
    p_tipo TEXT,
    p_instituicao_id UUID,
    p_motivo TEXT DEFAULT 'Licença expirada - Efectue o pagamento para reactivar o acesso'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_tipo = 'ESCOLA' THEN
        UPDATE escolas
        SET bloqueado = true, bloqueado_motivo = p_motivo, bloqueado_em = NOW()
        WHERE id = p_instituicao_id AND COALESCE(bloqueado, false) = false;
    ELSIF p_tipo = 'DIRECAO_MUNICIPAL' THEN
        UPDATE direcoes_municipais
        SET bloqueado = true, bloqueado_motivo = p_motivo, bloqueado_em = NOW()
        WHERE id = p_instituicao_id AND COALESCE(bloqueado, false) = false;
    ELSIF p_tipo = 'DIRECAO_PROVINCIAL' THEN
        UPDATE direcoes_provinciais
        SET bloqueado = true, bloqueado_motivo = p_motivo, bloqueado_em = NOW()
        WHERE id = p_instituicao_id AND COALESCE(bloqueado, false) = false;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION instituicao_tem_licenca_valida(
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
    RETURN EXISTS (
        SELECT 1 FROM licencas
        WHERE tipo_instituicao = p_tipo
          AND instituicao_id = p_instituicao_id
          AND estado = 'ativa'
          AND data_fim >= CURRENT_DATE
    );
END;
$$;

CREATE OR REPLACE FUNCTION escola_tem_licenca_valida(p_escola_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN instituicao_tem_licenca_valida('ESCOLA', p_escola_id);
END;
$$;

-- ============================================
-- 4. RPCs
-- ============================================

-- Return type changed (escola_* → tipo/instituição); CREATE OR REPLACE cannot alter OUT row type
DROP FUNCTION IF EXISTS verificar_licencas_expiradas();

CREATE OR REPLACE FUNCTION verificar_licencas_expiradas()
RETURNS TABLE(
    tipo_instituicao TEXT,
    instituicao_id UUID,
    instituicao_nome TEXT,
    licenca_id UUID,
    data_expirada DATE
) AS $$
DECLARE
    r RECORD;
BEGIN
    UPDATE licencas l
    SET estado = 'expirada', updated_at = NOW()
    WHERE estado = 'ativa'
      AND data_fim < CURRENT_DATE;

    FOR r IN
        SELECT DISTINCT l.tipo_instituicao AS t, l.instituicao_id AS i
        FROM licencas l
        WHERE l.estado = 'expirada'
          AND NOT instituicao_tem_licenca_valida(l.tipo_instituicao, l.instituicao_id)
    LOOP
        PERFORM bloquear_instituicao_licenca(r.t, r.i);
    END LOOP;

    RETURN QUERY
    SELECT
        l.tipo_instituicao,
        l.instituicao_id,
        COALESCE(e.nome, dm.nome, dp.nome, '—')::TEXT,
        l.id,
        l.data_fim
    FROM licencas l
    LEFT JOIN escolas e ON l.tipo_instituicao = 'ESCOLA' AND e.id = l.instituicao_id
    LEFT JOIN direcoes_municipais dm ON l.tipo_instituicao = 'DIRECAO_MUNICIPAL' AND dm.id = l.instituicao_id
    LEFT JOIN direcoes_provinciais dp ON l.tipo_instituicao = 'DIRECAO_PROVINCIAL' AND dp.id = l.instituicao_id
    WHERE l.estado = 'expirada'
      AND l.data_fim >= CURRENT_DATE - INTERVAL '30 days';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION activar_licenca_apos_pagamento(
    p_transacao_id UUID,
    p_provider_transaction_id TEXT DEFAULT NULL
)
RETURNS licencas AS $$
DECLARE
    v_transacao transacoes_pagamento%ROWTYPE;
    v_licenca licencas%ROWTYPE;
BEGIN
    SELECT * INTO v_transacao
    FROM transacoes_pagamento
    WHERE id = p_transacao_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transação não encontrada: %', p_transacao_id;
    END IF;

    UPDATE transacoes_pagamento
    SET estado = 'sucesso',
        provider_transaction_id = COALESCE(p_provider_transaction_id, provider_transaction_id),
        updated_at = NOW()
    WHERE id = p_transacao_id;

    IF v_transacao.licenca_id IS NOT NULL THEN
        UPDATE licencas
        SET estado = 'ativa',
            data_ultimo_pagamento = NOW(),
            updated_at = NOW()
        WHERE id = v_transacao.licenca_id
        RETURNING * INTO v_licenca;

        PERFORM desbloquear_instituicao(
            COALESCE(v_licenca.tipo_instituicao, v_transacao.tipo_instituicao),
            COALESCE(v_licenca.instituicao_id, v_transacao.instituicao_id)
        );
    END IF;

    RETURN v_licenca;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Replace overload: old signature (4 args) → new (6 args with defaults for DM/DP)
DROP FUNCTION IF EXISTS criar_licenca_manual(UUID, TEXT, NUMERIC, TEXT);
DROP FUNCTION IF EXISTS criar_licenca_manual(UUID, TEXT, NUMERIC, TEXT, TEXT, UUID);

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

    IF p_valor IS NULL THEN
        SELECT valor INTO v_valor FROM precos_licenca WHERE plano = p_plano AND ativo = true;
        IF NOT FOUND THEN
            v_valor := CASE p_plano
                WHEN 'trimestral' THEN 15000
                WHEN 'semestral' THEN 27000
                WHEN 'anual' THEN 48000
            END;
        END IF;
    ELSE
        v_valor := p_valor;
    END IF;

    v_data_fim := calcular_data_fim_licenca(v_data_inicio, p_plano);

    UPDATE licencas
    SET estado = 'cancelada', updated_at = NOW()
    WHERE tipo_instituicao = v_tipo
      AND instituicao_id = v_inst
      AND estado = 'ativa';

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

    v_motivo := COALESCE(
        NULLIF(TRIM(p_motivo), ''),
        format('Pagamento confirmado - Ref: %s', COALESCE(v_transacao.metadata->>'reference', v_transacao.id::text))
    );

    v_data_fim := calcular_data_fim_licenca(v_data_inicio, p_plano);

    UPDATE licencas
    SET estado = 'cancelada', updated_at = NOW()
    WHERE tipo_instituicao = v_tipo
      AND instituicao_id = v_inst
      AND estado = 'ativa';

    INSERT INTO licencas (
        escola_id, tipo_instituicao, instituicao_id,
        plano, data_inicio, data_fim, estado, valor,
        data_ultimo_pagamento, criado_por
    ) VALUES (
        v_escola, v_tipo, v_inst,
        p_plano, v_data_inicio, v_data_fim, 'ativa',
        v_transacao.valor, NOW(), auth.uid()
    )
    RETURNING * INTO v_licenca;

    UPDATE transacoes_pagamento
    SET
        estado = 'sucesso',
        licenca_id = v_licenca.id,
        tipo_instituicao = v_tipo,
        instituicao_id = v_inst,
        escola_id = v_escola,
        descricao = v_motivo,
        updated_at = NOW(),
        metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
            'aprovado_em', NOW(),
            'plano_aprovado', p_plano,
            'pagamento_confirmado', true
        )
    WHERE id = p_transacao_id;

    PERFORM desbloquear_instituicao(v_tipo, v_inst);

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

CREATE OR REPLACE FUNCTION listar_licencas_admin(
    p_estado TEXT DEFAULT NULL,
    p_plano TEXT DEFAULT NULL,
    p_escola_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_result JSONB;
BEGIN
    PERFORM assert_is_superadmin();

    SELECT COALESCE(jsonb_agg(row_data ORDER BY sort_at DESC), '[]'::jsonb)
    INTO v_result
    FROM (
        SELECT
            jsonb_build_object(
                'id', l.id,
                'escola_id', l.escola_id,
                'tipo_instituicao', l.tipo_instituicao,
                'instituicao_id', l.instituicao_id,
                'plano', l.plano,
                'data_inicio', l.data_inicio,
                'data_fim', l.data_fim,
                'estado', l.estado,
                'valor', l.valor,
                'data_ultimo_pagamento', l.data_ultimo_pagamento,
                'criado_por', l.criado_por,
                'created_at', l.created_at,
                'updated_at', l.updated_at,
                'instituicao_nome', COALESCE(e.nome, dm.nome, dp.nome),
                'escolas', CASE
                    WHEN e.id IS NULL THEN NULL
                    ELSE jsonb_build_object(
                        'id', e.id,
                        'nome', e.nome,
                        'codigo_escola', e.codigo_escola,
                        'provincia', e.provincia,
                        'municipio', e.municipio
                    )
                END,
                'direcao_municipal', CASE
                    WHEN dm.id IS NULL THEN NULL
                    ELSE jsonb_build_object(
                        'id', dm.id,
                        'nome', dm.nome,
                        'provincia', dm.provincia,
                        'municipio', dm.municipio
                    )
                END,
                'direcao_provincial', CASE
                    WHEN dp.id IS NULL THEN NULL
                    ELSE jsonb_build_object(
                        'id', dp.id,
                        'nome', dp.nome,
                        'provincia', dp.provincia
                    )
                END
            ) AS row_data,
            l.created_at AS sort_at
        FROM licencas l
        LEFT JOIN escolas e ON l.tipo_instituicao = 'ESCOLA' AND e.id = l.instituicao_id
        LEFT JOIN direcoes_municipais dm ON l.tipo_instituicao = 'DIRECAO_MUNICIPAL' AND dm.id = l.instituicao_id
        LEFT JOIN direcoes_provinciais dp ON l.tipo_instituicao = 'DIRECAO_PROVINCIAL' AND dp.id = l.instituicao_id
        WHERE (p_estado IS NULL OR l.estado = p_estado)
          AND (p_plano IS NULL OR l.plano = p_plano)
          AND (p_escola_id IS NULL OR l.instituicao_id = p_escola_id OR l.escola_id = p_escola_id)
    ) sub;

    RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION listar_aprovacoes_pendentes_admin()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_result JSONB;
BEGIN
    PERFORM assert_is_superadmin();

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
                'escolas', CASE
                    WHEN e.id IS NULL THEN NULL
                    ELSE jsonb_build_object(
                        'id', e.id,
                        'nome', e.nome,
                        'codigo_escola', e.codigo_escola,
                        'provincia', e.provincia,
                        'municipio', e.municipio
                    )
                END,
                'direcao_municipal', CASE
                    WHEN dm.id IS NULL THEN NULL
                    ELSE jsonb_build_object(
                        'id', dm.id,
                        'nome', dm.nome,
                        'provincia', dm.provincia,
                        'municipio', dm.municipio
                    )
                END,
                'direcao_provincial', CASE
                    WHEN dp.id IS NULL THEN NULL
                    ELSE jsonb_build_object(
                        'id', dp.id,
                        'nome', dp.nome,
                        'provincia', dp.provincia
                    )
                END
            ) AS row_data,
            t.created_at AS sort_at
        FROM transacoes_pagamento t
        LEFT JOIN escolas e ON t.tipo_instituicao = 'ESCOLA' AND e.id = t.instituicao_id
        LEFT JOIN direcoes_municipais dm ON t.tipo_instituicao = 'DIRECAO_MUNICIPAL' AND dm.id = t.instituicao_id
        LEFT JOIN direcoes_provinciais dp ON t.tipo_instituicao = 'DIRECAO_PROVINCIAL' AND dp.id = t.instituicao_id
        WHERE t.provider = 'manual'
          AND t.estado = 'pendente'
    ) sub;

    RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION desbloquear_instituicao(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION instituicao_tem_licenca_valida(TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION criar_licenca_manual(UUID, TEXT, NUMERIC, TEXT, TEXT, UUID) TO authenticated;

-- ============================================
-- 5. RLS DM/DP
-- ============================================

DROP POLICY IF EXISTS "DM can view own licenca" ON licencas;
CREATE POLICY "DM can view own licenca" ON licencas FOR SELECT
    USING (
        tipo_instituicao = 'DIRECAO_MUNICIPAL'
        AND instituicao_id IN (
            SELECT id FROM direcoes_municipais WHERE user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "DP can view own licenca" ON licencas;
CREATE POLICY "DP can view own licenca" ON licencas FOR SELECT
    USING (
        tipo_instituicao = 'DIRECAO_PROVINCIAL'
        AND instituicao_id IN (
            SELECT id FROM direcoes_provinciais WHERE user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "DM can view own transacoes" ON transacoes_pagamento;
CREATE POLICY "DM can view own transacoes" ON transacoes_pagamento FOR SELECT
    USING (
        tipo_instituicao = 'DIRECAO_MUNICIPAL'
        AND instituicao_id IN (
            SELECT id FROM direcoes_municipais WHERE user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "DP can view own transacoes" ON transacoes_pagamento;
CREATE POLICY "DP can view own transacoes" ON transacoes_pagamento FOR SELECT
    USING (
        tipo_instituicao = 'DIRECAO_PROVINCIAL'
        AND instituicao_id IN (
            SELECT id FROM direcoes_provinciais WHERE user_id = auth.uid()
        )
    );

-- ============================================
-- 6. Secrets + modo_pagamento
-- ============================================

-- Nota: o CHECK inline em `escopo` receberia automaticamente o nome
-- payment_provider_secrets_escopo_check e colidia com o CONSTRAINT homónimo.
CREATE TABLE IF NOT EXISTS payment_provider_secrets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escopo TEXT NOT NULL DEFAULT 'plataforma',
    escola_id UUID REFERENCES escolas(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    client_id TEXT,
    client_secret TEXT,
    merchant_id TEXT,
    webhook_secret TEXT,
    api_url TEXT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE payment_provider_secrets
    DROP CONSTRAINT IF EXISTS payment_provider_secrets_escopo_check,
    DROP CONSTRAINT IF EXISTS payment_provider_secrets_escopo_values_check,
    DROP CONSTRAINT IF EXISTS payment_provider_secrets_provider_check,
    DROP CONSTRAINT IF EXISTS payment_provider_secrets_escopo_escola_check;

ALTER TABLE payment_provider_secrets
    ADD CONSTRAINT payment_provider_secrets_escopo_values_check
        CHECK (escopo IN ('plataforma', 'escola')),
    ADD CONSTRAINT payment_provider_secrets_provider_check
        CHECK (provider IN ('emis_gpo', 'proxypay', 'appypay')),
    ADD CONSTRAINT payment_provider_secrets_escopo_escola_check
        CHECK (
            (escopo = 'plataforma' AND escola_id IS NULL)
            OR (escopo = 'escola' AND escola_id IS NOT NULL)
        );

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_secrets_plataforma
    ON payment_provider_secrets (provider)
    WHERE escopo = 'plataforma';

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_secrets_escola
    ON payment_provider_secrets (escola_id, provider)
    WHERE escopo = 'escola';

ALTER TABLE payment_provider_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deny_all_payment_secrets" ON payment_provider_secrets;
CREATE POLICY "deny_all_payment_secrets" ON payment_provider_secrets
    FOR ALL
    USING (false)
    WITH CHECK (false);

UPDATE configuracoes_sistema
SET valor = COALESCE(valor, '{}'::jsonb) || jsonb_build_object(
    'provider_ativo', COALESCE(valor->>'provider_ativo', 'emis_gpo'),
    'ambiente', COALESCE(valor->>'ambiente', 'sandbox'),
    'merchant_id', COALESCE(valor->>'merchant_id', ''),
    'credenciais_configuradas', COALESCE((valor->>'credenciais_configuradas')::boolean, false)
),
updated_at = NOW()
WHERE chave = 'modo_pagamento';

COMMENT ON TABLE payment_provider_secrets IS 'Credenciais GPO (plataforma ou escola). Acesso apenas via service_role / Edge Functions.';
COMMENT ON FUNCTION desbloquear_instituicao IS 'Remove bloqueio de Escola/DM/DP após pagamento de licença';
COMMENT ON FUNCTION instituicao_tem_licenca_valida IS 'Verifica licença activa e não expirada para qualquer tipo de instituição';
