'use strict';
// T-0235/UX21 — da lista ao planejamento: cotação com idade, próximo passo, carrinho explícito e idempotente.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarCompras } = require('./compras');

function montar(estado, estoque) {
  const extras = { listaEstoque: () => estoque };
  return criarCompras({ estado, salvarEstado() {}, extras, mercado: null, contas: null, navegador: null });
}

test('UX21: item do carrinho explicita quantidade, pacote e total parcial; sem preço não vira zero', () => {
  const agora = Date.now();
  const estado = { compras: { seq: 2, revisao: 1, itens: [
    { id: 1, nome: 'Café 500g', qtd: 3, oferta: { loja: 'amazon', nome: 'Café Torrado Pilão 500g', preco: 1000, leitura: agora, url: 'https://www.amazon.com.br/dp/B0X' } },
    { id: 2, nome: 'Arroz 1kg', qtd: 2, oferta: null },
  ], pedidos: [] } };
  const compras = montar(estado, [{ nome: 'Café 500g', estado: 'acabou' }, { nome: 'Arroz 1kg', estado: 'acabou' }]);
  const c = compras.carrinho();
  const cafe = c.itens.find((i) => i.nome === 'Café 500g');
  assert.equal(cafe.quantidadePedida, 3);
  assert.equal(cafe.precoPacote, 1000);
  assert.equal(cafe.totalParcial, 3000);
  assert.equal(cafe.previsto, 3000);
  const arroz = c.itens.find((i) => i.nome === 'Arroz 1kg');
  assert.equal(arroz.previsto, null, 'sem oferta fica a definir, não zero');
  assert.equal(c.semPreco, 1);
  assert.equal(c.subtotal, 3000, 'subtotal conhecido soma só o que tem preço');
  assert.equal(c.total, null, 'total final só com todos os preços confirmados');
});

test('UX21: anúncio incompatível no carrinho não vira custo', () => {
  const agora = Date.now();
  const estado = { compras: { seq: 1, revisao: 1, itens: [
    { id: 1, nome: 'Ketchup 1kg', qtd: 1, oferta: { loja: 'shopee', nome: 'Ketchup Arrifana 1kg', preco: 1250, leitura: agora } },
  ], pedidos: [] } };
  const c = montar(estado, [{ nome: 'Ketchup 1kg', marca: 'Heinz', estado: 'acabou' }]).carrinho();
  assert.equal(c.itens[0].previsto, null);
  assert.match(c.itens[0].ofertaIncompativel, /marca/);
  assert.equal(c.subtotal, 0);
  assert.equal(c.semPreco, 1);
});

test('UX21: importar duas vezes não duplica e item a caminho fica fora', () => {
  const estoque = [{ nome: 'cafe', estado: 'acabou', qtd: 0, minimo: 1 }, { nome: 'arroz', estado: 'acabou', qtd: 0, minimo: 1 }];
  const estado = { extras: { estoque: {} }, compras: { seq: 0, revisao: 0, itens: [], pedidos: [
    { id: 'p1', itens: [{ id: 1, nome: 'cafe', qtd: 2, oferta: { loja: 'amazon', referencia: 'cafe', preco: 1000, url: 'https://www.amazon.com.br/dp/B012345678' } }],
      // Decisão do dono 21/12/2026: pedido sem leitura não é "a caminho"; fixture com leitura de envio (antes: anotado sem leitura)
      registros: [{ id: 'r1', loja: 'amazon', numero: 'AMZ1', situacao: 'anotado', em: Date.now(), leituraLoja: { situacao: 'confirmed', envio: 'shipped', pagamentos: ['approved'], em: Date.now() - 60000 } }] },
  ] } };
  const compras = montar(estado, estoque);
  const r1 = compras.acao({ acao: 'importar', revisao: 0 });
  assert.equal(r1.ok, true);
  assert.deepEqual(estado.compras.itens.map((i) => i.nome), ['arroz']);
  const r2 = compras.acao({ acao: 'importar', revisao: estado.compras.revisao });
  assert.equal(r2.ok, true);
  assert.match(r2.texto, /Nada novo/);
  assert.equal(estado.compras.itens.length, 1, 'segunda importação não duplica');
});

test('UX21: lista mostra idade/estado da cotação e caminhos sem disparar busca duplicada', () => {
  const app = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  // item em falta mostra leitura e leva ao preço já conhecido e às ofertas sem iniciar nova busca
  assert.match(app, /const verPrecos = cotacao \? el\('a', \{ href: '#casa\/precos'/);
  assert.match(app, /Preço anterior: /);
  assert.match(app, /leitura ' \+ quandoLeitura\(naLista\.quando\)/);
  assert.match(app, /Voltar ao item/);
  assert.match(app, /Quantidade a comprar: ' \+ i\.qtd/);
  assert.match(app, /cust[a-z]* por pacote|pacote ' \+ reais/);
  assert.match(app, /total parcial/);
  assert.doesNotMatch(app, /rascunhos\.delete\('ofertas-busca'\)/);
});
