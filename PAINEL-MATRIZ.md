# Matriz de dados do painel

Gerada por `node painel-matriz.js --md` a partir de `painel-matriz.js`. O teste `painel: matriz de dados` falha se um campo novo de `/api/dados`, um endpoint ou uma tela deixar de constar aqui.

| Fonte | Campo | Endpoint | Tela | Exposição | Observação |
| --- | --- | --- | --- | --- | --- |
| Pendências do robô (painel-casa.hoje) | `hoje` | `/api/dados` | `hoje/pendencias` | completa |  |
| Agenda e lembretes (compromissos.js) | `compromissos` | `/api/dados` | `hoje/agenda` | resumo | próximos 8 dias; a agenda completa vem de /api/agenda |
| Agenda e lembretes (compromissos.js) | `agenda (lista, semana, mês)` | `/api/agenda` | `hoje/agenda` | completa |  |
| Bem-estar (bemestar-meta.js) | `meta de calorias (peso, altura, idade)` | `/api/bemestar` | `casa/bem-estar` | completa | só grava; peso, altura e idade ficam no estado e nunca vão para o log |
| Fila do WhatsApp e pendências | `tarefas` | `/api/dados` | `hoje/tarefas` | completa |  |
| Autorizações do WhatsApp e revisões de compra | `autorizacoes` | `/api/dados` | `robo/autorizacoes` | completa |  |
| Atendimentos (conversas.js) | `conversas` | `/api/dados` | `hoje/conversas` | resumo | metadados; o texto das conversas não é exposto |
| Documentos autorizados (documentos.js) | `documentos` | `/api/dados` | `hoje/documentos` | resumo | só metadados e itens autorizados; o cofre fica fora |
| Documentos autorizados (documentos.js) | `relatório em PDF/CSV` | `/api/documentos/relatorio` | `hoje/documentos` | resumo | só relatórios que o catálogo autoriza |
| Gastos anotados e do banco (estado.extras.gastos) | `resumo` | `/api/dados` | `dinheiro/resumo` | completa |  |
| Totais únicos do painel (totais-painel.js) | `totais` | `/api/dados` | — | nenhuma | ainda sem tela: Hoje, Dinheiro e Casa passam a ler este mesmo cálculo nas etapas f11-2 a f11-4 |
| Gastos anotados e do banco (estado.extras.gastos) | `meses` | `/api/dados` | `dinheiro/gastos` | completa |  |
| Gastos anotados e do banco (estado.extras.gastos) | `porCategoria` | `/api/dados` | `dinheiro/gastos` | completa |  |
| Gastos anotados e do banco (estado.extras.gastos) | `combustivel` | `/api/dados` | `dinheiro/gastos` | completa |  |
| Gastos anotados e do banco (estado.extras.gastos) | `gastos (filtros, páginas)` | `/api/dados?area=gastos` | `dinheiro/gastos` | completa |  |
| Gastos anotados e do banco (estado.extras.gastos) | `gasto por id` | `/api/gastos/` | `dinheiro/gastos` | completa |  |
| Extrato Pluggy + cartões + gastos (financeiro-consolidado.js) | `extrato consolidado em centavos` | `/api/financeiro` | `dinheiro/extrato` | completa |  |
| Extrato e saldos Pluggy (financas.js) | `banco` | `/api/dados` | `dinheiro/banco` | completa |  |
| Contas a pagar e receber (contas.js) | `dia.contas` | `/api/dados` | `dinheiro/contas` | completa |  |
| Cartões e faturas (cartoes.js, faturas.js) | `dia.contas.cartoes` | `/api/dados` | `dinheiro/cartoes` | completa |  |
| Previsão do mês (contas.js) | `dia.projecao` | `/api/dados` | `dinheiro/projecao` | completa |  |
| Saldo livre depois dos compromissos (contas.js) | `dia.livre` | `/api/dados` | `dinheiro/resumo` | completa |  |
| Classificação de gastos pendentes | `dia.aExplicar` | `/api/dados` | `dinheiro/gastos` | completa |  |
| Categorias de gasto | `dia.categorias` | `/api/dados` | `dinheiro/gastos` | completa |  |
| Estoque da casa (extras.js) | `dia.estoque` | `/api/dados` | `casa/estoque` | completa |  |
| Preços online e vigias (mercado.js, extras.js) | `dia.precos` | `/api/dados` | `casa/precos` | completa |  |
| Ofertas locais (ofertas.js) | `dia.ofertasLocais` | `/api/dados` | `casa/ofertas` | completa |  |
| Contas da casa por empresa (contas-busca.js) | `dia.contasCasa` | `/api/dados` | `casa/faturas` | completa |  |
| Compras já feitas (estado.mercadoProd.compras) | `maisCompra` | `/api/dados` | `casa/compras` | completa |  |
| Bem-estar do dia (bemestar.js) | `bemEstar` | `/api/dados` | `casa/bem-estar` | resumo | água, refeições de hoje, últimos 14 dias e a meta de calorias |
| Carrinho, pedidos e entregas (compras.js) | `compras e pedidos` | `/api/compras` | `casa/carrinho` | completa |  |
| Carrinho, pedidos e entregas (compras.js) | `encomendas` | `/api/dados` | `casa/encomendas` | completa |  |
| Mercado Livre (compras-mercado-livre.js) | `conexão, oferta, frete e pedido da loja` | `/api/compras/conexao` | `robo/integracoes` | resumo | sem os tokens |
| Gmail autorizado (compras-gmail.js) | `compras externas sugeridas` | `/api/compras/gmail` | `casa/carrinho` | resumo | só cabeçalhos autenticados |
| Robô aspirador (robo-aspirador.js) | `cômodos, plano em andamento e planta` | `/api/aspirador` | `aspirador` | resumo | sem chave, IP ou id do robô |
| Robô aspirador (robo-aspirador.js) | `estado lido no robô (bateria, estado, erro, ajustes)` | `/api/aspirador/estado` | `aspirador` | resumo | sem chave, IP ou id do robô |
| Melhorias (melhorias.js) | `melhorias` | `/api/dados` | `arvore/geral` | resumo | lista "Mudanças, uma a uma" em Publicações; a aba Pedidos saiu do painel em 20/12/2026 |
| Fila de publicação e edições do Chat | `acompanhamento` | `/api/dados` | `arvore/geral` | completa |  |
| Fila de publicação e edições do Chat | `publicações ao vivo` | `/api/publicacoes` | `arvore/geral` | completa |  |
| Chat com as IAs (chats.js) | `histórico do chat` | — | — | nenhuma | a aba Conversa saiu do painel a pedido do dono em 20/12/2026 |
| Estado em disco (estado-disco.js) | `estadoDisco` | `/api/dados` | `robo/diagnostico` | completa |  |
| Agendador (agendador.js) | `rotinas` | `/api/dados` | `robo/diagnostico` | completa |  |
| Vigia das fontes (vigia-fontes.js) | `vigiaFontes` | `/api/dados` | `robo/fontes` | completa | resumo em Hoje e detalhes em Robô › Conexão |
| Checagem diária de coerência (coerencia.js) | `coerencia` | `/api/dados` | `robo/fontes` | completa | resumo em Hoje e detalhes em Robô › Conexão |
| Integrações (Google, Pluggy, Mercado Livre) | `integracoes` | `/api/dados` | `robo/integracoes` | resumo | capacidade e estado, nunca credenciais |
| Auditoria do painel (auditoria-painel.js) | `auditoria` | `/api/dados` | `robo/auditoria` | completa |  |
| Diagnóstico do sistema (diagnostico-sistema.js) | `diagnostico` | `/api/dados` | `robo/diagnostico` | completa |  |
| Servidor (os, estação do WhatsApp) | `servidor` | `/api/dados` | `robo/diagnostico` | completa |  |
| Aparelho: CPU, bateria, memória (/api/aparelho) | `medidas do aparelho` | `/api/aparelho` | `robo/diagnostico` | completa |  |
| Avisos e preferências (opcoes.js, avisos.js) | `avisos` | `/api/dados` | `robo/preferencias` | completa |  |
| Avisos e preferências (opcoes.js, avisos.js) | `numeroAvisos` | `/api/dados` | `robo/preferencias` | completa |  |
| Avisos e preferências (opcoes.js, avisos.js) | `opcoes` | `/api/dados` | `robo/preferencias` | completa |  |
| Entrega no WhatsApp (caixa-avisos.js) | `entregaAvisos` | `/api/dados` | `robo/notificacoes` | completa |  |
| Métricas do WhatsApp (painel-trabalho.js) | `metricasWhatsApp` | `/api/dados` | `robo/desempenho` | completa |  |
| Status das IAs (status-ia.js) | `ias` | `/api/dados` | `robo/desempenho` | completa |  |
| Processos e agentes (agentes.js) | `agentes` | `/api/dados` | `robo/desempenho` | completa |  |
| Memória cifrada (memoria-preferencias.js) | `memória` | `/api/memoria` | `robo/memoria` | resumo | conteúdo só depois de reautenticar |
| Busca global | `busca em todas as áreas` | `/api/busca` | `busca` | completa |  |
| Cofre (cofre.js) | `senhas, CPF, documentos pessoais` | — | — | nenhuma | segredo: nunca no painel nem no contexto das IAs |
| Conversas do WhatsApp | `corpo das mensagens` | — | — | nenhuma | privacidade: o painel mostra só metadados operacionais |
| Credenciais (segredos.json, tokens, .env) | `tokens e chaves` | — | — | nenhuma | segredo: o painel só mostra se está configurado |
