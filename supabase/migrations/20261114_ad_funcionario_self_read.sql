-- ============================================
-- Permitir ao avaliado (funcionário/secretário) ler o próprio registo
-- necessário para «Minha avaliação» e notificação Art. 25.º
-- ============================================

DROP POLICY IF EXISTS "Funcionario le o proprio registo" ON funcionarios_escola;
CREATE POLICY "Funcionario le o proprio registo"
    ON funcionarios_escola FOR SELECT TO authenticated
    USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Secretario le funcionarios da escola" ON funcionarios_escola;
CREATE POLICY "Secretario le funcionarios da escola"
    ON funcionarios_escola FOR SELECT TO authenticated
    USING (
        escola_id IN (
            SELECT escola_id FROM user_profiles
            WHERE user_id = auth.uid()
              AND ativo = true
              AND tipo_perfil = 'SECRETARIO'
        )
    );

-- Permitir ao próprio utilizador (ou secretário da escola) associar user_id em falta
DROP POLICY IF EXISTS "Funcionario associa o proprio user_id" ON funcionarios_escola;
CREATE POLICY "Funcionario associa o proprio user_id"
    ON funcionarios_escola FOR UPDATE TO authenticated
    USING (
        user_id = auth.uid()
        OR (
            user_id IS NULL
            AND escola_id IN (
                SELECT escola_id FROM user_profiles
                WHERE user_id = auth.uid()
                  AND ativo = true
                  AND tipo_perfil IN ('SECRETARIO', 'ESCOLA')
            )
        )
    )
    WITH CHECK (
        user_id = auth.uid()
        OR escola_id IN (
            SELECT escola_id FROM user_profiles
            WHERE user_id = auth.uid()
              AND ativo = true
              AND tipo_perfil IN ('SECRETARIO', 'ESCOLA')
        )
    );
