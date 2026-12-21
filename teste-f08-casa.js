'use strict';
// f08 etapa 3 — Casa em 3 telas (O que falta, Onde comprar, Compras): texto e estrutura da tela real (app-*.js) em vm.
// Os números vêm do payload (contagens, porItem); a tela só mostra. Fixtures anonimizadas, relógio fixo, sem rede.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { ofertasParaCasa } = require('./ofertas');
const { contagemCasa } = require('./contagem-casa');

const AGORA = Date.parse('2026-12-21T09:30:00-03:00');
const fonteApp = () => require('./painel-web-fonte').lerAppWeb();

// ---------- DOM mínimo em memória (mesmo do teste-casa-ofertas-item.js) ----------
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
function carregarApp(hash = '#casa/falta') {
  const ids = {};
  const document = { createElement: (t) => new No(t), createTextNode: (s) => new No('#t', String(s)), getElementById: (id) => ids[id] || (ids[id] = new No('div')),
    body: new No('body'), documentElement: new No('html'), visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null };
  const ctx = { document, location: { hash, href: 'http://x/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {},
    setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, clearInterval() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async () => { throw new Error('sem rede'); }, navigator: {}, requestAnimationFrame: () => 0, Event: class { constructor(t) { this.type = t; } },
    console, Intl, Date, Math, JSON, Map, Set, Promise, AbortSignal: { timeout: () => ({}) }, history: { replaceState() {} }, scrollTo() {}, innerWidth: 400 };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const fonte = fonteApp().replace(/\niniciar\(\);\s*$/, '\n');
  assert.notEqual(fonte, fonteApp(), 'o iniciar() final foi retirado só para o teste');
  vm.runInContext(fonte + '\n;globalThis.__tela = { abaCasa, destinoAtual, rascunhos, abertos };', ctx);
  return { ...ctx.__tela, ctx, definir: (codigo) => vm.runInContext(codigo, ctx) };
}
const nos = (x) => [].concat(x).flat(Infinity).filter(Boolean);
const texto = (x) => nos(x).map((n) => n.textContent).join('\n');
const doTipo = (x, tag) => nos(x).flatMap((n) => (n.nodeType === 1 ? [n, ...n.todos((y) => y.tagName === tag.toUpperCase())] : [])).filter((n) => n.tagName === tag.toUpperCase());
const comClasse = (x, c) => nos(x).flatMap((n) => (n.nodeType === 1 ? [n, ...n.todos((y) => y.classList.contains(c))] : [])).filter((n) => n.classList.contains(c));
const clicar = (no) => { for (const f of no.listeners.click || []) f({ currentTarget: no, ctrlKey: false }); };

// ---------- fixtures (anonimizadas) ----------
const hist = (lista) => lista.map(([produto, preco, extra = {}], i) => ({ loja: 'Mercado Alfa', produto, preco, quando: AGORA - i * 1000, ...extra }));
const ESTOQUE = [
  { nome: 'Leite 1L', estado: 'acabou', qtd: 0, minimo: 2 },
  { nome: 'Sal', estado: 'pouco', qtd: 1, minimo: 2 },
  { nome: 'Arroz 5kg', estado: 'tem', qtd: 4, minimo: 1 },
  { nome: 'Café', estado: 'tem', qtd: 3, minimo: 1 },
];
const IRRELEVANTES = Array.from({ length: 60 }, (_, i) => ['Produto Aleatorio ' + i + ' 300g', 10 + i]);
function payload() {
  const r = ofertasParaCasa({ ofertasMercado: { hist: hist([...IRRELEVANTES, ['Leite Teste 1L', 4.99], ['Leite 500ml', 2.99]]) } }, ESTOQUE, AGORA);
  const cc = contagemCasa({ estoque: ESTOQUE, ofertas: r, agora: AGORA });
  const dia = { estoque: ESTOQUE, precos: [], precosDaLista: [], contagens: cc, ofertasLocais: { ofertas: r.ofertas, porItem: r.porItem, fontes: r.fontes, ultimaLeitura: 0 },
    entregas: { lista: [], contagem: { total: 0, aCaminho: 0, atrasados: 0, semStatus: 0 } }, linksCompra: [], lidoEm: AGORA };
  return { d: { dia, encomendas: [], maisCompra: [], avisos: [] }, cc, r };
}
const ROTULO_ABA = (arvore) => doTipo(arvore, 'a').filter((a) => a.attrs['aria-current'] === 'page').map((a) => a.textContent);

const rotulos = (arvore) => doTipo(arvore, 'nav').flatMap((n) => doTipo(n, 'a')).map((a) => a.textContent.replace(/\d+$/, ''));
const dobras = (arvore) => doTipo(arvore, 'details');
const tituloDaDobra = (d) => d.children[0].textContent;
const aberta = (d) => d.attrs.open !== undefined;

test('f08 casa a) O que falta: uma linha por item (nome, situação em texto, ação principal) e o texto técnico só no bloco Detalhes', () => {
  const { d } = payload();
  const app = carregarApp();
  const tela = app.abaCasa(d, 'falta', '', '');
  assert.deepEqual(rotulos(tela), ['O que falta', 'Onde comprar', 'Compras']);
  assert.deepEqual(ROTULO_ABA(tela).map((t) => t.replace(/\d+$/, '')), ['O que falta']);
  const linhas = comClasse(tela, 'casa-linha-item');
  assert.equal(linhas.length, ESTOQUE.length, 'um elemento por item do estoque');
  const visiveis = linhas.filter((l) => !l.hidden);
  assert.deepEqual(visiveis.map((l) => comClasse(l, 'casa-linha-topo')[0].children[0].textContent).sort(), ['Leite 1L', 'Sal'], 'filtro padrão: só o que falta repor');
  for (const l of visiveis) {
    const topo = comClasse(l, 'casa-linha-topo')[0], acao = comClasse(l, 'casa-linha-acao')[0];
    assert.match(topo.textContent, /Acabou|Acabando/, 'situação em texto, não só cor');
    assert.ok(acao && [...doTipo(acao, 'a'), ...doTipo(acao, 'button')].length === 1, 'uma ação principal dentro da ficha');
    assert.doesNotMatch(topo.textContent + acao.textContent, /Quantidade disponível|Embalagem|mínimo/, 'sem texto técnico na linha');
    const det = doTipo(l, 'details').find((x) => tituloDaDobra(x) === 'Detalhes');
    assert.ok(det && !aberta(det), 'Detalhes recolhido');
    assert.match(det.textContent, /Quantidade disponível/, 'o texto técnico mora dentro de Detalhes');
    assert.ok(!l.children.filter((c) => c !== det && !doTipo(c, 'details').includes(det)).some((c) => /Quantidade disponível/.test(c.textContent)), 'e em nenhum outro lugar da linha');
  }
  const acaoDe = (nome) => doTipo(comClasse(visiveis.find((l) => comClasse(l, 'casa-linha-topo')[0].children[0].textContent === nome), 'casa-linha-acao')[0], 'a')[0].textContent;
  assert.equal(acaoDe('Leite 1L'), 'Ver onde comprar', 'item em falta com oferta local');
  assert.equal(acaoDe('Sal'), 'Ver preços', 'item em falta sem oferta local');
});

test('f08 casa b) O que falta: Lotes, Compras recorrentes e Manutenção ficam em blocos recolhidos; "Tudo" mostra o estoque inteiro', () => {
  const { d } = payload();
  const tela = carregarApp().abaCasa(d, 'falta', '', '');
  const blocos = dobras(tela).filter((x) => x.classList.contains('casa-bloco'));
  assert.deepEqual(blocos.map(tituloDaDobra), ['Lotes e validade', 'Compras recorrentes', 'Manutenção e garantias']);
  assert.ok(blocos.every((b) => !aberta(b)), 'recolhidos');
  const app = carregarApp();
  const todos = app.abaCasa(d, 'falta', '', 'estoque');
  assert.equal(comClasse(todos, 'casa-linha-item').filter((l) => !l.hidden).length, ESTOQUE.length, '#casa/estoque abre o filtro Tudo');
  const lotes = carregarApp().abaCasa(d, 'falta', '', 'lotes');
  assert.ok(dobras(lotes).filter((x) => tituloDaDobra(x) === 'Lotes e validade').every(aberta), '#casa/lotes abre o bloco Lotes');
});

test('f08 casa c) Onde comprar: por padrão só as ofertas dos itens em falta, agrupadas por item, melhor primeiro; Ver todas usa a contagem do payload', () => {
  const { d, cc } = payload();
  assert.equal(cc.ofertas.totalOfertas, IRRELEVANTES.length + 2);
  const app = carregarApp('#casa/onde-comprar');
  const tela = app.abaCasa(d, 'onde-comprar', '', '');
  const t = texto(tela);
  assert.deepEqual(ROTULO_ABA(tela).map((x) => x.replace(/\d+$/, '')), ['Onde comprar']);
  assert.match(t, /Para os itens em falta/);
  assert.match(t, /Melhor equivalente/);
  assert.match(t, /Leite Teste 1L/i, 'a melhor oferta do item em falta');
  assert.match(t, /Sem oferta local/, 'Sal não tem oferta');
  assert.doesNotMatch(t, /Produto Aleatorio/, 'ofertas de itens que não faltam ficam fora do padrão');
  const botao = doTipo(tela, 'button').find((b) => /^Ver todas as ofertas/.test(b.textContent));
  assert.ok(botao, 'botão "Ver todas as ofertas"');
  assert.equal(botao.textContent, 'Ver todas as ofertas (' + cc.ofertas.totalOfertas + ')', 'a contagem é a do payload');
  // a contagem não é recalculada no navegador: muda o número do payload, muda o botão
  const falso = JSON.parse(JSON.stringify(d)); falso.dia.contagens.ofertas.totalOfertas = 777;
  falso.dia.ofertasLocais.ofertas = d.dia.ofertasLocais.ofertas;
  assert.match(texto(carregarApp('#casa/onde-comprar').abaCasa(falso, 'onde-comprar', '', '')), /Ver todas as ofertas \(777\)/);
  clicar(botao);
  assert.equal(botao.attrs['aria-expanded'], 'true');
  const depois = texto(tela);
  assert.match(depois, /Produto Aleatorio/, 'agora todas aparecem');
  assert.match(depois, /\d+ resultados · 1–24/, 'com paginação de 24');
});

test('f08 casa d) Onde comprar: a oferta é compacta (preço, loja, frete) e o resto fica em "Detalhes da oferta" recolhido; os blocos de preços e comparar lojas existem', () => {
  const { d } = payload();
  const tela = carregarApp('#casa/onde-comprar').abaCasa(d, 'onde-comprar', '', '');
  const compactas = comClasse(tela, 'casa-oferta-compacta');
  assert.ok(compactas.length >= 1);
  for (const c of compactas) {
    const det = doTipo(c, 'details').find((x) => tituloDaDobra(x) === 'Detalhes da oferta');
    assert.ok(det && !aberta(det));
    assert.match(c.children[1].textContent, /Mercado Alfa/);
    assert.match(c.textContent, /R\$/);
  }
  const titulos = dobras(tela).map(tituloDaDobra);
  assert.ok(titulos.includes('Preços online dos itens da lista'));
  assert.ok(titulos.includes('Comparar lojas nos apps'));
  const precos = carregarApp('#casa/precos');
  assert.ok(dobras(precos.abaCasa(d, 'onde-comprar', '', 'precos')).filter((x) => tituloDaDobra(x) === 'Preços online dos itens da lista').every(aberta), '#casa/precos abre o bloco de preços');
});

const CARRINHO = () => ({ revisao: 'r1', siteDasLojas: false, capacidade: [{ id: 'amazon', nome: 'Amazon', matriz: [] }], catalogo: [], cenarios: [], grupos: [],
  itens: [{ id: 1, nome: 'Leite 1L', qtd: 2, un: 'un', previsto: null, oferta: null }], semPreco: 1, desatualizados: 0, subtotal: 0, total: null,
  pedidos: [{ id: 'aaaaaaaaaa', situacao: 'aguardando_autorizacao', podeAutorizar: true, origem: 'painel', itens: [{ nome: 'Leite 1L', qtd: 1, oferta: { loja: 'amazon', nome: 'Leite 1L', preco: 500, url: 'https://exemplo.example/leite' } }], registros: [], condicoes: {} }] });

test('f08 casa e) Compras: entregas no topo; Lista para comprar recolhida, sem os botões de checkout em site, com as ações da lista', () => {
  const { d } = payload();
  const app = carregarApp('#casa/compras');
  app.definir('painelCompras = { dados: ' + JSON.stringify(CARRINHO()) + ', erro: false, id: "" }');
  const tela = app.abaCasa(d, 'compras', '', '');
  assert.deepEqual(ROTULO_ABA(tela), ['Compras']);
  const t = texto(tela);
  assert.match(t, /Encomendas e entregas/);
  const lista = dobras(tela).find((x) => tituloDaDobra(x) === 'Lista para comprar');
  assert.ok(lista, 'bloco "Lista para comprar"');
  assert.ok(!aberta(lista), 'recolhido');
  const botoes = doTipo(lista, 'button').map((b) => b.textContent);
  assert.ok(botoes.includes('Importar lista de reposição'), 'as ações da lista continuam: ' + botoes.join(' | '));
  assert.ok(botoes.includes('Salvar quantidade') && botoes.includes('Tirar'));
  assert.doesNotMatch(t, /Liberar anúncios para checkout/);
  assert.doesNotMatch(t, /Preparar revisão/);
  const titulos = dobras(tela).filter((x) => x.classList.contains('casa-bloco')).map(tituloDaDobra);
  assert.deepEqual(titulos, ['Links dos apps', 'Orçamento da casa', 'Economia das compras', 'Lista para comprar', 'Histórico de compras (notas fiscais)']);
  // a função continua no código, só saiu da vista
  assert.match(fonteApp(), /fazer\('Liberar anúncios para checkout', 'autorizar'/);
  assert.match(fonteApp(), /fazer\('Preparar revisão', 'preparar'/);
});

test('f08 casa f) #casa/carrinho abre Compras com a Lista para comprar aberta; #casa/links, #casa/orcamento e #casa/economia abrem o bloco certo', () => {
  const { d } = payload();
  const abre = (hash) => {
    const app = carregarApp(hash);
    app.definir('painelCompras = { dados: ' + JSON.stringify(CARRINHO()) + ', erro: false, id: "" }');
    const [aba, parte, id, apelido] = app.destinoAtual();
    assert.equal(aba + '/' + parte, 'casa/compras', hash);
    return dobras(app.abaCasa(d, parte, id, apelido)).filter((x) => aberta(x) && x.classList.contains('casa-bloco')).map(tituloDaDobra);
  };
  assert.deepEqual(abre('#casa/carrinho'), ['Lista para comprar']);
  assert.deepEqual(abre('#casa/links'), ['Links dos apps']);
  assert.deepEqual(abre('#casa/orcamento'), ['Orçamento da casa']);
  assert.deepEqual(abre('#casa/gestao'), ['Orçamento da casa']);
  assert.deepEqual(abre('#casa/economia'), ['Economia das compras']);
  assert.deepEqual(abre('#casa/compras'), []);
});

test('f08 casa g) pedido e encomenda abertos seguem como registros dentro de Compras', () => {
  const { d } = payload();
  const app = carregarApp('#casa/carrinho/aaaaaaaaaa');
  app.definir('painelCompras = { dados: ' + JSON.stringify(CARRINHO()) + ', erro: false, id: "aaaaaaaaaa" }');
  const [aba, parte, id, apelido] = app.destinoAtual();
  assert.deepEqual([aba, parte, id], ['casa', 'carrinho', 'aaaaaaaaaa']);
  const tela = app.abaCasa(d, parte, id, apelido);
  assert.deepEqual(ROTULO_ABA(tela), ['Compras']);
  assert.match(texto(tela), /Pedido/);
  const enc = carregarApp('#casa/encomendas/4').abaCasa(d, 'encomendas', '4', '');
  assert.match(texto(enc), /Todas as encomendas|Esta encomenda saiu da lista/);
});

test('f08 casa h) as partes antigas seguem aceitas por quem chama abaCasa direto, e sem dados da casa as telas novas avisam sem quebrar', () => {
  const { d } = payload();
  const app = carregarApp('#casa/lista');
  assert.match(texto(app.abaCasa(d, 'lista')), /Lista e estoque/);
  assert.match(texto(app.abaCasa(d, 'ofertas')), /Todas as ofertas/);
  const sem = { dia: null, encomendas: [], maisCompra: [], avisos: [] };
  for (const parte of ['falta', 'onde-comprar']) assert.match(texto(carregarApp().abaCasa(sem, parte, '', '')), /não estão disponíveis nesta leitura/);
});

test('f08 casa i) o arquivo novo entra no index.html antes do app.js e na lista fixa do painel', () => {
  const fs = require('node:fs'), path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, 'painel-web', 'index.html'), 'utf8');
  assert.ok(html.indexOf('/app-casa-telas.js') > 0 && html.indexOf('/app-casa-telas.js') < html.indexOf('/app.js'));
  assert.match(fs.readFileSync(path.join(__dirname, 'painel.js'), 'utf8'), /casa-telas\|ofertas/);
  for (const arq of fs.readdirSync(path.join(__dirname, 'painel-web')).filter((n) => /^app.*\.js$/.test(n))) {
    assert.ok(fs.readFileSync(path.join(__dirname, 'painel-web', arq), 'utf8').split('\n').length < 900, arq + ' abaixo do limite de linhas');
  }
});
