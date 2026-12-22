'use strict';
// f04/UX58 — a situação de um pedido só aparece com evidência e origem; nunca "enviado"/"recebido" por inferência;
// cada pedido aparece uma vez; cabeçalho, resumo e pós-compra usam a mesma contagem; link de busca não é anúncio.
// Fakes do Gmail e dos apps, fixtures anonimizadas, relógio fixo; nada de rede, loja ou Correios reais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { unificar } = require('./compras-entregas');

const AGORA = Date.parse('2026-12-21T12:00:00-03:00');
const H = 3600000;
const fonteApp = () => require('./painel-web-fonte').lerAppWeb();

// ---------- DOM mínimo em memória (mesmo do teste-casa-ofertas-item.js) ----------
class No {
  constructor(tag, texto) { this.nodeType = texto !== undefined ? 3 : 1; this.tagName = String(tag || '').toUpperCase(); this._texto = texto; this.children = []; this.attrs = {}; this.className = ''; this.dataset = {}; this.listeners = {}; this.style = {};
    const self = this; this.classList = { add: (...c) => { self.className = [...new Set((self.className + ' ' + c.join(' ')).split(/\s+/).filter(Boolean))].join(' '); }, remove: () => {}, toggle: () => {}, contains: (c) => self.className.split(/\s+/).includes(c) }; }
  append(...xs) { for (const x of xs) { const n = typeof x === 'object' && x ? x : new No('#t', String(x)); n.parentNode = this; this.children.push(n); } }
  appendChild(n) { this.append(n); return n; }
  replaceChildren(...xs) { this.children = []; this.append(...xs); }
  remove() {} replaceWith() {}
  setAttribute(k, v) { this.attrs[k] = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); if (k === 'value') this.value = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  dispatchEvent() { return true; }
  focus() {} blur() {} select() {} showModal() {} close() {} reportValidity() { return true; }
  get textContent() { return this.nodeType === 3 ? this._texto : this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { if (this.nodeType === 3) this._texto = String(v); else { this.children = []; if (v !== '' && v != null) this.append(String(v)); } }
  todos(f, o = []) { for (const c of this.children) { if (c.nodeType === 1) { if (f(c)) o.push(c); c.todos(f, o); } } return o; }
  querySelectorAll() { return []; }
  querySelector() { return null; }
  closest() { return null; }
}
function carregarApp() {
  const ids = {};
  const document = { createElement: (t) => new No(t), createTextNode: (s) => new No('#t', String(s)), getElementById: (id) => ids[id] || (ids[id] = new No('div')),
    body: new No('body'), documentElement: new No('html'), visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null };
  const ctx = { document, location: { hash: '#casa/encomendas', href: 'http://x/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {},
    setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, clearInterval() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async () => { throw new Error('sem rede'); }, navigator: {}, requestAnimationFrame: () => 0, Event: class { constructor(t) { this.type = t; } },
    console, Intl, Date, Math, JSON, Map, Set, Promise, AbortSignal: { timeout: () => ({}) }, history: { replaceState() {} }, scrollTo() {}, innerWidth: 400 };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const fonte = fonteApp().replace(/\niniciar\(\);\s*$/, '\n');
  assert.notEqual(fonte, fonteApp(), 'o iniciar() final foi retirado só para o teste');
  vm.runInContext(fonte + '\n;globalThis.__tela = { entregasDaCasa, resumoEntregas, abaCasa, painelPosCompraP3, setD: (v) => { D = v; } };', ctx);
  return ctx.__tela;
}
const texto = (nos) => [].concat(nos).flat(3).filter(Boolean).map((n) => n.textContent).join('\n');

// ---------- fixtures (anonimizadas) ----------
const gmailPedido = (numero, registro = {}) => ({ id: 'p-' + numero, origem: 'gmail', itens: [], registros: [{ id: 'r-' + numero, loja: 'shopee', numero, rastreio: null, situacao: 'anotado', em: AGORA - 48 * H, ...registro }] });
const lojaLeitura = (em, extra = {}) => ({ situacao: 'confirmed', envio: null, pagamentos: ['approved'], em, ...extra });
const unir = (extra = {}) => unificar({ agora: AGORA, ...extra });

test('a) Correios só com código de rastreio: desconhecida, evidência "código informado, sem leitura", nunca "Enviado"', () => {
  const u = unir({ encomendas: [{ id: 1, cod: 'AA123456789BR', nome: 'caixa' }] });
  assert.equal(u.lista.length, 1);
  const e = u.lista[0];
  assert.equal(e.etapa, 'desconhecida');
  assert.equal(e.origem, 'correios');
  assert.match(e.evidencia, /código de rastreio informado, sem leitura/);
  assert.doesNotMatch(JSON.stringify(e), /enviado/i, 'sem leitura dos Correios nada diz "enviado"');
  assert.equal(u.correios[0].etapa, 'desconhecida', 'o campo antigo também');
  const tela = carregarApp();
  const t = texto(tela.entregasDaCasa({ dia: { entregas: u }, encomendas: [{ id: 1, cod: 'AA123456789BR' }] }));
  assert.match(t, /Situação desconhecida/);
  assert.doesNotMatch(t, /Enviado/);
  assert.match(t, /código de rastreio informado, sem leitura dos Correios/);
});

test('b1) pedido enviado com leitura atual da loja cobre o estoque', () => {
  const { criarCompras } = require('./compras');
  const montar = (registro) => {
    const extras = { listaEstoque: () => [{ nome: 'cafe', estado: 'acabou', qtd: 0, minimo: 1 }] };
    const estado = { extras: { estoque: {} }, compras: { seq: 0, revisao: 0, itens: [], pedidos: [
      { id: 'p1', itens: [{ id: 1, nome: 'cafe', qtd: 2, oferta: { loja: 'amazon', referencia: 'cafe', preco: 1000, url: 'https://www.amazon.com.br/dp/B012345678' } }],
        registros: [{ id: 'r1', loja: 'amazon', numero: 'AMZ1', situacao: 'anotado', em: AGORA - 24 * H, ...registro }] }] } };
    return criarCompras({ estado, salvarEstado() {}, extras, mercado: null, contas: null, navegador: null, agora: () => AGORA }).itensACaminho();
  };
  const enviado = montar({ leituraLoja: lojaLeitura(AGORA - H, { envio: 'shipped' }) });
  assert.equal(enviado.length, 1);
  assert.equal(enviado[0].qtd, 2);
  assert.equal(enviado[0].de[0].etapa, 'enviado');
});
test('b2) pedido anotado sem leitura não cobre estoque (previsão)', () => {
  const { criarCompras } = require('./compras');
  const extras = { listaEstoque: () => [{ nome: 'cafe', estado: 'acabou', qtd: 0, minimo: 1 }] };
  const estado = { extras: { estoque: {} }, compras: { seq: 0, revisao: 0, itens: [], pedidos: [
    { id: 'p1', itens: [{ id: 1, nome: 'cafe', qtd: 2, oferta: { loja: 'amazon', referencia: 'cafe', preco: 1000, url: 'https://www.amazon.com.br/dp/B012345678' } }],
      registros: [{ id: 'r1', loja: 'amazon', numero: 'AMZ1', situacao: 'anotado', em: AGORA - 24 * H }] }] } };
  const c = criarCompras({ estado, salvarEstado() {}, extras, mercado: null, contas: null, navegador: null, agora: () => AGORA });
  assert.deepEqual(c.itensACaminho(), []);
});

test('c) leitura de 25 h vira desconhecida, mas o último estado lido aparece com a data', () => {
  const u = unir({ pedidos: [gmailPedido('S100', { leituraLoja: lojaLeitura(AGORA - 25 * H, { envio: 'shipped' }) })] });
  const e = u.lista[0];
  assert.equal(e.etapa, 'desconhecida');
  assert.deepEqual(e.ultimaLeitura, { etapa: 'enviado', em: AGORA - 25 * H });
  assert.match(e.evidencia, /último estado lido em 20\/12 \(enviado\)/);
  assert.ok(e.lacunas.includes('sem leitura atual'));
  const atual = unir({ pedidos: [gmailPedido('S101', { leituraLoja: lojaLeitura(AGORA - 23 * H, { envio: 'shipped' }) })] }).lista[0];
  assert.equal(atual.etapa, 'enviado');
  assert.equal(atual.ultimaLeitura, null);
  assert.match(atual.evidencia, /leitura da loja em 20\/12: enviado/);
  const t = texto(carregarApp().entregasDaCasa({ dia: { entregas: u } }));
  assert.match(t, /último estado lido em 20\/12/);
});

test('d) o mesmo pedido no Gmail e no app, e o mesmo rastreio em encomendas e correios, aparecem uma vez com as origens', () => {
  const pedidos = [gmailPedido('261209D35P4D20', { rastreio: 'AA123456789BR' })];
  const appPedidos = { shopee: { em: AGORA - H, itens: [{ nome: 'Pedido 261209D35P4D20 - Fralda G', situacao: 'A caminho' }, { nome: 'Fone sem pedido no Gmail', situacao: 'Entregue' }] } };
  const encomendas = [{ id: 1, cod: 'AA123456789BR' }, { id: 2, cod: 'BB987654321BR' }, { id: 3, cod: 'BB987654321BR', nome: 'repetida' }];
  const u = unir({ pedidos, encomendas, appPedidos });
  assert.equal(u.lista.length, 3, 'pedido(Gmail+app+Correios), Correios BB e item só do app');
  const p = u.lista.find((e) => e.numero === '261209D35P4D20');
  assert.deepEqual([...p.origens].sort(), ['app', 'correios', 'gmail']);
  assert.equal(p.origem, 'gmail');
  assert.equal(u.lista.filter((e) => e.rastreio === 'BB987654321BR').length, 1);
  assert.equal(u.lista.filter((e) => e.rastreio === 'AA123456789BR').length, 1);
  const soApp = u.lista.find((e) => e.origem === 'app');
  assert.match(soApp.evidencia, /leitura do app em 21\/12: Entregue/);
  assert.equal(u.contagem.total, 3);
  const t = texto(carregarApp().entregasDaCasa({ dia: { entregas: u } }));
  assert.equal(t.split('261209D35P4D20').length - 1, 1, 'o pedido é desenhado uma vez');
  assert.match(t, /Confirmação por e-mail \+ Código dos Correios \+ Leitura do app/);
});

test('e) lacunas: sem valor, sem itens, sem prazo e sem leitura atual aparecem', () => {
  const u = unir({ pedidos: [gmailPedido('S200')] });
  assert.deepEqual(u.lista[0].lacunas, ['sem valor', 'sem itens', 'sem prazo', 'sem leitura atual']);
  const completo = unir({ pedidos: [{ id: 'p', itens: [{ nome: 'Café', qtd: 1 }], registros: [{ id: 'r', loja: 'amazon', numero: 'A1', situacao: 'anotado', em: AGORA - H, entregaPrevista: '2026-12-25',
    comprovantes: { compra: { centavos: 1000 } }, leituraLoja: lojaLeitura(AGORA - H, { situacao: 'processing' }) }] }] }).lista[0];
  assert.deepEqual(completo.lacunas, []);
  assert.equal(completo.origem, 'comprovante');
  const t = texto(carregarApp().entregasDaCasa({ dia: { entregas: u } }));
  assert.match(t, /Falta: sem valor, sem itens, sem prazo, sem leitura atual/);
  assert.match(t, /Detalhes/, 'detalhe numa dobra');
});

test('f) cabeçalho, resumo e pós-compra mostram o mesmo número de sem status', () => {
  const pedidos = [gmailPedido('S301'), gmailPedido('S302'), gmailPedido('S303', { leituraLoja: lojaLeitura(AGORA - H, { envio: 'shipped' }) })];
  const u = unir({ pedidos, encomendas: [{ id: 1, cod: 'AA123456789BR' }] });
  assert.equal(u.contagem.semStatus, 3, '2 pedidos sem leitura + 1 Correios sem leitura');
  assert.deepEqual({ total: u.contagem.total, aCaminho: u.contagem.aCaminho, atrasados: u.contagem.atrasados, entregues: u.contagem.entregues }, { total: 4, aCaminho: 1, atrasados: 0, entregues: 0 });
  const tela = carregarApp();
  const d = { dia: { entregas: u, estoque: [], precos: [] }, encomendas: [{ id: 1, cod: 'AA123456789BR' }] };
  tela.setD(d);
  const resumo = texto(tela.resumoEntregas(d));
  assert.match(resumo, /3 pedidos sem informação de trânsito/);
  const aba = tela.abaCasa(d, 'compras');
  // f11-3: o cabeçalho antigo ("3 pedidos sem status") virou o selo "Sem rastreio" em cada linha de "A caminho"; o número é o mesmo, 3
  const linhas = [].concat(aba).flat(3).filter(Boolean).flatMap((n) => (n.nodeType === 1 ? [n, ...n.todos((y) => y.className.split(' ').includes('item-linha'))] : []))
    .filter((n) => n.className.split(' ').includes('item-linha'));
  assert.equal(linhas.filter((l) => /Sem rastreio/.test(l.textContent)).length, 3);
  const c = { pedidos, capacidade: [] };
  assert.match(texto(tela.painelPosCompraP3(c)), /3 sem informação de trânsito/);
});

test('g) rótulo do link: sem tipo ou "colado" é busca na loja; só anúncio vira "Ver anúncio"', () => {
  const fonte = fonteApp();
  const trechos = fonte.split('\n').filter((l) => /Ver anúncio', 'bt|'Ver anúncio' : 'Ver busca na loja'/.test(l) && /linkTipo/.test(l));
  assert.equal(trechos.length, 3, 'os 3 rótulos de link');
  const rotulo = vm.runInNewContext("(t) => ['anuncio', 'produto'].includes(t) ? 'Ver anúncio' : 'Ver busca na loja'");
  for (const t of [undefined, null, 'colado', 'busca']) assert.equal(rotulo(t), 'Ver busca na loja');
  for (const t of ['anuncio', 'produto']) assert.equal(rotulo(t), 'Ver anúncio');
  for (const l of trechos) assert.match(l, /\['anuncio', 'produto'\]\.includes\(\w+\.linkTipo\) \? 'Ver anúncio' : 'Ver busca na loja'/);
});

test('h) unificar duas vezes dá o mesmo resultado e não altera a entrada', () => {
  const entrada = { pedidos: [gmailPedido('S400', { rastreio: 'AA123456789BR' }), gmailPedido('S400')], encomendas: [{ id: 1, cod: 'AA123456789BR' }, { id: 2, cod: 'BB987654321BR' }],
    appPedidos: { shopee: { em: AGORA, itens: [{ nome: 'S400 fralda', situacao: 'A caminho' }] } } };
  const copia = JSON.parse(JSON.stringify(entrada));
  const a = unir(entrada), b = unir(entrada);
  assert.deepEqual(a, b);
  assert.deepEqual(entrada, copia);
  assert.equal(a.lista.filter((e) => e.numero === 'S400').length, 1);
});

// ---------- gravação da última leitura dos pedidos nos apps (estado.compras.appsLeitura) ----------
function comprasComApps(respostas) {
  const { criarCompras } = require('./compras');
  const estado = { extras: { estoque: {} }, compras: { seq: 0, revisao: 0, itens: [], pedidos: [] } };
  let salvou = 0, t = AGORA;
  let rodada = -1; // uma rodada = uma chamada de entregasNosApps (começa pela shopee)
  const appsCelular = { pedidos: async (loja) => { if (loja === 'shopee') rodada++; return respostas[rodada][loja] || { itens: [] }; }, pesquisar: async () => ({ produtos: [] }) };
  const c = criarCompras({ estado, salvarEstado() { salvou++; }, extras: { listaEstoque: () => [] }, mercado: null, contas: null, navegador: null, appsCelular, agora: () => t });
  return { c, estado, salvou: () => salvou, relogio: (v) => { t = v; } };
}
const ITENS = [{ nome: 'Pedido 261209D35P4D99 - Fralda G', situacao: 'A caminho' }];

test('i) leitura bem-sucedida dos apps grava itens, validaEm e tentativaEm', async () => {
  const x = comprasComApps([{ shopee: { itens: ITENS } }]);
  await x.c.entregasNosApps();
  const l = x.estado.compras.appsLeitura.shopee;
  assert.deepEqual(l, { itens: ITENS, validaEm: AGORA, tentativaEm: AGORA, motivo: null });
  assert.ok(x.salvou() >= 1, 'o estado foi salvo');
  const { leituraDeFonte } = require('./procedencia');
  assert.equal(leituraDeFonte({ ...l, agora: AGORA }).estado, 'atual');
});

test('j) falha não apaga o último sucesso: só tentativaEm e motivo mudam', async () => {
  const x = comprasComApps([{ shopee: { itens: ITENS } }, { shopee: { itens: [], motivo: 'login' } }]);
  await x.c.entregasNosApps();
  x.relogio(AGORA + 3 * H);
  await x.c.entregasNosApps();
  const l = x.estado.compras.appsLeitura.shopee;
  assert.deepEqual(l.itens, ITENS);
  assert.equal(l.validaEm, AGORA);
  assert.equal(l.tentativaEm, AGORA + 3 * H);
  assert.equal(l.motivo, 'login');
  const { leituraDeFonte } = require('./procedencia');
  assert.equal(leituraDeFonte({ ...l, agora: AGORA + 4 * H }).estado, 'desatualizado');
});

test('j2) falha de lojas sem sucesso anterior grava só o motivo, sem itens inventados', async () => {
  const x = comprasComApps([{ shopee: { itens: [], motivo: 'indisponivel' } }]);
  await x.c.entregasNosApps();
  assert.deepEqual(x.estado.compras.appsLeitura.shopee, { itens: [], validaEm: null, tentativaEm: AGORA, motivo: 'indisponivel' });
});

test('k) o payload do painel recebe os pedidos do app na lista e na contagem', async () => {
  const x = comprasComApps([{ shopee: { itens: ITENS } }]);
  await x.c.entregasNosApps();
  x.estado.extras.encomendas = [];
  const { criarPainelCasa } = require('./painel-casa');
  const os = require('node:os');
  const extras = require('./extras').criarExtras({ base: os.tmpdir(), cfg: {}, estado: x.estado, salvarEstado() {} });
  const mercado = require('./mercado').criarMercado({ estado: x.estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({ estado: x.estado, salvarEstado() {}, extras, mercado });
  const real = Date.now;
  Date.now = () => AGORA;
  let dados;
  try { dados = painel.dados(); } finally { Date.now = real; }
  const apps = dados.entregas.lista.filter((e) => e.origem === 'app');
  assert.equal(apps.length, 1);
  assert.equal(apps[0].situacao, 'A caminho');
  assert.match(apps[0].evidencia, /leitura do app em 21\/12: A caminho/);
  assert.equal(dados.entregas.contagem.total, 1);
  assert.equal(dados.entregas.contagem.semStatus, 0, 'o que o app informou não é "sem status"');
});

test('L10: confirmação no e-mail e prazo estimado não comprovam envio ou pagamento', t => {
  t.mock.timers.enable({ apis: ['Date'], now: AGORA });
  const u = unir({ pedidos: [gmailPedido('EXEMPLO42', { entregaPrevista: '2026-12-28' })] });
  assert.equal(u.lista[0].etapa, 'desconhecida');
  assert.equal(u.lista[0].prazo, '2026-12-28');
  const tela = texto(carregarApp().entregasDaCasa({ dia: { entregas: u } }));
  assert.match(tela, /Confirmação por e-mail/);
  assert.match(tela, /28\/12/);
  assert.doesNotMatch(tela, /pagamento aprovado|em trânsito/i);
});
