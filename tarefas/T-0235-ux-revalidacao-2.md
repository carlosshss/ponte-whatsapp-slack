# T-0235 — Revalidação em produção e plano corretivo UX17–UX24 para DeepSeek

**Data:** 17/12/2026, auditoria de produção aproximadamente 11h51–11h52 (Brasília).
**Responsável pela implementação:** DeepSeek.
**Referências:** [plano UX01–UX16](T-0235-ux-agente-compras.md), [relatório de execução do DeepSeek](T-0235-ux-relatorio-deepseek.md), [AGENTS.md](../AGENTS.md).
**Base Git observada:** `0b1e64a08602f7a4a448fe0b7ca35f4d567ff0e7` (relatório); os quatro commits anteriores implantam alterações e testes.
**Pedido do dono:** "de o maximo de detalhes possiveis para o deepseak sobre as correções a serem aplicadas".

## 1. Conclusão da segunda auditoria

A interface evoluiu substancialmente e as mudanças estão visíveis em produção. A Casa, porém, ainda **não está homologada como agente inteligente de compras**. Um agente que mostra um preço de produto incompatível como verdadeiro, usa esse preço para comparar ofertas e estima uma compra a partir dele pode induzir o dono ao erro. A prioridade agora é coerência de identidade, medida, origem, validade e custo efetivo, não mais funcionalidades.

Foram reabertas as nove subabas visíveis e testada a busca por “café” em Preços online. Os dados abaixo são os que o painel exibia na hora, não pesquisa nova nas lojas nem confirmação do preço vigente. A auditoria foi **somente leitura**: não apertou Atualizar, Buscar de novo, Importar lista, Já comprei ou qualquer comando que altera dados; não comprou, pagou, enviou mensagens ou alterou estoque. A interface de iPhone, o S20 e os fluxos que exigem novas leituras/fixtures permanecem pendentes. Não interpretar as diferenças como prova de falha da nova busca: há evidência de dados persistidos antes dos commits.

### 1.1 O que realmente melhorou (não regredir)

| Tela | Evidência observada | Status de aceite |
|---|---|---|
| Preços online | As cartas agora têm nome e preço em linhas separadas. Café, Café solúvel e Alho não quebram letra por letra. Apps das lojas aparecem depois dos resultados. Filtro “café” devolveu dois itens no desktop. | Layout desktop e filtro aprovados; conteúdo bloqueado. |
| Ofertas locais | 114 ofertas, filtros loja/necessidade, validade visível; itens da lista em primeiro plano. | Visual aprovado; comparação ainda incorreta. |
| Lista e estoque | Preço conhecido e quantidade não informada explícitos; 23 itens em falta aparecem; ligação à oferta local do café. | Parcial: preços inválidos se propagam, apresentação carregada e distinção de estados precisa ser validada. |
| Lotes | Vazio explicativo e atalho Lista e estoque. | Visual aprovado; cenário preenchido não testado. |
| Recorrência | Seletor usa os 23 produtos existentes; vazio esclarece que nada está configurado. | Visual aprovado; não testada gravação. |
| Carrinho e entregas | Carrinho de planejamento interno claramente separado do carrinho real; estado vazio orienta importar/adicionar. Quatro pedidos a caminho resumidos, sem repetir lista inteira abaixo da revisão. | Visual aprovado; integração e idempotência dependem de testes. |
| Links para comprar | Filtro de tipo de link adicionado; distinção de direto/busca/colado implementada. | Parcial: nenhum registro salvo, apesar de cotações; links reais não homologados. |
| Orçamento | Previsto, pago/registrado, comprometido e total conhecido em campos separados. | Parcial: conciliação e classificação reais não demonstradas. |
| Economia | “Economia ainda não calculável”; cobertura 0 de 5 compras, sem base anterior. | Visual aprovado; manter. |

### 1.2 Incidentes e casos reproduzíveis (prioridade máxima)

| ID | Pedido do estoque | Exibição de produção | Aceite exigido |
|---|---|---|---|
| C01 | Ovo | Mercado Livre, Macarrão Com Ovos Espaguete Barilla 500g, R$ 4,80 / R$ 9,60 kg; selo Preço encontrado, leitura 09:51. | Macarrão não é ovo. Não contar preço como válido, comparar, sugerir ou importar custo. Sem resultado compatível até encontrar ovos. |
| C02 | Peito de frango | Amazon, frango desfiado cozido Vapza 400g, R$ 27,98 / R$ 69,95 kg; comparação em Ofertas locais com peito frango NAT 400g R$ 14,90 / R$ 37,25 kg. | Não comparar cru/natural com cozido/desfiado; verificar variante solicitada. Não usar “na mesma medida” como sinônimo de equivalência de produto. |
| C03 | Ketchup 1kg (marca Heinz no estoque) | Arrifana 1kg R$ 12,50, leitura antiga; selo Preço encontrado mesmo após falha de atualização. | Marca cadastrada precisa ser respeitada. Alternative Arrifana só pode aparecer explicitamente como não equivalente/se o modelo existente permitir; não entra no preço confiável de Heinz. |
| C04 | Suco em pó | Anúncio Jui Suco Verde com Psyllium/Inulina, 30 doses, R$ 170,90, preço duplicado como principal e referência; leitura antiga. | Suplemento/dose não equivale à bebida em pó solicitada. Excluir da seleção comparável; sem medida válida mostrar somente preço total. |
| C05 | Papel higiênico 4 rolos | Shopee, 96 rolos 20m R$ 124,10 / R$ 1,29 cada. | Quantidade e metragem explícitas; não apresentar 96 como pacote de quatro, não tratar preço de rolo como preço de pacote. Se não houver equivalente, sem cotação adequada. |
| C06 | Sacos de lixo 100 L | Amazon, “Saco de Lixo REFORÇADO 100 Litros 75 x 105 cm – Suporta até 20 kg (Pacote com 25 Unidades)…”; R$ 23,65; UI diz kit de 75, R$ 0,32 cada e R$ 0,02/kg. | 100 L = capacidade; 75×105 cm = dimensões; 20 kg = carga suportada; 25 = quantidade anunciada. Se título completo e preço confirmarem, R$ 23,65 / 25 = R$ 0,946 → R$ 0,95/saco. Nunca R$/kg nem R$/litro para capacidade/carga. Se inconclusivo, preço por unidade indisponível. |
| C07 | Leite em pó ou leite líquido 4 L | Shopee, título repetindo o pedido, R$ 25,22 / R$ 6,30 por litro. | Deve haver título real lido da loja, forma (pó ou líquido), medida e, para pó, rendimento confirmado antes de comparar por litro. Não inferir 4 L a partir do pedido. |
| C08 | Café | Shopee kit 2×500g, R$ 28,72 (R$ 14,36 por embalagem; R$ 28,72/kg), Fort 500g R$ 13,98 (R$ 27,96/kg). | Os cálculos são coerentes se o título real confirmar. Expor total a pagar distinto do preço por embalagem e por kg; distinguir variante, marca, frete e validade. |
| C09 | Feijão/Ketchup/Mix de temperos | “A tela do celular estava bloqueada” repetido três vezes no mesmo cartão; preço anterior permanece com selo verde. | Uma falha por fonte, agrupada; idade/última tentativa distintas; não marcar como dado recém-conferido, não tentar burlar a tela bloqueada. |
| C10 | Bom Bril adicional | Paxá Supermercados, R$ 1,99, origem anterior e link de site externo; outras cotações adicionais legadas também aparecem. | Pedido atual é somente três apps marketplace (Amazon, Mercado Livre, Shopee) e promoções de apps Fort/Catarinão/Brasil Atacadista. Histórico de fonte antiga claramente identificado e sem ranking/recomendação atual; não iniciar novas buscas via site/Google. |
| C11 | Cobertura | “22 de 23 itens com preço” e 27 resultados incluindo 4 adicionais; bloco de apps “27 de 28 produtos com preço”. | O primeiro denominador significa itens da lista; 27 resultados = 23+4 registros renderizados; 27/28 é leitura de outro universo, não necessariamente mesmo momento. Mostrar rótulo e origem. A cobertura de ofertas compatíveis não pode incluir C01–C07 incorretos. |
| C12 | Links | A lista online tem 22/23 preços, alguns links antigos de Amazon e muitos itens sem link; Links para comprar está vazio. | Não inventar links nem chamar link de busca anúncio. Quando nova leitura dos apps obtém título válido e link seguro, disponibilizar no cartão e no fluxo existente de salvamento solicitado; pedidos reais em WhatsApp/painel usam mesma fonte. Links vazios não provam bug isoladamente. |
| C13 | Orçamento | Total conhecido/pago registrado R$ 2.722,82, comprometido R$ 0,00, 4 compras excluídas sem data/valor, uma única categoria Outros. | Explicar e reconciliar por fonte; não afirmar que todos os gastos são domésticos ou pagos antes de conferir. Compras sem valor excluídas explicitamente, não como zero. |
| C14 | Estoque | 23/23 itens marcados Acabou, quantidade não informada para vários. | Não transformar quantidade desconhecida em zero; recorte vem do estado do usuário, não alterar em massa nem presumir erro de cadastro. Verificar se o cálculo de “Em falta” e “Acabando” é mutuamente compreensível. |

## 2. Evidências do código (Git master) e correções técnicas

Use as funções e os contratos que já existem, não adicione outro subsistema de produtos. Os números de linha referem-se ao master observado e podem mudar durante a integração.

### 2.1 Cache antigo ainda entra como preço válido — causa concreta examinada

[precos-estoque.js](../precos-estoque.js), `migrarCentavos1512`, `criarPrecosEstoque` (~40–61), `registrar` (~113–149), `painel` (~294–306).

- A limpeza antiga de `r.atual` e `r.hist` usa somente `outroTipo` e é condicionada ao marcador de migração `migracaoCentavos1512`. Não executa novamente só porque o matcher foi melhorado. Também não valida o requisito de marca/casaProduto/tamanhoServe completo. Mudanças novas no matcher não tornam automaticamente válido um registro antigo.
- `registrar` confia em `resultado.melhor`; se a busca falhar (`!p && !resultado.responderam`), preserva `r.atual` e define erro. Preservar último dado é correto, emprestar a ele status de verificação atual não é.
- `painel()` expõe preço de qualquer `r.atual`; `legado` só é true quando há URL antiga sem loja. Assim, registros antigos com loja definida (Mercado Livre/Shopee/Amazon) aparecem como “Preço encontrado”, embora anteriores às regras atuais. O mesmo ocorre quando houve falha posterior.
- Isto explica uma forma verificável pela qual o erro pode sobreviver ao deploy. Ainda é necessário rastrear a escrita real dos registros e a execução das rotinas no S20; não concluir sem evidência que a nova busca ainda aceita todos os títulos errados.
- **Corrigir na fronteira compartilhada**: uma validação determinística de cotação contra o cadastro vigente, reutilizando a lógica canônica de identidade, marca, apresentação e medida. Deve valer tanto para cotação recém-lida quanto para a antiga a ser usada no painel, lista/WhatsApp, previsão/plano, carrinho de planejamento, ofertas locais e alternativas.
- Diferenciar estados: compatível com leitura conhecida, compatível mas anterior/pendente de nova leitura, incompatível, não verificado, sem oferta adequada, sem resultado, falha parcial/total, na fila. Aproveitar os campos existentes, e se precisar complementar, usar metadados internos mínimos com versão da regra e motivo. Separar validade da identidade da antiguidade da leitura; uma cotação antiga pode ser do produto correto e ainda não ser preço atual, e uma nova pode ser incompatível.
- Não apagar histórico/estado real para mascarar problema. Reclassificar, preservar histórico como evidência (exibir separado quando útil); impedir seu consumo como preço adequado. Detecção de incompatível não depende de chamada ao app. Se houver migração interna, torná-la versionada, idempotente, limitada, testada em cópia/fixture; não mexer manualmente no arquivo estado.json. Não reaplicar conversão de centavos de 15/12.
- Atualizar `r.proxima`/fila normal para revalidação permitida das cotações inválidas sem tempestade de reprocessamento, respeitando horários, limites e pausa do aparelho. Se tela bloqueada, preservar estado de falha e esperar fluxo normal; não contornar proteção.
- Para histórico, prever referência do item/variante/medida no momento da leitura; não comparar preço antigo de outra embalagem/marca com preço atual. Alteração cadastral (marca/tamanho) invalida a cotação correspondente sem destruir histórico.

### 2.2 Identidade do anúncio, marca, categoria e necessidade

[apps-casa.js](../apps-casa.js): `casaProduto`, `marcaConfere`, `capacidadeDe`, `tamanhoServe`, `melhorPara`, `jobItem`, `porLoja`.
[tipo-produto.js](../tipo-produto.js): `outroTipo`, `medida`, `contagem`.

- Os commits UX05/UX06 já adicionaram barreiras para marca, falso positivo por ingrediente, suplemento e processado. Reaproveitá-las não duplicar regex em cada tela.
- Passe o cadastro real (identidade, marca, conteúdo, unidade, variante/tipo) em todos os caminhos de pesquisa, classificação de histórico, melhor global, melhor por loja, comparação e gravação. Testar explicitamente APIs antigas e novas.
- Atualmente `marcaConfere` usa inclusão de substring; conferir limites de token, variantes de grafia e alias já conhecidos. Não expandir marca automaticamente para outra. “Sem marca informada” não significa autorização para qualquer tipo de produto.
- O filtro de palavra inicial e conectores não pode rejeitar produto verdadeiro apenas por nome de marca antes da categoria. Casos negativos “macarrão com ovos”, “porta ovos”, “ovos de chocolate”; positivos ovos de galinha, dúzia e bandeja. Para todo negativo criar pelo menos um positivo de controle.
- Diferenciar tipo/preparação: peito de frango cru/natural vs cozido/desfiado, café torrado/moído vs solúvel, leite pó vs líquido, detergente de pia vs lava-louças máquina, sabão líquido vs pó. Evitar regras genéricas que confundem produto legítimo com ingrediente.
- “Ou” no pedido precisa gerar alternativas de tipo distintas; comparar cada alternativa dentro de sua base. Leite em pó não vira litros por supor que todos os anúncios correspondem ao rendimento solicitado.
- Tolerância de tamanho deve ser definida para a necessidade: o mesmo conteúdo básico não representa o tamanho da embalagem exigida. Não escolher kit gigante só pelo unitário mais baixo. Mostrar alternativa em modo explicitamente “conferir”, se já suportado, nunca como correspondência exata.
- Se título truncado não contém medida/marca/variante requerida, não inferir do pedido. Mostrar “dados insuficientes”/“conferir” ou aguardar leitura detalhada.
- Registrar motivo de exclusão inteligível (produto diferente, marca diferente, medida não confirmada, kit incompatível); não expor detalhes técnicos ao usuário na tela normal.

### 2.3 Parser de quantidade e unidade — causa concreta do saco de lixo

[medida-preco.js](../medida-preco.js), aproximadamente linhas 17–83. `EH_CAPACIDADE` já exclui litros quando reconhece recipientes, mas:
- `RE_KIT` casa qualquer “N x M”, podendo capturar 75 x 105 cm como kit de 75.
- `RE_TAMANHO` ainda extrai “20 kg” em “suporta até 20 kg” como massa do conteúdo.
- O parser escolhe a primeira medida e pode multiplicá-la por um kit indevido. Esta combinação é compatível com o resultado absurdo em produção (não é prova sem reproduzir o texto completo).
- `textoDaMedida` retorna preço por kg/litro se houver base. `cartaoPrecoDaLista` usa `i.precoReferencia || i.precoTexto` e quando o primeiro é vazio, o segundo repete o preço cheio; remover tal duplicação.
- Corrigir parser para distinguir marcadores de **dimensões** (cm/mm/m; largura×altura), **capacidade** (L), **resistência/carga** (kg suportados), **conteúdo líquido/peso real**, **quantidade de itens**, **quantidade de embalagens** e **quantidade interna por embalagem**. O parser deve considerar contexto local, não descartar toda medida em título que contenha a palavra “pote” (pote de produto pode ter 500g de conteúdo).
- Priorizar contagem explicitamente vinculada a “pacote com 25 unidades” sobre número dimensional; preservar alternativas e marca de dúvida quando duas contagens legítimas divergem. Não confundir “500 g x 2”, “2 x 500g” com “75 x 105 cm”.
- Modelar unidades da compra conforme o dado já disponível; evitar mudança de esquema maior que a necessidade do projeto. Para kit: custo total, n embalagens, conteúdo por embalagem, quantidade total e preço unitário normalizado; quantidades de rolos/folhas não equivalem automaticamente a metros.
- Exigir preço finito e positivo para anúncio; tratar null separado de zero. Frete desconhecido nunca = grátis. Preço lido em centavos ou reais deve ser convertido uma única vez na fronteira; não inferir por magnitude (R$ 170,90 pode ser preço real de outro produto).
- Não normalizar preço por “litro de leite em pó” sem rendimento comprovado. Não usar “kg” de resistência do saco, “m” de rolo como peso, número de modelo/voltagem/dimensionamento como contagem.
- Tratar lote de produtos antigos, descrição em português com vírgula, espaços, “gr”, “kg”, “un”, “pct”, títulos cortados, unitário menor que R$ 0,01, valores nulos e idempotência da migração.

**Regressões aritméticas obrigatórias:**
| Título de fixture | Oferta | Resultado esperado |
|---|---:|---|
| Kit 2 Cafés 500g | 28,72 | 2 embalagens; 1kg total; 14,36 por embalagem; 28,72/kg |
| 500g x 2 café | 28,72 | mesmo resultado |
| Café 500g | 13,98 | 27,96/kg; sem kit |
| Molho 10 sachês de 300g | 26,50 | 2,65/sachê; 3kg total; 8,83/kg |
| Sacos 100L 75 x 105 cm suporta até 20kg (pacote com 25 unidades) | 23,65 | 25 sacos; 0,95/saco arredondado; capacidade 100 L; sem preço por kg/L |
| Papel higiênico 96 rolos 20m | 124,10 | 1,29/rolo; nenhum preço de pacote 4 rolos; comparar metragem somente com base equivalente |
| Produto sem conteúdo conhecido | 170,90 | só preço total, sem repetição no subtítulo |
| Alho triturado balde 2 kg | 33,27 | 16,635/kg, apresentação R$ 16,64/kg; sem multiplicar peso |
| Kit 3 sabonetes 90g | 12,00 | 4,00/un, 270g total se ficha confirmar; não comparável com creme líquido |

Para C06, se a seleção do app mostrar verdadeiramente variante com outra quantidade, a quantidade real prevalece; a fixture não autoriza alterar o cadastro nem supor variante de produção.

### 2.4 Comparação local x online e dados compartilhados

[painel-web/app.js](../painel-web/app.js), `ofertasDaCasa` (~1647–1669) hoje faz associação por `chaveProduto(p.nome) === chaveProduto(nome) && p.preco != null`, monta “Online na mesma medida” e exibe valor sem validar a medida ou a identidade do anúncio. Por isso C02 aparece lado a lado (natural vs cozido). Corrigir contrato/selector, não criar mais um filtro textual isolado.

- Calcular comparabilidade pela identidade do produto real, tipo, marca exigida, embalagem, preço unitário de mesma base e validade. Se só há associação com o nome do estoque, mostrar “Há cotação online — confira” ou não fazer comparação; nunca rotular “na mesma medida” sem prova.
- Usar uma única definição de cotação adequada para filtros, indicador, totais e oferta mais barata. Não usar `preco != null` como sinônimo de “útil”.
- Exibir preço total e quantidade: 500 g local vs kit de 1 kg online; comparar kg apenas se compatível, mas custo da compra é o pacote real. Quando frete é desconhecido, “comparação parcial: frete não informado”. Não inventar entrega grátis, cupom, taxa ou economia.
- Ordenar ofertas compatíveis primeiro, preservando resto do catálogo e filtros atuais. Excluir falso positivo da contagem de “Na lista” quando a correspondência é inválida. Datas/horários reais: leitura da fonte, validade anunciada e atualização da página são coisas distintas.
- Estoque, histórico, planejamento, WhatsApp e links devem usar esse mesmo contrato; verificar uso de preço em `previsao`, `planoMensal`, `textoLista`, `compras.js` e quaisquer consumidores. Caso inválido não deve virar custo em previsão/carrinho ou alegação de economia.
- Ofertas locais são somente apps de mercado; marketplaces somente os três autorizados. Não misturar cotações históricas externas com ofertas atuais.

### 2.5 Cartões, cobertura e indicação do próximo passo

[painel-web/app.js](../painel-web/app.js), `cartaoPrecoDaLista` (~1682), `precosDaListaDeCompras` (~1709), `precosDaCasa` (~1795–1818), `itemDoEstoque`, `quadroAppsLojas`, `linksParaComprar`.

- Atualmente selo verde “Preço encontrado” aparece mesmo com preço antigo, falha e/ou incompatibilidade: prioridade de estado deve ser incompatível/sem base, falha/idade e só depois preço confirmado. Não usar apenas cor; texto deve dizer “Preço anterior”, “Produto incompatível”, “Aguardando leitura”, “Falha na atualização”, “Oferta compatível”.
- Inserir timestamp real do anúncio e última tentativa separadamente em detalhe. Reduzir falhas repetidas: 3× mesma mensagem vira aviso único, com lojas afetadas ou contagem.
- Cobertura deve definir numerador/denominador: itens com cotação realmente compatível, itens aguardando, com leitura anterior, incompatíveis, sem resultado; 27 resultados da interface são outra contagem. Manter total de acompanhamentos separado; hoje o cabeçalho “Acompanhamentos adicionais 4” aparece depois da grade que já inclui adicionais. Reorganizar como seção clara, selo por origem ou filtro sem duplicação.
- Padronizar nomes “Amazon”, “Mercado Livre”, “Shopee” reusando os mapeamentos existentes; nunca mostrar `mercadoLivre` ao usuário. Quando loja não foi identificada, “Loja não identificada” ou inferência apenas de URL validada com indicação clara.
- Limpar repetição de cabeçalho Casa, propósito geral, propósito do grupo, propósito da seção, horas de leitura e parágrafos longos. Preservar apenas instruções/estado úteis. Cartões compactos com nome, compatibilidade, preço total, referência se houver, loja, embalagem, data, ação principal e detalhes. Em tela pequena, nada deve ocupar largura excessiva ou gerar quebra por letras.
- Links e ações secundárias na parte inferior alinhadas. Preço é informação, não link se URL não existir. Usar link direto existente como “Ver produto” / busca segura como “Buscar na loja”; distinguir “Buscar de novo” do app (atividade assíncrona) e “Ver busca na loja” (navegação).
- No estoque, resumir “Qtd. desconhecida · mín. 1”; não repetir “diferente de zero” em 23 cartões. Uma vez no cabeçalho ou dica contextual basta. Quantidade desconhecida não vira zero; manter estado do dono.
- Preservar filtros, página, navegação, foco e scroll quando atualização ocorre. Filtro “café” deve continuar retornando Café e Café solúvel em Preços com resultados legíveis, sem misturar ambos como mesma cotação.

### 2.6 Links, busca e planejamento existentes

[links-compra.js](../links-compra.js): `linkDoProduto`, `urlDaLoja`, `ehBusca`, `salvar`, `listar`, `marcar`.
[precos-estoque.js](../precos-estoque.js): `registrar` já persiste `link`, `tipoLink`, `alternativas` em novas leituras; registros anteriores podem não ter esses dados.
[painel-web/app.js](../painel-web/app.js): `abaCarrinho`, `linksParaComprar`, `buscarCompras`.

- A tela Links vazia não implica que toda leitura de estoque deva ser salva automaticamente. Há duas intenções: monitoramento de preços e pedido do dono para comprar. Manter contrato atual de salvamento por intenção/ação; reutilizar os links da cotação quando houver e permitir que o fluxo existente leve à mesma entidade, sem duplicações. Não ampliar para compra automática.
- Confirmar leitura de título, preço, origem, embalagem, data, disponibilidade se informada, link/URL do anúncio fornecido pelo app se disponível. Se ele não fornecer, usar somente função existente de busca na loja por **título real** compatível; não fabricar deep link, ID, tracking nem URL de anúncio. O link de busca deve dizer que não é anúncio verificado.
- Validar host/protocolo e consistência loja/link na gravação e exposição; testar URL incorreta, loja divergente, null, busca e link direto. Não clicar em links externos durante auditoria.
- Ao buscar nos três marketplaces, garantir representação estruturada de resposta por loja (sucesso/sem resultado/falha), alternativas válidas e mesma cotação do painel/WhatsApp. Se houver duas lojas sem acesso, não dizer que a terceira é a menor entre todas.
- Explicitar que frete final é confirmado no app oficial. Não reativar `siteDasLojas`, carrinho externo, checkout, automação de compra, cupom ou pesquisa site/Google. Não disparar mensagens reais no teste.
- Carrinho interno: reutilizar importar lista e pesquisa; importar duas vezes não cria duplicata, itens a caminho continuam fora quando identificados corretamente. Usar identidade canônica e quantidade/kit comprável: 4 rolos pedidos não implicam compra de 96 nem custo de 4× preço do pacote.
- O subtotal conhecido soma apenas quantidades e preços adequados; faltantes mantêm visual “a definir”, não R$0; itens com leitura antiga permanecem estimativas explícitas, não total confirmado. Distinguir custo previsto de gasto pago. Revisar fluxo de volta para a lista/offertas e link com filtros/contexto.
- Ações “Comprei”, “Descartar”, “Reabrir” de links só mudam situação do link; não registrar pagamento ou estoque sem operação explicitamente suportada e solicitada. Testes com fixture de link, não com o real.
- Pedidos anotados vindos do Gmail sem itens e valores aparecem com fonte/limitação; consolidar IDs iguais apenas com prova de identidade. Não agrupar dois pedidos legítimos no mesmo dia por semelhança; revisão e entregas não duplicam linhas na visão principal.

### 2.7 Orçamento e economia — reconciliação, não só rótulos

[orcamento.js](../orcamento.js) `chaveLanc`, `conciliarLancamentos`, `resumo`, `doPainel`; [compras-financeiro.js](../compras-financeiro.js); [compras-entregas.js](../compras-entregas.js); [compras-economia.js](../compras-economia.js).

- A auditoria observou R$ 2.722,82 em “Pago ou registrado”, R$ 0 comprometido e quatro registros fora da soma por falta de data/valor. Não temos detalhamento suficiente para provar o total correto, nem para afirmar que todo valor é errado. É necessário reconciliar a origem no S20 em modo leitura, sem exportar identificadores ou os registros pessoais brutos para Git.
- `doPainel` usa todos os `X.gastos` do mês; verificar se o escopo é realmente Casa, e se despesas de outras áreas entram indevidamente. Checar a relação com lançamentos bancários já vinculados, notas/pedidos, compras importadas, estornos/reembolsos, data/hora/mês, categoria.
- `resumo` usa `Math.abs(l.valor || 0)`: investigar se entradas ausentes e valores negativos (estorno/crédito) tornam-se gasto positivo pelo contrato atual. Não mudar a convenção de sinais às cegas: identificar unidades e sinais de cada fonte e testar antes. Valor ausente não é zero.
- `chaveLanc` usa `pluggyId`/id ou fallback dia|valor|estabelecimento; risco de colisão entre fontes e repetição legítima de compras iguais. Usar identificadores comprovados e adequadamente escopados, não eliminar compras só por mesma data/valor. Ambiguidade ou valor divergente precisa ficar visível “a conferir”; não somar duplamente como se fosse confiável.
- `doPainel` trata estados de pedido pagos/separando/enviado e vínculos. Não classificar pedido já pago como “a pagar”; pagamento confirmado pelo comprovante/lançamento não deve ser contado outra vez como compromisso. Ao contrário, pedido pendente não é gasto pago. Registro encontrado no Gmail sem pagamento comprovado não equivale a transação conciliada.
- Separar: previsto (pode não estar definido), realizado confirmado, registrado não conciliado quando pertinente, comprometido pendente, total conhecido (classes disjuntas), restante somente onde orçamento efetivamente existe. Conferir se previsão zero explicitamente cadastrada é diferente de indefinida no contrato vigente. No total, explicar orçamento parcial se nem todas categorias foram definidas.
- Categorizar por fontes e classificação existente; deixar “Outros” somente para não classificados. Não inventar categoria por loja ou atribuir despesas sem evidência. Relatório de conciliação por categoria/origem deve somar o total sem duplicidade, incluindo contagem de excluídos e motivo. Use fixture de valores e totais conhecidos; no Git somente totais agregados/contagens e casos sanitizados.
- Economia: preservar “não calculável”, cobertura 0/5 observada. Validar se `comprasMes` e universo comparável contam compra vs item; não calcular valor sem mesmo produto/anúncio, unidade e referência anterior válida. Desconto anunciado não é economia realizada. Se cobertura parcial, valor calculado só representa o subconjunto compatível.

## 3. Rodadas corretivas obrigatórias

Executar UX17–UX24 sequencialmente, com **um commit por rodada**, sem criar funções comerciais novas, sem pausar para design já autorizado. Seguir AGENTS.md e fluxo de fila; se outro agente alterou arquivo, rebase/coordenação normal e testes no S20. Cada rodada abaixo precisa de evidência específica, não apenas descrição no commit.

### UX17 — Revalidação de dados persistidos (P0)

**Objetivo:** nenhum dado inválido reaparece como preço confiável após deploy.

1. Rastrear C01–C07 antes de buscar de novo: provêm de `precosEstoque.itens`, histórico, acompanhamento adicional, resultado de app ou caminho antigo? Comparar timestamp da leitura com commit/deploy e verificar versão da regra quando disponível.
2. Reutilizar matcher canônico com cadastro atual e aplicar no caminho de leitura/serialização e de gravação. Usar compatibilidade também antes de recomendar, comparar, planejar e contar.
3. Separar cotação compatível antiga, incompatível e sem informação. Implementar reclassificação idempotente, sem editar estado real na mão nem apagar histórico. Enfileirar nova leitura pelo caminho atual quando apropriado e permitido.
4. Na falha de atualização, preservar último valor identificado apenas como anterior; não aumentar cobertura de ofertas atuais.
5. Testar fixture de estado pré-UX05 com `loja` já definida, legado com URL sem loja, histórico incompatível, tentativa falha e cadastro que mudou marca. Teste deve falhar na versão antes da correção.
6. **Aceite:** ovo/macarrão, ketchup marca errada, peito cozido, kit incompatível e suplemento inválido não entram na cobertura, recomendação, comparação ou subtotal. Podem permanecer no histórico devidamente rotulado. Não depender de realizar pesquisa nova para deixar de usar preço incompatível.

### UX18 — Quantidade, unidade, pacote, capacidade e valores (P0)

1. Reproduzir C06 com o título integral e preço original; investigar regex e contexto em `medida-preco.js`.
2. Corrigir parsing dimensional e de resistência, contagem por embalagem e matriz de unidades/regras, preservando positivos existentes.
3. Implementar casos aritméticos da seção 2.3, incluindo arredondamento, base desconhecida, centavos/reais, frete e título truncado.
4. Remover repetição do preço como referência, apresentar kit e custo efetivo com distinção visual.
5. **Aceite:** C06 não apresenta 75 unidades nem R$/kg/L; 25 unidades confirmadas resultam em R$ 0,95/saco. Todos os casos positivos conservam cálculo. C07 sem medida real não tem R$/litro. Validação em painel, WhatsApp e comparador compartilhados.

### UX19 — Filtros e comparação de ofertas confiáveis (P0)

1. Corrigir `melhorPara`/compatibilidade e consumidores, não só front-end. “Na mesma medida” só com comprovação da identidade e base.
2. Reusar validação UX17/18 para melhor global, melhor por loja, preço conhecido do estoque, ofertas locais, alternativas e filtros.
3. Revisar cobertura e denominadores de seção; garantir filtros “Com preço”, “Conferir”, “Sem resultado adequado”, “Falha” consistentes com selo e contagem.
4. Mostrar embalagem, quantidade da compra, total e unitário em vez de comparar valores absolutos de tamanhos diferentes. Não ordenar por total desconhecido como se fosse preço final.
5. **Aceite:** C02 não aparece como comparação entre cru/cozido; C08 café é legível e comparação somente válida para variantes aceitas; C05 kit não entra como pacote 4. O filtro não encontra falsos positivos como ofertas úteis; cobertura real pode ser menor que 22/23 e isso é correto.

### UX20 — Homologação de leitura nos apps e links (P0)

1. Verificar todos os caminhos existentes: pedido via WhatsApp, busca pelo estoque, pesquisa nos apps, atualização periódica, salvar links. Usar fixtures de respostas completas/parciais/falhas dos três marketplaces.
2. Confirmar título real, marca/variante/embalagem, preço positivo, unidade, fonte, horário, frete e link quando disponível. Fluxos atuais devem transportar `porLoja`/alternativas em registros e apresentação.
3. Separar link direto de link de busca gerado pela rotina atual, validar URL e origem. Sem link real e sem título suficiente, mostrar indisponível; não inventar.
4. Na prática, testar as novas leituras pelo S20 conforme fluxo permitido e as políticas do aparelho. Se a tela bloqueada impedir leitura, tratar falha e registrar impedimento; não burlar bloqueio e não reativar sites. Não usar Google/web para preço. Não enviar mensagem real, compra ou checkout.
5. **Aceite:** para item pesquisado nos apps, painel relata por loja sucesso/sem resultado/falha, valor e link validados quando existente; opções compatíveis chegam à visualização e ao fluxo existente de salvamento. Um pedido real não é necessário para homologar o salvamento em fixture. Read-only na produção.

### UX21 — Jornada integrada da lista ao planejamento (P1)

1. A partir de um item em falta, indicar cotação adequada conhecida e sua idade; link para ofertas filtradas e preços do mesmo item sem disparar buscas duplicadas.
2. Pesquisar quando precisa por ação existente, mostrando progresso/resultado e voltando ao item. Expor alternativas por loja sem obrigar a repetir a busca.
3. Reusar carrinho interno/importação; explicitar quantidade que realmente será comprada, custo por pacote, quantidade pedida e total parcial. Nenhuma interação automática com carrinho da loja.
4. Preservar contexto ao acessar links salvos, retornar de ofertas e navegar por entregas. Distinguir tipo de link.
5. Fixtures: lista com item sem preço, item antigo, item incompatível, kit maior, item a caminho, dois itens iguais, importação duas vezes, retorno da pesquisa.
6. **Aceite:** o dono entende o próximo passo em cada tela; não precisa procurar o mesmo produto três vezes; sem duplicação; item sem preço não vira zero; compra manual no app permanece. Confirmar com evidência de clique/rotas/snapshots, sem executar ações reais na homologação.

### UX22 — Reconciliação financeira doméstica (P1)

1. Rastrear origem do total observado (sem publicar registros pessoais brutos), conciliar lançamentos, pedidos, notas, valores pagos e compromissos.
2. Auditar sinal, unidade, data, categoria, duplicatas, devoluções e data de pagamento. Estabelecer soma por fonte/categoria em fixture e conciliar os quatro excluídos sem inventar dados.
3. Preservar categoria “Outros” para apenas não classificados; mostrar inconsistências e cobertura com clareza. Verificar plano/carrinho não entra como gasto.
4. Testes: compra identificada em duas origens conta uma vez; compra igual no mesmo estabelecimento e dia mas ID distinto conta duas; pedido pago e vínculo bancário não duplica; pedido sem data/valor fica excluído; crédito/estorno respeita contrato; comprometido não soma como pago; orçamento inexistente não gera saldo negativo; total por categorias bate com o total conhecido.
5. **Aceite:** demonstrar a composição do total real por fonte e categoria ou informar exatamente o que não pôde ser confirmado. Não prometer zerar “Outros” se não há classificação. Economia sem base continua não calculável.

### UX23 — Acabamento e consistência da interface (P1)

1. Arrumar nomes de lojas, falhas repetidas, descrição/título repetidos, preço duplicado, seções descoladas, indicadores e estados vazios.
2. Reduzir texto técnico redundante, deixar informações essenciais: produto, quantidade, situação, preço total, unidade, loja, data, compatibilidade, link/ação, frete. Detalhes recolhidos quando possível.
3. Em “Acompanhamentos adicionais”, tornar origem clara na mesma grade ou separar seção mantendo um filtro coerente; não colocar cabeçalho vazio após itens já renderizados.
4. Revisar todo o CSS da Casa em 320/360/390/430/768/1024/1440 px e temas; respeitar alvos 44 px, contraste, foco, câmera/tela sem qualquer permissão nova. Não alterar interface de outras áreas por CSS global.
5. **Aceite:** ausência de rolagem horizontal, palavras quebradas letra a letra, clippings, estados técnicos duplicados, mensagens de falha em série e subtítulos monetários duplicados. Caminho de volta do filtro preservado e navegação acessível.

### UX24 — Gate de homologação independente (P0 para fechamento)

1. Rodar testes unitários e de integração relevantes sem excluir os novos; relatório anterior mostra **170 pass, 0 fail, 889 skip em 1059**, portanto não chamar isso de suíte integral executada. Registrar os skips e motivos, executar as fatias relevantes e especificar cobertura. Seguir AGENTS.md, somente S20.
2. Usar testes existentes: `teste-casa.js`, `teste-casa-acoes.js`, `teste-casa-duplicidades.js`, `teste-casa-ofertas-casos.js`, `teste-casa-precos-amazon.js`, `teste-casa-numeros.js`, `teste-casa-textos.js`, `teste-casa-acessibilidade.js`, `teste-r32-casa-painel.js`, `teste.js`; procurar os específicos de links, apps, comparação e orçamento pelo Git. Regressões de C01–C14 devem executar com dados sintéticos e usar assertivas de comportamento, não só strings/CSS.
3. Teste de contrato: gerar payload da Casa com estado anterior + incompatíveis + falha + sem preço + válido + kit; verificar que painel, WhatsApp e planejamento veem o mesmo valor/status permitido. Não testar só módulos isolados.
4. Homologação de browser/S20: nove subabas, rotas legadas, tela de encomendas e manutenção condicional (fixture), busca/filtro/paginação, voltar/navegar com contexto, cartões e prefill sem salvar. Tela iPhone real: evidência quando disponível, não substituir por simples análise de CSS.
5. Confirmar qual SHA está publicado pela fila, não inferir que todo commit no Git já está no ar. Testar novamente C01–C07 na produção somente leitura, antes/depois com dados agregados ou sanitizados. Aguardar leitura normal para provar atualização end-to-end; se login/tela bloqueada impedir, indicar bloqueio.
6. **Gate para fechar:** todos os C01–C14 tratados/explicados; incompatíveis não fornecem valores a nenhuma decisão; unidades dos casos de regressão corretas; ausência de dados é apresentada como ausência; links e busca homologados por fonte; orçamento conciliado ou explicitamente não verificável com justificativa; sem falhas relevantes na suíte; usuário consegue percorrer o fluxo sem perda de contexto. Se não possível, ainda não está homologado.

## 4. Operação e critérios de entrega

- Respeitar decisão do dono: três apps de marketplace (Amazon, ML, Shopee), promoções/encartes dos três mercados locais; nada de busca de preço fora dessas fontes, nada de compra automatizada, carrinho externo, checkout, nem alterações manuais em produção. Histórico anterior pode ser preservado e sinalizado; não usar como oferta atual.
- Não criar abas, integrações, botões redundantes ou outras funcionalidades comerciais. Reaproveitar módulos existentes; ajustar contrato mínimo quando necessário, sem duplicar catálogo e sem segunda fonte de verdade.
- Trabalhar em worktree/branch isolados no S20; sincronizar Git, evitar conflitos com outros agentes. Não comprometer segredos, alterar sessões ou editar ~/ponte. Usar fila/publicador e revisão previstos em AGENTS.md. Um commit por rodada conforme pedido do dono, título claro e linha `Pedido-do-dono:` literal aplicável. Não declarar publicado sem verificar fila.
- Após cada rodada, manter atualização em um documento de execução: SHA, arquivos, causa confirmada, regressão adicionada, testes executados/pass/fail/skip, antes/depois, status de publicação e cenários não demonstrados. Não pausar por escolhas de layout; resolver dependências e continuar. Caso haja erro de base/fonte, tratar e registrar, não encobrir com rótulo.
- Prioridade: UX17/18/19/20 antes de acabamento visual. Um painel bonito não torna uma estimativa errada aceitável. Evitar novas chamadas aos apps desnecessárias durante desenvolvimento; usar fixtures e testes das rotinas existentes.
- **Definição de pronto:** agente inteligente apresenta o produto que o dono pediu, valores coerentes e verificáveis, disponibilidade/fonte/idade conhecidas, ação útil e fluxo integrado até compra manual; se não sabe, diz que não sabe. Nenhum preço incorreto pode virar recomendação, comparação, subtotal, gasto ou economia.

## 5. Referências de commits e limitação da auditoria

- [5c67e3f — identidade/medidas](https://github.com/carlosshss/ponte-whatsapp-slack/commit/5c67e3fe1f18f29a52c1abb15dc5d3b13e8fc833)
- [1275e0d — links, busca estruturada e orçamento](https://github.com/carlosshss/ponte-whatsapp-slack/commit/1275e0da80a8b02fcfaa253a4c82f30bc88fb777)
- [d7c1a25 — interface](https://github.com/carlosshss/ponte-whatsapp-slack/commit/d7c1a2574a0f8f7f69bdfeb530c820de69726c47)
- [ad99ee2 — regressões](https://github.com/carlosshss/ponte-whatsapp-slack/commit/ad99ee27e398ed67538c49d6897d7d4ffdaf7fba)
- [0b1e64a — relatório](https://github.com/carlosshss/ponte-whatsapp-slack/commit/0b1e64a08602f7a4a448fe0b7ca35f4d567ff0e7)

Esta é uma revisão independente de interface autenticada e código, não execução de alterações no S20. Não validei resultados de uma busca nova, links externos, pagamento, alterações de dados ou resposta no iPhone. Dados vistos no painel são anteriores à sua revalidação; não transformá-los em prova de preço vigente nem atribuir todo erro ao matcher novo sem reproduzir.
