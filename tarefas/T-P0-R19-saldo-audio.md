# P0 R19 — H02 saldo bancário por voz

Evidência do dono às 16:40: áudio W6 processando seguido de menu Dinheiro (não entendi). O áudio exato/transcrição não está disponível remotamente. Falha reproduzível por inspeção: saldo bancário não constava nas expressões aceitas. Além disso, a rota do Avisos enfileirava nova tarefa de leitura após a transcrição, encerrando a de áudio antes da leitura.

Mudança: aceitar expressões completas inequívocas de saldo (sem classificar comandos de pagamento, transferência, negação ou envio a terceiro). Consultas reconhecidas por voz executam a leitura bancária na mesma tarefa, com sinal de cancelamento, autorização e aceite de transporte existentes. Áudios citados, encaminhados e retomados continuam sem execução automática. Se houver falha antes da entrega, a recuperação mantém o áudio original quando houver armazenamento protegido; a retomada apenas transcreve, exigindo novo pedido para execução.

Validação: novos testes de classificação positiva/negativa, leitura na mesma tarefa e deduplicação. Suíte oficial e áudio real no S20 pendentes. Base: ce5c1b158386895705fbc2cfed28ec5bb78022b3.
