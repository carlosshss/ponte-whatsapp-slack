'use strict';
// T-0232/R6+ — orçamento de IA (sem teto por padrão, persistente) e cache de intenção seguro.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarOrcamentoIa } = require('./ia-orcamento');

test('orçamento: ilimitado por padrão, configurável, diário e persistente entre reinícios', () => {
  const livre = criarOrcamentoIa({});
  for (let i = 0; i < 500; i++) livre.registrar('balcao');
  assert.ok(livre.podeUsar('balcao'), 'sem teto configurado, nunca bloqueia o dono');

  let t = Date.now();
  const estado = {};
  const salvar = () => {};
  const a = criarOrcamentoIa({ tetoPorCanal: 2, estado, salvarEstado: salvar, agora: () => t });
  a.registrar('balcao'); a.registrar('balcao');
  assert.ok(!a.podeUsar('balcao'), 'teto configurado vale');
  assert.ok(a.podeUsar('grupo'), 'teto é por canal');
  const b = criarOrcamentoIa({ tetoPorCanal: 2, estado, salvarEstado: salvar, agora: () => t }); // "reinício"
  assert.ok(!b.podeUsar('balcao'), 'consumo persiste entre reinícios');
  assert.equal(b.contaDoDia('balcao'), 2);
  t += 25 * 3600000;
  assert.ok(b.podeUsar('balcao'), 'dia novo zera');
});

test('cache: só reexecução fresca; resposta com dado pronto não entra; chave isolada por contexto', () => {
  let t = Date.now();
  const o = criarOrcamentoIa({ janelaCache: 5 * 60000, agora: () => t });
  const consulta = [{ acao: 'consultar', oQue: 'gastos' }];
  o.lembrar('balcao|perg', consulta);
  assert.deepEqual(o.relembrar('balcao|perg'), consulta, 'consulta roda de novo com dado atual');
  assert.equal(o.relembrar('grupo|perg'), null, 'canal diferente não serve');
  assert.equal(o.relembrar('balcao|outra'), null, 'pedido novo não serve');
  o.lembrar('balcao|num', [{ acao: 'responder', texto: 'seu saldo é 1200 reais' }]);
  assert.equal(o.relembrar('balcao|num'), null, 'resposta com número pode estar desatualizada');
  o.lembrar('balcao|est', [{ acao: 'responder', texto: 'claro, posso ajudar com isso' }]);
  assert.equal(o.relembrar('balcao|est'), null, 'resposta pronta nunca é reaproveitada, mesmo sem números');
  o.lembrar('balcao|esc', [{ acao: 'comando', comando: 'apaga 3' }]);
  assert.equal(o.relembrar('balcao|esc'), null, 'escrita nunca entra');
  t += 6 * 60000;
  assert.equal(o.relembrar('balcao|perg'), null, 'expiração efetiva por idade');
});

test('cache: limpeza automática e limite de memória', () => {
  const o = criarOrcamentoIa({ maxEntradas: 2, janelaCache: 60000 });
  for (let i = 0; i < 10; i++) o.lembrar('k' + i, [{ acao: 'consultar', oQue: 'x' + i }]);
  assert.ok(o.relembrar('k9'), 'o mais novo fica');
  assert.equal(o.relembrar('k0'), null, 'o mais antigo sai pelo teto de entradas');
  const cheio = criarOrcamentoIa({ maxBytes: 120, janelaCache: 60000 });
  for (let i = 0; i < 10; i++) cheio.lembrar('b' + i, [{ acao: 'consultar', oQue: 'texto '.repeat(10) + i }]);
  assert.ok(cheio.relembrar('b9'), 'o teto de bytes mantém só o recente');
});
