-- ============================================
-- DP 28/22 Art. 25.º — acesso do avaliado + ligação secretário↔funcionário
-- ============================================

-- 1) Sincronizar user_id do funcionário a partir do secretário (mesmo email / escola)
UPDATE funcionarios_escola f
SET user_id = s.user_id
FROM secretarios s
WHERE f.user_id IS NULL
  AND s.user_id IS NOT NULL
  AND f.escola_id = s.escola_id
  AND f.ativo = true
  AND s.ativo = true
  AND NULLIF(TRIM(LOWER(COALESCE(f.email, ''))), '') IS NOT NULL
  AND LOWER(TRIM(f.email)) = LOWER(TRIM(s.email));

-- 2) Ao registar conta de secretário, espelhar user_id no funcionários_escola
CREATE OR REPLACE FUNCTION register_secretario_account(
    p_email TEXT,
    p_user_id UUID
) RETURNS JSONB AS $$
DECLARE
    v_secretario RECORD;
BEGIN
    SELECT * INTO v_secretario
    FROM secretarios
    WHERE email = p_email AND ativo = true;

    IF v_secretario IS NULL THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Secretário não encontrado com este email'
        );
    END IF;

    UPDATE secretarios
    SET user_id = p_user_id
    WHERE id = v_secretario.id;

    UPDATE funcionarios_escola
    SET user_id = p_user_id
    WHERE escola_id = v_secretario.escola_id
      AND ativo = true
      AND NULLIF(TRIM(LOWER(COALESCE(email, ''))), '') IS NOT NULL
      AND LOWER(TRIM(email)) = LOWER(TRIM(p_email));

    INSERT INTO user_profiles (user_id, tipo_perfil, escola_id, ativo)
    VALUES (p_user_id, 'SECRETARIO', v_secretario.escola_id, true)
    ON CONFLICT (user_id) DO UPDATE
    SET tipo_perfil = 'SECRETARIO', escola_id = v_secretario.escola_id, ativo = true;

    RETURN jsonb_build_object(
        'success', true,
        'secretario_id', v_secretario.id,
        'escola_id', v_secretario.escola_id
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION register_secretario_account(TEXT, UUID) TO authenticated;

-- 3) RLS: o próprio funcionário (user_id) lê as suas fichas
DROP POLICY IF EXISTS "ad_avaliacoes_select" ON ad_avaliacoes;
CREATE POLICY "ad_avaliacoes_select" ON ad_avaliacoes
    FOR SELECT TO authenticated
    USING (
        escola_id IN (
            SELECT escola_id FROM user_profiles
            WHERE user_id = auth.uid()
              AND ativo = true
              AND tipo_perfil IN ('ESCOLA', 'SECRETARIO')
        )
        OR professor_id IN (
            SELECT id FROM professores WHERE user_id = auth.uid()
        )
        OR funcionario_id IN (
            SELECT id FROM funcionarios_escola WHERE user_id = auth.uid()
        )
        -- Fallback: secretário com o mesmo email do funcionário avaliado
        OR funcionario_id IN (
            SELECT f.id
            FROM funcionarios_escola f
            INNER JOIN secretarios s
                ON s.escola_id = f.escola_id
               AND s.user_id = auth.uid()
               AND s.ativo = true
               AND NULLIF(TRIM(LOWER(COALESCE(f.email, ''))), '') IS NOT NULL
               AND LOWER(TRIM(f.email)) = LOWER(TRIM(s.email))
        )
    );

DROP POLICY IF EXISTS "ad_scores_select" ON ad_avaliacao_scores;
CREATE POLICY "ad_scores_select" ON ad_avaliacao_scores
    FOR SELECT TO authenticated
    USING (
        avaliacao_id IN (
            SELECT id FROM ad_avaliacoes
            WHERE escola_id IN (
                SELECT escola_id FROM user_profiles
                WHERE user_id = auth.uid()
                  AND ativo = true
                  AND tipo_perfil IN ('ESCOLA', 'SECRETARIO')
            )
            OR professor_id IN (
                SELECT id FROM professores WHERE user_id = auth.uid()
            )
            OR funcionario_id IN (
                SELECT id FROM funcionarios_escola WHERE user_id = auth.uid()
            )
            OR funcionario_id IN (
                SELECT f.id
                FROM funcionarios_escola f
                INNER JOIN secretarios s
                    ON s.escola_id = f.escola_id
                   AND s.user_id = auth.uid()
                   AND s.ativo = true
                   AND NULLIF(TRIM(LOWER(COALESCE(f.email, ''))), '') IS NOT NULL
                   AND LOWER(TRIM(f.email)) = LOWER(TRIM(s.email))
            )
        )
    );

-- Ciclos: secretário já lê via ESCOLA/SECRETARIO; professor precisa do ciclo da sua ficha
DROP POLICY IF EXISTS "ad_ciclos_select_escola" ON ad_ciclos;
CREATE POLICY "ad_ciclos_select_escola" ON ad_ciclos
    FOR SELECT TO authenticated
    USING (
        escola_id IN (
            SELECT escola_id FROM user_profiles
            WHERE user_id = auth.uid()
              AND ativo = true
              AND tipo_perfil IN ('ESCOLA', 'SECRETARIO', 'PROFESSOR')
        )
        OR id IN (
            SELECT a.ciclo_id FROM ad_avaliacoes a
            WHERE a.professor_id IN (SELECT id FROM professores WHERE user_id = auth.uid())
               OR a.funcionario_id IN (SELECT id FROM funcionarios_escola WHERE user_id = auth.uid())
        )
    );

-- 4) Concordância: aceitar secretário ligado por email ao funcionário
CREATE OR REPLACE FUNCTION ad_registar_concordancia(
    p_avaliacao_id UUID,
    p_concorda BOOLEAN
)
RETURNS ad_avaliacoes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_row ad_avaliacoes%ROWTYPE;
    v_ok BOOLEAN := false;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autenticado';
    END IF;

    SELECT * INTO v_row
    FROM ad_avaliacoes
    WHERE id = p_avaliacao_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Avaliação não encontrada';
    END IF;

    IF v_row.concordancia_avaliado IS NOT NULL THEN
        RAISE EXCEPTION 'A concordância desta ficha já foi registada';
    END IF;

    IF v_row.estado NOT IN ('DIVULGADA', 'EM_AVALIACAO', 'CONCLUIDA') THEN
        RAISE EXCEPTION 'A ficha só pode ser assinada após divulgação ao avaliado';
    END IF;

    IF v_row.avaliado_tipo = 'PROFESSOR' AND v_row.professor_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM professores p
            WHERE p.id = v_row.professor_id
              AND p.user_id = v_uid
              AND p.ativo = true
        ) INTO v_ok;
    ELSIF v_row.avaliado_tipo = 'FUNCIONARIO' AND v_row.funcionario_id IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM funcionarios_escola f
            WHERE f.id = v_row.funcionario_id
              AND f.ativo = true
              AND (
                  f.user_id = v_uid
                  OR EXISTS (
                      SELECT 1 FROM secretarios s
                      WHERE s.user_id = v_uid
                        AND s.ativo = true
                        AND s.escola_id = f.escola_id
                        AND NULLIF(TRIM(LOWER(COALESCE(f.email, ''))), '') IS NOT NULL
                        AND LOWER(TRIM(f.email)) = LOWER(TRIM(s.email))
                  )
              )
        ) INTO v_ok;

        -- Espelhar user_id no funcionário para próximas leituras
        IF v_ok THEN
            UPDATE funcionarios_escola
            SET user_id = v_uid
            WHERE id = v_row.funcionario_id
              AND (user_id IS NULL OR user_id <> v_uid);
        END IF;
    END IF;

    IF NOT v_ok THEN
        RAISE EXCEPTION 'Apenas o próprio avaliado pode registar a concordância (Art. 25.º)';
    END IF;

    UPDATE ad_avaliacoes
    SET
        concordancia_avaliado = p_concorda,
        assinado_em = NOW(),
        estado = 'ASSINADA',
        updated_at = NOW()
    WHERE id = p_avaliacao_id
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION ad_registar_concordancia(UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ad_registar_concordancia(UUID, BOOLEAN) TO authenticated;

COMMENT ON FUNCTION ad_registar_concordancia(UUID, BOOLEAN) IS
    'DP 28/22 Art. 25.º — só o avaliado (professor ou funcionário/secretário) regista concordância';
