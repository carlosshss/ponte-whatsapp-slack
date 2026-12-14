# P2 — execução das sete rodadas e homologação pendente

Data: 14/12/2026. Escopo: P2; P0 está com DeepSeek e P1 com Claude. Base anterior: merge P2 do Claude fa2186f. A documentação anterior é [T-P2-claude-lotes-5-8.md](T-P2-claude-lotes-5-8.md) e [T-P2-R1-chatgpt.md](T-P2-R1-chatgpt.md). O pedido atual autoriza desenvolvimento e publicação pelo fluxo oficial, não compras reais, logins, alterações de dados de produção ou reinícios avulsos.

## Resultado por rodada

| Rodada | Implementação publicada | Pendência real |
|---|---|---|
| R1 C01/C02/M14 | Pesquisa ao vivo de ML, Amazon, Shopee, fallback explícito, sessão por loja, HTTPS, prazo global, Chromium único e encerramento tardio | Validar Chromium, sessões reais, extração e renovação no S20; Google Shopping continua fonte assistida. |
| R2 C03–C08/C15/C16 | Comparação ligada ao serviço, moeda/estoque desconhecidos, custos parciais, disponibilidade, orçamento, histórico limitado e otimização estimada | Validação dos preços, fretes e cupons reais; frete combinado e equivalência de variantes precisam evidência. Monitoramento existente não foi substituído; histórico novo é de consultas explícitas. |
| R3 C07/C09–C14/C17/C18 | Conferência do anúncio vinculada à revisão, autorização transacional persistida para links de checkout assistido, prevenção de duplicidade e reposição ambígua, cancelamento, pós-venda existente | Sincronização do carrinho externo ainda não integrada: seletores não homologados, quantidade e resultado externo não comprovados. Não confundir subtotal de anúncios com total/endereços/pagamento confirmados. |
| R4 M04/M05/M09/M14/M16/M22/M23 | Endurecimento do conteúdo autorizado, validade, origem, estoque e redação de cookies/senhas; aproveita persistência e webhooks existentes | Testar autenticação, concorrência, restauração e webhook no S20; redação ainda precisa revisão nos processos externos. |
| R5 M08/M11/M18 | Memória rejeita credenciais também em metadados; contabilização IA sem teto, uso não informado; alertas de possível cobrança repetida sem alterar gastos | Validação dos três motores e custos reais; alertas de manutenção e demais recomendações requerem dados comprováveis. |
| R6 M10/M12/M13/M19/M21/M25 | Cancelamento cooperativo, retenção da vaga até término, isolamento de dependência ruim, módulos de compras separados | Executores que ignoram AbortSignal mantêm vaga por segurança; medir CPU/RAM, filas e validar restauração isolada. |
| R7 | 58 declarações de testes em teste-p2.js, incluindo 13 novas desde a transferência ao ChatGPT; revisão sintática de 18 arquivos | Suíte oficial não executada pelo ChatGPT (AGENTS.md: testes apenas no S20). Nenhuma aprovação de produção pode ser inferida. |

## Contrato de integração P2, sem alterar telas P1 nem comandos P0

- POST /api/compras/pesquisa, sessão autenticada + CSRF, corpo {"termo":"café"}. Ofertas locais e ao vivo são retornadas separadamente: ofertas, ofertasAoVivo, lojasConsultadas, comparacao, otimizacaoCarrinho, historicoGravado. Falhas e CAPTCHA/MFA não são contornados.
- POST /api/compras/conferir-revisao, sessão autenticada + CSRF, corpo {"pedido":"<ID de 10 caracteres hex>"}. Somente mesma origem que criou a revisão; reconsulta identidade, preço, vendedor e estoque. Persistência da prova; expiração baseada no primeiro anúncio lido. Nenhum carrinho externo ou pagamento executado.
- POST /api/compras existente: selecionar oferta ao vivo pelo ID emitido à mesma sessão, revisão vigente; preparar com revisão atual; autorizar só depois de conferência válida, quando a oferta veio do navegador. A autorização libera links, não compra nem comprova pagamento.
- O código não altera telas do painel. Para disponibilizar as duas novas operações pela interface, o responsável P1 deve integrar estes contratos; P0 não foi modificado.

## Homologação S20 (não executada neste chat)

1. Verificar o hash do candidato que contém 1679b53 e este relatório; conferir a versão efetiva e o resultado por hash do publicador. Executar a suíte oficial no worktree correto. Rodar node --test teste-p2.js no S20; executar também npm test. Registrar resultados reais, inclusive skips de ambiente; não desativar testes para passar.
2. Usar fixtures sem credenciais reais para testar cancelamento na abertura do navegador, concorrência, timeout global, falhas de disco, isolamento de origem, oferta expirada, alterações de preço/vendedor/estoque, uso único, dedup pós-venda e recuperação.
3. Conferir três lojas com conta autorizada pelo dono. Verificar pesquisa e extração real, moeda/variante, CPF ou credenciais nunca em logs, sessão expirada e CAPTCHA/MFA interrompendo o fluxo. Não contornar bloqueios. Não realizar compra de teste nem modificar carrinho real sem autorização específica. Não liberar homologado:true por teste com mock.
4. Revisar seletores de carrinho e checkout em ambiente permitido. Até existir verificação inequívoca do conteúdo do carrinho e do resultado, não conectar mutação externa ao orquestrador. Pagamento sempre realizado pelo usuário no site.
5. Medir recursos, latência, cancelamentos e recuperação no S20. Validar backup/restauração isolada; não mexer na sessão de WhatsApp. Conferir logs saneados e estados dos motores. 
6. Registrar evidências em tarefas/T-P2-evidencias-S20.md, por requisito e hash: PASS, FALHA, NÃO EXECUTADO, INCONCLUSIVO. Corrigir regressões por commit, preservar P0/P1. Não colocar dados pessoais, cookies, conteúdo de contas nem chaves no GitHub.

## Situação

32 commits desta execução até 1679b53, mais este relatório. Todos publicados no GitHub; implantação e testes no aparelho não verificados. Parser JavaScript sem erro nos 18 arquivos da revisão. Não declarar P2 100% nem afirmar checkout automatizado: restam as integrações de interface, carrinho externo condicionado e homologação local, além dos complementos de cobertura apontados acima.
