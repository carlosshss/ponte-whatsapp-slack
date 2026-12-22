'use strict';
// f05 etapa 4 — classificar o "a classificar" do orçamento da Casa com um toque (painel e WhatsApp).
// A resposta fica lembrada por estabelecimento normalizado e vale para os próximos lançamentos iguais;
// classificação manual do dono (categoria, área) nunca é sobrescrita. Sem rede e sem mensagem real: tudo fake.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { criarExtras } = require('./extras');
const { criarPainelCasa } = require('./painel-casa');
const O = require('./orcamento');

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
const cents = (n) => Math.round(Number(n) * 100);

// ---------- fixtures (anonimizadas) ----------
const banco = (id, dia, valor, estab, extra = {}) => ({ id, dia, valor, cat: 'outros', estab, banco: true, ...extra });
const ESTADO = () => ({ extras: { gastos: [
  { id: 1, dia: '2026-12-02', valor: 100.10, cat: 'mercado', area: 'casa', estab: 'Loja Casa Um' },       // identificado
  banco(2, '2026-12-03', 40.10, 'Mercadinho Azul'),                                                        // a classificar
  banco(3, '2026-12-04', 22.35, 'Padaria Sol 01/03'),                                                      // a classificar
  { id: 4, dia: '2026-12-05', valor: 15, cat: 'lazer', estab: 'Cinema Lua', banco: true },                // fora por categoria
] } });
const montar = (t, estado = ESTADO()) => {
  t.mock.timers.enable({ apis: ['Date'], now: AGORA });
  let gravou = 0;
  const salvarEstado = () => { gravou++; };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado });
  const painel = criarPainelCasa({ estado, salvarEstado, extras, precosDaLista: () => [], appsCasa: () => ({ painel: () => ({ apps: [], ultima: null, fila: { total: 0, aguardando: 0, lendo: null }, grupos: {} }), problemas: () => [], horarios: () => null }) });
  return { estado, painel, gravou: () => gravou, salvarEstado, dados: () => ({ dia: painel.dados() }) };
};
const painelMes = (estado) => O.doPainel(estado, '2026-12', AGORA);
// identificado + a classificar + fora por regra: o que sobra do total dos lançamentos do mês, sem o que já era fora por categoria
const fecha = (o) => cents(o.total.realizado) + cents(o.aClassificar.total) + cents((o.foraPorRegra || { total: 0 }).total);
const TOTAL_LANC = cents(100.10) + cents(40.10) + cents(22.35);

test('f05 a) lançamento sem regra aparece a classificar com os 2 botões no painel e na pergunta do WhatsApp', async (t) => {
  const m = montar(t);
  const o = painelMes(m.estado);
  assert.equal(o.aClassificar.quantidade, 2);
  assert.equal(o.aClassificar.total, 62.45);
  assert.ok(o.aClassificar.itens.every((i) => typeof i.chave === 'string' && i.chave), 'cada item traz a chave do estabelecimento');
  // painel (app.js real): 2 botões por item, texto novo
  const tela = carregarApp(), x = [tela.orcamentoDaCasa(m.dados()), tela.ctx.classificarDaCasa(m.dados())];
  const botoes = todos(x, (n) => n.tagName === 'BUTTON');
  assert.equal(botoes.filter((b) => b.textContent === 'É da casa').length, 2);
  assert.equal(botoes.filter((b) => b.textContent === 'Não é').length, 2);
  const tx = texto(x);
  assert.ok(!tx.includes('não são reclassificados automaticamente'));
  assert.match(tx, /2 gastos para classificar · R\$\s*62,45[\s\S]*próximas compras no mesmo lugar/);
  // WhatsApp: uma pergunta com os 2 botões, pelo mesmo mecanismo das enquetes
  const envios = [];
  const r = await O.perguntarClassificar({ estado: m.estado, perguntar: async (titulo, opcoes) => { envios.push({ titulo, opcoes }); return true; }, salvarEstado: m.salvarEstado, agora: () => AGORA });
  assert.ok(r, 'perguntou');
  assert.equal(envios.length, 1);
  assert.equal(envios[0].opcoes.length, 2);
  assert.match(envios[0].opcoes[0], /É da casa/);
  assert.match(envios[0].opcoes[1], /Não é/);
});

test('f05 b) "É da casa" é lembrado: outro lançamento do mesmo estabelecimento (outra data, valor e parcela) entra no total doméstico', (t) => {
  const m = montar(t);
  const antes = painelMes(m.estado);
  const r = m.painel.acao({ acao: 'orcamentoClassificar', id: 2, casa: true });
  assert.equal(r.ok, true, r.texto);
  m.estado.extras.gastos.push(banco(9, '2026-12-15', 18.90, 'MERCADINHO AZUL 02/03'));
  const o = painelMes(m.estado);
  assert.equal(cents(o.total.realizado), cents(antes.total.realizado) + cents(40.10) + cents(18.90));
  const regra = Object.values(m.estado.extras.escopoCasa)[0];
  assert.equal(regra.casa, true); assert.equal(regra.origem, 'dono'); assert.ok(regra.em > 0);
  assert.equal(o.aClassificar.quantidade, 1);
  assert.equal(o.aClassificar.itens[0].estab, 'Padaria Sol 01/03');
  const doDono = o.detalheOutros.filter((g) => /mercadinho azul/i.test(g.estab));
  assert.equal(doDono.length, 2);
  assert.ok(doDono.every((g) => g.escopo === 'regra_dono'), 'marca de origem: regra do dono');
  // o histórico gravado não foi reescrito
  assert.equal(m.estado.extras.gastos.find((g) => g.id === 2).cat, 'outros');
  assert.equal(m.estado.extras.gastos.find((g) => g.id === 2).escopo, undefined);
});

test('f05 c) "Não é" tira do orçamento da casa e do a classificar, e conta como fora do escopo', (t) => {
  const m = montar(t);
  const antes = painelMes(m.estado);
  assert.equal(m.painel.acao({ acao: 'orcamentoClassificar', id: 3, casa: false }).ok, true);
  const o = painelMes(m.estado);
  assert.equal(o.total.realizado, antes.total.realizado, 'o total da casa não muda');
  assert.equal(o.aClassificar.quantidade, 1);
  assert.equal(o.aClassificar.total, 40.10);
  assert.equal(o.excluidosPorMotivo.fora_escopo, (antes.excluidosPorMotivo.fora_escopo || 0) + 1);
  assert.equal(o.foraPorRegra.quantidade, 1);
  assert.equal(o.foraPorRegra.total, 22.35);
  // desfazer: casa null remove a regra e o lançamento volta a classificar
  assert.equal(m.painel.acao({ acao: 'orcamentoClassificar', id: 3, casa: null }).ok, true);
  assert.equal(painelMes(m.estado).aClassificar.quantidade, 2);
  assert.deepEqual(m.estado.extras.escopoCasa, {});
  // entradas inválidas não gravam nada
  for (const c of [{ casa: true }, { id: 999, casa: true }, { id: 2, casa: 'sim' }, { chave: '   ', casa: true }, { id: 2 }]) assert.equal(m.painel.acao({ acao: 'orcamentoClassificar', ...c }).ok, false, JSON.stringify(c));
  assert.deepEqual(m.estado.extras.escopoCasa, {});
});

test('f05 d) classificação manual do dono não é sobrescrita pela regra, nos dois sentidos', (t) => {
  const estado = ESTADO();
  estado.extras.gastos.push(
    { id: 5, dia: '2026-12-06', valor: 11, cat: 'lazer', confirmado: true, estab: 'Mercadinho Azul', banco: true },   // dono: fora; regra diz casa
    { id: 6, dia: '2026-12-07', valor: 13, cat: 'mercado', confirmado: true, estab: 'Padaria Sol', banco: true },       // dono: casa; regra diz não
    { id: 7, dia: '2026-12-08', valor: 17, cat: 'outros', area: 'casa', estab: 'Padaria Sol', banco: true },            // área casa; regra diz não
    { id: 8, dia: '2026-12-09', valor: 19, cat: 'outros', area: 'trabalho', estab: 'Mercadinho Azul', banco: true });   // outra área; regra diz casa
  const m = montar(t, estado);
  m.painel.acao({ acao: 'orcamentoClassificar', id: 2, casa: true });
  m.painel.acao({ acao: 'orcamentoClassificar', id: 3, casa: false });
  const o = painelMes(m.estado);
  const ids = o.detalheOutros.map((g) => g.id);
  assert.ok(!ids.includes(5), 'o dono disse que lazer é fora: a regra não traz de volta');
  assert.equal(o.linhas.find((l) => l.categoria === 'alimentacao').realizado, 113.10, 'mercado do dono (13) segue contando, mesmo com regra "Não é"');
  assert.ok(ids.includes(7), 'área casa vence a regra "Não é"');
  assert.ok(!ids.includes(8), 'outra área vence a regra "É da casa"');
  assert.equal(o.total.realizado, 100.10 + 40.10 + 13 + 17);
});

test('f05 e) identificado + a classificar + fora por regra fecha com o total, centavo a centavo, antes e depois das respostas', (t) => {
  const m = montar(t);
  assert.equal(fecha(painelMes(m.estado)), TOTAL_LANC);
  m.painel.acao({ acao: 'orcamentoClassificar', id: 2, casa: true });
  assert.equal(fecha(painelMes(m.estado)), TOTAL_LANC);
  assert.equal(painelMes(m.estado).aClassificar.total, 22.35);
  m.painel.acao({ acao: 'orcamentoClassificar', id: 3, casa: false });
  const o = painelMes(m.estado);
  assert.equal(fecha(o), TOTAL_LANC);
  assert.equal(o.aClassificar.quantidade, 0);
  assert.equal(o.aClassificar.total, 0);
});

test('f05 f) a pergunta do WhatsApp não se repete para um estabelecimento já respondido', async (t) => {
  const m = montar(t);
  const envios = [];
  const perguntar = async (titulo, opcoes) => { envios.push({ titulo, opcoes }); return true; };
  const pergunta = () => O.perguntarClassificar({ estado: m.estado, perguntar, salvarEstado: m.salvarEstado, agora: () => AGORA });
  assert.ok(await pergunta());
  assert.equal(await pergunta(), null, 'espera a resposta anterior: uma por vez');
  assert.equal(envios.length, 1);
  const resp = O.tocarClassificar(m.estado, envios[0].opcoes[0], AGORA);
  assert.ok(resp && /anotei/i.test(resp), String(resp));
  assert.equal(Object.keys(m.estado.extras.escopoCasa).length, 1);
  assert.equal(O.tocarClassificar(m.estado, envios[0].opcoes[0], AGORA), null, 'toque repetido ou de outra enquete não faz nada');
  assert.ok(await pergunta(), 'agora pergunta do outro estabelecimento');
  assert.equal(envios.length, 2);
  assert.notEqual(envios[1].titulo, envios[0].titulo);
  O.tocarClassificar(m.estado, envios[1].opcoes[1], AGORA);
  assert.equal(await pergunta(), null, 'nada a classificar');
  // novo lançamento de um estabelecimento já respondido: segue sem perguntar, e já entra classificado
  m.estado.extras.gastos.push(banco(10, '2026-12-16', 8.8, 'mercadinho azul 03/03'), banco(11, '2026-12-17', 9.9, 'PADARIA SOL'));
  assert.equal(await pergunta(), null);
  assert.equal(envios.length, 2);
  assert.equal(painelMes(m.estado).aClassificar.quantidade, 0);
  // um estabelecimento novo volta a perguntar
  m.estado.extras.gastos.push(banco(12, '2026-12-18', 5.5, 'Feira Nova'));
  assert.ok(await pergunta());
  assert.equal(envios.length, 3);
  // opção solta (de outra enquete) não é desta pergunta
  assert.equal(O.tocarClassificar(m.estado, 'Reiniciar agora', AGORA), null);
});

// ---------- decisões do dono (21/12/2026): desfazer, gasto marcado à mão fora da regra, nomes juntados ----------
test('f05 g) Desfazer pelo painel: a regra some, os lançamentos voltam a "a classificar" e o total sobe de novo, centavo a centavo', (t) => {
  const estado = ESTADO();
  estado.extras.gastos.push(banco(13, '2026-12-10', 7.35, 'MERCADINHO AZUL 02/03'));
  const m = montar(t, estado);
  const antes = painelMes(m.estado);
  assert.equal(antes.aClassificar.quantidade, 3);
  assert.equal(cents(antes.aClassificar.total), cents(40.10) + cents(22.35) + cents(7.35));
  assert.equal(m.painel.acao({ acao: 'orcamentoClassificar', id: 2, casa: true }).ok, true);
  const meio = painelMes(m.estado);
  assert.equal(meio.aClassificar.quantidade, 1);
  assert.equal(cents(meio.aClassificar.total), cents(22.35));
  assert.deepEqual(meio.classificadosPorRegra.map((g) => g.id).sort(), [13, 2]);
  assert.ok(meio.classificadosPorRegra.every((g) => g.chave === 'mercadinho azul' && g.casa === true));
  // Desfazer pela chave (como o botão da dobra faz), sem id
  const r = m.painel.acao({ acao: 'orcamentoClassificar', chave: 'mercadinho azul', casa: null });
  assert.equal(r.ok, true, r.texto);
  assert.deepEqual(m.estado.extras.escopoCasa, {});
  const depois = painelMes(m.estado);
  assert.equal(depois.aClassificar.quantidade, 3);
  assert.equal(cents(depois.aClassificar.total), cents(antes.aClassificar.total));
  assert.equal(cents(depois.total.realizado), cents(antes.total.realizado));
  assert.deepEqual(depois.classificadosPorRegra, []);
  assert.deepEqual(depois.regrasDoDono, []);
});

test('f05 h) gasto marcado à mão (confirmado) como "outros" não é alcançado pela regra; o não marcado do mesmo estabelecimento é', (t) => {
  const estado = ESTADO();
  estado.extras.gastos.push(
    banco(14, '2026-12-11', 9.9, 'Mercadinho Azul', { confirmado: true }),                       // dono marcou "outros" à mão
    banco(15, '2026-12-12', 6.6, 'Mercadinho Azul', { manual: true }));                     // anotado e decidido à mão
  const m = montar(t, estado);
  assert.equal(O.escopoDoGasto(estado.extras.gastos.find((g) => g.id === 14), { 'mercadinho azul': { casa: true } }).elegivel, false);
  assert.equal(m.painel.acao({ acao: 'orcamentoClassificar', id: 2, casa: true }).ok, true);
  const o = painelMes(m.estado);
  const pend = o.aClassificar.itens.map((i) => i.id).sort((a, b) => a - b);
  assert.deepEqual(pend, [14, 15, 3].sort((a, b) => a - b), 'os marcados à mão seguem a classificar como antes');
  assert.deepEqual(o.classificadosPorRegra.map((g) => g.id), [2], 'só o não marcado foi alcançado');
  assert.equal(cents(o.aClassificar.total), cents(22.35) + cents(9.9) + cents(6.6));
  const marcado = m.estado.extras.gastos.find((g) => g.id === 14);
  assert.equal(marcado.cat, 'outros'); assert.equal(marcado.confirmado, true);
  // com "Não é" a regra também não tira o marcado à mão de "a classificar"
  m.painel.acao({ acao: 'orcamentoClassificar', id: 2, casa: false });
  assert.ok(painelMes(m.estado).aClassificar.itens.some((i) => i.id === 14));
});

test('f05 i) "Mercado X 123" e "Mercado X 456" caem na mesma chave: uma regra só, e o payload lista os 2 nomes', (t) => {
  const estado = ESTADO();
  estado.extras.gastos.push(banco(16, '2026-12-13', 30, 'MERCADO X 123'), banco(17, '2026-12-14', 12.5, 'Mercado X 456'));
  const m = montar(t, estado);
  assert.equal(O.chaveEstab('Mercado X 123'), O.chaveEstab('MERCADO X 456'));
  assert.equal(O.chaveEstab('Mercado X 123'), 'mercado x');
  assert.equal(m.painel.acao({ acao: 'orcamentoClassificar', id: 16, casa: true }).ok, true);
  assert.deepEqual(Object.keys(m.estado.extras.escopoCasa), ['mercado x']);
  const o = painelMes(m.estado);
  assert.equal(o.regrasDoDono.length, 1);
  const r = o.regrasDoDono[0];
  assert.equal(r.chave, 'mercado x'); assert.equal(r.casa, true); assert.ok(r.em > 0);
  assert.deepEqual(r.nomes, ['MERCADO X 123', 'Mercado X 456']);
  assert.deepEqual(o.classificadosPorRegra.map((g) => g.id).sort((a, b) => a - b), [16, 17]);
});

test('f05 j) a dobra "Classificados por você" mostra cada regra com os nomes juntados e o botão Desfazer', (t) => {
  const estado = ESTADO();
  estado.extras.gastos.push(banco(16, '2026-12-13', 30, 'MERCADO X 123'), banco(17, '2026-12-14', 12.5, 'Mercado X 456'));
  const m = montar(t, estado);
  const tela = carregarApp();
  assert.ok(!texto(tela.ctx.detalhesDoOrcamento(m.dados())).includes('Classificados por você'), 'sem regra, sem dobra');
  m.painel.acao({ acao: 'orcamentoClassificar', id: 16, casa: true });
  m.painel.acao({ acao: 'orcamentoClassificar', id: 3, casa: false });
  const x = tela.ctx.detalhesDoOrcamento(m.dados());
  const tx = texto(x);
  assert.match(tx, /Classificados por você \(3\)/);
  assert.match(tx, /2 nomes: MERCADO X 123, Mercado X 456/);
  assert.match(tx, /1 nome: Padaria Sol 01\/03/);
  assert.match(tx, /faz os gastos dele voltarem para classificar/);
  const desfazer = todos(x, (n) => n.tagName === 'BUTTON' && n.textContent === 'Desfazer');
  assert.equal(desfazer.length, 2, 'um Desfazer por regra');
});

test('f05 k) item marcado à mão em "a classificar": sem botões que não fariam nada, com o aviso, e o WhatsApp não pergunta por ele', async (t) => {
  const estado = { extras: { gastos: [banco(20, '2026-12-15', 18.4, 'Bazar Verde', { confirmado: true })] } };
  const m = montar(t, estado);
  const o = painelMes(m.estado);
  assert.deepEqual(o.aClassificar.itens.map((i) => [i.id, i.marcadoPorVoce]), [[20, true]]);
  const x = carregarApp().ctx.classificarDaCasa(m.dados());
  assert.match(texto(x), /Você escolheu a categoria deste gasto à mão/);
  assert.equal(todos(x, (n) => n.tagName === 'BUTTON' && (n.textContent === 'É da casa' || n.textContent === 'Não é')).length, 0);
  const envios = [];
  const r = await O.perguntarClassificar({ estado: m.estado, perguntar: async (titulo) => { envios.push(titulo); return true; }, salvarEstado: m.salvarEstado, agora: () => AGORA });
  assert.equal(r, null); assert.equal(envios.length, 0);
});
