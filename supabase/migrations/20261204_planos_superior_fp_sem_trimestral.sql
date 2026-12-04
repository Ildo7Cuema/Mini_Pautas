-- ============================================
-- Superior / Formação Profissional: sem plano trimestral
-- MED mantém trimestral + semestral + anual
-- SUPERIOR_FP (IES + CFP): apenas semestral + anual
-- ============================================

UPDATE precos_licenca
SET ativo = false,
    updated_at = NOW()
WHERE segmento = 'SUPERIOR_FP'
  AND plano = 'trimestral'
  AND ativo = true;

COMMENT ON COLUMN precos_licenca.segmento IS
    'Catálogo de preços: MED (trimestral/semestral/anual) ou SUPERIOR_FP (IES+CFP: semestral/anual)';
