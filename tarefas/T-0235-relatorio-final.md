# T-0235 — Relatório final da fase R18–R30 (aba Casa)

**Data:** 16/12/2026 · **Servidor:** S20 (worktree `~/src/t-0235-casa`, branch `t/0235-casa`)
**Mandante:** tarefas/T-0235-roteiro-R18-R30.md · **Continuidade:** RETOMADA.md
**Limites cumpridos durante toda a fase:** nenhuma compra em conta real; nenhuma mensagem real a
qualquer pessoa. Compra assistida e notificações desenvolvidas e testadas com fixtures, dry-run e
outbox simulado.

## 1. Rodadas, commits e situação

| Rodada e título | Commit | Situação na fila | Situação no S20 |
|---|---|---|---|
| R18 Estoque real e previsão | 9faf7fd | publicada | integrada e conferida |
| R19 Economia e histórico de preços | 75b6748 | publicada | integrada e conferida |
| R20 Validade, lotes e recorrência | d63e2c7 | publicada | integrada e conferida |
| R21 Orçamento e planejamento mensal | c3c0866 | publicada | integrada e conferida |
| R22 Comparador e otimizador de cesta | 997c5fd | publicada | integrada e conferida |
| R23 Conectores das três lojas | 5cd3ef6 | publicada | integrada e conferida |
| R24 Mercados locais de Rio do Sul | a515bf3 | publicada | integrada e conferida |
| R25 Carrinhos, pedidos e entregas | b29ab3d | publicada | integrada e conferida |
| R26 Equipamentos, garantias e energia | 0c6d04a | **publicada** (lote 20261216-124056) | publicada e conferida no S20 |
| R27 Casa no assistente do balcão | 67ad06a | testada, aguardando ok do dono (20261216-130234) | branch t/0235-casa |
| R28 Interface completa da aba Casa | d71663a | testada, aguardando ok do dono (20261216-132356) | branch t/0235-casa |
| R29 Automação confiável e desempenho | c3f3fb4 | na fila (20261216-132453) | branch t/0235-casa |
| R30 Consolidação e homologação | este commit | na fila | branch t/0235-casa |

Distinção Git x produção: "publicada" significa que o publicador integrou, testou e instalou no
S20; "aguardando ok do dono" significa testada e segura para integrar, mas o lote espera o toque
de autorização do dono (regra da fila de publicação).

## 2. Implementado nesta fase (R26–R30)

- **R26 — Equipamentos, garantias e energia.** `equipamentos.js`: série, comprovante e vínculo
  com pedido; garantia desconhecida não vira zero nem aparece expirada (0 = sem garantia);
  `somarMeses` com regra de fim de mês no calendário local (31/01 + 1 mês = 28/02, 29/02 em
  bissexto); manutenção idempotente por `eventoId` (repetição não duplica registro nem gasto);
  alertas de garantia/manutenção com ID persistente e envio injetado. `utilidades.js` (novo):
  leituras de energia (Celesc) e água (Casan) com data de leitura, período, kWh/m³, tarifa e
  componentes, medição real × estimada × projeção, mês sem leitura = indisponível com causa
  (nunca zero), média só de medições reais, tendência com amostra, cenários de economia marcados
  como estimativa, custo por equipamento quando os dados permitem e importação das faturas do
  `contas.js`. `tarefas-casa.js` (novo): tarefas recorrentes com checklist, vencimento, conclusão
  idempotente, reagendamento e alertas que não duplicam após reinício.
- **R27 — Casa no assistente do balcão.** `casa-ferramentas.js` (novo): 12 ferramentas estruturadas
  com envelope comum `{status, dados, fonte, horario, erros, paginacao}` e `validarEnvelope` como
  contrato de integração; paginação corta a exibição, nunca o dado; erro vira status estruturado.
  `casa-conversa.js` (novo): referências por dono ("esse café", "a mais barata", "o primeiro
  item", "e o segundo?") resolvidas contra a última resposta, com nomes inteiros; sem contexto,
  pede esclarecimento. `casa-monitoramento.js` (novo): acompanhamento único de preços entre
  mercado/Casa e proatividade do balcão (chave por intenção + produto/variante + condição + dono;
  listar/alterar/pausar/retomar/cancelar sem duplicar). `casa-assistente.js`: fim do limite
  arbitrário de 16 palavras; "acompanha o preço do café do meu estoque abaixo de R$ 12,50" resolve
  produto e condição sem nomear pela frase recebida; "para de acompanhar esse café" cancela o
  mesmo registro; "monta a lista e vê onde fica mais barato" junta estoque e preços.
- **R28 — Interface completa.** Telas novas na aba Casa (Lotes e validade, Compras recorrentes,
  Orçamento, Economia) com busca/filtro/paginação, formulários reais com **confirmação por
  releitura** ("Salvo e conferido na releitura" só depois de comparar com o que o backend
  devolveu), origem e horário da leitura visíveis, DOM sem `innerHTML`, navegação por
  subseções. Conferência visual em iPhone/desktop: **342 telas conferidas, 0 com problema**
  (390/768/1440 px × temas claro/escuro; capturas em ~/capturas-r28).
- **R29 — Automação confiável.** `automacao-casa.js` (novo): modelo comum de rotinas com trava de
  reentrância (trava perdida = tarefa presa visível + execução parcial), timeout por etapa,
  backoff com retomada, cache por identidade/fonte/validade com atualização forçada, eventos
  estruturados idempotentes (tipo + chave + dia), digest de avisos agrupado por assunto com
  prioridade e pausa, e métricas (duração, falhas por fonte, tentativas, fila, sucesso,
  duplicações evitadas, antes/depois). Eventos expostos ao painel (`eventosCasa`).
- **R30 — Consolidação.** Auditoria do diff da fase (12 arquivos, +2.116/−46), remoção de rota
  morta apontada pela auditoria, matriz de testes (seção 5), regressão ampla do marco e este
  relatório.

## 3. Evidências

- **Suíte da Casa:** `node teste-casa.js` — **66/66 verdes** (18 novos nesta fase: 5 R26, 5 R27,
  4 R28, 4 R29).
- **Regressão ampla (marcos, 4 fatias — `TESTE_PROCESSOS=4 node --test teste.js`):**
  R22 = 738 testes / 0 falhas (~/suite-r22.log) · R27 = 754 / 0 (~/suite-r27.log) ·
  R30 = **762 / 0** (~/suite-r30.log).
- **Conferência visual (R28):** 342 telas em 390/768/1440 px × claro/escuro, 0 problema
  (~/visual-r28.log, capturas em ~/capturas-r28).
- **Releitura do backend:** testes provam que orçamento, recorrência, validade e lote salvos
  aparecem numa nova leitura (aceite do roteiro).
- **Outbox simulado:** todos os testes de aviso/alerta/digest usam transporte injetado e
  verificam 0 mensagens reais.
- **Auditoria de barras/transporte:** `node ~/t0235-ver-barras.js` sem achados nos arquivos
  alterados; sintaxe verificada em todos os módulos novos.

## 4. Aceites do roteiro — onde cada um foi verificado

| Aceite (roteiro) | Verificado em | Estado |
|---|---|---|
| Garantia desconhecida não aparece expirada; compra no fim de mês | teste "R26: garantia desconhecida..." | OK |
| Manutenção repetida não duplica gasto; tarefas sem duplicar após reinício | testes "R26: manutenção..." e "R26: tarefas recorrentes..." | OK |
| Leitura de energia ausente não é zero | teste "R26: leitura de energia ausente..." | OK |
| "Acompanha o preço do café do meu estoque" resolve produto e condição; "para de acompanhar" afeta o mesmo registro | teste "R27: acompanhar preço..." | OK |
| "Monta a lista e vê onde fica mais barato" reúne estoque e preços | teste "R27: montar a lista..." | OK |
| "E o segundo?" mantém referência; nenhum teste dispara mensagem real | teste "R27: e o segundo?" (+ asserts de outbox) | OK |
| Editar validade e recorrência navegável, salva e aparece após atualização | teste "R28: telas novas... releitura" | OK |
| Lista com muitos produtos mantém busca e paginação | teste "R28: lista grande..." (50 itens) | OK |
| Economia, preços, entregas e orçamento com origem e estado de atualização | teste "R28: economia, preços..." | OK |
| Falha em uma loja não bloqueia as demais; próxima execução retoma | teste "R29: falha em uma fonte..." | OK |
| Reinício durante rotina não duplica evento, pedido ou estoque | teste "R29: reinício..." | OK |
| Testes verificam outbox sem envio real e menos repetição de chamadas | testes "R29: digest..." e "R29: cache..." | OK |

## 5. Matriz de testes da fase (caso · entradas · fonte · esperado · observado · evidência · estado · pendência)

| Caso | Entradas | Fonte | Esperado | Observado | Evidência | Estado | Pendência |
|---|---|---|---|---|---|---|---|
| Garantia desconhecida x zero; fim de mês | compra 31/01+1m; garantia nula; 0 | equipamentos.js | 28/02; "desconhecida"; "sem garantia"; só a real vence | confere | teste-casa R26 | verde | — |
| Manutenção idempotente | eventoId repetido; sem eventoId | equipamentos.js + gastos | 1 gasto no repetido; novo conta | confere | teste-casa R26 | verde | — |
| Tarefa recorrente pós-reinício | ciclo 7 d, checklist, conclusão 2x | tarefas-casa.js | 1 alerta, 1 conclusão, 1 avanço | confere | teste-casa R26 | verde | — |
| Energia ausente (cenário de ausência) | faturas 08 e 10/2026; fatura s/ kWh | utilidades.js + contas.js | 09 e 11 indisponíveis, nunca 0; valor real visível | confere | teste-casa R26 | verde | homologar parser com fatura Celesc real |
| Relatórios real x estimado | 200/200, 220/220, 190/190 estimado | utilidades.js | tarifa, tendência sem estimado, cenário 21/252, rateio | confere | teste-casa R26 | verde | — |
| Acompanhar preço com resolução | "café do meu estoque abaixo de R$ 12,50" | casa-assistente + monitoramento | produto "café", alvo 12,5; parar afeta o mesmo | confere | teste-casa R27 | verde | — |
| Ação composta lista + preços | "monta a lista e vê onde fica mais barato" | casa-assistente + ofertas | itens em falta + preço + onde; sem o que não falta | confere | teste-casa R27 | verde | — |
| Referência na conversa (continuidade) | "e o segundo?" sem/com contexto | casa-conversa.js | pede esclarecimento; depois, 2º item | confere | teste-casa R27 | verde | — |
| Contrato das ferramentas + paginação | 12 ferramentas, porPagina 2, página 2 | casa-ferramentas.js | envelope íntegro; resto na página 2; desconhecida = erro | confere | teste-casa R27 | verde | assinatura do planejador do Opus |
| Monitoramento único (repetição) | "Café" e "cafe" p/ mesmo dono; outro dono | casa-monitoramento.js | 1 registro; alteração; dono separado | confere | teste-casa R27 | verde | — |
| Formulários com releitura | orcamento/recorrência/validade/lote | painel-casa.js + app.js | salvo e visível na releitura; sem duplicar | confere | teste-casa R28 | verde | — |
| Lista grande (50 itens) | 50 produtos | painel-casa.js + app.js | lista inteira; busca e paginação presentes | confere | teste-casa R28 | verde | — |
| DOM sem innerHTML + veredito | fonte do app.js | painel-web/app.js | 4 ações conferidas; 0 innerHTML | confere | teste-casa R28 | — |
| Origem/atualização visíveis | dados() + telas | painel-casa.js + app.js | fonte + horário em economia/preços/entregas/orçamento | confere | teste-casa R28 | verde | — |
| Falha isolada + retomada (cenário de erro) | loja-a falha, loja-b ok | automacao-casa.js | b segue; a em backoff e retoma | confere | teste-casa R29 | verde | — |
| Reinício sem duplicar (cenário de reinício/repetição) | evento 3x p/ ML1; entrega 2x | automacao-casa + estoque-ledger | 1 evento; 1 recebimento; tarefa presa visível | confere | teste-casa R29 | verde | — |
| Digest com outbox simulado | 4 eventos, 1 assunto pausado | automacao-casa.js | 3 saem, pausado fica; sem reenvio | confere | teste-casa R29 | verde | — |
| Cache e métricas antes/depois | 3 leituras (2 cache, 1 forçada) | automacao-casa.js | 2 chamadas; antes/depois coerente | confere | teste-casa R29 | verde | — |

Cenários do roteiro cobertos: positivo (todos), erro (falha de fonte, timeout/backoff), dados
antigos (leitura desatualizada não rebaixa etapa — testes R25), ausência de dado (energia ausente,
garantia desconhecida, preço faltando), reinício (tarefas, eventos, alertas) e repetição
(idempotência de manutenção, conclusão, recebimento, evento, digest).

## 6. Módulos homologados x não homologados

**Homologados (comportamento + persistência + interface testados):** unidades/estoque-ledger
(R18), precos-historico (R19), lotes/recorrencias (R20), orcamento (R21), cesta-comparador (R22),
conectores-lojas (R23), mercados-locais (R24), pedidos-consolidar (R25), equipamentos/utilidades/
tarefas-casa (R26), casa-ferramentas/casa-conversa/casa-monitoramento (R27), painel Casa com
releitura (R28), automacao-casa (R29).

**Não homologados — causa, módulo, próxima ação e prioridade:**

| Pendência | Causa | Módulo | Próxima ação | Prioridade |
|---|---|---|---|---|
| Amazon (pedidos) pelo app | exige sessão real de compra (só leitura) | marketplaces/apps-celular | homologação de leitura com sessão real | alta |
| Parsers dos apps Brasil/Fort/Catarinão | validados com fixtures; tela real muda | mercados-locais | rodar parser na tela real e fechar fixture nova | média |
| Seletores DOM por loja (carrinho) | dependem de acesso real às lojas | compras/marketplaces | homologar cada loja em sessão real, dry-run | média |
| kWh em fatura Celesc real | parser testado com fixture | contas.js/lerFaturaCelesc | validar com fatura real na caixa de e-mail | média |
| Planejador do Opus consumindo casa-ferramentas | contrato pronto e testado do lado da Casa | fontes-balcao.js (lado do balcão) | Opus assinar o contrato (validarEnvelope) na rodada do balcão | alta |
| automacao-casa ligada às rotinas reais | modelo pronto e testado; fio de produção | ponte.js (compartilhado) | R31: `rotinas.incluir` aditivo + digest na rotina | alta |
| Compra assistida de verdade | por regra, NUNCA executada | checkout assistido | permanece em simulação (limite do dono) | — |

## 7. Próxima rodada (R31) — objetivo e execução JÁ INICIADA

R31 EXECUTADA nesta mesma sessão (commit seguinte): automacao-casa ligada às rotinas reais do
ponte.js ('casa-eventos' e 'casa-digest', edição aditiva com opt-in dos avisos), eventosDaCasa()
gerando ruptura prevista, validade, garantia e manutenção com idempotência, e comando "resumo da
casa" local no assistente (69/69 verdes; regressão ampla por mudança transversal em ~/suite-r31.log).
Restam as pendências de acesso real (seção 6) e a assinatura do contrato casa-ferramentas pelo
planejador do Opus — próximas ações das duas pontas: homologação com sessão real (Amazon, apps
locais, seletores DOM, fatura Celesc) e integração do fontes-balcao.js na rodada do balcão.
