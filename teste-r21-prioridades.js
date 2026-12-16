'use strict';
// R21/R22 — priorização por consequência e respostas sem corte arbitrário.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./prioridades');

test('R21 prioridades: barbearia em 2 dias fica atrás de fatura vencida e de ração em falta', () => {
  const agora = Date.parse('2026-12-16T12:00:00Z');
  const itens = P.coletar({
    financas: { status: 'ok', livre: { status: 'ok', valor: 200 }, faturas: [{ cartao: 'Nubank', estado: 'vencida', valor: 900, vence: '2026-12-10' }], compromissos: { contasEmAberto: [{ nome: 'Luz', valor: 150, vence: '2026-12-20', vencida: false }] }, atrasadas: [] },
    agenda: [{ quando: '2026-12-18T13:00:00Z', texto: 'Barbearia' }],
    estoque: [{ nome: 'Ração gatos', estado: 'acabou' }, { nome: 'Detergente', estado: 'acabando' }],
  }, agora);
  const c = P.classificar(itens, agora);
  const pos = (t) => c.findIndex((i) => i.titulo.includes(t));
  assert.ok(pos('Fatura Nubank') < pos('Barbearia'), 'fatura vencida antes do corte de cabelo');
  assert.ok(pos('Ração') < pos('Barbearia'), 'animal sem comida antes do corte de cabelo');
  assert.equal(c.find((i) => i.titulo.includes('Ração')).faixa, 'emergencia');
  assert.equal(c.find((i) => i.titulo.includes('Barbearia')).faixa, 'semana');
  assert.match(c.find((i) => i.titulo.includes('Barbearia')).porque, /consequência baixa.*daqui a 2 dia/);
  const g = P.agrupar(c);
  assert.equal(g[0].rotulo, 'Emergência');
  // saldo que não cobre o mês é emergência; indisponível não vira item inventado
  assert.equal(P.classificar(P.coletar({ financas: { status: 'ok', livre: { status: 'ok', valor: -50 } } }, agora), agora)[0].faixa, 'emergencia');
  assert.equal(P.coletar({ financas: { status: 'indisponivel' } }, agora).length, 0);
});

test('R22 WhatsApp: resposta longa não é cortada em 4000 caracteres', () => {
  const S = require('./sintese-avisos');
  const longo = Array.from({ length: 60 }, (_, i) => `Item ${i}: detalhe importante número ${i} com valor e prazo.`).join('\n');
  assert.ok(longo.length > 3000);
  const t = S.cortesia(longo + '\n' + longo, '');
  assert.ok(t.includes('Item 59: detalhe'), 'o fim chega ao dono');
  assert.ok(!t.endsWith('…'));
});
