'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { corpoDaPergunta, FRASE_PADRAO } = require('./titulo-pergunta');

test('título da enquete de decisão: texto longo mantém a pergunta do fim (não corta no meio)', () => {
  const t = 'O número que contatei da Quero Quero Rio do Sul é do administrativo/financeiro, fora do horário, e eles indicaram os consultores de vendas: Amanda 47 3531-8169, Marcos 47 98813-1507, Emerson 47 3531-4500 e Júlia 47 3531-9000. Quer que eu tente falar com algum deles?';
  const c = corpoDaPergunta(t, 190);
  assert.ok(c.length <= 190, String(c.length));
  assert.match(c, /Quer que eu tente falar com algum deles\?$/);
  assert.match(c, /^O número que contatei/);
});
test('título da enquete de decisão: texto que não pergunta nada ganha a pergunta padrão', () => {
  assert.equal(corpoDaPergunta('Achei a cômoda por R$ 899.'), `Achei a cômoda por R$ 899. ${FRASE_PADRAO}`);
  const longo = corpoDaPergunta('A loja disse que o número é do financeiro. ' + 'Os consultores são Amanda, Marcos e Emerson. '.repeat(8), 190);
  assert.ok(longo.length <= 190); assert.ok(longo.endsWith(FRASE_PADRAO), longo);
});
test('título da enquete de decisão: texto curto com pergunta fica igual, sem markdown nem "(responda…)"', () => {
  assert.equal(corpoDaPergunta('*Mando* a mensagem? (responda sim/não)'), 'Mando a mensagem?');
});
