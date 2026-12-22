'use strict';
// Matriz Fonte → Campo → Endpoint → Tela do painel (P1/M02).
// É a lista oficial do que o painel lê e onde mostra. teste-p1.js confere três coisas, para ela não envelhecer:
//   1. todo campo que /api/dados devolve está aqui;
//   2. todo endpoint citado existe em painel.js;
//   3. toda tela citada existe no menu do painel (DESTINOS de painel-web/app.js).
// `node painel-matriz.js --md` escreve PAINEL-MATRIZ.md a partir daqui.
//
// exposicao: 'completa' (todo o campo aparece), 'resumo' (só parte: o texto diz qual), 'nenhuma' (de propósito, com o motivo).
const M = (fonte, campo, endpoint, tela, exposicao = 'completa', nota = '') => ({ fonte, campo, endpoint, tela, exposicao, nota });
const D = '/api/dados';

const MATRIZ = [
  // Início
  M('Pendências do robô (painel-casa.hoje)', 'hoje', D, 'hoje/pendencias'),
  M('Agenda e lembretes (compromissos.js)', 'compromissos', D, 'hoje/agenda', 'resumo', 'próximos 8 dias; a agenda completa vem de /api/agenda'),
  M('Agenda e lembretes (compromissos.js)', 'agenda (lista, semana, mês)', '/api/agenda', 'hoje/agenda'),
  M('Bem-estar (bemestar-meta.js)', 'meta de calorias (peso, altura, idade)', '/api/bemestar', 'casa/bem-estar', 'completa', 'só grava; peso, altura e idade ficam no estado e nunca vão para o log'),
  M('Fila do WhatsApp e pendências', 'tarefas', D, 'hoje/tarefas'),
  M('Autorizações do WhatsApp e revisões de compra', 'autorizacoes', D, 'robo/autorizacoes'),
  M('Atendimentos (conversas.js)', 'conversas', D, 'hoje/conversas', 'resumo', 'metadados; o texto das conversas não é exposto'),
  M('Documentos autorizados (documentos.js)', 'documentos', D, 'hoje/documentos', 'resumo', 'só metadados e itens autorizados; o cofre fica fora'),
  M('Documentos autorizados (documentos.js)', 'relatório em PDF/CSV', '/api/documentos/relatorio', 'hoje/documentos', 'resumo', 'só relatórios que o catálogo autoriza'),
  // Dinheiro
  M('Gastos anotados e do banco (estado.extras.gastos)', 'resumo', D, 'dinheiro/resumo'),
  M('Totais únicos do painel (totais-painel.js)', 'totais', D, '', 'nenhuma', 'ainda sem tela: Hoje, Dinheiro e Casa passam a ler este mesmo cálculo nas etapas f11-2 a f11-4'),
  M('Gastos anotados e do banco (estado.extras.gastos)', 'meses', D, 'dinheiro/gastos'),
  M('Gastos anotados e do banco (estado.extras.gastos)', 'porCategoria', D, 'dinheiro/gastos'),
  M('Gastos anotados e do banco (estado.extras.gastos)', 'combustivel', D, 'dinheiro/gastos'),
  M('Gastos anotados e do banco (estado.extras.gastos)', 'gastos (filtros, páginas)', '/api/dados?area=gastos', 'dinheiro/gastos'),
  M('Gastos anotados e do banco (estado.extras.gastos)', 'gasto por id', '/api/gastos/', 'dinheiro/gastos'),
  M('Extrato Pluggy + cartões + gastos (financeiro-consolidado.js)', 'extrato consolidado em centavos', '/api/financeiro', 'dinheiro/extrato'),
  M('Extrato e saldos Pluggy (financas.js)', 'banco', D, 'dinheiro/banco'),
  M('Contas a pagar e receber (contas.js)', 'dia.contas', D, 'dinheiro/contas'),
  M('Cartões e faturas (cartoes.js, faturas.js)', 'dia.contas.cartoes', D, 'dinheiro/cartoes'),
  M('Previsão do mês (contas.js)', 'dia.projecao', D, 'dinheiro/projecao'),
  M('Saldo livre depois dos compromissos (contas.js)', 'dia.livre', D, 'dinheiro/resumo'),
  M('Classificação de gastos pendentes', 'dia.aExplicar', D, 'dinheiro/gastos'),
  M('Categorias de gasto', 'dia.categorias', D, 'dinheiro/gastos'),
  // Casa e compras
  M('Estoque da casa (extras.js)', 'dia.estoque', D, 'casa/estoque'),
  M('Preços online e vigias (mercado.js, extras.js)', 'dia.precos', D, 'casa/precos'),
  M('Ofertas locais (ofertas.js)', 'dia.ofertasLocais', D, 'casa/ofertas'),
  M('Contas da casa por empresa (contas-busca.js)', 'dia.contasCasa', D, 'casa/faturas'),
  M('Compras já feitas (estado.mercadoProd.compras)', 'maisCompra', D, 'casa/compras'),
  M('Bem-estar do dia (bemestar.js)', 'bemEstar', D, 'casa/bem-estar', 'resumo', 'água, refeições de hoje, últimos 14 dias e a meta de calorias'),
  M('Carrinho, pedidos e entregas (compras.js)', 'compras e pedidos', '/api/compras', 'casa/carrinho'),
  M('Carrinho, pedidos e entregas (compras.js)', 'encomendas', D, 'casa/encomendas'),
  M('Mercado Livre (compras-mercado-livre.js)', 'conexão, oferta, frete e pedido da loja', '/api/compras/conexao', 'robo/integracoes', 'resumo', 'sem os tokens'),
  M('Gmail autorizado (compras-gmail.js)', 'compras externas sugeridas', '/api/compras/gmail', 'casa/carrinho', 'resumo', 'só cabeçalhos autenticados'),
  // Aspirador
  M('Robô aspirador (robo-aspirador.js)', 'cômodos, plano em andamento e planta', '/api/aspirador', 'aspirador', 'resumo', 'sem chave, IP ou id do robô'),
  M('Robô aspirador (robo-aspirador.js)', 'estado lido no robô (bateria, estado, erro, ajustes)', '/api/aspirador/estado', 'aspirador', 'resumo', 'sem chave, IP ou id do robô'),
  // Desenvolvimento
  M('Melhorias (melhorias.js)', 'melhorias', D, 'arvore/geral', 'resumo', 'lista "Mudanças, uma a uma" em Publicações; a aba Pedidos saiu do painel em 20/12/2026'),
  M('Fila de publicação e edições do Chat', 'acompanhamento', D, 'arvore/geral'),
  M('Fila de publicação e edições do Chat', 'publicações ao vivo', '/api/publicacoes', 'arvore/geral'),
  // Conversas com as IAs
  M('Chat com as IAs (chats.js)', 'histórico do chat', '', '', 'nenhuma', 'a aba Conversa saiu do painel a pedido do dono em 20/12/2026'),
  // Sistema
  M('Estado em disco (estado-disco.js)', 'estadoDisco', D, 'robo/diagnostico'),
  M('Agendador (agendador.js)', 'rotinas', D, 'robo/diagnostico'),
  M('Vigia das fontes (vigia-fontes.js)', 'vigiaFontes', D, 'robo/fontes', 'completa', 'resumo em Hoje e detalhes em Robô › Conexão'),
  M('Checagem diária de coerência (coerencia.js)', 'coerencia', D, 'robo/fontes', 'completa', 'resumo em Hoje e detalhes em Robô › Conexão'),
  M('Integrações (Google, Pluggy, Mercado Livre)', 'integracoes', D, 'robo/integracoes', 'resumo', 'capacidade e estado, nunca credenciais'),
  M('Auditoria do painel (auditoria-painel.js)', 'auditoria', D, 'robo/auditoria'),
  M('Diagnóstico do sistema (diagnostico-sistema.js)', 'diagnostico', D, 'robo/diagnostico'),
  M('Servidor (os, estação do WhatsApp)', 'servidor', D, 'robo/diagnostico'),
  M('Aparelho: CPU, bateria, memória (/api/aparelho)', 'medidas do aparelho', '/api/aparelho', 'robo/diagnostico'),
  M('Avisos e preferências (opcoes.js, avisos.js)', 'avisos', D, 'robo/preferencias'),
  M('Avisos e preferências (opcoes.js, avisos.js)', 'numeroAvisos', D, 'robo/preferencias'),
  M('Avisos e preferências (opcoes.js, avisos.js)', 'opcoes', D, 'robo/preferencias'),
  M('Entrega no WhatsApp (caixa-avisos.js)', 'entregaAvisos', D, 'robo/notificacoes'),
  M('Métricas do WhatsApp (painel-trabalho.js)', 'metricasWhatsApp', D, 'robo/desempenho'),
  M('Status das IAs (status-ia.js)', 'ias', D, 'robo/desempenho'),
  M('Processos e agentes (agentes.js)', 'agentes', D, 'robo/desempenho'),
  M('Memória cifrada (memoria-preferencias.js)', 'memória', '/api/memoria', 'robo/memoria', 'resumo', 'conteúdo só depois de reautenticar'),
  M('Busca global', 'busca em todas as áreas', '/api/busca', 'busca'),
  // O que fica de fora de propósito
  M('Cofre (cofre.js)', 'senhas, CPF, documentos pessoais', '', '', 'nenhuma', 'segredo: nunca no painel nem no contexto das IAs'),
  M('Conversas do WhatsApp', 'corpo das mensagens', '', '', 'nenhuma', 'privacidade: o painel mostra só metadados operacionais'),
  M('Credenciais (segredos.json, tokens, .env)', 'tokens e chaves', '', '', 'nenhuma', 'segredo: o painel só mostra se está configurado'),
];

function markdown() {
  const linhas = ['# Matriz de dados do painel', '',
    'Gerada por `node painel-matriz.js --md` a partir de `painel-matriz.js`. O teste `painel: matriz de dados` falha se um campo novo de `/api/dados`, um endpoint ou uma tela deixar de constar aqui.', '',
    '| Fonte | Campo | Endpoint | Tela | Exposição | Observação |', '| --- | --- | --- | --- | --- | --- |'];
  for (const m of MATRIZ) linhas.push(`| ${m.fonte} | \`${m.campo}\` | ${m.endpoint ? '`' + m.endpoint + '`' : '—'} | ${m.tela ? '`' + m.tela + '`' : '—'} | ${m.exposicao} | ${m.nota || ''} |`);
  return linhas.join('\n') + '\n';
}

module.exports = { MATRIZ, markdown };

if (require.main === module) {
  if (process.argv.includes('--md')) require('fs').writeFileSync(require('path').join(__dirname, 'PAINEL-MATRIZ.md'), markdown());
  else process.stdout.write(markdown());
}
