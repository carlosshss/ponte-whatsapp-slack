'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregarApp, doTipo } = require('./painel-dom-fixture');

test('Publicações agrupa assunto e situação antes dos metadados', () => {
  const app = carregarApp('#arvore');
  const ficha = app.ctx.galhoPublicacao({ id: 'teste', titulo: 'Ajuste exemplo', situacao: 'publicada', fase: 4, quem: 'teste' });
  assert.ok(ficha.children[0].children[0].classList.contains('arvore-assunto'));
  assert.equal(doTipo(ficha, 'li').length, 5);
  assert.match(ficha.children[0].textContent, /Ajuste exemplo/);
});
