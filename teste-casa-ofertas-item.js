'use strict';
// f04/UX57 — ofertas da Casa orientadas à compra: um grupo por item em falta (melhor equivalente + alternativas a conferir),
// lista completa com filtros e paginação, data lida × validade anunciada, preço/pacote/frete uma vez só no cartão,
// e a ação de tamanho do pacote só no cartão do estoque. Fixtures anonimizadas; relógio fixo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { ofertasParaCasa } = require('./ofertas');
const { contagemCasa } = require('./contagem-casa');
const { criarExtras } = require('./extras');

const AGORA = Date.parse('2026-12-21T09:30:00-03:00');
const fonteApp = () => require('./painel-web-fonte').lerAppWeb();

// ---------- DOM mínimo em memória (mesmo do teste-casa-contagem.js) ----------
class No {
  constructor(tag, texto) { this.nodeType = texto !== undefined ? 3 : 1; this.tagName = String(tag || '').toUpperCase(); this._texto = texto; this.children = []; this.attrs = {}; this.className = ''; this.dataset = {}; this.hidden = false; this.value = ''; this.listeners = {}; this.parentNode = null; this.style = {};
    const self = this; this.classList = { add: (...c) => { self.className = [...new Set((self.className + ' ' + c.join(' ')).split(/\s+/).filter(Boolean))].join(' '); }, remove: (...c) => { self.className = self.className.split(/\s+/).filter((x) => x && !c.includes(x)).join(' '); }, contains: (c) => self.className.split(/\s+/).includes(c), toggle() {} }; }
  append(...xs) { for (const x of xs) { const n = typeof x === 'object' && x ? x : new No('#t', String(x)); n.parentNode = this; this.children.push(n); } }
  appendChild(n) { this.append(n); return n; }
  replaceChildren(...xs) { this.children = []; this.append(...xs); }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this); }
  replaceWith(n) { const p = this.parentNode; if (p) { p.children = p.children.map((c) => (c === this ? n : c)); n.parentNode = p; } }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); if (k === 'value') this.value = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  dispatchEvent() { return true; }
  focus() {} blur() {} select() {} showModal() {} close() {} reportValidity() { return true; }
  get textContent() { return this.nodeType === 3 ? this._texto : this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { if (this.nodeType === 3) this._texto = String(v); else { this.children = []; if (v !== '' && v != null) this.append(String(v)); } }
  todos(f, o = []) { for (const c of this.children) { if (c.nodeType === 1) { if (f(c)) o.push(c); c.todos(f, o); } } return o; }
  querySelectorAll(sel) { return this.todos(seletor(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest() { return null; }
}
function seletor(sel) {
  let m;
  if ((m = /^\[data-foco="([^"]+)"\]$/.exec(sel))) return (n) => n.attrs['data-foco'] === m[1];
  if ((m = /^\.([\w-]+)$/.exec(sel))) return (n) => n.classList.contains(m[1]);
  if ((m = /^([a-z0-9]+)$/i.exec(sel))) return (n) => n.tagName === m[1].toUpperCase();
  return () => false;
}
/** Carrega o app.js real num contexto isolado e devolve as funções de tela. */
/** Carrega o app.js real num contexto isolado e devolve as funções de tela. */
function carregarApp() {
  const ids = {};
  const document = { createElement: (t) => new No(t), createTextNode: (s) => new No('#t', String(s)), getElementById: (id) => ids[id] || (ids[id] = new No('div')),
    body: new No('body'), documentElement: new No('html'), visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null };
  const ctx = { document, location: { hash: '#casa/ofertas', href: 'http://x/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {},
    setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, clearInterval() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async () => { throw new Error('sem rede'); }, navigator: {}, requestAnimationFrame: () => 0, Event: class { constructor(t) { this.type = t; } },
    console, Intl, Date, Math, JSON, Map, Set, Promise, AbortSignal: { timeout: () => ({}) }, history: { replaceState() {} }, scrollTo() {}, innerWidth: 400 };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const fonte = fonteApp().replace(/\niniciar\(\);\s*$/, '\n');
  assert.notEqual(fonte, fonteApp(), 'o iniciar() final foi retirado só para o teste');
  vm.runInContext(fonte + '\n;globalThis.__tela = { ofertasDaCasa, cartaoPrecoDaLista, itemDoEstoque };', ctx);
  return ctx.__tela;
}
const texto = (nos) => [].concat(nos).flat(3).filter(Boolean).map((n) => n.textContent).join('\n');
const doTipo = (nos, tag) => [].concat(nos).flat(3).filter(Boolean).flatMap((n) => (n.nodeType === 1 ? [n, ...n.todos((x) => x.tagName === tag.toUpperCase())] : [])).filter((n) => n.tagName === tag.toUpperCase());
const porFoco = (nos, foco) => [].concat(nos).flat(3).filter(Boolean).flatMap((n) => (n.nodeType === 1 ? [n, ...n.todos((x) => x.attrs['data-foco'] === foco)] : [])).find((n) => n.attrs['data-foco'] === foco);
const disparar = (no) => { for (const f of no.listeners.input || []) f(); };

// ---------- fixtures (anonimizadas) ----------
const hist = (lista) => lista.map(([produto, preco, extra = {}], i) => ({ loja: 'Mercado Alfa', produto, preco, quando: AGORA - i * 1000, ...extra }));
const gerar = (estoque, linhas) => ofertasParaCasa({ ofertasMercado: { hist: hist(linhas) } }, estoque, AGORA);
const reais = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
const ocorrencias = (t, sub) => t.split(sub).length - 1;
const LOCAL_PADRAO = (o) => ({ ofertas: o.ofertas, porItem: o.porItem, fontes: o.fontes, ultimaLeitura: 0 });

test('a) porItem: melhor é a confirmada de melhor ranking; a candidata fica só em alternativas; item sem nada é semOferta', () => {
  const estoque = [{ nome: 'Leite 1L', estado: 'acabou' }, { nome: 'Sal', estado: 'acabando' }, { nome: 'Pão', estado: 'tem' }];
  const r = gerar(estoque, [['Leite Integral 1L', 6.5], ['Leite Teste 1L', 4.99], ['Leite 500ml', 2.99], ['Pão Fatiado 500g', 7]]);
  const leite = r.porItem.find((g) => g.nome === 'Leite 1L');
  assert.equal(r.ofertas[leite.melhor].produto, 'Leite Teste 1L', 'a mais barata por litro entre as confirmadas (índice em ofertas)');
  assert.ok(r.ofertas[leite.melhor].itens.includes('Leite 1L'));
  assert.deepEqual(leite.alternativas.map((i) => r.ofertas[i].produto), ['Leite 500ml']);
  assert.equal(leite.totalAlternativas, 1);
  assert.ok(!leite.alternativas.some((i) => r.ofertas[i].itens.includes('Leite 1L')), 'a confirmada não repete nas alternativas');
  assert.equal(leite.semOferta, false);
  const sal = r.porItem.find((g) => g.nome === 'Sal');
  assert.deepEqual({ melhor: sal.melhor, alternativas: sal.alternativas, totalAlternativas: sal.totalAlternativas, semOferta: sal.semOferta }, { melhor: null, alternativas: [], totalAlternativas: 0, semOferta: true });
  assert.ok(!r.porItem.some((g) => g.nome === 'Pão'), 'só itens em falta');
});

test('b) porItem: acabou, depois acabando e pouco; empate pelo nome', () => {
  const estoque = [{ nome: 'Zebra', estado: 'pouco' }, { nome: 'Beta', estado: 'acabando' }, { nome: 'Omega', estado: 'acabou' }, { nome: 'Alfa', estado: 'acabou' }, { nome: 'Ok', estado: 'tem' }, { nome: 'Alfa2', estado: 'acabando' }];
  const r = gerar(estoque, []);
  assert.deepEqual(r.porItem.map((g) => g.nome), ['Alfa', 'Omega', 'Alfa2', 'Beta', 'Zebra']);
  assert.deepEqual(r.porItem.map((g) => g.estado), ['acabou', 'acabou', 'acabando', 'acabando', 'pouco']);
});

test('c) arroz genérico × único arbóreo: alternativa a conferir, nunca melhor, itens ou confirmada na contagem', () => {
  const estoque = [{ nome: 'Arroz', estado: 'acabou' }];
  const r = gerar(estoque, [['Arroz Arbóreo 1kg', 14.9]]);
  const g = r.porItem[0];
  assert.equal(g.melhor, null);
  assert.equal(g.alternativas.length, 1);
  assert.equal(r.ofertas[g.alternativas[0]].produto, 'Arroz Arbóreo 1kg');
  assert.deepEqual(r.ofertas[0].itens, []);
  const cc = contagemCasa({ estoque, ofertas: r, agora: AGORA }).ofertas;
  assert.equal(cc.comConfirmada, 0);
  assert.equal(cc.comCandidata, 1);
});

test('d) painel: a seção por item vem antes de "Todas as ofertas" e o item em falta aparece sem paginar', () => {
  const tela = carregarApp();
  const estoque = [{ nome: 'Leite 1L', estado: 'acabou' }, { nome: 'Sal', estado: 'pouco' }];
  const irrelevantes = Array.from({ length: 60 }, (_, i) => ['Produto Aleatorio ' + i + ' 300g', 10 + i]);
  const r = gerar(estoque, [...irrelevantes, ['Leite Teste 1L', 4.99]]);
  const cc = contagemCasa({ estoque, ofertas: r, agora: AGORA });
  const t = texto(tela.ofertasDaCasa(LOCAL_PADRAO(r), null, [], null, cc));
  const iFaltam = t.indexOf('Para os itens em falta'), iTodas = t.indexOf('Todas as ofertas');
  assert.ok(iFaltam >= 0 && iTodas > iFaltam, 'seção por item antes da lista completa');
  const topo = t.slice(iFaltam, iTodas);
  assert.match(topo, /Leite 1L/i);
  assert.match(topo, /Melhor equivalente/);
  assert.match(topo, /Leite Teste 1L/i);
  assert.match(topo, /Sem oferta local/, 'Sal não tem oferta');
  assert.match(t, /1 de 2 itens em falta têm oferta local confirmada/, 'o resumo da UX56 continua');
});

test('d2) alternativas a conferir ficam numa dobra separada, com a contagem', () => {
  const tela = carregarApp();
  const estoque = [{ nome: 'Leite 1L', estado: 'acabou' }];
  const r = gerar(estoque, [['Leite Teste 1L', 4.99], ['Leite 500ml', 2.99]]);
  const raiz = tela.ofertasDaCasa(LOCAL_PADRAO(r), null, [], null, contagemCasa({ estoque, ofertas: r, agora: AGORA }));
  const dobras = doTipo(raiz, 'details');
  const alt = dobras.find((d) => /Alternativas a conferir \(1\)/.test(d.textContent));
  assert.ok(alt, 'dobra "Alternativas a conferir (1)"');
  assert.match(alt.textContent, /Leite 500ml/i);
  const grupo = doTipo(raiz, 'div').find((d) => d.classList.contains('casa-oferta-grupo'));
  assert.ok(!/Melhor equivalente[\s\S]*Leite 500ml[\s\S]*Alternativas/.test(grupo.textContent.replace(alt.textContent, '')), 'a alternativa não aparece fora da dobra');
});

test('e) modo todas, filtro por loja e paginação continuam: 50 ofertas, 24 por página', () => {
  const tela = carregarApp();
  const linhas = Array.from({ length: 50 }, (_, i) => ['Produto Aleatorio ' + i + ' 300g', 10 + i, { loja: i < 10 ? 'Mercado Beta' : 'Mercado Alfa' }]);
  const r = ofertasParaCasa({ ofertasMercado: { hist: linhas.map(([produto, preco, ex], i) => ({ produto, preco, quando: AGORA - i * 1000, ...ex })) } }, [], AGORA);
  assert.equal(r.ofertas.length, 50);
  assert.deepEqual(r.porItem, []);
  const raiz = tela.ofertasDaCasa(LOCAL_PADRAO(r), null, [], null, contagemCasa({ estoque: [], ofertas: r, agora: AGORA }));
  const artigos = () => doTipo(raiz, 'article').length;
  assert.equal(artigos(), 24, 'primeira página: 24');
  assert.match(texto(raiz), /50 resultados · 1–24/);
  assert.match(texto(raiz), /Página 1 de 3/);
  const filtro = porFoco(raiz, 'ofertas-filtro');
  assert.ok(filtro, 'filtro por loja existe');
  filtro.value = 'Mercado Beta'; disparar(filtro);
  assert.equal(artigos(), 10, 'filtro por loja reduz a lista');
  assert.match(texto(raiz), /10 resultados/);
});

test('f) o cartão mostra preço, pacote e frete uma vez só', () => {
  const tela = carregarApp();
  const estoque = [{ nome: 'Leite 1L', estado: 'acabou' }];
  const r = gerar(estoque, [['Leite Teste 1L', 4.99]]);
  const o = r.ofertas[0];
  const raiz = tela.ofertasDaCasa(LOCAL_PADRAO(r), null, [], null, contagemCasa({ estoque, ofertas: r, agora: AGORA }));
  const artigo = doTipo(raiz, 'article').find((a) => /Leite Teste 1L/i.test(a.textContent));
  const t = artigo.textContent;
  assert.equal(ocorrencias(t, reais(o.preco)), 1, 'o preço aparece uma vez: ' + t);
  assert.equal(ocorrencias(t, 'Pacote:'), 1);
  assert.equal(ocorrencias(t.toLowerCase(), 'frete'), 1, 'frete uma vez: ' + t);
  assert.match(t, /Frete: não informado/, 'frete desconhecido nunca é grátis');
  assert.doesNotMatch(t, /grátis/);
  assert.doesNotMatch(t, /Cálculo:/, 'sem condição nem kit, o cálculo não acrescenta nada');
  // frete conhecido: o total com frete aparece (e só ele)
  const comFrete = gerar(estoque, [['Leite Teste 1L', 4.99, { frete: 5 }]]);
  const t2 = texto(doTipo(tela.ofertasDaCasa(LOCAL_PADRAO(comFrete), null, [], null, null), 'article').find((a) => /Leite Teste 1L/i.test(a.textContent)));
  assert.equal(ocorrencias(t2, reais(4.99)), 1);
  assert.match(t2, /Total: R\$\s9,99 \(com frete\)/);
  // promoção condicional: o cálculo acrescenta (condição não garantida)
  const cond = gerar(estoque, [['Leite Teste 1L Leve 3 Pague 2', 4.99]]);
  const t3 = texto(doTipo(tela.ofertasDaCasa(LOCAL_PADRAO(cond), null, [], null, null), 'article')[0]);
  assert.match(t3, /Cálculo:/);
});

test('g) "Lida em" separado de "Validade anunciada"; sem validade diz "Validade não anunciada"', () => {
  const tela = carregarApp();
  const estoque = [];
  const r = gerar(estoque, [['Produto Com Validade 300g', 9.9, { validade: '2026-12-31' }], ['Produto Sem Validade 300g', 8.8]]);
  const raiz = tela.ofertasDaCasa(LOCAL_PADRAO(r), null, [], null, null);
  const cartoes = doTipo(raiz, 'article').map((a) => a.textContent);
  const com = cartoes.find((c) => /Com Validade/i.test(c)), sem = cartoes.find((c) => /Sem Validade/i.test(c));
  assert.match(com, /Lida em \d{2}\/\d{2}\/\d{4}/);
  assert.match(com, /Validade anunciada: até 31\/12\/2026/);
  assert.match(com, /Validade informada na origem/);
  assert.doesNotMatch(com, /Validade não anunciada/);
  assert.match(sem, /Lida em /);
  assert.match(sem, /Validade não anunciada \(fica 48 h\)/);
  assert.match(sem, /Observada na origem por 48 h — não é validade anunciada/);
  assert.doesNotMatch(sem, /Validade anunciada: /);
});

test('h) cartão de preço sem botões de tamanho: aponta para a Lista e estoque, e o cartão do estoque tem a ação', () => {
  const tela = carregarApp();
  const cartao = tela.cartaoPrecoDaLista({ nome: 'toalha umedecida', estadoCotacao: 'a_confirmar', situacao: 'Tamanho a confirmar', preco: null,
    embalagemAConfirmar: true, embalagemOpcoes: [{ qtd: 80, un: 'un', rotulo: '80 un' }, { qtd: 400, un: 'un', rotulo: '400 un' }] });
  const t = texto(cartao);
  assert.match(t, /Tamanho do pacote a confirmar · Definir na Lista e estoque/);
  assert.equal(doTipo(cartao, 'button').filter((b) => /80 un|400 un/.test(b.textContent)).length, 0, 'sem botões de tamanho');
  const link = doTipo(cartao, 'a').find((a) => a.attrs.href === '#casa/estoque');
  assert.ok(link, 'link para o item na Lista e estoque');
  // backend: o estoque expõe as opções; o cartão do estoque mostra a ação
  const estado = { extras: { estoque: { 'toalha umedecida': { estado: 'acabou' } } }, mercadoProd: { compras: [] },
    precosEstoque: { itens: { 'toalha umedecida': { nome: 'toalha umedecida', hist: [{ titulo: 'Toalha Umedecida 80 un Baby Teste', preco: 8.99, em: 1, dia: '2026-12-01' }] } } } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const [base] = extras.listaEstoque();
  const item = extras.infoEstoque()[base.nome];
  assert.equal(item.definirPacoteQtd, true);
  assert.deepEqual(item.embalagemOpcoes, [{ qtd: 80, un: 'un', rotulo: '80 un' }]);
  assert.equal(Object.getOwnPropertyDescriptor(item, 'embalagemAConfirmar'), undefined);
  const card = tela.itemDoEstoque(item, 'estoque-toalha');
  assert.match(texto(card), /Definir pacote e quantidade/);
  const botoes = doTipo(card, 'button').filter((b) => /80 un/.test(b.textContent));
  assert.equal(botoes.length, 1, 'a ação de tamanho está no cartão do estoque');
  // item com pacote conhecido não ganha opções
  estado.extras.estoque['toalha umedecida'].qtdPacote = 80; estado.extras.estoque['toalha umedecida'].unPacote = 'un';
  assert.equal(Object.values(extras.infoEstoque())[0].embalagemOpcoes, undefined);
});

test('i) item com 300 candidatas: só 6 índices, total real, e o payload quase não cresce', () => {
  const estoque = [{ nome: 'Leite 1L', estado: 'acabou' }];
  const linhas = Array.from({ length: 300 }, (_, i) => ['Leite Marca' + i + ' 500ml', 3 + i / 100]);
  const r = gerar(estoque, linhas);
  const g = r.porItem[0];
  assert.equal(g.alternativas.length, 6);
  assert.equal(g.totalAlternativas, 300);
  assert.ok(g.alternativas.every((i) => Number.isInteger(i) && r.ofertas[i].alternativasConferir.some((x) => x.nome === 'Leite 1L')));
  const { porItem, ...semPorItem } = r;
  const extra = JSON.stringify(r).length - JSON.stringify(semPorItem).length;
  assert.ok(extra <= 1024 * r.porItem.length, 'porItem ocupa ' + extra + ' bytes para ' + r.porItem.length + ' item(ns)');
  // o painel mostra a nota com o total real
  const t = texto(carregarApp().ofertasDaCasa(LOCAL_PADRAO(r), null, [], null, null));
  assert.match(t, /Alternativas a conferir \(300\)/);
  assert.match(t, /Mostrando as 6 primeiras de 300/);
});

test('L10: sem oferta para o item, nenhuma compra é sugerida', () => {
  const tela = carregarApp();
  const estoque = [{ nome: 'Sal', estado: 'acabou' }];
  const r = gerar(estoque, []);
  const oferta = tela.ofertasDaCasa(LOCAL_PADRAO(r), null, [], null, contagemCasa({ estoque, ofertas: r, agora: AGORA }));
  assert.doesNotMatch(texto(oferta), /Melhor equivalente/);
  assert.match(texto(oferta), /Nenhum mercado|Sem oferta|Nenhuma oferta/i);
});
