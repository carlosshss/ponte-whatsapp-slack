'use strict';
// T-0243/R12 — saúde de modelos (backoff), latências p50/p95/p99 e métricas persistentes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarOrcamentoIa } = require('./ia-orcamento');

test('IA: modelo indisponível sai de rotação e volta sozinho', () => {
  let t = Date.now();
  const o = criarOrcamentoIa({ janelaIndisponivel: 10 * 60000, agora: () => t });
  assert.ok(o.disponivel('sonnet'));
  o.sairDeServico('sonnet');
  assert.ok(!o.disponivel('sonnet'), 'erro tira o modelo de rotação');
  assert.ok(o.disponivel('haiku'), 'os outros seguem');
  t += 11 * 60000;
  assert.ok(o.disponivel('sonnet'), 'o backoff expira sozinho');
});

test('IA: latências com p50/p95/p99 e erros por modelo persistem entre reinícios', () => {
  const estado = {};
  const o = criarOrcamentoIa({ estado, salvarEstado() {} });
  for (const ms of [100, 200, 300, 400, 1000]) o.registrarLatencia('ia:sonnet', ms);
  const p = o.percentis('ia:sonnet');
  assert.equal(p.n, 5);
  assert.equal(p.p50, 300);
  assert.equal(p.p95, 1000);
  assert.equal(p.p99, 1000);
  o.sairDeServico('sonnet');
  const o2 = criarOrcamentoIa({ estado, salvarEstado() {} }); // "reinício"
  assert.equal(o2.errosPorModelo().sonnet, 1, 'erros persistem');
  assert.equal(o2.percentis('ia:sonnet').n, 5, 'latências persistem');
});
