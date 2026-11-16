-- ============================================
-- Art. 25.º — notificação fiável + listagem do avaliado
-- (RPC SECURITY DEFINER contorna RLS de INSERT em notificacoes
--  e de JOINs que escondiam fichas em «Minha avaliação»)
-- ============================================

-- 1) SECRETARIO (Dir. Ped./Adm.) também pode notificar professores/staff da escola
DROP POLICY IF EXISTS "Secretario pode criar notificacoes avaliacao" ON notificacoes;
CREATE POLICY "Secretario pode criar notificacoes avaliacao"
    ON notificacoes FOR INSERT TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM user_profiles
            WHERE user_id = auth.uid()
              AND tipo_perfil = 'SECRETARIO'
              AND COALESCE(ativo, true) IS TRUE
        )
        AND destinatario_id IN (
            SELECT p.user_id
            FROM professores p
            WHERE p.user_id IS NOT NULL
              AND p.escola_id IN (
                  SELECT up.escola_id FROM user_profiles up
                  WHERE up.user_id = auth.uid() AND up.tipo_perfil = 'SECRETARIO'
              )
            UNION
            SELECT s.user_id
            FROM secretarios s
            WHERE s.user_id IS NOT NULL
              AND s.escola_id IN (
                  SELECT up.escola_id FROM user_profiles up
                  WHERE up.user_id = auth.uid() AND up.tipo_perfil = 'SECRETARIO'
              )
        )
    );

-- 2) Resolver user_id do avaliado + inserir notificação
CREATE OR REPLACE FUNCTION ad_notificar_divulgacao(p_avaliacao_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_row ad_avaliacoes%ROWTYPE;
    v_dest UUID;
    v_periodo TEXT;
    v_ano TEXT;
    v_cf TEXT;
    v_nome TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'aviso', 'Não autenticado');
    END IF;

    SELECT * INTO v_row FROM ad_avaliacoes WHERE id = p_avaliacao_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'aviso', 'Avaliação não encontrada');
    END IF;

    -- Só escola / secretário da mesma escola
    IF NOT EXISTS (
        SELECT 1 FROM user_profiles up
        WHERE up.user_id = v_uid
          AND up.ativo = true
          AND up.tipo_perfil IN ('ESCOLA', 'SECRETARIO')
          AND up.escola_id = v_row.escola_id
    ) THEN
        RETURN jsonb_build_object('ok', false, 'aviso', 'Sem permissão para notificar');
    END IF;

    IF v_row.avaliado_tipo = 'PROFESSOR' AND v_row.professor_id IS NOT NULL THEN
        SELECT p.user_id, p.nome_completo INTO v_dest, v_nome
        FROM professores p
        WHERE p.id = v_row.professor_id;
    ELSIF v_row.avaliado_tipo = 'FUNCIONARIO' AND v_row.funcionario_id IS NOT NULL THEN
        SELECT COALESCE(
            f.user_id,
            (
                SELECT s.user_id FROM secretarios s
                WHERE s.escola_id = f.escola_id
                  AND s.ativo = true
                  AND NULLIF(TRIM(LOWER(COALESCE(f.email, ''))), '') IS NOT NULL
                  AND LOWER(TRIM(f.email)) = LOWER(TRIM(s.email))
                LIMIT 1
            )
        ), f.nome_completo
        INTO v_dest, v_nome
        FROM funcionarios_escola f
        WHERE f.id = v_row.funcionario_id;

        IF v_dest IS NOT NULL THEN
            UPDATE funcionarios_escola
            SET user_id = v_dest
            WHERE id = v_row.funcionario_id
              AND (user_id IS NULL OR user_id <> v_dest);
        END IF;
    END IF;

    IF v_dest IS NULL THEN
        RETURN jsonb_build_object(
            'ok', false,
            'aviso',
            'O avaliado ainda não tem conta de acesso activa. Active o login (convite) para ele poder ver a ficha e concordar.'
        );
    END IF;

    v_periodo := CASE v_row.periodo
        WHEN 'TRIM1' THEN '1.º Trimestre'
        WHEN 'TRIM2' THEN '2.º Trimestre'
        WHEN 'TRIM3' THEN '3.º Trimestre'
        WHEN 'ANUAL' THEN 'Anual'
        ELSE COALESCE(v_row.periodo, '—')
    END;

    SELECT c.ano_referencia INTO v_ano
    FROM ad_ciclos c WHERE c.id = v_row.ciclo_id;

    v_cf := CASE
        WHEN v_row.classificacao_final IS NULL THEN '—'
        ELSE TRIM(TO_CHAR(v_row.classificacao_final, 'FM999999990.00'))
    END;

    -- Evitar spam: se já existe notificação recente desta ficha, não duplicar
    IF NOT EXISTS (
        SELECT 1 FROM notificacoes n
        WHERE n.destinatario_id = v_dest
          AND n.link = 'minhas-avaliacoes'
          AND (
              (n.dados_adicionais->>'avaliacao_id') = p_avaliacao_id::text
              OR (
                  n.titulo ILIKE '%desempenho%'
                  AND n.created_at > NOW() - INTERVAL '1 day'
              )
          )
    ) THEN
        INSERT INTO notificacoes (
            destinatario_id, tipo, titulo, mensagem, link, lida, dados_adicionais
        ) VALUES (
            v_dest,
            'sistema',
            'Avaliação de desempenho divulgada',
            format(
                'A sua ficha (%s%s) foi divulgada. Classificação: %s. Abra «Minha avaliação» e registe se concorda ou não (Art. 25.º).',
                v_periodo,
                CASE WHEN v_ano IS NOT NULL AND v_ano <> '' THEN ' · ' || v_ano ELSE '' END,
                v_cf
            ),
            'minhas-avaliacoes',
            false,
            jsonb_build_object(
                'avaliacao_id', p_avaliacao_id,
                'periodo', v_row.periodo,
                'avaliado_nome', COALESCE(v_nome, '')
            )
        );
    END IF;

    RETURN jsonb_build_object('ok', true, 'destinatario_id', v_dest);
END;
$$;

REVOKE ALL ON FUNCTION ad_notificar_divulgacao(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ad_notificar_divulgacao(UUID) TO authenticated;

-- 3) Listar fichas do próprio avaliado (professor ou funcionário/secretário)
CREATE OR REPLACE FUNCTION ad_minhas_avaliacoes()
RETURNS SETOF ad_avaliacoes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT a.*
    FROM ad_avaliacoes a
    WHERE a.estado IN ('DIVULGADA', 'ASSINADA', 'CONCLUIDA')
      AND (
          a.professor_id IN (
              SELECT p.id FROM professores p
              WHERE p.user_id = v_uid AND p.ativo = true
          )
          OR a.funcionario_id IN (
              SELECT f.id FROM funcionarios_escola f
              WHERE f.ativo = true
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
          )
      )
    ORDER BY a.updated_at DESC NULLS LAST;
END;
$$;

REVOKE ALL ON FUNCTION ad_minhas_avaliacoes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ad_minhas_avaliacoes() TO authenticated;

-- 4) Backfill: notificar fichas já DIVULGADAS sem notificação
DO $$
DECLARE
    r RECORD;
    v_dest UUID;
    v_periodo TEXT;
    v_ano TEXT;
    v_cf TEXT;
BEGIN
    FOR r IN
        SELECT a.*
        FROM ad_avaliacoes a
        WHERE a.estado = 'DIVULGADA'
          AND a.concordancia_avaliado IS NULL
    LOOP
        v_dest := NULL;
        IF r.avaliado_tipo = 'PROFESSOR' AND r.professor_id IS NOT NULL THEN
            SELECT p.user_id INTO v_dest FROM professores p WHERE p.id = r.professor_id;
        ELSIF r.avaliado_tipo = 'FUNCIONARIO' AND r.funcionario_id IS NOT NULL THEN
            SELECT COALESCE(
                f.user_id,
                (
                    SELECT s.user_id FROM secretarios s
                    WHERE s.escola_id = f.escola_id
                      AND s.ativo = true
                      AND NULLIF(TRIM(LOWER(COALESCE(f.email, ''))), '') IS NOT NULL
                      AND LOWER(TRIM(f.email)) = LOWER(TRIM(s.email))
                    LIMIT 1
                )
            ) INTO v_dest
            FROM funcionarios_escola f
            WHERE f.id = r.funcionario_id;
        END IF;

        IF v_dest IS NULL THEN
            CONTINUE;
        END IF;

        IF EXISTS (
            SELECT 1 FROM notificacoes n
            WHERE n.destinatario_id = v_dest
              AND (n.dados_adicionais->>'avaliacao_id') = r.id::text
        ) THEN
            CONTINUE;
        END IF;

        v_periodo := CASE r.periodo
            WHEN 'TRIM1' THEN '1.º Trimestre'
            WHEN 'TRIM2' THEN '2.º Trimestre'
            WHEN 'TRIM3' THEN '3.º Trimestre'
            WHEN 'ANUAL' THEN 'Anual'
            ELSE COALESCE(r.periodo, '—')
        END;
        SELECT c.ano_referencia INTO v_ano FROM ad_ciclos c WHERE c.id = r.ciclo_id;
        v_cf := CASE
            WHEN r.classificacao_final IS NULL THEN '—'
            ELSE TRIM(TO_CHAR(r.classificacao_final, 'FM999999990.00'))
        END;

        INSERT INTO notificacoes (
            destinatario_id, tipo, titulo, mensagem, link, lida, dados_adicionais
        ) VALUES (
            v_dest,
            'sistema',
            'Avaliação de desempenho divulgada',
            format(
                'A sua ficha (%s%s) foi divulgada. Classificação: %s. Abra «Minha avaliação» e registe se concorda ou não (Art. 25.º).',
                v_periodo,
                CASE WHEN v_ano IS NOT NULL AND v_ano <> '' THEN ' · ' || v_ano ELSE '' END,
                v_cf
            ),
            'minhas-avaliacoes',
            false,
            jsonb_build_object('avaliacao_id', r.id, 'periodo', r.periodo, 'backfill', true)
        );
    END LOOP;
END $$;
