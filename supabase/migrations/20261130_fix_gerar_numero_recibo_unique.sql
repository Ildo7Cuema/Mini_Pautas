-- ============================================
-- FIX: gerar_numero_recibo — colisão UNIQUE global
-- Date: 2026-11-30
--
-- Problema: numero_recibo tem UNIQUE a nível de tabela, mas a sequência
-- era calculada só por escola_id. Escolas com o mesmo codigo_escola
-- (ex.: seeds recriadas) geravam o mesmo número → 23505 no INSERT
-- e o botão "Confirmar" do modal Registar Pagamento falhava.
-- ============================================

CREATE OR REPLACE FUNCTION gerar_numero_recibo(p_escola_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_codigo_escola TEXT;
    v_ano TEXT;
    v_prefixo TEXT;
    v_sequencia INTEGER;
    v_numero_recibo TEXT;
    v_tentativas INTEGER := 0;
BEGIN
    SELECT codigo_escola INTO v_codigo_escola
    FROM escolas
    WHERE id = p_escola_id;

    IF v_codigo_escola IS NULL OR btrim(v_codigo_escola) = '' THEN
        -- Fallback estável e único por escola (evita colisão ESC-AA-NNNNNN)
        v_codigo_escola := 'ESC' || upper(substr(replace(p_escola_id::text, '-', ''), 1, 8));
    END IF;

    v_ano := to_char(NOW(), 'YY');
    v_prefixo := v_codigo_escola || '-' || v_ano || '-';

    -- Serializa geração por prefixo (concorrência entre pedidos)
    PERFORM pg_advisory_xact_lock(hashtext(v_prefixo));

    -- Sequência GLOBAL pelo prefixo (a UNIQUE é global, não por escola)
    SELECT COALESCE(MAX(
        CAST(SUBSTRING(numero_recibo FROM '([0-9]+)$') AS INTEGER)
    ), 0) + 1
    INTO v_sequencia
    FROM pagamentos_propinas
    WHERE numero_recibo LIKE v_prefixo || '%';

    LOOP
        v_tentativas := v_tentativas + 1;
        v_numero_recibo := v_prefixo || LPAD(v_sequencia::TEXT, 6, '0');

        EXIT WHEN NOT EXISTS (
            SELECT 1
            FROM pagamentos_propinas
            WHERE numero_recibo = v_numero_recibo
        );

        v_sequencia := v_sequencia + 1;

        IF v_tentativas > 1000 THEN
            RAISE EXCEPTION 'Não foi possível gerar um número de recibo único para o prefixo %', v_prefixo;
        END IF;
    END LOOP;

    RETURN v_numero_recibo;
END;
$$;

COMMENT ON FUNCTION gerar_numero_recibo(UUID) IS
    'Gera número de recibo único no formato CODIGO-AA-NNNNNN (sequência global por prefixo; lock advisory)';

GRANT EXECUTE ON FUNCTION gerar_numero_recibo(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION gerar_numero_recibo(UUID) TO service_role;
