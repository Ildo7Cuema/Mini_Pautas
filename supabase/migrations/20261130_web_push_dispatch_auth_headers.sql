-- Fix: Edge gateway requires Authorization/apikey; trigger only sent x-push-secret → 401.
-- Store anon/publishable key in push_dispatch_settings and send it on every dispatch.

ALTER TABLE public.push_dispatch_settings
    ADD COLUMN IF NOT EXISTS anon_key TEXT;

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
BEGIN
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

    -- Supabase Functions gateway expects Authorization (and often apikey)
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
    'Dispatches Web Push to notificacao.destinatario_id only (Authorization + x-push-secret).';
