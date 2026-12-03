-- ============================================
-- HE: Trabalhos finais (TFC / Dissertação / Tese)
-- ============================================

CREATE TABLE IF NOT EXISTS he_trabalhos_finais (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    curso_id UUID NOT NULL REFERENCES he_cursos(id) ON DELETE CASCADE,
    aluno_id UUID NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
    matricula_curso_id UUID NOT NULL REFERENCES he_matriculas_curso(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('TFC', 'DISSERTACAO', 'TESE')),
    titulo TEXT,
    estado TEXT NOT NULL DEFAULT 'RASCUNHO'
        CHECK (estado IN (
            'RASCUNHO', 'TEMA_SUBMETIDO', 'ORIENTADOR_ACEITE', 'EM_REDACAO',
            'ENTREGUE', 'PRE_DEFESA', 'DEVOLVIDO', 'APTA_DEFESA',
            'DEFENDIDO', 'APROVADO', 'REPROVADO'
        )),
    orientador_professor_id UUID REFERENCES professores(id) ON DELETE SET NULL,
    disciplina_seminario_id UUID REFERENCES disciplinas(id) ON DELETE SET NULL,
    nota_escrito NUMERIC(5,2) CHECK (nota_escrito IS NULL OR (nota_escrito >= 0 AND nota_escrito <= 20)),
    nota_defesa NUMERIC(5,2) CHECK (nota_defesa IS NULL OR (nota_defesa >= 0 AND nota_defesa <= 20)),
    nota_final NUMERIC(5,2) CHECK (nota_final IS NULL OR (nota_final >= 0 AND nota_final <= 20)),
    parecer_orientador BOOLEAN,
    taxa_paga BOOLEAN NOT NULL DEFAULT false,
    data_pre_defesa TIMESTAMPTZ,
    data_defesa TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_he_trabalhos_escola ON he_trabalhos_finais(escola_id);
CREATE INDEX IF NOT EXISTS idx_he_trabalhos_estado ON he_trabalhos_finais(escola_id, estado);
CREATE INDEX IF NOT EXISTS idx_he_trabalhos_orientador ON he_trabalhos_finais(orientador_professor_id);
CREATE INDEX IF NOT EXISTS idx_he_trabalhos_aluno ON he_trabalhos_finais(aluno_id);

CREATE TABLE IF NOT EXISTS he_trabalho_juri (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    trabalho_id UUID NOT NULL REFERENCES he_trabalhos_finais(id) ON DELETE CASCADE,
    professor_id UUID NOT NULL REFERENCES professores(id) ON DELETE CASCADE,
    papel TEXT NOT NULL CHECK (papel IN ('PRESIDENTE', 'ARGURENTE', 'VOGAL', 'ORIENTADOR')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT he_trabalho_juri_unique UNIQUE (trabalho_id, professor_id)
);

CREATE TABLE IF NOT EXISTS he_trabalho_eventos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    trabalho_id UUID NOT NULL REFERENCES he_trabalhos_finais(id) ON DELETE CASCADE,
    actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    de_estado TEXT,
    para_estado TEXT NOT NULL,
    nota TEXT,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_he_trabalho_eventos_trabalho ON he_trabalho_eventos(trabalho_id, created_at);

DROP TRIGGER IF EXISTS update_he_trabalhos_finais_updated_at ON he_trabalhos_finais;
CREATE TRIGGER update_he_trabalhos_finais_updated_at
    BEFORE UPDATE ON he_trabalhos_finais
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE he_trabalhos_finais ENABLE ROW LEVEL SECURITY;
ALTER TABLE he_trabalho_juri ENABLE ROW LEVEL SECURITY;
ALTER TABLE he_trabalho_eventos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "he_tf_select" ON he_trabalhos_finais;
CREATE POLICY "he_tf_select" ON he_trabalhos_finais FOR SELECT
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_tf_insert" ON he_trabalhos_finais;
CREATE POLICY "he_tf_insert" ON he_trabalhos_finais FOR INSERT
    WITH CHECK (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_tf_update" ON he_trabalhos_finais;
CREATE POLICY "he_tf_update" ON he_trabalhos_finais FOR UPDATE
    USING (user_belongs_to_escola(escola_id));

DROP POLICY IF EXISTS "he_tj_select" ON he_trabalho_juri;
CREATE POLICY "he_tj_select" ON he_trabalho_juri FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM he_trabalhos_finais t
            WHERE t.id = trabalho_id AND user_belongs_to_escola(t.escola_id)
        )
    );
DROP POLICY IF EXISTS "he_tj_insert" ON he_trabalho_juri;
CREATE POLICY "he_tj_insert" ON he_trabalho_juri FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM he_trabalhos_finais t
            WHERE t.id = trabalho_id AND user_belongs_to_escola(t.escola_id)
        )
    );
DROP POLICY IF EXISTS "he_tj_delete" ON he_trabalho_juri;
CREATE POLICY "he_tj_delete" ON he_trabalho_juri FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM he_trabalhos_finais t
            WHERE t.id = trabalho_id AND user_belongs_to_escola(t.escola_id)
        )
    );

DROP POLICY IF EXISTS "he_te_select" ON he_trabalho_eventos;
CREATE POLICY "he_te_select" ON he_trabalho_eventos FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM he_trabalhos_finais t
            WHERE t.id = trabalho_id AND user_belongs_to_escola(t.escola_id)
        )
    );
DROP POLICY IF EXISTS "he_te_insert" ON he_trabalho_eventos;
CREATE POLICY "he_te_insert" ON he_trabalho_eventos FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM he_trabalhos_finais t
            WHERE t.id = trabalho_id AND user_belongs_to_escola(t.escola_id)
        )
    );

GRANT SELECT, INSERT, UPDATE ON he_trabalhos_finais TO authenticated;
GRANT SELECT, INSERT, DELETE ON he_trabalho_juri TO authenticated;
GRANT SELECT, INSERT ON he_trabalho_eventos TO authenticated;

-- Transição de estado com auditoria
CREATE OR REPLACE FUNCTION he_transitar_trabalho_final(
    p_trabalho_id UUID,
    p_novo_estado TEXT,
    p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tf he_trabalhos_finais%ROWTYPE;
    v_de TEXT;
    v_nota_final NUMERIC(5,2);
    v_peso_escrito NUMERIC := 50;
    v_peso_defesa NUMERIC := 50;
BEGIN
    SELECT * INTO v_tf FROM he_trabalhos_finais WHERE id = p_trabalho_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Trabalho final não encontrado';
    END IF;
    IF NOT user_belongs_to_escola(v_tf.escola_id) THEN
        RAISE EXCEPTION 'Sem permissão';
    END IF;

    v_de := v_tf.estado;

    -- Regras mínimas por transição
    IF p_novo_estado = 'ORIENTADOR_ACEITE' AND v_tf.orientador_professor_id IS NULL THEN
        RAISE EXCEPTION 'Defina o orientador antes de aceitar orientação';
    END IF;

    IF p_novo_estado = 'APTA_DEFESA' THEN
        IF v_tf.parecer_orientador IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Parecer favorável do orientador é obrigatório';
        END IF;
    END IF;

    IF p_novo_estado IN ('DEFENDIDO', 'APROVADO', 'REPROVADO') THEN
        IF v_tf.parecer_orientador IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Não é possível defender sem parecer do orientador';
        END IF;
    END IF;

    IF p_novo_estado = 'APROVADO' THEN
        IF v_tf.nota_escrito IS NULL OR v_tf.nota_defesa IS NULL THEN
            RAISE EXCEPTION 'Notas de escrito e defesa são obrigatórias para aprovar';
        END IF;
        v_nota_final := ROUND(
            ((v_tf.nota_escrito * v_peso_escrito) + (v_tf.nota_defesa * v_peso_defesa)) / 100.0
        , 2);
    END IF;

    UPDATE he_trabalhos_finais
    SET
        estado = p_novo_estado,
        nota_final = COALESCE(v_nota_final, nota_final),
        data_pre_defesa = CASE WHEN p_novo_estado = 'PRE_DEFESA' THEN NOW() ELSE data_pre_defesa END,
        data_defesa = CASE WHEN p_novo_estado IN ('DEFENDIDO', 'APROVADO', 'REPROVADO') THEN NOW() ELSE data_defesa END,
        updated_at = NOW()
    WHERE id = p_trabalho_id;

    INSERT INTO he_trabalho_eventos (trabalho_id, actor_user_id, de_estado, para_estado, metadata)
    VALUES (p_trabalho_id, auth.uid(), v_de, p_novo_estado, COALESCE(p_metadata, '{}'::jsonb));

    RETURN jsonb_build_object(
        'ok', true,
        'trabalho_id', p_trabalho_id,
        'de', v_de,
        'para', p_novo_estado,
        'nota_final', v_nota_final
    );
END;
$$;

REVOKE ALL ON FUNCTION he_transitar_trabalho_final(UUID, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION he_transitar_trabalho_final(UUID, TEXT, JSONB) TO authenticated;
