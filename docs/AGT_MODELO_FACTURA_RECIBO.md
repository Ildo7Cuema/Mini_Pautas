# Modelo de Factura-Recibo (FR) — AGT Angola · EduGest

**Objecto:** especificação de modelo próprio para o módulo de propinas, alinhado aos normativos da AGT.  
**Estado:** layout PDF e modal UI implementados (`receiptGenerator.ts`).  
**Data:** 30 de Novembro de 2026

---

## 1. Base normativa consultada

| Diploma / fonte | Relevância |
|-----------------|------------|
| **Decreto Presidencial n.º 71/25** (Regime Jurídico das Facturas) | Define factura-recibo, requisitos obrigatórios (art. 10.º), recibos (art. 6.º) e processamento por software validado |
| **Decreto Executivo n.º 683/25** | Facturação electrónica: estrutura JSON, séries AGT, QR / ATCUD (faseamento desde 2026) |
| **SAF-T (AO)** — esquema XSD | Código de tipo de documento **`FR`** = Factura/recibo |
| Regras de validação de software (MinFin / AGT) | Hash assinado, caracteres de controlo no impresso, menção «Processado por programa validado n.º …/AGT» |
| Pacote interno | `docs/AGT_CREDENCIAMENTO_PACOTE_SUBMISSAO.md` |

### Quando usar FR (não FT + RC)

| Situação | Documento AGT |
|----------|----------------|
| Cliente **paga no acto** (numerário, TPA, transferência já efectuada) | **Factura-recibo (FR)** |
| Cliente paga depois (crédito) | Factura (**FT**) e, no pagamento, recibo (**RC**) |

No EduGest, o registo de propina no modal «Registar pagamento» corresponde a pagamento no acto → o documento fiscal correcto é **FR**.

> O recibo autónomo (**RC**) é dispensado quando se emite FR (DP 71/25, art. 6.º n.º 2 a)).

---

## 2. Conteúdo obrigatório (DP 71/25, art. 10.º)

A factura-recibo deve cumprir **os mesmos requisitos** da factura (art. 10.º n.º 4):

| Alínea | Campo | No EduGest (proposta) |
|--------|--------|------------------------|
| a) | Nome, NIF, sede do **emitente** (escola) e do **adquirente** quando aplicável | Escola: `escolas.nome`, NIF da escola; Adquirente: encarregado / «Consumidor final» se particular sem NIF |
| b) | Numeração **sequencial e cronológica** por tipo e ano económico (séries permitidas) | Série `FR` + ano + sequência (ex.: `FR 2026/000001` ou manter `CODIGO-AA-NNNNNN` mapeado a FR no SAF-T) |
| c) | Discriminação do serviço, quantidades | «Propina / comparticipação — [Mês] [Ano]» · Qtd 1 |
| d) | Preço unitário e total em **Kz**, e **por extenso** | `valor` + utilitário `valorPorExtenso` |
| e)–f) | Taxa(s) de IVA e montante **ou** motivo legal de não liquidação | Regime escolar: indicar enquadramento / isenção com norma (a confirmar por contabilista da escola) |
| g) | Data, hora e local da prestação / disponibilização | `data_pagamento` + município/sede da escola |
| h) | Língua portuguesa | Sim |
| i) | Data de emissão | = data do documento |
| j) | Software validado AGT, **hash**, tipografia (se pré-impresso), n.º de validação | `hash`, `hash_control`, `sistema_certificado` (substituir placeholder após homologação) |

### Menções extra frequentes

- «Original» na 1.ª via; «2.ª via, em conformidade com a original» na reimpressão  
- Regime IVA («IVA — Regime Simplificado» / «IVA — Regime de Exclusão») quando aplicável  
- Controlo impresso: caracteres 1.º, 11.º, 21.º e 31.º do hash + «Processado por programa validado n.º XX/AGT/AAAA»  
- **QR Code AGT** nos documentos impressos (DE 683/25 / spec Quiosque): URL  
  `https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe?emissor={NIF}&document={nº}`  
  (espaços no nº → `%20`). Implementado em `agtQrCode.ts` + PDF FR (propinas e assinatura).  
- **ATCUD** — fase posterior à homologação FE completa

---

## 3. Modelo próprio proposto para o EduGest (layout)

A AGT **não publica um PDF anotado** de FR; define requisitos e, na FE, um JSON. O layout abaixo é o **modelo EduGest**, fiscalmente alinhado.

```
┌──────────────────────────────────────────────────────────────┐
│  [Logótipo]     NOME DA ESCOLA                               │
│                 NIF · Endereço · Telefone · Email            │
│──────────────────────────────────────────────────────────────│
│  FACTURA-RECIBO                                    FR         │
│  N.º FR 2026/000123          Data emissão: DD/MM/AAAA HH:MM  │
│  Série: A                    Local: [Município]              │
│──────────────────────────────────────────────────────────────│
│  ADQUIRENTE / ENCARREGADO                                    │
│  Nome: …                                                     │
│  NIF: … (ou «Consumidor final»)                              │
│  Aluno: [nome] · Proc. [n.º] · Turma: […]                    │
│──────────────────────────────────────────────────────────────│
│  Descrição                         Qtd   Preço      Total    │
│  Propina — Novembro 2026            1    X XXX,XX   X XXX,XX │
│──────────────────────────────────────────────────────────────│
│  Base tributável ……………  X XXX,XX Kz                          │
│  IVA (taxa / isenção) …  …                                   │
│  TOTAL A PAGAR ……………  X XXX,XX Kz  (por extenso: …)         │
│  Meio de pagamento: Numerário / Transferência / Depósito     │
│  Estado: PAGO (documento comprova o pagamento)               │
│──────────────────────────────────────────────────────────────│
│  Hash: [abreviado]   Controlo: A1B2                          │
│  Processado por programa validado n.º ___/AGT/____           │
│  [QR Code AGT → consulta FE: NIF emissor + n.º documento]    │
└──────────────────────────────────────────────────────────────┘
```

### Campos de sistema já existentes a reutilizar

| Campo BD / app | Uso no FR |
|----------------|-----------|
| `numero_recibo` | N.º do documento (evoluir série para formato FR) |
| `tipo_documento` | **`FR`** (deixar de usar `RG`) |
| `hash` / `hash_control` | Assinatura / controlo impresso |
| `sistema_certificado` | Menção de programa validado |
| `estado` `valido` \| `anulado` | Imutabilidade + anulação (não apagar) |
| `metodo_pagamento` | Meio de pagamento no FR |
| Cabeçalho escolar (`headerConfig`) | Identidade visual / órgão de tutela |

---

## 4. Tipos SAF-T (AO) a ter em conta no módulo

| Código | Nome | Uso EduGest |
|--------|------|-------------|
| **FR** | Factura/recibo | Pagamento de propina no acto (caso principal) |
| FT | Factura | Futuro: cobrança a crédito |
| RC | Recibo | Futuro: liquidação de FT |
| NC | Nota de crédito | Futuro: estorno formal (hoje: anulação &lt; 24 h) |

---

## 5. Fases de implementação recomendadas

1. **Já feito / imediato**  
   - Emitir `tipo_documento = 'FR'` no registo de pagamento  
   - Numeração única estável (`gerar_numero_recibo`)  
   - Hash encadeado + imutabilidade (já no trigger AGT)

2. **Layout FR (feito)**  
   - `receiptGenerator.ts` + modal alinhados ao modelo da secção 3  
   - Valor por extenso, adquirente/encarregado, original/2.ª via  
   - Título «FACTURA-RECIBO» / tipo `FR` / controlo AGT no rodapé

3. **Homologação AGT**  
   - Substituir placeholders `000/AGT/2024` / `n31.1/AGT20`  
   - Assinatura RSA real (chave privada só no servidor)  
   - Export SAF-T com `InvoiceType = FR`

4. **Facturação electrónica (DE 683/25)** — quando obrigatório para o perfil da escola  
   - Séries AGT, ATCUD, QR, JSON de comunicação

---

## 6. Notas importantes

- Este documento **não substitui** parecer contabilístico/fiscal da escola sobre IVA/isenção.  
- Modelos Word/Excel **não** são documentos fiscais válidos para quem está em software/FE certificado.  
- Fontes públicas de apoio: Lex.AO (DP 71/25), PwC Angola (FE), LookupTax (síntese IVA), XSD SAF-T(AO).

---

*Horizonte Digital Angola, Lda. — EduGest Angola*
