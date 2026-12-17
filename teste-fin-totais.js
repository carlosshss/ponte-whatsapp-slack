'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { criarContas } = require('./contas');

function estadoNovembro() {
  const l = (n, tipo, nome, valor, data, pago) => ({ id: 'i' + n, n, tipo, nome, valor, data, pago });
  return { contas: { lanc: [
    l(1, 'despesa', 'Energia', 100, '2026-11-10', true),
    l(2, 'despesa', 'Lixo', 50.5, '2026-11-10', true),
    l(3, 'despesa', 'Em aberto', 20, '2026-11-15', false),
    l(4, 'entrada', 'VR', 800, '2026-11-01', true),
    l(5, 'entrada', 'Salario', 7200, '2026-11-05', true),
    l(6, 'entrada', 'A receber', 300, '2026-11-20', false),
  ] } };
}

test('conferir meses: totais de pagas e recebidas vêm do mesmo conjunto da lista', () => {
  const c = criarContas({ estado: estadoNovembro(), salvarEstado() {} });
  const d = c.doPainel(new Date('2026-12-12T12:00:00Z'));
  const nov = d.anteriores.find((a) => a.mes === '2026-11');
  assert.ok(nov);
  assert.equal(nov.totais.pagas.quantidade, 2);
  assert.equal(nov.totais.pagas.total, 150.5);
  assert.deepEqual(nov.totais.pagas.contas, { quantidade: 2, total: 150.5, conhecido: 2, semValor: 0, parcial: false });
  assert.deepEqual(nov.totais.pagas.faturasPagas, { quantidade: 0, total: 0, itens: [] });
  assert.deepEqual(nov.totais.pagas.emAberto, { quantidade: 1, total: 20, parcial: false });
  assert.equal(nov.totais.recebidas.quantidade, 2);
  assert.equal(nov.totais.recebidas.total, 8000);
  assert.deepEqual(nov.totais.recebidas.emAberto, { quantidade: 1, total: 300, parcial: false });
});

test('conferir meses: valor sem fonte não vira zero silencioso no total', () => {
  const estado = estadoNovembro();
  estado.contas.lanc.push({ id: 'i7', n: 7, tipo: 'despesa', nome: 'Sem valor', valor: null, data: '2026-11-12', pago: true });
  const c = criarContas({ estado, salvarEstado() {} });
  const nov = c.doPainel(new Date('2026-12-12T12:00:00Z')).anteriores.find((a) => a.mes === '2026-11');
  assert.equal(nov.totais.pagas.parcial, true);
  assert.equal(nov.totais.pagas.semValor, 1);
  assert.equal(nov.totais.pagas.total, 150.5, 'subtotal conhecido');
});

test('conferir meses: interface mostra um total para pagas e outro para recebidas', () => {
  const fonte = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  const inicio = fonte.indexOf('function conferirMeses(c) {');
  const fim = fonte.indexOf('function abaDinheiro(', inicio);
  assert.ok(inicio >= 0 && fim > inicio);
  const codigo = fonte.slice(inicio, fim);
  assert.match(codigo, /Total pago/);
  assert.match(codigo, /Total recebido/);
  assert.match(codigo, /selecionado\.totais/);
  assert.match(codigo, /totais-mes/);
  const estado = estadoNovembro();
  const c = criarContas({ estado, salvarEstado() {} });
  const d = c.doPainel(new Date('2026-12-12T12:00:00Z'));
  const ctx = {
    el: (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat(3).filter((x) => x != null) }),
    rascunhos: new Map(), nomeMes: () => 'novembro', maiuscula: (s) => String(s), quantidade: (n, s, p) => n + ' ' + (n === 1 ? s : p),
    reais: (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ','), numeroDisponivel: (n) => typeof n === 'number' && Number.isFinite(n),
    linkConta: () => 'conta-linha', botao: (t) => 'botao:' + t, lista: (x) => x, quandoFoi: () => '', diaMes: (x) => x,
    mov: (v, cl) => ({ valor: v, classe: cl }), desenhar: () => {},
  };
  vm.runInNewContext(codigo + '; this.render = conferirMeses;', ctx);
  const arvore = ctx.render(d);
  const texto = JSON.stringify(arvore);
  assert.match(texto, /Total pago \(2 contas pagas\)/);
  assert.match(texto, /150\.5/);
  assert.match(texto, /Total recebido \(2 entradas recebidas\)/);
  assert.match(texto, /8000/);
});


test('conferir meses: faturas pagas da API entram no total pago e o totalizador usa vermelho/verde', () => {
  const estado = estadoNovembro();
  const trs = [
    { id: 'fat1', contaTipo: 'BANK', conta: 'InfinitePay', date: '2026-11-05', amount: -1729.94, type: 'DEBIT', description: 'Fatura de cartão de crédito - Pagamento de fatura' },
    { id: 'fat2', contaTipo: 'BANK', conta: 'InfinitePay', date: '2026-11-12', amount: -23.63, type: 'DEBIT', description: 'Fatura de cartão de crédito - Pagamento de fatura' },
    { id: 'compra', contaTipo: 'BANK', conta: 'InfinitePay', date: '2026-11-13', amount: -50, type: 'DEBIT', description: 'Mercado' },
    { id: 'entrada', contaTipo: 'BANK', conta: 'Nubank', date: '2026-11-14', amount: 100, type: 'CREDIT', description: 'Pix recebido' },
  ];
  const c = criarContas({ estado, salvarEstado() {} });
  const d = c.doPainel(new Date('2026-12-12T12:00:00Z'), { trs });
  const nov = d.anteriores.find((a) => a.mes === '2026-11');
  assert.equal(nov.totais.pagas.faturasPagas.quantidade, 2);
  assert.equal(nov.totais.pagas.faturasPagas.total, 1753.57);
  assert.equal(nov.totais.pagas.contas.total, 150.5);
  assert.equal(nov.totais.pagas.total, 1904.07, 'contas pagas + faturas pagas da API');
  assert.equal(nov.totais.pagas.parcial, false);
  assert.equal(d.faturasPagasApi['2026-11'].quantidade, 2);
  assert.deepEqual(d.faturasPagasApi['2026-11'].itens.map((x) => [x.conta, x.data, x.valor]), [['InfinitePay', '2026-11-05', 1729.94], ['InfinitePay', '2026-11-12', 23.63]]);
  const fonte = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  const inicio = fonte.indexOf('function conferirMeses(c) {'), fim = fonte.indexOf('function abaDinheiro(', inicio);
  const bloco = fonte.slice(inicio, fim);
  assert.match(bloco, /Total pago/);
  assert.match(bloco, /Total recebido/);
  assert.match(bloco, /faturasPagas/);
  const ctx = {
    el: (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat(3).filter((x) => x != null) }),
    rascunhos: new Map(), nomeMes: () => 'novembro', maiuscula: (s) => String(s), quantidade: (n, s, p) => n + ' ' + (n === 1 ? s : p),
    reais: (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ','), numeroDisponivel: (n) => typeof n === 'number' && Number.isFinite(n),
    linkConta: () => 'conta-linha', botao: (t) => 'botao:' + t, lista: (x) => x, quandoFoi: () => '', diaMes: (x) => x,
    mov: (v, cl) => ({ valor: v, classe: cl }), desenhar: () => {},
  };
  vm.runInNewContext(bloco + '; this.render = conferirMeses;', ctx);
  const texto = JSON.stringify(ctx.render(d));
  assert.equal((texto.match(/Fatura paga · InfinitePay/g) || []).length, 2, 'as duas faturas da API entram na lista do mês');
  assert.match(texto, /confirmada pela API do banco/);
  assert.match(texto, /1729\.94/);
  assert.match(texto, /23\.63/);
});

test('contas: Já pagas e recebidas e Próximo mês também recebem totalizador com cores e faturas da API', () => {
  const estado = { contas: { lanc: [
    { id: 'd1', n: 1, tipo: 'despesa', nome: 'Conta X', valor: 100, data: '2026-12-10', pago: true },
    { id: 'e1', n: 2, tipo: 'entrada', nome: 'VR', valor: 800, data: '2026-12-01', pago: true },
    { id: 'j1', n: 3, tipo: 'despesa', nome: 'Janeiro conta', valor: 200, data: '2027-01-10', pago: false },
    { id: 'j2', n: 4, tipo: 'entrada', nome: 'Janeiro entrada', valor: 500, data: '2027-01-10', pago: false },
  ] } };
  const trs = [{ id: 'fat', contaTipo: 'BANK', conta: 'InfinitePay', date: '2026-12-08', amount: -289, type: 'DEBIT', description: 'Fatura de cartão de crédito - Pagamento de fatura' }];
  const c = criarContas({ estado, salvarEstado() {} });
  const d = c.doPainel(new Date('2026-12-12T12:00:00Z'), { trs });
  assert.equal(d.totaisFeitas.pagas.contas.total, 100);
  assert.equal(d.totaisFeitas.pagas.faturasPagas.total, 289);
  assert.deepEqual(d.totaisFeitas.pagas.faturasPagas.itens.map((x) => [x.conta, x.data, x.valor]), [['InfinitePay', '2026-12-08', 289]]);
  assert.equal(d.totaisFeitas.pagas.total, 389);
  assert.equal(d.totaisFeitas.recebidas.total, 800);
  assert.equal(d.proximo.totais.contas.total, 200);
  assert.equal(d.proximo.totais.recebidas.total, 500);
  const fonte = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.match(fonte, /function conferirMeses/);
  assert.match(fonte, /const tituloFeitas = el\('span', \{\}, 'Já pagas e recebidas/);
  assert.match(fonte, /const totalizadorProx = el\('div', \{ class: 'cartao totais-mes'/);
  assert.match(fonte, /faturasPagas\?\.total/);
  assert.match(fonte, /class: 'sai'/);
  assert.match(fonte, /class: 'entra'/);
  assert.match(fonte, /const linhaFaturaPaga = /);
  assert.match(fonte, /linhasFaturasFeitas/);
  assert.match(fonte, /linhasFaturasProx/);
  assert.doesNotMatch(fonte, /mov\(l\.tipo === 'entrada' \? l\.valor : -l\.valor\) \+/, 'valor formatado não pode virar [object HTMLSpanElement] em string');
});
