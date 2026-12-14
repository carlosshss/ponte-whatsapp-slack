# Evolução da Ponte v4

Base no GitHub em `f20e8b6`. Os commits desse ponto já incluem alterações de jornadas, menu, contexto, fila e entrega do WhatsApp, além das telas Hoje, Casa, Finanças, Documentos, Tarefas, Notificações e Desenvolvimento. Este lote parte dessas mudanças.

## Estado, segurança e ingestão

- M04: limite global e por origem no login, verificação scrypt assíncrona com concorrência limitada, revogação ao mudar a senha e proteção CSRF na saída.
- M05: validação compatível com o estado anterior, cópia da última versão válida e gravação sincronizada. Estado ilegível suspende a partida para evitar efeitos com dados incompletos.
- M14: novas gravações de credenciais exigem `PONTE_SENHA`. A migração dos arquivos existentes continua explícita por `node cripto.js proteger`.
- M22: o receptor confirma somente após gravar o evento. Identificadores da Pluggy ou hashes de conteúdo deduplicam entradas. Consumidores usam `chaveIdempotencia` para deduplicar efeitos entre a execução e a gravação do resultado. O receptor permanece com a implantação atual, sem ativação pública.

Com a ponte parada, `node estado-disco.js verificar` valida as duas versões de estado. `node estado-disco.js recuperar --ponte-parada` instala a última versão válida e guarda o arquivo anterior antes da troca.

A validação funcional e a operação no S20 ficam para a etapa seguinte, conforme solicitado.
