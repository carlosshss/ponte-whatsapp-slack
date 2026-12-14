# P0 — isolamento de respostas e validade de votos (W03/W05)

Plano de evolução v4. Primeiro incremento, não representa conclusão do P0.

- Contexto de resposta por execução assíncrona, sem destino global compartilhado; tarefas agendadas independentes e encerramento do contexto após o pedido.
- Limite de IA no balcão não modifica cursor de leitura do grupo.
- Rejeitar votos expirados antes de executar qualquer ação, mantendo a retenção de sete dias já existente.
- Testes de concorrência entre Meu e avisos, voto expirado, remetente não autorizado e replay.

Aceite: executar os testes no S20, sem modificar dados reais. Não publicar nem reiniciar sem autorização. W03 persistência de contexto, W05 demais fluxos, W01–W02/W04/W06–W10 e P1/P2 continuam abertos. Limitação: sem acesso ao runtime do S20 neste agente.
