# T-P2-C07-C08 — Combinação de pagamentos por loja

Base: 17c9c132b39c4509ccb0bc5bfce7086ce961844c. P2 / C07-C08.

- Comparar modalidades individuais conhecidas e combinar os menores totais informados de cada loja, mesmo que as formas sejam diferentes.
- Não oferecer combinação se alguma loja não tem cotação, se o carrinho tem item sem preço (guarda existente), ou se o mesmo total já consta em uma forma uniforme.
- Detalhar a modalidade, o valor e as parcelas por loja no WhatsApp e no painel, sem presumir crédito, descontos ou elegibilidade.
- Não modifica checkout, autorização, dados de produção ou sessões.

Aceite: executar npm test no S20; em Casa › Carrinho preencher dois marketplaces com menores valores em formas diferentes e conferir o comando pagamentos do carrinho. Testar uma loja sem cotação e empate. A comparação é restrita ao carrinho selecionado, não otimiza seleção de anúncios nem frete entre lojas.

Validação: testes adicionados a teste.js, ainda não executados no S20. Publicação pela fila existente, sem autorização automática.
