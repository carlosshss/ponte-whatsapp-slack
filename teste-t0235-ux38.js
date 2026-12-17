'use strict';
// T-0235/UX38 — ofertas locais: identidade antes de medida, mesma decisão em todos os consumidores.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ofertasParaCasa, classificarOferta, encaixaOferta } = require('./ofertas');

const agora = Date.parse('2026-12-17T12:00:00-03:00');
const anuncios = [
  'MOLHO TOMATE HEINZ 240G',
  'Lava Roupas Girando Sol 4Kg Pó',
  'SALGADINHO SENSE+MILHO 150G',
  'Rosquinha de Coco 140g',
  'Bombom Sortido 106g',
];
const itens = [
  { nome: 'Feijão 1kg', estado: 'acabou' },
  { nome: 'Ketchup 1kg', marca: 'Heinz', estado: 'acabou' },
  { nome: 'Tapioca 1kg', estado: 'acabou' },
];

test('UX38: cartesiana de anúncios diferentes x itens não cria vínculo por kg/unidade', () => {
  for (const produto of anuncios) for (const item of itens) {
    assert.equal(classificarOferta(produto, item).grau, 'incompativel', produto + ' x ' + item.nome);
    assert.equal(encaixaOferta(produto, item), false, produto + ' x ' + item.nome);
  }
  const hist = anuncios.map((produto, i) => ({ loja: 'Fort Atacadista', produto, preco: 10 + i, quando: agora - i }));
  const { ofertas } = ofertasParaCasa({ ofertasMercado: { hist } }, itens, agora);
  for (const o of ofertas) {
    assert.deepEqual(o.itens, [], 'nada confirmado por engano: ' + o.produto);
    assert.equal(o.itensDetalhe.length, 0, 'detalhe não pode listar incompatível/alternativa de outro produto: ' + o.produto);
    assert.equal(o.alternativasConferir.length, 0, o.produto);
  }
});

test('UX38: identidade igual antes da medida; tamanho diferente vira mesma base e pacote exato confirma', () => {
  const molho = { nome: 'Molho de tomate 300g', estado: 'acabou' };
  const base = classificarOferta('Molho de Tomate 240g', molho);
  assert.equal(base.grau, 'mesma_base');
  assert.equal(encaixaOferta('Molho de Tomate 240g', molho), false, '240g não é o pacote de 300g');
  const exato = classificarOferta('Molho de Tomate 300g', molho);
  assert.equal(exato.grau, 'mesma_embalagem');
  assert.equal(encaixaOferta('Molho de Tomate 300g', molho), true);
  // dois anúncios de grammar/variante diferente não são ligados só por kg
  assert.equal(classificarOferta('Arroz Integral 1kg', { nome: 'Arroz' }).grau, 'conferir');
  assert.equal(encaixaOferta('Arroz Integral 1kg', { nome: 'Arroz' }), false);
  assert.equal(classificarOferta('Café Solúvel 40g', { nome: 'Café torrado 500g' }).grau, 'incompativel');
});

test('UX38: motivo distingue tamanho desejado não definido de medida ausente no anúncio', () => {
  const frango = classificarOferta('Peito de Frango 400g', { nome: 'Peito de frango' });
  assert.equal(frango.grau, 'conferir');
  assert.match(frango.motivo, /Tamanho desejado não definido/i);
  assert.doesNotMatch(frango.motivo, /medida não confirmada no anúncio/i);
  assert.equal(classificarOferta('Peito de Frango 400g', { nome: 'Peito de frango' }).grau, 'conferir');
  const arroz = classificarOferta('Arroz', { nome: 'Arroz 1kg' });
  assert.equal(arroz.grau, 'conferir');
  assert.match(arroz.motivo, /Medida do anúncio não informada/i);
  // item com variante confirmada e peito cru: identidade ok, medida explícita
  assert.notEqual(classificarOferta('Peito de Frango Cru 400g', { nome: 'Peito de frango' }).grau, 'incompativel');
});

test('UX38: ofertasParaCasa usa a mesma decisão em itens, detalhes, alternativas e filtro', () => {
  const hist = [
    { loja: 'Fort Atacadista', produto: 'Molho de Tomate 240g', preco: 4.99, quando: agora },
    { loja: 'Fort Atacadista', produto: 'MOLHO TOMATE HEINZ 240G', preco: 5.49, quando: agora - 1 },
    { loja: 'Fort Atacadista', produto: 'Ketchup Heinz 1kg', preco: 17.9, quando: agora - 2 },
  ];
  const estoque = [{ nome: 'Molho de tomate 300g', estado: 'acabou' }, { nome: 'Ketchup 1kg', marca: 'Heinz', estado: 'acabou' }];
  const { ofertas } = ofertasParaCasa({ ofertasMercado: { hist } }, estoque, agora);
  const molho = ofertas.find((o) => o.produto === 'Molho de Tomate 240g');
  assert.deepEqual(molho.itens, [], 'mesma base não entra como reposição confirmada');
  assert.equal(molho.itensDetalhe.length, 1);
  assert.equal(molho.itensDetalhe[0].grau, 'mesma_base');
  assert.equal(molho.alternativasConferir.length, 1);
  assert.deepEqual(molho.itens.map((x) => x), molho.itensDetalhe.filter((x) => x.grau === 'mesma_embalagem').map((x) => x.nome));
  const ketchup = ofertas.find((o) => /Ketchup Heinz/.test(o.produto));
  assert.deepEqual(ketchup.itens, ['Ketchup 1kg']);
  const heinz240 = ofertas.find((o) => /HEINZ 240G/.test(o.produto));
  assert.deepEqual(heinz240.itens, [], 'molho Heinz 240g não é ketchup 1kg');
  assert.ok(!heinz240.itensDetalhe.some((x) => x.nome === 'Ketchup 1kg'), 'Heinz 240g não vira ketchup 1kg');
});

test('UX38: texto local e plano não recomendam anúncio de identidade errada', () => {
  const fs = require('node:fs'), path = require('node:path');
  const app = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  const comp = app.slice(app.indexOf('function comparacaoOnlineDaOferta'), app.indexOf('function ofertasDaCasa'));
  assert.match(comp, /identidade|identidadeAnuncios|mesmaIdentidade/);
  assert.match(comp, /p\.conflitos|conflitos/);
  const of = app.slice(app.indexOf('function ofertasDaCasa'), app.indexOf('function cartaoPrecoDaLista'));
  assert.match(of, /candidat/i);
});
