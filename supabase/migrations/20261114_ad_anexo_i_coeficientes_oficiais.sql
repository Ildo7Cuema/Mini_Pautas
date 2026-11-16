-- ============================================
-- DP 28/22 — Alinhar catálogo ao Anexo I (p. 977)
-- Coeficiente de Reparação (CR) oficial
-- ============================================

COMMENT ON TABLE ad_indicadores_catalogo IS
    'Indicadores Anexo I DP 28/22 (DR I Série n.º 18/2022, p. 977). CF = Σ(graduação×CR) / Σ(CR); CR oficiais 0,1–0,3.';

-- a) Educador / Professor — CR Anexo I
UPDATE ad_indicadores_catalogo SET
    nome = 'Qualidade do processo de Ensino e Aprendizagem',
    coeficiente_ponderacao = 0.2,
    ordem = 1,
    ativo = true
WHERE instrumento_codigo = 'FICHA_DOCENTE' AND codigo = 'QUALIDADE_EA';

UPDATE ad_indicadores_catalogo SET
    nome = 'Progresso do aluno ou desenvolvimento do aluno',
    coeficiente_ponderacao = 0.3,
    ordem = 2,
    ativo = true
WHERE instrumento_codigo = 'FICHA_DOCENTE' AND codigo = 'PROGRESSO_ALUNO';

UPDATE ad_indicadores_catalogo SET
    nome = 'Responsabilidade',
    coeficiente_ponderacao = 0.2,
    ordem = 3,
    ativo = true
WHERE instrumento_codigo = 'FICHA_DOCENTE' AND codigo = 'RESPONSABILIDADE';

UPDATE ad_indicadores_catalogo SET
    nome = 'Aperfeiçoamento profissional e inovação pedagógica',
    coeficiente_ponderacao = 0.1,
    ordem = 4,
    ativo = true
WHERE instrumento_codigo = 'FICHA_DOCENTE' AND codigo = 'APERFEICOAMENTO';

UPDATE ad_indicadores_catalogo SET
    nome = 'Relações Humanas',
    coeficiente_ponderacao = 0.2,
    ordem = 5,
    ativo = true
WHERE instrumento_codigo = 'FICHA_DOCENTE' AND codigo = 'RELACOES_HUMANAS';

-- b) Técnico / Admin — CR 0,1 cada (Anexo I)
UPDATE ad_indicadores_catalogo SET
    coeficiente_ponderacao = 0.1,
    ativo = true
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN'
  AND codigo IN (
    'ANALISE_PROFISSIONAL',
    'INTERESSE',
    'CONHECIMENTOS',
    'ORGANIZACAO',
    'SIGILO',
    'CRIATIVIDADE',
    'RELACIONAMENTO',
    'ATENCAO',
    'PONTUALIDADE_ASSIDUIDADE',
    'DISCIPLINA'
  );

UPDATE ad_indicadores_catalogo SET nome = 'Capacidade de análise profissional', ordem = 1
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'ANALISE_PROFISSIONAL';
UPDATE ad_indicadores_catalogo SET nome = 'Interesse', ordem = 2
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'INTERESSE';
UPDATE ad_indicadores_catalogo SET nome = 'Conhecimentos ligados ao trabalho', ordem = 3
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'CONHECIMENTOS';
UPDATE ad_indicadores_catalogo SET nome = 'Organização', ordem = 4
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'ORGANIZACAO';
UPDATE ad_indicadores_catalogo SET nome = 'Sigilo Profissional', ordem = 5
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'SIGILO';
UPDATE ad_indicadores_catalogo SET nome = 'Criatividade', ordem = 6
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'CRIATIVIDADE';
UPDATE ad_indicadores_catalogo SET nome = 'Relacionamento interpessoal', ordem = 7
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'RELACIONAMENTO';
UPDATE ad_indicadores_catalogo SET nome = 'Atenção', ordem = 8
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'ATENCAO';
UPDATE ad_indicadores_catalogo SET nome = 'Pontualidade e Assiduidade', ordem = 9
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'PONTUALIDADE_ASSIDUIDADE';
UPDATE ad_indicadores_catalogo SET nome = 'Disciplina', ordem = 10
WHERE instrumento_codigo = 'FICHA_TECNICO_ADMIN' AND codigo = 'DISCIPLINA';

UPDATE ad_instrumentos_catalogo SET
    anexo_ref = 'Anexos II (trimestral) e III (anual)',
    nome = 'Ficha de avaliação — Educador de Infância / Professor',
    descricao = 'Indicadores e CR do Anexo I a); fichas Anexos II–III (Art. 17.º n.º 3)'
WHERE codigo = 'FICHA_DOCENTE';

UPDATE ad_instrumentos_catalogo SET
    anexo_ref = 'Anexo IV',
    nome = 'Ficha de avaliação — Técnico Pedagógico / Especialista de Administração',
    descricao = 'Indicadores e CR do Anexo I b); ficha Anexo IV (Art. 17.º n.º 3)'
WHERE codigo = 'FICHA_TECNICO_ADMIN';
