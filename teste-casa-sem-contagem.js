'use strict';
// f04/UX55 — "marcado em falta, sem contagem" é um estado diferente de "estoque zero" em todo o caminho:
// backend (listaEstoque, contagem-casa, previsão), plano/estimativa, recebimento, "usei", WhatsApp, payload e painel.
// Quantidade desconhecida nunca vira 0 nem 1. Avisos de pacote/quantidade viram uma ação só por item. Importação idempotente.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { criarExtras } = require('./extras');
const { criarPainelCasa } = require('./painel-casa');
const { criarPrecosEstoque } = require('./precos-estoque');
const { contagemCasa } = require('./contagem-casa');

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
  vm.runInContext(fonte + '\n;globalThis.__tela = { abaCasa, itemDoEstoque, estoqueDaCasa, estoqueEmFalta, confirmarRecebimento };', ctx);
  return ctx.__tela;
}
const texto = (nos) => [].concat(nos).flat(3).filter(Boolean).map((n) => n.textContent).join('\n');

// ---------- fixtures (anonimizadas) ----------
// cafe/feijao/leite: marcados em falta SEM contagem (acabou, acabando, pouco); arroz: contado, zero; sal: tem.
const ESTOQUE = { cafe: { estado: 'acabou', min: 1 }, arroz: { qtd: 0, min: 1 }, feijao: { estado: 'acabando', min: 1 }, leite: { estado: 'pouco', min: 1 }, sal: { estado: 'tem', min: 1 } };
const comRelogio = new WeakSet();
function montar(t, { estoque = ESTOQUE, precosDaLista = () => [] } = {}) {
  if (!comRelogio.has(t)) { comRelogio.add(t); t.mock.timers.enable({ apis: ['Date'], now: AGORA }); }
  const estado = { extras: { estoque: JSON.parse(JSON.stringify(estoque)), estoqueEventos: [] } };
  const salvos = [];
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() { salvos.push(1); } });
  const appsLojas = { apps: [], ultima: null, fila: { total: 0, aguardando: 0, lendo: null }, grupos: {} };
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, precosDaLista, appsCasa: () => ({ painel: () => appsLojas, problemas: () => [], horarios: () => null }) });
  return { estado, extras, painel, dados: () => ({ dia: painel.dados() }) };
}
const doItem = (lista, nome) => lista.find((i) => i.nome === nome);

test('f04 a) acabou sem contagem x qtd 0: backend, previsão, payload, painel e WhatsApp distinguem', async (t) => {
  const m = montar(t);
  const lista = m.extras.listaEstoque();
  const info = m.extras.infoEstoque(lista);
  assert.equal(info.cafe.contagem, 'sem_contagem');
  assert.equal(info.arroz.contagem, 'contada');
  assert.equal(doItem(lista, 'cafe').contagem, undefined, 'a lista única não muda: os campos novos vêm à parte');
  assert.equal(doItem(lista, 'arroz').qtd, 0);
  assert.equal(info.cafe.emFalta, true);
  assert.equal(info.arroz.emFalta, true, 'zero contado também está em falta');
  assert.equal(info.sal.emFalta, false);
  // contagem-casa: semContagem é um recorte de emFalta, sem mudar os campos que já existiam
  const cc = contagemCasa({ estoque: lista, agora: AGORA }).emFalta;
  assert.equal(cc.total, 4); assert.equal(cc.semContagem, 3);
  assert.deepEqual({ a: cc.acabou, b: cc.acabando, c: cc.pouco }, { a: 2, b: 1, c: 1 });
  // previsão: sem contagem não inventa quantidade; zero contado calcula
  const d = m.dados().dia;
  const prev = (n) => d.previsao.find((p) => p.nome === n);
  assert.equal(prev('cafe').comprar, null);
  assert.equal(prev('cafe').quantidadeAConfirmar, true);
  assert.equal(typeof prev('arroz').comprar, 'number');
  assert.ok(prev('arroz').comprar >= 1);
  assert.notEqual(prev('arroz').quantidadeAConfirmar, true);
  // payload
  assert.equal(d.contagens.emFalta.semContagem, 3);
  assert.equal(d.estoqueInfo.cafe.contagem, 'sem_contagem');
  // WhatsApp
  const zap = await m.extras.comando('estoque');
  assert.match(zap, /• cafe: sem contagem \(marcado em falta\)/);
  assert.match(zap, /• arroz: 0 \(contado\)/);
  // painel
  const tela = carregarApp();
  const cafe = texto(tela.itemDoEstoque(doItem(d.estoque, 'cafe'), 'estoque-cafe'));
  assert.match(cafe, /marcado em falta, sem contagem/);
  assert.doesNotMatch(cafe, /Quantidade disponível: 0/);
  const arroz = texto(tela.itemDoEstoque(doItem(d.estoque, 'arroz'), 'estoque-arroz'));
  assert.match(arroz, /Quantidade disponível: 0 /);
  assert.doesNotMatch(arroz, /sem contagem/);
});

test('f04 b) acabando e pouco sem contagem também aparecem como sem contagem', (t) => {
  const m = montar(t);
  const d = m.dados().dia;
  const tela = carregarApp();
  for (const nome of ['feijao', 'leite']) {
    assert.equal(d.estoqueInfo[nome].contagem, 'sem_contagem', nome);
    assert.match(texto(tela.itemDoEstoque(doItem(d.estoque, nome), 'estoque-' + nome)), /marcado em falta, sem contagem/, nome);
  }
  const sal = texto(tela.itemDoEstoque(doItem(d.estoque, 'sal'), 'estoque-sal'));
  assert.doesNotMatch(sal, /marcado em falta/, 'quem não está em falta não leva o aviso');
  // o predicado do painel é o do backend
  assert.equal(tela.estoqueEmFalta({ estado: 'tem', emFalta: true }), true);
  assert.equal(tela.estoqueEmFalta({ estado: 'acabou', emFalta: false }), false);
  assert.equal(tela.estoqueEmFalta({ estado: 'pouco' }), true, 'payload antigo continua valendo');
});

test('f04 c) plano e estimativa só somam item com quantidade conhecida e contam os que ficaram fora', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: AGORA });
  const estado = { precosEstoque: { itens: {} } };
  const agora = AGORA;
  for (const n of ['cafe', 'arroz', 'leite']) estado.precosEstoque.itens[n] = { nome: n, atual: { loja: 'amazon', titulo: n === 'leite' ? 'Leite 1L' : n + ' 1kg', preco: 10, em: agora }, hist: [] };
  const itens = [
    { nome: 'cafe', estado: 'acabou', qtd: null, minimo: 1, qtdPacote: 1, unPacote: 'kg' },
    { nome: 'arroz', estado: 'acabou', qtd: 0, minimo: 2, qtdPacote: 1, unPacote: 'kg' },
    { nome: 'leite', estado: 'pouco', qtd: null, minimo: 1, qtdPacote: 1, unPacote: 'L' },
  ];
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => itens, buscar: async () => null });
  const plano = P.planoMensal({ dias: 30 });
  assert.deepEqual(plano.itens.map((i) => i.nome).sort(), ['arroz', 'cafe', 'leite'], 'pouco entra no plano');
  const por = (n) => plano.itens.find((i) => i.nome === n);
  assert.equal(por('cafe').quantidadeAConfirmar, true); assert.equal(por('cafe').sugerido, null); assert.equal(por('cafe').custo, null);
  assert.equal(por('leite').quantidadeAConfirmar, true); assert.equal(por('leite').custo, null);
  assert.equal(por('arroz').sugerido, 2); assert.equal(por('arroz').custo, 20);
  assert.equal(plano.total, 20, 'só o arroz entra no total');
  assert.equal(plano.foraDoTotal, 2, 'dois itens ficaram fora por falta de quantidade');
  assert.match(P.textoPlanoMensal(), /quantidade a confirmar/);
  assert.match(P.textoPlanoMensal(), /2 itens? fora/);
  const lista = P.textoLista();
  assert.match(lista, /Estimativa do que já tem preço \(1 de 3\): \*R\$ 20,00\*/);
  assert.match(lista, /2 itens? sem quantidade ficaram fora da estimativa/);
});

test('f04 d) receber pedido de item sem contagem não inventa saldo', (t) => {
  const { criarCompras } = require('./compras');
  const m = montar(t);
  const estado = m.estado;
  estado.compras = { seq: 0, revisao: 0, itens: [], pedidos: [
    { id: 'p1', itens: [{ id: 1, nome: 'cafe', qtd: 2, oferta: { loja: 'amazon', referencia: 'cafe', preco: 1000, url: 'https://www.amazon.com.br/dp/B012345678' } }],
      registros: [{ id: 'r1', loja: 'amazon', numero: 'AMZ1', situacao: 'anotado', em: AGORA }] },
  ] };
  const compras = criarCompras({ estado, salvarEstado() {}, extras: m.extras, mercado: null, contas: null, navegador: null });
  const antes = m.extras.listaEstoque().find((i) => i.nome === 'cafe');
  assert.equal(antes.qtd, null);
  const r = compras.acao({ acao: 'pedidoRecebido', pedido: 'p1', registro: 'r1', repor: [{ id: 1, atual: null, qtd: 2 }] });
  assert.equal(r.ok, true, JSON.stringify(r));
  const depois = estado.extras.estoque.cafe;
  assert.equal(depois.qtd ?? null, null, 'continua sem contagem: não virou 2 nem 0');
  assert.equal(depois.estado, 'tem', 'o fluxo de "já comprei": o item deixa de estar em falta');
  const ev = estado.extras.estoqueEventos.filter((e) => e.item === 'cafe');
  assert.equal(ev.length, 1, 'o evento de recebimento fica registrado');
  assert.equal(ev[0].tipo, 'recebimento');
  // repetir o mesmo recebimento não duplica o evento
  const { receberEntrega } = require('./estoque-ledger');
  const again = receberEntrega(estado.extras, { entrega: 'r1', item: 'cafe', delta: 2 });
  assert.equal(again.aplicar, false);
  assert.equal(estado.extras.estoqueEventos.filter((e) => e.item === 'cafe').length, 1);
  // acabando e pouco: mesmo tratamento
  for (const nome of ['feijao', 'leite']) {
    const X = { estoque: { [nome]: { estado: m.estado.extras.estoque[nome].estado, qtd: null } }, estoqueEventos: [] };
    const ev2 = receberEntrega(X, { entrega: 'rx', item: nome, delta: 3 });
    assert.equal(ev2.ok, true); assert.equal(ev2.semContagem, true); assert.equal(ev2.saldoAlvo, null, nome);
  }
});

test('f04 e) "usei X" sem contagem não registra consumo quantificado', async (t) => {
  const m = montar(t);
  const r = await m.extras.comando('usei cafe');
  assert.match(r, /cafe/);
  assert.match(r, /sem contagem/);
  const e = m.estado.extras.estoque.cafe;
  assert.equal(e.qtd ?? null, null, 'não virou 0');
  assert.equal(e.estado, 'acabou', 'a marcação de falta continua');
  assert.ok(!e.usos || e.usos.length === 0, 'nenhum uso de 1 unidade inventado');
  assert.equal(m.estado.extras.estoqueEventos.filter((x) => x.tipo === 'consumo').length, 0);
  // com contagem continua como antes
  m.estado.extras.estoque.sal.qtd = 3;
  assert.match(await m.extras.comando('usei sal'), /sal: 2\./);
  assert.equal(m.estado.extras.estoque.sal.usos.length, 1);
});

test('f04 f) avisos: 3 itens sem pacote geram 1 aviso no Hoje e 1 ação por item só no cartão do estoque', (t) => {
  const m = montar(t, { estoque: { cafe: { estado: 'acabou', min: 1 }, feijao: { estado: 'acabando', min: 1 }, leite: { estado: 'pouco', min: 1 } } });
  const d = m.painel.dados();
  const avisos = m.painel.hoje({ ...d, estacao: null, duvidas: [], conversas: [] }).filter((a) => /🧺/.test(a.icone));
  assert.equal(avisos.length, 1, avisos.map((a) => a.titulo).join(' | '));
  assert.match(avisos[0].titulo, /3 itens/);
  assert.match(avisos[0].texto, /sem pacote ou quantidade/);
  // um ou dois itens também agrupam em um aviso só
  const dois = montar(t, { estoque: { cafe: { estado: 'acabou', min: 1 }, leite: { estado: 'pouco', min: 1 } } });
  const d2 = dois.painel.dados();
  assert.equal(dois.painel.hoje({ ...d2, estacao: null, duvidas: [], conversas: [] }).filter((a) => /🧺/.test(a.icone)).length, 1);
  // cartão do estoque: uma ação por item, com o mesmo rótulo
  const tela = carregarApp();
  for (const base of d.estoque) {
    const e = { ...base, ...d.estoqueInfo[base.nome] }; // como a aba Casa junta o item com o que o backend mandou à parte
    const no = tela.itemDoEstoque(e, 'estoque-' + e.nome);
    const acoes = [no].flat().flatMap((n) => [n, ...n.querySelectorAll('summary')]).filter((n) => n.tagName === 'SUMMARY' && /Definir pacote e quantidade/.test(n.textContent));
    assert.equal(acoes.length, 1, 'uma ação por item: ' + e.nome);
    assert.equal(texto(no).split('Definir pacote e quantidade').length - 1, 1, 'o rótulo não se repete no cartão de ' + e.nome);
  }
  // item com pacote e contagem não leva a ação
  const certo = tela.itemDoEstoque({ nome: 'sal', estado: 'acabou', qtd: 0, minimo: 1, qtdPacote: 1, unPacote: 'kg', contagem: 'contada', emFalta: true, definirPacoteQtd: false }, 'estoque-sal');
  assert.doesNotMatch(texto(certo), /Definir pacote e quantidade/);
  assert.match(texto(certo), /Editar produto/);
});

test('f04 g) o mesmo loteNovo duas vezes não soma de novo', (t) => {
  const m = montar(t);
  const corpo = { acao: 'loteNovo', nome: 'sal', qtd: 2, entrada: '2026-12-16', validade: '2027-04-01' };
  assert.equal(m.painel.acao(corpo).ok, true);
  const r2 = m.painel.acao(corpo);
  assert.equal(r2.ok, true);
  const lotes = m.estado.extras.estoque.sal.lotes;
  assert.equal(lotes.length, 1);
  assert.equal(lotes[0].qtd, 2, 'repetir não soma');
  // outra quantidade na mesma data é outra entrada e soma, como antes
  assert.equal(m.painel.acao({ ...corpo, qtd: 3 }).ok, true);
  assert.equal(m.estado.extras.estoque.sal.lotes[0].qtd, 5);
  // origem+id explícitos: a mesma origem+id nunca soma, mesmo com outra quantidade
  const L = require('./lotes');
  const X = { estoque: { sal: {} } };
  assert.equal(L.adicionarLote(X, 'sal', { qtd: 1, entrada: '2026-12-16', validade: '2027-04-01', origem: 'nota', id: 'n1' }).somou, false);
  const rep = L.adicionarLote(X, 'sal', { qtd: 1, entrada: '2026-12-16', validade: '2027-04-01', origem: 'nota', id: 'n1' });
  assert.equal(rep.repetido, true);
  assert.equal(X.estoque.sal.lotes[0].qtd, 1);
});

test('f04 h) nota com número não duplica; sem número fica pendente com a chave antiga', async () => {
  const estado = {};
  const nota = (extra) => JSON.stringify({ loja: 'Mercado X', data: '11/12/2026', total: 10, itens: [{ nome: 'Arroz', preco_total: 4 }, { nome: 'Feijão', preco_total: 6 }], ...extra });
  let corrente = nota({ numero: '000123' });
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar: async () => true, claude: async () => corrente });
  const foto = { downloadMedia: async () => ({ data: Buffer.from('x').toString('base64'), mimetype: 'image/jpeg' }) };
  assert.doesNotMatch(await mercado.registrarNota(foto, ''), /já foi lançada/);
  assert.match(await mercado.registrarNota(foto, ''), /já foi lançada/, 'mesmo número: não soma');
  corrente = nota({ numero: '000124' });
  assert.doesNotMatch(await mercado.registrarNota(foto, ''), /já foi lançada/, 'outra nota da mesma loja, dia e total tem outro número');
  corrente = nota({});
  assert.doesNotMatch(await mercado.registrarNota(foto, ''), /já foi lançada/);
  assert.match(await mercado.registrarNota(foto, ''), /já foi lançada/, 'sem número a chave antiga continua valendo');
  assert.deepEqual(estado.mercadoProd.notasSemNumero, ['mercado x|2026-12-11|10.00'], 'a nota sem número fica registrada como pendente');
});

test('f04 h2) nota lançada antes da f04 (chave sem número) não volta a ser lançada quando reenviada com número', async () => {
  const estado = { mercadoProd: { notas: ['mercado x|2026-12-11|10.00'] } }; // gravada pelo código antigo, que não guardava o número
  const nota = JSON.stringify({ loja: 'Mercado X', data: '11/12/2026', total: 10, numero: '000123', itens: [{ nome: 'Arroz', preco_total: 4 }, { nome: 'Feijão', preco_total: 6 }] });
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar: async () => true, claude: async () => nota });
  const foto = { downloadMedia: async () => ({ data: Buffer.from('x').toString('base64'), mimetype: 'image/jpeg' }) };
  assert.match(await mercado.registrarNota(foto, ''), /já foi lançada/);
  assert.deepEqual(estado.mercadoProd.notas, ['mercado x|2026-12-11|10.00'], 'nada novo gravado');
});

test('f04 i) confirmar recebimento de item sem contagem diz "sem contagem", nunca "null em estoque"', () => {
  const tela = carregarApp();
  const fazer = () => null;
  const no = tela.confirmarRecebimento({ id: 'p1' }, { id: 'r1', reposicao: [{ id: 'a', nome: 'café', qtd: null, limite: 2 }, { id: 'b', nome: 'arroz', qtd: 0, limite: 1 }] }, fazer);
  const txt = texto(no);
  assert.match(txt, /café \(sem contagem\)/);
  assert.match(txt, /arroz \(0 em estoque\)/);
  assert.doesNotMatch(txt, /null/);
});

test('L10: previsão indisponível mantém quantidade a confirmar ao importar em cópia', t => {
  const { estado, extras } = montar(t, { estoque: { cafe: ESTOQUE.cafe } });
  const copia = structuredClone(estado);
  const compras = require('./compras').criarCompras({ estado: copia, extras, salvarEstado() {}, navegador: null });
  assert.equal(compras.preverConsumo()[0].estimativaDisponivel, false);
  const r = compras.acao({ acao: 'importar', revisao: 0 });
  assert.equal(r.ok, true, r.texto);
  const [item] = copia.compras.itens;
  assert.equal(item.qtd, null);
  assert.equal(item.quantidadeAConfirmar, true);
  assert.equal(estado.compras, undefined);
});

test('L10: pendência f04, três consumidores ainda inferem uma unidade sem contagem', async t => {
  const { estado, extras } = montar(t, { estoque: { cafe: ESTOQUE.cafe } });
  const casa = require('./casa-assistente').criarCasaAssistente({ estado, extras });
  const [falta] = casa.faltando();
  assert.equal(falta.qtd, null);
  // Caracterização temporária de casa-assistente.js:42,50, orcamento.js:240 e fontes-balcao.js:267.
  assert.equal(casa.semana()[0].sugerido, 1);
  assert.equal(require('./orcamento').planoDoMes({ faltantes: [falta] }).itens[0].qtd, 1);
  const fontes = require('./fontes-balcao').criarFontes({ estado, extras: () => extras });
  assert.equal((await fontes.cesta()).itens[0].quantidade, 1);
});
