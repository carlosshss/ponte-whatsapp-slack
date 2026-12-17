'use strict';
// T-0235/UX43 — organização por decisão: três seções, cartões com pacote/total/unitário/frete, sem botão solto e acessibilidade.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const css = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');

test('UX43: Casa mantém três seções e subrotas sem dashboard paralelo', () => {
  const a = app();
  const destinos = a.slice(a.indexOf('casa: ['), a.indexOf('aspirador:'));
  for (const r of ['lista', 'estoque', 'lotes', 'recorrencia', 'ofertas', 'precos', 'compras', 'carrinho', 'links', 'encomendas', 'orcamento', 'economia']) assert.ok(destinos.includes("'" + r + "'"), r);
  assert.match(a, /subsecoes\('casa'.*'Lista e estoque'.*'Ofertas e preços'.*'Compras e entregas'/s);
});

test('UX43: cartões de oferta e preço mostram pacote, total, preço unitário e frete em posição previsível', () => {
  const a = app();
  const of = a.slice(a.indexOf('function ofertasDaCasa'), a.indexOf('function cartaoPrecoDaLista'));
  for (const t of ['Pacote: ', 'Preço unitário:', 'Total: ', 'Frete: ']) assert.ok(of.includes(t), t);
  const card = a.slice(a.indexOf('function cartaoPrecoDaLista'), a.indexOf('function precosDaListaDeCompras'));
  for (const t of ['Pacote: ', 'Preço unitário:', 'Total: ', 'Frete: ']) assert.ok(card.includes(t), t);
  assert.match(a, /quadroAppsLojas\(x\.appsLojas\)[\s\S]{0,260}precosDaCasa\(estoque/, 'estado antes de 24 cartões');
});

test('UX43: ação principal previsível e demais ações dentro da ficha', () => {
  const a = app();
  const item = a.slice(a.indexOf('function itemDoEstoque'), a.indexOf('function estoqueDaCasa'));
  assert.match(item, /botoes-principais[\s\S]{0,120}principal/);
  assert.match(item, /dobra\('gerir-estoque-'/);
  const card = a.slice(a.indexOf('function cartaoPreco('), a.indexOf('function painelPosCompraP3'));
  assert.match(card, /rodape-preco/);
  assert.match(card, /Pôr no estoque/);
  assert.match(card, /Juntar/);
});

test('UX43: CSS explícito para 320–1440, títulos sem corte, foco/toque e ocultos não focáveis', () => {
  const c = css();
  for (const px of [320, 360, 390, 430, 768, 1024, 1440]) assert.match(c, new RegExp(String(px)), String(px));
  assert.match(c, /overflow-wrap: anywhere/);
  assert.match(c, /min-height: 44px/);
  assert.match(c, /#conteudo\[data-aba="casa"\] details:not\(\[open\]\) > :not\(summary\) \{ display: none !important; \}/);
  assert.match(c, /:focus-visible/);
  assert.match(c, /prefers-color-scheme: dark/);
  assert.match(c, /data-tema="claro"/);
  assert.match(c, /data-tema="escuro"/);
});
