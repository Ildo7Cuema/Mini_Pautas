-- ============================================
-- MIGRATION: Renomear integração iframe → webframe
-- Purpose: Forma de integração GPO: api | webframe
-- Date: 2026-11-30
-- ============================================

-- Migrar valores existentes
UPDATE escola_gpo_config
SET modo_integracao = 'webframe'
WHERE modo_integracao = 'iframe';

UPDATE configuracoes_sistema
SET valor = jsonb_set(
    COALESCE(valor, '{}'::jsonb),
    '{modo_integracao}',
    '"webframe"'::jsonb,
    true
),
updated_at = NOW()
WHERE chave = 'modo_pagamento'
  AND valor->>'modo_integracao' = 'iframe';

-- Garantir default e constraint
ALTER TABLE escola_gpo_config
    ALTER COLUMN modo_integracao SET DEFAULT 'api';

ALTER TABLE escola_gpo_config
    DROP CONSTRAINT IF EXISTS escola_gpo_config_modo_integracao_check;

ALTER TABLE escola_gpo_config
    ADD CONSTRAINT escola_gpo_config_modo_integracao_check
        CHECK (modo_integracao IN ('api', 'webframe'));

-- Plataforma: garantir chave webframe se ausente
UPDATE configuracoes_sistema
SET valor = COALESCE(valor, '{}'::jsonb) || jsonb_build_object(
    'modo_integracao', COALESCE(
        CASE
            WHEN valor->>'modo_integracao' IN ('api', 'webframe') THEN valor->>'modo_integracao'
            WHEN valor->>'modo_integracao' = 'iframe' THEN 'webframe'
            ELSE 'api'
        END,
        'api'
    )
),
updated_at = NOW()
WHERE chave = 'modo_pagamento';

COMMENT ON COLUMN escola_gpo_config.modo_integracao IS
    'Forma de integração com o GPO: api (redirect) ou webframe (checkout embutido)';
