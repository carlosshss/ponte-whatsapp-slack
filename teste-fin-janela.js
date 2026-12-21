'use strict';
// FIN04 (f03): contas dos próximos 30 dias. Uma função só da janela para Hoje, Dinheiro e WhatsApp. Fixture anonimizada.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarContas } = require('./contas');

const lanc = (n, nome, valor, data, extra = {}) => ({ id: 'l' + n, n, tipo: 'despesa', nome, valor, data, pago: false, ...extra });
const montar = (lista) => criarContas({ estado: { contas: { lanc: lista }, banco: {} }, salvarEstado() {} });
const hojeSP = (iso) => new Date(iso);

test('FIN04 f03: R$ 4.938,82 vencendo em janeiro aparecem nos próximos 30 dias (Hoje, Dinheiro e WhatsApp)', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-17T15:00:00Z') });
  const c = montar([lanc(1, 'Conta A', 2000, '2027-01-05'), lanc(2, 'Conta B', 2000, '2027-01-10'), lanc(3, 'Conta C', 938.82, '2027-01-16')]);
  const texto = c.comando('a pagar');
  console.log('# saída do WhatsApp:', JSON.stringify(texto.split('\n')[0]));
  assert.doesNotMatch(texto, /Nenhuma conta em aberto/);
  assert.match(texto, /Total: R\$ 4\.938,82/);
  const p = c.doPainel(hojeSP('2026-12-17T15:00:00Z'));
  assert.deepEqual(p.aPagar.map((x) => x.nome), ['Conta A', 'Conta B', 'Conta C'], 'o painel (Hoje e Dinheiro) lista as mesmas contas');
  assert.equal(Math.round(p.aPagar.reduce((s, x) => s + x.valor, 0) * 100), 493882);
});

test('FIN04 f03: conta no dia 30 entra, no dia 31 não; vencida segue aparecendo', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-17T15:00:00Z') });
  const c = montar([lanc(1, 'Dia 30', 100, '2027-01-16'), lanc(2, 'Dia 31', 200, '2027-01-17'), lanc(3, 'Vencida', 300, '2026-12-10')]);
  const nomes = c.doPainel(hojeSP('2026-12-17T15:00:00Z')).aPagar.map((x) => x.nome);
  assert.deepEqual(nomes.sort(), ['Dia 30', 'Vencida']);
  const texto = c.comando('a pagar');
  assert.match(texto, /Dia 30/); assert.doesNotMatch(texto, /Dia 31/); assert.match(texto, /Vencida[^\n]*atrasada/);
});

test('FIN04 f03: virada de ano em São Paulo (31/12 às 23h30 já é 01/01 em UTC)', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T02:30:00Z') });
  const c = montar([lanc(1, 'Ainda dezembro', 50, '2026-12-31'), lanc(2, 'Dia 30', 100, '2027-01-30'), lanc(3, 'Dia 31', 200, '2027-01-31')]);
  const nomes = c.doPainel(hojeSP('2027-01-01T02:30:00Z')).aPagar.map((x) => x.nome);
  assert.deepEqual(nomes.sort(), ['Dia 30', 'Ainda dezembro'].sort());
});

test('FIN04 f03: "nenhuma conta" só quando a janela está mesmo vazia', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-17T15:00:00Z') });
  const c = montar([lanc(1, 'Longe', 100, '2027-03-10')]);
  assert.match(c.comando('a pagar'), /Nenhuma conta em aberto nos próximos 30 dias/);
});
