# T-0235 — execução UX (DeepSeek)

Worktree: `t-0235-ux-deepseek` (base `master` `2e28e86`). Sem alteração em dados de produção.

## UX01 — diagnóstico técnico

Baseline reproduzido com fixtures/testes existentes (194 testes da Casa/apps passando antes das mudanças; suíte completa ao final: 170 passam, 0 falham, 889 pulados por fatia).

Mapa das telas e pontos de implementação:

| Tela | Rota/função principal | Fonte |
|---|---|---|
| Lista e estoque | `#casa/lista`, `#casa/estoque` · `estoqueDaCasa`, `itemDoEstoque` | `dia.estoque`, `dia.precosDaLista` |
| Lotes | `#casa/lotes` · `lotesDaCasa` | `dia.lotes` |
| Recorrência | `#casa/recorrencia` · `recorrenciaDaCasa` | `dia.recorrencia`, `dia.estoque` |
| Ofertas locais | `#casa/ofertas` · `ofertasDaCasa` | `dia.ofertasLocais` |
| Preços online | `#casa/precos` · `precosDaCasa`, `precosDaListaDeCompras` | `dia.precosDaLista`, `dia.precos` |
| Carrinho e entregas | `#casa/compras`, `#casa/carrinho` · `abaCarrinho`, `revisoesDeCompra` | `/api/compras` |
| Encomendas | `#casa/encomendas` · `entregasDaCasa` | `dia.entregas`, `encomendas` |
| Links | `#casa/links` · `linksParaComprar` | `dia.linksCompra` / `links-compra.js` |
| Orçamento/economia | `#casa/orcamento`, `#casa/economia` · `orcamentoDaCasa`, `economiaDaCasa` | `orcamento.js`, `compras-economia.js` |

## Rodadas

| Rodada | Estado | Evidência / mudança |
|---|---|---|
| UX01 | Feito | Baseline e mapa acima; nenhuma mutação de produção. |
| UX02 | Feito | `app.css`: `.preco-topo` em grid `minmax(0,1fr)`, título/valor em linhas próprias, preço de referência separado, quebra por palavra, media 340/420px; `app.js`: cartões de oferta/preço reestruturados. Commit `d7c1a25`. |
| UX03 | Feito | Cabeçalho da Casa compacto (`.casa-cabecalho`), propósito por grupo, breadcrumbs/rotas legadas preservados. `d7c1a25`. |
| UX04 | Feito | `quadroAppsLojas`: resumo compacto com contagem/última leitura, fontes e botões sob demanda; mercados e lojas online separados; escopo de cada atualização explicado. `d7c1a25`. |
| UX05 | Feito | `tipo-produto.js`/`apps-casa.js`: ingrediente não é produto, processado ≠ cru, suplemento ≠ suco em pó, contagem de rolos/kit, marca obrigatória; leitura legada marcada em `precos-estoque.js`. `5c67e3f`, `1275e0d`. |
| UX06 | Feito | `medida-preco.js`: capacidade (saco 100 L) não vira volume; preço total/pacote/kit/kg separados; arredondamento zero vira “menos de R$ 0,01”; frete 0 ≠ desconhecido no painel/links. `5c67e3f`. |
| UX07 | Feito | Preços online usa um filtro único para lista e acompanhamentos, cobertura “X de Y itens da lista com preço”, preço por loja, alternativas, histórico, data e link. `d7c1a25`. |
| UX08 | Feito | Ofertas locais priorizam itens em falta, filtro extra (itens/promoções), preço comparável, validade, frete conhecido/desconhecido e preço online na mesma medida. `5c67e3f`, `d7c1a25`. |
| UX09 | Feito | Cartão de estoque com preço conhecido, ação principal única, secundárias, quantidade não informada explícita e situação sem presumir falta. `d7c1a25`. |
| UX10 | Feito | `precos-estoque.js` guarda link direto/busca, alternativas por loja e legado; UI mostra link por tipo e aviso de leitura antiga. `1275e0d`, `d7c1a25`. |
| UX11 | Feito | Carrinho vira “planejamento (interno)”, subtotal conhecido vs total final no app, importação idempotente explicitada; busca nos apps devolve cartões estruturados por produto/loja. `1275e0d`, `d7c1a25`. |
| UX12 | Feito | `entregasDaCasa` consolida pedidos/encomendas por ID/número/rastreio; remove lista duplicada de encomendas na tela principal de Compras. `d7c1a25`. |
| UX13 | Feito | Lotes com vazio explicativo e retorno ao estoque; recorrência com seleção de produto existente, pré-preenchimento de medida/mínimo, próxima data e sugerida. `d7c1a25`. |
| UX14 | Feito | Orçamento separa previsto, pago/registrado, comprometido, total conhecido e restante, além de duplicados/divergências/lacunas; economia sem base mostra “Economia ainda não calculável” e cobertura. `1275e0d`, `d7c1a25`. |
| UX15 | Feito | PT-BR, estados vazios/falha, foco/scroll preservados, temas via variáveis, alvos 44px e media queries 320–1440 cobertos pelos testes existentes + novos. `d7c1a25`. |
| UX16 | Feito (S20/mobile real pendente de homologação visual) | `TZ=America/Sao_Paulo node teste.js` → 1059 testes, 170 pass, 0 fail, 889 skip (fatias); regressões novas em `teste-casa*.js`. |

## Arquivos alterados

- `medida-preco.js`, `tipo-produto.js`, `ofertas.js`, `apps-casa.js`
- `precos-estoque.js`, `compras.js`, `orcamento.js`
- `painel-web/app.js`, `painel-web/app.css`
- `teste-casa.js`, `teste-casa-numeros.js`, `teste-casa-ofertas-casos.js`, `teste-casa-textos.js`, `teste-casa-acessibilidade.js`

## Riscos e pendências honestas

- Não houve acesso de escrita a dados de produção; os valores R$ 2.722,82 e os quatro lançamentos excluídos precisam ser conferidos no S20 com os dados reais (o código agora separa/visibiliza duplicados, divergências e lacunas).
- Homologação visual real em S20 (320/360/390/768/1024/1440px, toque e leitor de tela) fica para a rodada de homologação no aparelho; os testes estáticos e a suíte passaram.
