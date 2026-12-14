# T-P2-C01 — Matriz operacional de marketplaces

Base: e73fd9fe66cd16bfcb5be6b17ee5a05d1a798c13. A matriz é entregue pelo mesmo serviço de compras e exibida em Casa › Carrinho. Distingue pesquisa, catálogo, conta compradora, frete, cupons, carrinho, pedido, pagamento, rastreio, devolução e reembolso. Não habilita operações externas novas.

## Pesquisa de documentação oficial (14/12/2026)

- Mercado Livre: [Orders](https://developers.mercadolivre.com.br/pt_br/gerenciamento-de-vendas), [Envios](https://developers.mercadolivre.com.br/pt_br/convivencia-me1-me2/gerenciamento-de-envios). A documentação de vendas/entregas não garante permissão de comprador. A Ponte já tem leitura condicionada à credencial e checagem de identidade; falta homologar com conta real.
- Amazon Brasil: [Creators API](https://associados.amazon.com.br/creatorsapi/docs/en-us/api-reference), [registro](https://associados.amazon.com.br/creatorsapi/docs/en-us/onboarding/register-for-creators-api), [migração de PA-API](https://associados.amazon.com.br/creatorsapi/docs/en-us/migrating-to-creatorsapi-from-paapi). Catálogo depende de elegibilidade de associado e credenciais; não é autorização de compra pessoal. A integração não está implementada.
- Shopee: [Open Platform](https://open.shopee.com/documents/v2/OpenAPI). A página oficial encontrada não expôs detalhes suficientes para comprovar uma API de checkout do comprador. Não utilizar credenciais de vendedor como autorização de compra; manter fluxo assistido até homologação.
- Google: [Merchant API](https://developers.google.com/merchant/api/overview), [configuração de checkout](https://developers.google.com/merchant/api/guides/products/checkout-settings). São recursos de Merchant Center; configurar link de checkout para a loja não é executar compra pelo comprador. Usar pesquisa e encaminhamento.

Custos comerciais, limites de uso específicos, credenciais, elegibilidade, documentação autenticada e teste real dependem de homologação. Não são considerados comprovados por esta pesquisa. Não inventar endpoints nem usar métodos que contornem MFA ou bloqueios.

## Aceite
- Executar npm test no S20 (testes adicionados, não executados aqui).
- Abrir Casa › Carrinho e expandir a matriz. Verificar Mercado Livre configurado/pausado, Amazon, Shopee e Google.
- Conferir que a interface não anuncia compra automática, cupom validado ou devolução via API.
- Publicar pela fila; nenhuma sessão ou estado de produção foi alterado.
