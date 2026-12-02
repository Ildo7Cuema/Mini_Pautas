-- Sugestões públicas (página de login): cria notificações in-app para todos os
-- SuperAdmins activos. O trigger trg_dispatch_web_push_on_notificacao dispara
-- Web Push automaticamente para cada destinatário com subscription.
-- SECURITY DEFINER: contorna RLS (chamada por anon a partir do login).

CREATE OR REPLACE FUNCTION public.enviar_sugestao_superadmin(
    p_nome TEXT,
    p_email TEXT,
    p_mensagem TEXT,
    p_telemovel TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_nome TEXT := left(trim(COALESCE(p_nome, '')), 120);
    v_email TEXT := left(lower(trim(COALESCE(p_email, ''))), 254);
    v_telemovel TEXT := left(trim(COALESCE(p_telemovel, '')), 40);
    v_mensagem TEXT := left(trim(COALESCE(p_mensagem, '')), 4000);
    v_titulo TEXT;
    v_corpo TEXT;
    v_dest UUID;
    v_count INTEGER := 0;
BEGIN
    IF v_nome = '' THEN
        RAISE EXCEPTION 'Nome é obrigatório';
    END IF;

    IF v_email = '' OR position('@' IN v_email) < 2 THEN
        RAISE EXCEPTION 'Email inválido';
    END IF;

    IF v_mensagem = '' OR char_length(v_mensagem) < 5 THEN
        RAISE EXCEPTION 'Sugestão demasiado curta';
    END IF;

    IF v_telemovel = '' THEN
        v_telemovel := NULL;
    END IF;

    v_titulo := left('💡 Nova Sugestão de ' || v_nome, 200);
    v_corpo := v_mensagem
        || E'\n\n📧 Email de contacto: ' || v_email
        || CASE WHEN v_telemovel IS NOT NULL THEN E'\n📱 Telemóvel: ' || v_telemovel ELSE '' END;

    FOR v_dest IN
        SELECT up.user_id
        FROM user_profiles up
        WHERE up.tipo_perfil = 'SUPERADMIN'
          AND COALESCE(up.ativo, true) IS TRUE
          AND up.user_id IS NOT NULL
    LOOP
        INSERT INTO notificacoes (
            destinatario_id,
            tipo,
            titulo,
            mensagem,
            link,
            lida,
            dados_adicionais
        ) VALUES (
            v_dest,
            'sugestao',
            v_titulo,
            v_corpo,
            'superadmin-notificacoes',
            false,
            jsonb_build_object(
                'fonte', 'pagina_publica',
                'nome', v_nome,
                'email', v_email,
                'telemovel', COALESCE(v_telemovel, ''),
                'force_push', true
            )
        );
        v_count := v_count + 1;
    END LOOP;

    IF v_count = 0 THEN
        RAISE EXCEPTION 'Nenhum administrador do sistema encontrado';
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'notificacoes', v_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.enviar_sugestao_superadmin(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enviar_sugestao_superadmin(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

COMMENT ON FUNCTION public.enviar_sugestao_superadmin(TEXT, TEXT, TEXT, TEXT) IS
    'Regista sugestão pública para todos os SuperAdmins (in-app + Web Push via trigger).';
