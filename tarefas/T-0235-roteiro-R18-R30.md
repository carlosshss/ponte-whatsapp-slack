PAGINAS: 16
--- PAGINA 1 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 1
T-0235 / DIRETRIZES DE EXECUÇÃO
Evolução da aba Casa
Roteiro operacional para o MiMo • Rodadas R18 a R30 • Projeto ponte-whatsapp-slack • 16
de dezembro de 2026
Mensagem direta ao MiMo
Assuma a continuidade integral do desenvolvimento da Casa no servidor S20. Parta do código
atual e das rodadas já incorporadas ao Git. Você tem autonomia para escolher a arquitetura,
alterar código, criar módulos, instalar dependências, integrar serviços, refatorar rotinas e
resolver os problemas técnicos que aparecerem. Não reinicie o planejamento nem refaça
trabalho que já funciona.
Limites operacionais durante o desenvolvimento
1. Não realize nenhuma compra em conta real.
2. Não envie mensagens reais a ninguém.
Modo de trabalho
• Trabalhe continuamente da R18 até a R30, sem aguardar aprovação entre rodadas. Se
encontrar impedimento técnico, investigue a causa, escolha uma alternativa funcional entre
as integrações disponíveis, avance em tarefas independentes e volte ao ponto pendente.
• Use o S20 como ambiente do projeto. Confira o estado de Git e os commits paralelos antes de
alterar módulos compartilhados. Integre com o trabalho do Opus no balcão preservando as
melhorias de ambos.
• Faça um commit por rodada com escopo claro, testes e documentação objetiva; encaminhe à
fila de publicação existente. Quando uma etapa for muito grande, divida em commits
identificados sem estacionar o restante.
• Priorize desenvolvimento e testes direcionados. Não repita a suíte inteira após cada pequena
edição; faça regressão ampla nos marcos R22, R27 e R30 e quando mudanças transversais
exigirem.
• Use dados de teste, fixtures, transportes simulados e dry-run para demonstrar as duas
operações limitadas. Desenvolva os fluxos completos, incluindo compra assistida e
notificações, sem executar essas ações reais.
• Se o provedor ou uma ferramenta falhar, registre o diagnóstico e trabalhe nas demais
entregas. Use checkpoints persistentes para retomar após encerramento de sessão. Não
declare conclusão enquanto faltarem funcionalidades implementáveis.
Resultado esperado
A Casa deve sair de rotinas isoladas para uma central doméstica integrada: estoque,
inteligência de compra, monitoramento de preços, pedidos, orçamento, manutenção e
assistente conversacional com dados verificáveis.
--- PAGINA 2 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 2
T-0235 / PLANO DE ENTREGA
Mapa das rodadas
Use este índice como referência de implementação e retomada. As rodadas detalhadas nas
páginas seguintes são requisitos de entrega.
R18 — Estoque real e previsão de consumo
R19 — Economia e histórico confiável de preços
R20 — Validade, lotes e compras recorrentes
R21 — Orçamento doméstico e planejamento mensal
R22 — Comparador e otimizador de cesta
R23 — Amazon, Mercado Livre e Shopee
R24 — Mercados locais de Rio do Sul
R25 — Carrinhos, pedidos e entregas
R26 — Equipamentos, garantias e energia
R27 — Casa integrada ao assistente do balcão
R28 — Interface completa da aba Casa
R29 — Automação confiável e desempenho
R30 — Consolidação e homologação final
Ponto de partida e verificações iniciais
A R17 informou ampliação da interface de economia, validade e recorrência. Antes de editar,
valide o estado efetivo do checkout no S20 e do branch de integração. Os problemas descritos
nas próximas páginas correspondem à revisão anterior do código; se algum já estiver corrigido
por commit mais recente, aproveite a solução e avance.
Contrato de evidência por rodada
• Registre commit, módulos alterados, comando dos testes, totais de sucesso/falha e exemplos
de saída, além de status da publicação.
• Separe implementação, teste automatizado, consulta real e homologação. Um commit
publicado ou teste verde não comprova sozinho o fluxo ponta a ponta.
• Registre apenas pendências concretas, com o próximo passo; continue automaticamente nas
partes independentes.
--- PAGINA 3 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 3
T-0235 / R18
Estoque real e previsão de
consumo
Corrigir as bases da Casa antes de ampliar automações. O estoque físico não é a mesma
coisa que o estoque projetado.
Implementação
• Inspecione consumo-previsao.js, os modelos de estoque, histórico, sincronização e entradas
de recebimento. Separe quantidade física, reservada, em trânsito, perdida, vencida e
disponível para uso.
• Use identificador estável de produto e unidade canônica. Diferencie pacote, caixa, unidade,
grama, quilo, litro e mililitro. Normalize embalagens sem confundir variantes. Preserve
histórico de ajustes e consumos.
• Calcule taxa de consumo a partir de eventos datados e quantificados. Diferencie compra de
consumo; não presuma que uma compra equivale a uma unidade. Use janela configurável,
histórico insuficiente explícito e intervalos de confiança.
• Projete ruptura com a quantidade física. Considere reposição em trânsito somente na data
estimada de chegada; se a chegada for posterior à ruptura, mostre dias sem estoque e
quantidade faltante. Sem previsão de entrega, marque incerteza.
• Calcule sugestão de reposição pela demanda no horizonte, estoque mínimo, saldo físico,
chegadas previstas e arredondamento da embalagem. Inclua itens zerados mesmo sem
histórico de consumo.
• Garanta consistência entre estoque, lista, previsão semanal, plano mensal e pedidos. Faça
recebimento idempotente por item e evento de entrega; trate devolução parcial e correção
de quantidade.
Critérios de aceite
• Produto com 2 unidades, consumo de 1/dia e 5 unidades chegando em 4 dias deve sinalizar
risco de ruptura antes da entrega.
• Dois eventos iguais de entrega não duplicam estoque; entrega parcial atualiza somente o
recebido.
• Itens sem consumo ou sem ETA não desaparecem da lista: aparecem com estimativa
indisponível e indicação da causa.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 4 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 4
T-0235 / R19
Economia e histórico confiável de
preços
Distinguir preço anunciado, preço final observado e preço efetivamente pago. Corrigir
compras-economia.js e integrar as fontes existentes.
Implementação
• Defina evento imutável com produto, variante, quantidade, unidade, loja, preço, tipo de
preço, data, origem, pedido/item e componentes de custo. Use ID idempotente e migração
compatível com registros antigos.
• Calcule custo unitário pela quantidade líquida. Separe subtotal, frete, taxa, cupom, desconto,
cashback realizado e estorno. Cashback apenas prometido deve aparecer separado.
• Use janelas reais de 7, 30, 90 dias e período selecionado. Não trate os últimos 30 registros
como últimos 30 dias. Calcule mediana corretamente, inclusive número par de amostras;
informe tamanho da amostra.
• Compare produtos equivalentes e observações da mesma unidade. Separe preço anunciado
de pago, promoção temporária de preço regular e falta de dado de preço zero.
• Exiba economia e sobrecusto em relação a uma referência explícita e rastreável. Diferencie
por loja, categoria, produto e intervalo; não descarte variações negativas. Trate devoluções e
compras parcialmente canceladas.
• Preserve histórico consultável e agregados de longo prazo; substitua cortes arbitrários que
alterem totais por paginação/arquivamento compatível. Exiba última atualização e
quantidade de registros.
Critérios de aceite
• Mediana de 10, 20, 30 e 40 = 25; evento fora dos 90 dias não entra no período.
• Pedido repetido não aumenta gasto/economia; estorno ajusta o total uma única vez.
• Comparação usa R$/kg ou R$/L quando aplicável e mantém frete e cupom identificáveis.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 5 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 5
T-0235 / R20
Validade, lotes e compras
recorrentes
Transformar validade e recorrência em dados realmente operacionais, não somente
marcações na interface.
Implementação
• Modele validade por lote de produto, quantidade, data de entrada e data de vencimento.
Permita múltiplos lotes com datas distintas, edição, consumo e baixa. Preserve quantidade
total e histórico.
• Implemente validação de datas de calendário e fuso America/Sao_Paulo. Corrija datas
impossíveis e datas de fim de mês. Distinga data desconhecida, sem validade cadastrada,
perto do vencimento e vencido.
• Sugira consumo por ordem de validade (FEFO). Registre a baixa por vencimento, perda ou
descarte separadamente do consumo normal. Mostre estoque físico e estoque apto para uso.
• Configure recorrência por produto com quantidade/embalagem, periodicidade, próxima
reposição, estoque mínimo, dias de antecedência, loja preferencial e estado ativo/pausado.
Preserve preferências ao editar.
• Gere alertas e sugestões de reposição com identificador persistente por lote/evento. Simule
aviso, histórico, reação ao consumo e reagendamento; evite alertas duplicados em reinício.
• Crie telas e ações da Casa para importar, cadastrar e corrigir lotes, consultar vencimentos,
ajustar recorrências e ver histórico. Integre recorrências ao plano mensal e à lista sem
duplicar itens.
Critérios de aceite
• 31/02 é identificado como inválido; um lote vencido não apaga outro lote válido.
• Produto recorrente de 2 pacotes a cada 15 dias gera sugestão na data correta.
• Reexecução do cálculo não duplica tarefas, sugestão ou alerta.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 6 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 6
T-0235 / R21
Orçamento doméstico e
planejamento mensal
Ligar necessidade do estoque, recorrências e preços a um orçamento doméstico explicável
e coerente com as fontes financeiras.
Implementação
• Inventarie os contratos das fontes de finanças do balcão e da Casa. Reutilize dados canônicos
para contas, reservas, vencimentos e despesas; diferencie saldos e projeções. Não infira
valores ausentes.
• Adicione orçamento por mês e categoria: alimentação, higiene, limpeza, pet, manutenção,
utilidades e categorias personalizadas. Exiba previsto, comprometido, realizado e restante
com mesma regra de cálculo.
• Gere plano do mês com itens recorrentes, itens faltantes, reposição prevista e contas
domésticas. Ordene necessidades por urgência, prazo, consequência de falta e custo. Permita
editar quantidades e prioridades.
• Calcule cenários comparáveis: essencial, econômico e completo. Inclua preços atuais quando
disponíveis, entregas já em trânsito, frete, embalagem e estimativas claramente marcadas.
Mostre impacto do ajuste de orçamento.
• Diferencie pedido feito, entregue, pago, cancelado e gasto efetivo. Concilie compras
domésticas já lançadas nas finanças sem contar duas vezes. Exiba período e origem para
diferenças.
• Disponibilize visão mensal, histórico, comparativo com mês anterior e detalhamento por
categoria; filtros por loja e produto. Ofereça exportação e revisão de itens que estão sem
preço.
Critérios de aceite
• Orçamento de 300 e cesta estimada de 250 mostra 50 restantes; não substitui dinheiro real
em conta.
• Despesa registrada em duas fontes não aparece duas vezes; divergências ficam visíveis.
• Produto essencial zerado e sem preço aparece no plano, com valor pendente.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 7 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 7
T-0235 / R22
Comparador e otimizador de
cesta
Evoluir a comparação de ofertas para decidir onde adquirir a lista inteira com base em
custo total e equivalência.
Implementação
• Use catálogo normalizado: marca, variante, GTIN/EAN quando disponível, peso, volume,
quantidade por embalagem, categoria, atributos relevantes e unidade normalizada. Registre
confiança da correspondência.
• Separe correspondência exata de substituição equivalente e de não equivalente. Não
compare ração de linhas diferentes como idêntica nem café solúvel com café torrado. Permita
configurar preferência de marca e substitutos.
• Agregue Amazon, Mercado Livre, Shopee e mercados locais por contrato de oferta comum.
Inclua loja, vendedor, variante, preço, estoque, quantidade, origem, última consulta e link ou
identificador.
• Calcule custo final da cesta por loja com frete quando conhecido, taxas, cupons elegíveis,
mínimos e regras de embalagem. Identifique frete desconhecido como tal; loja local para
retirada possui custo de entrega zero nesse cenário.
• Gere opções: menor custo total, menor número de lojas, compra local, compra online e cesta
mista. Compare custo por unidade, prazo, quantidade excedente e economia líquida. Use
método determinístico ou heurística verificável.
• Mostre por que a opção foi escolhida, alternativas, itens não encontrados e condições que
mudam o resultado. Permita refazer otimização ao trocar marca, fornecedor, quantidade ou
modalidade.
Critérios de aceite
• Oferta de 500 g por 12 equivale a 24/kg e não vence 1 kg por 20.
• Frete de 15 em pedido múltiplo entra uma vez, não em cada item.
• Algoritmo não escolhe variante incompatível só porque está mais barata.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 8 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 8
T-0235 / R23
Amazon, Mercado Livre e Shopee
Finalizar conectores online, principalmente os pontos ainda pendentes da Amazon, com
pesquisa, preços, sessão, carrinhos e checkout assistido.
Implementação
• Inspecione automações e conectores existentes, P3, vigia, interfaces de lojas, pesquisas reais
e estado das sessões. Escolha integrações e fluxos de acesso disponíveis que resolvam cada
operação; trate dependências por loja.
• Padronize pesquisa com termos do catálogo, filtros, paginação, disponibilidade, preço em
reais, vendedor, variante, quantidade, URL/identificador, prazo, frete e momento de coleta.
Diferencie indisponível de zero resultados.
• Implemente normalização de resposta, alternância entre fontes disponíveis, cache com
validade, atualização sob demanda, concorrência controlada, timeout, retomada de sessão e
diagnóstico de erros compreensível.
• Unifique leitura do carrinho das três lojas, reconcile itens/variantes/quantidades e calcule
totais. Implemente adição, alteração e remoção verificáveis; se a resposta for incerta, releia
antes de repetir.
• Desenvolva todo o fluxo de checkout assistido, simulação de frete, cupom, prazo, endereço
disponível e total final. Faça testes de conclusão em ambiente simulado: nunca finalize
compra em conta real.
• Integre informação de pedidos e entrega à Casa. Exiba estado de cada conector, última
leitura bem-sucedida, erro atual e possibilidade de retomar. Não declare Amazon homologada
apenas por inclusão em um array.
Critérios de aceite
• Resultados com preço, variante e vendedor são rastreáveis nas três lojas; falha de uma não
inutiliza as outras.
• Carrinho relido comprova quantidade e variante esperadas; repetir após timeout não duplica
item.
• Checkout é demonstrado até a etapa final em simulação, sem criar compra real.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 9 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 9
T-0235 / R24
Mercados locais de Rio do Sul
Finalizar Brasil Atacadista, Fort e Catarinão, aproveitando os parsers e fluxos de aplicativos
já desenvolvidos.
Implementação
• Revise as fontes existentes de cada rede, inclusive apps, encartes, sites, catálogo e
disponibilidade por filial. Selecione a fonte eficaz para a unidade de Rio do Sul; registre qual
filial e período foram consultados.
• Valide e evolua os parsers de tela com fixtures reais representativas, mudanças de layout,
preço promocional, preço para clube, preço por quantidade, unidade, imagem e data de
validade da oferta.
• Normalize nomes, marcas, peso, quantidade, preço por unidade, oferta mínima,
disponibilidade e condições de promoção. Distinga preço condicionado a cadastro e preço
comum.
• Crie histórico de preços por filial e produto, detecção de oferta vencida, atualização sob
demanda e status de disponibilidade. Preserve dados anteriores datados se houver falha na
fonte.
• Integre com comparador de cesta, orçamento e rota de compras; exiba custo da lista por
rede, divisão entre lojas, item ausente e opção retirada versus entrega quando houver.
• Crie visualização por mercado: ofertas, última atualização, produtos monitorados, lista de
compra sugerida, exportação e histórico. Simule alertas para promoções sem envio real.
Critérios de aceite
• Fixture de promoção 3 unidades por preço X é normalizada sem confundir com preço unitário.
• Ofertas de filiais diferentes não são confundidas; validade passada é identificada.
• Uma fonte indisponível aparece no painel e a comparação prossegue com dados restantes.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 10 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 10
T-0235 / R25
Carrinhos, pedidos e entregas
Corrigir a integração pós-compra para que a Casa represente o ciclo real do pedido, sem
regredir estados nem duplicar recebimentos.
Implementação
• Revise compras-entregas.js e compras.js, principalmente etapaDe, unificar e
resumoPosCompra. Inclua resultados estruturados dos aplicativos no pipeline de unificação;
não mantenha a lista de apps sempre vazia.
• Crie chave por loja, identificador externo, pedido e item. Quando faltar ID, use identidade
provisória rastreável e critérios de reconciliação; não agrupe todos os pedidos sem número.
• Mantenha histórico de transições: aguardando pagamento, pago, separação, enviado, em
trânsito, saiu para entrega, entregue, cancelado, devolvido e desconhecido. Fonte
desatualizada não rebaixa etapa já confirmada.
• Modele pedidos com múltiplos pacotes, códigos de rastreio, entrega parcial, previsão por
pacote, tentativa de entrega, itens devolvidos e eventos repetidos. Cruze dados do app,
e-mail e registros locais com precedência explícita.
• Integre recepção ao estoque por item recebido, quantidade, unidade e lote. Registre
estorno/devolução e correção. Implemente reconciliação manual para registros
inconsistentes.
• Exiba rastreamento, pedidos atrasados, próximos recebimentos, origem, horário da consulta,
confiança e histórico. Simule alertas de entrega e exceções em saída de teste, sem
mensagens reais.
Critérios de aceite
• Pedido entregue não volta a pago após 24 horas de leitura desatualizada.
• Dois pedidos sem número continuam distintos; app e registro local do mesmo pedido são
conciliados.
• Recebimento parcial de 2 de 5 atualiza estoque em 2; repetição do evento não altera total.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 11 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 11
T-0235 / R26
Equipamentos, garantias e
energia
Transformar a gestão doméstica em inventário durável de patrimônio, manutenção e
consumo de utilidades.
Implementação
• Revise equipamentos.js e módulos de gestão doméstica. Modele equipamento,
marca/modelo, série opcional, data de aquisição, custo, localização, comprovante, garantia e
manutenção. Preserve vínculo com pedidos.
• Corrija tratamento de null e valores ausentes: duração desconhecida não vira garantia zero.
Valide datas reais e adição de meses com regra de fim de mês coerente no fuso local.
• Crie histórico de manutenção com tipo, data, prestador, custo, peças, periodicidade, próximo
vencimento e observação. Use ID de evento para impedir despesa duplicada e integre com
contas domésticas.
• Implemente tarefas domésticas recorrentes, checklist, vencimento, conclusão,
reagendamento e histórico. Faça alertas de garantia e manutenção com registro e simulação
de entrega.
• Evolua utilidades: Celesc, água e demais fontes já integradas; data de leitura, período, kWh,
m³, tarifa, consumo e custo. Separe medição real, estimativa e projeção e explicite
componentes tarifários.
• Crie relatórios de consumo por mês, tendência, custo por equipamento quando dados
permitirem, comparação com média e cenários de economia. Permita cadastro manual e
importação de dados.
Critérios de aceite
• Garantia desconhecida não aparece expirada; compra no fim de mês é calculada
corretamente.
• Manutenção repetida não duplica gasto; tarefas recorrentes não duplicam após reinício.
• Leitura de energia ausente não é simulada como zero e aparece como indisponível.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 12 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 12
T-0235 / R27
Casa integrada ao assistente do
balcão
Unificar as capacidades domésticas com o planejador de ferramentas do Opus, sem manter
dois assistentes independentes para o mesmo assunto.
Implementação
• Inspecione casa-assistente.js, ponte.js, fontes-balcao.js e o catálogo de ferramentas atuais.
Encontre rotas que desviam para respostas rígidas por regex, limites arbitrários de palavras e
listas cortadas.
• Exponha ferramentas estruturadas de Casa: estoque, preços, comparação, planejamento,
orçamento, entregas, equipamentos, recorrência e validade. Cada retorno contém status,
dados, fonte, horário, erros e paginação.
• Use a conversa para resolver referências: esse café, a mais barata, aquele pedido, o que falta,
o primeiro item. Não repita a frase recebida como nome de acompanhamento nem trunque
nomes no meio.
• Unifique acompanhamento de preços entre mercado/Casa e proatividade do balcão. Crie
chave por intenção, produto/variante, condição e dono; suporte listar, alterar, pausar,
retomar e cancelar sem duplicatas.
• Implemente explicação contextual e ações compostas: montar cesta, buscar preços, sugerir
onde comprar, verificar entrega e recalcular ao mudar orçamento. Preserve contexto entre
respostas e apresente caminhos incompletos.
• Combine com o código do Opus por contratos de integração e testes. Gere respostas
adequadas ao WhatsApp, sem tabelas Markdown quebradas, ações com texto natural e
resultados legíveis; use transporte simulado nos testes.
Critérios de aceite
• “Acompanha o preço do café do meu estoque” resolve produto e condição; “para de
acompanhar esse café” afeta o mesmo registro.
• “Monta a lista e vê onde fica mais barato” reúne estoque e preços, não devolve só a lista de
estoque.
• “E o segundo?” mantém referência à última resposta; nenhum teste dispara mensagem real.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 13 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 13
T-0235 / R28
Interface completa da aba Casa
Entregar interface de uso diário, priorizando organização, rapidez, mobile e consistência
com os dados reais.
Implementação
• Revise as seis áreas do painel e as alterações R13/R17: entradas de navegação, estados
vazios, mensagens de erro, ações existentes e fluxos que dependem do balcão. Reaproveite
os componentes e identidade do projeto.
• Organize visão geral com o que falta, próximas entregas, oportunidades de economia,
vencimentos, orçamento e tarefas. Mostre apenas informação relevante, com detalhes
acessíveis por ação.
• Crie telas funcionais para estoque e lotes, lista e comparação, monitoramentos, mercados,
carrinhos/pedidos, orçamento, economia, equipamentos, tarefas e utilidades. Inclua busca,
filtros e paginação.
• Adicione formulários reais para editar recorrência, quantidade, lote, validade, preferências,
orçamento e manutenção. Confirme persistência por nova leitura do backend; atualize a tela
após operação.
• Resolva truncamentos, formatação de BRL, unidades, datas locais e atualização parcial sem
recarregar todo o painel. Trabalhe com carregamento, falha parcial, ausência, dados antigos
e estados de espera.
• Teste no viewport de iPhone e desktop. Verifique navegação, teclado, scroll, erros de console,
atualização pós-deploy e integração da central do assistente; faça testes DOM ou ponta a
ponta além de payload.
Critérios de aceite
• Fluxo completo de editar validade e recorrência é navegável, salva e aparece após
atualização.
• A lista com muitos produtos mantém busca e paginação; não esconde itens.
• Economia, preços, entregas e orçamento têm origem e estado de atualização visíveis.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 14 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 14
T-0235 / R29
Automação confiável e
desempenho
Fazer rotinas operarem continuamente em conjunto, com retomada, métricas e tratamento
de falhas, sem depender de intervenção a cada etapa.
Implementação
• Mapeie agendadores, coletores, filas, watchdogs e tarefas de proatividade existentes.
Reutilize um modelo comum de execução e configure periodicidade por fonte e necessidade.
• Implemente deduplicação e trava de reentrância por tarefa/entidade, retomada após falha ou
reinício, timeout por etapa, backoff, identificação de tarefas presas e sinalização de execução
parcial.
• Use execução em paralelo para fontes independentes e lotes para operações repetidas.
Cache por identidade, fonte e validade; permita atualização forçada. Evite chamadas
duplicadas e recarregamento desnecessário.
• Defina eventos estruturados para ruptura prevista, oferta abaixo de referência, pedido
alterado, atraso, validade, garantia, manutenção e orçamento. Ligue cada evento às rotinas
de monitoramento, histórico e painel.
• Desenvolva composição de avisos, agrupamento por assunto, prioridade, pausa/retomada e
digest. Durante desenvolvimento/homologação use outbox simulado ou coletor local; nunca
envie mensagens reais a pessoas.
• Meça duração, falhas por fonte, tentativas, última execução, fila, percentual de sucesso e
volume de eventos. Compare antes/depois e torne rastreável a causa da lentidão.
Critérios de aceite
• Falha em uma loja não bloqueia coleta das demais; próxima execução retoma o trabalho.
• Reinício durante rotina não duplica evento, pedido ou alteração de estoque.
• Testes verificam outbox sem envio real e demonstram menor latência ou menor repetição de
chamadas.
Ao concluir: commit, testes da rodada, fila de publicação e avanço imediato à próxima
rodada.
--- PAGINA 15 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 15
T-0235 / R30
Consolidação e homologação final
Encerrar a fase apenas após verificar o funcionamento integrado e registrar o que ainda
necessita de evolução.
Implementação
• Faça auditoria do diff desde a R17, compare com a implementação no S20 e identifique
funcionalidades incompletas, código morto, duplicações, integrações desconectadas e
regressões. Corrija causas, não só mensagens.
• Monte matriz de testes com caso, entradas, fonte, resultado esperado, observado, evidência,
estado e pendência. Cubra cenário positivo, erro, dados antigos, ausência de dado, reinício e
repetição.
• Execute testes unitários, integração, cenários comportamentais, visão mobile e regressão
integral. Use fixtures ou ambiente simulado para compra final e envio de mensagens;
consultas e evidências reais quando disponíveis.
• Valide contratos do assistente e Casa, comparação das três lojas online e mercados locais,
preços em BRL, estoque por lotes, economia, lista, pedidos, recorrência, previsão,
equipamentos e painel.
• Revise implantação, migrações, publicação, serviços, logs e documentação. Confirme commit
de cada rodada, estado na fila, resultado de instalação e evidência de funcionamento,
distinguindo Git de produção.
• Produza resumo final com mudanças por rodada, testes executados, resultados, módulos
homologados, pontos não homologados e passos objetivos para resolvê-los. Se encontrar
lacunas, continue em R31, R32 e seguintes.
Critérios de aceite
• Todos os 13 marcos têm commit e evidência rastreável; pendências reais são explicitadas,
não marcadas como 100%.
• Testes principais validam comportamento, persistência, integração e interface, não apenas
existência de função.
• Nenhuma compra real e nenhuma mensagem real são produzidas durante a execução do
roteiro.
--- PAGINA 16 ---
MiMo  /  Casa  /  Plano de evolução R18–R30 16
T-0235 / ENCERRAMENTO
Checklist de entrega
Use como definição de pronto e roteiro de retomada. Não trate funcionalidades ainda
pendentes como homologadas.
• Casa: estoque físico versus em trânsito, lotes, validade, previsão, reposição, lista inteligente,
recorrência e histórico.
• Compras: Amazon, Mercado Livre e Shopee; Brasil Atacadista, Fort e Catarinão; comparação
por equivalência, custo unitário, cesta total, frete, ofertas e disponibilidade.
• Pós-compra: carrinhos, pedidos, entregas, deduplicação, rastreamento, recebimento parcial,
devoluções e atualização de estoque.
• Finanças domésticas: orçamento, economia real, gastos, custos de equipamentos e projeções
com fonte e período explícitos.
• Gestão doméstica: garantias, manutenção, tarefas, utilidades, consumo, alertas e histórico.
• Assistente: ferramentas da Casa integradas ao balcão, continuidade de conversa,
acompanhamento único, linguagem natural, resultados completos e acionáveis.
• Painel: experiência mobile, ações persistentes, navegação, filtros, indicadores de atualização
e visualização de falhas.
• Operação: agendamento, recuperação, observabilidade, testes comportamentais, integração,
implantação e documentação.
Modelo de relatório final
Rodada e título | commit | situação na fila | situação no S20
Implementado: comportamentos efetivamente novos ou corrigidos.
Evidências: testes, fonte de dados, saídas de exemplo e verificação de interface.
Pendências: causa, módulo, próxima ação e prioridade.
Próxima rodada: objetivo e execução já iniciada, se ainda houver trabalho.
Instrução final
Comece imediatamente pela R18 a partir do estado atual. Não pare porque terminou um
commit, porque uma fonte está indisponível ou porque um teste exige ajustes. Resolva o que
for possível, avance com as tarefas restantes e retorne aos problemas. Após R30, se a auditoria
indicar novas lacunas, prossiga com R31 e seguintes até que as funcionalidades estejam
efetivamente implementadas.
Mantenha os dois limites operacionais definidos no início: não realizar compras em contas reais
e não enviar mensagens reais a ninguém.
