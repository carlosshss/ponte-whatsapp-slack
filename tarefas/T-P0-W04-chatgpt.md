# P0 W04 — resposta imediata ao pedido direto

Pedidos livres em avisos passam a responder pelo transporte autenticado da mensagem recebida, sem lote de um minuto, sem depender do tipo resumos e sem fallback ao grupo. A identidade do destinatário e a conexão são revalidadas antes de enviar. Falhas não devem causar reexecução automática de operações. Teste com Baileys simulado incluído; executar no S20. Incremento de W04; não representa conclusão do P0.
