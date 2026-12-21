'use strict';
// Casa/f01 etapa 5 (UX54) — ranking e cálculo: só a mesma identidade e base disputam; frete desconhecido não é grátis;
// centavos inteiros; desempate fixo; kit só quando a quantidade justifica; cobertura parcial; promoção condicional.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('./ranking');
const A = require('./apps-casa');
const { comparar } = require('./compras-comparacao');
const { otimizarCesta } = require('./cesta-comparador');

const arroz = (preco, extra = {}) => ({ loja: 'amazon', produto: 'Arroz Tio Fulano 1kg', preco, ...extra });

test('ranking: frete nulo, zero e positivo', () => {
  assert.deepEqual(R.freteDe({ frete: 0 }), { estado: 'gratis', centavos: 0 });
  assert.deepEqual(R.freteDe({ frete: 12.5 }), { estado: 'conhecido', centavos: 1250 });
  for (const f of [null, undefined, '', 'x', -1, NaN]) assert.equal(R.freteDe({ frete: f }).estado, 'a_confirmar', String(f));
  const c = R.avaliarOferta(arroz(10));
  assert.equal(c.frete.estado, 'a_confirmar');
  assert.equal(c.total, null, 'sem frete conhecido não há total de compra');
  assert.equal(R.avaliarOferta(arroz(10, { frete: 0 })).total, 1000);
  assert.equal(R.avaliarOferta(arroz(10, { frete: 7.9 })).total, 1790);
});

test('ranking: frete desconhecido não ganha de oferta com frete conhecido', () => {
  const semFrete = arroz(10, { loja: 'a' }), gratis = arroz(11, { loja: 'b', frete: 0 });
  assert.equal(R.escolher([semFrete, gratis]), gratis);
  assert.equal(R.escolher([gratis, semFrete]), gratis, 'a ordem de entrada não muda o resultado');
  // frete positivo entra na conta: 10 + 5 não é mais barato que 12 grátis
  const caro = arroz(10, { loja: 'a', frete: 5 }), ok = arroz(12, { loja: 'b', frete: 0 });
  assert.equal(R.escolher([caro, ok]), ok);
  // pela porta do melhor preço da Casa
  const melhor = A.melhorPara('Arroz 1kg', [semFrete, gratis], { item: { nome: 'Arroz 1kg' } });
  assert.equal(melhor.loja, 'b');
});

test('ranking: arredondamento em centavos e preço unitário', () => {
  assert.equal(R.centavos(0.1 + 0.2), 30);
  assert.equal(R.centavos(8.99), 899);
  assert.equal(R.centavos(1.005), 101);
  const c = R.avaliarOferta({ loja: 'x', produto: 'Toalha Umedecida 80 un', preco: 8.99 });
  assert.equal(c.preco, 899);
  assert.equal(c.unitario.centavos, 11, '8,99 / 80 = R$ 0,1124 → 11 centavos');
  assert.equal(c.unitario.rotulo, 'unidade');
  const tres = R.avaliarOferta({ loja: 'x', produto: 'Sabonete 85g', preco: 0.1 }, { necessidade: { qtd: 255, base: 'g' } });
  assert.equal(tres.pacotes, 3);
  assert.equal(tres.custo, 30, '3 × 0,10 = 30 centavos exatos, sem 0,30000000000000004');
});

test('ranking: preço do pacote, unitário e custo para a necessidade', () => {
  const c = R.avaliarOferta({ loja: 'x', produto: 'Arroz Tio Fulano 1kg', preco: 6.5, frete: 0 }, { necessidade: { qtd: 3000, base: 'g' } });
  assert.equal(c.preco, 650);
  assert.equal(c.unitario.centavos, 650);
  assert.equal(c.unitario.rotulo, 'kg');
  assert.equal(c.pacotes, 3);
  assert.equal(c.custo, 1950);
  assert.equal(c.total, 1950);
});

test('ranking: 5 g não compete com 1 kg pelo preço bruto', () => {
  const sache = { loja: 'a', produto: 'Chocolate em pó 5g', preco: 1.5 }, kg = { loja: 'b', produto: 'Chocolate em pó 1kg', preco: 25 };
  assert.equal(R.ordenar([sache, kg])[0].oferta, kg, 'R$ 300/kg x R$ 25/kg');
  // anúncio sem medida não disputa com os medidos: fica "a conferir" no fim, mesmo sendo mais barato no bruto
  const semMedida = { loja: 'c', produto: 'Chocolate em pó', preco: 1 };
  const r = R.ordenar([semMedida, kg, sache]);
  assert.equal(r[0].oferta, kg);
  assert.equal(r.at(-1).oferta, semMedida);
  assert.equal(r.at(-1).aConferir, true);
  assert.equal(R.escolher([semMedida, kg, sache]), kg);
});

test('ranking: desempate determinístico', () => {
  const a = arroz(10, { loja: 'amazon', frete: 0 }), b = arroz(10, { loja: 'mercadoLivre', frete: 0 }), c = arroz(10, { loja: 'shopee', frete: 0 });
  for (const ordem of [[a, b, c], [c, b, a], [b, c, a], [b, a, c]]) assert.deepEqual(R.ordenar(ordem).map((x) => x.oferta.loja), ['amazon', 'mercadoLivre', 'shopee']);
  // compras-comparacao e cesta também
  const o = (loja) => ({ loja, titulo: 'Ventilador', marca: 'A', preco: 10000, frete: 0, taxas: 0 });
  const ref = { titulo: 'Ventilador', marca: 'A' };
  assert.deepEqual(comparar(ref, [o('shopee'), o('amazon')]).itens.map((x) => x.oferta.loja), ['amazon', 'shopee']);
  assert.deepEqual(comparar(ref, [o('amazon'), o('shopee')]).itens.map((x) => x.oferta.loja), ['amazon', 'shopee']);
  const of = (loja) => ({ loja, produto: 'Arroz 1kg', preco: 7, qtdLiquida: 1, unidade: 'kg', frete: 0 });
  const t1 = otimizarCesta([{ nome: 'Arroz 1kg', qtd: 1, qtdLiquida: 1, unidade: 'kg' }], [of('shopee'), of('amazon')]);
  const t2 = otimizarCesta([{ nome: 'Arroz 1kg', qtd: 1, qtdLiquida: 1, unidade: 'kg' }], [of('amazon'), of('shopee')]);
  assert.equal(t1.escolhas[0].loja, 'amazon');
  assert.equal(t2.escolhas[0].loja, 'amazon');
});

test('ranking: kit só quando a quantidade justifica', () => {
  const avulso = { loja: 'a', produto: 'Papel Higiênico 4 rolos', preco: 8 }, kit = { loja: 'b', produto: 'Papel Higiênico Kit 12 rolos', preco: 18, kit: true };
  // o kit é mais barato por rolo, mas o dono precisa de 4: não é recomendado
  assert.equal(R.ordenar([avulso, kit], { necessidade: { qtd: 4, base: 'un' } })[0].oferta, avulso);
  assert.equal(R.escolher([avulso, kit]), avulso, 'sem necessidade informada, kit nunca vence');
  assert.equal(R.avaliarOferta(kit, { necessidade: { qtd: 4, base: 'un' } }).kitJustificado, false);
  // precisando de 12, o kit vale
  assert.equal(R.avaliarOferta(kit, { necessidade: { qtd: 12, base: 'un' } }).kitJustificado, true);
  assert.equal(R.ordenar([avulso, kit], { necessidade: { qtd: 12, base: 'un' } })[0].oferta, kit);
});

test('ranking: promoção condicional só vale quando a condição é cumprida', () => {
  const leve = { loja: 'a', produto: 'Arroz Tio Fulano 1kg', preco: 9, condicao: 'leve 3 pague 2' };
  const comum = { loja: 'b', produto: 'Arroz Tio Fulano 1kg', preco: 8 };
  assert.deepEqual(R.condicaoDe(leve), { tipo: 'leve_pague', leve: 3, pague: 2, texto: 'leve 3 pague 2' });
  // precisando de 1 kg a promoção não vale: o preço comum vence
  assert.equal(R.avaliarOferta(leve, { necessidade: { qtd: 1000, base: 'g' } }).condicional, true);
  assert.equal(R.ordenar([leve, comum], { necessidade: { qtd: 1000, base: 'g' } })[0].oferta, comum);
  // precisando de 3 kg paga 2: 9 × 2 = 18 contra 8 × 3 = 24
  const c3 = R.avaliarOferta(leve, { necessidade: { qtd: 3000, base: 'g' } });
  assert.equal(c3.custo, 1800);
  assert.equal(c3.condicional, false);
  assert.equal(R.ordenar([leve, comum], { necessidade: { qtd: 3000, base: 'g' } })[0].oferta, leve);
  // "acima de R$ X": só com o valor mínimo; "primeiro pedido" não é verificável; "no app" é só informação
  assert.equal(R.avaliarOferta({ loja: 'a', produto: 'Arroz 1kg', preco: 9, condicao: 'acima de R$ 100' }).condicional, true);
  assert.equal(R.avaliarOferta({ loja: 'a', produto: 'Arroz 1kg', preco: 9, condicao: 'no app' }).condicional, false);
  const primeiro = { loja: 'a', produto: 'Arroz Tio Fulano 1kg', preco: 5, condicao: 'primeiro pedido' };
  assert.equal(R.escolher([primeiro, comum]), comum, 'preço de primeiro pedido não vence o preço comum');
  assert.equal(R.escolher([primeiro]), primeiro, 'sozinho, continua aparecendo (marcado condicional)');
});

test('ranking: cobertura parcial nunca vira total de compra nem vence por ser mais barata', () => {
  const lojas = R.rankearLojas({
    mercadoA: [{ nome: 'arroz', custo: 600, frete: { estado: 'gratis', centavos: 0 } }, { nome: 'feijão', custo: 700, frete: { estado: 'gratis', centavos: 0 } }],
    mercadoB: [{ nome: 'arroz', custo: 650, frete: { estado: 'gratis', centavos: 0 } }, { nome: 'feijão', custo: 720, frete: { estado: 'gratis', centavos: 0 } }, { nome: 'café', custo: 2200, frete: { estado: 'gratis', centavos: 0 } }],
  }, ['arroz', 'feijão', 'café']);
  assert.equal(lojas[0].loja, 'mercadoB', 'cobre 3 de 3');
  assert.equal(lojas[0].completo, true);
  assert.equal(lojas[0].total, 3570);
  assert.equal(lojas[1].totalParcial, true);
  assert.deepEqual(lojas[1].faltam, ['café']);
  // frete desconhecido: o total da loja fica nulo, não é somado como zero
  const semFrete = R.rankearLojas({ x: [{ nome: 'arroz', custo: 600, frete: { estado: 'a_confirmar', centavos: null } }], y: [{ nome: 'arroz', custo: 650, frete: { estado: 'gratis', centavos: 0 } }] }, ['arroz']);
  assert.equal(semFrete[0].loja, 'y');
  assert.equal(semFrete[1].total, null);
  assert.equal(semFrete[1].freteDesconhecido, true);
});
