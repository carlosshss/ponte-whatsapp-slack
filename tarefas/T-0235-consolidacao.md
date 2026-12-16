# T-0235 — Consolidação da aba Casa (R1–R15) e matriz de homologação

Consolidação de 16/12/2026. Fonte de verdade do que a aba Casa faz de verdade, como verificar
cada coisa e o que depende de homologação com aplicativos/contas reais.

## 1. Visão geral das rodadas

| Rodada | Entrega principal | Commit |
|---|---|---|
| R1 | Correções fundamentais, três lojas no pedido, sem duplicatas | 9693417 |
| R2 | Estoque com chave única, histórico de consumo, nota acerta o item | 98d99ae |
| R3 | Lojas lidas pelos apps (Shopee/ML), sessões e alerta de login | f9a7024 |
| R4 | Monitoramento de preços sem teto, pausa/retomada, busca em lote | 70717f4 |
| R5 | Comparador com preço por unidade e equivalência real | dccb09f |
| R6 | Mercados locais: comparação por unidade, contato aprendiz, apps locais | 6f93ddb, 0333707, ad3bfc7 |
| R7 | Lista de compras com sugestão de quantidade e estimativa | 125e103 |
| R8 | Otimização online versus local (mercado local sem frete) | c2cd629, e5dcc81 |
| R9 | Pedidos e entregas das três lojas numa visão só | dad1312 |
| R10 | Previsão de consumo e reposição pelo histórico real | f83e33e |
| R11 | Equipamentos, garantias, manutenções, consumo de energia | 205c300 |
| R12 | Assistente: perguntas naturais e visão estruturada da Casa | d1571a2 |
| R13 | Interface reorganizada em seis áreas, iPhone e acessibilidade | f30c7da |
| R14 | Economia real, validade, plano do mês, recorrentes, promoções | 45a0522 |
| R16 | Entregas e alertas de login pelos apps | ad3bfc7, cba852c |

## 2. Mapa de módulos

- compras.js — orquestrador: carrinho, busca, pedidos, checkout assistido, comandos.
- compras-entregas.js — visão unificada de pedidos/entregas (etapas, atrasos, duplicidades, Correios).
- compras-economia.js — economia real do pedido recebido contra o preço usual do anúncio.
- consumo-previsao.js — duração, datas de término/reposição e sugestão de quantidade.
- compras-pedidos/sincronizacao/transacao/revisao-viva/custos/cestas/inteligencia — suporte.
- extras.js — estoque (validade, essencial, recorrente, usos, compras), gastos, encomendas.
- precos-estoque.js — preços da lista, textoLista, textoLocal, previsao, planoMensal.
- ofertas.js — mercados locais (encartes, apps, WhatsApp) com promoção pela mediana histórica.
- equipamentos.js — equipamentos, garantias, preventivas e histórico de manutenção.
- contas.js — contas da casa, recorrências, faturas Celesc e historicoEnergia (kWh).
- casa-assistente.js — fachada do assistente: perguntas naturais e visões estruturadas.
- painel-casa.js — modelo da aba Casa do painel (dados, hoje, ações).

## 3. Superfícies de comando (WhatsApp e assistente)

Compras/entregas: carrinho, pedidos de compra, entrega(s) pendentes, o que esta a caminho,
encomendas a caminho, o que ainda nao chegou, otimizar carrinho, pagamentos do carrinho.
Estoque/lista: estoque, usei ITEM, acabou ITEM, lista de compras, lista de compras local.
Preços: mais barato amazon, compara PRODUTO, vigia LINK PRECO, produtos.
Previsão: quanto tempo X vai durar, previsao de consumo, o que vai acabar, plano de compras
do mês (também planejamento mensal / plano do mes).
Casa: equipamentos, garantias, manutencoes, historico de manutencao X, cadastra equipamento X
garantia N meses, validades, validade ITEM DD/MM/AAAA, promoções, quanto economizei.

Perguntas naturais (casa-assistente.responder): o que está faltando em casa, monta minha lista
de compras, onde consigo comprar mais barato, acompanha o preço do café, quanto tempo X vai
durar, quais encomendas ainda não chegaram, o que preciso comprar nesta semana, quanto vou
gastar para repor meu estoque, quais tarefas domésticas estão pendentes.

## 4. Contratos entre módulos

- chaveProduto (util.js) é a chave canônica de produto em estoque, preços, ofertas e painel.
- itensACaminho (compras) alimenta lista de compras, previsão, plano do mês e importar reposição.
- estado.compras guarda carrinho/pedidos/historicoPrecos/economia/leiturasCarrinho;
  estado.extras guarda estoque/gastos/encomendas; estado.equipamentos guarda equipamentos;
  estado.contas.energia guarda o consumo. Tudo via salvarEstado (gravação atômica).
- Nenhuma compra real em nenhum caminho: checkout assistido termina em link + conferência.

## 5. Matriz de homologação

Verificação automática = coberta pela suíte (teste-casa.js, teste-p2.js e demais).
Pendente = exige aplicativo, conta ou ação do dono; sem bloqueio para o resto.

| Item | Verificação | Situação |
|---|---|---|
| Estoque, consumo, validade, recorrentes, essencial | teste-casa R2/R10/R14 | Automática |
| Lista de compras, estimativa, a caminho | teste-casa R7/R9 | Automática |
| Previsão de consumo e plano do mês | teste-casa R10/R14 | Automática |
| Pedidos/entregas unificados, atrasos, duplicidades | teste-casa R9 | Automática |
| Avisos de entrega/atraso com reserva durável | teste-casa R9 + suíte | Automática |
| Carrinhos unidos (falta, sobra, duplicata) | teste-casa R9 | Automática |
| Equipamentos, garantias, preventivas, energia | teste-casa R11 | Automática |
| Economia e promoções | teste-casa R14 | Automática |
| Perguntas naturais do assistente | teste-casa R12/R14 | Automática |
| Interface da Casa (seis áreas, iPhone) | revisão manual no painel | Manual |
| Compra final nas lojas | — | NUNCA (regra permanente) |
| Leitura de pedidos no app da Amazon | app instalado/logado | Pendente homologação |
| Entregas Shopee/ML pelos apps | ADB + apps logados | Parcial (R16); validar prazos reais |
| Parsers de encarte Brasil/Fort/Catarinão | apps reais | Pendente homologação |
| Sincronização/edição de carrinho por loja | seletores DOM | Pendente homologação |
| Cotação dinâmica de frete sem JSON-LD | loja real | Pendente homologação |
| kWh na fatura Celesc (formato do e-mail) | e-mail real | Pendente validar regex |
| Login/MFA das lojas | participação do dono | Alerta pronto; ação é do dono |

## 6. Pendências registradas (com o que cada uma exige)

1. Amazon pelo app: validar tela de pedidos do app da Amazon (exige app logado).
2. Brasil Atacadista/Fort/Catarinão: homologar parsers de encarte com os apps reais.
3. Seletores DOM por loja para sincronização/edição de carrinho (sessão autenticada).
4. Conferir o campo de consumo (kWh) numa fatura Celesc real e ajustar a regex se preciso.
5. Ajustes finos de monitoramento: janelas de busca e pausas estão 8–22h com pausa em CAPTCHA;
   calibrar com uso real.
