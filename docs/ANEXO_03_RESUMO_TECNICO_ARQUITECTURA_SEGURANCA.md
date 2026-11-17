# Anexo 3 — Resumo Técnico da Arquitectura e Segurança

**Documento anexo à Carta de Apresentação**  
**EduGest Angola** · Horizonte Digital Angola, Lda. · Novembro de 2026  

Destinatários: equipas de TI, comissões de avaliação técnica e decisores que necessitam de uma visão clara da arquitectura, da segurança e da operação — **sem detalhe de exploração ofensiva**.

---

## 1. Visão geral

O EduGest Angola é uma aplicação **web em nuvem** (SaaS educativo), acedida por navegador. Não exige instalação local nas escolas.

| Dimensão | Escolha |
|----------|---------|
| Modelo | Multi-instituição (multi-tenant) com isolamento por escola e por órgão |
| Clientes | Escola, Professor, Secretário, Aluno, Encarregado, DME, DPE, SuperAdmin |
| Actualizações | Contínuas no servidor — a escola não gere versões de software |
| Disponibilidade | Acesso onde houver internet (desktop e mobile) |

---

## 2. Arquitectura lógica

```
┌─────────────────────────────────────────────┐
│  Utilizadores (navegador)                   │
│  Escola · Professor · Tutela · Família      │
└───────────────────┬─────────────────────────┘
                    │ HTTPS / TLS
┌───────────────────▼─────────────────────────┐
│  Frontend (SPA)                             │
│  React 18 · TypeScript · Tailwind CSS       │
│  Estado: React Query + Zustand              │
│  Hospedagem: Vercel                         │
└───────────────────┬─────────────────────────┘
                    │ API segura (JWT)
┌───────────────────▼─────────────────────────┐
│  Backend (BaaS)                             │
│  Supabase Auth · REST/RPC · Edge Functions  │
│  PostgreSQL + Row Level Security (RLS)      │
│  Storage (documentos / logos)               │
└─────────────────────────────────────────────┘
```

### 2.1 Camadas

| Camada | Responsabilidade |
|--------|------------------|
| **Apresentação** | Interfaces por perfil; validação de formulários; geração de PDF/Excel no cliente quando aplicável |
| **Aplicação / API** | Autenticação, regras de negócio, Edge Functions (Deno) para operações sensíveis ou longas |
| **Dados** | PostgreSQL relacional; políticas RLS por linha; auditoria de acções privilegiadas |
| **Integrações** | Pagamentos (transferência manual e/ou gateways); notificações; exportações documentais |

### 2.2 Princípios de desenho

- **Um dado, vários usos** — matrícula, nota, pauta, boletim e mapa partilham a mesma fonte.  
- **Separação de perfis** — menus e permissões condicionados ao tipo de utilizador.  
- **Isolamento territorial** — DME/DPE limitados ao município/província.  
- **Conformidade pedagógica angolana** — trimestres, escalas, documentos e DP 28/22.

---

## 3. Stack tecnológico (resumo)

| Componente | Tecnologia |
|------------|------------|
| Frontend | React 18, TypeScript, Tailwind CSS |
| Gestão de estado / dados remotos | Zustand, TanStack React Query |
| Backend / Auth / BD | Supabase (PostgreSQL, Auth JWT, Storage, Edge Functions) |
| Deploy frontend | Vercel |
| Protocolo | HTTPS com cabeçalhos de segurança (incl. CSP e HSTS em produção) |

---

## 4. Modelo multi-instituição e perfis

```
SuperAdmin
  └─ Direcção Provincial (província)
       └─ Direcção Municipal (município)
            └─ Escola (código único)
                 ├─ Professores / Secretários / Funcionários
                 └─ Alunos / Encarregados
```

| Controlo | Descrição |
|----------|-----------|
| `escola_id` / órgãos | Todas as entidades académicas amarradas à instituição correcta |
| Tipo de perfil | Escola, Professor, Secretário, Aluno, Encarregado, DME, DPE, SuperAdmin |
| Licença | Acesso da escola condicionado a licença activa (planos trimestral / semestral / anual) |
| Bloqueio institucional | Escola ou direcção podem ser bloqueadas / inactivadas pela operação |

---

## 5. Segurança

### 5.1 Autenticação e sessão

- Autenticação via **Supabase Auth** com **JWT**.  
- Recuperação de palavra-passe por email.  
- Convites controlados (professor, secretário) — o utilizador não se auto-provisione sem vínculo institucional.  
- Sessões inválidas quando a instituição está bloqueada, inactiva ou sem licença válida (conforme regras de negócio).

### 5.2 Autorização (Row Level Security)

O PostgreSQL aplica **RLS**: cada consulta só devolve linhas que o utilizador autenticado tem direito a ver.

Exemplos de garantias:

- Escola A **não** lê alunos, notas nem licenças da Escola B.  
- Professor só actua sobre **as suas** disciplinas/turmas.  
- DME/DPE limitados ao **território** atribuído.  
- Operações privilegiadas (preços, aprovação de assinaturas, auditoria) reservadas a **SuperAdmin**.

### 5.3 Protecção da aplicação

| Controlo | Objectivo |
|----------|-----------|
| HTTPS / TLS | Confidencialidade em trânsito |
| CSP + HSTS | Mitigar XSS e forçar transporte seguro |
| Sanitização HTML (DOMPurify) | Reduzir risco de conteúdo malicioso em HTML |
| Validação de fórmulas | Expressões de cálculo com whitelist de tokens |
| Storage com caminhos scoped | Logos / documentos associados ao utilizador/instituição |
| Auditoria SuperAdmin | Registo de acções sensíveis (aprovação/rejeição de assinaturas, preços, etc.) |

### 5.4 Postura de segurança (estado institucional)

A plataforma é objecto de **verificação defensiva contínua** (suite automatizada de controlos de isolamento, escalada de privilégios e higiene de configuração).  
Vulnerabilidades críticas identificadas em auditorias internas são corrigidas por migrações e endurecimento de políticas **antes** da exposição alargada.

> Relatórios técnicos internos de auditoria existem para a equipa de desenvolvimento; este anexo resume apenas a postura adequada a um destinatário institucional.

### 5.5 Privacidade e dados pessoais

- Dados escolares e de RH educativo tratados no âmbito do serviço contratado.  
- Acesso baseado na necessidade (perfil).  
- Recomendação às instituições: política interna de palavras-passe, não partilha de contas e desactivação de acessos de ex-colaboradores.

---

## 6. Disponibilidade, cópias de segurança e operação

| Tema | Abordagem |
|------|-----------|
| Hospedagem | Infraestrutura cloud gerida (frontend + backend) |
| Cópias de segurança | Backups da base de dados geridos pela plataforma de BD (Supabase) |
| Escalabilidade | Modelo serverless / managed — cresce com o número de escolas |
| Monitorização | Logs de aplicação, auditoria administrativa e métricas de utilização |
| Recuperação | Restauro a partir de backup conforme procedimentos da operação |

---

## 7. Integrações e extensibilidade

| Área | Estado / capacidade |
|------|---------------------|
| Pagamentos de licença | Transferência manual com comprovativo; preparação para gateways (ex.: ProxyPay, AppyPay, EMIS GPO) |
| Exportação documental | PDF / Excel (pautas, boletins, fichas de desempenho) |
| Notificações | Sino interno na aplicação |
| Tutela | Módulos DME/DPE com circulares, supervisão e relatórios |

Integrações adicionais com sistemas externos da Administração da Educação podem ser avaliadas em projecto específico (escopo, APIs e segurança).

---

## 8. Requisitos mínimos para a instituição cliente

| Requisito | Mínimo recomendado |
|-----------|--------------------|
| Ligação à Internet | Estável; banda adequada a navegação web |
| Dispositivos | PC ou portátil para lançamento intensivo de notas; tablets/telemóveis para consulta |
| Navegador | Versão actual de Chrome, Edge, Firefox ou Safari |
| Competências | Utilizador final: formação rápida; TI local: apoio a rede e contas de email |
| Organização | Responsável pela conta Escola + ponto focal pedagógico |

---

## 9. Modelo de adopção técnica (resumo)

1. Cadastro da escola / órgão e validação institucional.  
2. Activação da **licença**.  
3. Configuração de cabeçalho oficial, templates e ano lectivo.  
4. Importação ou criação de professores, turmas e alunos.  
5. Formação (tutoriais + acompanhamento Horizonte Digital).  
6. Arranque em produção no trimestre / ano em curso.  
7. Suporte evolutivo e actualizações sem reinstalação.

---

## 10. Limitações e dependências honestas

- Dependência de **conectividade** à Internet.  
- Qualidade dos resultados depende da **qualidade dos dados** introduzidos pela escola.  
- Alguns fluxos de pagamento online podem estar em modo manual até activação completa do gateway escolhido.  
- Personalizações profundas (marca branca total, integrações legacy) tratam-se como **projecto** (ver Anexo 4).

---

## 11. Contacto técnico

Para esclarecimentos de arquitectura, segurança ou piloto técnico:

**Horizonte Digital Angola, Lda.**  
comercial@horizontedigital.ao · support@edugest.ao · +244 900 000 000  

---

*Anexo 3 da Carta de Apresentação — EduGest Angola.  
Horizonte Digital Angola, Lda. — «Tecnologia ao serviço da Educação.»*  
*Documento de divulgação institucional — não substitui contrato, DPA nem relatório de auditoria interna completo.*
