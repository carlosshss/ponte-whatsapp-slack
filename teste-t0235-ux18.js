'use strict';
// T-0235/UX18 — quantidade, unidade, pacote, capacidade e valores confiáveis.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./medida-preco');
const { criarPrecosEstoque } = require('./precos-estoque');
const { motivoIncompativel } = require('./apps-casa');

test('UX18: matriz aritmética de kits, embalagens e medidas', () => {
  const kit = M.lerMedida('Kit 2 Cafés 500g');
  assert.deepEqual(kit, { qtd: 1000, base: 'g', pacote: 2, kit: true });
  assert.equal(M.precoPorMedida(28.72, 'Kit 2 Cafés 500g').valor, 28.72);
  assert.match(M.precoComMedida(28.72, 'Kit 2 Cafés 500g'), /R\$ 14,36 cada/);
  assert.match(M.precoComMedida(28.72, 'Kit 2 Cafés 500g'), /R\$ 28,72 o kg/);
  assert.deepEqual(M.lerMedida('500g x 2 café'), { qtd: 1000, base: 'g', pacote: 2, kit: true });
  assert.deepEqual(M.lerMedida('Café 500g'), { qtd: 500, base: 'g', pacote: null, kit: false });
  assert.equal(M.precoPorMedida(13.98, 'Café 500g').valor, 27.96);
  assert.match(M.precoComMedida(26.50, 'Molho 10 sachês de 300g'), /R\$ 2,65 cada/);
  assert.match(M.precoComMedida(26.50, 'Molho 10 sachês de 300g'), /R\$ 8,83 o kg/);
  assert.equal(M.lerMedida('Molho 10 sachês de 300g').qtd, 3000);
  // produto sem conteúdo conhecido: só o total, sem repetição
  assert.equal(M.textoDaMedida(170.90, 'Produto sem conteúdo conhecido'), '');
  assert.equal(M.precoComMedida(170.90, 'Produto sem conteúdo conhecido'), 'R$ 170,90');
  // alho em balde: peso é conteúdo, não recipiente; não multiplica
  assert.equal(M.precoPorMedida(33.27, 'Alho triturado balde 2 kg').valor, 16.635);
  assert.match(M.precoComMedida(33.27, 'Alho triturado balde 2 kg'), /R\$ 16,64 o kg/);
  assert.deepEqual(M.lerMedida('Kit 3 sabonetes 90g'), { qtd: 270, base: 'g', pacote: 3, kit: true });
  assert.match(M.precoComMedida(12, 'Kit 3 sabonetes 90g'), /R\$ 4,00 cada/);
  assert.equal(M.lerMedida('Kit 3 sabonetes 90g').qtd, 270);
});

test('UX18: C06 saco de lixo 100 L separa capacidade, dimensões, carga e 25 unidades', () => {
  const titulo = 'Saco de Lixo REFORÇADO 100 Litros 75 x 105 cm – Suporta até 20 kg (Pacote com 25 Unidades) Grande';
  const a = M.analisarMedida(titulo);
  assert.equal(a.pacote, 25);
  assert.equal(a.conteudo, null, 'capacidade, dimensão e carga não viram conteúdo');
  assert.equal(a.capacidade, 100000);
  assert.equal(a.carga, 20000);
  assert.deepEqual(a.dimensoes, [{ largura: 75, unidade: 'cm', altura: 105 }]);
  const pc = M.precoPorMedida(23.65, titulo);
  assert.equal(pc.base, 'un');
  assert.equal(pc.unidade, undefined);
  assert.equal(Math.round(pc.valor * 100) / 100, 0.95);
  assert.match(M.precoComMedida(23.65, titulo), /R\$ 0,95 cada/);
  assert.doesNotMatch(M.precoComMedida(23.65, titulo), /kg|litro|\/L/i);
});

test('UX18: C05 papel 96 rolos não vira pacote de 4 nem comparação por litro', () => {
  const titulo = 'Papel Higiênico 96 rolos 20m';
  assert.equal(M.lerMedida(titulo).pacote, 96);
  assert.equal(M.precoPorMedida(124.10, titulo).valor, 124.10 / 96);
  assert.doesNotMatch(M.precoComMedida(124.10, titulo), /4 rolos/);
  assert.match(motivoIncompativel({ nome: 'Papel higiênico 4 rolos' }, titulo), /medida|kit|tamanho/);
});

test('UX18: pote com conteúdo em gramas preserva o peso; centavos e título truncado não inferem', () => {
  assert.equal(M.lerMedida('Pote de margarina 500 g').base, 'g');
  assert.equal(M.lerMedida('Pote de margarina 500 g').qtd, 500);
  assert.equal(M.lerMedida('Sabão líquido 500ml').qtd, 500);
  assert.match(M.precoComMedida(0.001, 'Café 1kg'), /menos de R\$ 0,01/);
  assert.equal(M.precoPorMedida(0, 'Café 500g'), null);
  assert.equal(M.precoPorMedida(null, 'Café 500g'), null);
  // título truncado sem medida real não ganha preço por litro
  assert.equal(M.precoPorMedida(25.22, 'Leite'), null);
});

test('UX18: painel expõe total, unitário e kit sem repetir preço cheio', () => {
  const estado = { precosEstoque: { migracaoCentavos1512: true, itens: {
    cafe: { nome: 'Café', atual: { loja: 'shopee', titulo: 'Café Kit 2 x 500g', preco: 28.72, kit: true, em: Date.now() }, hist: [] },
    saco: { nome: 'Sacos de lixo 100 L', atual: { loja: 'amazon', titulo: 'Saco de Lixo REFORÇADO 100 Litros 75 x 105 cm – Suporta até 20 kg (Pacote com 25 Unidades)', preco: 23.65, em: Date.now() }, hist: [] },
  } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [
    { nome: 'Café', estado: 'acabou' }, { nome: 'Sacos de lixo 100 L', estado: 'acabou' },
  ], buscar: async () => null });
  const [cafe, saco] = P.painel();
  assert.equal(cafe.preco, 28.72);
  assert.match(cafe.precoReferencia, /R\$ 14,36 cada/);
  assert.match(cafe.precoReferencia, /R\$ 28,72 o kg/);
  assert.doesNotMatch(cafe.precoReferencia, /^R\$ 28,72$/);
  assert.match(cafe.situacao, /kit/i);
  assert.equal(saco.unitario.valor, 0.95);
  assert.match(saco.precoReferencia, /R\$ 0,95 cada/);
  assert.doesNotMatch(saco.precoReferencia, /kg|litro/i);
  assert.equal(saco.precoTexto, 'R$ 23,65 o pacote com 25 (R$ 0,95 cada)');
});
