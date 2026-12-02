-- Web Push: não disparar para notificações de seed / sync de teste.
-- Mantém push só para acções reais ao destinatário correcto (destinatario_id).
-- Excepção: testes explícitos (seed_marker = web-push-seed-test ou force_push).

CREATE OR REPLACE FUNCTION public.dispatch_web_push_on_notificacao()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_url TEXT;
    v_secret TEXT;
    v_anon TEXT;
    v_endpoint TEXT;
    v_headers jsonb;
    v_marker TEXT;
    v_force BOOLEAN;
    v_suppress BOOLEAN;
    v_email TEXT;
BEGIN
    -- Pedidos explícitos para não enviar push (ex.: sync reforma de dados seed)
    v_suppress := COALESCE(NEW.dados_adicionais->>'suppress_push', '') IN ('true', 't', '1');
    IF v_suppress THEN
        RETURN NEW;
    END IF;

    v_marker := COALESCE(NEW.dados_adicionais->>'seed_marker', '');
    v_force := COALESCE(NEW.dados_adicionais->>'force_push', '') IN ('true', 't', '1');

    -- Teste manual de Web Push (Definições / script seed-web-push-test)
    IF v_force OR v_marker = 'web-push-seed-test' THEN
        NULL; -- continua para o envio
    ELSE
        -- Qualquer outro marcador de seed → só in-app, sem push OS
        IF v_marker <> '' THEN
            RETURN NEW;
        END IF;

        -- Contas @seed.edugest.test: login/sync não deve spammar o telemóvel
        SELECT lower(u.email)
          INTO v_email
          FROM auth.users u
         WHERE u.id = NEW.destinatario_id;

        IF v_email LIKE '%@seed.edugest.test' THEN
            RETURN NEW;
        END IF;
    END IF;

    SELECT s.supabase_url, s.dispatch_secret, s.anon_key
      INTO v_url, v_secret, v_anon
      FROM public.push_dispatch_settings s
     WHERE s.id = 1;

    IF v_url IS NULL OR v_secret IS NULL OR length(trim(v_secret)) < 8 THEN
        RETURN NEW;
    END IF;

    v_endpoint := rtrim(v_url, '/') || '/functions/v1/send-web-push';

    v_headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-push-secret', v_secret
    );

    IF v_anon IS NOT NULL AND length(trim(v_anon)) > 8 THEN
        v_headers := v_headers || jsonb_build_object(
            'Authorization', 'Bearer ' || trim(v_anon),
            'apikey', trim(v_anon)
        );
    END IF;

    BEGIN
        PERFORM net.http_post(
            url := v_endpoint,
            headers := v_headers,
            body := jsonb_build_object(
                'destinatario_id', NEW.destinatario_id,
                'titulo', NEW.titulo,
                'mensagem', COALESCE(NEW.mensagem, ''),
                'link', COALESCE(NEW.link, ''),
                'tipo', NEW.tipo,
                'notificacao_id', NEW.id
            ),
            timeout_milliseconds := 5000
        );
    EXCEPTION
        WHEN OTHERS THEN
            RAISE WARNING 'dispatch_web_push_on_notificacao failed: %', SQLERRM;
    END;

    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.dispatch_web_push_on_notificacao() IS
    'Dispatches Web Push to destinatario_id only; skips seed/suppress_push (except explicit web-push tests).';
