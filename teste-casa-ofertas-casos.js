'use strict';
// G3 — ofertas e comparações: os casos do relatório viram testes. Nenhum casamento errado entre
// oferta e item; medidas comparam preço por kg/litro/unidade; duplicatas somem.
const test = require('node:test');
const assert = require('node:assert/strict');
const { lerMedida, precoComMedida, comparar } = require('./medida-preco');
const { encaixaOferta, classificarOferta, ofertasParaCasa } = require('./ofertas');
const { outroTipo } = require('./tipo-produto');

test('Casa G3: toalha kit 24 — preço por unidade e casamento só com o item certo', () => {
  assert.deepEqual({ qtd: 24, base: null, pacote: 24, kit: true }, { ...lerMedida('Toalha umedecida kit 24') });
  assert.match(precoComMedida(45.9, 'Toalha umedecida kit 24'), /^R\$ 45,90 o kit com 24 \(R\$ 1,91 cada\)$/);
  assert.match(precoComMedida(45.9, 'Toalha umedecida 24 unidades'), /o pacote com 24/);
  // kit maior e kit menor comparam por unidade
  const c = comparar(45.9, 'Toalha umedecida kit 24', 39.9, 'Toalha umedecida kit 20');
  assert.equal(c.a, 45.9 / 24); assert.equal(c.b, 39.9 / 20); assert.ok(c.pct > 0, 'o kit 24 sai mais barato por unidade');
  // casamento: só o item sem marca e sem tamanho extra
  assert.equal(encaixaOferta('Toalha umedecida kit 24', 'toalha umedecida'), false, 'kit sem tamanho desejado fica a conferir');
  assert.equal(encaixaOferta('Toalha umedecida kit 24', 'toalha umedecida amor em dobro baby'), false, 'nome com marca não casa');
  assert.equal(encaixaOferta('Toalha umedecida kit 24', 'fralda g'), false);
});

test('Casa G3: ketchup 743g × 1kg — compara por kg, mas tamanho diferente não "é o item"', () => {
  assert.equal(comparar(15, 'Ketchup 1kg', 13.69, 'Ketchup 743g').pct, 19, '1 kg sai mais barato que o pote de 743 g');
  assert.equal(comparar(15, 'Ketchup', 13.69, 'Ketchup 743g'), null, 'sem medida de um lado não compara');
  assert.equal(encaixaOferta('Ketchup 743g', 'ketchup 1kg'), false, '743 g não é o pacote de 1 kg');
  // a tolerância de tamanho (±3x) é do Amazon/outroTipo; a oferta local exige o tamanho do item
  assert.equal(outroTipo('ketchup 1kg', 'Heinz Ketchup 1,033kg'), null);
  assert.equal(encaixaOferta('Heinz Ketchup 1,033kg', 'ketchup 1kg'), true, 'mesma marca e pacote dentro da tolerância de 15%');
});

test('Casa G3: Bom Bril pacote 8 — o preço por esponja aparece em qualquer escrita', () => {
  assert.deepEqual({ pacote: 8, kit: false }, { pacote: lerMedida('Bom Bril pacote 8').pacote, kit: lerMedida('Bom Bril pacote 8').kit });
  assert.match(precoComMedida(7.92, 'Bom Bril pacote 8'), /R\$ 0,99 cada/);
  assert.match(precoComMedida(7.92, 'Bom Bril com 8'), /R\$ 0,99 cada/);
  assert.match(precoComMedida(7.92, 'Bom Bril 8 unidades'), /R\$ 0,99 cada/);
  assert.equal(precoComMedida(7.92, 'Bom Bril'), 'R$ 7,92', 'sem a contagem, nada de preço por unidade');
  // não confunde com o peso: "60 g com 8" dá os dois (pacote e kg), mas a contagem é a mesma
  assert.match(precoComMedida(1.99, 'Lã de aço Assolan 60 g com 8'), /o pacote com 8 \(R\$ 0,25 cada\)/);
});

test('Casa G3: ovos de codorna, macarrão com ovos, risoto e ligações não casam com o item puro', () => {
  assert.equal(encaixaOferta('Ovos de codorna 30 un', 'ovo'), false);
  assert.equal(encaixaOferta('Ovo de codorna 30 un', 'ovo de codorna'), false, 'sem tamanho desejado não confirma embalagem');
  assert.equal(encaixaOferta('Macarrão com ovos 500g', 'ovo'), false, 'ingrediente não é o produto');
  assert.equal(encaixaOferta('Macarrão com ovos 500g', 'macarrão com ovos'), false, 'sem tamanho desejado, fica a conferir');
  assert.equal(encaixaOferta('Biscoito c/ leite', 'leite'), false, 'a ligação "c/" também não deixa virar o item');
  assert.equal(encaixaOferta('Risoto de frango 300g', 'frango'), false);
  assert.equal(encaixaOferta('Peito de frango 1kg', 'frango'), false, 'corte não é o frango inteiro');
  assert.equal(encaixaOferta('Creme de leite 200g', 'leite'), false);
  assert.equal(encaixaOferta('Molho de tomate 340g', 'tomate'), false);
  assert.equal(encaixaOferta('Frango a passarinho 1kg', 'frango'), false, 'sem tamanho desejado, fica a conferir');
  assert.notEqual(classificarOferta('Frango a passarinho 1kg', 'frango').grau, 'incompativel', 'sem ligação, a identidade é o frango');
  assert.equal(encaixaOferta('Queijo mussarela 500g', 'queijo'), false, 'sem tamanho desejado, fica a conferir');
});

test('Casa G3: suco de uva, suco em pó e concentrado não se confundem', () => {
  assert.equal(encaixaOferta('Suco de uva integral 1l', 'suco em po'), false, 'líquido não serve para o item em pó');
  assert.equal(encaixaOferta('Suco em pó de uva 25g', 'suco de uva'), false);
  assert.equal(encaixaOferta('Suco de uva integral 1l', 'suco de uva'), false, 'sem tamanho desejado, fica a conferir');
  assert.equal(encaixaOferta('Suco em pó refresco de laranja', 'suco em po'), false, 'sem medida informada nos dois lados não confirma');
  assert.equal(encaixaOferta('Suco concentrado de uva 500ml', 'suco'), false, 'concentrado não é o suco');
  assert.equal(encaixaOferta('Suco Detox Blessy Limão em Pó', 'suco em po'), false, 'detox é suplemento');
  assert.equal(outroTipo('suco em po', 'Suco Detox Blessy Limão em Pó'), 'suplemento');
});

test('Casa G3: duplicatas do encarte somem na tela (Temperada/Temperado, Clube Mais/MAIS)', () => {
  const estado = { ofertasMercado: { hist: [
    { loja: 'Fort Atacadista', produto: 'Ave Blesser Aurora Temperada Congelada kg', preco: 21.9, quando: Date.now() - 2000 },
    { loja: 'Fort Atacadista', produto: 'Ave Blesser Aurora Temperado Congelado kg', preco: 21.9, quando: Date.now() - 1000 },
    { loja: 'Fort Atacadista', produto: 'Ovos vermelhos bdj 20 un (clube)', preco: 12.9, quando: Date.now() - 2000 },
    { loja: 'Fort Atacadista', produto: 'Ovos Vermelhos bandeja c/ 20 un.', preco: 12.9, quando: Date.now() - 1000 },
  ] } };
  const { ofertas } = ofertasParaCasa(estado, []);
  assert.equal(ofertas.length, 2);
  assert.equal(ofertas.filter((o) => /Ave Blesser/.test(o.produto)).length, 1);
  assert.equal(ofertas.filter((o) => /Ovos/.test(o.produto)).length, 1);
});

test('Casa G3: oferta vira alerta só para o item da lista que ela serve', () => {
  const estado = { ofertasMercado: { hist: [
    { loja: 'Fort Atacadista', produto: 'Toalha umedecida kit 24', preco: 45.9, quando: Date.now() - 1000 },
    { loja: 'Fort Atacadista', produto: 'Suco de uva integral 1l', preco: 6.99, quando: Date.now() - 1000 },
    { loja: 'Fort Atacadista', produto: 'Risoto de frango 300g', preco: 8.5, quando: Date.now() - 1000 },
  ] } };
  const estoque = [{ nome: 'toalha umedecida', estado: 'acabou' }, { nome: 'suco em pó', estado: 'acabou' }, { nome: 'frango', estado: 'acabou' }];
  const { ofertas } = ofertasParaCasa(estado, estoque);
  const toalha = ofertas.find((o) => /Toalha/.test(o.produto));
  assert.deepEqual(toalha.itens, [], 'item sem tamanho desejado não vira reposição confirmada');
  assert.ok(toalha.alternativasConferir.some((x) => x.nome === 'toalha umedecida'), 'mas aparece como alternativa a conferir');
  const suco = ofertas.find((o) => /Suco de uva/.test(o.produto));
  assert.deepEqual(suco.itens, [], 'suco de uva não serve o item suco em pó');
  assert.ok(suco.itensDetalhe.every((x) => x.grau === 'incompativel'));
  const risoto = ofertas.find((o) => /Risoto/.test(o.produto));
  assert.deepEqual(risoto.itens, [], 'risoto não serve o item frango');
  assert.ok(risoto.itensDetalhe.every((x) => x.grau === 'incompativel'));
});

test('Casa UX05/UX06: identidade, marca e capacidade não viram preço errado', () => {
  const { casaProduto, melhorPara } = require('./apps-casa');
  const { outroTipo } = require('./tipo-produto');
  const M = require('./medida-preco');
  // ingrediente não é o produto; processado não é cru; suplemento não é refresco em pó
  assert.equal(casaProduto('Ovo', 'Macarrão Com Ovos Espaguete 500g'), false);
  assert.equal(casaProduto('Ovo', 'Ovos vermelhos 20 un'), true);
  assert.equal(outroTipo('peito de frango', 'Frango Desfiado Cozido 400g'), 'processado');
  assert.equal(outroTipo('suco em pó', 'Suco Verde 30 Doses'), 'suplemento');
  assert.equal(casaProduto('Papel higiênico 4 rolos', 'Papel Higiênico 96 rolos'), false);
  // marca cadastrada é exigência: Arrifana não vale como Heinz
  const produtos = [{ loja: 'shopee', produto: 'Arrifana Ketchup 1kg', preco: 12.5 },
    { loja: 'amazon', produto: 'Heinz Ketchup 1kg', preco: 18.9 }];
  assert.equal(melhorPara('Ketchup 1kg', produtos, { marca: 'Heinz' }).produto, 'Heinz Ketchup 1kg');
  assert.equal(melhorPara('Ketchup 1kg', produtos.slice(0, 1), { marca: 'Heinz' }), null);
  // saco de lixo 100 L é capacidade, não 100 litros de produto; kit 2x500 g tem total, pacote e kg
  assert.deepEqual(M.lerMedida('Saco de lixo 100 L'), { qtd: null, base: null, pacote: null, kit: false });
  assert.doesNotMatch(M.precoComMedida(124.10, 'Papel higiênico 96 rolos kit 96'), /litro|\/L/i);
  assert.match(M.precoComMedida(28.72, 'Café kit 2 x 500 g'), /R\$ 14,36 cada/);
  assert.match(M.precoComMedida(28.72, 'Café kit 2 x 500 g'), /R\$ 28,72 o kg/);
  assert.match(M.precoComMedida(0.0001, 'Café 1kg'), /menos de R\$ 0,01/);
});
