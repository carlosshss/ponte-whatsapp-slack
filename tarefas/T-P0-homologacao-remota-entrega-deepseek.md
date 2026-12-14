# P0 — homologação remota e entrega ao DeepSeek local

Data: 2026-12-14. Base examinada: d37ad56. Última regressão publicada nesta revisão: 726925f424efe70406d76e179d89ce3af2cf5526. Escopo: somente WhatsApp P0.

## Resultado remoto (não é PASS de execução)

| Verificação | Resultado |
|---|---|
| Sintaxe JavaScript | 18/18 arquivos analisados pelo parser, sem erro |
| Inventário de testes | 374 declarações em teste.js; 79 com título P0; zero P0 explicitamente skip/todo |
| Rotas recentes de menu, documentos, pesquisas e melhorias | Métodos de destino conferidos por inspeção de código; guias de dez domínios |
| Autorizações e entrega | Corrigidos dois caminhos de aceite implícito e vinculação da confirmação do Meu à origem |
| Regressões novas | Duas declarações, ainda não executadas no S20 |
| Testes Node, implantação desta revisão, latência e jornada real | Não verificados remotamente |

Arquivos com sintaxe conferida: guias-whatsapp.js, menu.js, ponte.js, agente.js, canais.js, intencoes.js, consultas-whatsapp.js, contexto-direto.js, pedidos-diretos.js, pedidos-arquivos.js, autorizacoes-diretas.js, avisos.js, avisos-baileys.js, avisos-adiados.js, recibos-avisos.js, anexos-diretos.js, referencia-direta.js, teste.js.

## Alterações da revisão

- 2135cf8: resposta direta só conta aceite explícito; solicitação de autorização sem aceite ou com erro de transporte é cancelada; histórico não guarda resposta não confirmada; confirmações no Meu passam pela resposta vinculada ao grupo original, e o arquivo é enviado somente se a identidade continua válida. O aceite não equivale a recibo de leitura.
- 726925f: regressões para retorno undefined, desconhecido, objeto entregue:false, código cancelado e consulta não confirmada.
- Pontos prioritários para teste local: compatibilidade dos mocks antigos que devolvem undefined; entrega de documento autorizado no Meu e Avisos; grupo trocado durante envio; ausência de fallback ao Slack ou grupo novo; status real de transporte. Não relaxar o novo critério de aceite somente para fazer mock passar.

## Missão para o DeepSeek local

Executar o roteiro existente [T-P0-rodada4-homologacao.md](T-P0-rodada4-homologacao.md), incluindo seu complemento W01/W05. Seguir AGENTS.md; não alterar produção diretamente nem reiniciar serviços para testar. Não testar na conta real operações destrutivas, envio a terceiros, pagamentos ou compras. Usar fixtures isoladas. O dono informou que os commits até a quarta rodada estavam em produção; verificar a versão atual, inclusive rodada complementar e esta revisão.

1. Conferir no S20 a versão instalada e o hash completo do candidato que contém 726925f. Registrar somente hash e status, sem conteúdo de VERSAO.json que não seja commit. Conferir resultados por hash em ~/ponte-work/testes/<hash>.json e executar a suíte oficial se não houver resultado válido. Respeitar a fila de publicação.
2. Executar os 79 casos nomeados P0 e a suíte integral, inclusive os testes anteriores relacionados. Registrar contagens reais de pass/fail/skip, nomes de falhas saneados e correções necessárias. Não desligar regressões para passar.
3. Executar H01–H13. No Meu: comandos e guias de dez domínios, linguagem natural, mídia e confirmação; no Avisos: toques, fallback textual, pagamentos apenas simulados, documentos fictícios, restrições administrativas, filas e alertas. Casos negativos de identidade, reconexão e falha de disco em fixtures isoladas.
4. Medir W09 com amostras representativas por canal, sem spam: latência ponta a ponta e feedback inicial, P50/P95, quantidade de amostras, falhas e respostas sem aceite; CPU/RAM e condições de rede. Alvos: 2 s P95 para consultas simples, 3 s para feedback inicial de tarefas demoradas quando viável. Não confundir processamento local, aceite e recibo. Se amostra insuficiente, declarar inconclusivo.
5. Registrar em tarefas/T-P0-evidencias-S20.md a tabela abaixo, sem dados pessoais, segredos, conteúdo do cofre, saldos ou identificadores de conversa. Usar apenas PASS, FALHA, NÃO EXECUTADO ou INCONCLUSIVO; não inventar observações. Se faltar ação manual no iPhone, marcar pendente e informar o teste exato.
6. Corrigir regressões P0 no worktree apropriado, publicar pelo fluxo oficial com testes e revisão. Não tocar P1/P2. Repetir os cenários afetados no hash final. Retornar evidências, não uma estimativa percentual.

| ID | Canal | Hash | Resultado | Evidência anonimizada | Pendência |
|---|---|---|---|---|---|
| Suíte integral | S20 | — | NÃO EXECUTADO | — | Local |
| H01–H13 (uma linha por cenário/canal) | Meu/Avisos | — | NÃO EXECUTADO | — | Local |
| W09 latência | Meu/Avisos | — | NÃO EXECUTADO | — | Local |
| Versão implantada | S20 | — | NÃO EXECUTADO | — | Local |

**Conclusão remota:** revisão estática realizada e correções publicadas; homologação W01–W10 depende das evidências locais. Não declarar 100% antes de fechar todas as lacunas.
