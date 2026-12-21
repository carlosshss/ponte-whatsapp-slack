'use strict';
// T-0235/UX19 — comparação de ofertas só com identidade, marca, tipo e medida comprovados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ofertasParaCasa } = require('./ofertas');
const { melhorPara, motivoIncompativel } = require('./apps-casa');

function ofertasDe(produtos) {
  const estado = { ofertasMercado: { hist: produtos.map((p) => ({ loja: 'Fort Atacadista', produto: p, preco: 10, quando: Date.now(), grupo: 'link' })) } };
  return ofertasParaCasa(estado, [{ nome: 'Peito de frango', estado: 'acabou' }]).ofertas;
}

test('UX19/C02: cru/natural não é comparado com cozido/desfiado', () => {
  assert.equal(motivoIncompativel({ nome: 'Peito de frango' }, 'Frango Desfiado Cozido Vapza 400g'), 'produto diferente (processado)');
  const ofertas = ofertasDe(['Frango Desfiado Cozido Vapza 400g', 'Peito de Frango Cru 1 kg']);
  const cozido = ofertas.find((o) => /Desfiado/.test(o.produto));
  const cru = ofertas.find((o) => /Cru/.test(o.produto));
  assert.deepEqual(cozido.itens, [], 'cozido não serve para peito de frango');
  assert.deepEqual(cru.itens, [], 'sem medida desejada não confirma reposição');
  assert.ok(cru.alternativasConferir.some((x) => x.nome === 'Peito de frango' && x.grau === 'conferir'));
  const comprovado = ofertasParaCasa({ ofertasMercado: { hist: [{ loja: 'Fort Atacadista', produto: 'Peito de Frango Cru 1 kg', preco: 10, quando: Date.now() }] } }, [{ nome: 'Peito de frango 1kg', estado: 'acabou' }]).ofertas[0];
  assert.deepEqual(comprovado.itens, ['Peito de frango 1kg']);
});

test('UX19/C03/C05: marca exigida e kit maior fora da comparação útil', () => {
  assert.equal(melhorPara('Ketchup 1kg', [{ loja: 'shopee', produto: 'Ketchup Arrifana 1kg', preco: 12.5 }], { marca: 'Heinz' }), null);
  const estado = { ofertasMercado: { hist: [
    { loja: 'Fort Atacadista', produto: 'Ketchup Arrifana 1kg', preco: 12.5, quando: Date.now(), grupo: 'link' },
    { loja: 'Fort Atacadista', produto: 'Papel Higiênico 96 rolos 20m', preco: 124.1, quando: Date.now(), grupo: 'link' },
    { loja: 'Fort Atacadista', produto: 'Café 500g', preco: 13.98, quando: Date.now(), grupo: 'link' },
  ] } };
  const estoque = [{ nome: 'Ketchup 1kg', marca: 'Heinz', estado: 'acabou' }, { nome: 'Papel higiênico 4 rolos', estado: 'acabou' }, { nome: 'Café 500g', estado: 'acabou' }];
  const { ofertas } = ofertasParaCasa(estado, estoque);
  assert.deepEqual(ofertas.find((o) => /Arrifana/.test(o.produto)).itens, [], 'marca diferente não marca "Na lista"');
  assert.deepEqual(ofertas.find((o) => /96 rolos/.test(o.produto)).itens, [], 'kit de 96 não serve pacote de 4');
  assert.deepEqual(ofertas.find((o) => /Café 500g/.test(o.produto)).itens, ['Café 500g']);
  // Café em kit 2x500g não vira a mesma cotação de Café 500g, mas tem preço legível
  assert.match(melhorPara('Café', [{ loja: 'shopee', produto: 'Café Kit 2 x 500g', preco: 28.72, kit: true }]).produto, /Kit 2 x 500g/);
  assert.equal(melhorPara('Café 500g', [{ loja: 'shopee', produto: 'Café Kit 2 x 500g', preco: 28.72, kit: true }]), null);
});

test('UX19: comparador online só usa base de medida comprovadamente igual', () => {
  const app = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.match(app, /function baseDaMedida/);
  assert.match(app, /function comparacaoOnlineDaOferta/);
  assert.match(app, /cmp\.mesmaMedida/);
  assert.match(app, /Há cotação online — confira/);
  // não basta o nome bater e existir preço: a função compara a base antes de dizer "na mesma medida"
  const ofertas = app.slice(app.indexOf('function ofertasDaCasa'), app.indexOf('function cartaoPrecoDaLista'));
  assert.doesNotMatch(ofertas, /Online na mesma medida: ' \+ online\.map/);
  assert.match(ofertas, /comparacaoOnlineDaOferta\(o, p\)/);
  // filtros e cobertura usam estados da cotação, não só preco != null
  const precos = app.slice(app.indexOf('function precosDaCasa'), app.indexOf('function estadoPreco'));
  // >>> UX56 TROCA 5 (decisão do dono, 21/12/2026) — início
  // Antes: /estadoCotacao === 'compativel'/, /estadoCobertura\(i\) === 'incompativel'/, /estadoCobertura\(i\) === 'kit'/ em precosDaCasa
  // garantia preservada por: teste-casa-contagem.js 'UX56 a' (precedência dos baldes: incompatível e kit fora de confirmados) e 'UX56 b2'.
  assert.match(precos, /cp\.incompativeis/);
  assert.match(precos, /cp\.kits/);
  assert.match(precos, /cp\.confirmados/);
  // <<< UX56 TROCA 5 — fim
  // >>> UX56 TROCA 5b (decisão do dono, 21/12/2026) — início
  // Antes: assert.match(app, /estadoCotacao === 'anterior' \? 'conferir'/);
  // garantia preservada por: teste-casa-contagem.js 'UX56 i' (item com preço anterior renderizado na grade cai em "conferir", nunca em "oferta").
  assert.match(app, /anterior: 'conferir'/);
  // <<< UX56 TROCA 5b — fim
  assert.match(app, /Produto incompatível/);
});
