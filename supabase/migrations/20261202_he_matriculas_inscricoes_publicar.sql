-- ============================================
-- HE: matrículas de curso, inscrição em pacote,
-- RPC publicar pacote + RPC inscrever pacote
-- ============================================

CREATE TABLE IF NOT EXISTS he_matriculas_curso (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    curso_id UUID NOT NULL REFERENCES he_cursos(id) ON DELETE CASCADE,
    aluno_id UUID NOT NULL REFERENCES alunos(id) ON DELETE CASCADE,
    ano_ingresso TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'ACTIVA'
        CHECK (estado IN ('ACTIVA', 'CONCLUIDA', 'CANCELADA', 'SUSPENSA')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS he_matriculas_curso_activa_unique
    ON he_matriculas_curso (curso_id, aluno_id)
    WHERE estado = 'ACTIVA';

CREATE INDEX IF NOT EXISTS idx_he_matriculas_curso_escola ON he_matriculas_curso(escola_id);
CREATE INDEX IF NOT EXISTS idx_he_matriculas_curso_aluno ON he_matriculas_curso(aluno_id);

CREATE TABLE IF NOT EXISTS he_inscricoes_pacote (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    matricula_curso_id UUID NOT NULL REFERENCES he_matriculas_curso(id) ON DELETE CASCADE,
    pacote_id UUID NOT NULL REFERENCES he_pacotes(id) ON DELETE CASCADE,
    inscrito_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    inscrito_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    estado TEXT NOT NULL DEFAULT 'ACTIVA'
        CHECK (estado IN ('ACTIVA', 'ANULADA')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT he_inscricoes_pacote_unique UNIQUE (matricula_curso_id, pacote_id)
);

CREATE INDEX IF NOT EXISTS idx_he_inscricoes_pacote_escola ON he_inscricoes_pacote(escola_id);
CREATE INDEX IF NOT EXISTS idx_he_inscricoes_pacote_pacote ON he_inscricoes_pacote(pacote_id);

CREATE TABLE IF NOT EXISTS he_inscricao_itens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    inscricao_pacote_id UUID NOT NULL REFERENCES he_inscricoes_pacote(id) ON DELETE CASCADE,
    pacote_item_id UUID NOT NULL REFERENCES he_pacote_itens(id) ON DELETE CASCADE,
    disciplina_id UUID NOT NULL REFERENCES disciplinas(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT he_inscricao_itens_unique UNIQUE (inscricao_pacote_id, pacote_item_id)
);

DROP TRIGGER IF EXISTS update_he_matriculas_curso_updated_at ON he_matriculas_curso;
CREATE TRIGGER update_he_matriculas_curso_updated_at
    BEFORE UPDATE ON he_matriculas_curso
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_he_inscricoes_pacote_updated_at ON he_inscricoes_pacote;
CREATE TRIGGER update_he_inscricoes_pacote_updated_at
    BEFORE UPDATE ON he_inscricoes_pacote
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE he_matriculas_curso ENABLE ROW LEVEL SECURITY;
ALTER TABLE he_inscricoes_pacote ENABLE ROW LEVEL SECURITY;
ALTER TABLE he_inscricao_itens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "he_matriculas_curso_select" ON he_matriculas_curso;
CREATE POLICY "he_matriculas_curso_select" ON he_matriculas_curso FOR SELECT
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_matriculas_curso_insert" ON he_matriculas_curso;
CREATE POLICY "he_matriculas_curso_insert" ON he_matriculas_curso FOR INSERT
    WITH CHECK (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_matriculas_curso_update" ON he_matriculas_curso;
CREATE POLICY "he_matriculas_curso_update" ON he_matriculas_curso FOR UPDATE
    USING (user_belongs_to_escola(escola_id));

DROP POLICY IF EXISTS "he_inscricoes_pacote_select" ON he_inscricoes_pacote;
CREATE POLICY "he_inscricoes_pacote_select" ON he_inscricoes_pacote FOR SELECT
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_inscricoes_pacote_insert" ON he_inscricoes_pacote;
CREATE POLICY "he_inscricoes_pacote_insert" ON he_inscricoes_pacote FOR INSERT
    WITH CHECK (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_inscricoes_pacote_update" ON he_inscricoes_pacote;
CREATE POLICY "he_inscricoes_pacote_update" ON he_inscricoes_pacote FOR UPDATE
    USING (user_belongs_to_escola(escola_id));

DROP POLICY IF EXISTS "he_inscricao_itens_select" ON he_inscricao_itens;
CREATE POLICY "he_inscricao_itens_select" ON he_inscricao_itens FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM he_inscricoes_pacote i
            WHERE i.id = inscricao_pacote_id AND user_belongs_to_escola(i.escola_id)
        )
    );
DROP POLICY IF EXISTS "he_inscricao_itens_insert" ON he_inscricao_itens;
CREATE POLICY "he_inscricao_itens_insert" ON he_inscricao_itens FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM he_inscricoes_pacote i
            WHERE i.id = inscricao_pacote_id AND user_belongs_to_escola(i.escola_id)
        )
    );

GRANT SELECT, INSERT, UPDATE ON he_matriculas_curso TO authenticated;
GRANT SELECT, INSERT, UPDATE ON he_inscricoes_pacote TO authenticated;
GRANT SELECT, INSERT ON he_inscricao_itens TO authenticated;

-- Publicar pacote: materializa turma + disciplinas a partir dos itens
CREATE OR REPLACE FUNCTION he_publicar_pacote(p_pacote_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_pacote he_pacotes%ROWTYPE;
    v_curso he_cursos%ROWTYPE;
    v_item RECORD;
    v_turma_id UUID;
    v_disciplina_id UUID;
    v_director_id UUID;
    v_codigo_turma TEXT;
    v_ano_int INTEGER;
    v_count INTEGER := 0;
BEGIN
    SELECT * INTO v_pacote FROM he_pacotes WHERE id = p_pacote_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pacote não encontrado';
    END IF;
    IF NOT user_belongs_to_escola(v_pacote.escola_id) THEN
        RAISE EXCEPTION 'Sem permissão para esta instituição';
    END IF;
    IF v_pacote.estado <> 'RASCUNHO' THEN
        RAISE EXCEPTION 'Apenas pacotes em rascunho podem ser publicados';
    END IF;

    SELECT * INTO v_curso FROM he_cursos WHERE id = v_pacote.curso_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Curso do pacote não encontrado';
    END IF;

    SELECT COUNT(*) INTO v_count FROM he_pacote_itens WHERE pacote_id = p_pacote_id;
    IF v_count = 0 THEN
        RAISE EXCEPTION 'Pacote sem unidades curriculares / módulos';
    END IF;

    IF EXISTS (
        SELECT 1 FROM he_pacote_itens WHERE pacote_id = p_pacote_id AND professor_id IS NULL
    ) THEN
        RAISE EXCEPTION 'Todas as UC/módulos precisam de um docente';
    END IF;

    SELECT professor_id INTO v_director_id
    FROM he_pacote_itens
    WHERE pacote_id = p_pacote_id
    ORDER BY ordem
    LIMIT 1;

    v_ano_int := NULLIF(regexp_replace(split_part(v_pacote.ano_lectivo, '/', 1), '[^0-9]', '', 'g'), '')::INTEGER;
    IF v_ano_int IS NULL THEN
        v_ano_int := EXTRACT(YEAR FROM NOW())::INTEGER;
    END IF;

    v_codigo_turma := upper(substr(replace(v_curso.codigo, ' ', ''), 1, 8))
        || '-P' || v_pacote.periodo::TEXT
        || '-' || v_ano_int::TEXT
        || '-' || substr(replace(v_pacote.id::TEXT, '-', ''), 1, 6);

    IF v_pacote.turma_id IS NULL THEN
        INSERT INTO turmas (
            escola_id, professor_id, nome, codigo_turma,
            ano_lectivo, trimestre, nivel_ensino, capacidade_maxima
        ) VALUES (
            v_pacote.escola_id,
            v_director_id,
            v_pacote.nome,
            v_codigo_turma,
            v_ano_int,
            v_pacote.periodo,
            CASE WHEN v_curso.regime = 'CFP' THEN 'Formação Profissional' ELSE 'Ensino Superior' END,
            80
        )
        RETURNING id INTO v_turma_id;

        UPDATE he_pacotes SET turma_id = v_turma_id, estado = 'PUBLICADO', updated_at = NOW()
        WHERE id = p_pacote_id;
    ELSE
        v_turma_id := v_pacote.turma_id;
        UPDATE he_pacotes SET estado = 'PUBLICADO', updated_at = NOW()
        WHERE id = p_pacote_id;
    END IF;

    FOR v_item IN
        SELECT * FROM he_pacote_itens WHERE pacote_id = p_pacote_id ORDER BY ordem
    LOOP
        IF v_item.disciplina_id IS NULL THEN
            INSERT INTO disciplinas (
                professor_id, turma_id, nome, codigo_disciplina, carga_horaria, ordem
            ) VALUES (
                v_item.professor_id,
                v_turma_id,
                v_item.nome,
                v_item.codigo_uc,
                v_item.carga_horaria,
                v_item.ordem
            )
            RETURNING id INTO v_disciplina_id;

            -- Componentes default: contínua 40% + exame 60% (trimestre = período do pacote)
            INSERT INTO componentes_avaliacao (
                disciplina_id, turma_id, nome, codigo_componente,
                peso_percentual, escala_minima, escala_maxima, obrigatorio, ordem, trimestre
            ) VALUES
                (v_disciplina_id, v_turma_id, 'Avaliação contínua', 'AC', 40, 0, 20, true, 1, v_pacote.periodo),
                (v_disciplina_id, v_turma_id, 'Exame', 'EX', 60, 0, 20, true, 2, v_pacote.periodo);

            UPDATE he_pacote_itens
            SET disciplina_id = v_disciplina_id, updated_at = NOW()
            WHERE id = v_item.id;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'ok', true,
        'pacote_id', p_pacote_id,
        'turma_id', v_turma_id,
        'itens', v_count
    );
END;
$$;

REVOKE ALL ON FUNCTION he_publicar_pacote(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION he_publicar_pacote(UUID) TO authenticated;

-- Inscrever matrícula no pacote (todas as UC de uma vez)
CREATE OR REPLACE FUNCTION he_inscrever_pacote(
    p_matricula_curso_id UUID,
    p_pacote_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_mat he_matriculas_curso%ROWTYPE;
    v_pacote he_pacotes%ROWTYPE;
    v_inscricao_id UUID;
    v_item RECORD;
    v_count INTEGER := 0;
BEGIN
    SELECT * INTO v_mat FROM he_matriculas_curso WHERE id = p_matricula_curso_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Matrícula de curso não encontrada';
    END IF;
    IF NOT user_belongs_to_escola(v_mat.escola_id) THEN
        RAISE EXCEPTION 'Sem permissão';
    END IF;
    IF v_mat.estado <> 'ACTIVA' THEN
        RAISE EXCEPTION 'Matrícula não está activa';
    END IF;

    SELECT * INTO v_pacote FROM he_pacotes WHERE id = p_pacote_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pacote não encontrado';
    END IF;
    IF v_pacote.escola_id <> v_mat.escola_id THEN
        RAISE EXCEPTION 'Pacote e matrícula de instituições diferentes';
    END IF;
    IF v_pacote.curso_id <> v_mat.curso_id THEN
        RAISE EXCEPTION 'Pacote não pertence ao curso da matrícula';
    END IF;
    IF v_pacote.estado <> 'PUBLICADO' THEN
        RAISE EXCEPTION 'Só é possível inscrever em pacotes publicados';
    END IF;

    IF EXISTS (
        SELECT 1 FROM he_pacote_itens
        WHERE pacote_id = p_pacote_id AND disciplina_id IS NULL
    ) THEN
        RAISE EXCEPTION 'Pacote ainda sem disciplinas materializadas — publique novamente';
    END IF;

    INSERT INTO he_inscricoes_pacote (
        escola_id, matricula_curso_id, pacote_id, inscrito_por
    ) VALUES (
        v_mat.escola_id, p_matricula_curso_id, p_pacote_id, auth.uid()
    )
    ON CONFLICT (matricula_curso_id, pacote_id) DO UPDATE
        SET estado = 'ACTIVA', updated_at = NOW()
    RETURNING id INTO v_inscricao_id;

    FOR v_item IN
        SELECT * FROM he_pacote_itens WHERE pacote_id = p_pacote_id
    LOOP
        INSERT INTO he_inscricao_itens (inscricao_pacote_id, pacote_item_id, disciplina_id)
        VALUES (v_inscricao_id, v_item.id, v_item.disciplina_id)
        ON CONFLICT (inscricao_pacote_id, pacote_item_id) DO NOTHING;
        v_count := v_count + 1;
    END LOOP;

    -- Associar aluno à turma do pacote (reutiliza alunos.turma_id actual)
    IF v_pacote.turma_id IS NOT NULL THEN
        UPDATE alunos
        SET turma_id = v_pacote.turma_id, updated_at = NOW()
        WHERE id = v_mat.aluno_id;
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'inscricao_id', v_inscricao_id,
        'itens', v_count
    );
END;
$$;

REVOKE ALL ON FUNCTION he_inscrever_pacote(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION he_inscrever_pacote(UUID, UUID) TO authenticated;
