# T-0235 — revalidação da Casa e correções UX45–47
17/12/2026, após UX37–44. Pedido: “é melhor vc mesmo commitar e resolver”.

## Evidência da produção antes das correções
Navegação de leitura: Lista/estoque; Lotes; Recorrentes; Ofertas locais (filtro de reposição, páginas e fontes); Preços online (outras lojas, histórico, páginas); Carrinho e entregas; Encomendas e detalhe com prazo, cashback e conciliação; Links; Orçamento (pendências e formulário); Economia. Não houve compra, refresh de app, alteração de estoque, lançamento financeiro ou mensagem real. Interface desktop; responsividade móvel e operação de escrita não homologadas.

- 23 itens em falta. Ofertas mostravam 5 itens confirmados e 4 candidatos, porém 11 de 12 cartões do filtro de falta tinham “Alternativa a conferir”. Creme de tratamento de cabelo com morango e creme de leite aparecia associado ao creme de leite alimentar. Arroz arbóreo era tratado como arroz comum. A classificação e os campos que dirigem o selo/filtro não eram a mesma decisão.
- Uma fonte reportava 539 ofertas lidas; a grade retornava no máximo 120. Número bruto da fonte não equivale a ofertas válidas e deduplicadas; não ocultar registros válidos por limite antes do filtro.
- Preços online: 6 confirmações, 1 anterior, 3 kits, 3 legados, 9 incompatíveis, 1 sem resultado (23). Cabeçalho da subaba contava 10 números como preço; estoque confundia kit com preço conhecido; “outras lojas” calculava menor/maior por unidade mesmo sem prova de mesma variante e horário.
- Orçamento: categoria Saúde do módulo Dinheiro era mapeada automaticamente para Higiene da Casa. Não existe prova de que saúde = higiene. Números pessoais não reproduzidos aqui.
- Avisos de atualização: ciclo em andamento e ações coletivas ainda disponíveis; fontes individuais tinham estado de fila adequado.
- Carrinho vazio interno, pedidos sem status, lotes/recorrências vazios, links vazios, economia sem base e formulário de orçamento sem valor definido: não inventar compras, estoque ou economia para preenchê-los. Mantidos os estados honestos existentes. Detalhe de pedido e ações contextuais funcionaram em navegação; nenhuma escrita testada.

## Correções neste trabalho
UX45 — ofertas: `classificarOferta` é o veredito do item cadastrado; `ofertasParaCasa` extrai `itens` exclusivamente de `itensDetalhe` com grau mesma_embalagem. Tamanho diferente, indefinido e kit não cadastrado deixam de confirmar reposição, inclusive nos avisos e no plano. Consulta histórica textual permanece busca ampla, não confirmação. Cosmético não é alimento, e arbóreo é variante. Igualdade de embalagem exige quantidade real igual. Não truncar a coleção em 120 antes dos filtros. Regressões em teste-t0235-ux38 e teste-casa-ofertas-casos.

UX46 — orçamento: remover alias Saúde -> Higiene. Sem prova de escopo doméstico fica a classificar; com área casa explícita permanece Outros se categoria doméstica não conhecida. Higiene explícita mantém classificação. Nunca alterar histórico financeiro de origem. Regressão em teste-t0235-ux40.

UX47 — interface e cotações: navegação e manchete usam preço compatível atual, não a existência de qualquer valor; kit em estoque fica rotulado; filtro “Reposição confirmada” separado de “Alternativas a conferir”; candidatos exclusivos na cobertura e navegação contextual sem filtros herdados. Alternativa sem data/frete/identidade não autoriza ranking (quando comparável, relação é sem frete); exibir produto + frete informado quando disponível. Ações de atualização ocupadas desativadas por escopo. Regressões em teste-t0235-ux39 e teste-casa-numeros.

## Aceite a realizar no S20
O editor remoto não executa a suíte de produção (AGENTS.md exige S20); sintaxe dos JS alterados conferida. Publicador deve rodar node teste.js antes de instalar. Se falhar, NÃO contornar o gate. 
1. No painel: reabrir Casa/Ofertas; confirme ausência de cosmético para creme de leite. Compare selo, detalhes, filtro, resumo e total de alertas. Teste ≥121 ofertas e busca por fonte mais antiga.
2. Preços online: confirme que cabeçalho, selo e filtro mostram o mesmo conjunto confirmado. Kit e anterior não somam; confira frete ausente vs grátis e custo com frete informado.
3. Orçamento: confira total e detalhe; gasto Saúde não entra em Higiene; compare categoria e valor com Dinheiro; pendentes permanecem fora do confirmado.
4. Simular fila no S20 em fixture: atualizar grupo ocupado desativado, atualizações independentes não duplicam; não acionar leitura real na homologação sem pedido.
5. Verificar telas a 390 px; testar lote, recorrência, link e pedido em fixture isolada, nunca usar carrinho/checkout real.

## Restrições e trabalho posterior
Não modificar infraestrutura, sessões, dados reais, financeiro de origem ou integrações. A classificação de ofertas/variantes é deliberadamente conservadora: um resultado incerto deve ser candidato, nunca certeza. O limite histórico de ingestão continua existente; depois de conferir o desempenho no celular, avaliar paginação real no servidor se necessário. A aba compras ainda pode reduzir texto repetido de capacidades, e as pendências do orçamento precisam apontar para uma ação de classificação comprovada; não prometer ações que não existem. Não considerar o agente de compras integralmente homologado até nova leitura pós-publicação.

### UX48 — acabamento e desempenho
A grade de ofertas monta somente os cartões da página visível, preservando o filtro sobre todos os registros válidos. As fontes sem oferta disponível continuam visíveis no seletor; status completo em Detalhes das fontes sem duplicar a lista abaixo. Carrinho: Comparar lojas preenche o campo real e centraliza a busca; capacidades comuns renderizam uma vez e diferenças são específicas por loja; resumo de encomendas em uma linha, sem duplicar contagem. Orçamento: rótulo de gastos não promete classificar onde só há leitura; um limite explicitamente zero é válido; sobra parcial menciona que não inclui categorias sem limite. Estatística de histórico mantém palavras de variante (integral, tradicional etc.). Testes UX39 e UX42 ampliados.
