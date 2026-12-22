'use strict';
process.env.TZ = 'America/Sao_Paulo'; // O relógio das fixtures representa o horário de Brasília.
// UX56 — modelo canônico de contagem da Casa: calculado no backend (contagem-casa.js), entregue em d.contagens e só LIDO pelo painel.
// Os testes percorrem backend -> payload -> interface: o app.js roda de verdade (vm + DOM mínimo em memória), sem navegador.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { criarExtras } = require('./extras');
const { criarPainelCasa } = require('./painel-casa');

const AGORA = Date.parse('2026-12-21T09:30:00-03:00');
const fonteApp = () => require('./painel-web-fonte').lerAppWeb();

// ---------- DOM mínimo em memória ----------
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
function carregarApp() {
  const ids = {};
  const document = { createElement: (t) => new No(t), createTextNode: (s) => new No('#t', String(s)), getElementById: (id) => ids[id] || (ids[id] = new No('div')),
    body: new No('body'), documentElement: new No('html'), visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null };
  const ctx = { document, location: { hash: '#casa/lista', href: 'http://x/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {},
    setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, clearInterval() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async () => { throw new Error('sem rede'); }, navigator: {}, requestAnimationFrame: () => 0, Event: class { constructor(t) { this.type = t; } },
    console, Intl, Date, Math, JSON, Map, Set, Promise, AbortSignal: { timeout: () => ({}) }, history: { replaceState() {} }, scrollTo() {}, innerWidth: 400 };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const fonte = fonteApp().replace(/\niniciar\(\);\s*$/, '\n');
  assert.notEqual(fonte, fonteApp(), 'o iniciar() final foi retirado só para o teste');
  vm.runInContext(fonte + '\n;globalThis.__tela = { abaCasa, indicadoresHoje, quadroAppsLojas, precosDaListaDeCompras };', ctx);
  return ctx.__tela;
}
const texto = (nos) => [].concat(nos).flat(3).filter(Boolean).map((n) => n.textContent).join('\n');
const rotuloNav = (nos, rotulo) => { const nav = [].concat(nos).flat(3).filter(Boolean).find((n) => n.tagName === 'NAV' && n.textContent.includes(rotulo)); return nav.querySelectorAll('a').find((a) => a.textContent.startsWith(rotulo)); };
const cartaoDoEstoque = (nos, titulo) => [].concat(nos).flat(3).filter(Boolean).flatMap((n) => n.querySelectorAll('button')).find((b) => b.textContent.startsWith(titulo));

// ---------- fixtures (anonimizadas) ----------
const P = (nome, estadoCotacao, extra = {}) => ({ nome, estado: 'acabou', estadoCotacao, preco: null, kit: false, ...extra });
const FIXTURE_PRECOS = [
  P('item kit', 'kit', { kit: true, preco: 40 }),
  P('item anterior de kit', 'anterior', { kit: true, preco: 30 }),       // kit antes de anterior
  P('item anterior', 'anterior', { preco: 12 }),
  P('item legado', 'legado', { preco: 9 }),
  P('item incompativel', 'incompativel', { preco: 7 }),
  P('item a confirmar', 'a_confirmar'),
  P('item confirmado', 'compativel', { preco: 10 }),
  P('item compativel sem preco', 'compativel', { preco: null }),
  P('item compativel de kit', 'compativel', { preco: 5, kit: true }),    // nunca entra em confirmados
  P('item falha', 'falha'), P('item invalida', 'invalida'),
  P('item sem resultado', 'sem_resultado'), P('item sem oferta', 'sem_oferta'),
  P('item na fila', 'na_fila'), P('item nao pesquisado', 'nao_pesquisado'),
];
const ESTOQUE = { 'café': { estado: 'acabou' }, 'arroz': { estado: 'acabando' }, 'feijão': { estado: 'acabando' }, 'leite': { estado: 'pouco' }, 'sal': { estado: 'pouco' }, 'açúcar': { estado: 'tem' } };

const comRelogio = new WeakSet();
function montar(t, { precos = FIXTURE_PRECOS, ultima = null, estoque = ESTOQUE } = {}) {
  if (!comRelogio.has(t)) { comRelogio.add(t); t.mock.timers.enable({ apis: ['Date'], now: AGORA }); }
  const estado = { extras: { estoque: JSON.parse(JSON.stringify(estoque)) } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const appsLojas = { apps: [], ultima, fila: { total: 0, aguardando: 0, lendo: null }, grupos: {} };
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, precosDaLista: () => precos, appsCasa: () => ({ painel: () => appsLojas, problemas: () => [], horarios: () => null }) });
  return { estado, extras, painel, dados: () => ({ dia: painel.dados() }) };
}
const { contagemCasa, baldeDePreco, emFalta } = require('./contagem-casa');

test('UX56 a) todos os estados: cada item cai em um só balde e a soma fecha com o total', () => {
  const c = contagemCasa({ estoque: [], precosDaLista: FIXTURE_PRECOS, agora: AGORA }).precos;
  assert.deepEqual({ confirmados: c.confirmados, anteriores: c.anteriores, kits: c.kits, legados: c.legados, incompativeis: c.incompativeis, aConfirmar: c.aConfirmar,
    outros: c.outros, falhas: c.falhas, semResultado: c.semResultado, pendentes: c.pendentes },
  { confirmados: 1, anteriores: 1, kits: 3, legados: 1, incompativeis: 1, aConfirmar: 1, outros: 1, falhas: 2, semResultado: 2, pendentes: 2 });
  assert.equal(c.total, FIXTURE_PRECOS.length);
  assert.equal(c.soma, c.total);
  assert.equal(c.denominador, FIXTURE_PRECOS.length);
  // um só balde por item: contar por balde reproduz o total
  const baldes = FIXTURE_PRECOS.map(baldeDePreco);
  assert.equal(baldes.length, FIXTURE_PRECOS.length);
  assert.equal(baldes[1], 'kit', 'preço anterior de kit é kit (precedência: kit antes de anterior)');
  assert.equal(baldes[8], 'kit', 'compatível com kit não é confirmado');
  assert.equal(baldes[7], 'outro', 'compatível sem preço não é confirmado');
  assert.equal(baldeDePreco({ estadoCotacao: 'incompativel', preco: 3 }), 'incompativel', 'incompatível fica fora de confirmados mesmo com preço');
  // lista vazia e estado desconhecido também fecham a soma
  assert.equal(contagemCasa({ precosDaLista: [] }).precos.soma, 0);
  assert.equal(contagemCasa({ precosDaLista: [{ estadoCotacao: 'inventado' }] }).precos.outros, 1);
});

test('UX56 a2) garantia do antigo teste.js:9088 — o selo só conta compatível COM preço e SEM kit', () => {
  // Antes: /const precosAtuaisCasa = \(x\.precosDaLista \|\| \[\]\)\.filter\(\(i\) => i\.estadoCotacao === 'compativel' && i\.preco != null && !i\.kit\)\.length/
  // garantia preservada por: este teste (backend) + o teste de render do selo + o assert de que o app lê `contagens` no selo.
  const fx = [P('a', 'compativel', { preco: null }), P('b', 'compativel', { preco: 5, kit: true }), P('c', 'compativel', { preco: 8 })];
  assert.equal(contagemCasa({ precosDaLista: fx }).precos.confirmados, 1);
  const a = fonteApp();
  assert.match(a, /const precosAtuaisCasa = cc \? cc\.precos\.confirmados : '—'/, 'o selo lê contagens');
  const aba = a.slice(a.indexOf('function abaCasa('), a.indexOf('/** Data curta de Brasília'));
  assert.doesNotMatch(aba, /\.filter\([^)]*estadoCotacao/, 'a aba não reclassifica por estadoCotacao');
  assert.doesNotMatch(aba, /estoque\.filter\(estoqueEmFalta\)/, 'selo e cabeçalho não recontam o estoque');
});

test('UX56 b) selo, cabeçalho e lista renderizados mostram os MESMOS números do payload', (t) => {
  const { dados } = montar(t, { ultima: null });
  const d = dados(), c = d.dia.contagens;
  assert.equal(c.emFalta.total, 5); assert.equal(c.emFalta.acabou, 1); assert.equal(c.emFalta.acabando, 2); assert.equal(c.emFalta.pouco, 2);
  assert.equal(c.emFalta.acabou + c.emFalta.acabando + c.emFalta.pouco, c.emFalta.total);
  assert.equal(c.precos.soma, c.precos.total);
  assert.ok(Number.isFinite(c.calculadoEm));
  assert.ok(d.dia.precosDaLista.every((i) => typeof i.balde === 'string'), 'cada item leva o seu balde');
  const tela = carregarApp();
  // Lista e estoque: cabeçalho, selo da aba e cartões
  const lista = tela.abaCasa(d, 'lista');
  assert.match(texto(lista), /Casa5 itens em falta · 1 preços? confirmados?/);
  assert.equal(rotuloNav(lista, 'Lista e estoque').textContent, 'Lista e estoque5');
  assert.equal(cartaoDoEstoque(lista, 'Em falta').textContent, 'Em falta1 itemComprar primeiro');
  assert.equal(cartaoDoEstoque(lista, 'Acabando').textContent, 'Acabando4 itensPróxima compra');
  assert.equal(cartaoDoEstoque(lista, 'Tudo').textContent, 'Tudo6 itensVer o estoque inteiro');
  // Hoje
  // f11-4: o cartão "Lista de reposição" saiu de Hoje (a pendência vem pronta do backend em "Precisa de você")
  const hoje = texto(tela.indicadoresHoje({ dia: d.dia, compromissos: [] }));
  assert.doesNotMatch(hoje, /Lista de reposição/);
  // Preços online: selo da sub-aba, título, cobertura e soma
  const precos = tela.abaCasa(d, 'precos');
  assert.equal(rotuloNav(precos, 'Preços online').textContent, 'Preços online1');
  const t2 = texto(precos);
  assert.match(t2, /Preços da lista de compras1 de 15 confirmados/);
  assert.match(t2, /Cobertura: 1 de 15 itens da lista com preço compatível · 1 com preço anterior \(conferir\) · 1 de leitura antiga fora dos apps · 1 com anúncio incompatível · 2 com falha na busca · 2 sem resultado adequado · 2 na fila ou sem pesquisa · 1 em outro estado · 1 com tamanho do pacote a confirmar · 3 kit\(s\) a conferir fora da conta exata · soma: 15 itens distintos/);
});

test('UX56 b2) a grade agrupa pelo balde do backend (filtros), não reclassifica no navegador', (t) => {
  const d = montar(t).dados();
  const tela = carregarApp();
  const precos = tela.abaCasa(d, 'precos');
  const opcoes = (v) => [].concat(precos).flat(3).filter(Boolean).flatMap((n) => n.querySelectorAll('select')).find((s) => s.attrs['aria-label'] === 'Filtrar por situação');
  assert.ok(opcoes(), 'filtro de situação existe');
  // cada cartão da grade nasce do balde: confirmado->oferta, kit/anterior/legado/a_confirmar->conferir, incompativel/sem->sem, falha->falhou, resto->busca
  const a = fonteApp();
  const bloco = a.slice(a.indexOf('function precosDaListaDeCompras'), a.indexOf('const horaSP'));
  assert.match(bloco, /TIPO_DO_BALDE\[i\.balde\]/);
  assert.doesNotMatch(bloco, /estadoCotacao/);
  // Antes (ux19:55-58 e ux39:55-58): precosDaCasa continha /estadoCotacao === 'compativel'/, /estadoCobertura\(i\) === 'incompativel'/, /estadoCobertura\(i\) === 'kit'/, /!i\.kit/.
  // garantia preservada por: a) (precedência dos baldes no backend) + estes asserts de que precosDaCasa lê os baldes do payload.
  const fn = a.slice(a.indexOf('function precosDaCasa'), a.indexOf('function estadoPreco'));
  assert.match(fn, /const cp = contagens \? contagens\.precos : null/);
  assert.match(fn, /cp\.confirmados/); assert.match(fn, /cp\.kits/); assert.match(fn, /cp\.incompativeis/); assert.match(fn, /cp\.soma/);
  assert.doesNotMatch(fn, /estadoCobertura|daLista\.filter|contar\(/, 'não reclassifica nem reconta');
});

test('UX56 c) ofertas: selo, cabeçalho e itens coerentes; confirmada e candidata contam uma vez; M = em falta pelo predicado único', (t) => {
  const estoque = [{ nome: 'café', estado: 'acabou' }, { nome: 'arroz', estado: 'acabando' }, { nome: 'leite', estado: 'pouco' }, { nome: 'sal', estado: 'pouco' }, { nome: 'açúcar', estado: 'tem' }];
  const anuncio = (produto, loja, itens, conferir = []) => ({ produto, loja, itens, alternativasConferir: conferir.map((nome) => ({ nome })), itensDetalhe: [], preco: 10, quando: AGORA, origem: 'app do ' + loja, medida: {} });
  const ofertas = { ofertas: [
    anuncio('Café A', 'Mercado X', ['café'], [{ nome: 'café' }].map((x) => x.nome)),   // confirmada E candidata no mesmo item: conta só como confirmada
    anuncio('Café B', 'Mercado Y', ['café']),
    anuncio('Arroz C', 'Mercado X', [], ['arroz']),                                     // só candidata
    anuncio('Leite D', 'Mercado Y', ['leite']),                                         // 'pouco' também conta
    anuncio('Açúcar E', 'Mercado X', ['açúcar']),                                       // não está em falta: não entra em M
  ], fontes: [] };
  const c = contagemCasa({ estoque, precosDaLista: [], ofertas, agora: AGORA }).ofertas;
  assert.deepEqual({ totalOfertas: c.totalOfertas, itensEmFalta: c.itensEmFalta, comConfirmada: c.comConfirmada, comCandidata: c.comCandidata, semOferta: c.semOferta },
    { totalOfertas: 5, itensEmFalta: 4, comConfirmada: 2, comCandidata: 1, semOferta: 1 });
  assert.equal(c.comConfirmada + c.comCandidata + c.semOferta, c.itensEmFalta);
  assert.equal(c.itensEmFalta, estoque.filter(emFalta).length);
  // render: selo da aba = itens com oferta confirmada = N do cabeçalho; anúncios aparecem nomeados como anúncios
  const d = { dia: { estoque, precosDaLista: [], precos: [], ofertasLocais: ofertas, contagens: contagemCasa({ estoque, precosDaLista: [], ofertas, agora: AGORA }) } };
  const tela = carregarApp();
  const nos = tela.abaCasa(d, 'ofertas');
  assert.equal(rotuloNav(nos, 'Ofertas locais').textContent, 'Ofertas locais2');
  const t2 = texto(nos);
  assert.match(t2, /2 de 4 itens em falta têm oferta local confirmada · 1 com candidata para conferir/);
  assert.match(t2, /Anúncios lidos: 5\./);
  assert.doesNotMatch(t2, /5 de 4/);
});

test('UX56 d) ciclo antigo (27 de 28 de manhã, lista atual de 23) não aparece como cobertura atual', (t) => {
  const manha = Date.parse('2026-12-20T08:10:00-03:00');
  const lista23 = Array.from({ length: 23 }, (_, i) => P('item ' + i, i < 9 ? 'compativel' : 'na_fila', { preco: i < 9 ? 10 : null }));
  const antigo = { em: manha, alvo: 'lojas', tipo: 'lojas', texto: 'Ciclo concluído às 08:10: 27 de 28 produtos com preço.', procurados: 28, comPreco: 27 };
  const c = contagemCasa({ estoque: [], precosDaLista: lista23, ciclo: antigo, agora: AGORA });
  assert.deepEqual(c.ciclo, { em: manha, procurados: 28, comPreco: 27, atual: false });
  const igual = contagemCasa({ precosDaLista: lista23, ciclo: { ...antigo, procurados: 23, comPreco: 9 }, agora: AGORA }).ciclo;
  assert.equal(igual.atual, true);
  assert.equal(contagemCasa({ precosDaLista: lista23, ciclo: { em: manha, texto: 'antigo sem contagem' } }).ciclo.atual, false, 'ciclo sem contagem estruturada nunca é atual');
  assert.equal(contagemCasa({ precosDaLista: lista23 }).ciclo, null);
  // payload -> interface
  const { dados } = montar(t, { precos: lista23, ultima: antigo });
  const d = dados();
  assert.equal(d.dia.contagens.ciclo.atual, false);
  assert.equal(d.dia.appsLojas.ciclo.procurados, 28);
  const tela = carregarApp();
  const t2 = texto(tela.quadroAppsLojas(d.dia.appsLojas));
  assert.match(t2, /Último ciclo concluído em \d{2}\/\d{2} às 08:10: 27 de 28 produtos com preço \(ciclo anterior: não é a cobertura atual da lista\)/);
  const certo = montar(t, { precos: lista23, ultima: { ...antigo, procurados: 23, comPreco: 9 } }).dados();
  assert.doesNotMatch(texto(tela.quadroAppsLojas(certo.dia.appsLojas)), /ciclo anterior/);
  assert.match(texto(tela.quadroAppsLojas(certo.dia.appsLojas)), /9 de 23 produtos com preço/);
  // o texto do ciclo (WhatsApp) segue gravado igual
  assert.equal(d.dia.appsLojas.ultima.texto, antigo.texto);
});

test('UX56 e) predicado único: item `pouco` conta em falta em todos os consumidores', async (t) => {
  assert.equal(emFalta({ estado: 'pouco' }), true);
  assert.equal(emFalta({ estado: 'tem' }), false);
  assert.equal(emFalta(null), false);
  const m = montar(t);
  const d = m.painel.dados();
  assert.equal(d.contagens.emFalta.pouco, 2);
  // aviso de Hoje (painel-casa): 5 itens em falta, com `pouco` incluído
  const avisos = m.painel.hoje({ ...d, estacao: null, duvidas: [], conversas: [] });
  const repor = avisos.find((a) => /itens para repor/.test(a.titulo));
  assert.ok(repor, 'aviso de reposição existe: ' + avisos.map((a) => a.titulo).join(' | '));
  assert.equal(repor.titulo, '5 itens para repor');
  assert.match(repor.texto, /Leite/);
  // carrinho/aviso do WhatsApp (extras.js faltando)
  const carrinho = m.extras.carrinho();
  assert.match(carrinho, /• leite\n/); assert.match(carrinho, /• sal\n/); assert.doesNotMatch(carrinho, /açúcar/);
  // assistente
  const { criarCasaAssistente } = require('./casa-assistente');
  const A = criarCasaAssistente({ estado: m.estado, extras: m.extras, agora: () => AGORA });
  assert.deepEqual(A.faltando().map((i) => i.nome).sort(), ['arroz', 'café', 'feijão', 'leite', 'sal']);
  // ofertas: item `pouco` recebe oferta
  const { ofertasParaCasa } = require('./ofertas');
  const r = ofertasParaCasa({ ofertasMercado: { hist: [{ produto: 'Leite integral 1L', preco: 4.9, loja: 'Mercado X', quando: AGORA - 1000, origem: 'app' }] } }, [{ nome: 'leite integral 1L', estado: 'pouco' }], AGORA);
  assert.deepEqual(r.ofertas[0].itens, ['leite integral 1L']);
  // lista de compras do WhatsApp (precos-estoque)
  const { criarPrecosEstoque } = require('./precos-estoque');
  const PE = criarPrecosEstoque({ estado: { precosEstoque: { itens: {} } }, salvarEstado() {}, listar: () => [{ nome: 'leite', estado: 'pouco' }, { nome: 'açúcar', estado: 'tem' }], buscar: async () => null });
  assert.match(PE.textoLista(), /Lista de compras\* \(1 item,/);
});

test('UX56 f) tamanho da lista muda e atualização parcial: a soma acompanha e o ciclo deixa de ser atual', (t) => {
  const cheia = Array.from({ length: 10 }, (_, i) => P('p' + i, 'compativel', { preco: 3 }));
  const ciclo = { em: AGORA - 3600000, procurados: 10, comPreco: 10, texto: 'ok' };
  assert.equal(contagemCasa({ precosDaLista: cheia, ciclo }).ciclo.atual, true);
  const cresceu = [...cheia, P('novo', 'nao_pesquisado')];
  const c2 = contagemCasa({ precosDaLista: cresceu, ciclo });
  assert.equal(c2.precos.total, 11); assert.equal(c2.precos.soma, 11);
  assert.equal(c2.ciclo.atual, false, 'a lista cresceu depois do ciclo');
  // atualização parcial: alguns itens voltam para a fila e saem de confirmados
  const parcial = cheia.map((i, k) => (k < 4 ? { ...i, estadoCotacao: 'na_fila', preco: null } : i));
  const c3 = contagemCasa({ precosDaLista: parcial, ciclo });
  assert.equal(c3.precos.confirmados, 6); assert.equal(c3.precos.pendentes, 4); assert.equal(c3.precos.soma, 10);
  // e a interface acompanha o payload
  const d = montar(t, { precos: parcial, ultima: ciclo }).dados();
  const tela = carregarApp();
  assert.match(texto(tela.abaCasa(d, 'precos')), /Preços da lista de compras6 de 10 confirmados[\s\S]*4 na fila ou sem pesquisa · soma: 10 itens distintos/);
  // mudança explícita: ciclo anterior à última mudança também não é atual
  assert.equal(contagemCasa({ precosDaLista: cheia, ciclo: { ...ciclo, mudancaEm: AGORA } }).ciclo.atual, false);
});

test('UX56 g) payload antigo sem contagens mostra "—" e não recontagem', (t) => {
  const d = montar(t).dados();
  delete d.dia.contagens;
  const tela = carregarApp();
  const lista = tela.abaCasa(d, 'lista');
  assert.match(texto(lista), /Casa— itens em falta · — preços confirmados/);
  assert.equal(cartaoDoEstoque(lista, 'Em falta').textContent, 'Em falta—Comprar primeiro');
  assert.match(texto(tela.abaCasa(d, 'precos')), /Preços da lista de compras— de — confirmados/);
  // f11-4: Hoje não tem mais o cartão de reposição; sem totais no payload os números ficam "Não disponível", sem recontar nada
  assert.match(texto(tela.indicadoresHoje({ dia: d.dia, compromissos: [] })), /Pode gastar agoraNão disponível/);
});

test('UX56 h) garantia do antigo teste-casa-numeros.js:22 — selo, aba e cartões leem o mesmo d.contagens.emFalta', (t) => {
  // Antes: usos de `estoque.filter(estoqueEmFalta)` >= 3 (selo do Hoje, aba da Casa e cartões usavam o mesmo filtro).
  // garantia preservada por: o app lê contagens.emFalta nos três lugares e o teste de render (b) mostra os mesmos números do payload.
  const a = fonteApp();
  assert.doesNotMatch(a, /estoque\.filter\(estoqueEmFalta\)/);
  assert.doesNotMatch(a, /const repor = d\.dia\?\.contagens\?\.emFalta \? d\.dia\.contagens\.emFalta\.total : null/); // f11-4: Hoje não conta mais a reposição (o cartão saiu; a pendência vem de d.hoje)
  assert.match(a, /\['estoque', 'Lista e estoque', cc \? cc\.emFalta\.total : 0\]/);
  assert.match(a, /const faltam = contagens \? contagens\.emFalta\.acabou : null, acabando = contagens \? contagens\.emFalta\.acabando \+ contagens\.emFalta\.pouco : null/);
  const d = montar(t).dados();
  const e = d.dia.contagens.emFalta;
  assert.equal(e.acabou + e.acabando + e.pouco, e.total, 'cartões Em falta + Acabando = Para repor');
});

test('UX56 i) garantia do antigo teste-t0235-ux19.js:59 — preço anterior cai em "conferir" na grade, nunca em "oferta"', (t) => {
  const precos = [P('café', 'anterior', { preco: 12.5 }), P('arroz', 'compativel', { preco: 6.9 }), P('feijão', 'anterior', { preco: 8, kit: true })];
  const d = montar(t, { precos }).dados();
  const tela = carregarApp();
  const grade = tela.precosDaListaDeCompras(d.dia.precosDaLista);
  const tipo = (nome) => grade.find((l) => l.termo.startsWith(nome)).tipo;
  assert.equal(tipo('café'), 'conferir', 'preço anterior (fora da janela ou com falha) é para conferir');
  assert.notEqual(tipo('café'), 'oferta');
  assert.equal(tipo('arroz'), 'oferta', 'compatível com preço atual continua sendo oferta');
  assert.equal(tipo('feijão'), 'conferir', 'kit anterior continua kit a conferir');
  assert.equal(d.dia.contagens.precos.anteriores, 1);
  assert.equal(d.dia.contagens.precos.confirmados, 1);
});
