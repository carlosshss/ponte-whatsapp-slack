'use strict';
// T-0235/UX23 — acabamento e consistência: origem na grade, nomes de loja, falhas sem repetição e CSS da Casa.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarPrecosEstoque } = require('./precos-estoque');
const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const css = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');

test('UX23: acompanhamentos adicionais têm origem no cartão e filtro na mesma grade, sem cabeçalho solto', () => {
  const a = app();
  assert.match(a, /etiqueta\('Acompanhamento adicional', 'neutro'\)/);
  assert.match(a, /chave: 'origem', rotulo: 'Filtrar por origem'/);
  assert.match(a, /origem: acompanhamento \? 'acompanhamento' : 'lista'/);
  const precos = a.slice(a.indexOf('function precosDaCasa'), a.indexOf('function estadoPreco'));
  assert.doesNotMatch(precos, /el\('h3', \{ class: 'casa-titulo' \}, 'Acompanhamentos adicionais'/);
  // filtro de origem combina com os demais filtros (estado, busca, loja)
  assert.match(precos, /combina: \(l, v\) => l\.origem === v/);
  assert.match(precos, /origem: 'lista'/);
});

test('UX23: nomes de loja padronizados vêm do servidor e o painel nunca mostra mercadoLivre', () => {
  const a = app();
  assert.match(a, /const nomeLoja = /);
  assert.match(a, /Nome legível da loja/);
  // backend entrega lojaNome pronto (mapa único em links-compra)
  const estado = { precosEstoque: { migracaoCentavos1512: true, itens: {
    cafe: { nome: 'Café 500g', atual: { loja: 'mercadoLivre', titulo: 'Café Pilão 500g', preco: 22.9, em: Date.now() }, hist: [] },
  } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'Café 500g', estado: 'acabou' }], buscar: async () => null });
  assert.equal(P.painel()[0].lojaNome, 'Mercado Livre');
  // nenhum texto de interface interpola o id cru da loja sem passagem por nomeLoja/lojaNome
  assert.doesNotMatch(a, /'Online na mesma medida: ' \+ online\.map\(\(p\) => maiuscula\(p\.nome\) \+ ' ' \+ reais\(p\.preco\) \+ \(p\.precoReferencia \? ' \(' \+ p\.precoReferencia \+ '\)' : ''\)\)\.join/);
  assert.doesNotMatch(a, /\(l\.loja === 'mercadoLivre' \? 'Mercado Livre'/);
});

test('UX23: falha repetida da mesma fonte aparece uma vez só', async (t) => {
  // a rotina de preços só busca das 8h às 22h: relógio fixo ao meio-dia para o teste não depender da hora em que a fila roda
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-17T15:00:00Z') });
  const estado = {};
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'Feijão 1kg', estado: 'acabou' }],
    buscar: async () => null,
    buscarNosApps: async () => ({ melhor: null, responderam: 0, falharam: ['A tela do celular estava bloqueada', 'A tela do celular estava bloqueada', 'A tela do celular estava bloqueada'] }) });
  await P.tique();
  const r = estado.precosEstoque.itens.feijao_1kg || Object.values(estado.precosEstoque.itens)[0];
  assert.equal((r.erro.match(/A tela do celular estava bloqueada/g) || []).length, 1);
  const a = app();
  assert.match(a, /i\.erro && !String\(i\.situacao \|\| ''\)\.includes\(i\.erro\)/);
  // título que só repete o nome do produto não é mostrado duas vezes
  assert.match(a, /tituloDiferente/);
});

test('UX23: CSS da Casa cobre 320 a 1440 sem rolagem horizontal nem corte por letra', () => {
  const c = css();
  assert.match(c, /UX23: acabamento da Casa/);
  for (const px of [320, 360, 768, 1024, 1440]) assert.match(c, new RegExp('max-width: ' + px + 'px|min-width: ' + px + 'px'), String(px));
  assert.match(c, /\.cartao-preco, \.casa-oferta, \.casa-estoque-item, \.casa-pesquisa-apps \{ max-width: 100%; min-width: 0; \}/);
  assert.match(c, /\.cabeca-preco \{ display: flex; flex-wrap: wrap;/);
  assert.match(c, /word-break: normal/);
  // regras novas ficam limitadas aos componentes da Casa
  const novo = c.slice(c.indexOf('UX23: acabamento da Casa'));
  assert.doesNotMatch(novo, /(^|\n)\s*(body|html|main|button|input|select|\.cartao)\s*\{/);
});
