'use strict';
// T-0232/R6 — orçamento de IA por canal e cache de intenção. Só fakes (relógio injetado).
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarOrcamentoIa } = require('./ia-orcamento');

test('orçamento de IA: teto diário por canal, zera no dia seguinte', () => {
  let t = Date.now();
  const o = criarOrcamentoIa({ tetoPorCanal: 2, agora: () => t });
  assert.ok(o.podeUsar('balcao'));
  o.registrar('balcao');
  o.registrar('balcao');
  assert.ok(!o.podeUsar('balcao'), 'bateu no teto');
  assert.ok(o.podeUsar('grupo'), 'o teto é por canal');
  t += 25 * 3600000;
  assert.ok(o.podeUsar('balcao'), 'dia novo, teto zerado');
  assert.equal(o.contaDoDia('balcao'), 0);
});

test('cache de intenção: plano de leitura é reaproveitado; plano com escrita nunca', () => {
  let t = Date.now();
  const o = criarOrcamentoIa({ janelaCache: 5 * 60000, agora: () => t });
  const leitura = [{ acao: 'consultar', oQue: 'gastos' }, { acao: 'responder', texto: 'ok' }];
  const escrita = [{ acao: 'comando', comando: 'apaga 3' }];
  o.lembrar('quanto gastei hoje', leitura);
  o.lembrar('apaga o gasto', escrita);
  assert.deepEqual(o.relembrar('quanto gastei hoje'), leitura, 'leitura serve de novo');
  assert.equal(o.relembrar('apaga o gasto'), null, 'escapa do cache');
  assert.equal(o.relembrar('quanto gastei ontem'), null, 'pedido novo não serve do cache');
  t += 6 * 60000;
  assert.equal(o.relembrar('quanto gastei hoje'), null, 'expirou');
});

test('cache de intenção: plano vazio ou inválido não entra', () => {
  const o = criarOrcamentoIa({});
  o.lembrar('x', []);
  o.lembrar('y', null);
  o.lembrar('z', [{ acao: 'escalar' }]);
  assert.equal(o.relembrar('x'), null);
  assert.equal(o.relembrar('y'), null);
  assert.equal(o.relembrar('z'), null);
});
