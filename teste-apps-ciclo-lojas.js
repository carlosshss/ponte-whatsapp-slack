'use strict';
// A volta das lojas pela lista: não repete o que já está na fila, continua do item seguinte e fecha o preço com as três lojas.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarAppsCasa } = require('./apps-casa');

const MIN = 60000;
const SP = (h, m = 0) => Date.UTC(2026, 11, 22, h + 3, m);
const copia = (x) => JSON.parse(JSON.stringify(x));
/** Deixa a fila andar: conta voltas do processamento, e não milissegundos, que faltam quando a suíte roda em 6 partes. */
const folga = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 1)); };
const LOJAS = ['amazon', 'mercadoLivre', 'shopee'];
const preco = { amazon: 10, mercadoLivre: 9, shopee: 8 };
const ok = (loja, termo) => ({ loja, codigo: null, motivo: null, produtos: [{ loja, produto: termo, preco: preco[loja], frete: 0 }] });
const falha = (loja, codigo) => ({ loja, codigo, motivo: null, produtos: [] });

function montar({ estado = {}, n = 4, hora = SP(9), buscar = ok, promo = async (loja) => ({ loja, produtos: [], codigo: null }), lerMercado } = {}) {
  const c = { t: hora, estado, buscas: [], promos: [], precos: [], logs: [] };
  estado.appsLojas = estado.appsLojas || {};
  estado.appsLojas.feitos = { mercados: '2026-12-22 07:00', ...estado.appsLojas.feitos };
  estado.appsLojas.apps = { ...Object.fromEntries(['fort', 'catarinao', 'brasilAtacadista'].map((l) => [l, { em: SP(8), tentou: SP(8) }])), ...estado.appsLojas.apps };
  c.casa = criarAppsCasa({ estado, listar: () => Array.from({ length: n }, (_, i) => ({ nome: `Café ${'ABCDEF'[i]}ndorinha 500g` })), agora: () => c.t, log: (m) => c.logs.push(m),
    ofertas: { registrarDoApp() {} }, precos: () => ({ registrar: (item, r) => c.precos.push([item.nome, r.melhor?.loja || null, r.porLoja.length]) }),
    apps: { lerMercado, promocoesDaLoja: (loja) => { c.promos.push(loja); return promo(loja); },
      buscarNaLoja: async (loja, termo) => { c.buscas.push(loja + ' ' + termo.split(' ')[1][0]); return buscar(loja, termo, c); } } });
  c.app = (id) => c.casa.painel().apps.find((a) => a.id === id);
  return c;
}
const semRepetir = (v) => assert.equal(new Set(v).size, v.length, v.join());

test('reinício no meio da lista: continua do item seguinte, sem repetir o que já foi procurado', async () => {
  const c = montar({ buscar: (loja, termo, x) => (x.buscas.length > 6 ? new Promise(() => {}) : ok(loja, termo)) });
  c.casa.tique(); await folga();
  assert.equal(c.buscas.length, 7, 'parou no 3º item');
  const d = montar({ estado: copia(c.estado), hora: SP(9, 5) });
  assert.equal(d.app('amazon').status, 'parcial');
  d.casa.tique(); d.casa.tique(); await folga();
  assert.deepEqual(d.buscas, ['C', 'D'].flatMap((i) => LOJAS.map((l) => `${l} ${i}`)));
  assert.deepEqual(d.promos, [], 'as lojas só procuram os itens da lista: não leem página de promoção');
  for (const l of LOJAS) {
    assert.equal(d.app(l).status, 'atualizado');
    assert.deepEqual(d.app(l).medicao.itens, { procurados: 4, total: 4 });
    assert.equal(d.app(l).produtos, 4, 'a contagem de anúncios continua a de antes');
  }
  assert.deepEqual([d.estado.appsLojas.ultima.procurados, d.estado.appsLojas.ultima.comPreco], [4, 4]);
  d.t += 30 * MIN; d.casa.tique(); await folga();
  assert.equal(d.buscas.length, 6);
});
test('reinício antes do primeiro item: a volta inteira roda uma vez, com as três lojas juntas', async () => {
  const c = montar({ lerMercado: () => new Promise(() => {}) });
  c.casa.atualizar('fort'); c.casa.tique(); await folga();
  assert.equal(c.buscas.length, 0);
  const d = montar({ estado: copia(c.estado), hora: SP(9, 5), lerMercado: async (loja) => ({ loja, produtos: [], codigo: 'login' }) });
  d.casa.tique(); await folga();
  assert.equal(d.buscas.length, 12); semRepetir(d.buscas);
  assert.equal(d.app('shopee').status, 'atualizado');
  assert.ok(!d.logs.some((m) => /não chegou a rodar/.test(m)));
});
test('uma loja falhou em um item: 10 minutos depois só ela e só ele voltam, e o preço fecha com as três', async () => {
  let fora = true;
  const c = montar({ buscar: (loja, termo) => (fora && loja === 'shopee' && /B/.test(termo) ? falha(loja, 'telaApagada') : ok(loja, termo)) });
  c.casa.tique(); await folga();
  assert.deepEqual([c.app('amazon').status, c.app('shopee').status], ['atualizado', 'parcial']);
  assert.match(c.app('shopee').leitura.frase, /Tento de novo às 09:10/);
  assert.deepEqual(c.precos[1].slice(1), ['mercadoLivre', 2]);
  fora = false; c.buscas.length = 0; c.promos.length = 0; c.precos.length = 0;
  c.t += 9 * MIN; c.casa.tique(); await folga();
  assert.deepEqual(c.buscas, []);
  c.t += MIN; c.casa.tique(); await folga();
  assert.deepEqual([c.buscas, c.promos], [['shopee B'], []]);
  assert.deepEqual(c.precos.map((p) => p.slice(1)), [['shopee', 3]]);
  assert.equal(c.app('shopee').status, 'atualizado');
  assert.deepEqual(c.estado.appsLojas.itensParciais, {});
  assert.equal(c.estado.appsLojas.ultima.procurados, 4);
});
test('loja que não volta: 3 novas tentativas por horário e para', async () => {
  const c = montar({ n: 1, buscar: (loja, termo) => (loja === 'shopee' ? falha(loja, 'naoAbriu') : ok(loja, termo)) });
  for (let i = 0; i < 8; i++) { c.casa.tique(); await folga(); c.t += 10 * MIN; }
  assert.equal(c.buscas.filter((b) => /shopee/.test(b)).length, 4);
  assert.equal(c.buscas.filter((b) => /amazon/.test(b)).length, 1);
});
test('volta cortada há mais de 3 horas não é continuada', async () => {
  const c = montar({ buscar: () => new Promise(() => {}) });
  c.casa.tique(); await folga();
  const d = montar({ estado: copia(c.estado), hora: SP(12, 30) });
  d.casa.tique(); await folga();
  assert.equal(d.buscas.length, 0);
});
test('a fila não repete o item com outro nome: loja sozinha e "lojas" juntas viram uma busca só', async () => {
  for (const ordem of [['lojas', 'amazon'], ['amazon', 'lojas'], ['amazon', 'shopee', 'lojas']]) {
    const c = montar();
    const fins = ordem.map((alvo) => c.casa.atualizar(alvo, { dono: false }).fim);
    await Promise.all(fins);
    assert.equal(c.buscas.length, 12, ordem.join('+')); semRepetir(c.buscas);
    assert.deepEqual(c.promos, [], 'a volta do horário não leva as promoções junto');
    for (const l of LOJAS) assert.deepEqual([c.app(l).status, c.app(l).medicao.itens.procurados], ['atualizado', 4], ordem.join('+') + ' ' + l);
  }
});
test('pedir uma busca só numa loja continua sendo só nela', async () => {
  const c = montar();
  c.casa.atualizar('lojas', { dono: false });
  const r = await c.casa.procurar(['Café Andorinha 500g'], { lojas: ['amazon'], estruturado: true });
  assert.deepEqual(r.itens[0].lojasResultado.map((x) => x.loja), ['amazon']);
});
