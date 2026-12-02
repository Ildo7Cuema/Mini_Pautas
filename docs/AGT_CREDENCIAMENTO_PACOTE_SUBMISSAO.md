# Pacote de Submissão — Credenciamento de Software junto da AGT

**Produto:** EduGest Angola  
**Produtor / Software House:** Horizonte Digital Angola, Lda.  
**Destinatário:** Administração Geral Tributária (AGT) — República de Angola  
**Objecto:** Credenciamento / validação de programa de emissão de documentos fiscais (módulo financeiro escolar — recibos de propinas) e conformidade SAF-T (AO)  
**Data do dossier:** Novembro de 2026  
**Classificação:** Documentação oficial de submissão (contém apenas chave **pública**)

> **Importante:** este pacote **não inclui** a chave privada RSA. A chave privada permanece sob custódia exclusiva da Horizonte Digital Angola, Lda., em ambiente de secrets do servidor, e **nunca** é enviada à AGT nem a clientes.

---

## 1. Índice do pacote

| # | Elemento | Ficheiro / localização |
|---|----------|------------------------|
| A | Formulário de identificação (preencher com dados oficiais) | Secção 2 deste documento |
| B | Descrição técnica do software e conformidade AGT | Secções 3–5 |
| C | Chave pública RSA (PEM / SPKI) | [`AGT_CHAVE_PUBLICA_RSA.pem`](./AGT_CHAVE_PUBLICA_RSA.pem) + Secção 6 |
| D | Declaração de custódia da chave privada | Secção 7 |
| E | Resumo de arquitectura e segurança (anexo técnico) | [`ANEXO_03_RESUMO_TECNICO_ARQUITECTURA_SEGURANCA.md`](./ANEXO_03_RESUMO_TECNICO_ARQUITECTURA_SEGURANCA.md) |
| F | Carta de apresentação institucional (contexto do produtor) | [`CARTA_APRESENTACAO_EDUGEST.md`](./CARTA_APRESENTACAO_EDUGEST.md) |
| G | Checklist de anexos administrativos | Secção 8 |

---

## 2. Identificação do produtor e do produto

> Campos marcados com **〔preencher〕** devem ser substituídos pelos dados oficiais do registo comercial / NIF antes do envio formal à AGT.

### 2.1 Software House

| Campo | Valor |
|-------|-------|
| Firma | Horizonte Digital Angola, Limitada |
| Nome comercial | Horizonte Digital |
| NIF | **〔preencher〕** |
| Número de registo comercial | **〔preencher〕** |
| Sede | **〔preencher — morada oficial〕** |
| Município / Província | Luanda |
| País | Angola (AO) |
| Email institucional | **〔preencher〕** |
| Telefone | **〔preencher〕** |
| Representante legal / técnico | **〔preencher — nome e cargo〕** |
| Contacto técnico AGT | **〔preencher〕** |

### 2.2 Software a credenciar

| Campo | Valor |
|-------|-------|
| Nome do produto | EduGest Angola |
| Nome curto / ProductID (SAF-T) | `EduGest/AO` |
| Versão actual | `1.0.0` |
| Tipo de aplicação | Software em nuvem (SaaS) — emissão de recibos escolares e exportação SAF-T (AO) |
| Âmbito fiscal relevante | Documentos de recebimento (propinas / mensalidades escolares); cadeia de hash; imutabilidade; anulação controlada; exportação SAF-T AO 1.01_01 |
| Número de validação AGT | *A atribuir pela AGT* — placeholder actual no sistema: `000/AGT/2024` (substituir após homologação) |
| Menção nos documentos | Após homologação: `Processado por programa válido n.º XX/AGT/AAAA` |

### 2.3 Modelo de disponibilização

| Aspecto | Descrição |
|---------|-----------|
| Instalação | Sem instalação local nas escolas — acesso via navegador (HTTPS) |
| Multi-instituição | Sim — isolamento por escola (multi-tenant) |
| Controlo de versões | Actualizações centralizadas no servidor; a instituição não gere builds locais |
| Dados fiscais | Persistidos em PostgreSQL com políticas de acesso (RLS) e auditoria |

---

## 3. Enquadramento funcional (módulo fiscal)

O EduGest Angola é uma plataforma de gestão educacional. O módulo objecto deste credenciamento é o **financeiro escolar**, nomeadamente:

1. **Emissão de recibos de propinas** (número sequencial por escola).  
2. **Hash encadeado** por documento (integridade e encadeamento).  
3. **Código de controlo** (`hash_control` — primeiros caracteres do hash).  
4. **Imutabilidade** de recibos em estado `valido` (alteração/eliminação bloqueadas).  
5. **Anulação** apenas por fluxo controlado (motivo, data, utilizador).  
6. **Exportação SAF-T (AO)** em XML (`AuditFile` versão `1.01_01`).  
7. **Rodapé técnico no PDF** do recibo: hash, controlo e menção de programa válido.

### 3.1 Campos de conformidade por recibo

| Campo | Função |
|-------|--------|
| `numero_recibo` | Identificador sequencial do documento |
| `hash` | Hash SHA-1 da cadeia canónica do documento |
| `hash_control` | Prefixo de verificação impresso no recibo |
| `estado` | `valido` \| `anulado` |
| `sistema_certificado` | Menção do programa / n.º de validação AGT |
| `tipo_documento` | Tipificação do documento emitido |
| `motivo_anulacao` / `data_anulacao` / `anulado_por` | Trilho de anulação |

### 3.2 Cadeia canónica de hash (resumo)

Formato lógico utilizado na geração do hash encadeado:

```text
DataPagamento;DataReferencia;NumeroRecibo;ValorBruto;HashAnterior
```

- Algoritmo de digest da cadeia: **SHA-1** (hex).  
- Documento inicial: hash anterior = sequência de zeros (40 caracteres).  
- Assinatura assimétrica RSA (chave deste dossier): prevista para reforço / homologação — a chave **pública** é a submetida neste pacote; a **privada** não acompanha.

---

## 4. Conformidade SAF-T (AO)

| Elemento SAF-T | Valor / comportamento |
|----------------|------------------------|
| Namespace | `urn:OECD:StandardAuditFile-Tax:AO_1.01_01` |
| `AuditFileVersion` | `1.01_01` |
| `CurrencyCode` | `AOA` |
| `ProductID` | `EduGest/AO` |
| `ProductVersion` | `1.0.0` |
| `SoftwareValidationNumber` | Substituir pelo n.º oficial após decisão AGT |
| `ProductCompanyTaxID` | NIF da software house / entidade certificada (**〔preencher〕**) |
| Exportação | XML gerado a partir dos recibos do período seleccionado |

---

## 5. Controlos de integridade e segurança (resumo)

| Controlo | Descrição |
|----------|-----------|
| Imutabilidade | Recibos `valido` não podem ser apagados nem ter campos fiscais alterados |
| Anulação | Operação explícita com motivo e rastreio |
| Auditoria | Registo de eventos sobre pagamentos / operações sensíveis |
| Isolamento | RLS por escola — uma instituição não acede aos recibos de outra |
| Transporte | HTTPS / TLS |
| Segredos | Chave privada RSA e credenciais de serviço apenas em secrets do backend — nunca no frontend |

Detalhe arquitectónico: ver Anexo 3 da Carta de Apresentação.

---

## 6. Chave pública RSA (submissão à AGT)

### 6.1 Metadados criptográficos

| Atributo | Valor |
|----------|-------|
| Algoritmo | RSA |
| Tamanho | 2048 bits |
| Formato | SubjectPublicKeyInfo (PEM) — `BEGIN PUBLIC KEY` |
| Utilização pretendida | Verificação de assinaturas / credenciamento do software perante a AGT |
| Ficheiro anexo | `docs/AGT_CHAVE_PUBLICA_RSA.pem` |
| Fingerprint SHA-256 (DER/SPKI) | `6F:83:EF:F5:6A:1F:93:15:75:18:C8:37:C0:E6:99:38:0B:08:3D:98:88:02:C1:9C:C0:F0:19:D3:47:47:99:EE` |
| Fingerprint SHA-1 (DER/SPKI) | `E3:35:A2:43:19:B3:94:3D:6E:20:CC:1B:81:D9:9F:74:7C:2F:07:95` |

### 6.2 Chave pública (PEM)

```
-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjqPkJyqf02H89Q9Sbntq
FBKGaiKXp/MPapyoJnYzR/ywPRnVzp6qH2icGrzGWQ1B+X3Bb016kB82Vcw5OvXT
5aSS/huxB8b9GWMHkQ1pSOiVDXL1aI7XbeZsLFRjDaYlUPs+UVwTAKeiS5qB3vhc
Qi8EILQQeID0tDpcRvFOWNA43IunLEbpKhvHd0a/PmH3Xr+sNkVGr8A1ZnnI/lQz
FccrDAAsnHKICoo2ZcYCWGTwZGztKxcXuuZr4en6KUs5zu3btcM28l6h6fygnsWM
PTnYZrPLG2vWQ0FoEH6XK3NasJ/J/k0/+DxE8SxOLL/fsAK0Rqj7QJhemQVgi1iE
uwIDAQAB
-----END PUBLIC KEY-----
```

---

## 7. Declaração de custódia da chave privada

A **Horizonte Digital Angola, Lda.** declara que:

1. Gerou (ou detém) o par de chaves RSA correspondente à chave pública acima.  
2. A **chave privada** é mantida sob controlo exclusivo da empresa, em armazenamento seguro (secrets de servidor / cofre), com acesso restrito à equipa técnica autorizada.  
3. A chave privada **não** é distribuída a clientes, escolas, parceiros nem incluída em repositórios públicos ou pacotes de instalação de utilizador final.  
4. Em caso de compromisso da chave privada, a empresa compromete-se a **revogar / regenerar** o par, notificar a AGT e actualizar o credenciamento conforme procedimentos aplicáveis.  
5. Após atribuição do número de validação AGT, a menção nos documentos e no SAF-T será actualizada para o formato oficial.

| Campo | Assinatura |
|-------|------------|
| Nome do representante | **〔preencher〕** |
| Cargo | **〔preencher〕** |
| Local e data | Luanda, ____ / ____ / ________ |
| Assinatura | _______________________________ |

---

## 8. Checklist de anexos administrativos (antes do protocolo)

Marcar quando estiver pronto:

- [ ] NIF e certidão comercial actualizados na Secção 2  
- [ ] Morada e contactos oficiais  
- [ ] Representante legal identificado  
- [ ] Chave pública PEM anexada (`AGT_CHAVE_PUBLICA_RSA.pem`)  
- [ ] Fingerprints conferidos com o ficheiro PEM  
- [ ] Cópia do certificado de registo / alvará (se exigido pelo balcão AGT)  
- [ ] Documento de identificação do representante (se exigido)  
- [ ] Descrição funcional / manual resumido do módulo de recibos (pode extrair-se do Anexo 2)  
- [ ] Exemplares de Factura-Recibo PDF (hash + controlo visíveis) — ambiente de testes (`npm run seed:agt` → ver `SEED_AGT_CERTIFICACAO.md` e `agt-certificacao-manifest.json`)  
- [ ] Exemplo SAF-T (AO) XML de teste (exportar mês anterior + mês actual após a seed AGT)  
- [ ] Declaração da Secção 7 assinada  
- [ ] Confirmação interna: chave privada **não** está neste pacote nem em email/chat

---

## 9. Pedido formal (texto-base)

> À Administração Geral Tributária (AGT)  
>  
> A Horizonte Digital Angola, Lda., vem por este meio solicitar o **credenciamento / validação** do software **EduGest Angola** (versão 1.0.0), destinado à emissão de documentos de recebimento no âmbito da gestão escolar e à exportação de ficheiro SAF-T (AO), nos termos e procedimentos aplicáveis aos programas de faturação / software certificado.  
>  
> Junta-se a chave pública RSA (2048 bits) em formato PEM, a descrição técnica de conformidade, e os elementos de identificação do produtor.  
>  
> Solicitamos a atribuição do respectivo **número de validação** para menção nos documentos emitidos e no cabeçalho SAF-T.  
>  
> Com os melhores cumprimentos,  
> Horizonte Digital Angola, Lda.

---

## 10. Notas internas (não enviar à AGT)

- Placeholder actual no código: `SoftwareValidationNumber=000/AGT/2024` e menção `Processado por programa válido n31.1/AGT20` — **substituir** após decisão oficial.  
- O hash encadeado em produção está activo; a integração completa da **assinatura RSA** com esta chave pública deve ser activada no backend (secrets) numa fase seguinte — não faz parte deste envelope de submissão.  
- Se a chave privada foi exposta em canal inseguro (chat, email), **regenerar o par** antes da homologação em produção e actualizar este dossier com a nova pública.

---

*Documento preparado para o processo de credenciamento AGT do EduGest Angola.*  
*Horizonte Digital Angola, Lda. — «Tecnologia ao serviço da Educação.»*
