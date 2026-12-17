# T-0235 — execução UX25–UX36 (DeepSeek), 17/12/2026

Branch: `t/0235-ux-deepseek-3`, base UX24 `1a2ab79` + auditoria `4b8b758` (603e5e5). Sem escrita em produção.
Cada rodada tem commit próprio; o relatório é atualizado a cada rodada e consolidado em UX36.

## Matriz de execução

### UX25 — identidade e variantes
- **Causa encontrada:** `tipo-produto.js` não reconhecia brinquedo/plástico/Páscoa/chocolate, não comparava variantes de café/arroz/papel/sabão; `motivoIncompativel` aceitava título vazio, rejeitava a consulta inteira se uma alternativa de "ou" falhava e não preservava a marca quando `alvo` vinha com campo vazio; `palavrasProduto` não ligava `Nescafé` a `café`.
- **Arquivos/funções:** `tipo-produto.js` (`GRUPOS`, `FAMILIAS`, `variantesDe`, `outroTipo`, `MAQUINA`); `apps-casa.js` (`palavrasProduto`, `motivoIncompativel`, merge de cadastro em `buscarItem`/`registrar`); `precos-estoque.js` (`classificarCotacao`, `registrar` guarda motivo de resultado recusado); `teste-t0235-ux25.js`; `teste.js`.
- **Teste/resultado:** `node --test teste-t0235-ux25.js` + UX17/18/19/24/T0230: **28 pass, 0 fail**. Cobre A01–A12, título vazio, alternativas `ou`, marca Heinz no caminho integrado do registro, variante de café/arroz, kit de feijão, ração 10×10,1 kg e saco 100 L.
- **Pendência:** leitura real dos apps e iPhone não executados nesta sessão.

### UX26 — preço atual, histórico, frete e cobertura
- **Causa encontrada:** `avaliar` usava histórico sem validar compatibilidade/base/kit; item legado sem loja virava compatível; `resumirErro` só deduplicava texto idêntico; painel não mostrava dia/hora do preço anterior; alternativas apareciam como “Também encontrado” sem frete/data/unidade; cobertura colapsava falhas/sem resultado/pendentes num só número.
- **Arquivos/funções:** `precos-estoque.js` (`resumirErro`, `quandoCurto`, `avaliar(r, item)`, `classificarCotacao` estado `legado`, painel com `situacao` datada, alternativas com `em` e medida, histórico com loja/texto/hora); `painel-web/app.js` (`cartaoPrecoDaLista` linhas de outras lojas com frete/data/medida/link rotulado e histórico compatível; `precosDaCasa` cobertura reconciliada incluindo kits; `precosDaListaDeCompras`); `teste-t0235-ux26.js`; `teste.js`; fixtures antigas de `teste-casa.js`/`teste-casa-numeros.js` atualizadas para título/loja explícitos.
- **Teste/resultado:** `teste-t0235-ux26.js` **6 pass, 0 fail**; regressões UX17–UX26 + T0230 + Casa (145+) passando, com `teste-casa.js` 80/80.
- **Pendência:** frete por pedido compartilhado e histórico de anúncio versus categoria seguem sem dados reais para homologação; não foi feita leitura real.

### UX27 — visual de Apps das lojas / Fontes e avisos
- **Causa encontrada:** `appsCasa.painel()` devolvia só `ultima/produtos/motivo/naFila`; a tela usava lista de bullets, botões soltos, horário global e “produtos” sem unidade; bloqueio não orientava desbloqueio; não havia próximo horário real por grupo.
- **Arquivos/funções:** `apps-casa.js` (`proximoHorario`, `painel` com `grupos`, `status`, `ultimoSucesso`, `ultimaTentativa`, `unidade`, `proximoEm`, `lendo`, `compat`); `painel-web/app.js` (`quadroAppsLojas` reconstruído: resumo de sucesso por grupo, fila serial, um botão principal + secundários, cartões `casa-app` com `<dl>` e status textual, bloqueio orientado, detalhes das 6 fontes, link para ajustar horários; `precosDaCasa` recebe avisos); `painel-web/app.css` (grade 1/2/3 colunas, alvos 44 px, foco); `teste-t0235-ux27.js`; `teste.js`.
- **Teste/resultado:** `teste-t0235-ux27.js` **3 pass, 0 fail**; Casa textos/acessibilidade/números **18 pass**.
- **Pendência:** não houve captura de screenshot real em 1440/390/320 nem clique real em produção; verificação foi por contrato/fixture e checagem de CSS estático.

### UX28 — Ofertas locais, filtros e caminho de decisão
- **Causa encontrada:** `comparacaoOnlineDaOferta` só comparava kg/L/un e chamava de “mesma medida” embalagem diferente ou preço anterior; `ofertasParaCasa` não distinguia grau nem guardava medida estruturada; validade observada por 48 h podia ser lida como anunciada; oferta de 1 kg repetia o mesmo R$; tela não priorizava itens em falta nem dizia onde repor.
- **Arquivos/funções:** `ofertas.js` (`classificarOferta`, `ofertasParaCasa` com `itensDetalhe`, `medida`, `alternativasConferir`, supressão de R$ repetido em 1 kg/L); `painel-web/app.js` (`comparacaoOnlineDaOferta` com graus `mesma_embalagem`, `mesma_base_embalagem_diferente`, `anterior`, `conferir`; `ofertasDaCasa` com resumo de reposição, filtro inicial em itens em falta quando há oferta, validade real/observada, cartões com link contextual ao item, sem “Também encontrado”); `painel-web/app.css`; `teste-t0235-ux28.js`; `teste.js`.
- **Teste/resultado:** `teste-t0235-ux28.js` **3 pass, 0 fail**; regressões Casa/UX19–28 **127 pass, 0 fail** (Casa 80/80 incluído).
- **Pendência:** ofertas com frete por pedido e validade anunciada real dependem de dados que a origem nem sempre traz; não houve leitura real nova nem screenshot em aparelho.

### UX29 — Lista e estoque, cadastro e opções escondidas
- **Causa encontrada:** cadastro rápido só tinha nome e situação; quantidade desconhecida e zero não eram explícitos; editar quantidade não mostrava mínimo nem unidade; “Já comprei” era a ação principal no item em falta; ações espalhadas.
- **Arquivos/funções:** `extras.js` (`opcoesEstoque`, `editarEstoque` com `disponivel`/`minimo`, validação antes de gravar); `painel-casa.js` (`estoqueNovo` valida e desfaz criação inválida, `estoqueQtd` aceita disponível/mínimo); `painel-web/app.js` (`novaEntradaEstoque` com marca, pacote, unidade, situação, quantidade e mínimo; `controlesDeEstoque` com desconhecido ≠ 0; `itemDoEstoque` com embalagem explícita, quantidade/mínimo/comprar, ação principal “Ver onde comprar/Ver preços” e “Já comprei” nos detalhes); `teste-t0235-ux29.js`; `teste.js`.
- **Teste/resultado:** `teste-t0235-ux29.js` **4 pass, 0 fail**; suíte Casa completa **160 pass, 0 fail**.
- **Pendência:** não houve teste manual em iPhone nem preenchimento de formulário real; integração com edição de nome que preserva histórico segue coberta pela suíte existente.

### UX30 — Lotes e validade + compras recorrentes
- **Causa encontrada:** lotes apareciam na ordem do cadastro, com dois CTAs repetidos e texto ambíguo para quantidade sem lote; recorrência aceitava data inexistente (`2026-02-31`) e não mostrava a unidade do produto escolhido nem explicava intervalo × primeira data; “hoje” usava UTC.
- **Arquivos/funções:** `recorrencias.js` (`configurar` valida quantidade positiva, período inteiro, mínimo e data real; preserva data/loja ao editar); `painel-web/app.js` (`lotesDaCasa` ordena por urgência, “Sem lote registrado”, saldo físico/vencido/apto, CTA único, baixa com quantidade mínima; `recorrenciaDaCasa` rótulos dinâmicos com unidade, ajuda intervalo × próxima reposição, data local de Brasília, loja como texto livre sem garantia); `teste-t0235-ux30.js`; `teste.js`; estático de `teste-casa-numeros.js` alinhado ao CTA único.
- **Teste/resultado:** `teste-t0235-ux30.js` **3 pass, 0 fail**; `teste-casa.js` e suíte Casa **111 pass, 0 fail** na execução conjunta.
- **Pendência:** lotes não foram exercitados em UI real com aparelho; descarte/perda seguem sem teste mutável em produção (correto).

### UX31 — Preços online, acompanhamentos legados, detalhes e links
- **Causa encontrada:** vigia legado (`origem: link`) aparecia como preço encontrado/barato e podia ser reconferido; botão “Atualizar todos os produtos” duplicava a fila dos apps e só olhava vigias legados; “Acompanhar e buscar” criava item em estoque como disponível sem evidência; link genérico “Abrir” escondia origem e tipo.
- **Arquivos/funções:** `painel-casa.js` (`procurarTudo` usa `appsCasa().atualizar('lojas')`; nova ação `acompanharProduto` com `destino` explícito, sem estoque por padrão); `painel-web/app.js` (`estadoPreco` legado = “Histórico externo”, `cartaoPreco` sem reconferir/busca e com “Ver link histórico”, origem explícita “Da lista de compras”; formulário de acompanhar com marca/pacote/preço máximo e escolha explícita de onde guardar; sem botão duplicado de atualizar; links com rótulos “Abrir anúncio”/“Ver busca na loja”/“Abrir link colado”, origem e frete desconhecido explícito); `teste-t0235-ux31.js`; `teste.js`; estático de `teste-apps-sem-site.js` atualizado ao novo rótulo.
- **Teste/resultado:** `teste-t0235-ux31.js` **4 pass, 0 fail**; Casa/ações/textos/números + links **57 pass, 0 fail**.
- **Pendência:** integração de links já salvos com cotações no planejamento sem dados reais de produção não foi homologada; links legados não são reconferidos de propósito.

### UX32 — Carrinho de planejamento e Comparar lojas
- **Causa encontrada:** carrinho vazio mostrava `R$ 0,00` como subtotal; item livre não carregava unidade/embalagem do cadastro; bloco Entregas e reposição só tinha botão e não dizia o que os registros representam; capacidades repetiam 11 campos por loja; Comparar lojas não explicava o contrato por loja.
- **Arquivos/funções:** `compras.js` (`carrinho` soma em centavos inteiros, `un`/`qtdPacote`/`unPacote`/`conteudoTotal`, `adicionar` aceita unidade e associa embalagem do cadastro); `painel-web/app.js` (`abaCarrinho` estado vazio sem custo, formulário com unidade, cartão com quantidade/embalagem/conteúdo, matriz de capacidades com regras comuns + tabela de diferenças, “Comparar lojas” com contrato e busca preservada; `painelPosCompraP3` com resumo/lista de pedidos, “sem informação de trânsito” para anotado sem leitura, “situação desconhecida”, CTA Ver entregas e horário da atualização); `painel-web/app.css` pendente de matriz visual fina; `teste-t0235-ux32.js`; `teste.js`.
- **Teste/resultado:** `teste-t0235-ux32.js` **3 pass, 0 fail**; UX21 + Casa/ações/textos **107 pass, 0 fail**.
- **Pendência:** “4 pedidos a caminho” da produção ainda depende de UX33 separar etapa paga/desconhecida no módulo compartilhado; não houve busca real nas lojas nem screenshot em mobile.

### UX33 — pedidos individuais, Gmail, encomendas e pós-compra
- **Causa encontrada:** `etapaDe` presumia `pago` para qualquer compra anotada sem leitura da loja, e `aCaminho` incluía `pago`; por isso 4 pedidos sem item/valor apareciam como “a caminho” e como “pago”. A tela de encomendas mostrava etapa crua e pagamento cru; Gmail só tinha botão e explicação, sem última tentativa/sucesso/novas vs conhecidas; pedido individual omitia número e voltava sempre ao carrinho genérico; cashback e conciliação tinham rótulos ambíguos.
- **Arquivos/funções:** `compras-entregas.js` (`etapaDe` retorna `desconhecida` sem leitura/evidência, `pago` só com pagamento aprovado explícito; `aCaminho` só separando/enviado); `compras.js` (`itensACaminho` inclui compra anotada com item/quantidade comprovados; rótulo de etapa `desconhecida`); `painel-casa.js` (atraso para etapa não terminal); `orcamento.js` (comprovante com valor/dia de etapa desconhecida continua “registrado”, sem chamar de pago bancário); `compras-gmail.js` (`estado` com tentativa/sucesso/erro/mensagens/novas/conhecidas, cache e dedupe por id; `resumo()`); `compras.js`/`painel.js` (endpoint devolve estado); `compras-pedidos.js` (mensagem de registro sem presumir pagamento); `painel-web/app.js` (`entregasDaCasa` com labels humanos, pagamento confirmado/indefinido, leitura atual × antiga, prazo não informado; `resumoEntregas` sem chamar desconhecido de a caminho; Gmail com metadados; pedido individual com número e volta às encomendas/compras; conciliação “Data da cobrança/Valor cobrado” e escolha humana; cashback previsto ≠ efetivado); `teste-t0235-ux33.js`; `teste.js`; expectativa antiga de “anotado = pago” em `teste-casa.js` atualizada ao contrato novo.
- **Teste/resultado:** `teste-t0235-ux33.js` **3 pass, 0 fail**; `teste-casa.js` + Casa + P2 + UX32 **203 pass, 0 fail**.
- **Pendência:** consulta real ao Gmail e leitura real de pedidos nos apps não foram executadas; a tela foi validada por contrato e estático.

### UX34 — Orçamento, histórico NF e economia
- **Causa encontrada:** orçamento só dizia “Outros” sem rastrear lançamentos/fontes/exclusões; mês do formulário não governava a leitura; total conhecido zero podia parecer “R$ 0” mesmo havendo compras sem valor; histórico NF mostrava só produto/registros/total, sem embalagem, origem, data ou preço por medida; economia explicava pouco o critério e podia confundir universo de notas com compras.
- **Arquivos/funções:** `orcamento.js` (`doPainel` delega a `doPainelMes` e entrega `porMes`; `detalheOutros`, `porFonte`, `excluidosPorMotivo`, vagas de mês selecionado); `painel.js` (`maisCompra` guarda embalagem, preço por medida, nota, data, lojas apelidadas e origem NF); `painel-web/app.js` (`orcamentoDaCasa` lê mês selecionado via `porMes`, recarrega ao mudar, mostra composição por fonte, exclusões detalhadas, outDet, link ao Dinheiro, texto honesto para zero conhecido; `economiaDaCasa`/`textoDaEconomia` explicam critério, cobertura e universo separado do NF; `comprasRegistradas` com origem/data/embalagem/preço por medida, ação de apelido só para loja ainda genérica e aviso de não somar NF a banco); `teste-t0235-ux34.js`; `teste.js`.
- **Teste/resultado:** `teste-t0235-ux34.js` **3 pass, 0 fail**; Casa/números/textos/UX33 **91 pass, 0 fail**.
- **Pendência:** dados reais de produção (54 gastos/4 pedidos/3 notas) não foram reabertos nem mutados nesta sessão; a conferência real é da homologação somente leitura.

### UX35 — arquitetura visual global da Casa e interação
- **Causa encontrada:** cada seção repetia subtítulo genérico/parágrafo (`.casa-proposito`) e o CSS da Casa era global (`h2`, cartões) sem escopo pela aba; tabelas de capacidades podiam estourar; estados de foco/toque não tinham garantia uniforme em toda a Casa.
- **Arquivos/funções:** `painel-web/app.js` (`abaCasa` com resumo real no topo — X em falta, Y preços atuais, Z pedidos sem informação — descrição acessível única e remoção do parágrafo repetido; `desenhar` grava `data-aba` no conteúdo); `painel-web/app.css` (bloco UX35 escopado `#conteudo[data-aba="casa"]`: min-height 44 px, foco visível, tabular, tabelas roláveis, `[hidden]`/details fechados não focáveis, formulários responsivos 360/768/1024, sem seletores globais); `teste-t0235-ux35.js`; `teste.js`.
- **Teste/resultado:** `teste-t0235-ux35.js` **3 pass, 0 fail**; textos/acessibilidade/números da Casa **21 pass, 0 fail**.
- **Pendência:** não houve screenshot real em 320/360/390/430/768/1024/1440 nem iPhone/tema light/dark em navegador; as regras estão estáticas e cobertas por contrato, não por captura de tela.

### UX36 — Gate final obrigatório (consolidado)
- **Base:** `t/0235-ux-deepseek-3`, partindo de `1a2ab79` (UX24) + `603e5e5` (auditoria `4b8b758`). Commits desta entrega: `6b4f5a5` UX25, `0d7bed3` UX26, `94c98e2` UX27, `77c3232` UX28, `88c5017` UX29, `bd42be8` UX30, `1f17b78` UX31, `2536bee` UX32, `41faf8e` UX33, `03826ec` UX34, `0bd0f2f` UX35, este UX36.
- **Regra de aprovação:** **NÃO declarada 100%**. Os critérios automatizáveis e de contrato passam, mas homologação visual real (screenshots desktop/mobile/temas), iPhone real, cliques/rotas em browser autenticado, leitura real dos apps/Gmail e conferência da versão servida em produção não foram executadas nesta sessão. Portanto o gate final fica **parcial/pendente**, não aprovado por testes verdes apenas.
- **Versão em produção:** não confundir commit com produção. Esta branch não foi verificada no ar nem o SHA servido foi comprovado. A fila de publicação deve ser consultada antes de qualquer declaração de “publicado”.
- **Leitura somente leitura da produção (agregada, sem gravar):** `estado.json` tem 23 itens de estoque (todos `acabou`), 4 pedidos/4 registros (0 com itens, 0 com valor), 0 orçamentos definidos, 3 itens de nota fiscal, 1 nota, 0 links salvos. Simulação em cópia em memória com o código novo: os 4 registros viram `etapa: desconhecida`, `aCaminho: 0`; orçamento do mês mostra 54 lançamentos em Outros, 4 excluídos por `pedido_sem_data_ou_valor`, R$ 2.722,82 conhecidos (registro/nota), sem afirmar banco ou quitação.

#### Matriz A01–A12 (UX25)
| Caso | Resultado no código/teste | Evidência |
|---|---|---|
| A01 Ovo plástico/Páscoa/chocolate/molde | Rejeitado como brinquedo/produto diferente; ovo comestível aceito | `teste-t0235-ux25.js` |
| A02 Ketchup Heinz x Cepera/Arrifana | Marca preservada no merge; ambas rejeitadas por marca; Heinz aceito | UX25 + integração `registrar` |
| A03 Café solúvel x torrado/moído/grão/cápsula | Solúvel/cápsula/refil/descafeinado não equivalem a genérico/moído; torrado/moído compatível com café genérico | UX25 |
| A04 Leite pó ou líquido 4 L | Cada alternativa avaliada; líquido aceito; pó sem rendimento rejeitado; consulta repetida rejeitada; vazio rejeitado | UX25 |
| A05 Feijão kit 2×1 kg | Rejeitado como exato; não substitui pacote de 1 kg | UX17/UX25/UX28 |
| A06 Frango cru x cozido/desfiado | Processado rejeitado; cru aceito; oferta local só com tipo compatível | UX19/UX25/UX28 |
| A07 Suco x suplemento | Suplemento rejeitado | UX24/UX25 |
| A08 Sabão pia x máquina e líquido/pó/tablete | Pó no lugar de líquido rejeitado; máquina/pastilha rejeitados para pia | UX25 |
| A09 Papel folha/quantidade | 96 rolos rejeitado; folha simples x dupla rejeitada; histórico validado | UX25/UX26 |
| A10 Ração 10 x 10,1 kg | Tolerância de embalagem aceita; espécie diferente rejeitada | UX25 |
| A11 Saco 100 L / 25 un / 20 kg | 100 L, 75×105 cm e 20 kg não viram kg/L; R$ 0,95/saco mantido | UX18/UX24/UX25 |
| A12 Arroz integral/branco/parboilizado | Genérico não autoriza variante; integral x branco rejeitado; variante visível como incompatibilidade | UX25 |

#### Matriz UX25–UX36
| Rodada | Entrega automatizada | Pendência real |
|---|---|---|
| UX25 identidade/variantes | A01–A12, título vazio, alternativas `ou`, marca no registro, variantes | leitura real dos apps |
| UX26 preço/histórico/frete/cobertura | histórico validado, legado externo, situação datada, outras lojas com frete/data/link, cobertura reconciliada | frete por pedido e dados reais |
| UX27 apps/fontes | painel 6 fontes com status/sucesso/tentativa/horário real, fila, bloqueio orientado, grade 1/2/3 | screenshots 1440/390/320 e iPhone |
| UX28 ofertas locais | graus de equivalência, reposição primeiro, validade real/48 h, sem “mesma medida” falsa, sem R$ duplicado | dados/locais reais e mobile |
| UX29 lista/estoque | desconhecido ≠ 0, cadastro completo validado, embalagem/mínimo/comprar, ação principal contextual | formulário real em iPhone |
| UX30 lotes/recorrência | urgência, sem lote ≠ validade, baixa validada, unidade dinâmica, data real de Brasília | UI mutável em aparelho |
| UX31 preços/links/legado | legado não atual, acompanhar sem presumir estoque, fila única, links rotulados/origem | links reais e browser |
| UX32 carrinho/comparar | centavos, embalagem/unidade, vazio sem custo, entregas sem “a caminho” falso, matriz compacta | busca real nas lojas/mobile |
| UX33 pedidos/Gmail/pós-compra | status desconhecido, pagamento x envio, Gmail com metadados/dedupe, número/volta com contexto, cashback/conciliação | Gmail/pedidos reais e telas em aparelho |
| UX34 orçamento/NF/economia | por fonte/motivo/mês, Outros detalhado, zero conhecido ≠ R$ 0, NF com embalagem/origem, critério de economia | leitura de produção na versão servida |
| UX35 arquitetura visual | título/resumo único, CSS escopado, foco/toque 44 px, tabular, tabelas roláveis, hidden/details fora do foco | screenshots 320–1440 light/dark e iPhone real |
| UX36 gate | contratos e suítes verdes; bloqueios acima registrados; nenhuma compra/envio/alteração real | aprovação final depende do aparelho e da produção |

#### Testes efetivos
- `node teste.js` com deps do projeto (`NODE_PATH=/root/projetos/ponte/node_modules`, `TZ=America/Sao_Paulo`): **1133 testes, 192 pass, 0 fail, 941 skip** (skips são fatias/ambiente conforme o próprio runner; o worktree não tem node_modules próprio).
- Suíte relevante (UX17–UX35, T0230, Casa, apps, P2) no S20/worktree: **402 testes, 401 pass, 0 fail, 1 skip**.
- Sem `NODE_PATH`, os únicos erros são módulos ausentes na cópia do worktree (`whatsapp-web.js`, `emoji-datasource`), não regressões da Casa.
- Testes antigos alinhados a contratos alterados pelo pedido: `teste-casa.js` (anotado sem leitura não é pago), `teste-casa-numeros.js` (preços com loja/título; CTA único de lotes), `teste-casa-pendencias.js` (texto de economia sem R$ 0), `teste-apps-sem-site.js` (rótulo contextual de link).

#### Evidência visual redigida (limitada ao que foi verificado)
- Não foi possível abrir browser autenticado nem capturar screenshots neste ambiente; portanto **não há screenshot redigida por seção/dobra** e nenhuma alegação de layout validado visualmente.
- Verificação estática feita: CSS da Casa escopado em `#conteudo[data-aba="casa"]`; cartões sem `overflow` horizontal por `min-width: 0`/`overflow-wrap`; matriz com rolagem própria; alvos `min-height: 44px`; foco `:focus-visible`; números `tabular-nums`; `[hidden]` e conteúdo de `details` fechado com `display:none`; formulários com breakpoints 360/768/1024; nenhuma regra global nova fora do escopo.
- Rotas conferidas por contrato/estático: `#casa`, `#casa/lista`, `#casa/estoque`, `#casa/ofertas`, `#casa/precos`, `#casa/compras`, `#casa/carrinho`, `#casa/links`, `#casa/lotes`, `#casa/recorrencia`, `#casa/orcamento`, `#casa/economia`, `#casa/encomendas`, `#casa/carrinho/:id`; fallback de hash inválido existente; estado de dobras por chave; retorno de foco a heading/campo preservado.
- Para fechar o gate é obrigatório rodar no aparelho/navegador autenticado os cenários listados na auditoria UX36 (incluindo light/dark e iPhone real) e conferir a produção após deploy, sem escrita real.
