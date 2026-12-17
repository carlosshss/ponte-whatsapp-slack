# T-0235 — execução UX17–UX24 (DeepSeek), 17/12/2026

Branch: `t/0235-ux-deepseek-2`, worktree `/root/projetos/t-0235-ux2`, base `8bb9ba1` (master após relatório de revalidação).
Sem escrita em produção; leituras de produção abaixo foram somente leitura e só com totais agregados.

## Rodadas

| Rodada | Commit | Arquivos | Causa confirmada | Regressão adicionada | Testes da rodada | Antes → depois |
|---|---|---|---|---|---|---|
| UX17 | `fd0a98e` | `apps-casa.js`, `precos-estoque.js`, `teste-t0235-ux17.js`, `teste.js` | `painel()` expunha qualquer `r.atual` e a limpeza antiga só rodava uma vez; falha posterior mantinha selo de preço encontrado. | Revalidação versionada/idempotente, estados separados, fila normal preservada. | `teste-t0235-ux17.js` + suíte Casa | Cotações antigas/incompatíveis deixam de fornecer preço; histórico preservado e rotulado. |
| UX18 | `d822675` | `medida-preco.js`, `painel-web/app.js`, `teste-t0235-ux18.js`, `teste.js` | `RE_KIT` lia “75 x 105 cm” como kit, `RE_TAMANHO` lia “suporta até 20 kg” como conteúdo e `precoTexto` repetia o preço cheio. | Matriz aritmética 2.3; capacidade/dimensão/carga/pacote separados; C06 = R$ 0,95/saco sem kg/L; C05 e C08 conferidos; sem repetição. | `teste-t0235-ux18.js` | C06 caía em kit 75 e R$/kg; agora 25 sacos, R$ 0,95/saco, capacidade 100 L. |
| UX19 | `9dca062` | `ofertas.js`, `apps-casa.js`, `painel-web/app.js`, `teste-t0235-ux19.js`, `teste.js` | `ofertasDaCasa` comparava só por nome+preço ≠ null e rotulava “na mesma medida”; `encaixaOferta`/`avaliar` não usavam o matcher completo. | Base de medida comprovada, marca/tipo/kit nas ofertas e avisos, filtros e cobertura por estado de cotação. | `teste-t0235-ux19.js` | C02 cru×cozido não compara; marca Arrifana fora de Heinz; cobertura separa compatível/anterior/incompatível/sem leitura. |
| UX20 | `5acf288` | `links-compra.js`, `apps-casa.js`, `painel-web/app.js`, `teste-t0235-ux20.js`, `teste.js` | Gravação aceitava qualquer https; resposta não dizia sucesso/sem resultado/falha por loja; anúncio inválido entrava. | `lojasResultado`, filtro de título/preço/frete, validação de host/protocolo/loja e busca rotulada como busca. | `teste-t0235-ux20.js` | Link divergente/http/null rejeitado; Amazon ok, ML falha e Shopee sem resultado ficam explícitos. |
| UX21 | `85332cc` | `compras.js`, `painel-web/app.js`, `teste-t0235-ux21.js`, `teste.js` | Item em falta não mostrava idade/estado da cotação nem volta ao item; carrinho não deixava explícito pacote×quantidade×parcial; oferta incompatível virava custo. | Próximo passo e contexto preservados, linha do carrinho explícita, incompatível fora do subtotal, importação idempotente. | `teste-t0235-ux21.js` | Sem preço fica “a definir” (não zero); importar 2× não duplica; a caminho fica fora. |
| UX22 | `f590f60` | `orcamento.js`, `painel-web/app.js`, `teste-t0235-ux22.js`, `teste.js` | `Math.abs(valor || 0)` transformava ausente em zero e estorno em gasto; chave de fallback deduplicava compras legítimas; pedido pago entrava como compromisso. | Identidade só por pluggyId/id, ambíguos à vista, sinal preservado, pedido pago=realizado, vínculo bancário não duplica, exclusões contadas, orçamento zero ≠ indefinido. | `teste-t0235-ux22.js` | R$ 2.722,82 (54 gastos do mês) e 4 pedidos excluídos ficam explicados por composição; ver observação de produção abaixo. |
| UX23 | `7549332` | `painel-web/app.js`, `painel-web/app.css`, `precos-estoque.js`, `teste-t0235-ux23.js`, `teste.js` | Cabeçalho “Acompanhamentos adicionais” renderizava depois da grade; ids crus de loja e falha repetida 3× na mesma cotação. | Origem no cartão + filtro por origem, `lojaNome` do servidor, erro único, CSS Casa 320–1440 sem regra global. | `teste-t0235-ux23.js` | Grade única com origem; sem `mercadoLivre` na tela; falha “tela bloqueada” aparece uma vez. |
| UX24 | este commit | `precos-estoque.js`, `apps-casa.js`, `teste-t0235-ux24.js`, `teste.js`, este documento | Gate de contrato e regressões C01–C14; persistência antiga ainda repetia erro e marcava saco como kit. | Contrato painel×WhatsApp×planejamento, kit da persistência recalculado pelo título, erro resumido na serialização, testes de rotas/contexto. | `teste-t0235-ux24.js` + suíte | Ver evidências abaixo. |

## Evidências de teste (UX24)

- Fatia relevante executada no S20 (`TZ=America/Sao_Paulo`), sem skip:
  `teste-t0235-ux17/18/19/20/21/22/23/24`, `teste-casa`, `teste-casa-acoes`, `teste-casa-duplicidades`, `teste-casa-ofertas-casos`, `teste-casa-precos-amazon`, `teste-casa-numeros`, `teste-casa-textos`, `teste-casa-acessibilidade`, `teste-casa-pendencias`, `teste-r32-casa-painel`, `teste-apps-lojas`, `teste-apps-sem-site`, `teste-apps`:
  **256 pass, 0 fail, 0 skip**; `teste-t0230.js` (preços do estoque, kit/erro/não achei): **7 pass, 0 fail**.
- `node teste.js` completo, com `NODE_PATH=/root/projetos/ponte/node_modules` (o worktree não tem `node_modules` próprio): **1091 testes, 181 pass, 0 fail, 910 skip** (skip = fatias em paralelo e testes de ambiente; o motivo aparece no TAP como “em outra fatia” / ambiente). Sem `NODE_PATH`, 3 falhas são só dependências ausentes nessa cópia (`whatsapp-web.js`, `emoji-datasource`), não regressões da Casa.
- Contrato UX24: anúncio incompatível (ovo/macarrão, ketchup Heinz/Arrifana, frango desfiado, suco suplemento, papel 96 rolos), falha, sem leitura, válido, anterior e kit passam pelo mesmo `painel()`, `textoLista()`, `planoMensal()` e `textoPlanoMensal()`; preço incompatível nunca vira custo.
- Homologação estática: rotas legadas e funções das nove subabas da Casa presentes; retorno de filtro (`precos-busca`, `estoque-busca`, `ofertas-busca`) preservado; CSS da Casa revisado em 320, 360, 768, 1024 e 1440 px.

## Observação de produção (somente leitura, agregada)

Sobre `estado.json` de produção sem gravar nada: 23 itens no estoque, **14 compatíveis, 6 incompatíveis, 2 com preço anterior e 1 sem oferta** após revalidação em memória; C01 ovo, C02 peito de frango, C04 suco em pó, C05 papel 4 rolos, C07 leite 4 L e o feijão 1 kg ficam incompatíveis e sem preço. C06 saco de lixo 100 L fica compatível com 25 sacos / R$ 0,95 cada, sem R$/kg. Café e arroz seguem com preço; arroz está como “preço anterior”. A falha “A tela do celular estava bloqueada” aparece uma vez após a serialização nova.
No orçamento de 12/2026: 54 gastos somam R$ 2.722,82, todos classificados em “Outros” (origem doméstica sem classificação posterior; não dá para afirmar que sejam todos pagos no banco), e 4 pedidos ficam excluídos por falta de data/valor. O cadastro real de “ketchup 1kg” em produção **não tem marca** preenchida; por isso o anúncio Arrifana não é rejeitado por marca até a marca Heinz ser cadastrada (cadastro com Heinz passa a invalidar, coberto por teste).

## Não demonstrado nesta rodada (pendências honestas)

- Publicação: commits ainda só na branch/worktree; não enfileirados/publicados nesta sessão. Conferir na fila antes de declarar no ar.
- Nova leitura real nos três apps do celular, login/tela bloqueada e iPhone real (320–430 px com toque/leitor de tela) não foram exercitados; ficam para homologação no aparelho.
- Clique/rotas reais de browser em todas as subabas e a manutenção condicional não foram gravados com browser; a verificação aqui foi por contrato/fixtures e checagem estática.
- Economia continua “não calculável” (cobertura 0/5 observada), como pedido.
