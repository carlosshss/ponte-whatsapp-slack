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
