'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregarApp, texto, doTipo } = require('./painel-dom-fixture');

test('Hoje liga à lista completa e distingue checagem parcial, divergência e ausência', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T12:00:00-03:00') });
  const app = carregarApp('#hoje');
  const tela = dados => app.ctx.abaHoje({ hoje: [], ...dados });
  assert.match(texto(tela({})), /Fontes sem informação.*Sem checagem registrada/is);
  const vigiaFontes = [{ estado: 'atrasada' }, { estado: 'sem_leitura' }, { estado: 'atualizada' }];
  const parcial = tela({ vigiaFontes, coerencia: { dia: '2026-12-20', ok: true, naoConferidos: ['extrato'] } });
  assert.match(texto(parcial), /2 de 3 fontes.*20\/12\/2026.*parcial/is);
  assert.ok(doTipo(parcial, 'a').some(n => n.attrs.href === '#robo/fontes'));
  assert.match(texto(tela({ vigiaFontes, coerencia: { dia: '2026-12-21', ok: false } })), /Divergências em 21\/12\/2026/);
});

test('Hoje separa indicadores sem dado do saldo zero', () => {
  const app = carregarApp('#hoje');
  const indicadores = app.ctx.indicadoresHoje({ dia: { livre: { conta: 0 } } });
  const valores = doTipo(indicadores, 'strong');
  assert.match(valores[0].textContent, /0,00/);
  assert.ok(!valores[0].classList.contains('indicador-texto'));
  assert.ok(valores[1].classList.contains('indicador-texto'));
});
