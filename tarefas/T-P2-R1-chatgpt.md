# P2 — Rodada 1, integração inicial (ChatGPT)
 
Escopo exclusivo P2, pedido do dono em 14/12/2026: "Você assume a p2 agora". P0 pertence ao DeepSeek; P1 ao Claude. A interface visual e os comandos de WhatsApp permanecem como estão.

- 80d42fa: pesquisa transitória em Mercado Livre, Amazon e Shopee, falhas independentes, links HTTPS com identidade de anúncio, resultado isolado pela origem e validade de dez minutos.
- 6354d26: integração ao serviço existente de compras, sem alterar o contrato de buscar() ou as consultas locais; limite de um Chromium simultâneo; pesquisa explícita via buscarAoVivo().
- 4e0ad86: rota de backend exclusivamente de compras POST /api/compras/pesquisa, autenticada, com CSRF, corpo {"termo":"café"}. Retorna ofertas monitoradas e ofertasAoVivo separadamente, lojasConsultadas e motivo. Nenhuma tela da P1 foi alterada.
- 051a328: duas regressões para origem, expiração, fallback, duplicidade e consultas concorrentes.

O código de busca não altera carrinho externo, não confirma pagamento, não grava credenciais. A seleção local da oferta ao vivo exige a mesma origem e cache válido; ainda não é comprovação de equivalência ou estoque. Não fornecer códigos de sessão nem cookies em logs ou testes.

Validação remota: parser JavaScript sem erros nos quatro arquivos alterados. Não executei a suíte: AGENTS.md exige S20. A publicação no GitHub não comprova instalação. Pendências R1: validar integração no S20 com Chromium e contas autorizadas, expiração/renovação de sessão, limites de tempo inclusive inicialização, precisão da extração e navegação; apresentar a pesquisa ao vivo na interface somente com integração coordenada com o responsável P1; P0 não alterada. Não marcar R1 como homologada. R2–R7 seguem o plano acordado.
