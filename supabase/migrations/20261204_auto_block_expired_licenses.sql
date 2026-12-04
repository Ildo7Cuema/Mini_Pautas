-- ============================================
-- Bloqueio automático: licenças expiradas + instituições sem licença válida
-- Agenda diária via pg_cron quando a extensão estiver disponível.
-- ============================================

CREATE OR REPLACE FUNCTION verificar_licencas_expiradas()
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
DECLARE
    r RECORD;
    v_motivo_expirada CONSTANT TEXT := 'Licença expirada - Efectue o pagamento para reactivar o acesso';
    v_motivo_sem CONSTANT TEXT := 'Sem licença activa - Adquira uma assinatura para activar o acesso';
BEGIN
    -- 1) Marcar licenças activas cuja data_fim já passou
    UPDATE licencas l
    SET estado = 'expirada', updated_at = NOW()
    WHERE estado = 'ativa'
      AND data_fim < CURRENT_DATE;

    -- 2) Bloquear instituições com licença expirada e sem outra válida
    FOR r IN
        SELECT DISTINCT l.tipo_instituicao AS t, l.instituicao_id AS i
        FROM licencas l
        WHERE l.estado = 'expirada'
          AND NOT instituicao_tem_licenca_valida(l.tipo_instituicao, l.instituicao_id)
    LOOP
        PERFORM bloquear_instituicao_licenca(r.t, r.i, v_motivo_expirada);
    END LOOP;

    -- 3) Bloquear instituições activas sem qualquer licença válida (nunca tiveram / todas inválidas)
    FOR r IN
        SELECT 'ESCOLA'::TEXT AS t, e.id AS i
        FROM escolas e
        WHERE COALESCE(e.bloqueado, false) = false
          AND COALESCE(e.ativo, true) = true
          AND NOT instituicao_tem_licenca_valida('ESCOLA', e.id)
        UNION ALL
        SELECT 'DIRECAO_MUNICIPAL'::TEXT, dm.id
        FROM direcoes_municipais dm
        WHERE COALESCE(dm.bloqueado, false) = false
          AND COALESCE(dm.ativo, true) = true
          AND NOT instituicao_tem_licenca_valida('DIRECAO_MUNICIPAL', dm.id)
        UNION ALL
        SELECT 'DIRECAO_PROVINCIAL'::TEXT, dp.id
        FROM direcoes_provinciais dp
        WHERE COALESCE(dp.bloqueado, false) = false
          AND COALESCE(dp.ativo, true) = true
          AND NOT instituicao_tem_licenca_valida('DIRECAO_PROVINCIAL', dp.id)
    LOOP
        -- Preferir motivo "expirada" se existir histórico de licença expirada; senão "sem licença"
        IF EXISTS (
            SELECT 1 FROM licencas l
            WHERE l.tipo_instituicao = r.t
              AND l.instituicao_id = r.i
              AND l.estado = 'expirada'
        ) THEN
            PERFORM bloquear_instituicao_licenca(r.t, r.i, v_motivo_expirada);
        ELSE
            PERFORM bloquear_instituicao_licenca(r.t, r.i, v_motivo_sem);
        END IF;
    END LOOP;

    -- 4) Relatório: expiradas nos últimos 30 dias + instituições bloqueadas sem licença válida
    RETURN QUERY
    SELECT
        l.tipo_instituicao,
        l.instituicao_id,
        COALESCE(e.nome, dm.nome, dp.nome, '—')::TEXT,
        l.id,
        l.data_fim
    FROM licencas l
    LEFT JOIN escolas e ON l.tipo_instituicao = 'ESCOLA' AND e.id = l.instituicao_id
    LEFT JOIN direcoes_municipais dm ON l.tipo_instituicao = 'DIRECAO_MUNICIPAL' AND dm.id = l.instituicao_id
    LEFT JOIN direcoes_provinciais dp ON l.tipo_instituicao = 'DIRECAO_PROVINCIAL' AND dp.id = l.instituicao_id
    WHERE l.estado = 'expirada'
      AND l.data_fim >= CURRENT_DATE - INTERVAL '30 days'

    UNION ALL

    SELECT
        'ESCOLA'::TEXT,
        e.id,
        e.nome::TEXT,
        NULL::UUID,
        NULL::DATE
    FROM escolas e
    WHERE e.bloqueado = true
      AND e.bloqueado_motivo ILIKE '%Sem licença%'
      AND NOT instituicao_tem_licenca_valida('ESCOLA', e.id)

    UNION ALL

    SELECT
        'DIRECAO_MUNICIPAL'::TEXT,
        dm.id,
        dm.nome::TEXT,
        NULL::UUID,
        NULL::DATE
    FROM direcoes_municipais dm
    WHERE dm.bloqueado = true
      AND dm.bloqueado_motivo ILIKE '%Sem licença%'
      AND NOT instituicao_tem_licenca_valida('DIRECAO_MUNICIPAL', dm.id)

    UNION ALL

    SELECT
        'DIRECAO_PROVINCIAL'::TEXT,
        dp.id,
        dp.nome::TEXT,
        NULL::UUID,
        NULL::DATE
    FROM direcoes_provinciais dp
    WHERE dp.bloqueado = true
      AND dp.bloqueado_motivo ILIKE '%Sem licença%'
      AND NOT instituicao_tem_licenca_valida('DIRECAO_PROVINCIAL', dp.id);
END;
$$;

COMMENT ON FUNCTION verificar_licencas_expiradas IS
    'Marca licenças expiradas e bloqueia Escola/DM/DP sem licença válida. Executar diariamente via cron.';

GRANT EXECUTE ON FUNCTION verificar_licencas_expiradas() TO service_role;
GRANT EXECUTE ON FUNCTION verificar_licencas_expiradas() TO authenticated;

-- ============================================
-- pg_cron: job diário às 01:00 UTC (idempotente)
-- ============================================
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            PERFORM cron.unschedule('verificar-licencas-expiradas');
        EXCEPTION
            WHEN OTHERS THEN
                NULL; -- job ainda não existia
        END;

        PERFORM cron.schedule(
            'verificar-licencas-expiradas',
            '0 1 * * *',
            $cron$SELECT public.verificar_licencas_expiradas();$cron$
        );
    ELSE
        RAISE NOTICE 'pg_cron não disponível — use a edge function enforce-license-expiry ou active a extensão.';
    END IF;
END;
$$;
