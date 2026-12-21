'use strict';
// f08 etapa 2 — rotas antigas: todo hash do inventário (f08-inventario.md §1.2) abre a tela nova que recebeu o conteúdo.
// Hoje a Casa muda (O que falta, Onde comprar, Compras); Dinheiro e Robô seguem iguais até as etapas 4 e 5 (a tabela deles já está aqui, sem mudança).
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { lerAppWeb } = require('./painel-web-fonte');

function carregar() {
  const no = () => ({ children: [], classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, dataset: {}, style: {}, append() {}, setAttribute() {}, addEventListener() {}, appendChild() {} });
  const document = { createElement: no, createTextNode: no, getElementById: no, body: no(), documentElement: no(), visibilityState: 'visible', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], activeElement: null };
  const ctx = { document, location: { hash: '' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {}, setInterval: () => 0, setTimeout: () => 0,
    clearTimeout() {}, clearInterval() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), fetch: async () => { throw new Error('sem rede'); }, navigator: {}, requestAnimationFrame: () => 0,
    Event: class {}, console, Intl, Date, Math, JSON, Map, Set, Promise, AbortSignal: { timeout: () => ({}) }, history: { replaceState() {} }, scrollTo() {}, innerWidth: 400 };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const fonte = lerAppWeb().replace(/\niniciar\(\);\s*$/, '\n');
  assert.notEqual(fonte, lerAppWeb(), 'o iniciar() final foi retirado só para o teste');
  vm.runInContext(fonte + '\n;globalThis.__rotas = { destinoAtual, caminhoPainel, DESTINOS, ABAS };', ctx);
  return { ctx, ...ctx.__rotas };
}
const abre = (app, hash) => { app.ctx.location.hash = hash; return [...app.destinoAtual()].slice(0, 3).join('/').replace(/\/$/, '').replace(/\/+$/, ''); };

// hash antigo -> o que destinoAtual() devolve (aba/parte[/id]); '' na parte = raiz da aba
const HOJE = ['hoje', 'hoje/bem-estar', 'hoje/atalhos', 'hoje/pendencias', 'hoje/agenda', 'hoje/tarefas', 'hoje/documentos', 'hoje/conversas'];
const DINHEIRO = ['dinheiro', 'dinheiro/resumo', 'dinheiro/projecao', 'dinheiro/contas', 'dinheiro/cartoes', 'dinheiro/gastos', 'dinheiro/extrato', 'dinheiro/banco', 'dinheiro/financiamentos'];
const ROBO = ['robo', 'robo/conexao', 'robo/assistente', 'robo/historico', 'robo/preferencias', 'robo/diagnostico', 'robo/desempenho', 'robo/notificacoes', 'robo/integracoes', 'robo/auditoria', 'robo/memoria', 'robo/autorizacoes'];
const OUTROS = ['arvore', 'arvore/geral', 'aspirador', 'busca'];
const CASA = {
  casa: 'casa/falta', 'casa/resumo': 'casa/falta', 'casa/lista': 'casa/falta', 'casa/estoque': 'casa/falta', 'casa/lotes': 'casa/falta', 'casa/recorrencia': 'casa/falta', 'casa/equipamentos': 'casa/falta',
  'casa/ofertas': 'casa/onde-comprar', 'casa/precos': 'casa/onde-comprar',
  'casa/compras': 'casa/compras', 'casa/carrinho': 'casa/compras', 'casa/links': 'casa/compras', 'casa/encomendas': 'casa/compras', 'casa/orcamento': 'casa/compras', 'casa/gestao': 'casa/compras', 'casa/economia': 'casa/compras',
  // as três telas que só mostravam "fica em outro lugar" abrem direto o lugar certo
  'casa/faturas': 'dinheiro/contas', 'casa/bem-estar': 'hoje/bem-estar', 'casa/assistente': 'robo/assistente',
  // telas novas
  'casa/falta': 'casa/falta', 'casa/onde-comprar': 'casa/onde-comprar',
};
const ID = {
  'hoje/agenda/7': 'hoje/agenda/7', 'hoje/tarefas/W12': 'hoje/tarefas/W12', 'hoje/tarefas/P3': 'hoje/tarefas/P3', ['hoje/documentos/' + 'a1'.repeat(12)]: 'hoje/documentos/' + 'a1'.repeat(12),
  'hoje/documentos/p4': 'hoje/documentos/p4', ['hoje/conversas/' + 'b2'.repeat(8)]: 'hoje/conversas/' + 'b2'.repeat(8),
  'dinheiro/gastos/15': 'dinheiro/gastos/15', 'dinheiro/contas/9': 'dinheiro/contas/9', 'dinheiro/extrato/b:abc_1': 'dinheiro/extrato/b:abc_1', 'dinheiro/extrato/g:12': 'dinheiro/extrato/g:12',
  // pedido e encomenda abertos são registros dentro de Compras: seguem com o próprio endereço
  ['casa/carrinho/' + 'c3'.repeat(5)]: 'casa/carrinho/' + 'c3'.repeat(5), 'casa/encomendas/4': 'casa/encomendas/4',
};

test('f08 etapa 2: cada hash antigo de Hoje, Dinheiro, Robô e dos demais continua abrindo a mesma tela', () => {
  const app = carregar();
  for (const h of [...HOJE, ...OUTROS]) assert.equal(abre(app, '#' + h), h, h);
  for (const h of ROBO) {
    const p = h.split('/')[1];
    const tela = ['memoria','assistente','preferencias'].includes(p) ? 'configuracoes' : ['desempenho','historico','notificacoes','auditoria','autorizacoes'].includes(p) ? 'historico' : 'conexao';
    assert.equal(abre(app, '#' + h), 'robo/' + tela, h);
    assert.equal(app.destinoAtual()[3], p === tela ? '' : p || '');
  }
  for (const h of DINHEIRO) {
    const parte = h.split('/')[1];
    const tela = !parte || parte === 'resumo' ? 'agora' : ['projecao','financiamentos'].includes(parte) ? 'longo-prazo' : 'mes';
    assert.equal(abre(app, '#' + h), 'dinheiro/' + tela, h);
    assert.equal(app.destinoAtual()[3], parte || '');
  }
});

test('f08 etapa 2: cada hash antigo da Casa abre a tela nova que recebeu o conteúdo', () => {
  const app = carregar();
  for (const [h, novo] of Object.entries(CASA)) assert.equal(abre(app, '#' + h), novo, h);
  assert.equal(abre(app, '#casa/'), 'casa/falta', 'parte vazia');
  assert.equal(abre(app, '#casa/qualquer-coisa'), 'casa/falta', 'parte desconhecida cai na primeira tela da Casa');
});

test('f08 etapa 2: hashes com registro (id) seguem abrindo o registro, com id validado', () => {
  const app = carregar();
  for (const [h, novo] of Object.entries(ID)) assert.equal(abre(app, '#' + h), novo, h);
  assert.equal(abre(app, '#casa/carrinho/zzz'), 'casa/compras', 'id inválido não abre pedido; vira a tela Compras');
  assert.equal(abre(app, '#casa/encomendas/abc'), 'casa/compras');
});

test('f08 etapa 2: links legados (melhorias, chat, hash desconhecido) seguem como antes', () => {
  const app = carregar();
  assert.equal(abre(app, '#melhorias/historico/abc'), 'arvore');
  assert.equal(abre(app, '#melhorias'), 'arvore');
  assert.equal(abre(app, '#chat'), 'arvore');
  assert.equal(abre(app, '#nada/aqui'), 'hoje');
  assert.equal(abre(app, ''), 'hoje');
});

test('f08 etapa 2: o nome antigo traduzido chega à tela como apelido; o nome novo não tem apelido', () => {
  const app = carregar();
  app.ctx.location.hash = '#casa/estoque';
  assert.deepEqual([...app.destinoAtual()], ['casa', 'falta', '', 'estoque']);
  app.ctx.location.hash = '#casa/carrinho';
  assert.deepEqual([...app.destinoAtual()], ['casa', 'compras', '', 'carrinho']);
  app.ctx.location.hash = '#casa/precos';
  assert.deepEqual([...app.destinoAtual()], ['casa', 'onde-comprar', '', 'precos']);
  app.ctx.location.hash = '#casa/falta';
  assert.deepEqual([...app.destinoAtual()], ['casa', 'falta', '', '']);
  app.ctx.location.hash = '#casa';
  assert.deepEqual([...app.destinoAtual()], ['casa', 'falta', '', '']);
});

test('f08 etapa 2: os nomes antigos continuam em DESTINOS (apelidos) e os novos entram; o caminho mostra os nomes novos', () => {
  const app = carregar();
  const casa = [...app.DESTINOS.casa];
  for (const antigo of ['lista', 'lotes', 'recorrencia', 'estoque', 'precos', 'ofertas', 'compras', 'carrinho', 'links', 'encomendas', 'orcamento', 'economia']) assert.ok(casa.includes(antigo), antigo);
  for (const novo of ['falta', 'onde-comprar', 'compras']) assert.ok(casa.includes(novo), novo);
  const nomes = (hash) => { app.ctx.location.hash = hash; const [aba, parte, id] = app.destinoAtual(); return Array.from(app.caminhoPainel(aba, parte, id), (i) => i.nome); };
  assert.deepEqual(nomes('#casa/lista'), ['Casa', 'O que falta']);
  assert.deepEqual(nomes('#casa/precos'), ['Casa', 'Onde comprar']);
  assert.deepEqual(nomes('#casa/orcamento'), ['Casa', 'Compras']);
  assert.deepEqual(nomes('#casa/carrinho/' + 'c3'.repeat(5)), ['Casa', 'Carrinho', 'Pedido']);
});

test('f08 etapa 2: todo endereço da lista do painel (painel-web-destinos) abre uma tela que existe', () => {
  const app = carregar();
  const enderecos = require('./painel-web-destinos');
  assert.ok(enderecos.includes('casa/falta') && enderecos.includes('casa/onde-comprar'));
  for (const e of enderecos) {
    const [aba, parte = ''] = abre(app, '#' + e).split('/');
    assert.ok(aba === 'busca' || app.ABAS.some(([k]) => k === aba), e);
    assert.ok(parte === '' || app.DESTINOS[aba].includes(parte), e + ' -> ' + aba + '/' + parte);
  }
});
