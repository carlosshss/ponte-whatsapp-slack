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
| R9 | Carrinhos, pedidos e entregas | Concluída | (ver git log) |
| R10 | Previsão de consumo e reposição | EM ANDAMENTO | — |
| R11 | Gestão doméstica | Pendente | — |
| R12 | Integração com WhatsApp | Pendente | — |
| R13 | Refatoração visual completa | Pendente | — |
| R14 | Novas funcionalidades | Pendente | — |
| R15 | Revisão e consolidação | Pendente | — |
| R16 | Entregas e alertas de login pelos apps | 60% (ad3bfc7, cba852c; restam parsers) | ad3bfc7, cba852c |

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

## Pendências de homologação (NÃO bloqueiam desenvolvimento)

- Amazon: integração pelo aplicativo / sessão.
- Brasil Atacadista, Fort e Catarinão: homologação dos apps e parsers das telas (R6/R16).
- Contratos DOM por loja para sincronização/edição de carrinho (seletores) — dependem de acesso real.

## Próxima tarefa

R10 — Previsão de consumo e reposição: usar o histórico real de consumo (criado/ultimoUso/
ultimoComprado/compras no estoque), estimar duração dos produtos, prever datas de término, sugerir
quantidades de reposição, priorizar essenciais, considerar produtos a caminho (itensACaminho) e
integrar com estoque, lista de compras e monitoramento de preços.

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

- 16/16 teste-casa.js (5 novos da R9) — 16/12/2026.
- 96 verdes em teste-p2.js (1 skip pré-existente) — 16/12/2026.

## Bloqueios

Nenhum.
