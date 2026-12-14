# P0 — Rodada 4: homologação e evidências de aceite

Data: 2026-12-14. Base auditada: `de8c9e38a60306f6f52f0769cf2c7c1035213d9b`.
Escopo exclusivo: WhatsApp (P0); P1 e P2 não são alteradas.

## Resultado da revisão remota

- Rodadas 1–3 publicadas no espelho GitHub; não confundir isso com instalação no S20.
- Rodada 4: `41c5c48` corrige desfecho de entrega de documentos do cofre; `de8c9e3` reativa a regressão com autorização vinculada, uso único e falha sem desvio ao grupo.
- Verificação estática de sintaxe em 13 arquivos: agente.js, ponte.js, menu.js, intencoes.js, consultas-whatsapp.js, contexto-direto.js, pedidos-diretos.js, autorizacoes-diretas.js, avisos.js, avisos-baileys.js, avisos-adiados.js, recibos-avisos.js, teste.js.
- 369 declarações de testes identificadas estaticamente em teste.js, das quais 74 iniciam com P0; nenhuma dessas 74 declarações está marcada skip/todo. Não são contagens de testes executados ou aprovados.
- Não houve acesso ao S20, logs locais, sessão ou conta real. Não foi executada a suíte Node no ambiente obrigatório. Não há evidência de implantação/revisão aprovada neste relatório.
- Inventário anterior: [T-P0-etapa1-inventario.md](T-P0-etapa1-inventario.md). O inventário estático não garante cobertura de aliases dinâmicos.

## Matriz W01–W10

| Item | Evidência no código | Aceite que falta comprovar |
|---|---|---|
| W01 | Inventário de rotas; revisão obrigatória; testes de comandos | Conferir cada jornada/alias nos dois canais e coletar baseline real |
| W02 | Consultas locais, períodos, composição só leitura, áudio bancário, anexos | Texto e áudio equivalentes, citações, documentos e erros reais |
| W03 | Contexto por origem, TTL, cifragem, referência de pedido, isolamento | Reinício/reconexão; duas tarefas simultâneas e contexto limpo |
| W04 | Valores ausentes, registros parciais, resultado e próximos passos | Conferir respostas com fontes reais indisponíveis, vazias e válidas |
| W05 | Menus paginados, opção textual com código, identidade e expiração | Toques iPhone, fallback, formulários e cobertura de domínios; Documentos/Melhorias não têm menu dedicado identificado. Não liberar administração privada por atalhos para mascarar a lacuna. |
| W06 | Fila, cancelamento durável, histórico, retomada de anexos, deduplicação limitada | Feedback, ID, conclusão, reinício controlado e recuperação; operações sem efeitos duplicados |
| W07 | Autorização de uso único e revisão de alvo, barreira durável, entrega sem fallback | Negativos com alvo alterado, origem errada, código vencido/reutilizado, falha de disco e entrega incerta |
| W08 | Avisos privados, lotes, expiração, silêncio, recibos | Preferências, identidade alterada, reconexão, recibos reais e ausência de duplicidade |
| W09 | P95 local e por jornada, fila/processamento e estados | Medir ponta a ponta no S20, feedback <=3 s, consulta local <=2 s P95, CPU/RAM e amostras/falhas |
| W10 | Suíte com casos P0 e roteiro abaixo | Suíte completa aprovada no hash implantado, revisão, homologação nos dois números e evidência de produção |

## Gate 1 — conferência do candidato no S20

Apenas no S20, na cópia de trabalho autorizada, respeitando AGENTS.md. O publicador-chat continua como único instalador. Não reiniciar serviços separadamente, não editar ~/ponte, não mexer em sessão, estado/config ou credenciais.

1. Confirmar que o master local inclui a base acima (`git merge-base --is-ancestor de8c9e38a60306f6f52f0769cf2c7c1035213d9b HEAD`) e que não há alterações soltas. Registrar o hash completo com `git rev-parse HEAD`.
2. Usar a conferência oficial `node publicar.js --quem chatgpt --candidato <hash completo>` apenas se a fila ainda não tiver conferido esse candidato. Não usar --ok-do-dono em uma conferência. A fila e o publicador mantêm suas travas e gates.
3. Conferir `~/ponte-work/testes/<hash completo>.json` (campos ok, passaram, falharam, desligados, falhas). Exigir ok true, passaram >0, falharam 0; revisar testes desligados, especialmente P0. Testes rejeitados bloqueiam avanço; corrigir e testar o novo hash.
4. Usar a fila existente; `node fila-publicacao.js listar` para consultar. Não substituir o publicador nem forçar um merge. Confirmar revisão e instalação pelos registros efetivos.
5. Ler exclusivamente o campo commit de `~/ponte/VERSAO.json` (não divulgar outros campos). Resolver a abreviação no Git e comprovar que o hash instalado inclui a revisão P0 e que a suíte daquele hash está aprovada. Se houver mudanças P1 concorrentes, o hash integrado deve ser testado também.

## Gate 2 — roteiro manual

Usar dados fictícios/inofensivos, no canal autorizado. Consultas reais somente leitura e evidência anonimizada. Não comprar, pagar, excluir dados reais, encaminhar documento privado a terceiros, alterar sessão ou disparar mensagens externas como teste. Casos destrutivos/concorrência/reinício e falha de disco só em ambiente de teste isolado do S20. Não reiniciar produção apenas para medir.

| ID | Teste | Canal | Resultado esperado |
|---|---|---|---|
| H01 | Quanto gastei hoje? e ontem?; conta a pagar até o fim do mês | Meu e Avisos | Períodos corretos; fonte; sem presumir zero |
| H02 | Saldo por texto e áudio; extrato; quanto posso gastar | Meu e Avisos | Mesmo serviço bancário de leitura; saldo distinto de estimativa |
| H03 | Agenda hoje; agenda depois de amanhã; consulta de reposição | Meu e Avisos | Dados reais disponíveis; sem inventar compromisso/item |
| H04 | Consultas de assuntos diferentes; complemento temporal; retomar consulta | Meu e Avisos | Ambiguidade tratada; histórico de outra origem invisível |
| H05 | Menu hoje/dinheiro/compras/agenda; opções; código; voltar; páginas | Avisos/iPhone | Opções reais; antigo/vencido/repetido não executa; sem ocultar restrição de canal |
| H06 | Agenda/estoque/atendimento com fixtures isoladas | Ambos conforme política | Criar, editar, cancelar ou concluir com estado real; autorização quando aplicável |
| H07 | PDF/foto fictícios com legenda explícita; pedir documento do cofre fictício | Ambos conforme política | ID, leitura e autorização; arquivo só no canal original, falha não confirma entrega |
| H08 | Pesquisa fictícia; pedidos ativos; pedido Wn; cancelar/retomar leitura | Meu e Avisos | ID real, feedback, cancelamento confirmado, não repetir efeito incerto |
| H09 | Código errado, vencido, reutilizado e de outra origem; alvo alterado | Fixtures isoladas | Não executar; histórico de autorização coerente |
| H10 | Aviso fictício em silêncio, reenvio, destinatário alterado, recibo | Fixtures isoladas + verificação real somente leitura | Nunca desviar aviso privado; não duplicar; aceite distinto de recibo |
| H11 | Melhorias/status/publicação e revisão | Meu | Revisão obrigatória e teste efetivo, sem anúncio de publicação falsa |
| H12 | Reinício/reconexão, tarefas intercaladas, falha de gravação | Fixtures isoladas | Contexto isolado, cancelamento e efeitos preservados sem duplicidade |
| H13 | desempenho consultas; desempenho whatsapp; métricas externas | Meu e Avisos/S20 | Amostras, P95, falhas, filas e estados; medir transporte separadamente |

## Gate 3 — medir e registrar

Para cada H01–H13 registrar data/hora, hash implantado, canal (Meu/Avisos, sem número), cenário, esperado, observado anonimizado e PASS/FALHA/NÃO EXECUTADO. Guardar apenas metadados; nunca conteúdo de cofre, identificadores de mensagem, telefone, tokens ou saldos em commit.

Coletar amostra representativa de pelo menos 20 consultas simples e 20 feedbacks demorados por canal se for seguro e respeitar limites de envio. Registrar n, P50/P95, taxa de ausência de feedback, falhas e duplicações; latência de ponta a ponta medida desde recebimento até aceite/recibo identificado. Não confundir leitura do destinatário com aceite. Registrar CPU/RAM e condições de rede sem dados privados. Meta de 2 s P95 para consultas simples e 3 s de feedback para tarefas demoradas; se não houver amostras suficientes, marcar inconclusivo.

## Decisão

Estado atual: **implementação e auditoria estática publicadas; homologação operacional pendente**.

Não declarar P0 100% até fechar as lacunas de cobertura W01/W05, aprovar a suíte integral no hash implantado e obter evidências W09/W10. Registrar cada falha como pendência e corrigir somente P0; não ampliar escopo para P1/P2. A existência deste roteiro não é homologação e nenhuma caixa foi marcada como PASS sem execução.

## Complemento W01/W05 — rodada adicional (14/12/2026)

O dono informou que todos os commits anteriores estão em produção; esta informação não comprova sozinha os resultados de cada cenário H01–H13. A rodada adicional acrescenta:

- `guias-whatsapp.js`: dez domínios com comandos determinísticos no Meu; balcão com instruções de documentos condicionadas a `avisosOperacoes`, sem listar dados privados; melhorias direcionadas ao Meu e painel.
- `menu.js`: 12 opções na tela principal, com Documentos e Melhorias agrupados numa entrada. Submenus e atalhos `menu documentos` e `menu melhorias`; autorização e pesquisa só quando habilitadas. O guia não executa nenhuma alteração de melhoria nem entrega de arquivo.
- `ponte.js`: rotas reais de pedidos, autorizações e pesquisas com origem validada, bloqueio de aliases administrativos do balcão e exclusão do módulo de melhorias da cadeia desse canal.
- `agente.js`: guia textual no Meu e rejeição de ações de melhoria propostas pela IA a partir do balcão.
- `teste.js`: três novas regressões sobre domínios, menus/capacidades e restrição administrativa. A execução no S20 continua necessária.

### Complemento do inventário de navegação

| Área | Meu (texto) | Avisos (menu) |
|---|---|---|
| Hoje | menu hoje | menu hoje |
| Dinheiro | menu dinheiro | menu dinheiro |
| Compras | menu compras | menu compras |
| Casa | menu casa | menu casa |
| Agenda | menu agenda | menu agenda |
| Contatos | menu contatos | menu contatos |
| Documentos | menu documentos | menu documentos (capacidades conforme configuração) |
| IA | menu ia | menu ia |
| Melhorias | menu melhorias | menu melhorias (orientação; gestão exclusiva Meu/painel) |
| Sistema | menu sistema | menu sistema |

Repetir H05, H07 e H11 com os novos atalhos. Confirmar que `como estão as melhorias?`, `pode aplicar`, `mudar 12`, `feita 12` e pedido livre de desenvolvimento no balcão não alteram melhoria; não executar comandos administrativos de teste no ambiente real. Confirmar as opções de documentos com operações habilitadas/desabilitadas em fixtures isoladas. A cobertura de navegação de dez domínios é implementada, não equivale à confirmação de todos os aliases dinâmicos ou de todas as jornadas reais. Ainda faltam W09/W10 no S20, a conferência W01/W05 em uso e evidências de instalação dos novos commits.
