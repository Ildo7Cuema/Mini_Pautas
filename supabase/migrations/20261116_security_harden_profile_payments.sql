-- =============================================================================
-- Hardening 2026-11-16 (defensive audit findings)
-- 1) Bloquear auto-escalada: tipo_perfil / escola_id via UPDATE próprio
-- 2) Remover INSERT aberto em transacoes_pagamento (WITH CHECK true)
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1) user_profiles: UPDATE próprio sem mudar papel nem tenant
--    SUPERADMIN continua a usar a policy "update_superadmin".
--    RPCs SECURITY DEFINER bypassam RLS (registos de funcionários intactos).
-- ---------------------------------------------------------------------------
-- Remover policies UPDATE permissivas legadas (OR com a policy nova anularia o lock)
DROP POLICY IF EXISTS "update_own_profile" ON user_profiles;
DROP POLICY IF EXISTS "own_profile_update" ON user_profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON user_profiles;
DROP POLICY IF EXISTS "update_own_user_profile" ON user_profiles;

CREATE POLICY "update_own_profile"
    ON user_profiles FOR UPDATE
    TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (
        user_id = auth.uid()
        AND tipo_perfil = (
            SELECT rc.tipo_perfil FROM role_cache rc WHERE rc.user_id = auth.uid()
        )
        AND escola_id IS NOT DISTINCT FROM (
            SELECT rc.escola_id FROM role_cache rc WHERE rc.user_id = auth.uid()
        )
    );

COMMENT ON POLICY "update_own_profile" ON user_profiles IS
    'Utilizador actualiza o próprio perfil sem alterar tipo_perfil nem escola_id (anti privilege-escalation).';

-- ---------------------------------------------------------------------------
-- 2) Pagamentos: fechar INSERT público/authenticated arbitrário
--    Edge Functions usam service_role (bypassa RLS) — não precisam desta policy.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "System can insert transacoes" ON transacoes_pagamento;
DROP POLICY IF EXISTS "Public can create payment transactions" ON transacoes_pagamento;

COMMENT ON TABLE transacoes_pagamento IS
    'INSERT de transações: apenas service_role (edge/webhook) ou SUPERADMIN. Sem policy INSERT aberta.';

-- ---------------------------------------------------------------------------
-- 3) escolas: fechar SELECT/INSERT autenticado aberto (USING/CHECK true)
--    Mantém policies por papel (própria escola, aluno, encarregado, secretário).
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Authenticated users can view schools" ON escolas;
DROP POLICY IF EXISTS "Authenticated users can create schools" ON escolas;

DROP POLICY IF EXISTS "SUPERADMIN can view all escolas" ON escolas;
CREATE POLICY "SUPERADMIN can view all escolas"
    ON escolas FOR SELECT
    TO authenticated
    USING (is_superadmin());

DROP POLICY IF EXISTS "Direcao Provincial can view escolas in provincia" ON escolas;
CREATE POLICY "Direcao Provincial can view escolas in provincia"
    ON escolas FOR SELECT
    TO authenticated
    USING (
        provincia IS NOT NULL
        AND provincia = (
            SELECT rc.provincia
            FROM role_cache rc
            WHERE rc.user_id = auth.uid()
              AND rc.is_direcao_provincial = true
              AND rc.ativo = true
        )
    );

DROP POLICY IF EXISTS "Direcao Municipal can view escolas in municipio" ON escolas;
CREATE POLICY "Direcao Municipal can view escolas in municipio"
    ON escolas FOR SELECT
    TO authenticated
    USING (
        municipio IS NOT NULL
        AND municipio = (
            SELECT rc.municipio
            FROM role_cache rc
            WHERE rc.user_id = auth.uid()
              AND rc.is_direcao_municipal = true
              AND rc.ativo = true
        )
    );

-- Professores / escola admin: já cobertos por
-- "Escolas podem ver proprio registro v2" (user_id OR get_escola_id_cached()).

COMMENT ON TABLE escolas IS
    'Lookup público: Edge Function public-school-lookup. Authenticated SELECT scoped by role/tenant/geo.';
