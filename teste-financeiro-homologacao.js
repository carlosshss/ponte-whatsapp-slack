'use strict';
// Homologação financeira FIN01–FIN12 (fixtures sintéticas, sem dados reais).
const test = require('node:test');
const assert = require('node:assert/strict');
const { montarCartao } = require('./cartoes');
const { criarContas } = require('./contas');

const p = (data, valor, loja, n, total, compra) => ({ id: loja + data + n, date: data + 'T03:00:00.000Z', amount: valor, type: 'DEBIT', description: loja, status: 'POSTED', creditCardMetadata: { installmentNumber: n, totalInstallments: total, purchaseDate: compra + 'T03:00:00.000Z' } });
const av = (id, data, valor, loja) => ({ id, date: data, amount: valor, type: 'DEBIT', description: loja, status: 'POSTED' });
const cr = (id, data, valor, desc) => ({ id, date: data, amount: -valor, type: 'CREDIT', description: desc, status: 'POSTED' });
const fat = (venc, fechou, total, payments = [], extra = {}) => ({ dueDate: venc + 'T00:00:00.000Z', billClosingDate: fechou + 'T00:00:00.000Z', totalAmount: total, payments, ...extra });

test('FIN01: saldo zero/ausente com parcelas não fabrica crédito negativo', () => {
  const trs = [p('2026-12-05', 456.52, 'LOJA', 3, 3, '2026-09-01'), av('c1', '2026-12-03', 26.73, 'MERCADO'), av('c2', '2026-12-04', -26.73, 'MERCADO')];
  const fatura = fat('2026-12-10', '2026-11-30', 0);
  for (const conta of [{ balance: 0 }, {}]) {
    const c = montarCartao({ nome: 'Caixa', conta, faturas: [fatura], trs, hoje: '2026-12-12' });
    assert.notEqual(c.aVista, -456.52);
    assert.equal(c.valores.creditoComprovado.valor, 0);
    assert.equal(c.parcial, true);
    assert.equal(c.valores.faturaAberta.origem, 'desconhecido');
    assert.equal(c.valores.comprasCiclo.valor, 0);
    assert.equal(c.valores.parcelasCiclo.valor, 456.52);
  }
});

test('FIN01: total explícito 483,25 incluindo 456,52 é devido uma única vez', () => {
  const trs = [p('2026-12-05', 456.52, 'LOJA', 3, 3, '2026-09-01'), av('c1', '2026-12-03', 26.73, 'MERCADO')];
  const faturaPaga = fat('2026-12-10', '2026-11-30', 0, [{ amount: 0 }]);
  const aberta = fat('2027-01-10', '2026-12-30', 483.25, [], { status: 'OPEN' });
  const c = montarCartao({ nome: 'Caixa', conta: { balance: 0 }, faturas: [faturaPaga, aberta], trs, hoje: '2026-12-12' });
  assert.equal(c.aVista, 26.73);
  assert.equal(c.valores.faturaAberta.origem, 'explicito');
  assert.equal(c.valores.faturaAberta.valor, 26.73, 'total explícito já inclui as parcelas do ciclo');
  assert.equal(c.valores.parcelasCiclo.valor, 456.52);
  assert.equal(c.totalDevido, 483.25);
  assert.equal(c.valorPagar, 483.25);
  assert.equal(c.valores.creditoComprovado.valor, 0);
});

test('FIN01: crédito real não aumenta o saldo disponível e fica separado', () => {
  const c = montarCartao({ nome: 'Visa', conta: { balance: -100 }, faturas: [fat('2026-12-10', '2026-11-30', 0)], trs: [cr('e', '2026-12-06', 100, 'LOJA X')], hoje: '2026-12-12' });
  assert.equal(c.aVista, -100);
  assert.equal(c.creditoComprovado, 100);
  assert.equal(c.valores.creditoComprovado.abateDoDevido, false);
  assert.equal(c.valorPagar, 0);
  const estado = { contas: { lanc: [] }, banco: { saldos: { em: Date.now(), contas: [{ id: 'a', nome: 'Conta', valor: 1000 }], total: 1000, guardado: [], totalGuardado: 0 }, cartoes: { em: Date.now(), lista: [c] } } };
  const contas = criarContas({ estado, salvarEstado() {} });
  assert.equal(contas.livre().conta, 1000);
  assert.equal(contas.livre().cartoes, 0, 'crédito do cartão não abate outras obrigações nem vira dinheiro');
  assert.equal(contas.doPainel().cartoes.totalCreditos, 100);
});

test('FIN01: fechada paga não vira obrigação, parcial e vencida ficam explícitas', () => {
  const paga = montarCartao({ nome: 'A', conta: { balance: 0 }, faturas: [fat('2026-12-10', '2026-11-30', 300, [{ amount: 300 }])], trs: [], hoje: '2026-12-12' });
  assert.equal(paga.valorPagar, 0);
  assert.equal(paga.valores.faturaFechadaEmAberto.valor, 0);
  const parcial = montarCartao({ nome: 'B', conta: { balance: 200 }, faturas: [fat('2026-12-10', '2026-11-30', 900, [{ amount: 300 }])], trs: [], hoje: '2026-12-12' });
  assert.equal(parcial.fechada.falta, 600);
  assert.equal(parcial.valorPagar, 600);
  assert.equal(parcial.valores.diferencaNaoConciliada.sinal, 'nenhuma');
});

test('FIN01: duas transações iguais com IDs distintos continuam contando', () => {
  const trs = [av('x1', '2026-12-03', 50, 'PADARIA'), av('x2', '2026-12-03', 50, 'PADARIA')];
  const c = montarCartao({ nome: 'A', conta: { balance: 100 }, faturas: [fat('2026-12-10', '2026-11-30', 0)], trs, hoje: '2026-12-12' });
  assert.equal(c.compras.length, 2);
  assert.equal(c.aVista, 100);
});
