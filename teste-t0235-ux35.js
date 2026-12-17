'use strict';
// T-0235/UX35 — arquitetura visual global da Casa: título único, escopo CSS, foco e estados.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const css = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');

test('UX35: topo da Casa usa título único com resumo real e não repete parágrafo genérico', () => {
  const a = app();
  assert.match(a, /const DESCRICAO_CASA = 'O que falta, onde compensa e o que já foi comprado\.'/);
  assert.match(a, /const resumoCasa = \[faltamCasa \+ \(faltamCasa === 1 \? ' item em falta' : ' itens em falta'\)/);
  assert.match(a, /cab\.setAttribute\('aria-description', DESCRICAO_CASA\)/);
  assert.doesNotMatch(a, /classe: 'suave casa-proposito'/);
  assert.doesNotMatch(a, /const proposito = \{/);
  assert.match(a, /principal\.dataset\.aba = aba/);
});

test('UX35: CSS da Casa é escopado por aba, com toque, foco, tabular, tabela rolável e compromissos de largura', () => {
  const c = css();
  for (const seletor of [
    '#conteudo[data-aba="casa"]',
    '#conteudo[data-aba="casa"] :where(button, .bt, summary, input, select, textarea) { min-height: 44px; }',
    '#conteudo[data-aba="casa"] :where(button, .bt, summary, a, input, select, textarea):focus-visible',
    '#conteudo[data-aba="casa"] .valor,',
    '#conteudo[data-aba="casa"] .casa-matriz-rolagem { overflow-x: auto;',
    '#conteudo[data-aba="casa"] [hidden],',
    '#conteudo[data-aba="casa"] details:not([open]) > :not(summary) { display: none !important; }',
    '@media (max-width: 360px)',
    'min-width: 1024px',
  ]) assert.ok(c.includes(seletor), seletor);
  assert.doesNotMatch(c, /\.casa-proposito/);
  // regras novas não usam seletor global de h1/h2/button fora do escopo da Casa
  const bloco = c.slice(c.indexOf('/* UX35:'));
  assert.doesNotMatch(bloco, /^\s*(h1|h2|h3|button|a|input|select|textarea|table|details)\s*\{/m);
});

test('UX35: rotas da Casa e dobras mantêm chaves por item e navegação acessível', () => {
  const a = app();
  for (const rota of ['casa', 'casa/lista', 'casa/estoque', 'casa/ofertas', 'casa/precos', 'casa/compras', 'casa/carrinho', 'casa/links', 'casa/lotes', 'casa/recorrencia', 'casa/orcamento', 'casa/economia', 'casa/encomendas', 'casa/carrinho/:id']) {
    const parte = rota.split('/')[1];
    if (parte && parte !== ':id') assert.ok(a.includes("'" + parte + "'"), rota);
  }
  assert.match(a, /function dobra\(chave, titulo, \.\.\.conteudo\) \{/);
  assert.match(a, /const d = el\('details', \{ open: abertos\.has\(chave\)/);
  assert.match(a, /'data-dobra': chave/);
  assert.match(a, /function destinoAtual\(\)/);
  assert.match(a, /if \(!ABAS\.some\(\(\[k\]\) => k === aba\)\) return \['hoje', ''\]/);
  assert.match(a, /const destino = proximo \|\| document\.getElementById\(sec \+ '-titulo'\) \|\| principal\.querySelector\('h1'\)/);
  assert.match(a, /if \(alvo && aba === 'hoje'\) alvo\.scrollIntoView/);
});
