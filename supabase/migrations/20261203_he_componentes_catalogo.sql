-- ============================================
-- HE: catálogo institucional de componentes de avaliação
-- Defaults normativos IES/CFP + uso em he_publicar_pacote
-- Aditivo — não altera fluxo MED.
-- ============================================

CREATE TABLE IF NOT EXISTS he_componentes_catalogo (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    codigo_componente TEXT NOT NULL,
    peso_percentual NUMERIC(5,2) NOT NULL DEFAULT 0
        CHECK (peso_percentual >= 0 AND peso_percentual <= 100),
    ordem INTEGER NOT NULL DEFAULT 1,
    escala_minima NUMERIC(6,2) NOT NULL DEFAULT 0,
    escala_maxima NUMERIC(6,2) NOT NULL DEFAULT 20,
    obrigatorio BOOLEAN NOT NULL DEFAULT true,
    is_calculated BOOLEAN NOT NULL DEFAULT false,
    formula_expression TEXT,
    tipo_calculo TEXT NOT NULL DEFAULT 'trimestral'
        CHECK (tipo_calculo IN ('trimestral', 'anual', 'custom')),
    ativo BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT he_componentes_catalogo_unique_codigo UNIQUE (escola_id, codigo_componente),
    CONSTRAINT he_componentes_catalogo_calc_formula CHECK (
        is_calculated = false
        OR (formula_expression IS NOT NULL AND length(trim(formula_expression)) > 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_he_comp_catalogo_escola
    ON he_componentes_catalogo(escola_id, ativo, ordem);

DROP TRIGGER IF EXISTS update_he_componentes_catalogo_updated_at ON he_componentes_catalogo;
CREATE TRIGGER update_he_componentes_catalogo_updated_at
    BEFORE UPDATE ON he_componentes_catalogo
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE he_componentes_catalogo ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "he_comp_catalogo_select" ON he_componentes_catalogo;
CREATE POLICY "he_comp_catalogo_select" ON he_componentes_catalogo FOR SELECT
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_comp_catalogo_insert" ON he_componentes_catalogo;
CREATE POLICY "he_comp_catalogo_insert" ON he_componentes_catalogo FOR INSERT
    WITH CHECK (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_comp_catalogo_update" ON he_componentes_catalogo;
CREATE POLICY "he_comp_catalogo_update" ON he_componentes_catalogo FOR UPDATE
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_comp_catalogo_delete" ON he_componentes_catalogo;
CREATE POLICY "he_comp_catalogo_delete" ON he_componentes_catalogo FOR DELETE
    USING (user_belongs_to_escola(escola_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON he_componentes_catalogo TO authenticated;

COMMENT ON TABLE he_componentes_catalogo IS
    'Catálogo institucional IES/CFP de componentes de avaliação (aplicado ao publicar pacotes)';

-- Seeds normativos se a escola ainda não tiver catálogo
CREATE OR REPLACE FUNCTION ensure_he_componentes_catalogo(p_escola_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_count INTEGER;
    v_tipo TEXT;
    v_nome_ex TEXT;
BEGIN
    IF p_escola_id IS NULL THEN
        RAISE EXCEPTION 'escola_id é obrigatório';
    END IF;

    SELECT COUNT(*) INTO v_count
    FROM he_componentes_catalogo
    WHERE escola_id = p_escola_id;

    IF v_count > 0 THEN
        RETURN v_count;
    END IF;

    SELECT upper(COALESCE(configuracoes->>'tipo_instituicao', 'IES'))
    INTO v_tipo
    FROM escolas
    WHERE id = p_escola_id;

    IF v_tipo IS NULL THEN
        RAISE EXCEPTION 'Instituição não encontrada';
    END IF;

    v_nome_ex := CASE
        WHEN v_tipo = 'CFP' THEN 'Avaliação Final / Prova'
        ELSE 'Exame / Avaliação Final'
    END;

    INSERT INTO he_componentes_catalogo (
        escola_id, nome, codigo_componente, peso_percentual, ordem,
        escala_minima, escala_maxima, obrigatorio, is_calculated,
        formula_expression, tipo_calculo, ativo
    ) VALUES
        (p_escola_id, 'Avaliação Contínua', 'AC', 40, 1, 0, 20, true, false, NULL, 'trimestral', true),
        (p_escola_id, v_nome_ex, 'EX', 60, 2, 0, 20, true, false, NULL, 'trimestral', true),
        (
            p_escola_id,
            'Nota Final do Período',
            'NF',
            100,
            3,
            0,
            20,
            true,
            true,
            '(AC * 0.4) + (EX * 0.6)',
            'trimestral',
            true
        );

    RETURN 3;
END;
$$;

REVOKE ALL ON FUNCTION ensure_he_componentes_catalogo(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ensure_he_componentes_catalogo(UUID) TO authenticated;

COMMENT ON FUNCTION ensure_he_componentes_catalogo(UUID) IS
    'Garante catálogo normativo AC/EX/NF para escola IES ou CFP (idempotente se já existir)';

-- Restaurar pack normativo (substitui o catálogo actual da escola)
CREATE OR REPLACE FUNCTION restore_he_componentes_catalogo_normativo(p_escola_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_escola_id IS NULL THEN
        RAISE EXCEPTION 'escola_id é obrigatório';
    END IF;
    IF auth.uid() IS NOT NULL AND NOT user_belongs_to_escola(p_escola_id) THEN
        RAISE EXCEPTION 'Sem permissão';
    END IF;

    DELETE FROM he_componentes_catalogo WHERE escola_id = p_escola_id;
    RETURN ensure_he_componentes_catalogo(p_escola_id);
END;
$$;

REVOKE ALL ON FUNCTION restore_he_componentes_catalogo_normativo(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION restore_he_componentes_catalogo_normativo(UUID) TO authenticated;

-- Publicar pacote: componentes a partir do catálogo institucional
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
    v_comp RECORD;
    v_turma_id UUID;
    v_disciplina_id UUID;
    v_director_id UUID;
    v_codigo_turma TEXT;
    v_ano_int INTEGER;
    v_count INTEGER := 0;
    v_catalog_count INTEGER := 0;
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

    -- Garantir catálogo institucional (normativo se vazio)
    PERFORM ensure_he_componentes_catalogo(v_pacote.escola_id);
    SELECT COUNT(*) INTO v_catalog_count
    FROM he_componentes_catalogo
    WHERE escola_id = v_pacote.escola_id AND ativo = true;
    IF v_catalog_count = 0 THEN
        RAISE EXCEPTION 'Catálogo de avaliação HE vazio';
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

            FOR v_comp IN
                SELECT *
                FROM he_componentes_catalogo
                WHERE escola_id = v_pacote.escola_id AND ativo = true
                ORDER BY ordem, codigo_componente
            LOOP
                INSERT INTO componentes_avaliacao (
                    disciplina_id,
                    turma_id,
                    nome,
                    codigo_componente,
                    peso_percentual,
                    escala_minima,
                    escala_maxima,
                    obrigatorio,
                    ordem,
                    trimestre,
                    is_calculated,
                    formula_expression,
                    depends_on_components,
                    tipo_calculo,
                    descricao
                ) VALUES (
                    v_disciplina_id,
                    v_turma_id,
                    v_comp.nome,
                    v_comp.codigo_componente,
                    v_comp.peso_percentual,
                    v_comp.escala_minima,
                    v_comp.escala_maxima,
                    v_comp.obrigatorio,
                    v_comp.ordem,
                    v_pacote.periodo,
                    v_comp.is_calculated,
                    CASE
                        WHEN v_comp.is_calculated THEN NULLIF(trim(v_comp.formula_expression), '')
                        ELSE NULL
                    END,
                    '[]'::jsonb,
                    COALESCE(v_comp.tipo_calculo, 'trimestral'),
                    v_comp.codigo_componente || ' · período ' || v_pacote.periodo::TEXT
                );
            END LOOP;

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

COMMENT ON FUNCTION he_publicar_pacote(UUID) IS
    'Publica pacote HE: materializa turma/disciplinas e componentes a partir de he_componentes_catalogo';
