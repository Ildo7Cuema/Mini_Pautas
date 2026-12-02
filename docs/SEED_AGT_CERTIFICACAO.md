# Seed AGT — Facturas-Recibo para certificação de software

Ambiente de testes para o **credenciamento / validação** do EduGest Angola junto da AGT, limitado aos documentos de prestação de contas que a aplicação **imprime e exporta**: **Factura-Recibo (FR)** de propinas e o respectivo **SAF-T (AO)**.

Base normativa interna: `AGT_MODELO_FACTURA_RECIBO.md`, `AGT_CREDENCIAMENTO_PACOTE_SUBMISSAO.md` (checklist §8 — exemplares PDF + XML).

---

## Pré-requisito

Escolas `SEED-*` com alunos:

```bash
npm run seed:test -- --skip-notas
```

Credenciais: `docs/SEED_TEST_CREDENTIALS.md` (password `SeedTest@2026!`).

---

## Executar

```bash
# Emitir FR do mês anterior + mês actual (todas as escolas SEED-*)
npm run seed:agt

# Só uma escola
npm run seed:agt -- --escola=SEED-PRI-2026

# Recriar
npm run seed:agt -- --force

# Limpar apenas os FR desta seed (mantém escolas)
npm run seed:agt:clean
```

Requisitos `.env`: `SUPABASE_URL` / `VITE_SUPABASE_URL` e `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY`.

---

## O que é criado

Por cada escola seed:

| Item | Detalhe |
|------|---------|
| NIF demonstração | Em `escolas.configuracoes.nif` (ex.: `5417001001`) |
| `propinas_config` | Mensalidade AOA + meses lectivos do período |
| **5 FR** mês **anterior** | Métodos: numerário, transferência, depósito, Multicaixa, numerário |
| **5 FR** mês **actual** | Idem |
| **1 FR anulado** | Demo de anulação controlada (estado `anulado` / SAF-T status N) |
| **2 FR assinatura** | Licença EduGest (mês anterior + actual) — Subscrição → Imprimir FR |
| Tipo documento | `FR` (Factura-Recibo — pagamento no acto) |
| Hash / controlo | Gerados pelo trigger AGT (`hash`, `hash_control`) |
| **QR Code AGT** | URL Quiosque: `consultar-fe?emissor={NIF}&document={FR …}` |
| Manifesto | `docs/agt-certificacao-manifest.json` |

Valores de mensalidade (AOA): Primária `12000` · Secundária `25000` · Complexo `18000`.

Marker: `edugest-agt-cert-seed` (campo `observacao`).

---

## Como usar no processo AGT

1. **Imprimir FR de propinas:** login admin escola → Propinas → PDF Factura-Recibo.  
   Verificar: título FACTURA-RECIBO, NIF emitente, **QR Code AGT**, hash, controlo, menção de programa validado.  
   O QR deve abrir `quiosqueagt.minfin.gov.ao/.../consultar-fe?emissor=…&document=FR%20…`.
2. **Imprimir FR de assinatura:** Subscrição → Histórico → **Imprimir FR** (emitente Horizonte Digital, NIF `5000999900`).
3. **Exportar SAF-T (AO)** XML para o **mês anterior** e o **mês actual** (os FR anulados devem constar).
4. **Anexar** PDFs + XML ao dossier de submissão (`AGT_CREDENCIAMENTO_PACOTE_SUBMISSAO.md` §8).

Lista exacta de `numero_recibo` / `hash_control`: ver `docs/agt-certificacao-manifest.json` após a seed.

---

## Limpeza

- Só FR AGT: `npm run seed:agt:clean`
- Toda a seed de testes (escolas + FR): `npm run seed:test:clean`  
  (anula FR válidos antes de apagar — regra AGT de imutabilidade)

---

*Horizonte Digital Angola, Lda. — EduGest Angola · ambiente de testes*
