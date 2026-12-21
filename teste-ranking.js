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

// ---- exibição: pacote, unitário e custo para a necessidade (servidor → painel e WhatsApp) ----
test('exibição: texto do cálculo diz pacote, unitário, custo e frete (desconhecido nunca é grátis)', () => {
  const c = (extra, op) => R.textoCalculo(R.avaliarOferta({ loja: 'x', produto: 'Café Torrado 500g', preco: 12.5, ...extra }, op));
  assert.equal(c({}, { pacotes: 3 }), 'pacote R$ 12,50 (500 g) · R$ 25,00 por kg · 3 pacotes: R$ 37,50 · frete a confirmar');
  assert.equal(c({ frete: 0 }, { pacotes: 1 }), 'pacote R$ 12,50 (500 g) · R$ 25,00 por kg · 1 pacote: R$ 12,50 · frete grátis');
  assert.equal(c({ frete: 7.9 }, { pacotes: 2 }), 'pacote R$ 12,50 (500 g) · R$ 25,00 por kg · 2 pacotes: R$ 25,00 · + R$ 7,90 de frete = R$ 32,90');
  assert.match(c({}), /1 pacote \(quantidade necessária não informada\): R\$ 12,50 · frete a confirmar/);
  assert.match(c({ condicao: 'primeiro pedido' }, { pacotes: 1 }), /condição: primeiro pedido \(não garantida\)/);
});

test('exibição: lista de compras e painel usam a necessidade real (pacotes sugeridos) ou dizem que é 1 pacote', (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const { criarPrecosEstoque } = require('./precos-estoque');
  const agora = Date.parse('2026-12-21T13:00:00Z');
  const estado = { precosEstoque: { itens: {
    cafe: { nome: 'cafe', atual: { loja: 'amazon', titulo: 'Café Torrado 500g', preco: 12.5, em: agora }, hist: [] },
    arroz: { nome: 'arroz', atual: { loja: 'amazon', titulo: 'Arroz 1kg', preco: 24.9, frete: 0, em: agora }, hist: [] },
  } } };
  const itens = [
    { nome: 'cafe', qtdPacote: 500, unPacote: 'g', estado: 'acabou', qtd: 0, minimo: 3 },
    { nome: 'arroz', qtdPacote: 1, unPacote: 'kg', estado: 'acabou', qtd: 0, minimo: 1 },
  ];
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => itens, buscar: async () => null });
  const t = P.textoLista();
  assert.match(t, /cafe.*3 pacotes: R\$ 37,50 · frete a confirmar/i, 'necessidade real: 3 pacotes do café');
  assert.match(t, /arroz.*R\$ 24,90 por kg.*frete grátis/i);
  assert.match(t, /Estimativa do que já tem preço \(2 de 2\): \*R\$ 62,40\*/);
  const card = P.painel().find((i) => i.nome === 'cafe');
  assert.equal(card.calculo.pacotes, 3);
  assert.equal(card.calculo.custo, 3750);
  assert.equal(card.calculo.total, null, 'frete desconhecido: sem total de compra');
  assert.match(card.calculoTexto, /3 pacotes: R\$ 37,50/);
  // plano do mês em centavos, com o mesmo cálculo
  const plano = P.planoMensal({ dias: 30 }).itens.find((i) => i.nome === 'cafe');
  assert.equal(plano.custo, 37.5);
  assert.match(plano.calculo, /pacote R\$ 12,50/);
});

test('exibição: oferta local leva o cálculo do servidor e o painel mostra', (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const { ofertasParaCasa } = require('./ofertas');
  const agora = Date.parse('2026-12-21T13:00:00Z');
  const { ofertas } = ofertasParaCasa({ ofertasMercado: { hist: [{ produto: 'Arroz Tio Fulano 1kg', loja: 'Fort Atacadista', preco: 6.5, quando: agora }] } }, [{ nome: 'Arroz 1kg', estado: 'acabou' }], agora);
  assert.match(ofertas[0].calculoTexto, /pacote R\$ 6,50 \(1 kg\) · R\$ 6,50 por kg · 1 pacote \(quantidade necessária não informada\): R\$ 6,50 · frete a confirmar/);
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /'Cálculo: ' \+ o\.calculoTexto/);
  assert.match(app, /'Para a necessidade: ' \+ i\.calculoTexto/);
});

test('L02: cartão do app, oferta e lista mostram o resumo e o cálculo recebidos', t => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const { carregarApp, texto, comClasse } = require('./painel-dom-fixture');
  const app = carregarApp().ctx;
  const encartes = 'Encartes: 4 lidos, 12 páginas';
  const quadro = app.quadroAppsLojas({ apps: [{ nome: 'Loja', mercado: true, encartes }] });
  assert.equal(texto(comClasse(quadro, 'casa-app-encartes')), encartes);
  const oferta = { nome: 'Arroz', produto: 'Arroz 1 kg', loja: 'Fort', quando: now, preco: 10, origem: 'app', calculoTexto: '2 pacotes por R$ 20,00', calculo: { condicional: true } };
  assert.match(texto(app.ofertasDaCasa({ ofertas: [oferta] })), /Cálculo: 2 pacotes por R\$ 20,00/);
  assert.match(texto(app.cartaoPrecoDaLista(oferta)), /Para a necessidade: 2 pacotes por R\$ 20,00/);
});

test('L17: variante errada e oferta vencida mais baratas não ganham', t => {
  const agora = Date.parse('2026-12-21T13:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  const item = { nome: 'Arroz integral 1kg', qtd: 1, qtdLiquida: 1, unidade: 'kg' };
  const atual = { loja: 'A', produto: item.nome, preco: 12, frete: 0, unidade: 'kg', qtdLiquida: 1 };
  const antiga = { ...atual, preco: 4, validade: '2026-12-20' };
  const errado = { ...atual, produto: 'Arroz branco 1kg', preco: 3 };
  assert.equal(A.melhorPara(item.nome, [errado, atual], { item }).preco, 12);
  assert.equal(otimizarCesta([item], [antiga, atual], { agora }).escolhas[0].preco, 12);
});

test.todo('L17: deslocamento maior que a economia não justifica dividir a cesta', t => {
  const agora = Date.parse('2026-12-21T13:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  const nomes = ['Arroz 1kg','Feijão 1kg'];
  const lista = nomes.map(nome => ({ nome, qtd: 1, qtdLiquida: 1, unidade: 'kg' }));
  const porLoja = {}, ofertas = [];
  for (const [loja, precos] of [['A',[600,710]],['B',[620,700]]]) {
    porLoja[loja] = nomes.map((nome,i) => ({ nome, custo: precos[i], frete: { estado: 'gratis', centavos: 0 } }));
    nomes.forEach((produto,i) => ofertas.push({ loja, produto, preco: precos[i]/100, local: true, unidade: 'kg', qtdLiquida: 1 }));
  }
  const lojas = R.rankearLojas(porLoja, nomes);
  assert.deepEqual(lojas.map(x => x.total), [1310,1320]);
  const { opcoes } = otimizarCesta(lista, ofertas, { agora, deslocamento: 5 });
  assert.equal(opcoes.umaLoja.total, 13.1);
  assert.equal(opcoes.menorCusto.lojas, 1);
});
