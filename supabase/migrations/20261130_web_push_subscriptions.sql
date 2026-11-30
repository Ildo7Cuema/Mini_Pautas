-- Web Push: subscriptions + dispatch on notificacoes INSERT
-- Enables mobile OS notifications even when the PWA is closed.

CREATE EXTENSION IF NOT EXISTS pg_net;

-- Ensure link column exists (used by app + push deep-links)
ALTER TABLE public.notificacoes
    ADD COLUMN IF NOT EXISTS link TEXT DEFAULT '';

-- ---------------------------------------------------------------------------
-- Push subscriptions (one row per browser/device endpoint)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT push_subscriptions_endpoint_unique UNIQUE (endpoint)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
    ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users manage own push subscriptions"
    ON public.push_subscriptions
    FOR ALL
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Dispatch settings (readable only by SECURITY DEFINER trigger)
-- Populated by scripts/apply-web-push.mjs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_dispatch_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    supabase_url TEXT NOT NULL,
    dispatch_secret TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.push_dispatch_settings ENABLE ROW LEVEL SECURITY;
-- No policies for anon/authenticated → only superuser / security definer

REVOKE ALL ON TABLE public.push_dispatch_settings FROM PUBLIC;
REVOKE ALL ON TABLE public.push_dispatch_settings FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- Trigger: fire Edge Function send-web-push after each notification insert
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispatch_web_push_on_notificacao()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_url TEXT;
    v_secret TEXT;
    v_endpoint TEXT;
BEGIN
    SELECT s.supabase_url, s.dispatch_secret
      INTO v_url, v_secret
      FROM public.push_dispatch_settings s
     WHERE s.id = 1;

    IF v_url IS NULL OR v_secret IS NULL OR length(trim(v_secret)) < 8 THEN
        RETURN NEW;
    END IF;

    v_endpoint := rtrim(v_url, '/') || '/functions/v1/send-web-push';

    BEGIN
        PERFORM net.http_post(
            url := v_endpoint,
            headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'x-push-secret', v_secret
            ),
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

DROP TRIGGER IF EXISTS trg_dispatch_web_push_on_notificacao ON public.notificacoes;
CREATE TRIGGER trg_dispatch_web_push_on_notificacao
    AFTER INSERT ON public.notificacoes
    FOR EACH ROW
    EXECUTE FUNCTION public.dispatch_web_push_on_notificacao();

COMMENT ON TABLE public.push_subscriptions IS
    'Web Push endpoints per device; used to notify users when the PWA is closed.';
COMMENT ON FUNCTION public.dispatch_web_push_on_notificacao() IS
    'Dispatches Web Push via Edge Function send-web-push after notificacoes INSERT.';
