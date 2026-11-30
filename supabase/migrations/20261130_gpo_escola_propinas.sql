-- ============================================
-- MIGRATION: GPO Escola — propinas online
-- Purpose: Config GPO por escola; transações online;
--          metodo_pagamento propinas com multicaixa_express.
-- Date: 2026-11-30
-- ============================================

-- ============================================
-- 1. Config pública por escola
-- ============================================

CREATE TABLE IF NOT EXISTS escola_gpo_config (
    escola_id UUID PRIMARY KEY REFERENCES escolas(id) ON DELETE CASCADE,
    pagamento_online_habilitado BOOLEAN NOT NULL DEFAULT false,
    provider_ativo TEXT NOT NULL DEFAULT 'emis_gpo'
        CHECK (provider_ativo IN ('emis_gpo', 'proxypay', 'appypay')),
    ambiente TEXT NOT NULL DEFAULT 'sandbox'
        CHECK (ambiente IN ('sandbox', 'producao')),
    merchant_id TEXT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE escola_gpo_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Superadmin all escola_gpo_config" ON escola_gpo_config;
CREATE POLICY "Superadmin all escola_gpo_config" ON escola_gpo_config
    FOR ALL USING (is_superadmin()) WITH CHECK (is_superadmin());

DROP POLICY IF EXISTS "Escola view own gpo config" ON escola_gpo_config;
CREATE POLICY "Escola view own gpo config" ON escola_gpo_config
    FOR SELECT USING (
        escola_id IN (
            SELECT escola_id FROM user_profiles
            WHERE user_id = auth.uid() AND ativo = true
        )
    );

DROP POLICY IF EXISTS "Escola upsert own gpo config" ON escola_gpo_config;
CREATE POLICY "Escola upsert own gpo config" ON escola_gpo_config
    FOR INSERT WITH CHECK (
        escola_id IN (
            SELECT escola_id FROM user_profiles
            WHERE user_id = auth.uid() AND ativo = true AND tipo_perfil = 'ESCOLA'
        )
    );

DROP POLICY IF EXISTS "Escola update own gpo config" ON escola_gpo_config;
CREATE POLICY "Escola update own gpo config" ON escola_gpo_config
    FOR UPDATE USING (
        escola_id IN (
            SELECT escola_id FROM user_profiles
            WHERE user_id = auth.uid() AND ativo = true AND tipo_perfil = 'ESCOLA'
        )
    );

-- Aluno / Encarregado podem ver se online está activo (sem secrets)
DROP POLICY IF EXISTS "Aluno encarregado view escola gpo flag" ON escola_gpo_config;
CREATE POLICY "Aluno encarregado view escola gpo flag" ON escola_gpo_config
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM user_profiles up
            WHERE up.user_id = auth.uid()
              AND up.ativo = true
              AND up.tipo_perfil IN ('ALUNO', 'ENCARREGADO', 'SECRETARIO')
              AND up.escola_id = escola_gpo_config.escola_id
        )
    );

-- ============================================
-- 2. Transações propinas online
-- ============================================

CREATE TABLE IF NOT EXISTS transacoes_propinas_online (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    aluno_id UUID NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
    mes_referencia INTEGER NOT NULL CHECK (mes_referencia BETWEEN 1 AND 12),
    ano_referencia INTEGER NOT NULL CHECK (ano_referencia BETWEEN 2000 AND 2100),
    valor NUMERIC(12,2) NOT NULL CHECK (valor > 0),
    provider TEXT NOT NULL CHECK (provider IN ('emis_gpo', 'proxypay', 'appypay')),
    provider_transaction_id TEXT,
    estado TEXT NOT NULL DEFAULT 'pendente'
        CHECK (estado IN ('pendente', 'processando', 'sucesso', 'falha', 'cancelado')),
    pagamento_propina_id UUID REFERENCES pagamentos_propinas(id) ON DELETE SET NULL,
    moeda TEXT NOT NULL DEFAULT 'AOA',
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tx_propinas_escola ON transacoes_propinas_online(escola_id);
CREATE INDEX IF NOT EXISTS idx_tx_propinas_aluno ON transacoes_propinas_online(aluno_id);
CREATE INDEX IF NOT EXISTS idx_tx_propinas_estado ON transacoes_propinas_online(estado);
CREATE INDEX IF NOT EXISTS idx_tx_propinas_provider_tx ON transacoes_propinas_online(provider, provider_transaction_id);

-- Evitar duplicar pagamento do mesmo mês enquanto pendente/sucesso
CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_propinas_aluno_mes_activo
    ON transacoes_propinas_online (aluno_id, mes_referencia, ano_referencia)
    WHERE estado IN ('pendente', 'processando', 'sucesso');

ALTER TABLE transacoes_propinas_online ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Superadmin all tx propinas" ON transacoes_propinas_online;
CREATE POLICY "Superadmin all tx propinas" ON transacoes_propinas_online
    FOR ALL USING (is_superadmin()) WITH CHECK (is_superadmin());

DROP POLICY IF EXISTS "Escola view own tx propinas" ON transacoes_propinas_online;
CREATE POLICY "Escola view own tx propinas" ON transacoes_propinas_online
    FOR SELECT USING (
        escola_id IN (
            SELECT escola_id FROM user_profiles
            WHERE user_id = auth.uid() AND ativo = true
        )
    );

DROP POLICY IF EXISTS "Aluno view own tx propinas" ON transacoes_propinas_online;
CREATE POLICY "Aluno view own tx propinas" ON transacoes_propinas_online
    FOR SELECT USING (
        aluno_id IN (
            SELECT id FROM alunos WHERE user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Encarregado view linked tx propinas" ON transacoes_propinas_online;
CREATE POLICY "Encarregado view linked tx propinas" ON transacoes_propinas_online
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM alunos a
            WHERE a.id = transacoes_propinas_online.aluno_id
              AND a.encarregado_user_id = auth.uid()
        )
    );

-- ============================================
-- 3. Estender metodo_pagamento propinas
-- ============================================

ALTER TABLE pagamentos_propinas DROP CONSTRAINT IF EXISTS pagamentos_propinas_metodo_pagamento_check;
ALTER TABLE pagamentos_propinas
    ADD CONSTRAINT pagamentos_propinas_metodo_pagamento_check
    CHECK (metodo_pagamento IN ('numerario', 'transferencia', 'deposito', 'multicaixa_express', 'online_gpo'));

-- ============================================
-- 4. Helper: escola tem GPO propinas activo
-- ============================================

CREATE OR REPLACE FUNCTION is_escola_gpo_propinas_habilitado(p_escola_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ok BOOLEAN;
BEGIN
    SELECT COALESCE(pagamento_online_habilitado, false)
    INTO v_ok
    FROM escola_gpo_config
    WHERE escola_id = p_escola_id;

    RETURN COALESCE(v_ok, false);
END;
$$;

GRANT EXECUTE ON FUNCTION is_escola_gpo_propinas_habilitado(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION is_escola_gpo_propinas_habilitado(UUID) TO anon;

COMMENT ON TABLE escola_gpo_config IS 'Configuração pública do GPO da escola para propinas online';
COMMENT ON TABLE transacoes_propinas_online IS 'Transações GPO de propinas; recibo AGT só após sucesso (pagamento_propina_id)';
