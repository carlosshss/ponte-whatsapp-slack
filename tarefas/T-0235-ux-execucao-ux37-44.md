# T-0235 — execução UX37–UX44 (DeepSeek), 17/12/2026

Branch: `t/ux37-44-opencode` no worktree `/root/projetos/t-ux37-44`, partindo de `528b9a5` (auditoria `T-0235-ux-revalidacao-4-causa-raiz.md`). Sem escrita em produção, sem compra, pagamento, mensagem ou alteração de estado real. Um commit por rodada.

## Matriz de execução

### UX37 — ficha canônica de estoque/vigia e marca
- **Causa:** `extras.listaEstoque` e a tela faziam cada uma seu merge de marca/pacote; `vigia` vazia/estoque sem marca exibia Heinz na UI mas validava Cepera; `dadosDoItem` usava `qtd` disponível como tamanho de pacote; variante indefinida era tratada como anúncio errado.
- **Arquivos/funções:** `apps-casa.js` (`fichaCanonica`, `dadosDoItem`, `motivoEstruturado`, `motivoIncompativel`, merge em `jobItem`/`itens`); `extras.js` (`listaEstoque` com ficha canônica/conflitos); `precos-estoque.js` (`registrar` e `painel` com conflitos/ficha); `ofertas.js` (`classificarOferta` por motivo estruturado); `painel-casa.js` (`editarProdutoDoCasa` invalida cotação preservando histórico, acha registro por nome); `painel-web/app.js` (`itemDoEstoque` sem fallback vigia e com conflito explícito; form de edição sem inventar 1 un); `teste-t0235-ux37.js`.
- **Teste/resultado:** `node --test teste-t0235-ux37.js` **5 pass, 0 fail**; regressões Casa/UX25/26/28/29 **61 pass, 0 fail**.

### UX38 — ofertas locais: identidade antes da medida
- **Causa:** `classificarOferta` transformava `produto diferente (tamanho muito diferente)` em `mesma_base`; `encaixaOferta` e `itensDetalhe` usavam decisões diferentes; motivo de tamanho ausente/indefinido era trocado; comparação online ignorava identidade dos anúncios.
- **Arquivos/funções:** `apps-casa.js` (`produtoCombina`, `motivoEstruturado` separando identidade/variante/medida, rendimento com valor/unidade); `ofertas.js` (`classificarOferta` estruturado, `ofertasParaCasa` com itens confirmados/detalhes/alternativas reconciliados, motivo correto); `precos-estoque.js` (identidade/conflitos no painel); `painel-web/app.js` (`mesmaIdentidadeAnuncios` em `comparacaoOnlineDaOferta`, resumo confirmadas x candidatas); `teste-t0235-ux38.js`.
- **Teste/resultado:** `teste-t0235-ux38.js` **5 pass, 0 fail**; cartesiana de anúncios diferentes x itens sem vínculo por kg/unidade; UX25/28 e regressões G2/G3 verdes.

### UX39 — contrato único de preço, kit, antiguidade e legado externo
- **Causa:** `classificarCotacao` não validava preço finito/loja/data/janela; kit entrava como preço exato/cobertura; alternativa liberada por prefixo de string `medida`; histórico misturava anúncios/embalagens na mediana; vigia de site antigo com `origem: produto` continuava “Preço encontrado”.
- **Arquivos/funções:** `precos-estoque.js` (`classificarCotacao` com estados `compativel`/`kit`/`anterior`/`legado`/`invalida`, janela de 24 h, loja reconhecida, `mesmoAnuncio`, alternativas `estadoAlternativa`, histórico com origem/medida/horário, kit como referência fora do exato/plano); `mercado.js` e `painel-casa.js` (`origemLeitura: historico_externo`, `legado`, sem recomendação/alerta de site antigo); `painel-web/app.js` (estado legado, kit a conferir, cobertura excluindo kit, histórico sem “Preço anterior” duplicado); `teste-t0235-ux39.js`.
- **Teste/resultado:** `teste-t0235-ux39.js` **6 pass, 0 fail**; UX18/19/23/24/25/26/30/T0230 verdes.

### UX40 — orçamento doméstico comprovado e conjunto canônico
- **Causa:** `doPainelMes` somava todo gasto sem área; categorias bancárias fora das sete viravam “Outros”; `porFonte` e `detalheOutros` re-somavam antes de deduplicar; pedido desconhecido com comprovante entrava como pago; `definir` aceitava mês 99; exclusões de outros meses contaminavam o mês.
- **Arquivos/funções:** `orcamento.js` (`escopoDoGasto`, mapa de categorias domésticas/fora, `doPainelMes` com conjunto canônico deduplicado, `aClassificar`, `pedidosSemEtapa`, `porFonte` reconciliado, `definir` com mês real/BRL, `conciliarLancamentos` com namespace por fonte e `pluggyId` global); `painel-web/app.js` (`orcamentoDaCasa` com “Gasto doméstico identificado”, “Compromissos comprovados”, “A classificar (fora do total)”, “Total conhecido da Casa”, detalhes filtráveis); `teste-t0235-ux40.js`.
- **Teste/resultado:** `teste-t0235-ux40.js` **5 pass, 0 fail**; UX22/34 e Casa/números/textos ajustados ao contrato novo verdes.

### UX41 — estado real dos apps acima da grade
- **Causa:** `appsCasa.painel` não tinha tipo/resultados do ciclo, itens compatíveis, item corrente, fila real; UI mostrava resumo no rodapé após 24 cartões, “Atualizado” podia ficar após falha e “Fontes e avisos” usava horário agregado antigo.
- **Arquivos/funções:** `apps-casa.js` (telemetria por fonte: `ultimoCiclo`, `tipoCiclo`, `resultadosCiclo`, `anunciosTotais`, `itensCompativeis`, `fila` real, `itemCorrente`, grupo parcial; `anotarApp` em jobs de mercado/item/promoções); `painel-web/app.js` (`quadroAppsLojas` com ciclo em andamento/último concluído, fila real, sem repetir “não informado”; posicionado antes da grade nas abas Ofertas e Preços; `ofertasDaCasa` com Fontes e avisos das seis fontes; resumo natural “itens em falta · preços confirmados · pedidos sem status”); `painel-web/app.css`; `teste-t0235-ux41.js`.
- **Teste/resultado:** `teste-t0235-ux41.js` **4 pass, 0 fail**; UX27/35 verdes.

### UX42 — detalhes e navegação por tarefa
- **Causa:** falta sem contagem não explicada; tamanho de pacote ambíguo na recorrência; lotes sem formulário real de entrada; ações de acompanhamento fora do cartão; links vazios mandavam ao WhatsApp; carrinho com textos repetidos e importação presumindo 1 pacote; capacidades em parágrafo/tabela gigante; entregas listadas em três lugares; Gmail sem estado “não consultado”; prazo manual parecia confirmado pela loja; breadcrumb de pedido dizia “Registro”.
- **Arquivos/funções:** `compras.js` (`importar` com `quantidadeAConfirmar`, carrinho aceita qtd desconhecida e expõe catálogo); `painel-web/app.js` (`itemDoEstoque` pacote/estoque explícitos, `lotesDaCasa` com `loteNovo`, `recorrenciaDaCasa` pacotes de X kg/1 pacote = X kg, ações dentro de `cartaoPreco` com alerta de diferença, `linksParaComprar` com link contextual/loja reconhecida/tipo, `abaCarrinho` com Comparar lojas e datalist, `painelPosCompraP3` resumido sem lista duplicada, `sugestoesDoGmail` explícito, `prazoPedido` manual x loja, `revisoesDeCompra` origem/número, `caminhoPainel` Pedido/Encomendas, capacidades em duas listas); `painel-web/app.css`; `teste-t0235-ux42.js`.
- **Teste/resultado:** `teste-t0235-ux42.js` **7 pass, 0 fail**; UX21/32/33/35 e acessibilidade verdes.

### UX43 — organização por decisão
- **Causa:** cartões de oferta/preço não explicitavam pacote/total/unitário/frete; risco de botões fora de ficha; faltavam breakpoints/títulos sem corte explícitos.
- **Arquivos/funções:** `painel-web/app.js` (labels de compra nos cartões; ação principal previsível; três seções/subrotas preservadas; estado antes da grade); `painel-web/app.css` (breakpoints 320/360/390/430/768/1024/1440, títulos com `overflow-wrap:anywhere`, foco/toque, listas de capacidades); `teste-t0235-ux43.js`.
- **Teste/resultado:** `teste-t0235-ux43.js` **4 pass, 0 fail**; UX35/41/42 verdes.

### UX44 — gate de composição e inspeção real
- **Causa:** testes unitários isolados não reproduziam a composição real (estoque + vigia + preços + apps + ofertas + painel + compras + planejamento) nem o escopo do orçamento.
- **Arquivos/funções:** `teste-t0235-ux44.js` (fixture composta no formato real; valida marca/ficha em todos os consumidores, oferta local, preços, plano, WhatsApp, orçamento, pedidos desconhecidos, importação e links; gate estático); `tarefas/T-0235-ux-execucao-ux37-44.md`; `tarefas/T-0235-ux37-44-handoff.md`.
- **Teste/resultado:** `teste-t0235-ux44.js` **3 pass, 0 fail**; suíte completa `TZ=America/Sao_Paulo node teste.js` no worktree: **1177 testes, 195 pass, 0 fail, 982 skip (fatias), exit 0**.
- **Inspeção real / screenshots:** **não executada** neste ambiente (sem browser autenticado/servidor de produção e sem iPhone real). Não há screenshot redigida nem aprovação visual/mobile declarada. Produção somente leitura não foi tocada; versão servida não foi confirmada.

## Gate de homologação
- **Automatizado:** rodadas UX37–UX44 e regressões relevantes verdes; fixture de composição passa; não há compra/pagamento/mensagem/alteração real.
- **Pendências que impedem declarar a Casa concluída:** execução em browser autenticado com screenshots desktop/mobile (320/360/390/430/768/1024/1440), temas claro/escuro, cenário preenchido isolado, iPhone real, smoke de produção read-only após publicação e confirmação do SHA servido. Sem esses itens o gate é **parcial/pendente**, nunca “concluído” só por testes verdes.
