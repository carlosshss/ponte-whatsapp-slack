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
  assert.deepEqual(nov.totais.pagas, { quantidade: 2, total: 150.5, conhecido: 2, semValor: 0, parcial: false, emAberto: { quantidade: 1, total: 20, parcial: false } });
  assert.deepEqual(nov.totais.recebidas, { quantidade: 2, total: 8000, conhecido: 2, semValor: 0, parcial: false, emAberto: { quantidade: 1, total: 300, parcial: false } });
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
    desenhar: () => {},
  };
  vm.runInNewContext(codigo + '; this.render = conferirMeses;', ctx);
  const arvore = ctx.render(d);
  const texto = JSON.stringify(arvore);
  assert.match(texto, /Total pago \(2 contas pagas\)/);
  assert.match(texto, /R\$ 150,50/);
  assert.match(texto, /Total recebido \(2 entradas recebidas\)/);
  assert.match(texto, /R\$ 8000,00/);
});
