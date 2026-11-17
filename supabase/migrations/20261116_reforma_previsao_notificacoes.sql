-- ============================================
-- Previsão de reforma (≤ 12 meses): RPC para
-- criar notificações ao próprio destinatário
-- (ESCOLA / DIRECAO_MUNICIPAL / DIRECAO_PROVINCIAL).
-- SECURITY DEFINER contorna RLS de INSERT
-- (mesmo padrão de outras notificações de sistema).
-- ============================================

CREATE OR REPLACE FUNCTION public.criar_notificacoes_reforma_previsao(p_itens jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid uuid := auth.uid();
    v_perfil text;
    v_item jsonb;
    v_fid text;
    v_titulo text;
    v_mensagem text;
    v_link text;
    v_criadas integer := 0;
    v_existe boolean;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autenticado';
    END IF;

    SELECT up.tipo_perfil INTO v_perfil
    FROM user_profiles up
    WHERE up.user_id = v_uid
      AND COALESCE(up.ativo, true) IS TRUE
    LIMIT 1;

    IF v_perfil IS NULL OR v_perfil NOT IN (
        'ESCOLA',
        'DIRECAO_MUNICIPAL',
        'DIRECAO_PROVINCIAL'
    ) THEN
        RAISE EXCEPTION 'Perfil sem permissão para alertas de reforma';
    END IF;

    IF p_itens IS NULL OR jsonb_typeof(p_itens) <> 'array' THEN
        RETURN 0;
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_itens)
    LOOP
        v_fid := COALESCE(v_item->>'funcionario_id', '');
        IF v_fid = '' THEN
            CONTINUE;
        END IF;

        SELECT EXISTS (
            SELECT 1
            FROM notificacoes n
            WHERE n.destinatario_id = v_uid
              AND n.tipo = 'reforma_previsao'
              AND n.dados_adicionais->>'funcionario_id' = v_fid
              AND n.created_at >= (now() - interval '30 days')
        ) INTO v_existe;

        IF v_existe THEN
            CONTINUE;
        END IF;

        v_titulo := COALESCE(NULLIF(trim(v_item->>'titulo'), ''), 'Previsão de reforma');
        v_mensagem := COALESCE(v_item->>'mensagem', '');
        v_link := COALESCE(NULLIF(trim(v_item->>'link'), ''), 'reforma-previsao');

        INSERT INTO notificacoes (
            destinatario_id,
            tipo,
            titulo,
            mensagem,
            link,
            lida,
            dados_adicionais
        ) VALUES (
            v_uid,
            'reforma_previsao',
            v_titulo,
            v_mensagem,
            v_link,
            false,
            COALESCE(v_item->'dados', '{}'::jsonb) || jsonb_build_object(
                'funcionario_id', v_fid,
                'fonte', COALESCE(v_item->>'fonte', ''),
                'nome', COALESCE(v_item->>'nome', '')
            )
        );

        v_criadas := v_criadas + 1;
    END LOOP;

    RETURN v_criadas;
END;
$$;

REVOKE ALL ON FUNCTION public.criar_notificacoes_reforma_previsao(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.criar_notificacoes_reforma_previsao(jsonb) TO authenticated;

COMMENT ON FUNCTION public.criar_notificacoes_reforma_previsao(jsonb) IS
    'Cria alertas reforma_previsao para o utilizador autenticado (ESCOLA/DM/DP), com dedupe 30 dias por funcionario_id.';
