# T-balcao-r36 — Balcão R36: homologação completa e continuidade

Roteiro do dono R27–R36, rodada R36.

## Matriz de comportamento (teste-r36-homologacao.js)
As mensagens de teste do roteiro, em sequência, na mesma conversa, com IA, fontes e transporte
simulados (nada sai do aparelho). Para cada uma: fontes lidas, período, filtros, releitura, resposta
entregue, no máximo um ⏳, sem tabela Markdown nem `**`/`#`.

| Mensagem | O que acontece |
|---|---|
| Analisa minha situação financeira atual. | lê finanças |
| E quanto gastei na semana passada? | gastos, semana passada (seg–dom) |
| E em março? | gastos, março passado (fonte só do passado) |
| Qual dessas pendências é mais urgente? | pendências priorizadas |
| Por quê? | explica o que foi dito, sem reler |
| Acompanha os e-mails do Nubank… | acompanhamento ativo depois de ler a fonte |
| Acompanha o preço do café do meu estoque. → Para de acompanhar ele. | cria e encerra o do café |
| Monta a lista de compras e compara os mercados. | cesta (falta → custa → mercado → cabe no mês) |
| O que tenho para resolver amanhã? | **novo:** pendências + agenda + contas de amanhã |
| Atualiza meus saldos e os preços. | finanças e preços relidos na origem |
| Lembra que prefiro café de 500g. | **novo:** vira preferência (Memória), não lembrete |
| Qual opção vale mais? | **novo:** preços por unidade, filtrando o produto da preferência |

## Correções feitas na homologação
- `planejador-consultas`: "vale mais/compensa mais/custo-benefício" → preços com ordem unitária
  (produto do texto, da consulta anterior ou da preferência); pendências com dia → + agenda e contas.
- `agente`: "lembra/anota que prefiro…" grava preferência; comparação sem produto usa a preferência
  mais recente e avisa a análise de que a usou.

## Relatório por rodada (evidências)
| Rodada | Commit | Testes da rodada | Suíte | Publicação |
|---|---|---|---|---|
| R27 regressões | 4f3adcf0cc | teste-r27-regressoes (8) | 131/1* | publicada |
| R28 memória | 69428b45c7 | teste-r28-memoria (3) | 132/0 | publicada |
| R29 finanças | 7fbfdd780d | teste-r29-financas (4) | 132/1* | publicada |
| R30 pedidos complexos | 0cce9f83da | teste-r30-complexos (5) | 133/1* | publicada |
| R31 acompanhamentos | 9edbf71070 | teste-r31-acompanhamentos (4) | 134/1* | publicada |
| R32 Casa e painel | 8ad1582a37 | teste-r32-casa-painel (3) | 134/2* | publicada |
| R33 WhatsApp e voz | de2b11ad29 | teste-r33-whatsapp (9) | 144/1* | publicada |
| R34 desempenho | 403c56e4a3 | teste-r34-desempenho (4) | 145/1* | publicada |
| R35 confiabilidade | d7e6f347ac | teste-r35-confiabilidade (3) | 146/1* | na fila |
| R36 homologação | este commit | teste-r36-homologacao (1 matriz) | 147/1* | na fila |

\* a falha é o teste instável "estação WhatsApp: pede código de pareamento…" (ou "painel: medidas…"
/ "arquivo de vários MB") nas fatias paralelas; isolados passam.

## Pendências (viram R37+)
- **R37 — tokens e custo por tentativa**: a estação de IA grava o uso só no `registros/uso.jsonl`
  dela; a tentativa registra `tokens: null`/`custoUsd: null` (indisponível, não zero). Ligar exige
  mudar o protocolo da estação (`ia.js` + `arquivosIA`) e **reiniciar a estação de IA**: só com ok
  do dono citando "ia".
- **E-mail com envio**: o Google só autorizou leitura. Enviar exige o dono refazer a autorização
  com a permissão de envio (consentimento no navegador); nenhum agente pode fazer isso por ele.
- **Numeração de tarefas**: T-0268–T-0270 colidiram com outros agentes; as rodadas do balcão
  passam a usar `tarefas/T-balcao-rNN.md`.
