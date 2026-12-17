'use strict';
// T-0235/UX28 — ofertas locais: grau de equivalência, reposição primeiro, validade real e comparação online honesta.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { classificarOferta, ofertasParaCasa } = require('./ofertas');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');

test('UX28: classificarOferta separa mesma embalagem, mesma base, conferir e incompatível', () => {
  assert.equal(classificarOferta('Leite Integral 1L', { nome: 'Leite 1 litro' }).grau, 'mesma_embalagem');
  assert.equal(classificarOferta('Leite 500ml', { nome: 'Leite 1 litro' }).grau, 'mesma_base');
  assert.equal(classificarOferta('Arroz 5kg', { nome: 'Arroz 1kg' }).grau, 'mesma_base');
  assert.equal(classificarOferta('Café Moído 500g', { nome: 'Café solúvel em refil' }).grau, 'incompativel');
  assert.equal(classificarOferta('Ovo de plástico', { nome: 'Ovo' }).grau, 'incompativel');
  assert.equal(classificarOferta('Ketchup Arrifana 1kg', { nome: 'Ketchup 1kg', marca: 'Heinz' }).grau, 'incompativel');
  assert.equal(classificarOferta('Produto sem medida', { nome: 'Produto sem medida' }).grau, 'conferir');
  const frango = classificarOferta('Peito de Frango Cru 1 kg', { nome: 'Peito de frango' });
  assert.notEqual(frango.grau, 'incompativel', 'cru compatível com peito de frango');
});

test('UX28: ofertasParaCasa guarda detalhe por item, medida, validade e não repete R$ de 1kg', () => {
  const agora = Date.now();
  const estado = { ofertasMercado: { hist: [
    { loja: 'Fort Atacadista', produto: 'Café Moído 500g', preco: 16.99, quando: agora },
    { loja: 'Fort Atacadista', produto: 'Leite 500ml', preco: 2.99, quando: agora },
    { loja: 'Fort Atacadista', produto: 'Molho de Tomate 10x300g', preco: 26.5, quando: agora - 1000 },
    { loja: 'Fort Atacadista', produto: 'Arroz 1kg', preco: 9.9, quando: agora },
    { loja: 'Fort Atacadista', produto: 'PALETA CORDEIROS CONG KG', preco: 79.9, quando: agora },
  ] } };
  const estoque = [
    { nome: 'Café solúvel em refil', estado: 'acabou' },
    { nome: 'Leite 1 litro', estado: 'acabou' },
    { nome: 'Molho de tomate', estado: 'acabou' },
    { nome: 'Arroz 1kg', estado: 'acabou' },
  ];
  const v = ofertasParaCasa(estado, estoque, agora);
  const por = (re) => v.ofertas.find((o) => re.test(o.produto));
  assert.deepEqual(por(/Café Moído/).itens, [], 'solúvel não aceita moído');
  assert.equal(por(/Café Moído/).itensDetalhe.length, 0);
  assert.equal(por(/Leite 500ml/).itensDetalhe[0].grau, 'mesma_base');
  assert.equal(por(/Arroz 1kg/).medida.base, 'g');
  assert.equal(por(/Arroz 1kg/).precoReferencia, '', '1 kg não repete o mesmo R$');
  assert.equal(por(/PALETA/).precoReferencia, '');
  assert.equal(por(/Molho/).validade, undefined);
  assert.equal(por(/Molho/).semValidade, true);
  const comVal = ofertasParaCasa({ ofertasMercado: { hist: [{ loja: 'Fort Atacadista', produto: 'Arroz 5kg', preco: 24.9, quando: agora, validade: '2999-01-01' }] } }, [], agora).ofertas[0];
  assert.equal(comVal.semValidade, false);
  assert.equal(comVal.itens.length, 0, 'molho/arroz de outra embalagem não vira correspondência exata');
});

test('UX28: comparador online distingue mesma embalagem, mesma base, anterior e conferir', () => {
  const a = app();
  const comp = a.slice(a.indexOf('function comparacaoOnlineDaOferta'), a.indexOf('function ofertasDaCasa'));
  assert.match(comp, /tipo: 'anterior'/);
  assert.match(comp, /tipo: 'mesma_base_embalagem_diferente'/);
  assert.match(comp, /tipo: 'conferir'/);
  assert.match(comp, /mesmaMedida: true, tipo: 'mesma_embalagem'/);
  const of = a.slice(a.indexOf('function ofertasDaCasa'), a.indexOf('function cartaoPrecoDaLista'));
  for (const texto of ['itens em falta têm oferta local', 'Onde encontrar:',
    'mesmo produto e embalagem', 'Mesma base, embalagem diferente', 'não é a mesma embalagem; compare total e por unidade',
    'Cotação online anterior (referência, não é preço atual nem economia)', 'Há cotação online — confira',
    'Validade informada na origem', 'Observada na origem por 48 h — não é validade anunciada',
    'Alternativa a conferir', 'Ver preços de ']) assert.ok(of.includes(texto), texto);
  assert.match(of, /rascunhos\.has\('ofertas-necessidade'\)/);
  assert.match(of, /chave: 'necessidade'/);
  assert.match(of, /\['lista', 'Reposição confirmada'\]/);
  assert.match(of, /rascunhos\.set\('ofertas-necessidade', 'lista'\)/);
  assert.doesNotMatch(of, /rascunhos\.set\('ofertas-filtro', 'lista'\)/, 'filtro de loja não recebe valor de necessidade');
  assert.match(of, /comparacaoOnlineDaOferta\(o, p\)/);
  assert.match(of, /map\(\(x\) => x\.nome\)\.join/);
  assert.doesNotMatch(of, /Também encontrado/);
});

test('UX49: comparador real não confunde variantes, embalagens diferentes ou cotação anterior', () => {
  const a = app();
  const vm = require('node:vm');
  const codigo = a.slice(a.indexOf('function baseDaMedida'), a.indexOf('function ofertasDaCasa'));
  const ctx = {};
  vm.runInNewContext(codigo + '; this.comparar = comparacaoOnlineDaOferta;', ctx);
  const local = { produto: 'Ketchup Heinz 1kg', unitario: 15, un: 'kg', medida: { base: 'g', qtd: 1000 } };
  const online = { titulo: 'Ketchup Heinz 1000g', preco: 17, estadoCotacao: 'compativel', precoUsavel: true,
    unitario: { valor: 17, rotulo: 'kg' }, medida: { base: 'g', qtd: 1000 } };
  assert.equal(ctx.comparar(local, online).tipo, 'mesma_embalagem');
  assert.equal(ctx.comparar(local, { ...online, titulo: 'Ketchup Heinz 500g', medida: { base: 'g', qtd: 500 } }).tipo, 'mesma_base_embalagem_diferente');
  assert.equal(ctx.comparar(local, { ...online, titulo: 'Ketchup Arrifana 1kg' }).tipo, 'conferir');
  assert.equal(ctx.comparar(local, { ...online, estadoCotacao: 'anterior' }).tipo, 'anterior');
  assert.equal(ctx.comparar(local, { ...online, precoUsavel: false }), null);
  const arroz = { ...local, produto: 'Arroz integral 1kg' };
  assert.equal(ctx.comparar(arroz, { ...online, titulo: 'Arroz branco 1kg' }).tipo, 'conferir');
});
