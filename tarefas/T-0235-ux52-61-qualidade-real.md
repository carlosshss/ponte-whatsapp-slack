# T-0235 — Casa UX52–UX61: qualidade real das recomendações e gate de homologação

Data: 17/12/2026. Base observada: versão em produção 520ab995c1, homologação de leitura às 19h08 BRT. UX45–UX51 publicados às 18h58; suíte aprovada, fila sem rejeições na leitura seguinte. **Publicado não significa homologado.** A aprovação dos testes automatizados não está garantindo a qualidade das recomendações com dados reais.

## Mandato para o próximo agente

Leia integralmente [AGENTS.md](../AGENTS.md), especialmente §5a, e [T-0235-ux-revalidacao-4-causa-raiz.md](T-0235-ux-revalidacao-4-causa-raiz.md). A Casa deve funcionar como assistente de compras confiável, reaproveitando funcionalidades e integrações existentes, sem criar outro módulo ou dashboard paralelo. Não começar por CSS enquanto o motor recomendar produto errado. Um commit por rodada, testes no S20, integração e publicação exclusivamente pelo publicador, linha Pedido-do-dono conforme a regra do repositório. Acompanhar cada candidato até resultado observado; se rejeitado, corrigir causa real com teste de regressão, sem forçar.

## Evidência de produção (não copiar estado real para o Git)

- 23 itens marcados em falta, sem contagem de estoque; 8 preços rotulados como compatíveis, 12 itens com algum preço; 1 anterior, 3 legados, 7 incompatíveis, 1 sem resultado, 3 kits a conferir. Soma 23 distintos; o rótulo compatível inclui pelo menos um falso positivo.
- Item genérico Café: Amazon mostrou “Tablete Café 5G Cacau Show”, R$ 2,89 (R$ 578/kg), como cotação principal. O próprio comparador contém alternativa de café torrado e moído em kit, R$ 29,45/kg, mas a identidade do tablete é errada e a embalagem do café genérico não foi comprovada. Estes são exemplos observados de títulos públicos e preços, não preço atual garantido.
- Arroz de 1 kg: oferta Fort de arroz arbóreo R$ 14,98 e cotação online de arroz parboilizado R$ 5,90; as variantes não são equivalentes só porque 1 kg coincide. O sistema não deve confirmar nenhuma variedade enquanto a preferência estiver indefinida, nem declarar a economia entre elas.
- 872 ofertas locais, 37 páginas; somente 1 de 23 itens em falta com oferta local rotulada confirmada e 7 com candidata a conferir. O filtro de falta devolveu só o arbóreo. Resumo dos apps conserva ciclo das 09h24 com 27 de 28 preços, ao lado de sucessos 18h47/18h53 e 23 itens atuais. Os universos e períodos precisam ser distinguíveis.
- Carrinho interno vazio; lotes/recorrência vazios; links salvos vazios, embora haja buscas e links nos cartões de preço. Quatro pedidos da Shopee sem valor, itens conhecidos, prazo ou leitura atual. Não inventar status nem excluir reposição de produto não identificado.
- Dezembro: R$ 625,00 gastos domésticos identificados (R$ 608,03 banco + R$ 16,97 nota fiscal; R$ 531,00 alimentação + R$ 94,00 manutenção); 12 lançamentos a classificar totalizando R$ 835,35, fora do total. Quatro pedidos sem valor conhecido excluídos. Seletor de mês somente no formulário; escolha de novembro manteve título de dezembro e R$ 625,00. Sem orçamento previsto, não confundir com R$ 0. Nenhuma economia comprovada, 0 de 5 compras comparáveis.
- Inspeção de desktop e navegação realizadas sem salvar, comprar, atualizar fontes ou enviar mensagem. Mobile físico não validado. Valores e contagens são fotografia da leitura de 17/12; **não são expectativas fixas de produção**.

## UX52 — P0: identidade dos produtos (primeira correção a executar)

Arquivos iniciais: tipo-produto.js (GRUPOS, FAMILIAS, outroTipo), apps-casa.js (produtoCombina, motivoEstruturado, melhorPara), precos-estoque.js (classificarCotacao, revalidarPrecos), teste-t0235-ux25.js, teste-t0235-ux19.js; localizar também consumidores reais em ofertas.js, painel-casa e painel-web/app.js.

1. Criar regressões reproduzindo a cotação de tablete sabor café e arroz de variantes diferentes. Não bloquear marca inteira ou palavra isolada “tablete” de forma global: contexto importa (tablete de chocolate ≠ café, pastilha/tablete pode ser legítimo em lava-louças). Identidade antes do tamanho e do preço; levar em conta tipo, ingrediente versus produto, formato, variante e marca explicitamente exigida. Café genérico permite alternativas de café real, não autoriza equivalência com instantâneo/refil/cápsula/grão indistintamente. Variante indefinida é “conferir”, não incompatibilidade definitiva nem confirmação.
2. Fazer teste positivo de café torrado/moído, negativo para tablete/chocolate sabor café e acessórios; testar café solúvel/refil/lata, feijão versus salgadinho, ovo plástico e frango cozido versus cru/natural. Provar que produto da variante solicitada continua aceito e que os registros históricos não são apagados.
3. Com cadastro de arroz sem variedade, arbóreo e parboilizado ficam candidatos ou exigem confirmação de preferência; com variedade explícita e 1 kg, só a equivalente pode contar como confirmada. Não inferir variedade por menor preço.
4. Garantir a mesma decisão no resultado do app antes da seleção, revalidação da cotação persistida, painel do estoque, comparador, histórico, WhatsApp, ofertas e planejamento. Incompatível nunca entra em cobertura confirmada/melhor oferta/economia/alerta. Histórico fica preservado mas não promove anúncio incompatível a preço atual.
5. Regressão adicional: lista mista (café genérico 1 un, café solúvel refil, arroz 1 kg); incluir anúncio barato errado, produto correto com kit e uma embalagem correta, frete desconhecido e leitura anterior. Assert identidade, categoria de confiança, vencedor, ausência de recomendação indevida, cobertura por IDs distintos. Reproduzir usando fluxo de módulos reais (dependências externas fake), não apenas regex.
6. Gate: zero falsos positivos desta matriz; não ajustar teste antigo para aceitar identidade errada; executar suíte/fatias no S20 e validar a mesma lógica no painel pós-publicação antes de declarar rodada homologada.

## UX53 — P0: contrato único de compatibilidade

Investigar motivoEstruturado/tamanhoServe em apps-casa.js, classificarOferta em ofertas.js, classificarCotacao em precos-estoque.js e filtro de consumidores do painel. Hoje a oferta local exige mesma embalagem comprovada; a cotação online pode aceitar “1 un” ou sem base como preço compatível. Separar identidade, variante, medida, estado da leitura:
- compatível exato, mesma base com pacote distinto, confirmar cadastro/medida, kit a conferir, incompatível, anterior, legado, sem resultado, falha.
- Unidade genérica não é massa nem volume. Não inventar peso a partir do título quando o cadastro não informa desejo. Alternativa pode ter valor de referência marcado, nunca contar como exata.
- Usar origem e motivo estruturado em todos os consumidores. Reaproveitar funções existentes e preservar histórico. Testar matriz de estados, inclua ovo/unidades, papel higiênico/rolos, leite líquido versus pó com rendimento comprovado, ração 10 kg, capacidade 100 L de saco, kits e marcas. Diferenciar embalagem unitária de pacote múltiplo e medida de consumo.
- Gate: nenhuma divergência de classificação entre estoque, preços online, ofertas, planejamento, WhatsApp e cobertura para a mesma entrada. Não transformar todo desconhecido em incompatível só para facilitar.

## UX54 — P0: ranking, cálculo e recomendação

- Comparar somente a mesma identidade/variante/base; exibir preço do pacote, quantidade, preço unitário e custo para necessidade; frete conhecido separado e total com frete apenas quando calculável; desconhecido não é grátis; condições/cupom não garantidos.
- Kit somente se quantidade requerida/planejamento justificar; nunca compara preço bruto de 5 g com 1 kg, 2 pacotes com 1 ou total parcial como total de compra. Cálculo de divisão entre mercados com cobertura igual, custo real e custo de deslocamento só quando informado. Não recomendar dividir por economia fictícia.
- Testes determinísticos de ranking, desigualdade de quantidade, arredondamento em centavos, desempate, cobertura parcial, frete nulo/zero/positivo, promoção condicional, variantes e histórico antigo. Conferir exemplo de café e arroz da UX52.

## UX55 — P1: de necessidade a planejamento

Revisar extras, consumo-previsao, precos-estoque, compras e painel: manter “marcado em falta, sem contagem” distinto de estoque zero; consolidar avisos repetidos em uma ação contextual de definir pacote/quantidade. Fluxo existente de ficha → ofertas/preços → carrinho: preservar produto, filtro e unidade; importação idempotente, quantidade desconhecida permanece a confirmar, pedidos sem itens não dão cobertura fictícia, não somar valor sem quantidade. Testar estado vazio/preenchido, duplicata, recorrência, lotes, previsão indisponível e carrinho em cópia isolada.

## UX56 — P1: cobertura e fontes coerentes

- Um modelo canônico de contagem: itens distintos da lista, confirmados, anteriores, kits, candidatos, legados, incompatíveis, sem resultado/falha/pendentes. Cada conjunto mutuamente exclusivo com denominador explícito; adicionais separados. Badge e cabeçalho precisam usar o mesmo conceito ou nomear a diferença.
- Separar último ciclo completo, consulta de item, tentativa/sucesso por fonte, total de ofertas/anúncios lidos e itens distintos compatíveis. Não apresentar ciclo antigo de 27/28 como cobertura atual. Mostrar timestamp e universo. Não repetir o mesmo alerta/label.
- Testar atualização parcial, fila, bloqueio/login, fonte sem leitura, mudança no tamanho da lista, fuso BRT. Ações de atualização em fake; não disparar rotina real para provar cenário.

## UX57 — P1: ofertas orientadas à compra

Priorizar itens em falta: lista agrupada por item, melhor equivalente e alternativas a conferir separadas; não exigir percorrer dezenas de páginas de promoções irrelevantes. Manter modo todas as ofertas, filtros existentes, paginação e fontes. Evitar repetir preço/pacote/frete/validade; distinguir data de observação de validade anunciada. Testar filtro, paginação, ordenação, links contextuais e vazio. Reaproveitar ofertasParaCasa e seus dados, sem nova aba. Gate: nunca tratar o único arbóreo como reposição confirmada do arroz indefinido.

## UX58 — P1: pedidos e entrega

Reaproveitar integrações já existentes de compras/pedidos/Gmail/apps. Diferenciar confirmação de e-mail, leitura na loja, situação desconhecida, prazo estimado e pago/registrado. Mostrar origem e lacuna acionável; não confundir link de busca com anúncio/pedido direto. Não declarar em trânsito ou recebido por inferência. Reduzir repetição de pedidos em carrinho/resumo/detalhe. Testes em fixtures de ausência de valor, prazo, itens, pedidos distintos e reconciliação idempotente, sem alterar loja real; inspecionar os pedidos existentes apenas leitura.

## UX59 — P1: orçamento por período

Revisar orcamento.js, payload e painel-web/app.js orcamentoDaCasa. O fallback de baseO.porMes ausente retorna baseO, portanto mês escolhido pode mostrar dados de outro período. Separar seletor de consulta (visível acima dos totais) do cadastro do limite. Mês selecionado governa título, categoria, fonte, detalhes, valores, exclusões e links; sem dados, mostrar período sem dados, nunca retornar silenciosamente a dezembro. Preservar regras de escopo doméstico, pendentes de classificação, duplicatas NF/banco e pedidos sem valor. Definir sem orçamento ≠ orçamento zero. Testes mês com dados, sem dados, anterior/futuro, troca sem gravar, escopo, fonte, linha e soma centavo a centavo. Valores observados servem para reprodução, não fixture dinâmica obrigatória.

## UX60 — P1: experiência visual e navegação

Manter três seções e rotas; informações necessárias primeiro, fonte e detalhes expandíveis, ações contextuais dentro de cada ficha. Validar estados aberto/fechado, filtros, histórico, link de ida/volta, alias legado, formulário e mensagens de erro, status visual com texto. Reduzir duplicações e espaços excessivos, alinhar valores comparáveis, desktop e mobile em claro/escuro nas larguras 320/390/430/768/1440 (quando disponíveis). Sem botões inertes, módulos paralelos ou copy redundante. Evidência anonimizável, não subir screenshots com dados privados.

## UX61 — gate integrado de homologação, obrigatório

1. **Pré-publicação:** todos os cenários das rodadas anteriores precisam ter fixtures, positivos/negativos, assert de saída real, falhar antes e passar depois quando aplicável. Executar suíte completa e todas as fatias no S20; não ignorar falhas ou alterar dados reais para obter verde. Inspecionar diff e preservar contratos existentes.
2. **Pós-publicação:** confirmar SHA instalado e fila; navegar Lista/Estoque, Lotes, Recorrência, Ofertas, Preços, Carrinho/Entregas, Links, Orçamento, Economia, Encomendas e detalhe de pedido. Conferir seis fontes, filtros/expansões/paginação, indicadores, valores e rotas, WhatsApp somente via fakes e evidência autorizada sem envio real. Checar no painel os exemplos de produto errado, casos novos disponíveis e dados ausentes. Se o erro ainda aparecer, reprovar, distinguir se é cache/estado persistido ou regra e voltar à causa.
3. **Matriz de aceite:** cada item confirmado deve ter identidade e medida comprovadas, origem/data, preço positivo plausível para sua unidade, consistência com o mesmo item nas outras telas. Cada total e percentual deve fechar com componentes e período; valores/fretes/prazos desconhecidos continuam desconhecidos. Zero falso positivo material entre os cenários testados. Nenhum cálculo de economia sem base. Nenhum produto incompatível recomendado ou incorporado ao carrinho estimado.
4. Registrar evidência real por rodada: versão, data/hora, rota/fluxo, cenário, esperado, obtido, PASS/FAIL/PENDENTE, causa e função, teste novo, resultado da suíte/fatias, limitações de acesso/viewport. Não publicar dados identificáveis ou segredos no Git. Se uma etapa não puder ser verificada, explicitamente PENDENTE, nunca aprovada. Não inventar placar nem confundir suíte aprovada, código publicado e homologação de produto.
5. Se uma rodada quebra testes, ler falhas específicas e restaurar garantias; caso de mudança de contrato documentar razão e regressão negativa, não simplesmente mudar expectativa. A fila é obrigatória inclusive para correções de teste. Se gate funcional falhar após instalação, abrir próxima correção prioritária; não declarar 100%.

**Critério final:** o painel precisa ajudar o dono a decidir o que comprar, quanto, onde e por quanto com evidência verificável. A mera estabilidade técnica não atende. Não criar funcionalidades novas; corrigir as existentes. Não finalizar compras reais, pagar, enviar mensagens, excluir/alterar estado real, iniciar leitura real sem autorização ou contornar segurança.
