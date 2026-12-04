-- ============================================
-- Sincronização mais frequente + invocação segura pelo SuperAdmin
-- ============================================

-- Cron horário (em vez de só 01:00) para reduzir atraso no bloqueio
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            PERFORM cron.unschedule('verificar-licencas-expiradas');
        EXCEPTION
            WHEN OTHERS THEN
                NULL;
        END;

        PERFORM cron.schedule(
            'verificar-licencas-expiradas',
            '15 * * * *', -- minuto 15 de cada hora
            $cron$SELECT public.verificar_licencas_expiradas();$cron$
        );
    END IF;
END;
$$;

-- RPC explícita para SuperAdmin sincronizar estado (UI Licenças / Gestão de escolas)
CREATE OR REPLACE FUNCTION sync_licencas_expiradas_admin()
RETURNS TABLE(
    tipo_instituicao TEXT,
    instituicao_id UUID,
    instituicao_nome TEXT,
    licenca_id UUID,
    data_expirada DATE
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM assert_is_superadmin();
    RETURN QUERY SELECT * FROM verificar_licencas_expiradas();
END;
$$;

COMMENT ON FUNCTION sync_licencas_expiradas_admin IS
    'SuperAdmin: aplica imediatamente o bloqueio de instituições com licença expirada ou ausente.';

GRANT EXECUTE ON FUNCTION sync_licencas_expiradas_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION sync_licencas_expiradas_admin() TO service_role;
