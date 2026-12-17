'use strict';
// G6 — experiência de uso e acessibilidade: temas claro/escuro, alvos de 44px, foco preservado,
// avisos anunciados (aria-live) e filtros que quebram linha em vez de cortar texto.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');
const html = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'index.html'), 'utf8');
const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');

test('Casa G6: claro e escuro valem nos dois, escolhido ou automático', () => {
  const c = css();
  assert.match(c, /:root\[data-tema="escuro"\]/);
  assert.match(c, /:root\[data-tema="claro"\]/);
  assert.match(c, /@media \(prefers-color-scheme: dark\)/);
  assert.match(c, /color-scheme: dark/);
});

test('Casa G6: os alvos de toque têm pelo menos 44px em todas as telas da Casa', () => {
  const c = css();
  assert.match(c, /button, \.bt \{[^}]*min-height: 44px/);
  assert.match(c, /input, textarea \{[^}]*min-height: 44px/);
  assert.match(c, /select \{[^}]*min-height: 44px/);
  assert.match(c, /summary \{ cursor: pointer; min-height: 44px/);
  assert.match(c, /\.subnav a:not\(\.bt\) \{[^}]*min-height: 44px/);
  assert.match(c, /\.nav-principal a \{[^}]*min-height: 48px/);
  assert.match(c, /\.atalho \{[^}]*min-height: 53px/);
  assert.match(c, /\.formulario-casa input\[type='date'\] \{ min-height: 44px; \}/);
  // nada de alvo de Casa encolhido para toque impreciso
  assert.doesNotMatch(c, /\.tres button \{[^}]*min-height: (?:[0-3][0-9]|40)px/);
});

test('Casa G6: larguras de 390 a 1366 têm a tela adaptada, sem filtro cortando texto', () => {
  const c = css();
  // celular estreito (<=380/390), celular (<=590/600), tablet (<=780) e desktop largo (1220)
  assert.match(c, /@media \(max-width: 380px\)/);
  assert.match(c, /@media \(max-width: 590px\)/);
  assert.match(c, /@media \(max-width: 780px\)/);
  assert.match(c, /max-width: 1220px/);
  // os filtros e as abas quebram linha; nada de largura fixa espremendo o texto
  assert.match(c, /\.paginas \{[^}]*flex-wrap: wrap/);
  assert.match(c, /\.casa-nav \{ flex-wrap: wrap; \}/);
  assert.match(c, /\.subnav \{ display: flex; flex-wrap: wrap/);
  assert.match(c, /\.botoes \{ display: flex; flex-wrap: wrap/);
  assert.match(c, /\.ferramentas \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(11rem, \.45fr\) auto/);
  assert.match(c, /@media \(max-width: 600px\) \{[\s\S]*?\.ferramentas \{ grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/);
});

test('Casa G6: avisos são anunciados e o foco volta para onde o dono estava', () => {
  const h = html();
  assert.match(h, /id="recado" role="status" aria-live="polite"/);
  const a = app();
  // ação pronta: o recado anuncia; a tela redesenha e devolve o foco pelo mesmo data-foco
  assert.match(a, /recado\.textContent = texto/);
  assert.match(a, /const proximo = \[\.\.\.principal\.querySelectorAll\('\[data-foco\]'\)\]\.find/);
  assert.match(a, /destino\?\.focus\(\{ preventScroll: true \}\)/);
  // erro de fonte anunciado de imediato
  assert.match(a, /role: 'alert'/);
  assert.match(a, /role: 'status'/);
  // navegação por teclado visível em tudo
  assert.match(css(), /:where\(button, a, summary, input, textarea, pre\):focus-visible \{ outline: 2px solid var\(--ok\)/);
});

test('Casa UX02/UX15: cartões de preço e oferta quebram em linhas próprias, sem clipping em 320px', () => {
  const c = css();
  assert.match(c, /\.preco-topo \{ display: grid; grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(c, /\.preco-topo \.preco-principal, \.casa-oferta strong, \.cartao-preco strong \{[^}]*white-space: normal/);
  assert.match(c, /\.casa-oferta \.linha, \.cartao-preco \.linha \{ display: grid; grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(c, /\.casa-oferta \.nome, \.cartao-preco \.nome[^}]*overflow-wrap: break-word; word-break: normal/);
  assert.match(c, /@media \(max-width: 340px\)/);
  const a = app();
  // ofertas e preços ficam antes do quadro técnico de fontes
  const casa = a.slice(a.indexOf('function abaCasa'), a.indexOf('/** Data curta de Brasília'));
  assert.ok(casa.indexOf('quadroAppsLojas(x.appsLojas)') < casa.indexOf('precosDaCasa(estoque'), 'estado dos apps antes da grade');
});
