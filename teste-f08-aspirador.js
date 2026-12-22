'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregarApp, doTipo } = require('./painel-dom-fixture');

test('Aspirador mantém a leitura ao lado do título sem disparar comando', () => {
  const app = carregarApp('#aspirador');
  const estado = app.ctx.cartaoEstadoAspirador({ estado: { ok: true, bateria: 0, estadoTexto: 'Na base' } });
  assert.match(estado.children[0].textContent, /Na base.*0%/);
  assert.equal(doTipo(estado, 'button').length, 1);
  assert.equal(doTipo(estado, 'button')[0].textContent, 'Ler estado agora');
  assert.match(estado.textContent, /0%/);
});
