-- ============================================
-- Preços de assinatura por segmento académico
-- MED (ensino geral) vs SUPERIOR_FP (IES + CFP)
-- SuperAdmin edita cada catálogo em separado.
-- ============================================

-- 1) Dimensão de segmento no catálogo global
ALTER TABLE precos_licenca
    ADD COLUMN IF NOT EXISTS segmento TEXT NOT NULL DEFAULT 'MED';

ALTER TABLE precos_licenca
    DROP CONSTRAINT IF EXISTS precos_licenca_segmento_check;

ALTER TABLE precos_licenca
    ADD CONSTRAINT precos_licenca_segmento_check
    CHECK (segmento IN ('MED', 'SUPERIOR_FP'));

-- Remover UNIQUE antigo (apenas plano) e passar a (plano, segmento)
ALTER TABLE precos_licenca
    DROP CONSTRAINT IF EXISTS precos_licenca_plano_key;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.precos_licenca'::regclass
          AND contype = 'u'
          AND pg_get_constraintdef(oid) = 'UNIQUE (plano)'
    ) THEN
        EXECUTE (
            SELECT format('ALTER TABLE precos_licenca DROP CONSTRAINT %I', conname)
            FROM pg_constraint
            WHERE conrelid = 'public.precos_licenca'::regclass
              AND contype = 'u'
              AND pg_get_constraintdef(oid) = 'UNIQUE (plano)'
            LIMIT 1
        );
    END IF;
END $$;

ALTER TABLE precos_licenca
    DROP CONSTRAINT IF EXISTS uq_precos_licenca_plano_segmento;

ALTER TABLE precos_licenca
    ADD CONSTRAINT uq_precos_licenca_plano_segmento UNIQUE (plano, segmento);

CREATE INDEX IF NOT EXISTS idx_precos_licenca_segmento
    ON precos_licenca (segmento);

-- 2) Seed do catálogo SUPERIOR_FP a partir do MED (editável pelo SuperAdmin)
INSERT INTO precos_licenca (plano, valor, desconto_percentual, descricao, ativo, segmento)
SELECT
    pl.plano,
    pl.valor,
    pl.desconto_percentual,
    pl.descricao,
    pl.ativo,
    'SUPERIOR_FP'
FROM precos_licenca pl
WHERE pl.segmento = 'MED'
ON CONFLICT (plano, segmento) DO NOTHING;

-- 3) Resolver: override institucional > catálogo do segmento > fallback MED
CREATE OR REPLACE FUNCTION resolver_preco_licenca(
    p_tipo_instituicao TEXT,
    p_instituicao_id UUID,
    p_plano TEXT
)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_valor NUMERIC;
    v_segmento TEXT := 'MED';
    v_tipo_cfg TEXT;
BEGIN
    SELECT pi.valor INTO v_valor
    FROM precos_licenca_instituicao pi
    WHERE pi.tipo_instituicao = p_tipo_instituicao
      AND pi.instituicao_id = p_instituicao_id
      AND pi.plano = p_plano
      AND pi.ativo = true
    LIMIT 1;

    IF v_valor IS NOT NULL THEN
        RETURN v_valor;
    END IF;

    IF p_tipo_instituicao = 'ESCOLA' AND p_instituicao_id IS NOT NULL THEN
        SELECT UPPER(TRIM(COALESCE(e.configuracoes->>'tipo_instituicao', 'MED')))
        INTO v_tipo_cfg
        FROM escolas e
        WHERE e.id = p_instituicao_id;

        IF v_tipo_cfg IN ('IES', 'CFP') THEN
            v_segmento := 'SUPERIOR_FP';
        ELSE
            v_segmento := 'MED';
        END IF;
    END IF;

    SELECT pl.valor INTO v_valor
    FROM precos_licenca pl
    WHERE pl.plano = p_plano
      AND pl.segmento = v_segmento
      AND pl.ativo = true
    LIMIT 1;

    IF v_valor IS NULL AND v_segmento <> 'MED' THEN
        SELECT pl.valor INTO v_valor
        FROM precos_licenca pl
        WHERE pl.plano = p_plano
          AND pl.segmento = 'MED'
          AND pl.ativo = true
        LIMIT 1;
    END IF;

    RETURN v_valor;
END;
$$;

GRANT EXECUTE ON FUNCTION resolver_preco_licenca(TEXT, UUID, TEXT) TO authenticated;

COMMENT ON COLUMN precos_licenca.segmento IS
    'Catálogo de preços: MED (ensino geral) ou SUPERIOR_FP (IES + CFP)';
COMMENT ON FUNCTION resolver_preco_licenca IS
    'Devolve preço institucional ou, se inexistente, o preço global do plano no segmento académico da escola (MED vs SUPERIOR_FP)';
