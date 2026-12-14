# W06 / M06 / M20 — Cancelamento de interpretação e acompanhamento

Pedidos livres no balcão de avisos aceitam cancelamento enquanto a IA interpreta. O AbortSignal segue para o motor, bloqueia fallback e impede iniciar qualquer ação após cancelamento. Depois de iniciar ação ou entrega, a operação não oferece cancelamento enganoso. WhatsApp e Central de tarefas distinguem solicitação pendente de interrupção efetiva. Não se repete operação automaticamente.

Aceite: executar npm test no S20; enviar pedido longo, consultar e cancelar antes da ação, verificar isolamento de canal e que nenhuma alteração foi feita. Testar também cancelamento recusado após início de efeito. O teste de fila anteriormente ignorado foi atualizado e reativado. Testes ainda não executados no S20. Sem mudança de sessão ou reinício.
