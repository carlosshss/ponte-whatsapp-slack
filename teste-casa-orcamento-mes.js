'use strict';
// UX59 — orçamento da Casa: o mês consultado governa título, categorias, fonte, detalhes, valores e links.
// Mês sem dados mostra "Período sem dados" e nunca outro mês. O app.js roda de verdade (vm + DOM mínimo em memória).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { criarExtras } = require('./extras');
const { criarPainelCasa } = require('./painel-casa');
const { criarCasaFerramentas } = require('./casa-ferramentas');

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
  vm.runInContext(fonte + '\n;globalThis.__tela = { orcamentoDaCasa, rascunhos };', ctx);
  return { ...ctx.__tela, ctx };
}
const texto = (nos) => [].concat(nos).flat(3).filter(Boolean).map((n) => n.textContent).join('\n');
const todos = (nos, f) => [].concat(nos).flat(3).filter(Boolean).flatMap((n) => n.todos(f));
const campoDe = (nos, chave) => todos(nos, (n) => n.attrs['data-foco'] === chave)[0];

// ---------- fixtures (anonimizadas) ----------
const G = (id, dia, cat, valor, extra = {}) => ({ id, dia, cat, valor, area: 'casa', estab: 'Loja ' + id, ...extra });
const ESTADO = () => ({ extras: {
  gastos: [
    // dezembro
    G(1, '2026-12-03', 'mercado', 100.10), G(2, '2026-12-04', 'limpeza', 20.05), G(3, '2026-12-05', 'higiene', 7.77),
    G(4, '2026-12-06', 'outros', 70.70, { area: undefined }),
    // novembro (valores diferentes de dezembro)
    G(5, '2026-11-02', 'mercado', 250.55), G(6, '2026-11-09', 'higiene', 33.33), G(7, '2026-11-20', 'outros', 15.15, { area: undefined }),
  ],
  orcamentos: { '2026-12': { alimentacao: 300, limpeza: 0 }, '2026-11': { higiene: 0 } },
} });

const comRelogio = new WeakSet();
function montar(t, { agora = AGORA } = {}) {
  if (!comRelogio.has(t)) { comRelogio.add(t); t.mock.timers.enable({ apis: ['Date'], now: agora }); }
  const estado = ESTADO();
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, precosDaLista: () => [], appsCasa: () => ({ painel: () => ({ apps: [], ultima: null, fila: { total: 0, aguardando: 0, lendo: null }, grupos: {} }), problemas: () => [], horarios: () => null }) });
  return { estado, painel, dados: () => ({ dia: painel.dados() }) };
}
const cents = (n) => Math.round(Number(n) * 100);
const somaLinhas = (o, k) => o.linhas.reduce((s, l) => s + cents(l[k]), 0);
const telaDe = (tela, d, mesConsulta) => { if (mesConsulta) tela.rascunhos.set('orc-ver', mesConsulta); else tela.rascunhos.delete('orc-ver'); return tela.orcamentoDaCasa(d); };
// o bloco da tela e as janelas que ele abre (detalhes e "É da casa?") mostram o mesmo mês
const comJanelas = (tela, d, mesConsulta) => [telaDe(tela, d, mesConsulta), tela.ctx.detalhesDoOrcamento(d), tela.ctx.classificarDaCasa(d)];

test('UX59 a) mês com dados: título, totais, categorias e a classificar são os de novembro, centavo a centavo', (t) => {
  const d = montar(t).dados(), tela = carregarApp();
  const bloco = telaDe(tela, d, '2026-11'), x = texto(bloco) + '\n' + texto([tela.ctx.detalhesDoOrcamento(d), tela.ctx.classificarDaCasa(d)]), resumo = texto(bloco);
  assert.equal(campoDe(bloco, 'orc-ver').value, '2026-11'); assert.match(resumo, /Gastos da casa[\s\S]*Novembro de 2026/); assert.match(resumo, /R\$\s*283,88/);
  assert.match(x, /Já gasto[\s\S]*?R\$\s*283,88/);
  assert.match(x, /Total da casa[\s\S]*?R\$\s*283,88/);
  assert.match(x, /1 gasto para classificar · R\$\s*15,15[\s\S]*Para classificar \(fora do total\)[\s\S]*?R\$\s*15,15/);
  assert.match(x, /AlimentaçãoSem limite definidoR\$\s*250,55/);
  assert.match(x, /Higiene[^R]*R\$\s*0,00[^R]*R\$\s*33,33[^R]*R\$\s*33,33/);
  for (const dez of ['100,10', '20,05', '7,77', '70,70']) assert.ok(!x.includes(dez), 'nada de dezembro em novembro: ' + dez);
  // o mês base continua sendo dezembro
  const base = comJanelas(tela, d, null), dz = texto(base);
  assert.equal(campoDe(base, 'orc-ver').value, '2026-12');
  assert.match(dz, /Já gasto[\s\S]*?R\$\s*127,92/);
});

test('UX59 b) mês sem dados: "Nada registrado", título de agosto e nenhum valor de dezembro', (t) => {
  const d = montar(t).dados(), tela = carregarApp();
  const nos = telaDe(tela, d, '2026-08'), x = texto(nos);
  assert.equal(campoDe(nos, 'orc-ver').value, '2026-08');
  assert.match(x, /Nada registrado em agosto de 2026\./);
  assert.match(texto(tela.ctx.detalhesDoOrcamento(d)), /^Nada registrado neste mês\.$/);
  assert.ok(!/R\$\s*\d/.test(x), 'nenhum valor');
  for (const dez of ['100,10', '20,05', '7,77', '70,70', '127,92', 'Sobram', 'para classificar', 'Ver detalhes']) assert.ok(!x.includes(dez), 'vazou de outro mês: ' + dez);
});

test('UX59 c) mês futuro sem dados e mês anterior com dados', (t) => {
  const d = montar(t).dados(), tela = carregarApp();
  const fut = texto(telaDe(tela, d, '2027-02'));
  assert.match(fut, /Nada registrado em fevereiro de 2027\./);
  assert.ok(!/R\$\s*\d/.test(fut.replace(/Definir[\s\S]*$/, '')), 'nenhum valor no período sem dados');
  const ant = texto(telaDe(tela, d, '2026-11'));
  assert.match(ant, /R\$\s*283,88/);
  assert.ok(!ant.includes('Nada registrado'));
});

test('UX59 d) consultar outro mês não grava nada e não muda o campo do formulário de limite', (t) => {
  const d = montar(t).dados(), tela = carregarApp();
  const chamadas = []; let redesenhos = 0;
  tela.ctx.fetch = async (...a) => { chamadas.push(a); throw new Error('sem rede'); };
  tela.ctx.desenhar = () => { redesenhos++; };
  tela.rascunhos.delete('orc-ver'); tela.rascunhos.delete('orc-mes');
  let nos = [tela.orcamentoDaCasa(d), tela.ctx.formDoOrcamento(d)];
  const ver = campoDe(nos, 'orc-ver'), limite = campoDe(nos, 'orc-mes');
  assert.ok(ver && limite && ver !== limite, 'seletor de consulta e campo do limite são campos diferentes');
  assert.equal(ver.tagName, 'SELECT'); assert.match(ver.textContent, /Dezembro de 2026Novembro de 2026/, 'mês por nome');
  assert.equal(limite.value, '2026-12', 'sem digitar, o limite começa no mês consultado');
  assert.ok(!todos(nos, (n) => n.tagName === 'FORM').some((f) => f.todos((n) => n === ver).length), 'o seletor de consulta fica fora do formulário');
  // a pessoa digita o mês do limite; depois consulta outro mês
  limite.value = '2027-01'; for (const f of [...(limite.listeners.input || []), ...(limite.listeners.change || [])]) f();
  ver.value = '2026-11'; for (const f of [...(ver.listeners.input || []), ...(ver.listeners.change || [])]) f();
  assert.equal(redesenhos, 1, 'trocar o mês só redesenha');
  assert.deepEqual(chamadas, [], 'nenhuma chamada ao servidor');
  nos = [tela.orcamentoDaCasa(d), tela.ctx.formDoOrcamento(d)];
  assert.match(texto(nos), /R\$\s*283,88/);
  assert.equal(campoDe(nos, 'orc-mes').value, '2027-01', 'o mês do formulário de limite não muda');
  assert.equal(campoDe(nos, 'orc-ver').value, '2026-11');
});

test('UX59 e) virada de mês no fuso de São Paulo: o mês do payload', (t) => {
  const { painel } = montar(t, { agora: Date.parse('2026-12-31T23:30:00-03:00') });
  assert.equal(painel.dados().orcamento.mes, '2026-12');
  t.mock.timers.setTime(Date.parse('2027-01-01T00:30:00-03:00'));
  assert.equal(painel.dados().orcamento.mes, '2027-01');
  // sem dados em janeiro: o mês do payload é janeiro, não dezembro
  const o = painel.dados().orcamento;
  assert.equal(o.semDados, true);
  assert.equal(o.total.realizado, 0);
});

test('UX59 f) sem orçamento definido é diferente de orçamento zero, nos dois meses', (t) => {
  const d = montar(t).dados(), tela = carregarApp();
  const dez = texto(comJanelas(tela, d, '2026-12'));
  assert.match(dez, /LimpezaLimite R\$\s*0,00/);
  assert.match(dez, /HigieneSem limite definidoR\$\s*7,77/);
  const nov = texto(comJanelas(tela, d, '2026-11'));
  assert.match(nov, /HigieneLimite R\$\s*0,00/);
  assert.match(nov, /AlimentaçãoSem limite definidoR\$\s*250,55/);
  const o = d.dia.orcamento;
  assert.equal(o.porMes['2026-11'].linhas.find((l) => l.categoria === 'alimentacao').definido, false);
  assert.equal(o.porMes['2026-11'].linhas.find((l) => l.categoria === 'higiene').definido, true);
  assert.equal(o.porMes['2026-12'].linhas.find((l) => l.categoria === 'higiene').definido, false);
  assert.equal(o.porMes['2026-12'].linhas.find((l) => l.categoria === 'limpeza').definido, true);
});

test('UX59 g) a soma das linhas fecha com o total do mês, centavo a centavo (e o mês base também está em porMes)', (t) => {
  const o = montar(t).dados().dia.orcamento;
  assert.deepEqual(Object.keys(o.porMes).sort(), ['2026-11', '2026-12']);
  assert.ok(o.porMes[o.mes], 'o mês base está em porMes');
  for (const m of ['2026-11', '2026-12']) {
    const e = o.porMes[m];
    assert.equal(somaLinhas(e, 'realizado'), cents(e.total.realizado), m + ' realizado');
    assert.equal(somaLinhas(e, 'previsto'), cents(e.total.previsto), m + ' previsto');
    assert.equal(somaLinhas(e, 'conhecido'), cents(e.total.conhecido), m + ' conhecido');
    assert.equal(e.semDados, false);
  }
  assert.equal(cents(o.porMes['2026-11'].total.realizado), 28388);
  assert.equal(cents(o.porMes['2026-12'].total.realizado), 12792);
  assert.equal(o.porMes['2026-11'].aClassificar.total, 15.15);
});

test('UX59 h) WhatsApp: orcamento({mes}) de mês sem dados diz "período sem dados" e não devolve outro mês', async (t) => {
  const { estado } = montar(t);
  const api = criarCasaFerramentas({ estado, agora: () => AGORA });
  const vazio = await api.orcamento({ mes: '2026-08' });
  assert.equal(vazio.status, 'vazio');
  assert.equal(vazio.dados.mes, '2026-08');
  assert.equal(vazio.dados.semDados, true);
  assert.match(vazio.dados.mensagem, /Período sem dados/);
  const json = JSON.stringify(vazio.dados);
  for (const outro of ['2026-11', '2026-12', '283.88', '127.92', '250.55', '100.1']) assert.ok(!json.includes(outro), 'vazou: ' + outro);
  const nov = await api.orcamento({ mes: '2026-11' });
  assert.notEqual(nov.status, 'vazio');
  assert.equal(nov.dados.total.realizado, 283.88);
  assert.ok(!JSON.stringify(nov.dados).includes('2026-12'), 'novembro não traz dezembro');
});
