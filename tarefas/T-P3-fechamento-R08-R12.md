# P3 — continuidade de desenvolvimento R08–R12

## Entregas desta frente
- R08: contrato de leitura de pedidos, dupla leitura por número exato, normalização de rastreio e estados, integração ao acompanhamento existente. API do Mercado Livre preservada quando disponível.
- R09: resumo de entregas, reposição e conciliação. Importação de estoque sem repetir nomes. A informação de entrega pela loja não confirma recebimento físico.
- R10: comandos "entregas pendentes", "acompanhar minhas compras" e "otimizar carrinho". Nenhum comando dispara pagamento.
- R11: rotas e controles visuais de inventário, condições comerciais, pós-compra e checkout assistido; cotação usa origem autenticada, inclusive ofertas ao vivo.
- R12: conferência do elemento antes de clicar, deduplicação por identidade da oferta e descrição de capacidades coerente com os gates. Testes de regressão adicionados.

## Pendências de implementação antes de liberar
- Contratos específicos por loja (inventário, variante no anúncio, adição exata, edição, condições comerciais e pedidos) ainda exigem seletores fundamentados no DOM real.
- Edição externa de carrinho tem conector, mas ainda precisa de fluxo de autorização/persistência no orquestrador e controles próprios do painel. Sincronização automática continua somente aditiva.
- Consulta de frete por JSON-LD é condicional a CEP explícito; falta cotação dinâmica quando a página não declara frete.
- Consulta comercial não procura/aplica cupons automaticamente; lê valores exibidos quando o contrato estiver disponível. Cashback não é garantia de crédito.
- Comparação de cestas tem motor; falta alimentar cotações equivalentes, com escopo e destino confirmados, na interface.
- Pós-compra por navegador depende dos contratos homologados; não faz paginação de histórico nem devolução automática.
- Notificações proativas das novas pendências ainda precisam ser integradas ao mecanismo existente.

## Etapas finais
Executar a suíte completa na R13, corrigir regressões, homologar individualmente na R14, corrigir e liberar na R15.
Não ativar homologado, pedidosHomologados ou condicoesHomologadas com base apenas em mocks. Não registrar entregas, despesas, pagamentos ou reposições automaticamente por inferência de texto da loja.

A publicação no GitHub não comprova instalação no S20 nem aprovação do publicador. Nenhuma validação ao vivo foi executada nesta frente.
