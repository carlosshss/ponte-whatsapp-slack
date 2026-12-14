# P0 R17 — transcrição de áudio no S20

Evidência do dono em 14/12: voz no Avisos recebeu "O transcritor de áudio está indisponível. Escreva seu pedido.". H02 antes não tinha sido executado. A guarda em ponte.js barrava o pedido antes de baixar o áudio.

- A instalação local existente passa a ser detectada se audioNoCelular não foi informado. false explícito permanece respeitado.
- O motivo da indisponibilidade fica no log inicial (sem conteúdo do áudio). Meu consulta disponibilidade novamente; Avisos usa a fila de áudio existente e mantém o arquivo recuperável conforme a política de pedidos, sem executar ação sem texto.
- Nenhum provedor remoto para transcrição; não instala nem baixa modelo automaticamente no boot.

## Validação no S20 (pendente)
1. Confirmar o hash implantado e a suíte oficial, incluindo o novo teste P0.
2. Conferir somente audioNoCelular no config.json e a linha transcritor: disponibilidade inicial no log. Não imprimir o restante da configuração. Se false, ativar pelo fluxo operacional autorizado após conferir memória. Não editar dados para fazer teste passar.
3. Validar /opt/transcritor/bin/python dentro do Ubuntu com import de faster_whisper e av. Se faltar, executar bash s20/instalar-audio.sh no S20 pelo fluxo operacional autorizado e validar modelo. Conferir memória/disco; não reiniciar estação WhatsApp ou IA.
4. Exercitar nota de voz fictícia de leitura nos dois canais; confirmar transcrição e resposta na origem, ausência de execução em falha, recuperação e ordenação.
5. Registrar H02 e W09 conforme T-P0-R05-R15-codex.md.

Base: 36bfb6d3d55097c6c566cfae532d478c92d4a920. O valor real da opção, dependências, suíte oficial e homologação física não puderam ser verificados remotamente.

## R18 — regressão H02

A voz encaminhada no Avisos deve ser transcrita como conteúdo de outra pessoa, nunca executada como ordem. Foi adicionada a proteção no roteamento direto e um teste de transcrição recuperável, encaminhada, citada e original, com origem preservada. A execução oficial no S20 segue pendente.
