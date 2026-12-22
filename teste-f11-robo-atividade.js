'use strict';
// Robô › Atividade, Estado e Ajustes: a mesma grade em todas as linhas, nome de cada ação e nada repetido. Só dados fictícios.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { carregarApp, texto, doTipo, comClasse, clicar } = require('./painel-dom-fixture');
const { criarAuditoria } = require('./auditoria-painel');
const { ROTAS, codigoDaAcao, legenda } = require('./auditoria-nomes');
const agora = Date.parse('2026-12-21T18:08:00-03:00'), MIN = 60000;
const css = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');

function atividade(t, d, { filtro } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  const app = carregarApp('#robo/atividade');
  app.ctx.dadosTeste = { tarefas: [], auditoria: [], autorizacoes: [], melhorias: [], acompanhamento: { itens: [] }, entregaAvisos: { historico: [] }, ...d };
  app.definir('D = dadosTeste');
  if (filtro) app.rascunhos.set('atividade-filtro', filtro);
  const tela = app.ctx.desenharRoboAtividade(app.ctx.dadosTeste);
  return { app, tela, tempo: comClasse(tela, 'robo-linha-tempo')[0] };
}
const registro = (min, rota, acao, resultado = 200) => { const i = { id: 'r' + min, rota, em: agora - min * MIN, resultado, ...(acao ? { acao } : {}) }; return { ...i, ...legenda(i) }; };
const nomeDe = (l) => comClasse(l, 'name')[0].textContent, apoioDe = (l) => comClasse(l, 'meta')[0]?.textContent || '';
const pedir = (a, url, corpo, codigo = 200) => {
  const req = { method: 'POST', url }, res = Object.assign(new EventEmitter(), { statusCode: codigo, writableFinished: true, setHeader() {} });
  a.observar(req, res); a.anotar(req, corpo); res.emit('finish');
};

test('registro do painel: guarda só o código da ação, de uma lista fixa, e devolve o nome pronto', () => {
  const estado = {}, a = criarAuditoria({ estado, salvarEstado() {} });
  pedir(a, '/api/acao', { acao: 'pagar', id: 7, nome: 'Fulano Fictício', valor: 123.45 });
  pedir(a, '/api/aspirador', { acao: 'plano', confirmado: true, itens: [{ comodo: 'Sala secreta', passadas: 2 }] });
  pedir(a, '/api/acao', { acao: 'assistenteConfig', campo: 'tetoCustoDiaUsd', valor: '987' });
  pedir(a, '/api/acao', { acao: 'inventada <b>xyz</b>' });
  pedir(a, '/api/acao', { acao: 'constructor' });
  pedir(a, '/api/senha', { atual: 'senha-antiga-1', nova: 'senha-nova-1', acao: 'salvar' });
  pedir(a, '/api/login', { senha: 'senha-antiga-1' });
  assert.deepEqual(estado.auditoriaPainel.map((i) => i.acao), ['pagar', 'plano', 'assistenteConfig:tetoCustoDiaUsd', undefined, undefined, undefined, undefined]);
  // id aleatório e relógio ficam de fora: às vezes trazem "123" ou "987" por acaso
  assert.doesNotMatch(JSON.stringify(estado, (k, v) => (k === 'id' || k === 'em' ? undefined : v)), /Fulano|123|secreta|987|inventada|constructor|senha-/);
  assert.deepEqual(a.listar().map((i) => i.nome).reverse(), ['Conta marcada como paga', 'Aspirador: plano iniciado', 'Teto de gasto com IA alterado', 'Ação no painel', 'Ação no painel', 'Troca de senha', 'Entrada no painel']);
});
test('registro do painel: corpo estranho não derruba o pedido', () => {
  for (const c of [null, undefined, 'x', 3, [], { acao: { toString() { throw new Error('x'); } } }, { acao: ['pagar'] }]) assert.equal(codigoDaAcao('/api/acao', c), null);
  assert.equal(codigoDaAcao('/api/toString', { acao: 'pagar' }), null);
});
test('registro do painel: toda ação que Casa e Dinheiro aceitam tem nome', () => {
  const fonte = fs.readFileSync(path.join(__dirname, 'painel-casa.js'), 'utf8'), nomes = ROTAS['/api/acao'].acoes;
  const acoes = [...new Set([...fonte.slice(fonte.indexOf('switch (c.acao)')).matchAll(/case '(\w+)'/g)].map((m) => m[1]))].filter((k) => k !== 'assistenteConfig');
  assert.ok(acoes.length > 50);
  assert.deepEqual(acoes.filter((k) => !nomes[k]), []);
});
test('Atividade: ação mostra o que foi feito e o apoio nunca repete o título', (t) => {
  const { tempo } = atividade(t, { auditoria: [registro(5, '/api/aspirador', 'plano'), registro(40, '/api/acao', 'pagar'), registro(80, '/api/acao'), registro(120, '/api/agenda'), registro(160, '/api/login', null, 401)] });
  const linhas = comClasse(tempo, 'row');
  assert.deepEqual(linhas.map(nomeDe), ['Aspirador: plano iniciado', 'Conta marcada como paga', 'Ação no painel', 'Ação na agenda', 'Tentativa: entrada no painel']);
  for (const l of linhas) assert.ok(apoioDe(l) && !apoioDe(l).includes(nomeDe(l)), nomeDe(l));
  assert.match(apoioDe(linhas[2]), /o registro não guardou qual foi/);
  assert.match(texto(linhas[4]), /senha recusada.*Não feito/s);
});
test('Atividade: ações próximas viram um grupo com uma seta, a mesma grade e cada ação com seu nome dentro', (t) => {
  const { tempo } = atividade(t, { auditoria: [registro(12, '/api/acao', 'pagar'), registro(10, '/api/acao', 'estoque'), registro(8, '/api/acao', 'novaConta', 400), registro(60, '/api/sair')] });
  const grupo = comClasse(tempo, 'robo-grupo')[0], cabeca = doTipo(grupo, 'summary')[0];
  assert.match(nomeDe(cabeca), /^3 ações no painel entre 17:56 e 18:00$/);
  assert.equal(apoioDe(cabeca), 'Estoque atualizado, Conta marcada como paga');
  assert.match(texto(cabeca), /1 não feita/);
  assert.equal(comClasse(cabeca, 'more').length, 1);
  assert.deepEqual(cabeca.children.map((n) => n.className.split(' ')[0]), ['time', 'ic', 'l', 'chip', 'more']);
  assert.deepEqual(comClasse(comClasse(grupo, 'robo-lista'), 'row').map(nomeDe), ['Tentativa: conta criada', 'Estoque atualizado', 'Conta marcada como paga']);
});
test('Atividade: ações de dias diferentes não se juntam', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  const meiaNoite = new Date(agora); meiaNoite.setHours(0, 0, 0, 0);
  const min = (agora - meiaNoite.getTime()) / MIN;
  t.mock.timers.reset();
  const { tempo } = atividade(t, { auditoria: [registro(min + 2, '/api/acao', 'pagar'), registro(min - 2, '/api/acao', 'pagar')] });
  assert.equal(comClasse(tempo, 'robo-grupo').length, 0);
  assert.equal(comClasse(tempo, 'daylab').length, 2);
});
test('Atividade: pedidos da mesma versão ficam juntos; sem versão no registro ninguém é ligado', (t) => {
  const pub = (id, titulo, versao, levou = []) => ({ id, titulo, versao, levou, quem: 'claude', situacao: 'publicada', em: agora - MIN });
  const itens = [pub('a', 'Lista de compras', 'v1'), pub('b', 'Lista, agenda e avisos', 'v1', ['1 a', '2 b', '3 c']), pub('c', 'Outra mudança', 'v2'), pub('d', 'Sem versão um', null), pub('e', 'Sem versão dois', null)];
  const { app, tempo } = atividade(t, { acompanhamento: { itens } });
  const grupos = comClasse(tempo, 'robo-grupo');
  assert.equal(grupos.length, 1);
  assert.equal(nomeDe(grupos[0]), 'Lista, agenda e avisos');
  assert.equal(apoioDe(grupos[0]), 'Publicação · 3 mudanças · 2 pedidos entraram juntos');
  const dentro = comClasse(comClasse(grupos[0], 'robo-lista'), 'row');
  assert.deepEqual(dentro.map(nomeDe), ['Lista, agenda e avisos', 'Lista de compras']);
  clicar(doTipo(dentro[1], 'button')[0]);
  assert.match(texto(app.definir('janelaRobo.no')), /Detalhes técnicos/);
  assert.equal(tempo.children.filter((n) => !n.classList.contains('daylab')).length, 4);
  assert.doesNotMatch(texto(comClasse(tempo, 'meta')), /no ar/i, 'o selo já diz que está no ar');
});
test('Atividade: publicação que não subiu não diz que os testes passaram; na fila e autorizada não espera ninguém', (t) => {
  const { tela } = atividade(t, { acompanhamento: { itens: [
    { id: 'f', titulo: 'Busca nova', situacao: 'falhou', acoes: ['confirmar-instalacao'], fase: 1, horas: [1, agora, null, null, null], em: agora - MIN },
    { id: 'g', titulo: 'Já autorizada', situacao: 'fila', acoes: ['confirmar-instalacao', 'pausar', 'retirar'], fase: 3, horas: [1, 1, 1, agora, null], em: agora - MIN }] } });
  const caixa = texto(comClasse(tela, 'actbox'));
  assert.match(caixa, /Esperando seu ok · 1.*Busca nova · não subiu; dá para tentar de novo/s);
  assert.doesNotMatch(caixa, /testes passaram|Já autorizada/);
});
test('Atividade: "Precisa de você" vazio tem uma mensagem só', (t) => {
  const { tela } = atividade(t, { auditoria: [registro(5, '/api/sair')] }, { filtro: 'precisa' });
  assert.match(texto(tela), /Nada esperando você\./);
  assert.doesNotMatch(texto(tela), /corresponde ao filtro/);
  const quadro = comClasse(tela, 'block').find((b) => comClasse(b, 'robo-linha-tempo').length);
  assert.equal(quadro.hidden, true);
  clicar(doTipo(tela, 'button').find((b) => b.dataset.filtro === 'painel'));
  assert.equal(quadro.hidden, false);
});
test('Atividade: pedidos de mudança recolhidos, abertos primeiro, corte só visual e texto inteiro na janela', (t) => {
  const longo = 'O menu abre na área provável '.repeat(20).trim();
  const melhorias = Array.from({ length: 41 }, (_, i) => ({ id: i + 1, titulo: 'Pedido fictício ' + (i + 1), texto: 'texto ' + (i + 1), resumo: longo, estado: i === 2 ? 'fazendo' : i % 2 ? 'aplicada' : 'descartada' }));
  const { app, tela } = atividade(t, { melhorias });
  const bloco = doTipo(tela, 'details').find((x) => x.dataset.dobra === 'robo-pedidos-melhoria');
  assert.ok(!bloco.open);
  assert.match(texto(doTipo(bloco, 'summary')), /Pedidos de mudança · 1 aberto · 40 encerrados/);
  assert.equal(comClasse(bloco, 'arvore-galho').length, 0);
  const linhas = comClasse(bloco, 'row');
  assert.equal(linhas.length, 10);
  assert.match(nomeDe(linhas[0]), /^#3 /);
  assert.equal(apoioDe(linhas[0]), longo);
  clicar(doTipo(linhas[0], 'button')[0]);
  assert.ok(texto(app.definir('janelaRobo.no')).includes(longo));
  clicar(doTipo(bloco, 'button').find((b) => /Ver mais/.test(b.textContent)));
  assert.equal(comClasse(bloco, 'row').length, 30);
});
test('Atividade: pedido de mudança que espera decisão aparece no topo', (t) => {
  const { tela } = atividade(t, { melhorias: [{ id: 9, titulo: 'Trocar o texto', texto: 'x', estado: 'pronta', esperaVoce: true }] });
  assert.match(texto(comClasse(tela, 'actbox')), /Esperando seu ok · 1.*Trocar o texto.*grupo Meu.*Ver pedido/s);
  assert.doesNotMatch(texto(tela), /Nada esperando você/);
});
test('Atividade: corte de texto não quebra palavra e o emoji do aviso não repete o ícone', (t) => {
  const { app, tempo } = atividade(t, { entregaAvisos: { historico: [{ id: 'n', texto: '🤖 ⚠️ *O robô parou na sala:* ' + 'palavra '.repeat(30), caixa: 'nova', em: agora - MIN, situacao: 'avisos' }] } });
  assert.match(nomeDe(tempo), /^O robô parou na sala: .*palavra…$/);
  assert.doesNotMatch(texto(tempo), /🤖|🔔|🌳|🖱|💬/u);
  assert.equal(app.ctx.cortarFrase('um dois três', 9), 'um dois…');
  assert.equal(app.ctx.cortarFrase('curto', 9), 'curto');
});
test('Atividade: os registros continuam a um toque e nada some', (t) => {
  const { tela } = atividade(t, { acompanhamento: { itens: [], rejeitadas: [{ id: 'x', quem: 'codex', titulo: 'Versão antiga', texto: 'trocada' }] } });
  const destinos = doTipo(tela, 'a').map((a) => a.attrs.href);
  for (const h of ['#robo/auditoria', '#robo/autorizacoes', '#robo/notificacoes', '#hoje/tarefas']) assert.ok(destinos.includes(h), h);
  assert.match(texto(tela), /Publicações rejeitadas e substituídas · 1.*Versão antiga.*Desempenho e registros técnicos/s);
});
test('Robô: linha clicável não herda o botão centralizado e a faixa não joga o texto para a direita', () => {
  const regra = /\.robo-tela \.robo-abre \{([^}]*)\}/.exec(css)[1];
  assert.match(regra, /display:block/); assert.match(regra, /text-align:left/);
  const faixa = /\.robo-tela \.empty \{([^}]*)\}/.exec(css)[1];
  assert.match(faixa, /justify-content:flex-start/);
  // ".steps>div" dentro do mesmo :is() aumentava o peso da regra e vencia o alinhamento de .empty e .btns
  assert.doesNotMatch(css, /\.robo-tela :is\([^)]*\.steps>div/);
});
test('Ajustes: "+" abre o campo de horário, "Limpar" fica à vista e o botão de salvar só aparece com mudança', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  const app = carregarApp('#robo/ajustes');
  const d = { dia: { assistente: { config: {}, conversa: { turnos: 4 }, horariosApps: { mercados: ['07:00'], lojas: ['09:00'] } } }, avisos: ['casa', 'contas', 'agenda', 'água'].map((nome) => ({ nome, chave: nome, ligado: true })) };
  const tela = app.ctx.desenharRoboAjustes(d);
  const novo = doTipo(tela, 'input').find((i) => i.dataset.foco === 'horario-novo-mercados');
  assert.equal(novo.attrs.hidden, '');
  clicar(doTipo(tela, 'button').find((b) => b.dataset.foco === 'horario-mais-mercados'));
  assert.equal(novo.hidden, false);
  assert.match(texto(tela), /Conversa guardada.*as 4 mensagens mais recentes.*Limpar.*O que cada loja permite/s);
  assert.match(texto(tela), /Casa, contas, agenda e mais 1/);
  assert.doesNotMatch(texto(tela), /Salvar horários/);
  app.rascunhos.set('horarios-mercados', '07:00,12:00');
  assert.match(texto(app.ctx.desenharRoboAjustes(d)), /Salvar horários/);
});
