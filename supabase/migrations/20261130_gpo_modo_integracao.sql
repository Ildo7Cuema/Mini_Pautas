-- ============================================
-- MIGRATION: Modo de integração GPO (API | webframe)
-- Purpose: Permitir configurar apenas integração por API ou por Webframe
-- Date: 2026-11-30
-- ============================================

-- Escola GPO config
ALTER TABLE escola_gpo_config
    ADD COLUMN IF NOT EXISTS modo_integracao TEXT NOT NULL DEFAULT 'api';

ALTER TABLE escola_gpo_config
    DROP CONSTRAINT IF EXISTS escola_gpo_config_modo_integracao_check;

ALTER TABLE escola_gpo_config
    ADD CONSTRAINT escola_gpo_config_modo_integracao_check
        CHECK (modo_integracao IN ('api', 'webframe'));

COMMENT ON COLUMN escola_gpo_config.modo_integracao IS
    'Forma de integração com o GPO: api (redirect) ou webframe (checkout embutido)';

-- Plataforma: estender modo_pagamento JSON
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
