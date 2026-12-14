# Evolução da Ponte v4

Base no GitHub em `f20e8b6`. Os commits desse ponto já incluem alterações de jornadas, menu, contexto, fila e entrega do WhatsApp, além das telas Hoje, Casa, Finanças, Documentos, Tarefas, Notificações e Desenvolvimento. Este lote parte dessas mudanças.

## Estado, segurança e ingestão

- M04: limite global e por origem no login, verificação scrypt assíncrona com concorrência limitada, revogação ao mudar a senha e proteção CSRF na saída.
- M05: validação compatível com o estado anterior, cópia da última versão válida e gravação sincronizada. Estado ilegível abre o diagnóstico local em modo degradado e suspende as integrações. Se a gravação falhar em execução, Diagnóstico mostra a causa e o painel, o balcão de avisos e novas execuções do agendador pausam alterações. Se o arquivo já mudou e a sincronização falhou, a gravação aguarda verificação.
- M14: novas gravações de credenciais exigem `PONTE_SENHA`. A migração dos arquivos existentes continua explícita por `node cripto.js proteger`.
- M22: o receptor confirma somente após gravar o evento. Identificadores da Pluggy ou hashes de conteúdo deduplicam entradas. Consumidores usam `chaveIdempotencia` para deduplicar efeitos entre a execução e a gravação do resultado. Com o segredo configurado, eventos assinados de transações solicitam a leitura bancária persistida. O receptor escuta no loopback.

Com a ponte parada, `node estado-disco.js verificar` valida as duas versões de estado. `node estado-disco.js recuperar --ponte-parada` instala a última versão válida e guarda o arquivo anterior antes da troca.

A validação funcional e a operação no S20 ficam para a etapa seguinte, conforme solicitado.

## Experiência no WhatsApp e agenda

- W02/W03/W04: consultas locais nos dois números. `Quanto gastei hoje?`, `E ontem?`, `O que falta em casa?` e `Quanto posso gastar até o fim do mês?` usam os registros da Ponte. `Mais detalhes`, `página anterior` e `detalhe 2` consultam o resultado recente nesta conversa.
- W05/W07: páginas do menu avançam e voltam. Opções acionadas repetidamente e avisos de lembretes que já mudaram recebem feedback explícito. Um encaminhamento não confirma operações no número de avisos.
- M02/M06: a agenda em Hoje tem carregamento próprio. Lembretes podem ser criados, reagendados, concluídos ou cancelados no mesmo serviço usado pelo WhatsApp. Mensagens agendadas aparecem com opção de cancelar antes do envio ou encerrar o acompanhamento de um resultado desconhecido. Agendamentos antigos sem identidade do destinatário exigem nova confirmação. Outros tipos de compromisso aparecem para consulta. Cancelar o lembrete local mantém o evento existente no Google Agenda.

Para a validação posterior, usar os dois números com texto e áudio, alternar consultas entre canais e conferir criação, alteração e conclusão do mesmo lembrete no painel.

## Busca e caixa de notificações

- M17: busca com filtros por área, ordenação e páginas. Gastos, contas, agenda, melhorias, atendimentos, encomendas, pedidos e documentos abrem o registro selecionado. Produtos e histórico de notificações aplicam filtros à lista de origem.
- W07/M15: vínculo do LID com o número principal e o número de avisos. O painel separa a situação do transporte das ações locais de ler, adiar, resolver e arquivar. A busca e o histórico usam metadados operacionais, sem o corpo da mensagem.

## Resposta e processamento de mídia

- W06: consultas locais de texto do grupo Meu têm fila de resposta separada. No número de avisos, áudio, notas e fotos com legenda explícita geram pedidos consultáveis pelo ID. O histórico persiste tipo, situação e chave de deduplicação, sem o conteúdo do pedido.
- W07/W08: respostas diretas e anexos revalidam o destinatário ao chegar à fila de envio. Rotinas de mídia verificam a identidade novamente antes de registrar dados.

## Atendimentos, gastos e carregamento do painel

- A lista de atendimentos mostra situação, prazo e origem. Pausar, retomar e encerrar usam o serviço do WhatsApp e recusam ações sobre um atendimento que mudou desde a leitura.
- Pendências de classificação bancária podem ser resolvidas no painel pela mesma operação usada no WhatsApp.
- Atualizações de gastos, documentos, tarefas, atendimentos, melhorias e notificações podem buscar só a seção ativa. O painel mantém uma leitura completa periódica para o cabeçalho e as demais áreas.

## Compras e carrinho

- Pesquisa assistida em Mercado Livre, Amazon Brasil, Shopee e Google Shopping. Cada fonte tem link de pesquisa próprio. O comparador exibe preços dos anúncios já acompanhados pela Ponte, com conferência e indicação de similares quando disponíveis. A página de preços guarda o histórico das leituras confirmadas por anúncio e variante.
- Carrinho persistente em Casa e no WhatsApp, com importação da lista de reposição, seleção de ofertas, quantidades e subtotais em centavos. Frete, taxas, descontos e totais de Pix, cartão à vista e parcelado podem ser registrados por loja. O carrinho compara cada forma somente quando o total dessa forma foi informado em todas as lojas. A revisão guarda esses valores. O total e o impacto no saldo aparecem quando todos os valores do carrinho estão preenchidos. O saldo disponível usa a estimativa das contas da Ponte.
- Depois de `comparar lojas café` ou de comparar pelo menu de avisos, use o código que acompanha o anúncio em `carrinho adicionar 1 oferta CÓDIGO` ou `carrinho item 1 oferta CÓDIGO`. O código vale na conversa de origem por dez minutos, até a próxima comparação ou até reiniciar a Ponte. `pagamentos do carrinho` consulta os totais já preenchidos no painel.

### Capacidades das lojas

| Plataforma | Pesquisa da Ponte | Compra |
| --- | --- | --- |
| Mercado Livre | Link oficial, anúncios acompanhados e consulta de preço e situação do anúncio por API quando configurada | Site do marketplace |
| Amazon Brasil | Link oficial e anúncios já acompanhados, quando encontrados | Site do marketplace |
| Shopee | Link oficial e anúncios já acompanhados, quando encontrados | Site do marketplace |
| Google Shopping | Pesquisa de produtos | Encaminha à loja vendedora |

As quatro pesquisas usam as páginas oficiais e o estoque de ofertas observado pela Ponte. A configuração de APIs de afiliados, conta, frete, pagamento e pedido depende de credenciais e homologação específicas. O aplicativo não trata acesso de vendedor como permissão de compra.

## Revisão de compras e pós-venda

- Uma revisão registra uma cópia do carrinho. A confirmação vale por dez minutos naquela sessão ou conversa e exige a mesma revisão de carrinho e oferta.
- O checkout assistido fornece links oficiais. O pagamento e a confirmação do marketplace ocorrem no site escolhido.
- O painel anota o número do pedido informado pelo dono, acompanha código dos Correios e registra recebimento, devolução ou reembolso declarados. A conciliação usa loja, data e valor do comprovante para localizar cobranças, notas e estornos. Quando o lançamento também informa o número exato do pedido e a referência é única, a rotina registra o vínculo. Sem referência exata, a decisão fica no painel. O registro da entrega pode somar ao estoque a quantidade recebida dos itens identificados.

## Rotinas, IA e backup

- M10/M21: banco e contas têm fila compartilhada e executam com o WhatsApp fora. Busca que depende de atendimento aguarda o canal. O painel exibe última e próxima execução.
- M11: o prazo da reserva inclui chamadas, continuações e espera entre tentativas. Chamadas de produção sinalizam saída incompleta. A telemetria coleta latência e tokens quando informados pelo provedor.
- M13: o backup de dados prepara e valida o arquivo antes da troca, inclui manifesto SHA-256 e permite validar a restauração num diretório isolado. A exportação GPG confere a cifra e aceita uma pasta externa selecionada. A sessão do WhatsApp pode ser verificada e preparada em uma pasta isolada. O comando `--verificar-copia-cifrada` verifica uma cópia recebida em outro dispositivo sem consultar o backup de origem.
- C18: verificação HTTP de páginas de ofertas aceita HTTPS público, fixa os endereços validados durante a conexão e verifica cada redirecionamento.

## Integrações e diagnóstico

- M12: Diagnóstico exibe CPU, temperatura da bateria quando disponível, interfaces e memória por processo. A amostragem é feita sem mudar a sessão ou reiniciar a estação.
- M14: Integrações reúne capacidades e estado das conexões. O Google usa uma autorização OAuth vinculada à tentativa e tem revogação por comando local.
- M16: o painel gera ID por ação e registra rota, horário, código HTTP e duração. Os pedidos do WhatsApp têm linha do tempo por ID com espera, execução, leituras, etapas de IA, tentativa de entrega, cancelamento e autorizações que geraram ou consumiram. O histórico fica acessível ao usuário autenticado, sem corpo de mensagens ou credenciais.

## Autorizações e memória

- M09: autorizações de exclusão no número de avisos persistem cifradas com PONTE_SENHA. A confirmação é consumida no disco antes da execução. O canal e a revisão do registro continuam vinculados.
- M08: preferências, contexto de projeto, decisões, histórico de tarefas e notas temporárias ficam cifrados por perfil e canal. Podem ser registrados como fato ou hipótese. Cada pedido recebe até três registros que correspondam às palavras de busca e ao projeto citado, dentro da validade.

## Ações de rotina e segurança

- M04: segundo fator TOTP opcional configurado por `PONTE_PAINEL_TOTP` no S20. A senha e o código usam o mesmo controle de tentativas. Um código aceito tem uso único enquanto o painel está em execução.
- M06: a Central de tarefas pode cancelar pedidos em fila e leituras que ainda aceitam interrupção. Tarefas da agenda, contas, atendimentos, encomendas e compras abrem seu registro de origem.
- M18: a preferência `gastos-parecidos` mostra em Hoje lançamentos bancários distintos com o mesmo valor, data, cartão e estabelecimento. Os atalhos abrem os lançamentos para conferência, sem dar baixa nem mudar a classificação.

## Conferência de compras externas

- C13: o painel pode consultar o Gmail já autorizado e sugerir compras externas a partir de cabeçalhos autenticados de marketplaces. Para registrar a compra, o usuário escolhe a sugestão. Números repetidos são deduplicados por loja. A operação não lê corpos ou anexos.
- C14/C17: a ponte acompanha estados declarados pelo usuário. Um pedido com data prevista informada continua em Hoje se o prazo vencer sem confirmação de recebimento. O rastreio usa link oficial dos Correios quando há código informado. A conferência de entrega, devolução e reembolso continua nas respectivas lojas.

## Operação adicionada nesta rodada

- No WhatsApp de origem, `pedido Wn` informa a situação, `cancelar pedido Wn` interrompe uma leitura ou transcrição ainda cancelável. `retomar pedido Wn` reabre a leitura pendente ou devolve a transcrição para o dono decidir se quer enviar o pedido novamente. A cópia cifrada expira após 24 horas. `PONTE_SENHA` habilita a guarda temporária.
- Saldo bancário, extrato, balanço, fluxo mensal e assinaturas podem ser acompanhados por ID no grupo Meu e no número de avisos. A retomada solicita uma nova leitura e usa o mesmo canal. O pedido guarda temporariamente apenas o tipo da consulta e sua origem, com criptografia.
- Arquivos do cofre, agendamentos externos e encerramentos solicitados ao agente usam confirmação vinculada ao canal e à operação. A central de autorizações mostra a situação das confirmações do WhatsApp, as revisões de compras e atalhos para publicações e auditoria. O painel pede reautenticação para retomar atendimento, liberar checkout, reiniciar e iniciar ou decidir uma publicação.
- A agenda exibe lista, semana e mês. Lembretes locais podem repetir por dia, semana, mês ou ano. O horário de silêncio pode ser definido com minutos em Hoje › Agenda ou pelo WhatsApp com `nao perturbe 22:30-07:00`. Os avisos selecionados aguardam o fim desse período. Com `PONTE_SENHA`, a fila de avisos comuns fica cifrada, mantém o destino original e sobrevive a reinícios. O painel confirma entrega pelo número de avisos quando recebe o recibo do WhatsApp.
- `PONTE_PLUGGY_WEBHOOK_SECRET` habilita a escuta local na porta 3996. Configure o token de rota de `webhook/token.txt` no encaminhamento. Integrações mostra o último evento recebido, o último encaminhamento e a fila sem exibir credenciais ou conteúdo. As consultas bancárias continuam dentro da janela de leitura configurada na Ponte. A assinatura é verificada sobre os bytes originais com tolerância de cinco minutos. Durante a rotação, `PONTE_PLUGGY_WEBHOOK_SECRET_PREVIOUS` aceita o segredo anterior. [Documentação da Pluggy](https://docs.pluggy.ai/en/docs/developer-tools/webhook-security#4-verify-the-signature)
- A ordem dos provedores e os limites diários de chamadas podem ser configurados pelas variáveis no `.env.exemplo`. Os limites incluem novas tentativas e continuações. Desempenho mostra a ordem de reserva, o consumo diário local, a latência e os tokens informados.
- Para consultar anúncios do Mercado Livre por API, o armazenamento de credenciais aceita `mercadoLivre.accessToken`. A opção aparece nos anúncios acompanhados cujo identificador de item esteja na URL. O painel consulta frete para uma unidade com o CEP informado a cada consulta, sem persistir o CEP. Com `PONTE_SENHA`, `mercadoLivre.clientId`, `clientSecret` e `refreshToken` habilitam renovação automática do token e guarda cifrada da credencial rotacionada. Se o resultado da troca ficar desconhecido, o painel indica a necessidade de reautorizar. O pós-venda do Mercado Livre aceita `mercadoLivre.consultarCompras: true`. O painel confere se o pedido pertence à conta compradora que autorizou o token e guarda apenas a situação do pedido, dos pagamentos e do envio quando a API os expõe. Depois da primeira leitura verificada, é possível ativar o acompanhamento por pedido. A rotina consulta novamente a partir de seis horas. Quando a loja informa a entrega, Hoje aponta para o pedido para confirmação do recebimento antes de atualizar o estoque. A compra, a solicitação de devolução e o reembolso continuam no site da loja.

- Em Robô › Integrações, a seção Mercado Livre permite configurar, testar, pausar e reativar a conexão. A edição exige transporte protegido, reautenticação e `PONTE_SENHA`. O painel mostra os estados da configuração sem devolver os valores dos tokens.
- O comparador de pagamentos usa valores informados pelo usuário na loja. A autorização e a revogação na conta de cada marketplace seguem os canais oficiais do provedor.

## Cobertura e pendências de validação

| Escopo | Entrega e dependências restantes |
| --- | --- |
| W01–W05 | Consultas e fluxos existentes reaproveitados, com continuidade local, menus paginados e atalhos. A matriz de aceitação no iPhone depende da validação nos dois números. |
| W06–W08, M09 e M23 | Fila de mídia, autorizações e guardas de destino. As confirmações de atendimentos e de publicações continuam nos respectivos serviços. |
| W09–W10 e M20 | Os dados de desempenho são coletados pelo produto. A suíte e as jornadas reais no S20 e no iPhone ficaram para a etapa de testes. |
| M01, M02, M03, M06, M15, M17 e M24 | Telas e ações ampliadas. A biblioteca mantém metadados autorizados e a proteção atual de documentos e relatórios privados. |
| M04, M05, M10–M14, M16, M18, M19, M21 e M22 | Login, estado, rotinas, ingestão e observabilidade modularizados. Instalação, integração e recuperação reais no S20 ainda precisam de validação. |
| M07 e C01–C18 | Comparação e checkout assistidos, carrinho e histórico manual ou sugerido pelo Gmail. Conciliação guiada de pagamentos, notas e estornos. APIs de compra e pós-venda e homologação de marketplaces dependem do acesso oferecido por cada plataforma. |
| M08 e M25 | Preferências cifradas por perfil para painel, número de avisos e grupo Meu. Recibos de entrega quando informados pelo WhatsApp. |

## Jornadas e conferência no dispositivo

| Jornada | Sugestão de entrada | Resultado esperado na validação |
| --- | --- | --- |
| Finanças | Quanto gastei hoje? E ontem? Quanto posso gastar até o fim do mês? | Períodos separados e disponibilidade estimada com fonte e data |
| Casa | O que falta em casa? Mais detalhes | Reposição do estoque registrado e navegação vinculada ao canal |
| Agenda | Me lembra amanhã de pagar a luz | Mesmo lembrete no WhatsApp e em Hoje › Agenda, com edição e conclusão |
| Atendimentos | Abrir Hoje › Atendimentos | Situação real e ações vinculadas à revisão que a tela exibiu |
| Documentos | Arquivo com legenda Resumir ou Nota | Leitura ou lançamento conforme a legenda. Reenvio aparece uma vez na biblioteca por conteúdo |
| Pesquisa | Pedir uma pesquisa e consultar o ID | Andamento verdadeiro e entrega no canal solicitado |
| Desenvolvimento | Abrir uma melhoria no Meu ou no painel | Acompanhamento da proposta e do estado de publicação pelos fluxos existentes |
| Compras | Comparar lojas café; abrir Casa › Carrinho | Comparar preços conhecidos, preparar a revisão e registrar a compra após concluir na loja |
| Continuidade | Alternar entre os dois números e consultar ou cancelar um pedido | Contextos isolados, cancelamento enquanto na fila e resultado informado na conversa de origem |

A biblioteca passou a reconhecer documentos idênticos por SHA-256. O catálogo anterior continua legível. O hash e o conteúdo da leitura ficam fora das respostas da biblioteca.
