'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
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
  setAttribute(k, v) { this.attrs[k] = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); if (k === 'open') this.open = true; if (k === 'value') this.value = String(v); }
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
function contextoDom(hash) {
  const ids = {};
  const document = { createElement: (t) => new No(t), createElementNS: (_ns, t) => new No(t), createTextNode: (s) => new No('#t', String(s)), getElementById: (id) => ids[id] || (ids[id] = new No('div')),
    body: new No('body'), documentElement: new No('html'), visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null };
  const ctx = { document, location: { hash, href: 'http://x/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {},
    setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, clearInterval() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async () => { throw new Error('sem rede'); }, navigator: {}, requestAnimationFrame: () => 0, Event: class { constructor(t) { this.type = t; } },
    console, Intl, Date, Math, JSON, Map, Set, Promise, AbortSignal: { timeout: () => ({}) }, history: { replaceState() {} }, scrollTo() {}, innerWidth: 400 };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  return ctx;
}
function carregarApp(hash = '#casa/falta') {
  const ctx = contextoDom(hash);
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
module.exports = { contextoDom, carregarApp, texto, doTipo, comClasse, clicar, fonteApp };
