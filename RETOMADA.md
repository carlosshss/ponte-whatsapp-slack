# RETOMADA — T-0235 — Aba Casa

**Sessão atual:** retomada de 16/12/2026. Este documento é a fonte de continuidade entre sessões.

## Estado das rodadas

| Rodada | Escopo | Estado | Commit |
|---|---|---|---|
| R1 | Diagnóstico e correções fundamentais | Concluída | 9693417 |
| R2 | Estoque, chave única e histórico de consumo | Concluída | 98d99ae |
| R3 | Amazon, Mercado Livre e Shopee | 80% (restam homologação) | f9a7024 |
| R4 | Monitoramento e histórico de preços | Concluída | 70717f4 |
| R5 | Comparador inteligente | Concluída | dccb09f |
| R6 | Mercados locais | 70% (restam parsers/homologação) | 6f93ddb, 0333707, ad3bfc7 |
| R7 | Lista de compras inteligente | Concluída | 125e103 |
| R8 | Otimização online versus local | Concluída | c2cd629, e5dcc81 |
| R9 | Carrinhos, pedidos e entregas | Concluída | dad1312 |
| R10 | Previsão de consumo e reposição | Concluída | f83e33e |
| R11 | Gestão doméstica | Concluída | (ver git log) |
| R12 | Integração com WhatsApp | Concluída | d1571a2 |
| R13 | Refatoração visual completa | Concluída | (ver git log) |
| R14 | Novas funcionalidades | Concluída | (ver git log) |
| R15 | Revisão e consolidação | Concluída | (ver git log) |
| R16 | Complementos (Amazon pelo app) + pendências de homologação registradas | Concluída (o que é código) | (ver git log) |
| R17 | Informações novas visíveis na Casa (economia, validade, recorrência) | Concluída | 3e8b3b2 |
| R18 | Estoque real e previsão de consumo (roteiro R18–R30) | Concluída | 9faf7fd |
| R19 | Economia e histórico confiável de preços | Concluída | 75b6748 |
| R20 | Validade, lotes e compras recorrentes | Concluída | d63e2c7 |
| R21 | Orçamento doméstico e planejamento mensal | Concluída | c3c0866 |
| R22 | Comparador e otimizador de cesta | Concluída | 997c5fd |
| R23 | Amazon, Mercado Livre e Shopee (contrato de conectores) | Concluída | 5cd3ef6 |
| R24 | Mercados locais de Rio do Sul (promoções e filiais) | Concluída | a515bf3 |
| R25 | Carrinhos, pedidos e entregas (consolidação do ciclo) | Concluída | (ver git log) |
| R26 | Equipamentos, garantias e energia (utilidades e tarefas da casa) | Concluída | (ver git log) |
| R27 | Casa integrada ao assistente do balcão (ferramentas, referências, monitoramento único) | Concluída | (ver git log) |
| R28 | Interface completa da aba Casa (lotes, orçamento, economia, recorrência) | Concluída | (ver git log) |
| R29 | Automação confiável (rotinas, eventos, digest, métricas) | Concluída | (ver git log) |
| R30 | Consolidação e homologação final (matriz, auditoria, relatório) | Concluída | (ver git log) |
| R31 | Automação ligada às rotinas reais + resumo local da casa | Concluída | (ver git log) |

## R9 — o que foi entregue (16/12/2026)

- Novo módulo compras-entregas.js: visão unificada de pedidos/entregas das três plataformas + Correios
  + leituras dos apps; etapas normalizadas (pagamento -> separação -> envio -> entrega), atrasos,
  mudanças (histórico P3), duplicidades e unirCarrinhos (plano da casa x carrinhos externos).
- resumoPosCompra enriquecido: etapa, pagamento, atrasoDias por entrega; listas atrasados, correios,
  duplicados, esperandoConfirmacao, apps; reposicao marca o que já está a caminho.
- avisarEntregas: novos eventos atraso e pagamento_recusado (reserva durável igual aos demais);
  rastreio informado pela loja vira encomenda dos Correios (sincronizarRastreios, na rotina).
- importar reposição não põe no carrinho o que já está a caminho; textoLista marca
  ja comprado a caminho e tira da estimativa (injecao aCaminho via ponte.js, uma linha).
- Comandos WhatsApp: o que esta a caminho / encomendas a caminho / o que ainda nao chegou /
  minhas encomendas (junto com entregas pendentes), com etapas, atraso e Correios.
- Painel Casa: dados().entregas (visão unificada) e Hoje com cartões de entrega atrasada e
  pagamento recusado. Leitura do carrinho externo persistida (leiturasCarrinho) + carrinhosUnidos().
- Checkout assistido intacto; nenhuma compra real nem pagamento (regra permanente).

## R10 — o que foi entregue (16/12/2026)

- Novo módulo consumo-previsao.js: taxa de consumo pelo histórico real (usos do estoque com
  quantidades; ciclos de compra como fallback), confiança alta/media/baixa, duração estimada,
  datas de término e de reposição e sugestão de quantidade. Sem histórico, não existe previsão.
- extras.js: cada uso (usei/acabou) entra no anel usos (últimos 40) e cada nota fiscal no anel
  histCompras; marcarEssencial(nome, sim) para priorizar produtos essenciais.
- Precos-estoque.previsao() integrada à lista: textoLista mostra deve durar ~X dias por item e
  continua não sugerindo o que já está a caminho (R9).
- Painel Casa: dados().previsao e cartão em Hoje quando produto com estoque normal deve acabar em
  até 7 dias (com preço bom destacado e atalho para procurar preço).
- WhatsApp: quanto tempo X vai durar, previsao de consumo e o que vai acabar; visão estruturada
  compras.preverConsumo(termo) para o assistente (R12).
- Essenciais primeiro na ordenação; sugestão de reposição cobre ~30 dias de consumo.

## R11 — o que foi entregue (16/12/2026)

- Novo módulo equipamentos.js: cadastro de equipamentos da casa (marca, modelo, local, compra,
  valor), garantia calculada pela compra + meses, manutenções preventivas a cada N meses com data
  próxima calculada e histórico de manutenção com custo, quem fez e observações.
- Custo de manutenção vira gasto anotado nos gastos da casa (extras.adicionarGasto), integrando
  com o módulo financeiro sem duplicar lançamento de conta.
- contas.js: fatura Celesc passa a extrair o consumo em kWh; historicoEnergia guarda as últimas
  24 faturas (mês, valor, kWh) para ver a tendência de consumo de energia.
- Painel Casa: dados() com equipamentos, vencimentosCasa e energia; Hoje avisa garantia vencendo/
  vencida e preventiva vencida/próxima com atalho para registrar manutenção; ações de cadastro,
  edição, remoção, manutenção e preventivas.
- WhatsApp: equipamentos, garantias, manutencoes, historico de manutencao X e
  cadastra equipamento X garantia N meses.
- Sem duplicar fontes: contas, agenda, tarefas e documentos existentes continuam sendo a verdade
  do seu domínio; o cadastro novo cobre só o que não existia.

## R13 — o que foi entregue (16/12/2026)

- Navegação da Casa reorganizada em seis áreas: Visão geral, Lista e estoque, Ofertas e preços,
  Compras e entregas, Casa e manutenção e Gestão da casa (faturas + bem-estar com subnavegação).
- Nova tela Equipamentos e manutenção (fecha a lacuna de UI da R11): cadastro, garantia,
  preventivas, histórico de manutenção, registro com custo e remoção, com alertas no topo.
- Visão geral útil: entregas em andamento (com atrasos), equipamentos com alertas de garantia/
  manutenção e o que deve acabar em até 7 dias, além dos acessos rápidos que já existiam.
- iPhone e acessibilidade: alvos de toque de 44px nas ações da Casa, formulários empilhados em
  telas de até 590px, prefers-reduced-motion respeitado, foco visível (já existente) mantido.
- Consistência: mesma linguagem de cartões, listas, dobras e formulários em todas as telas;
  rotas e rótulos das seções novas registrados em DESTINOS/NOMES_SECOES.

## R14 — o que foi entregue (16/12/2026)

- Histórico de economia (compras-economia.js): pedido recebido abaixo do preço usual do anúncio
  (mediana de 90 dias) vira evento de economia; resumo do mês e total; sem histórico, não conta.
- Controle de validade: validade por item no estoque (definirValidade), alerta em Hoje para o que
  vence em até 7 dias ou já venceu e comando validade ITEM DD/MM/AAAA.
- Compras recorrentes: item marcado como recorrente entra sempre no plano do mês (marcarRecorrente).
- Plano de compras do mês (precos-estoque.planoMensal): o que vai precisar de reposição em 30 dias,
  quantidades sugeridas, estimativa de custo e o que já está a caminho fora do plano.
- Promoções vantajosas: oferta bem abaixo da mediana histórica do mesmo produto nos mercados vira
  promocao (ofertasParaCasa) e aparece em promoções pelo assistente.
- Tudo exposto ao assistente: validades, validade ITEM, plano de compras do mês, promoções e
  quanto economizei (casa-assistente + catálogo de comandos).

## Pendências de homologação (NÃO bloqueiam desenvolvimento)

- Amazon: integração pelo aplicativo / sessão.
- Brasil Atacadista, Fort e Catarinão: homologação dos apps e parsers das telas (R6/R16).
- Contratos DOM por loja para sincronização/edição de carrinho (seletores) — dependem de acesso real.

## Fase atual: roteiro R18–R30 (PDF do dono, 16/12/2026)

Mandante: tarefas/T-0235-roteiro-R18-R30.md (extraído do PDF Roteiro_MiMo_Casa_R18_R30).
Limites: NUNCA compra em conta real; NUNCA mensagem real a alguém. Regressão ampla nos marcos
R22, R27 e R30. Contrato de evidência por rodada: commit, módulos, testes, totais, exemplos e
status na fila. Roteiro em ~/roteiro-r18-r30.txt no S20 (cópia extraída do PDF).

## Próxima tarefa — execução contínua R23→R30 (detalhes em tarefas/T-0235-roteiro-R18-R30.md)

- R23 conectores Amazon/ML/Shopee: padronizar pesquisa, normalizar resposta, cache/timeout/
  retomada, unificar leitura de carrinho das três lojas com reconciliação, checkout assistido
  completo em simulação, estado dos conectores visível. Aceite: falha de uma loja não inutiliza
  as outras; reler comprova quantidade/variante; checkout até o fim SEM compra real.
- R24 mercados locais (Brasil/Fort/Catarinão): validar parsers com fixtures reais, preço de
  clube x comum, promoção 3 por X, histórico por filial, oferta vencida, integração ao
  comparador de cesta e ao orçamento.
- R25 pedidos/entregas: apps entram no pipeline de unificação (lista de apps não fica vazia),
  chave por loja/externo/pedido/item, histórico de transições sem rebaixar etapa confirmada,
  múltiplos pacotes, recebimento parcial idempotente, reconciliação manual.
- R26 equipamentos/garantias/energia: série, comprovante, vínculo com pedidos, garantia
  desconhecida não vira zero, fim de mês no fuso local, manutenção com ID de evento sem
  despesa duplicada, tarefas recorrentes, Celesc/água com kWh/m³/tarifa real x estimado.
- R27 Casa no assistente do balcão: ferramentas estruturadas (status/dados/fonte/horário/erros/
  paginação), resolução de referências na conversa, acompanhamento único de preços, ações
  compostas, contratos e testes com o código do Opus; respostas de WhatsApp sem tabela quebrada.
- R28 interface completa: telas de lotes, orçamento, economia, recorrência; formulários com
  confirmação por releitura; busca/filtro/paginação; iPhone + desktop; testes DOM além de payload.
- R29 automação: modelo comum de rotinas, deduplicação e trava de reentrância, retomada pós-
  reinício, backoff, eventos estruturados, digest de avisos com outbox simulado, métricas.
- R30 consolidação: auditoria do diff desde a R17, matriz de testes, regressão ampla (marco),
  contratos validados, relatório final com homologados x não homologados. Lacunas → R31+.
Limites permanentes: nenhuma compra real; nenhuma mensagem real. Regressão ampla também nos
marcos R27 e R30 (a do R22 foi disparada em ~/suite-r22.log).

## R18 — o que foi entregue (16/12/2026)

- unidades.js: unidades canônicas (g/ml/un; kg/l/cx/pacote normalizam), conversão e
  arredondamento de embalagem.
- estoque-ledger.js: livro de eventos do estoque (recebimento, consumo, ajuste, perda,
  vencimento, reserva) com recebimento idempotente por entrega+item e correção de quantidade;
  saldos por item (física, reservada, perdida, vencida, em trânsito, disponível).
- consumo-previsao.js: taxa por eventos datados/quantificados com janela configurável, amostra
  e intervalo (metades da janela); projeção de ruptura dia a dia considerando chegadas só na
  ETA (dias sem estoque, faltante, incerto quando sem ETA); sugestão com arredondamento de
  embalagem e itens zerados sem histórico entram com estimativa indisponível + motivo.
- compras.js: pedidoRecebido passa pelo ledger (idempotente); textoDuracao mostra itens sem
  estimativa com o motivo. precos-estoque: previsao com chegadas/ETA; plano mensal inclui
  zerados sem estimativa. extras.js: consumo vira evento no ledger.
- Aceites verificados em teste-casa.js: ruptura antes da entrega sinalizada (2 un, 1/dia,
  5 chegando em 4 dias); entrega repetida não duplica e correção aplica diferença; itens sem
  consumo/ETA continuam na lista com causa.

## R26 — o que foi entregue (16/12/2026)

- equipamentos.js: série, comprovante e vínculo com pedido; garantia desconhecida (duração nula)
  não vira zero nem aparece expirada (0 = sem garantia); somarMeses com regra de fim de mês no
  calendário local (31/01 + 1 mês = 28/02, 29/02 em bissexto); manutenção idempotente por eventoId
  (repetição não duplica registro nem gasto nos gastos da casa); alertas de garantia e manutenção
  com ID persistente e envio injetado — nos testes, outbox simulado.
- utilidades.js (novo): leituras de energia (Celesc) e água (Casan) com data de leitura, período,
  kWh/m³, valor, tarifa e componentes; medição real x estimada x projeção; consumo por mês em que
  mês sem leitura aparece como indisponível com a causa (nunca zero); média só de medições reais;
  tendência com amostra; cenários de economia marcados como estimativa; custo por equipamento
  quando os dados permitem (potência x horas vira estimativa marcada); importação do histórico de
  faturas de energia que o contas.js já lê por e-mail.
- tarefas-casa.js (novo): tarefas domésticas recorrentes com checklist, vencimento, conclusão
  idempotente por eventoId, reagendamento, pausa e histórico; alertas com ID por tarefa +
  vencimento — reexecutar (inclusive após reinício) não duplica alerta, tarefa nem ciclo.
- painel-casa.js: dados() ganha utilidades e tarefasCasa (2 linhas aditivas).
- Aceites verificados em teste-casa.js (5 novos, 53 no total): garantia desconhecida não expira e
  fim de mês fecha certo; manutenção repetida não duplica gasto; tarefa recorrente não duplica
  alerta/ciclo após reinício; energia ausente é indisponível; relatórios com real x estimado.

## R27 — o que foi entregue (16/12/2026)

- casa-ferramentas.js (novo): 12 ferramentas estruturadas para o planejador do balcão (estoque,
  preços, comparação, planejamento, orçamento, entregas, equipamentos, recorrência, validade,
  utilidades, monitoramento, ajuda) com o MESMO envelope — { status, dados, fonte, horario,
  erros, paginacao } — mais validarEnvelope (contrato de integração com o Opus) e paginação que
  corta a exibição, nunca o dado. Ferramenta desconhecida ou exceção vira status 'erro'
  estruturado. Nada compra, paga nem envia mensagem.
- casa-conversa.js (novo): referências por dono — "esse café", "a mais barata", "o primeiro
  item", "e o segundo?" — resolvem contra a última resposta (tipo + itens completos, sem
  truncar nomes); sem contexto, pede esclarecimento em vez de adivinhar.
- casa-monitoramento.js (novo): acompanhamento ÚNICO de preços entre mercado/Casa e a
  proatividade do balcão, com chave por intenção + produto/variante + condição + dono; listar,
  alterar, pausar, retomar e cancelar SEM duplicar (mesmo produto + dono = mesmo registro;
  condição nova vira alteração). A busca continua no mercado.js; daqui não sai mensagem.
- casa-assistente.js: fim do limite arbitrário de 16 palavras; "acompanha o preço do café do
  meu estoque abaixo de R$ 12,50" resolve produto (pelo estoque) e condição e NÃO nomeia o
  acompanhamento pela frase recebida; "para de acompanhar esse café" cancela o MESMO registro;
  ação composta "monta a lista e vê onde fica mais barato" junta o que falta + preço conhecido +
  melhor oferta por item (não devolve só a lista de estoque); listas longas continuam com "mais";
  referência difusa só quando nenhuma rota explícita casa.
- Aceites verificados em teste-casa.js (5 novos, 58 no total): produto + condição resolvidos e
  parar afeta o mesmo registro; lista + preços juntos; "e o segundo?" mantém a referência (e sem
  contexto pede esclarecimento); contrato do envelope + paginação em todas as ferramentas;
  monitoramento único sem duplicar, com pausa/retomada e 0 mensagens reais nos testes.
- Marco R27: regressão ampla em 4 fatias (TESTE_PROCESSOS=4 node --test teste.js) — ver
  ~/suite-r27.log.

## R28 — o que foi entregue (16/12/2026)

- painel-web/app.js: telas novas da Casa — Lotes e validade (casa/lotes), Compras recorrentes
  (casa/recorrencia), Orçamento (casa/orcamento) e Economia (casa/economia) — registradas em
  DESTINOS/NOMES_SECOES, com subnavegação em "Lista e estoque" e "Gestão da casa". Cada tela tem
  busca, filtro e paginação pelo componente filtravel (a página corta a exibição, nunca o dado).
- Formulários reais para editar validade, registrar baixa de lote (vencimento/perda/descarte),
  definir orçamento por mês/categoria e configurar/pausar recorrência. Todos com CONFIRMAÇÃO POR
  RELEITURA: o corpo salvo fica guardado e, na releitura do backend, o veredito compara o que foi
  pedido com o que voltou ("Salvo e conferido na releitura"; divergência aparece como aviso).
- Origem e estado de atualização visíveis: cabeçalho da Casa mostra "dados da casa lidos <quando>"
  e as telas novas mostram fonte + horário da leitura (fonteLeitura).
- painel-casa.js: dados() ganha orcamento (orcamento.js), recorrencia (recorrencias.js), lotes
  (lotes.js, com estado por lote), monitoramento e lidoEm; ações novas orcamentoDefinir e
  recorrenciaPausar (recorrenciaConfigurar/loteNovo/loteBaixa/estoqueValidade já existiam e agora
  são confirmadas por releitura).
- Segurança de DOM mantida: nada entra por innerHTML (testado por fonte); textContent nas mensagens.
- Aceites verificados em teste-casa.js (4 novos, 62 no total): formulário edita validade e
  recorrência e aparece após atualização; lista com 50 produtos mantém busca e paginação sem
  esconder itens; confirmação por releitura nas 4 ações; economia, preços, entregas e orçamento
  com origem e horário visíveis. Conferência visual (390/768/1440 px, temas claro/escuro) com
  Chromium local: 342 telas conferidas, 0 com problema — capturas em ~/capturas-r28 e log em
  ~/visual-r28.log.

## R29 — o que foi entregue (16/12/2026)

- automacao-casa.js (novo): modelo comum de execução para as rotinas da Casa — trava de
  reentrância por rotina (e trava perdida vira tarefa presa visível, com execução parcial
  marcada e liberação para retomar), timeout por etapa, backoff exponencial com teto de 1 h,
  retomada após falha/reinício, cache por identidade + fonte + validade com atualização forçada,
  eventos estruturados idempotentes (tipo + chave + dia = um evento; duplicação evitada fica
  contada) e digest de avisos agrupado por assunto com prioridade e pausa/retomada.
- O envio de avisos é INJETADO (outbox simulado nos testes); nenhum caminho aqui manda mensagem
  real. Falha em uma fonte não bloqueia as demais e a próxima execução retoma o trabalho.
- Métricas: duração, falhas por fonte, tentativas, última execução, fila (backoff), taxa de
  sucesso, volume de eventos e comparação antes/depois (marcarAntes).
- painel-casa.js: dados() expõe eventosCasa (últimos 20 eventos estruturados) ligando as rotinas
  ao painel.
- Aceites verificados em teste-casa.js (4 novos, 66 no total): falha em uma loja não bloqueia as
  demais e a próxima execução retoma; reinício não duplica evento, pedido nem estoque (evento
  idempotente + recebimento pelo estoque-ledger); digest no outbox simulado com agrupamento,
  pausa e sem reenvio; cache reduz chamadas repetidas e as métricas mostram antes/depois.

## R30 — o que foi entregue (16/12/2026)

- Auditoria do diff da fase (12 arquivos, +2.116/−46 desde a R25): sintaxe conferida em todos os
  módulos novos, rota morta de acompanhamento removida do casa-assistente.js, duplicação menor
  de helpers de data registrada (hojeSP/mesAtual em módulos distintos — decisão de não tocar
  util.js compartilhado nesta fase).
- Relatório final com o modelo do roteiro em tarefas/T-0235-relatorio-final.md: tabela de
  rodadas x fila x situação no S20 (Git x produção), implementado por rodada, evidências,
  aceites por rodada, MATRIZ DE TESTES (caso, entradas, fonte, esperado, observado, evidência,
  estado, pendência — cobrindo positivo, erro, dados antigos, ausência, reinício e repetição),
  módulos homologados x não homologados com causa/próxima ação/prioridade e o plano da R31.
- Regressão ampla do marco R30: 762 testes, 0 falhas em 4 fatias (~/suite-r30.log).
- Conferência visual da R28: 342 telas (390/768/1440 px, claro/escuro) com 0 problema.

## R31 — o que foi entregue (16/12/2026)

- automacao-casa.js: eventosDaCasa() — gerador de eventos estruturados a partir do estado real
  (ruptura prevista, validade, garantia, manutenção), com tipo, chave estável, assunto e
  prioridade; a idempotência (tipo + chave + dia) fica no evento().
- ponte.js (edição ADITIVA mínima, arquivo compartilhado): rotina 'casa-eventos' (30 min) gera e
  registra os eventos; rotina 'casa-digest' (6 h) compõe o resumo e entrega pelo canal de avisos
  do projeto, com o MESMO opt-in das demais rotinas da casa (waPronto + avisos.pronto() +
  avisos.ligado('mercado')). Testes seguem com outbox simulado; nenhum envio real disparado.
- casa-assistente.js: comando "resumo da casa" / "o que aconteceu em casa" — resumo LOCAL (eventos
  pendentes + o que falta), sem envio.
- Aceites verificados em teste-casa.js (3 novos, 69 no total): eventos cobrem ruptura/validade/
  garantia/manutenção e reprocessar não duplica; resumo local sem mensagem; ligação aditiva no
  ponte.js com opt-in conferido por teste. Regressão ampla por mudança transversal (ponte.js):
  ~/suite-r31.log.

## Comandos para retomar

    ssh s20
    cd ~/src/t-0235-casa
    node teste-casa.js          # testes direcionados da Casa
    node --test teste-p2.js     # trecho de compras
    node teste.js               # suíte completa (só em marcos)
    # edição exata: escrever t0235-velho.txt e t0235-novo.txt (heredoc) e rodar:
    node ~/t0235-pegar.js <arquivo> 1 | node ~/t0235-trocar.js
    cd ~/ponte && node fila-publicacao.js enfileirar --quem casa --commit t/0235-casa --titulo '...'

## Diretrizes ativas

- Trabalho exclusivo no S20; notebook só como terminal.
- 1 commit por rodada, corpo com bullets + linha T-0235 R<n> + trailer Pedido-do-dono:.
- Nunca finalizar compra real nem gerar cobrança (checkout só em simulação).
- Não quebrar arquivos compartilhados com o balcão (ponte.js, agente.js, roteador-avisos.js).
- Execução contínua: rodadas sem paradas; testes direcionados no fluxo, suíte completa em marcos.
- Transporte de comandos do notebook: aspas duplas, crases e $ (interpolação) NÃO passam; usar
  aspas simples, concatenação e barras invertidas normais (como o estilo do repositório).

## Decisões técnicas

- Etapa normalizada unifica vocabulário das três lojas; leitura da loja só vale como estado atual
  com menos de 24 h (mesma regra do resumoPosCompra original).
- Compra anotada pelo dono sem leitura da loja conta como etapa pago (já foi comprada).
- Notificações de atraso/pagamento seguem o opt-in de acompanhamento do pedido (avisarEntregaP3).
- itensACaminho usa o mesmo critério conservador de itensParaEstoque (nome exato, um registro por
  loja): errar para mais não põe item duplicado no carrinho.
- Duplicata de pedido (mesma loja + número) vira uma entrada só; a duplicata fica apontada em
  unificar().duplicados, nunca some em silêncio.

## Testes realizados

- 69/69 teste-casa.js (fase R26–R31 acrescentou 21) — 16/12/2026.
- 66/66 teste-casa.js (fase R26–R30 acrescentou 18) — 16/12/2026.
- Regressão ampla marco R30: 762 testes, 0 falhas (4 fatias, ~/suite-r30.log) — 16/12/2026.
- 66/66 teste-casa.js (62 pré-existentes + 4 da R29) — 16/12/2026.
- 62/62 teste-casa.js (58 pré-existentes + 4 da R28) — 16/12/2026.
- 58/58 teste-casa.js (53 pré-existentes + 5 da R27) — 16/12/2026.
- 53/53 teste-casa.js (48 pré-existentes + 5 da R26) — 16/12/2026.
- 30/30 teste-casa.js (11 originais + 5 da R9, 4 da R10, 4 da R11, 2 da R12, 4 da R14) — 16/12/2026.
- Suíte completa em 4 fatias paralelas: 726 testes, 0 falhas, na consolidação da R15 — 16/12/2026.
- Suíte completa em 4 fatias paralelas: 722 testes, 0 falhas, após a R12 — 16/12/2026.
- 96 verdes em teste-p2.js (1 skip pré-existente) e 10/10 em teste-apps + teste-t0234 — 16/12/2026.

## Bloqueios

Nenhum.
