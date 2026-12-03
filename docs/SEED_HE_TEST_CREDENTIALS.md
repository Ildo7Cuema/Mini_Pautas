# Credenciais da Seed IES / CFP — EduGest Angola

Dados criados por `npm run seed:he`.  
**Apenas para desenvolvimento/testes.** Não usa em produção.  
Não altera a seed MED (`SEED-PRI/SEC/CMP`).

---

## Como executar

```bash
# Criar IES + CFP (admin, docentes/formadores, turmas, estudantes, notas, cursos HE)
npm run seed:he

# Recriar do zero (só instituições HE)
npm run seed:he -- --force

# Apagar só a seed HE
npm run seed:he:clean
```

Requisitos: `.env` com `SUPABASE_URL` (ou `VITE_SUPABASE_URL`) e `SUPABASE_SECRET_KEY` (ou `SUPABASE_SERVICE_ROLE_KEY`).  
Tabelas HE (`he_cursos`, `he_pacotes`, …) devem estar migradas.

---

## Palavra-passe comum

| Campo | Valor |
|--------|--------|
| **Password** | `SeedTest@2026!` |
| Domínio | `@seed.edugest.test` |
| Ano lectivo | `2026` |
| Estudantes / turma | **12** |

---

## 1. Instituto Superior Seed Luanda (IES)

| Campo | Valor |
|--------|--------|
| Nome | Instituto Superior Seed Luanda |
| Código | `SEED-IES-2026` |
| Perfil | **IES** (`tipo_instituicao`) |
| Natureza | Privada |
| Província / Município | Luanda / Ingombota |
| Unidade | Faculdade de Ciências Sociais e Tecnologias (FCST) |
| Turmas | Direito 1.º Ano A · Gestão 1.º Ano A · Informática 2.º Ano A |
| Estudantes | 36 (12 × 3) |
| Dados | UC + componentes AC/EX/NF · semestres 1–2 · `notas_finais` · pacotes HE publicados |

### Administrador

| Email | Password | Perfil |
|--------|----------|--------|
| `admin.ies@seed.edugest.test` | `SeedTest@2026!` | ESCOLA |

### Docentes

| Email | Password | Especialidade |
|--------|----------|----------------|
| `doc.ies.1@seed.edugest.test` | `SeedTest@2026!` | Direito Público |
| `doc.ies.2@seed.edugest.test` | `SeedTest@2026!` | Gestão e Contabilidade |
| `doc.ies.3@seed.edugest.test` | `SeedTest@2026!` | Informática / Engenharia |
| `doc.ies.4@seed.edugest.test` | `SeedTest@2026!` | Economia |

### O que testar (IES)

- Sidebar: Cursos, Pacotes, Inscrições, Trabalhos finais (sem Matrículas/Censo MED)
- Relatórios: **Pauta por UC**, **Histórico académico**, **Declaração de notas**
- Funcionários: Vice-Reitor(a) Académico / Administrativo, Secretário(a)-Geral
- Notas / mini-pauta com rótulos Semestre / Unidade Curricular

---

## 2. Centro de Formação Profissional Seed Lobito (CFP)

| Campo | Valor |
|--------|--------|
| Nome | Centro de Formação Profissional Seed Lobito |
| Código | `SEED-CFP-2026` |
| Perfil | **CFP** |
| Natureza | Privada |
| Província / Município | Benguela / Lobito |
| Unidade | Departamento de Formação Técnica (DFT) |
| Turmas / edições | Soldadura 2026/1 · Electricidade 2026/1 |
| Formandos | 24 (12 × 2) |
| Dados | Módulos + fases 1–2 · relatório apto/não apto · pacotes HE |

### Administrador

| Email | Password | Perfil |
|--------|----------|--------|
| `admin.cfp@seed.edugest.test` | `SeedTest@2026!` | ESCOLA |

### Formadores

| Email | Password | Especialidade |
|--------|----------|----------------|
| `form.cfp.1@seed.edugest.test` | `SeedTest@2026!` | Soldadura Industrial |
| `form.cfp.2@seed.edugest.test` | `SeedTest@2026!` | Electricidade Predial |
| `form.cfp.3@seed.edugest.test` | `SeedTest@2026!` | Segurança e Higiene |

### O que testar (CFP)

- Sidebar HE (Cursos / Pacotes / Inscrições) sem menus MED
- Relatórios: **Pauta de avaliação**, **Relatório do curso**, **Certificado de formação**
- Funcionários: Coordenador(a) Pedagógico, Director(a) Administrativo, Secretário(a) do Centro
- Labels Formador / Formando / Módulo / Fase

---

## Relação com a seed MED

| Script | Instituições |
|--------|----------------|
| `npm run seed:test` | Primária, Secundária, Complexo (MED) |
| `npm run seed:he` | IES + CFP |
| `npm run seed:test:clean` | Remove **toda** a seed `@seed.edugest.test` (inclui HE) |
| `npm run seed:he:clean` | Remove **só** `SEED-IES-2026` e `SEED-CFP-2026` |
