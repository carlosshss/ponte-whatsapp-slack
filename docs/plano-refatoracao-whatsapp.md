# Plano de refatoração — número de avisos → assistente pessoal conversacional

> Documento de planejamento (etapa 3 do planejamento da refatoração). **Somente leitura**: nada foi
> implementado nesta etapa; nenhum código foi alterado; nenhum commit foi feito.
>
> **Base:** `master` @ `dc7a87c` (15/12/2026). Referências `arquivo:linha` valem para essa versão.
> Worktree `C:\Users\Carlos Henrique\ponte-work\0007` está **714 commits atrás** — não usar como fonte.
> Snapshot somente-leitura: `AppData\Local\Temp\opencode\master-snapshot\src`.
>
> Documentos irmãos: [contexto-refatoracao-whatsapp.md](contexto-refatoracao-whatsapp.md) (arquitetura e
> regras) e [inventario-funcionalidades-whatsapp.md](inventario-funcionalidades-whatsapp.md) (inventário
> completo com referências).

---

## 1. Objetivo

Transformar o número de avisos de "balcão de comandos + caixa de avisos" em um **assistente pessoal
conversacional, inteligente e proativo**, **preservando todas as funcionalidades existentes e as
proteções de segurança**.

Critério de sucesso (o que o dono deve perceber):

1. Continua respondendo tudo o que responde hoje (nenhum comando some).
2. A conversa tem continuidade: entende "isso de ontem", "o que eu te falei da fatura", retoma assunto.
3. Notificações chegam agrupadas, priorizadas e no horário certo — menos ruído, nada se perde.
4. Respostas curtas, padronizadas e no mesmo padrão em qualquer módulo.
5. Operações sensíveis continuam exigindo confirmação humana (5 travas atuais intactas).
6. Custo de IA por mensagem é medido e limitado por canal.

---

## 2. Diagnóstico — problemas identificados e evidências

Legenda: **[C]** comprovado no código · **[H]** hipótese a verificar (produção/S20).

### 2.1 Arquitetura e manutenção

| # | Problema | Evidência |
|---|---|---|
| D1 | **`receberAviso` é um funil de 17+ ramificações num só função** (216 linhas, `ponte.js:2052-2268`), com ordem de checagens frágil: `claudePrimeiro` (`:2066`) decide **antes** das legendas (`:2114`) e do menu (`:2205`); trocar a ordem muda qual caminho vence | [C] `ponte.js:2052-2268` |
| D2 | **Múltiplos caminhos assíncronos "fire-and-forget"**: `agente.pedidoLivre(...).catch(...)` devolve `null` e responde depois (`ponte.js:2077,2084,2180,2207,2255`); o dono não recebe confirmação de aceitação nem número de pedido quando o caminho falha silenciosamente | [C] `ponte.js:2207-2215` |
| D3 | **Duas portas de resposta** convivem: `responderDireto` (direta, com trava de origem) e `avisos.enviar` (lotes/notificações). Misturar as duas quebra a garantia "resposta nunca cai no grupo" | [C] `avisos.js:86,460,516` |
| D4 | **Três fontes de verdade sobre "o que dá para pedir"**: `catalogo-comandos.js:9-21` (IA), `util.js textoAjuda` (`ajuda`) e as telas do `menu.js`. Sem teste que garanta que as três batem | [C] `catalogo-comandos.js:9`, `menu.js:173-261`, `util.js:610` |
| D5 | **Cadeia de 22 módulos em `||`** (`ponte.js:429-450`) + 6 tratamentos pré-cadeia (`:409-427`): o primeiro que devolver algo verdadeiro ganha; colisão de prefixos é resolvida por ordem, não por intenção | [C] `ponte.js:405-451` |
| D6 | Suíte com 4 falhas no `master` ao rodar no Windows (e 1 no worktree antigo) | [C] Windows: `teste-robo-aspirador.js:200`, `teste.js:5731`, `teste.js:6800`, `teste.js:8140` (**618 testes / 608 pass / 4 fail**, 507 s); worktree: `teste.js:4058` (244 pass / 1 fail). **[H]** parecem ambientes/Opus/timing — confirmar no S20 antes de tratar como regressão |

### 2.2 Experiência de conversa

| # | Problema | Evidência |
|---|---|---|
| D7 | **Não há histórico persistido da conversa do balcão**: o corpo das mensagens recebidas no número de avisos não é gravado em lugar nenhum (`registrarMensagem` só cobre contatos do `config.json`); a continuidade depende de `contexto-direto.js` com **TTL 30 min, 6 itens, 4 conversas** e some no reinício | [C] `contexto-direto.js:8`, `ponte.js:1259` |
| D8 | **"Não entendi" ainda é possível**: com `avisosOperacoes=false` o balcão cai em `menu.naoEntendi` (`ponte.js:2265`); e mesmo ligado, `menu.naoEntendi` é o fallback do fallback | [C] `ponte.js:2265` |
| D9 | **Respostas sem formato padronizado**: cada módulo monta seu texto (emojis, tamanho, estrutura diferentes); não existe guia de tom nem teto de tamanho por resposta | [C] — amostragem em `avisos.js:565`, `ponte.js:2134`, `caixa.js:40`, `grupos.js:37` |
| D10 | **Ruído de notificação**: o agrupamento de eventos repetidos (`notificacoes-agrupar.js`, janela 6 h) existe **só no painel**; no WhatsApp o agrupamento é apenas o lote do minuto — eventos do mesmo assunto em minutos diferentes viram várias mensagens | [C] `notificacoes-agrupar.js:12`, `avisos.js:544-562` |
| D11 | **Prioridade fixa e implícita**: `PRIVADOS = {banco, prazos, emails, empresas, resumos}` + "sem tipo = privado" (`avisos.js:261-263`); não há ordem de prioridade entre assuntos nem entre "urgente × informativo" | [C] `avisos.js:261-263` |
| D12 | **Silêncio por tipo adia, mas não resume**: no "não perturbe" os tipos adiáveis acumulam (`avisos-adiados.js`) e saem um a um ao liberar, sem digest | [C] `avisos-adiados.js:98`, `avisos.js:528-531` |
| D13 | **`avisos foto` é praticamente inalcançável**: o comando foi para o grupo "Meu", que está **aposentado** por padrão (`canal-dono.js:41` chamado em `ponte.js:1858`) — só funciona com `reativar grupo` | [C] `ponte.js:1858`, `canal-dono.js:41-47` |
| D14 | **Latência**: resposta passa por fila serial do Baileys (espaçamento 900 ms resposta / 4000 ms aviso, "digitando" proporcional) +, com Claude primeiro, por uma chamada de IA antes de qualquer ação — o "aceito" não é enviado antes da IA decidir | [C] `avisos-baileys.js:262-270`, `ponte.js:2204-2215` |
| D15 | **Resposta a erro é genérica e não aciona estado**: `⚠️ Não consegui confirmar o resultado (…) Confira o status antes de repetir` — sem dizer *qual* pedido nem oferecer comando pronto | [C] `avisos.js:158`, `ponte.js:2213` |

### 2.3 Tokens e custo

| # | Problema | Evidência |
|---|---|---|
| D16 | **Claude primeiro em toda mensagem de texto** (exceto `comi `) e em todo anexo: mesmo com `agenteModeloPedido=haiku`, é 1 chamada por mensagem, sem cache de intenção repetida | [C] `ponte.js:2204`, `util.js:972` |
| D17 | **Custo não é medido por canal**: `registros/uso.jsonl` guarda `{t, m, e, s, usd}` por chamada, mas não há origem/canal — não dá para responder "quanto custa o balcão" | [C] `rascunho.js:164` |
| D18 | Existe limite diário por motor (`PONTE_IA_*_LIMITE_DIARIO`) e pools (`limitador.js`), mas **não há orçamento por canal** (balcão × grupo × notificações) | [C] `ia-externa.js:53-64`, `limitador.js:11` |

### 2.4 Segurança (preservar; algumas lacunas a fechar)

| # | Proteção existente (preservar) | Lacuna (fechar numa rodada própria) |
|---|---|---|
| P1 | 5 travas de operação sensível: catálogo `CONFIRMAR`, `acoesComConfirmacao`, código de 8 hex/5 min, registro cifrado, consumo com revalidação | **[C]** Trava duplicada em dois lugares (`catalogo-comandos.js:28` + `agente.js:1248`): nova ação sensível que esqueça um dos dois escapa |
| P2 | Menu por toque com assinatura, confirmação de 2 h, voto só do dono | — |
| P3 | Compras com código preso ao hash do conteúdo e revalidação | — |
| P4 | Cofre AES-GCM + DPAPI; `senha`/`perfil` nunca saem | — |
| P5 | Painel: scrypt, bloqueio de login, TOTP, CSRF, reautenticação, auditoria, headers | **[C]** `/api/acao` e `/api/chat/limpar` **não** estão na lista de reautenticação (`painel-reautenticacao.js:6`) |
| P6 | Fila de avisos e autorizações cifradas (`PONTE_SENHA`) | **[C]** `.chave-memoria` criado em `memoria-preferencias.js:27-30` e **fora do `.gitignore`** |
| P7 | Webhook com HMAC + janela ±300 s + idempotência | — |
| P8 | Só o dono escreve no balcão (`ehDono` com LID+vínculo) | — |
| P9 | Texto de notificação redigido no histórico (`textoDoCartao` cobre senha/código/CPF/números ≥8) | **[C]** endereço/protocolo curto podem permanecer em claro em `estado.json` |
| P10 | — | **[C]** servidor local 3999 sem token (`/avisar`, `/reiniciar`, `/parar`, `/enviar-arquivo`); bind `127.0.0.1` é a única proteção (`ponte.js:999`) |
| P11 | — | **[C]** painel escuta `0.0.0.0` por padrão (`ponte.js:2533`) com cookie de 7 dias sem `Secure` em HTTP (`painel.js:13,592`) |
| P12 | — | **[C]** `s20-atualiza.js` escreve em `estado.json` (script solto de produção) |

### 2.5 Operação

- **[C]** Publicação só pela fila (`fila-publicacao.js` + `publicador-chat.js`), commit com
  `Pedido-do-dono:`; testes **no S20** (regra do `AGENTS.md` da versão master).
- **[C]** Neste Windows, `npm`/`codex` são `.ps1` bloqueados → usar `node teste.js` direto.
- **[H]** O que está no S20 pode estar à frente do Git (melhorias do grupo) — antes de cada rodada,
  comparar com o S20 (o `publicar.js` recusa se divergir).

---

## 3. Proposta de evolução (arquitetura alvo)

Princípio reitor: **nada é reescrito de uma vez; cada rodada é reversível, testada e publicável
separadamente** (fila de publicação). As 5 travas de segurança e o desfecho real de entrega
(`avisos | grupo | mudo | em espera | desconhecido`) são **invioláveis**.

### 3.1 Camadas alvo

```
                    ┌────────────────────────────────────────────┐
 WhatsApp/Baileys ─▶│ 1. TRANSPORTE (avisos-baileys.js)          │ inalterado
                    └───────────────┬────────────────────────────┘
                                    ▼
                    ┌────────────────────────────────────────────┐
                    │ 2. CANAL (avisos.js)                       │ entrega, lotes, fila,
                    │    inalterado em comportamento             │ preferências, desfechos
                    └───────────────┬────────────────────────────┘
                                    ▼
                    ┌────────────────────────────────────────────┐
                    │ 3. ROTEADOR DE ENTRADA (novo, puro)        │ extrai receberAviso:
                    │    classificar(msg) → rota                 │ mídia, voz, citação,
                    │    ordem declarativa + tabela de rotas      │ controle, confirmação,
                    │                                            │ intenção, cadeia, IA
                    └───────┬──────────────────────┬─────────────┘
                            ▼                      ▼
        ┌───────────────────────────┐   ┌──────────────────────────────┐
        │ 4a. INTENÇÃO DETERMINÍSTICA│  │ 4b. CONVERSA (IA)            │
        │  catálogo ÚNICO +         │  │  contexto: histórico          │
        │  cadeia (22 módulos)      │  │  persistido + memória +       │
        │  + intencoes.traduzir     │  │  preferências + orçamento     │
        └─────────────┬─────────────┘   └──────────────┬───────────────┘
                      ▼                                ▼
        ┌────────────────────────────────────────────────────────────┐
        │ 5. RESPOSTA (padrão único: título curto + corpo + ação)    │
        │    sempre por responderDireto; nunca no lote de avisos     │
        └────────────────────────────────────────────────────────────┘

  NORTE: 6. NOTIFICAÇÕES (motor de prioridade/agrupamento por assunto, digest, janelas)
         7. PAINEL (preferências completas, central, auditoria, métricas de custo/latência)
         8. SEGURANÇA (catálogo único de travas + lacunas P5–P12)
```

### 3.2 Decisões de projeto

| # | Decisão | Motivo |
|---|---|---|
| A | **Extrair o roteador sem mudar comportamento** (refactor puro + testes golden) | D1/D2: hoje é impossível testar cada rota isoladamente |
| B | **Catálogo único de comandos** como fonte de verdade (gera `ajuda`, o prompt da IA e valida o menu) | D4 |
| C | **Histórico da conversa do balcão persistido e cifrado** (janela rolante, TTL por assunto, retenção limitada) | D7, sem expor dado em claro |
| D | **Resposta ≠ notificação**: resposta sai na hora por `responderDireto`; notificação entra no motor de avisos | D3, garante "nunca cai no grupo" |
| E | **Agrupar por assunto no WhatsApp** (chave: assunto + janela), não só no painel | D10/D12 |
| F | **Roteamento de IA com orçamento**: cache de intenção repetida, gatilhos baratos primeiro, teto por canal | D16-D18 |
| G | **Tom fixo**: guia de resposta (máx. ~600 chars, 1 emoji de status, sempre com o próximo passo) | D9/D15 |
| H | **Confirmações continuam humanas**: 5 travas, unificadas num só registro de "ações sensíveis" | P1 |
| I | **Proatividade com freio**: alertas só nas janelas do dono, máx. N por dia, sempre com enquete de descarte | D12, sem virar spam |
| J | **Compatibilidade**: `avisosOperacoes`/`avisosClaudePrimeiro` continuam existindo como desligar a evolução | reversibilidade |

---

## 4. Inventário-resumo (ver inventário completo no doc irmão)

- **65 funcionalidades** mapeadas no número de avisos (lista na §8).
- **22 módulos** na cadeia + **6** tratamentos pré-cadeia (`ponte.js:409-450`).
- **10 tipos** de aviso (`avisos.js:20-25`) × 6 situações de entrega + `silencio/expirado/descartado`.
- **5 travas** de operação sensível + 12 telas de confirmação do menu.
- **3 portas** de entrada (balcão, grupo Meu [aposentado], painel) + Slack.

---

## 5. Plano de desenvolvimento por rodadas

> Cada rodada: objetivo → arquivos previstos → critérios de conclusão → testes → riscos.
> Regras globais de todas as rodadas (do `AGENTS.md`): branch próprio + worktree, suíte passando no
> **S20**, commit com `Pedido-do-dono:` quando o pedido é do dono, enfileirar com
> `node fila-publicacao.js enfileirar --quem <você> --commit <branch> --titulo "..."`, **nunca**
> reiniciar sem ok, **nunca** mexer em `estado.json`/`config.json` de produção para fazer teste passar.

### R1 — Rede de segurança e linha de base (sem mudar comportamento)
- **Objetivo:** garantir que qualquer mudança futura seja detectável.
- **Arquivos:** `teste.js` (+ testes novos), `ponte.js` (só se precisar expor pontos de teste), docs.
- **Ações:**
  1. Reproduzir no S20 as falhas `teste.js:6800` e `teste.js:8140` e classificar (regressão × ambiente).
  2. Corrigir/estabilizar o teste `teste.js:4058` (worktree) ou confirmar que já está corrigido no master.
  3. Criar **testes golden do balcão**: tabela de entrada esperada → rota escolhida (mídia, voz,
     citação, controle, confirmação, intenção, cadeia, IA), cobrindo as 17 ramificações de `receberAviso`.
  4. Instrumentar (log estruturado, sem novo comportamento visível): `rota`, `ms`, `origem`, `tokens`.
- **Critério de conclusão:** suíte 100% verde no S20; ≥1 teste por ramificação de `receberAviso`;
  relatório das 3 falhas classificado.
- **Testes:** `node teste.js` no S20; nova suíte de golden paths.

### R2 — Roteador de entrada extraído (refactor puro)
- **Objetivo:** transformar `ponte.js:2052-2268` numa tabela de rotas declarativa, **mesmo comportamento**.
- **Arquivos:** novo `roteador-avisos.js` (funções puras, sem WhatsApp/IA), `ponte.js` (delegar),
  `teste.js`.
- **Ações:** extrair cada ramificação (`:2053`…`:2267`) para uma função nomeada + tabela ordenada
  `{ quando, rota, assincrono }`; manter a ordem atual exatamente; `ponte.js:2052` vira montagem das
  dependências + chamada ao roteador.
- **Critério de conclusão:** diff de comportamento zero (golden paths da R1 idênticos); suíte verde;
  `ponte.js` perde ≥150 linhas; nenhuma rota nova.
- **Testes:** golden paths da R1 + suíte completa no S20.

### R3 — Memória e continuidade da conversa
- **Objetivo:** o balcão lembrar do que foi falado (D7).
- **Arquivos:** novo `conversa-avisos.js` (ou extensão de `contexto-direto.js`), `agente.js`
  (injeção de contexto), `avisos.js` (nada ou só chave de estado), `cripto.js` (reaproveitar cifragem),
  `teste.js`.
- **Ações:**
  1. Persistir rolante da conversa do balcão **cifrada** (reaproveitar padrão `PONTE_SENHA`, ex.:
     janela 40 turnos, TTL 7 dias, máx. 4 conversas abertas — parâmetros configuráveis).
  2. Recuperar por assunto: "aquela fatura", "o que combinamos do corte" → busca no rolante + `historico/`.
  3. Comandos já existentes continuam valendo: `limpar contexto`, `nova conversa`, `contextos recentes`.
  4. Expor no painel (só metadados + botão limpar; **nunca** conteúdo — regra do painel).
- **Critério de conclusão:** após reinício, "o que eu te falei sobre X" responde com o que X; `limpar
  contexto` apaga de verdade (teste); sem texto em claro no `estado.json`.
- **Testes:** round-trip cifrado, TTL, limpeza, limite de janela, "não vaza segredo" (busca por senha
  não devolve nada).

### R4 — Motor de notificações (prioridade, agrupamento, digest)
- **Objetivo:** menos ruído, nada perdido (D10, D11, D12).
- **Arquivos:** `avisos.js` (chave de lote + prioridade), `avisos-adiados.js`, `notificacoes-agrupar.js`
  (reaproveitar janela de 6 h), `caixa-avisos.js`, `ponte.js` (novas preferências), `menu.js` (telas),
  `painel.js`/`painel-web/app.js` (preferências), `teste.js`.
- **Ações:**
  1. Agrupar por **assunto** no WhatsApp (chave: categoria + janela, ex. 15 min) além do lote do minuto.
  2. Ordem de entrega explícita: `prazos/remedio > banco/empresas > agenda > emails > mercado/grupos/resumos/aparelho`.
  3. Digest: ao liberar o silêncio, enviar **um** resumo com o que acumulou (mantendo "não muda de destino").
  4. Preferências novas por assunto: `ligar aviso X`, janela de silêncio por tipo, "máx. N por dia".
  5. Manter: `PRIVADOS` nunca vai ao grupo; fila cifrada; desfechos reais.
- **Critério de conclusão:** teste de cenário "12 eventos em 20 min no silêncio → 1 digest + 0 perda";
  ordem de prioridade verificada por teste; nada muda de destino (testes existentes seguem verdes).
- **Testes:** novos de agrupamento/ordem/digest + suíte existente de `avisos.js` (linha de base).

### R5 — Respostas padronizadas + catálogo único
- **Objetivo:** D4, D9, D15.
- **Arquivos:** `catalogo-comandos.js` (vira fonte única), `util.js` (`textoAjuda`/`pedidoDeAjuda`
  gerados do catálogo), `menu.js` (validação das opções), `agente.js` (guia de tom no prompt),
  `teste.js`.
- **Ações:**
  1. Catálogo único com `{ comando, domínio, exemplo, onde_aparece: [ia, ajuda, menu] }`; `ajuda` e o
     prompt da IA são gerados dele; teste falha se opção do menu não existir no catálogo.
  2. Guia de resposta: máx. ~600 chars, 1 emoji de status, começar pela resposta, terminar pelo
     próximo passo ("mande *X*"); mensagens de erro sempre com o comando de recuperação.
  3. Unificar as duas travas de ação sensível (P1) num só registro consumido por `agente` e `catálogo`.
  4. Eliminar o caminho "não entendi" do balcão (D8): com `avisosOperacoes=false`, oferecer menu em vez
     de recusa seca (comportamento continua desligável pela flag).
- **Critério de conclusão:** teste de consistência catálogo×ajuda×menu verde; amostra de 20 respostas
  segue o guia; nenhuma ação sensível fora do registro único.
- **Testes:** consistência, limites de tamanho, prompt do guia (snapshot do system prompt).

### R6 — Roteamento de IA com orçamento (custo e latência)
- **Objetivo:** D16, D17, D18, D14.
- **Arquivos:** `agente.js` (`pedidoLivre`), `rascunho.js`/`ia-externa.js` (metadados de uso),
  `pedidos-diretos.js` (acknowledgment), `status-ia.js` (`uso` por canal), `ponte.js`, `teste.js`.
- **Ações:**
  1. Enviar **ack imediato** ("🔎 entendi, analisando…" ou o tempo estimado) antes da chamada de IA.
  2. Cache de intenção: mesma normalização em <N min → resposta em cache/mesmo caminho determinístico.
  3. Etiquetar `registros/uso.jsonl` com `origem` (balcão/grupo/painel/notificação) → `uso balcão`.
  4. Teto por canal (config, com default conservador) + aviso claro quando bater.
  5. Medir latência p50/p95 por rota (log da R1) e atacar as 3 mais lentas.
- **Critério de conclusão:** custo do balcão visível em `status`/painel; latência p95 da resposta direta
  medida e documentada; cache testado (não serve resposta velha para pedido novo).
- **Testes:** cache (acerto/erro/expiração), contagem de tokens por origem, orçamento.

### R7 — Proatividade e acompanhamento de assuntos
- **Objetivo:** virar assistente proativo sem virar spam (item I).
- **Arquivos:** `alertas-proativos.js`, `sugestoes-financeiras.js`, `acompanhamento.js`,
  `agente.js` (follow-up), `compromissos.js`, `ponte.js` (rotinas), `teste.js`.
- **Ações:**
  1. Assuntos abertos ("fatura da luz", "orçamento com a Nio") viram **follow-up**: a ponte retoma com
     pergunta/enquete quando há novidade ou quando vence prazo — reaproveitar `acompanhamento`.
  2. Alertas proativos com freio: janela do dono, máx. N/dia, sempre com enquete de descarte, entram
     no motor de prioridade da R4.
  3. Sugestões financeiras/orçamento só quando houver dado novo relevante (evitar recomendação repetida).
  4. Tudo configurável e visível no painel (liga/desliga por categoria).
- **Critério de conclusão:** teste de "1 dia simulado" com N alertas → respeita janela, teto e descarte;
  follow-up não repete a mesma pergunta 2×.
- **Testes:** freio, deduplicação, integração com digest da R4.

### R8 — Painel: controle completo do assistente
- **Objetivo:** item 4 do objetivo geral + lacuna `numeroAvisos`.
- **Arquivos:** `painel.js`, `painel-web/app.js`, `painel-casa.js`, `avisos.js` (expor estado),
  `ponte.js`, `teste.js`.
- **Ações:**
  1. Controle de **ligar/desligar o número inteiro** no painel (hoje só existe no WhatsApp, D-lacuna 4).
  2. Preferências completas: tipos, janelas, digest, orçamento de IA, follow-ups (R4/R6/R7).
  3. Central de notificações: já existe (`/api/notificacoes`, caixas) — adicionar filtro por assunto e
     "reenviar para o número".
  4. Métricas: latência, custo por canal, taxa de "não entendi", entregas (já há `resumoEntrega`).
  5. Auditoria de tudo que mexe em preferência (reaproveitar `auditoria-painel.js`).
- **Critério de conclusão:** ligar/desligar o número pelo painel reflete no WhatsApp com teste; payload de
  `/api/dados` cobre as novas preferências; sem expor conteúdo de conversa.
- **Testes:** endpoints (login+CSRF), espelho WhatsApp↔painel, ausência de conteúdo sensível no payload.

### R9 — Segurança: fechar lacunas (sem mudar UX)
- **Objetivo:** P5–P12.
- **Arquivos:** `painel-reautenticacao.js`, `painel.js`, `ponte.js` (token no 3999),
  `memoria-preferencias.js`/`.gitignore`, `avisos.js` (redação ampliada), `s20-atualiza.js`, `teste.js`.
- **Ações (cada uma com teste):**
  1. `/api/acao` e `/api/chat/limpar` → lista de reautenticação.
  2. Token interno no servidor 3999 (`/avisar`, `/reiniciar`, `/parar`, `/enviar-arquivo`, `/decidir`)
     — mesmo padrão de `zap.js`/`ia.js` (`timingSafeEqual`).
  3. `.chave-memoria` no `.gitignore` (+ varredura de arquivos semelhantes).
  4. Bind padrão `127.0.0.1` do painel (ou exigi-lo em config) e `Secure` no cookie quando houver proxy.
  5. Ampliar `textoDoCartao` (protocolos, e-mails, endereços) sem perder legibilidade.
  6. Mover `s20-atualiza.js` para `arquivo-morto/` (após ok — é script de produção).
  7. Unificar registro de ações sensíveis (já na R5) e teste que falha se ação nova não entrar nele.
- **Critério de conclusão:** checklist P1–P12 com status; nenhum teste novo dependente de "ambiente";
  zero mudança visível para o dono.
- **Testes:** um por item; suíte completa no S20.

### R10 — Consolidação, documentação e homologação
- **Objetivo:** fechar o ciclo e preparar homologação.
- **Arquivos:** `LEIAME.md` (§4b, §5q), `CONTEXTO-DEEPSEEK.md` (nova seção), `ARQUITETURA.md`,
  `docs/*` deste planejamento, `tarefas/T-XXXX.md` por rodada.
- **Ações:**
  1. Documentar cada rodada em `tarefas/` (formato do `AGENTS.md` §4) e no `CONTEXTO-DEEPSEEK.md`.
  2. Atualizar `ajuda`/`LEIAME` com as funcionalidades novas.
  3. Rodada de testes ao vivo com o dono (lista na §7).
  4. Publicar pela fila, uma rodada por publicação, com ok do dono quando aplicável.
- **Critério de conclusão:** documentação espelha o código; suíte verde; homologação do dono registrada.

### 5.1 Dependências entre rodadas

```
R1 ──▶ R2 ──▶ (R3, R4, R5 em paralelo, após R2)
R5 ──▶ R6 (catálogo/guia antes do orçamento)
R4 ──▶ R7 (motor de notificações antes da proatividade)
R6, R7 ──▶ R8 (painel mostra o que R4/R6/R7 criam)
R9 pode rodar a qualquer momento (não depende de R2-R8; ideal antes de R8)
R10 ──▶ publicação e homologação
```

---

## 6. Critérios globais de conclusão (valem para todas as rodadas)

1. **Nenhuma funcionalidade perdida**: os 65 itens da §8 continuam funcionando (teste automatizado por
   item ou rastreio manual documentado).
2. **Proteções intactas**: 5 travas, `PRIVADOS` sem desvio de destino, desfechos reais de entrega,
   só-dono no balcão, cifragem com `PONTE_SENHA`.
3. **Suíte verde no S20** (`node teste.js`), sem teste novo que falhe por "ambiente".
4. **Sem `console.log` de depuração** (usar `log` do projeto).
5. **Documentação atualizada** (`LEIAME.md`, `CONTEXTO-DEEPSEEK.md`, `ARQUITETURA.md`).
6. **Publicação só pela fila**, com `Pedido-do-dono:` quando o pedido é do dono; **nenhum reinício sem ok**.
7. **Zero alteração em `estado.json`/`config.json` de produção** para fazer teste passar.
8. Cada rodada entrega: diff (`git diff master...HEAD`), saída dos testes, "onde aparece para o dono" e
   "como testar manualmente".

---

## 7. Pendências que exigem homologação futura (itens do dono)

| Pendência | Origem | Depende de |
|---|---|---|
| Escanear QR do número de avisos e validar enquetes/foto/áudio/LID ao vivo | `IDEIAS-PENDENTES.md` §B19 | [DONO] |
| Testes ao vivo: resumo de grupos 21h, menções, comandos por voz, "salvar contato", `avisos foto`, avisos juntos | `IDEIAS-PENDENTES.md` atuações | [DONO] |
| `avisos foto` precisa do pacote `jimp` (`npm install jimp` no S20) | `IDEIAS-PENDENTES.md` | [DONO] ok + R-ligada ao D13 |
| Medir custo real Claude × ChatGPT × DeepSeek por canal | `IDEIAS-PENDENTES.md` §A17 | R6 |
| Painel: segundo fator (TOTP) e HTTPS antes de expor à internet | `IDEIAS-PENDENTES.md` §A5 | R9 |
| Confirmar se a voz do TTS (`/teste-voz`) está boa | `IDEIAS-PENDENTES.md` §A16 | [DONO] |
| Reciclagem automática do Chrome (medir 48 h em `zap/memoria.jsonl`) | `IDEIAS-PENDENTES.md` | [DONO] + dados |
| Google Maps (`mapas.chave`, `mapas.casa`) para "hora de sair" | `IDEIAS-PENDENTES.md` §B23 | [DONO] |
| Definir janela de silêncio e teto diário de notificações (valores reais) | este plano (R4/R7) | [DONO] |
| Aprovar o guia de tom (tamanho, emojis, tom) das respostas | este plano (R5) | [DONO] |
| Definir retenção do histórico da conversa do balcão (dias) | este plano (R3) | [DONO] |

---

## 8. As 65 funcionalidades do número de avisos (checklist de preservação)

**Canal e entrega (1–8):** 1 `avisos ligar/desligar` · 2 `avisos status` · 3 `avisos teste` ·
4 `avisos foto` (ver D13) · 5 `avisos lista` + ligar/desligar por tipo (10 tipos) · 6 `avisos todos
ligar/desligar` · 7 lote do minuto + deduplicação · 8 fila de reenvio cifrada + fallback ao grupo.

**Menu e toque (9–11):** 9 menu por toque (telas e formulários) · 10 enquetes de negócio (remédio,
água, empresas, pesquisa, corte, saída sem explicação…) · 11 persistência de enquetes após reinício.

**Entradas (12–19):** 12 texto · 13 áudio (transcrição) · 14 foto (nota/produto/comi/amazon/menu) ·
15 documento (`ler/resumir/investigar/guardar/nota`) · 16 contato vcard · 17 citação de arquivo ·
18 encaminhado (recusa orientada) · 19 grupos/contato direto de mercado (ofertas).

**Intenção e IA (20–27):** 20 `intencoes.traduzir` · 21 Claude primeiro (`pedidoLivre`) ·
22 consultas de WhatsApp (período) · 23 consulta bancária · 24 fila de pedidos (`pedido Wn`,
retomar/cancelar) · 25 autorizações (`confirmar/cancelar operação`) · 26 memória (`memorizar`,
`memória`) · 27 contexto/`limpar contexto`/`contextos recentes`.

**Agenda (28–33):** 28 `agenda`/`apaga N`/`resumo` · 29 lembretes naturais (`me lembra`) ·
30 `agendar` para contato · 31 prazos/aniversários/manutenções/reclamações · 32 `não perturbe` ·
33 remédio da manhã (enquete + repetição).

**Saúde (34–36):** 34 calorias (texto/foto/áudio, `comi`) · 35 água (enquete + meta) ·
36 metas e `refeições`/`desfaz`.

**Dinheiro (37–43):** 37 `saldo/extrato/assinaturas/mês a mês` · 38 `balanço` · 39 gastos
(`gastei`, `limite`, `categoria`, `explico`, `apaga gasto`) · 40 contas (`a pagar`, `nova conta`,
`paguei/recebi`, projeção) · 41 busca de faturas (e-mail/empresa/pedir conta) · 42 faturas recebidas
(passivo) · 43 energia/Pluggy.

**Casa e compras (44–51):** 44 estoque/lista de compras · 45 vigia de preço/`mercado`/`produtos` ·
46 ofertas e encartes (grupos, foto, `encarte fort`) · 47 carrinho Amazon/ML e comparação ·
48 encomendas/rastreio · 49 `histórico` (busca) · 50 `relatório`/`uso` (tokens) · 51 traduz/redige.

**Conversas e empresas (52–56):** 52 empresas (protocolos, `cobra`, `reabre`, alerta de golpe) ·
53 corte de cabelo · 54 cofre (salvar/pedir, via IA) · 55 documentos (leitura, via IA) ·
56 acompanhamento de contatos (`cobrar resposta`, encerramento).

**Sistema (57–65):** 57 `status`/`ajuda`/`pesquisas` · 58 opções do chat (`ocr`, `status`, `detalhes`,
`gastosParecidos`, `alertasProativos`) · 59 `ia status/assumir/voltar` · 60 melhorias (só grupo/painel) ·
61 robô aspirador · 62 e-mails (procurar/escrever/responder/acompanhar) · 63 avisos do aparelho (S20) ·
64 central de notificações no painel (ler/adiar/resolver/arquivar + agrupamento 6 h) ·
65 endpoints de teste (`/avisar`, `/teste-voz-avisos`, `/teste-foto-avisos`).

---

## 9. Como usar estes documentos (para o MiMo Pro)

1. Leia `AGENTS.md` (versão do master) — regras de publicação e testes valem mais que este plano.
2. Leia `contexto-refatoracao-whatsapp.md` — arquitetura, fluxos e restrições.
3. Para cada rodada, abra `inventario-funcionalidades-whatsapp.md` e confira as referências
   `arquivo:linha` citadas (rodar `grep` no `master` atual; se a linha mudou, o trecho é o mesmo).
4. Crie `tarefas/T-XXXX.md` por rodada (objetivo, arquivos previstos, critério de aceite).
5. Trabalhe em branch/worktree próprio; **não** edite a raiz compartilhada; **não** troque de branch
   no worktree de outro agente.
6. Confirme no S20 o que estiver marcado **[H]** antes de tratar como fato.
