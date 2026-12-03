-- ============================================
-- Ensino Superior / Formação Profissional (HE)
-- Foundation: unidades orgânicas, cursos, pacotes
-- Aditivo — não altera schema MED existente.
-- ============================================

CREATE TABLE IF NOT EXISTS he_unidades_organicas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    codigo TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'FACULDADE'
        CHECK (tipo IN ('FACULDADE', 'INSTITUTO', 'ESCOLA_SUPERIOR', 'DEPARTAMENTO', 'OUTRO')),
    ativo BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT he_uo_unique_codigo UNIQUE (escola_id, codigo)
);

CREATE INDEX IF NOT EXISTS idx_he_uo_escola ON he_unidades_organicas(escola_id);

CREATE TABLE IF NOT EXISTS he_cursos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    unidade_organica_id UUID REFERENCES he_unidades_organicas(id) ON DELETE SET NULL,
    nome TEXT NOT NULL,
    codigo TEXT NOT NULL,
    regime TEXT NOT NULL CHECK (regime IN ('IES', 'CFP')),
    ciclo TEXT NOT NULL CHECK (ciclo IN (
        'BACHARELATO', 'LICENCIATURA', 'MESTRADO', 'DOUTORAMENTO',
        'ESPECIALIZACAO', 'CAPACITACAO', 'CURSO_PROFISSIONAL'
    )),
    duracao_meses INTEGER CHECK (duracao_meses IS NULL OR duracao_meses > 0),
    ativo BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT he_cursos_unique_codigo UNIQUE (escola_id, codigo)
);

CREATE INDEX IF NOT EXISTS idx_he_cursos_escola ON he_cursos(escola_id);
CREATE INDEX IF NOT EXISTS idx_he_cursos_regime ON he_cursos(escola_id, regime);

CREATE TABLE IF NOT EXISTS he_pacotes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    curso_id UUID NOT NULL REFERENCES he_cursos(id) ON DELETE CASCADE,
    ano_lectivo TEXT NOT NULL,
    periodo SMALLINT NOT NULL CHECK (periodo BETWEEN 1 AND 3),
    nome TEXT NOT NULL,
    estado TEXT NOT NULL DEFAULT 'RASCUNHO'
        CHECK (estado IN ('RASCUNHO', 'PUBLICADO', 'FECHADO')),
    turma_id UUID REFERENCES turmas(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT he_pacotes_unique_periodo UNIQUE (curso_id, ano_lectivo, periodo)
);

CREATE INDEX IF NOT EXISTS idx_he_pacotes_escola ON he_pacotes(escola_id);
CREATE INDEX IF NOT EXISTS idx_he_pacotes_curso ON he_pacotes(curso_id, ano_lectivo, periodo);

CREATE TABLE IF NOT EXISTS he_pacote_itens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pacote_id UUID NOT NULL REFERENCES he_pacotes(id) ON DELETE CASCADE,
    codigo_uc TEXT NOT NULL,
    nome TEXT NOT NULL,
    ordem INTEGER NOT NULL DEFAULT 1,
    carga_horaria INTEGER,
    carga_teorica INTEGER,
    carga_pratica INTEGER,
    professor_id UUID NOT NULL REFERENCES professores(id) ON DELETE RESTRICT,
    disciplina_id UUID REFERENCES disciplinas(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT he_pacote_itens_unique_codigo UNIQUE (pacote_id, codigo_uc)
);

CREATE INDEX IF NOT EXISTS idx_he_pacote_itens_pacote ON he_pacote_itens(pacote_id);
CREATE INDEX IF NOT EXISTS idx_he_pacote_itens_professor ON he_pacote_itens(professor_id);

-- updated_at triggers
DROP TRIGGER IF EXISTS update_he_uo_updated_at ON he_unidades_organicas;
CREATE TRIGGER update_he_uo_updated_at
    BEFORE UPDATE ON he_unidades_organicas
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_he_cursos_updated_at ON he_cursos;
CREATE TRIGGER update_he_cursos_updated_at
    BEFORE UPDATE ON he_cursos
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_he_pacotes_updated_at ON he_pacotes;
CREATE TRIGGER update_he_pacotes_updated_at
    BEFORE UPDATE ON he_pacotes
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_he_pacote_itens_updated_at ON he_pacote_itens;
CREATE TRIGGER update_he_pacote_itens_updated_at
    BEFORE UPDATE ON he_pacote_itens
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- RLS
ALTER TABLE he_unidades_organicas ENABLE ROW LEVEL SECURITY;
ALTER TABLE he_cursos ENABLE ROW LEVEL SECURITY;
ALTER TABLE he_pacotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE he_pacote_itens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "he_uo_select" ON he_unidades_organicas;
CREATE POLICY "he_uo_select" ON he_unidades_organicas FOR SELECT
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_uo_insert" ON he_unidades_organicas;
CREATE POLICY "he_uo_insert" ON he_unidades_organicas FOR INSERT
    WITH CHECK (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_uo_update" ON he_unidades_organicas;
CREATE POLICY "he_uo_update" ON he_unidades_organicas FOR UPDATE
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_uo_delete" ON he_unidades_organicas;
CREATE POLICY "he_uo_delete" ON he_unidades_organicas FOR DELETE
    USING (user_belongs_to_escola(escola_id));

DROP POLICY IF EXISTS "he_cursos_select" ON he_cursos;
CREATE POLICY "he_cursos_select" ON he_cursos FOR SELECT
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_cursos_insert" ON he_cursos;
CREATE POLICY "he_cursos_insert" ON he_cursos FOR INSERT
    WITH CHECK (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_cursos_update" ON he_cursos;
CREATE POLICY "he_cursos_update" ON he_cursos FOR UPDATE
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_cursos_delete" ON he_cursos;
CREATE POLICY "he_cursos_delete" ON he_cursos FOR DELETE
    USING (user_belongs_to_escola(escola_id));

DROP POLICY IF EXISTS "he_pacotes_select" ON he_pacotes;
CREATE POLICY "he_pacotes_select" ON he_pacotes FOR SELECT
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_pacotes_insert" ON he_pacotes;
CREATE POLICY "he_pacotes_insert" ON he_pacotes FOR INSERT
    WITH CHECK (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_pacotes_update" ON he_pacotes;
CREATE POLICY "he_pacotes_update" ON he_pacotes FOR UPDATE
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "he_pacotes_delete" ON he_pacotes;
CREATE POLICY "he_pacotes_delete" ON he_pacotes FOR DELETE
    USING (user_belongs_to_escola(escola_id));

DROP POLICY IF EXISTS "he_pacote_itens_select" ON he_pacote_itens;
CREATE POLICY "he_pacote_itens_select" ON he_pacote_itens FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM he_pacotes p
            WHERE p.id = pacote_id AND user_belongs_to_escola(p.escola_id)
        )
    );
DROP POLICY IF EXISTS "he_pacote_itens_insert" ON he_pacote_itens;
CREATE POLICY "he_pacote_itens_insert" ON he_pacote_itens FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM he_pacotes p
            WHERE p.id = pacote_id AND user_belongs_to_escola(p.escola_id)
        )
    );
DROP POLICY IF EXISTS "he_pacote_itens_update" ON he_pacote_itens;
CREATE POLICY "he_pacote_itens_update" ON he_pacote_itens FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM he_pacotes p
            WHERE p.id = pacote_id AND user_belongs_to_escola(p.escola_id)
        )
    );
DROP POLICY IF EXISTS "he_pacote_itens_delete" ON he_pacote_itens;
CREATE POLICY "he_pacote_itens_delete" ON he_pacote_itens FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM he_pacotes p
            WHERE p.id = pacote_id AND user_belongs_to_escola(p.escola_id)
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON he_unidades_organicas TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON he_cursos TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON he_pacotes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON he_pacote_itens TO authenticated;

COMMENT ON TABLE he_unidades_organicas IS 'IES: faculdades/institutos — CFP tipicamente não usa';
COMMENT ON TABLE he_cursos IS 'Cursos IES ou CFP (regime)';
COMMENT ON TABLE he_pacotes IS 'Pacote curricular por semestre (IES) ou fase (CFP)';
COMMENT ON TABLE he_pacote_itens IS 'UC/módulo do pacote — 1 professor_id obrigatório';
