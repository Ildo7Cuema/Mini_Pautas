-- ============================================
-- MIGRATION: Aluno/Encarregado podem ler Factura-Recibo das suas propinas
-- Purpose: Após pagamento GPO, o pagador imprime FR AGT
-- Date: 2026-12-01
-- ============================================

DROP POLICY IF EXISTS "Aluno can view own pagamentos_propinas" ON pagamentos_propinas;
CREATE POLICY "Aluno can view own pagamentos_propinas"
    ON pagamentos_propinas FOR SELECT
    USING (
        aluno_id IN (
            SELECT id FROM alunos WHERE user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Encarregado can view linked pagamentos_propinas" ON pagamentos_propinas;
CREATE POLICY "Encarregado can view linked pagamentos_propinas"
    ON pagamentos_propinas FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM alunos a
            WHERE a.id = pagamentos_propinas.aluno_id
              AND a.encarregado_user_id = auth.uid()
        )
    );

-- Permitir ler cabeçalho da escola para gerar PDF FR (só leitura)
-- Nota: alunos não tem escola_id; a escola vem de turmas.escola_id
DROP POLICY IF EXISTS "Aluno encarregado view cabecalho escola" ON configuracao_cabecalho;
CREATE POLICY "Aluno encarregado view cabecalho escola"
    ON configuracao_cabecalho FOR SELECT
    USING (
        escola_id IN (
            SELECT up.escola_id FROM user_profiles up
            WHERE up.user_id = auth.uid()
              AND up.ativo = true
              AND up.tipo_perfil IN ('ALUNO', 'ENCARREGADO')
        )
        OR escola_id IN (
            SELECT t.escola_id
            FROM alunos a
            JOIN turmas t ON t.id = a.turma_id
            WHERE a.user_id = auth.uid()
               OR a.encarregado_user_id = auth.uid()
        )
    );

-- Dados mínimos da escola para cabeçalho do FR
DROP POLICY IF EXISTS "Aluno encarregado view own escola" ON escolas;
CREATE POLICY "Aluno encarregado view own escola"
    ON escolas FOR SELECT
    USING (
        id IN (
            SELECT t.escola_id
            FROM alunos a
            JOIN turmas t ON t.id = a.turma_id
            WHERE a.user_id = auth.uid()
               OR a.encarregado_user_id = auth.uid()
        )
        OR id IN (
            SELECT up.escola_id FROM user_profiles up
            WHERE up.user_id = auth.uid()
              AND up.ativo = true
              AND up.tipo_perfil IN ('ALUNO', 'ENCARREGADO')
        )
    );
