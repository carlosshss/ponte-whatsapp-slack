# P0 WhatsApp — Rodadas R05 a R15

Base de trabalho `966b120e42f345a7235b7c5bb7bd2502d1587a9b`. Os números das rodadas foram atribuídos às pendências do [relatório do S20](T-P0-evidencias-S20.md) e aos critérios W01–W10 da [rodada 4](T-P0-rodada4-homologacao.md). Escopo deste trabalho restrito às jornadas da P0.

| Rodada | Trabalho | Aceite a observar |
|---|---|---|
| R05 | Ordenar feedback e resultado dos pedidos | Resultado em transporte suprime aviso ainda não iniciado. Aviso já em envio termina antes do resultado, mesmo quando falha. |
| R06 | Reduzir espera artificial nas consultas locais do Avisos | Resposta breve só para o caminho explicitamente selecionado, na mesma fila do número. |
| R07 | Antecipar o aviso de andamento para 1,3 s | A autorização e o espaçamento continuam valendo. O tempo até o aceite depende da carga e do transporte. |
| R08 | Iniciar leituras bancárias inequívocas do Meu antes da espera por outras mensagens | A consulta aparece uma vez na fila e sai na origem. Áudio, citação e encaminhamento têm seus caminhos próprios. |
| R09 | Restaurar atalhos de consulta no console Meu | `pesquisas` e `como estão as melhorias?` obtêm resposta do módulo correspondente. |
| R10 | Restaurar acompanhamento por número de pesquisa | `pesquisa N` consulta o registro do Meu. Operações da pesquisa continuam condicionadas à origem. |
| R11 | Tratar resultado bancário sem aceite como parcial | O histórico registra a tentativa. O tempo da primeira resposta só existe com aceite confirmado. |
| R12 | Restaurar cinco testes de avisos e canais | Lote por tipo, reenvio privado, erro indeterminado, mensagem de erro e identidade dos canais. |
| R13 | Restaurar três testes de validade de toques e lembretes | Enquete vencida, toque repetido após reinício e avisos de outra ocorrência. |
| R14 | Acrescentar regressões integradas com transporte fictício e rotas do Meu | A resposta breve respeita espaçamento e revogação. O roteador não repete a leitura bancária. |
| R15 | Consolidar a verificação e o roteiro físico | Registrar o hash implantado, a suíte oficial, a evidência por canal e o aceite W09. |
| R16 | Recuperar dois testes antigos de menu por toque | Rotas acessíveis, efeitos após confirmação, escolha por paginação e valores digitados. |

## Verificação no S20

Na cópia de trabalho do celular, consultar `node fila-publicacao.js listar` e o campo `commit` de `~/ponte/VERSAO.json`. Resolver o campo no Git e conferir que ele contém as rodadas deste registro. Validar `~/ponte-work/testes/<hash-completo>.json` para esse mesmo hash. Usar a suíte integral oficial e o recorte `node --test --test-name-pattern='^P0' teste.js`. Registrar totais, falhas e testes ignorados, sem conteúdo de produção. A evidência da base anterior continua no relatório histórico.

Para W09, medir pelo menos 20 consultas locais simples e 20 feedbacks de consulta demorada **por canal**, sob carga normal e distribuídos no tempo. Para cada amostra registrar categoria, canal, horários anônimos, aceite observado e eventual falha. Registrar P50, P95, faltas de resposta, duplicações e carga. A meta é P95 de até 2 s para consultas locais e de até 3 s para o primeiro feedback dos pedidos demorados. Anotar se o resultado chegou antes do limite e dispensou o aviso. Se o aviso chegou, conferir que veio antes do resultado. Uma confirmação interna do transporte e uma confirmação de leitura do WhatsApp são eventos distintos.

## Roteiro de iPhone

Executar sobre o hash confirmado. Guardar os horários, o resultado e a versão do iOS e WhatsApp. O material de teste deve ser fictício. Omitir números, saldos, documentos privados, identificadores de mensagens e códigos de confirmação da evidência.

| Cenário | Como exercitar | Resultado esperado |
|---|---|---|
| H02 | No Meu e no Avisos, escrever `saldo` e gravar a mesma consulta em áudio em mensagens separadas | Filas e origens corretas. Resposta bancária de leitura citada na conversa que enviou o pedido. |
| H05 | No Avisos, abrir `menu dinheiro` e tocar numa consulta de leitura. Reabrir e usar `opções` e `opção <código> N` | Toque real e caminho por texto funcionam separadamente. Opção vencida, repetida ou de outra conversa não executa nada. |
| H07 | No canal autorizado, enviar um PDF e uma foto com conteúdo fictício e legenda `ler`/ `resumir` | A resposta vai à origem. Se a operação estiver desativada no Avisos, o guia explica onde ela está disponível. |
| H08 | Acompanhar pesquisa fictícia e pedido de leitura pelo ID. Repetir cancelamento e retomada em fixture isolada | O mesmo ID mantém a origem. O estado consultado descreve o resultado antes de qualquer repetição. |
| H10 | Conferir uma notificação fictícia no horário de silêncio já configurado e seu recibo ao liberar | O destino original recebe uma cópia. Aceite e recibo aparecem como estágios distintos. |
| H11 | No Meu, escrever `pesquisas`, `pesquisa N` e `como estão as melhorias?` | O status vem dos módulos da ponte. Data e versão da publicação vêm da fila. |

A revisão deste trabalho usou a cópia do GitHub no Codex Cloud. A conexão SSH com os endereços documentados do S20 foi recusada. A suíte oficial, o hash em `VERSAO.json`, a medição W09 e as verificações físicas permanecem pendentes de evidência atual.
