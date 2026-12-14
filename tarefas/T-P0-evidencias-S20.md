# P0 — evidências da homologação operacional no S20

- **Rodada:** 14/12/2026, 13:16–14:24 (America/Sao_Paulo).
- **Agente:** DeepSeek local (`deepseek`).
- **Escopo:** somente P0 WhatsApp. P1 e P2 não foram alterados por esta rodada (o master já os continha).
- **Hash das medições finais:** `dfacc3fddf81fda8cbdf42b237259dc8af047fe8` (instalado às 14:14).
- **Anonimização:** sem telefone, id de mensagem ou de conversa, conteúdo do cofre, saldos ou valores. Só contagens, estruturas de resposta, tempos e trechos impessoais.
- **Status usados:** PASS, FALHA, NÃO EXECUTADO, INCONCLUSIVO. Onde não houve medição, não há PASS.

## 0. Resultado

A versão instalada inclui a revisão P0 e a suíte oficial está verde (457 passaram, 0 falharam, 13 desligados; os 79 casos P0 passam).
A rodada ganhou evidência real dos dois canais para H01–H05 (parte em 496a9ab, repetida em dfacc3f) e cobertura P0 por testes para o restante.
**A P0 não é declarada concluída nesta rodada:** W09 tem amostra insuficiente e há alvo de latência estourado no Avisos, a fila de feedback teve um caso fora de ordem, e faltam os testes manuais de iPhone (áudio, toque real, mídia). Ver §5.

## 1. Gate 1 — versão instalada (S20)

| Verificação | Resultado |
|---|---|
| `git rev-parse HEAD` em `~/src/ponte` | `dfacc3fddf81fda8cbdf42b237259dc8af047fe8` |
| `git status --short --branch` | `## master...origin/master` (limpo) |
| Campo `commit` de `~/ponte/VERSAO.json` (só esse campo foi lido) | `dfacc3fddf` → resolve para o hash acima |
| `git merge-base --is-ancestor` | sim para `de8c9e38a60306f6f52f0769cf2c7c1035213d9b` (base auditada), `2135cf8b3aa858214e37fbe82b8d8bc5932b053b`, `726925f424efe70406d76e179d89ce3af2cf5526` (revisão da homologação), `d37ad56fb8991eda7d5379bf7fdac39ada219b78` (W01/W05) e `496a9ab5049c357b290dcd722eed1cc6aa5834a0` (início da rodada) |
| Resultado oficial do hash (`~/ponte-work/testes/dfacc3f...json`) | `ok:true`, `passaram:457`, `falharam:0`, `desligados:13`, `falhas:[]`, `em:2026-12-14T17:14:21.886Z` |
| Fila | item `20261214-141222-ccb9d3` → `publicada dfacc3fddf`; `node fila-publicacao.js listar` sem item em fila/testando/integrando/publicando na checagem das 14:22 |
| Suíte oficial do candidato inicial `496a9ab504...` | `ok:true`, `443` passaram, `0` falharam, `13` desligados |
| Reexecução manual no `496a9ab504...` com `NAVEGADOR=/data/data/com.termux/files/usr/bin/chromium-browser` (mesmo ambiente do publicador) | `node --test teste.js`: tests 456, pass 443, fail 0, skipped 13, duration_ms 94907 — igual ao resultado oficial |
| P0 nomeados reexecutados | `node --test --test-name-pattern='^P0' teste.js`: **79/79 pass** em 496a9ab, 79/79 em ae7af95 e 79/79 em dfacc3f (0 fail, 0 skip) |
| Resultado oficial do hash `ae7af95b17...` | `446` passaram, 0 falharam, 13 desligados |

O master andou durante a rodada por publicações concorrentes de outros agentes: `55ec3050fe`, `80d42fa0ab`, `ae7af95b17`, `cd0c49ceae` … até `dfacc3fddf` (34 commits P2 entre `ae7af95` e `dfacc3f`, mais a T-0054 do reparo da ordem da fila). Nenhuma dessas alterações foi feita por este agente. Cada instalação reexecutou a suíte oficial e todas as versões observadas tinham resultado `ok:true`; a ancestralidade P0 foi conferida em todas. O hash final acima é a última versão instalada enquanto a rodada fechou.

## 2. Suíte integral e testes desligados

- **Suíte integral (oficial, hash dfacc3f):** 457 passaram · 0 falharam · 13 desligados · 0 cancelados · 0 todo.
- **Os 79 casos nomeados P0:** 79 passaram · 0 falharam · 0 skip (execução filtrada por `--test-name-pattern='^P0'`). `grep` mostra 79 declarações `test('P0…` e **zero** `test.skip('P0…`.
- **Os 13 desligados** são: 12 `test.skip` antigos registrados na T-0043 (avisos×4, ia-externa×1, menu×3, canais×1, lembretes×2, painel-api-chat×1) e 1 `painel no navegador` que só roda quando `PONTE_CHROMIUM` existe (no Termux existe só o Chromium do `NAVEGADOR`; os caminhos procurados por `acharChromium` não existem). Nenhum deles se chama P0.
- **Revisão dos 12 desligados (worktree isolado `t-0053`, sem commit, base 496a9ab):** os 12 foram temporariamente religados só para diagnóstico — todos falharam. Um (avisos: agrupamento por minuto) deixou a promessa pendente e travou a suíte (morto por timeout de 420 s); os outros deram AssertionError/TypeError (assinatura de retorno de avisos, expectativa antiga de menu/confirmação, `PORTAS` agora inclui `painel` vindo da P1, texto de aviso antigo de lembrete, 428 em vez de 400 no /api/chat, credencial do DeepSeek no ia-externa). Não foram religados e não fizeram parte da contagem oficial.
- **Nenhum teste foi desativado nesta rodada.**

## 3. Gate 2 — H01–H13

**Como as linhas de 'mensagem real' foram feitas.** O agente enviou mensagens pelo próprio número do dono usando o endpoint local da estação (`POST 127.0.0.1:3994/enviar`), sem escrever em `~/ponte` nem reiniciar serviços. O conteúdo foi só leitura ou fictício/inócuo; nenhuma operação destrutiva, compra, pagamento ou envio a terceiros. Tempo de ponta a ponta = t0 do POST → primeiro `GET /mensagens` (polling 250 ms) da resposta nova. Isso inclui transporte, digitação e fila. As linhas 'fixture' usam os 79 casos P0 da suíte no hash final (forEach listado ao lado do teste).

| ID | Quando (BRT) | Canal | Hash | Cenário → esperado | Observado (anonimizado) | Resultado | Pendência |
|---|---|---|---|---|---|---|---|
| H01 | 13:38–13:39; 14:20 | Meu | 496a9ab→dfacc3f | gastos hoje/ontem e contas até o fim do mês → período correto, fonte, não presumir zero | "quanto gastei hoje?" → *Gastos registrados — 14/12/2026*, 1 lançamento, rodapé *Registro consolidado disponível; não é todo o extrato bancário*; "e ontem?" → 13/12/2026, 2 lançamentos; "contas a pagar até o fim do mês" → *Contas em aberto — 14/12/2026 a 31/12/2026*, 0 registros e ressalva de lista separada de faturas | PASS | — |
| H01 | 14:20–14:22 | Avisos | dfacc3f | idem, pelo número de avisos | "quanto gastei hoje?" → 14/12/2026; "quanto gastei ontem?" → 13/12/2026 (5 lançamentos); "contas a pagar até o fim do mês" → 14/12 a 31/12, 0 registros, mesma ressalva | PASS | — |
| H02 texto | 13:39 | Meu | 496a9ab | saldo, extrato e "quanto posso gastar" → mesmo serviço bancário de leitura; saldo distinto de estimativa | "saldo" → bloco *Saldo* com Em conta/Cartões e "2 sem saldo" (valores omitidos); "extrato" → *Últimas saídas* com datas; "quanto posso gastar" → *Livre agora* com "Em conta" e hora da leitura do saldo; marca leitura de 14/12 13:30 | PASS | — |
| H02 texto | 13:43; 13:53–13:54 | Avisos | 496a9ab→ae7af95 | idem | "Quanto posso gastar" pelo menu Dinheiro/opção → *Livre agora* com hora de leitura; "saldo" → *Saldo* (6,0 s ponta a ponta); "extrato" → *Últimas saídas* (5,5 s) | PASS | — |
| H02 áudio | — | Meu | — | saldo por áudio equivale ao texto | — | NÃO EXECUTADO | Enviar um áudio no Meu (ou no Avisos) pelo iPhone com "quanto tenho de saldo?" e conferir transcrição + mesmo saldo |
| H02 áudio | — | Avisos | — | idem | — | NÃO EXECUTADO | idem |
| H03 | 13:39; 14:20 | Meu | 496a9ab→dfacc3f | agenda hoje; depois de amanhã; reposição | "agenda hoje" → 2 compromissos sem horário; "agenda depois de amanhã" → 16/12, nenhum compromisso, com aviso de agenda local; "o que está faltando em casa" → *O que repor em casa*, grupo Acabando com 5 itens | PASS | — |
| H03 | 14:21 | Avisos | dfacc3f | idem | mesmos blocos (agenda hoje com 2; 16/12 vazio; Acabando 5 itens) | PASS | — |
| H04 | 13:38–13:39 | Meu | 496a9ab | assuntos diferentes, complemento temporal, retomar consulta; histórico de outra origem invisível | "e amanhã?" após gastos+contas → *Qual assunto deseja consultar nesse período?* (pede o assunto, não escolhe por conta); "consultas recentes" listou 3 assuntos; "retomar consulta gastos" → *Resultado anterior … Não é uma nova leitura* com detalhes | PASS | — |
| H04 | 14:21 | Avisos | dfacc3f | idem; contexto apartado do Meu | "e amanhã?" → mesma pergunta de ambiguidade; "consultas recentes" do Avisos listou só os assuntos do próprio Avisos (sem os do Meu); "retomar consulta gastos" devolveu o resultado anterior | PASS | — |
| H05 | 13:40 | Meu | 496a9ab | menu hoje/dinheiro/compras/agenda; opções; voltar; páginas | "menu hoje" → 3 opções; "menu dinheiro" → 4; "menu compras" → 4; "menu agenda" → 2; opções reais de cada domínio | PASS | — |
| H05 | 13:43–13:46 | Avisos | 496a9ab | idem, por toque/enquete e por fallback textual | enquete principal com 12 opções; "opções" devolveu lista numerada com código; `opção <codigo> 1` entrou em Dinheiro (12 opções); código antigo e código já usado → *Opção inválida, antiga ou já usada*; "voltar" voltou à principal; "menu hoje/compras/agenda/sistema" abriram suas enquetes; Documentos só mostrou 4 opções sem as operações privadas; Melhorias só a orientação *disponíveis no Meu e painel* | PASS | Página: as telas abertas não paginaram (máx. 11 itens); coberto pelo teste P0 W05 "páginas e voltar por texto não executam ações" |
| H06 | dfacc3f | Ambos (fixture) | dfacc3f | agenda/estoque/atendimento com estado real e autorização → criar, editar, cancelar, concluir em fixture | testes P0: "formulário pertence à origem e não executa sem gravação durável", "formulário em execução local não pode ser repetido após dois minutos", "toque preserva a origem e não executa após falha de persistência", "tela de pedido antigo não cancela nem altera formulário novo", "ação especial de corte não aceita toque repetido ou origem alterada", "voto expirado ou repetido no grupo nunca executa a ação" — 79/79 passam | PASS | não executado no canal real (escrita/exclusão proibida pelo roteiro) |
| H07 | dfacc3f | Ambos (fixture) | dfacc3f | PDF/foto fictícios com legenda; documento do cofre fictício → ID, leitura, autorização; só no canal original; falha não confirma entrega | testes P0: "documento do cofre exige autorização e nunca desvia ao grupo", "legenda de anexo é explícita e não confunde documento com nota", "investigação direta sem entrega por origem não é iniciada no grupo", "autorização de exclusão vinculada ao canal, expira e é consumida uma vez", "homologação: autorização sem aceite do aviso é cancelada e código não libera arquivo" — 79/79 passam | PASS | falta o envio real de PDF/foto fictícios pelo iPhone (não feito) |
| H08 | 13:47–13:48 | Meu / ambos | 55ec305→dfacc3f | pesquisa fictícia, pedidos ativos, pedido Wn, cancelar/retomar → ID real, feedback, cancelar confirmado, não repetir efeito incerto | "pedidos whatsapp" listou W1/W2 (consulta bancária, encerrado) e "pedido W1" trouxe o estado; testes P0 W06 cobrem fila/cancelamento/retomada/barreira ("fila direta permite consultar e cancelar…", "cancelar interpretação não executa ações…", "pesquisa direta preserva origem…", "pedidos ativos não incluem autorização encerrada…", "barreira persistida…") | PASS | pesquisa fictícia real e cancelamento/retomada manual não executados; "pesquisas" digitado no Meu caiu no caminho de IA (ver §5) |
| H09 | dfacc3f | Fixtures | dfacc3f | código errado, vencido, reutilizado, outra origem, alvo alterado → não executar; histórico coerente | testes P0 W07: "confirmação vinculada ao dono recusa identidade ausente"; "autorização de exclusão é vinculada ao canal, expira e é consumida uma vez"; "autorização cheia, expirada e falha de gravação nunca liberam ação indevida"; "falha na barreira persistente não libera uma segunda tentativa de efeito" — 79/79 passam | PASS | — |
| H10 | dfacc3f | Fixtures | dfacc3f | aviso fictício em silêncio, reenvio, destinatário alterado, recibo → nunca desviar aviso privado; não duplicar; aceite ≠ recibo | testes P0 W08/W09: "mover aviso não altera recibo e restaura estado se não gravar"; "fila privada ilegível não é sobrescrita por aviso novo"; "lote comum não redireciona ao grupo novo"; "aviso privado sem destinatário original jamais usa o grupo"; "avisos imediatos simultâneos idênticos compartilham envio…"; "ausência de confirmação não vira primeira resposta aceita"; "aviso privado expira com canal desligado, sem redirecionamento" — 79/79 passam | PASS | — |
| H11 | dfacc3f | Meu (fixture) | dfacc3f | melhorias/status/publicação e revisão → revisão obrigatória e teste efetivo, sem anúncio de publicação falsa | testes P0 W01: "revisão obrigatória é estrita e vinculada à versão da cópia"; "nem toque manual publica revisão rejeitada, indisponível ou desatualizada"; "parecer volta ao desenvolvedor e a versão corrigida é revisada antes de publicar"; "guias do Meu cobrem domínios e não autorizam operações por texto"; "documentos e melhorias navegam sem liberar capacidades desativadas"; "interpretação de melhoria pelo balcão não chega ao executor administrativo" — 79/79 passam | PASS | não executar comando administrativo no canal real (proibido pelo roteiro) |
| H12 | dfacc3f | Ambos (fixture) + reinícios reais | dfacc3f | reinício/reconexão, tarefas intercaladas, falha de gravação → contexto isolado, cancelamento e efeitos preservados sem duplicidade | testes P0 W02/W03/W06; e durante a rodada a produção reiniciou várias vezes (instalações dos hashes) e `pedidosDiretos` manteve W1–W4 (4 itens, seq 4) sem duplicar efeitos; após novo reinício o "desempenho whatsapp" ainda mostrou os 2 pedidos do Meu | PASS | — |
| H13 | 13:39–13:46; 13:53 | Meu / Avisos/S20 | 496a9ab→dfacc3f | desempenho consultas; desempenho whatsapp; métricas externas → amostras, P95, falhas, filas, estados | "desempenho consultas" → 10 amostras, P95 36 ms (processamento local) no Meu; 2 amostras, P95 17 ms no Avisos; "desempenho whatsapp" → 2 pedidos consulta bancária (P95 933 ms, 0 sem feedback, 2/2 aceitas, estados encerrado:2); depois 4 pedidos no total (Meu 2, Avisos 2), 0 falhas, 0 fila, 0 rodando | PASS | os valores internos não incluem a espera de 7 s do agrupador do Meu nem a digitação do Avisos; ver §4 |

## 4. W09 — latência ponta a ponta, feedback, carga e rede

**Método.** t0 = início do POST na estação local; t1 = instante em que a primeira mensagem nova resposta aparece em `GET /mensagens` (polling 250 ms). O intervalo inclui transporte + digitação do Avisos + espera do agrupador do Meu (~7 s para texto que não é consulta local). As medições do canal são separadas: "desempenho consultas" mede só o processamento local (em memória); "desempenho whatsapp" mede criadoEm→primeiraRespostaEm de pedidos diretos e NÃO inclui a espera de 7 s, nem o tempo de digitação antes do aceite.

| Categoria | Canal | n | P50 | P95 | Alvo | Leitura |
|---|---|---:|---:|---:|---|---|
| consulta local simples, ponta a ponta | Meu | 13 | 518 ms | 901 ms | 2 s | PASS nas amostras (abaixo de 2 s) |
| consulta local simples, ponta a ponta | Avisos | 12 | 4.895 ms | 8.962 ms | 2 s | **FALHA nas amostras**: inclui a digitação anti-bloqueio + fila do Baileys |
| feedback interno de pedido demorado (criadoEm→primeiraRespostaEm) | Meu | 2 | 772 ms | 933 ms | 3 s | PASS (2/2 até 3 s) |
| feedback interno de pedido demorado | Avisos | 2 | 3.181 ms | 3.461 ms | 3 s | **FALHA**: só 1/2 até 3 s (W4 = 3.461 ms) |
| resposta de pedido bancário, ponta a ponta observada | Meu | 2 | 8.359 ms | 8.570 ms | — | inclui ~7 s de espera antes de criar o pedido |
| resposta de pedido bancário, ponta a ponta observada | Avisos | 2 | 5.781 ms | 6.035 ms | — | inclui digitação/fila; ver achado de ordem abaixo |

- Contadores do estado (via `metricasWhatsApp` em `painel-trabalho.js`): **4 pedidos**, 0 fila, 0 rodando, 0 falhas, 0 interrompidos, 0 sem primeira resposta; 3 de 4 com primeira resposta ≤3 s; **P95 global da primeira resposta = 3.461 ms**. Por canal: Meu — 2 pedidos, P95 933 ms, 2/2 ≤3 s; Avisos — 2 pedidos, P95 3.461 ms, 1/2 ≤3 s.
- Estado de notificações (`historicoEntrega`): 18 eventos no snapshot — 11 avisos privados, 4 avisos públicos, 3 em espera privados. `avisos.ativo=true`; nenhum conteúdo.
- Amostras de notificação: **14 pedidos** das duas origens, 0 falhas, 0 duplicações observadas; `historicoEntrega` só como contagem.
- **Achado de ordem (FALHA):** no Avisos, para "extrato" (W4), a resposta final apareceu aos 5,5 s e o aviso "⏳ Consulta bancária W4 processando. Consulte pedido W4." apareceu aos 8,1 s — depois da resposta final (o temporizador de 3 s disparou enquanto a entrega final ainda esperava a digitação do Baileys). A mensagem de estado fica errada na ordem. Registrado para correção; não foi alterado na rodada.
- **Carga/ambiente (snapshot 16:56 UTC):** loadavg 16.56 (1 min), 17.02 (5 min) — havia testes/publicação concorrentes rodando (fila P2); MemTotal 7,2 GB, MemAvailable 2,0 GB, SwapFree 1,4 GB; TCP a web.whatsapp.com:443 = 59 ms; 1.1.1.1:53 = 16 ms. Os tempos acima foram medidos com essa carga alta e são conservadores.
- **Amostra insuficiente:** 13 consultas locais (Meu) e 12 (Avisos) < 20 por canal; 2 feedbacks por canal < 20. **Portanto a meta P95 de W09 fica INCONCLUSIVO**; as poucas amostras já mostram o alvo de 2 s estourado no Avisos e um feedback > 3 s. Faltam 20+ amostras de cada tipo/canal em condição normal e uma decisão sobre o atraso de digitação (que hoje é regra anti-bloqueio do number Avisos).

## 5. Pendências — o que falta para declarar a P0 concluída

1. **W09 (bloqueia aceite):** repetir sob carga normal com ≥20 consultas simples e ≥20 feedbacks por canal; hoje há só 13/12 e 2/2. O alvo de 2 s estoura no Avisos (P95 8,962 s) e um feedback levou 3,46 s. Apurar o temporizador que chega depois da resposta (W4).
2. **Testes desligados:** 12 `test.skip` antigos continuam desligados (T-0043); ao religar em worktree isolado, os 12 falham (um trava a suíte). São dívida de cobertura e devem ser corrigidos/religados sem desativar novos testes. O `painel no navegador` só roda se `PONTE_CHROMIUM` existir.
3. **Ação manual no iPhone (não feita):** enviar áudio de saldo (H02) nos dois canais; toque real em enquete do Avisos (usamos o fallback textual `opções`/`opção código N`, que funcionou; o toque de UI não é a mesma coisa); enviar PDF/foto fictícios com legenda (H07); pesquisa fictícia e cancelar/retomar pelo canal (H08); conferir silêncio/reenvio/recibo real (H10).
4. **Cobertura de fixtures:** H06, H07, H09, H10, H11 e H12 foram exercitados pela suíte P0 (79/79) e pelo estado preservado após reinícios, mas não há um log separado de fixture desta rodada; se o aceite exigir ensaio manual, renovar os fixtures isolados.
5. **Observação:** no Meu, digitar `pesquisas` e `como estão as melhorias?` caiu no caminho da IA (não foi reconhecido pelo atalho; a IA respondeu pergunta sobre pesquisas). Não foi uma regressão da homologação; usei os casos da suíte para H11. Fica registrado que esses dois textos não estão cobertos pelos guias.

**Conclusão:** Gate 1 + suíte PASS; H01–H05 com evidência real nos dois canais (com repetição em dfacc3f); H06–H12 cobertos por testes P0 em fixtures; **restam W09 com amostra insuficiente e alvos estourados, 13 testes desligados e os testes manuais de iPhone. A P0 não está concluída ao fim desta rodada.**

*Evidências desta rodada: saídas oficiais por hash em `~/ponte-work/testes/<hash>.json`, logs por hora em `~/ponte/ponte.log` (sem conteúdo), mensagens reais de leitura e estado em memória do S20; observações cruas (com valores) ficaram só em `~/dsh-homolog/` no S20 e não foram commitadas.*
