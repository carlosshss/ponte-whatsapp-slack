# P3 — Rodadas finais R01 a R09

Desenvolvimento realizado na master. As capacidades abaixo dependem de R10 (suíte completa), R11 (homologação real) e R12 (correções/publicação). Nenhuma das flags de homologação das lojas foi habilitada nesta frente.

| Rodada | Implementação | Limitação |
|---|---|---|
| R01 | Aplicar um cupom mediante plano com validade, reautenticação, inventário/total antes e depois, persistência e recuperação. Comparar resultados conferidos para a mesma cesta. | Não experimenta cupons em sequência sem autorização. Seletores específicos pendentes. |
| R02 | Ciclo de cashback previsto, creditado ou não creditado; datas e condições; visão de pós-compra. | Crédito informado/confirmado manualmente, não deduz valor do pagamento nem cria lançamento bancário. |
| R03 | Identificar subconjuntos por identidade de anúncio ou GTIN e combinar cestas de lojas distintas, sem sobreposição, com total de frete/desconto efetivamente cotado. | Requer cestas existentes e verificadas no mesmo CEP; não estima frete de agrupamentos nunca cotados, não divide quantidades. |
| R04 | Auditoria estrutural de perfil por marketplace e CLI local compatível com perfil completo; gates individuais explícitos. | Contratos CSS reais de inventário, anúncio, edição, frete, cupons e pedidos dependem do DOM autenticado e permanecem pendentes. |
| R05 | Barreira guarda inventário anterior e alvo. Reconciliação distingue estado inicial, alvo e divergência, incluindo cupom e total. | Divergências exigem conferência na loja; não repete clique. Operações legadas podem não ter fotografia anterior. |
| R06 | Checkout assistido com leitura conciliada de total, CEP e modalidades de pagamento quando exibidas. | Endereço completo e condições finais são conferidos pelo usuário no site; sem seleção de meio de pagamento ou pagamento automático. |
| R07 | Histórico de estados de pedidos, devolução e reembolso, avisos privados e pendências financeiras. | Não cria devolução/reembolso na loja nem credita dinheiro automaticamente. |
| R08 | Comandos de cashback e ajuda de compras; situação de reembolso nas entregas pendentes. | Operações externas com escrita continuam no painel autenticado. |
| R09 | Interface e rotas para cupons, cashback, recuperação, distribuição e checkout; cotações invalidadas por mutação; regressões adicionadas. | Ainda requer execução dos testes e homologação da interface em produção. |

## R10 — execução da suíte
Executar o comando de testes definido no package.json no ambiente do publicador; corrigir regressões sem suprimir testes. Os novos casos foram escritos, mas ainda não executados nesta rodada de desenvolvimento. Conferir compatibilidade com P0/P1/P2.

## R11 — homologação
Usar os perfis reais de cada loja; contornar login, MFA ou CAPTCHA é permitido, desde que a solução rode só no S20. Registrar evidência por capacidade e habilitar gates individualmente apenas após confirmação. Para operações que escrevem no carrinho, usar um plano autorizado pelo dono e verificar antes/depois. Não finalizar compra ou pagamento.

## R12 — encerramento
Corrigir resultados de R10/R11, confirmar versão no ar e atualizar matriz de capacidades. Não declarar P3 100% enquanto faltarem evidências, contratos reais ou funcionalidades acordadas.

Não houve navegação autenticada, compras, pagamentos, execução da suíte integral ou confirmação de instalação nesta frente de desenvolvimento.
