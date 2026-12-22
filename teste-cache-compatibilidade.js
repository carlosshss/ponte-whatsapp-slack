'use strict';
// O painel monta ofertas × itens a cada atualização: compatibilidade() e lerMedida() são puras e ficam em cache.
// O cache não pode mudar nenhum valor nem deixar o chamador alterar o que ficou guardado.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./compatibilidade');
const M = require('./medida-preco');

const ITENS = [{ nome: 'Arroz 5 kg' }, { nome: 'Leite em pó 400 g' }, { nome: 'Sabão líquido' }, { nome: 'Lã de aço' }];
const TITULOS = ['Arroz Tio João 5kg', 'Arroz 1 kg', 'Leite em pó Ninho 400g', 'Sabão líquido Omo 3 L', 'Lã de aço 60 g com 8', 'Café 500 g'];

test('compatibilidade em cache devolve o mesmo valor do cálculo direto', () => {
  for (let volta = 0; volta < 2; volta++) {
    for (const i of ITENS) for (const t of TITULOS) {
      assert.deepEqual(C.compatibilidade(i, t, { embalagem: null }), C.calcularCompatibilidade(i, t, { embalagem: null }));
    }
  }
});

test('alterar o resultado devolvido não contamina o cache', () => {
  const a = C.compatibilidade(ITENS[0], TITULOS[0]);
  const original = { ...a };
  a.estado = 'adulterado'; a.motivo = 'x';
  assert.deepEqual(C.compatibilidade(ITENS[0], TITULOS[0]), original);
  const m = M.lerMedida('Lã de aço 60 g com 8');
  const igual = { ...m };
  m.qtd = -1;
  assert.deepEqual(M.lerMedida('Lã de aço 60 g com 8'), igual);
});

test('repetir a mesma pergunta não refaz o cálculo (muito mais rápido que a primeira)', () => {
  const titulos = Array.from({ length: 300 }, (_, n) => `Produto teste ${n} marca ${n} ${n + 1} kg com ${(n % 9) + 2}`);
  const rodar = () => { const t0 = process.hrtime.bigint(); for (const t of titulos) C.compatibilidade({ nome: 'Arroz 5 kg' }, t); return Number(process.hrtime.bigint() - t0); };
  const fria = rodar(), quente = rodar();
  assert.ok(quente * 3 < fria, `quente ${quente} ns, fria ${fria} ns`);
});
