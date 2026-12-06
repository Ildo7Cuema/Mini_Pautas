-- ============================================
-- Horários semanais (MED + IES/CFP)
-- Grelhas com blocos, disciplinas/UCs e professores
-- Aditivo — não altera schema MED/HE existente.
-- ============================================

CREATE TABLE IF NOT EXISTS horario_escola_config (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    dias_lectivos SMALLINT[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5]::SMALLINT[],
    duracao_bloco_minutos SMALLINT NOT NULL DEFAULT 45
        CHECK (duracao_bloco_minutos IN (45, 50)),
    intervalo_minutos SMALLINT NOT NULL DEFAULT 5
        CHECK (intervalo_minutos >= 0 AND intervalo_minutos <= 30),
    inicio_manha TIME NOT NULL DEFAULT '07:30',
    fim_manha TIME NOT NULL DEFAULT '12:30',
    inicio_tarde TIME NOT NULL DEFAULT '13:00',
    fim_tarde TIME NOT NULL DEFAULT '17:30',
    inicio_noite TIME NOT NULL DEFAULT '18:00',
    fim_noite TIME NOT NULL DEFAULT '21:30',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT horario_escola_config_unique_escola UNIQUE (escola_id),
    CONSTRAINT horario_escola_config_dias_validos CHECK (
        cardinality(dias_lectivos) > 0
        AND dias_lectivos <@ ARRAY[1, 2, 3, 4, 5, 6]::SMALLINT[]
    )
);

CREATE INDEX IF NOT EXISTS idx_horario_escola_config_escola
    ON horario_escola_config(escola_id);

CREATE TABLE IF NOT EXISTS horario_grelhas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    escola_id UUID NOT NULL REFERENCES escolas(id) ON DELETE CASCADE,
    ano_lectivo TEXT NOT NULL,
    periodo SMALLINT NOT NULL CHECK (periodo BETWEEN 1 AND 3),
    ambito TEXT NOT NULL CHECK (ambito IN ('MED', 'HE')),
    turma_id UUID REFERENCES turmas(id) ON DELETE CASCADE,
    pacote_id UUID REFERENCES he_pacotes(id) ON DELETE CASCADE,
    turno TEXT NOT NULL CHECK (turno IN ('manhã', 'tarde', 'noite')),
    estado TEXT NOT NULL DEFAULT 'RASCUNHO'
        CHECK (estado IN ('RASCUNHO', 'PUBLICADO')),
    ordem_disciplinas JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT horario_grelhas_ambito_refs CHECK (
        (ambito = 'MED' AND turma_id IS NOT NULL AND pacote_id IS NULL)
        OR (ambito = 'HE' AND pacote_id IS NOT NULL AND turma_id IS NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_horario_grelhas_med_unique
    ON horario_grelhas(turma_id, ano_lectivo, periodo, turno)
    WHERE ambito = 'MED' AND turma_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_horario_grelhas_he_unique
    ON horario_grelhas(pacote_id, turno)
    WHERE ambito = 'HE' AND pacote_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_horario_grelhas_escola
    ON horario_grelhas(escola_id);
CREATE INDEX IF NOT EXISTS idx_horario_grelhas_turma
    ON horario_grelhas(turma_id) WHERE turma_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_horario_grelhas_pacote
    ON horario_grelhas(pacote_id) WHERE pacote_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS horario_slots (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    grelha_id UUID NOT NULL REFERENCES horario_grelhas(id) ON DELETE CASCADE,
    dia_semana SMALLINT NOT NULL CHECK (dia_semana BETWEEN 1 AND 6),
    indice_bloco SMALLINT NOT NULL CHECK (indice_bloco >= 0),
    hora_inicio TIME NOT NULL,
    hora_fim TIME NOT NULL,
    disciplina_id UUID REFERENCES disciplinas(id) ON DELETE SET NULL,
    pacote_item_id UUID REFERENCES he_pacote_itens(id) ON DELETE SET NULL,
    professor_id UUID NOT NULL REFERENCES professores(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT horario_slots_unique_cell UNIQUE (grelha_id, dia_semana, indice_bloco),
    CONSTRAINT horario_slots_hora_ordem CHECK (hora_fim > hora_inicio),
    CONSTRAINT horario_slots_ref_disciplina_ou_item CHECK (
        (disciplina_id IS NOT NULL AND pacote_item_id IS NULL)
        OR (pacote_item_id IS NOT NULL AND disciplina_id IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_horario_slots_grelha ON horario_slots(grelha_id);
CREATE INDEX IF NOT EXISTS idx_horario_slots_professor ON horario_slots(professor_id);
CREATE INDEX IF NOT EXISTS idx_horario_slots_disciplina ON horario_slots(disciplina_id)
    WHERE disciplina_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_horario_slots_pacote_item ON horario_slots(pacote_item_id)
    WHERE pacote_item_id IS NOT NULL;

-- updated_at triggers
DROP TRIGGER IF EXISTS update_horario_escola_config_updated_at ON horario_escola_config;
CREATE TRIGGER update_horario_escola_config_updated_at
    BEFORE UPDATE ON horario_escola_config
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_horario_grelhas_updated_at ON horario_grelhas;
CREATE TRIGGER update_horario_grelhas_updated_at
    BEFORE UPDATE ON horario_grelhas
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_horario_slots_updated_at ON horario_slots;
CREATE TRIGGER update_horario_slots_updated_at
    BEFORE UPDATE ON horario_slots
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- RLS
ALTER TABLE horario_escola_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE horario_grelhas ENABLE ROW LEVEL SECURITY;
ALTER TABLE horario_slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "horario_config_select" ON horario_escola_config;
CREATE POLICY "horario_config_select" ON horario_escola_config FOR SELECT
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "horario_config_insert" ON horario_escola_config;
CREATE POLICY "horario_config_insert" ON horario_escola_config FOR INSERT
    WITH CHECK (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "horario_config_update" ON horario_escola_config;
CREATE POLICY "horario_config_update" ON horario_escola_config FOR UPDATE
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "horario_config_delete" ON horario_escola_config;
CREATE POLICY "horario_config_delete" ON horario_escola_config FOR DELETE
    USING (user_belongs_to_escola(escola_id));

DROP POLICY IF EXISTS "horario_grelhas_select" ON horario_grelhas;
CREATE POLICY "horario_grelhas_select" ON horario_grelhas FOR SELECT
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "horario_grelhas_insert" ON horario_grelhas;
CREATE POLICY "horario_grelhas_insert" ON horario_grelhas FOR INSERT
    WITH CHECK (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "horario_grelhas_update" ON horario_grelhas;
CREATE POLICY "horario_grelhas_update" ON horario_grelhas FOR UPDATE
    USING (user_belongs_to_escola(escola_id));
DROP POLICY IF EXISTS "horario_grelhas_delete" ON horario_grelhas;
CREATE POLICY "horario_grelhas_delete" ON horario_grelhas FOR DELETE
    USING (user_belongs_to_escola(escola_id));

DROP POLICY IF EXISTS "horario_slots_select" ON horario_slots;
CREATE POLICY "horario_slots_select" ON horario_slots FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM horario_grelhas g
            WHERE g.id = grelha_id AND user_belongs_to_escola(g.escola_id)
        )
        OR EXISTS (
            SELECT 1 FROM professores p
            WHERE p.id = professor_id AND p.user_id = auth.uid()
        )
    );
DROP POLICY IF EXISTS "horario_slots_insert" ON horario_slots;
CREATE POLICY "horario_slots_insert" ON horario_slots FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM horario_grelhas g
            WHERE g.id = grelha_id AND user_belongs_to_escola(g.escola_id)
        )
    );
DROP POLICY IF EXISTS "horario_slots_update" ON horario_slots;
CREATE POLICY "horario_slots_update" ON horario_slots FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM horario_grelhas g
            WHERE g.id = grelha_id AND user_belongs_to_escola(g.escola_id)
        )
    );
DROP POLICY IF EXISTS "horario_slots_delete" ON horario_slots;
CREATE POLICY "horario_slots_delete" ON horario_slots FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM horario_grelhas g
            WHERE g.id = grelha_id AND user_belongs_to_escola(g.escola_id)
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON horario_escola_config TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON horario_grelhas TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON horario_slots TO authenticated;

COMMENT ON TABLE horario_escola_config IS 'Configuração de dias lectivos e blocos horários por escola';
COMMENT ON TABLE horario_grelhas IS 'Grelha semanal de horário (MED=turma / HE=pacote)';
COMMENT ON TABLE horario_slots IS 'Célula da grelha: dia × bloco × disciplina/UC × professor';
