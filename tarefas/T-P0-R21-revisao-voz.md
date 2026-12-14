# P0 R21 — revisão das fronteiras de autorização da voz

A revisão R20 identificou que o executor já usa op.autorizado como autorização explícita para envio de documento. O callback de disponibilidade do canal usa agora o nome independente aindaAutorizado, para jamais autorizar anexos implicitamente. A ação semântica de leitura passa somente por consultas locais reconhecidas ou tipos bancários permitidos, sem interpretar comandos arbitrários. A agenda literal mantém a rota anterior. Adicionada regressão de voz livre para iniciar atendimento de contato fictício. Testes oficiais S20 pendentes.
