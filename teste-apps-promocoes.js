'use strict';
// Promoções da Amazon, do Mercado Livre e da Shopee: horário e trabalho próprios, páginas com limite, o que fica guardado e o painel.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarAppsCasa } = require('./apps-casa');
const { criarMotor, horariosDasPromocoes } = require('./leitor-motor');

const MIN = 60000, LOJAS = ['amazon', 'mercadoLivre', 'shopee'];
const SP = (h, m = 0) => Date.UTC(2026, 11, 22, h + 3, m);
const copia = (x) => JSON.parse(JSON.stringify(x));
const ate = async (cond, oque) => { for (let i = 0; i < 4000; i++) { if (cond()) return; await new Promise((r) => setTimeout(r, 1)); } assert.fail('não aconteceu: ' + oque); };
const folga = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 1)); };
const p = (loja, produto, preco, pagina, mais = {}) => ({ loja, produto, preco, de: null, frete: null, condicao: null, pagina, ...mais });
const leu = (loja, porPagina, mais = {}) => ({ loja, codigo: null, motivo: null, produtos: Object.entries(porPagina).flatMap(([pag, ps]) => ps.map(([n, v, de]) => p(loja, n, v, pag, { de }))),
  paginas: Object.entries(porPagina).map(([nome, ps]) => ({ nome, lidas: ps.length, telas: 5, segundos: 30, parou: 'teto' })), ...mais });

function montar({ estado = {}, hora = SP(10, 30), n = 3, promo = async (loja) => leu(loja, { Alimentos: [['Café Andorinha 500g', 10]] }), buscar, lerMercado } = {}) {
  const c = { t: hora, estado, feitas: [], opcoes: [], avisos: [] };
  const A = estado.appsLojas = estado.appsLojas || {};
  A.feitos = { mercados: '2026-12-22 07:00', lojas: '2026-12-22 09:00', ...A.feitos };
  A.apps = { ...Object.fromEntries(['fort', 'catarinao', 'brasilAtacadista', ...LOJAS].map((l) => [l, { em: SP(9, 40), tentou: SP(9, 40) }])), ...A.apps };
  c.casa = criarAppsCasa({ estado, listar: () => Array.from({ length: n }, (_, i) => ({ nome: `Café ${'ABC'[i]}ndorinha 500g` })), agora: () => c.t, ofertas: { registrarDoApp() {} },
    avisar: async (t) => { c.avisos.push(t); return true; },
    apps: { lerMercado, promocoesDaLoja: (loja, o) => { c.feitas.push('promo ' + loja); c.opcoes.push(o); return promo(loja, o, c); },
      buscarNaLoja: async (loja, termo) => { c.feitas.push(loja + ' ' + termo.split(' ')[1][0]); return buscar ? buscar(loja, termo) : { loja, produtos: [], codigo: null }; } } });
  c.promos = () => c.feitas.filter((f) => f.startsWith('promo'));
  c.painel = (loja) => c.casa.painel().promocoes.lojas[loja];
  return c;
}

test('horário próprio: uma hora e meia depois das duas primeiras voltas dos itens, seguindo os horários das lojas', async () => {
  assert.deepEqual(horariosDasPromocoes(['09:00', '14:00', '20:00']), ['10:30', '15:30']);
  assert.deepEqual(horariosDasPromocoes(['23:00']), ['00:30']);
  const c = montar({ hora: SP(10, 29) });
  c.casa.tique(); await folga();
  assert.deepEqual(c.feitas, []);
  c.t += MIN; c.casa.tique(); c.casa.tique();
  await ate(() => c.painel('shopee').em, 'as três lojas lidas');
  assert.deepEqual(c.feitas, LOJAS.map((l) => 'promo ' + l), 'uma vez cada, sem procurar item nenhum');
  for (let i = 0; i < 5; i++) { c.t += 20 * MIN; c.casa.tique(); await folga(); }
  assert.equal(c.feitas.length, 3, 'não repete no mesmo horário');
});
test('as promoções não mexem no cartão dos itens nem no último ciclo da lista', async () => {
  const c = montar();
  c.estado.appsLojas.ultima = { em: SP(9, 45), texto: 'Ciclo concluído às 09:45: 3 de 3 produtos com preço.', procurados: 3, comPreco: 3 };
  const antes = copia([c.estado.appsLojas.apps, c.estado.appsLojas.ultima]);
  await c.casa.atualizar('promocoes', { dono: false }).fim;
  assert.deepEqual(copia([c.estado.appsLojas.apps, c.estado.appsLojas.ultima]), antes);
});
test('quem espera na fila passa na frente: a promoção cede no fim da página e continua com as páginas prontas', async () => {
  const pontos = [];
  let soltar; const segura = new Promise((ok) => { soltar = ok; });
  const c = montar({ promo: async (loja, { ponto, ceder }) => {
    pontos.push([loja, ponto.partes.length]);
    for (const pag of ['Alimentos', 'Limpeza']) {
      if (ponto.partes.some((x) => x.nome === pag)) continue;
      if (loja === 'amazon' && pag === 'Alimentos') await segura;
      ponto.partes.push({ nome: pag });
      if (ceder()) return { loja, produtos: [], paginas: ponto.partes, codigo: 'cedeu' };
    }
    return leu(loja, { Alimentos: [['Arroz Bom 5kg', 20]], Limpeza: [['Sabão Bom 1kg', 9]] });
  } });
  const promo = c.casa.atualizar('promocoes', { dono: false }).fim;
  await ate(() => pontos.length === 1, 'começar');
  const itens = c.casa.atualizar('lojas', { dono: false }).fim;
  soltar();
  await Promise.all([promo, itens]);
  assert.equal(c.feitas[0], 'promo amazon');
  assert.equal(c.feitas.slice(1, 10).filter((f) => /^promo/.test(f)).length, 0, 'os 9 itens passaram na frente: ' + c.feitas.join());
  assert.deepEqual(pontos, [['amazon', 0], ['amazon', 1], ['mercadoLivre', 0], ['shopee', 0]]);
  assert.equal(c.painel('amazon').vistas, 2);
});
test('reinício no meio das promoções: volta sozinha nas lojas que faltam, sem reler a que terminou', async () => {
  const c = montar({ promo: (loja) => (loja === 'mercadoLivre' ? new Promise(() => {}) : Promise.resolve(leu(loja, { Alimentos: [['Arroz Bom 5kg', 20]] }))) });
  c.casa.tique();
  await ate(() => c.promos().length === 2, 'chegar no Mercado Livre');
  const d = montar({ estado: copia(c.estado), hora: SP(10, 40) });
  d.casa.tique();
  await ate(() => d.painel('shopee').em === SP(10, 40) && d.painel('mercadoLivre').em === SP(10, 40), 'as duas que faltavam');
  d.casa.tique(); await folga();
  assert.deepEqual([...d.promos()].sort(), ['promo mercadoLivre', 'promo shopee']);
  assert.equal(d.painel('amazon').em, SP(10, 30));
});
test('verificação ou login na loja: não insiste, o que já estava guardado fica e o painel diz por quê', async () => {
  const c = montar();
  await c.casa.atualizar('promocoes', { dono: false }).fim;
  const d = montar({ estado: copia(c.estado), hora: SP(15, 30), promo: async (loja) => (loja === 'shopee' ? { loja, produtos: [], paginas: [], codigo: 'verificacao', motivo: 'O app da Shopee pediu uma verificação de segurança' } : leu(loja, { Alimentos: [['Arroz Bom 5kg', 20]] })) });
  for (let i = 0; i < 5; i++) { d.casa.tique(); await folga(); d.t += 11 * MIN; }
  assert.equal(d.promos().filter((x) => /shopee/.test(x)).length, 1);
  assert.equal(d.painel('shopee').em, SP(10, 30));
  assert.equal(d.painel('shopee').vistas, 1);
  assert.match(d.painel('shopee').leitura.frase, /parou porque o app da Shopee pediu uma verificação de segurança/);
});
test('falha que passa: 10 minutos depois só a loja que falhou volta; página não lida fica com a leitura anterior', async () => {
  let vez = 0;
  const c = montar({ promo: async (loja) => (loja !== 'amazon' ? leu(loja, { Alimentos: [['Arroz Bom 5kg', 20]] })
    : ++vez === 1 ? leu(loja, { Alimentos: [['Arroz Bom 5kg', 20]], Limpeza: [['Sabão Bom 1kg', 9]] })
      : leu(loja, { Alimentos: [['Feijão Bom 1kg', 7]] }, vez === 2 ? { codigo: 'telaApagada', motivo: 'x', parcial: true } : {})) });
  await c.casa.atualizar('promocoes', { dono: false }).fim;
  c.t = SP(15, 30); c.casa.tique();
  await ate(() => c.promos().length === 6, 'o horário da tarde'); await folga();
  assert.deepEqual(c.painel('amazon').outras.map((x) => x.produto).sort(), ['Feijão Bom 1kg', 'Sabão Bom 1kg']);
  assert.deepEqual(c.painel('amazon').paginas.map((x) => [x.nome, x.em]), [['Alimentos', SP(15, 30)], ['Limpeza', SP(10, 30)]]);
  c.t += 9 * MIN; c.casa.tique(); await folga();
  assert.equal(c.promos().length, 6);
  c.t += MIN; c.casa.tique();
  await ate(() => c.promos().length === 7, 'a nova tentativa'); await folga();
  assert.equal(c.promos()[6], 'promo amazon');
});
test('guarda tudo com teto, separa "da sua lista" das outras, e só o que é da lista entra em histórico e aviso', async () => {
  const muitas = Array.from({ length: 300 }, (_, i) => [`Biscoito Bom ${i} 100g`, 5, 5 + i / 10]);
  let preco = 20;
  const c = montar({ promo: async (loja) => (loja === 'amazon' ? leu(loja, { Alimentos: [['Café Andorinha 500g', preco], ...muitas] }) : leu(loja, {})) });
  await c.casa.atualizar('promocoes', { dono: false }).fim;
  const a = c.painel('amazon');
  assert.deepEqual([a.vistas, a.itens.length, a.outras.length], [301, 1, 150]);
  assert.deepEqual([a.itens[0].produto, a.itens[0].item], ['Café Andorinha 500g', 'Café Andorinha 500g']);
  assert.equal(a.outras[0].produto, 'Biscoito Bom 299 100g', 'das outras, ficam as de maior desconto');
  assert.ok(Object.keys(c.estado.appsLojas.historico).every((k) => /cafe/.test(k)), Object.keys(c.estado.appsLojas.historico).join());
  assert.deepEqual(c.avisos, []);
  c.t += 24 * 60 * MIN; preco = 10;
  await c.casa.atualizar('promocoes', { dono: false }).fim;
  assert.equal(c.avisos.length, 1);
  assert.match(c.avisos[0], /Café Andorinha 500g por R\$ 10,00/);
  assert.doesNotMatch(c.avisos[0], /Biscoito/);
});
test('cancelar as promoções não cancela os itens, e o pedido do dono de "lojas" leva as duas coisas', async () => {
  const dados = {}, eventos = [];
  let soltar; const segura = new Promise((ok) => { soltar = ok; });
  const m = criarMotor({ dados, agora: () => SP(9), entregar: (ev) => { eventos.push(ev.tipo); return ev.r || {}; }, lista: () => [{ chave: 'cafe', nome: 'Café', termo: 'Café', termoChave: 'cafe', item: { nome: 'Café' } }],
    apps: { buscarNaLoja: async (loja) => { await segura; return { loja, produtos: [], codigo: null }; }, promocoesDaLoja: async (loja) => leu(loja, { Alimentos: [['Arroz Bom 5kg', 20]] }) } });
  const fim = m.atualizar('lojas').fim;
  assert.equal(m.situacao().fila.length, 4);
  assert.equal(m.cancelar({ alvo: 'promocoes' }), 3);
  assert.deepEqual(m.situacao().fila.map((j) => j.chave.split(':')[0]), ['item']);
  soltar(); await fim;
  assert.deepEqual(eventos, ['item', 'lote']);
  await m.atualizar('lojas').fim;
  assert.deepEqual(eventos.slice(2), ['item', 'promocoes', 'promocoes', 'promocoes', 'lote']);
});
test('painel: primeiro as da lista; as outras só ao tocar; cada página diz onde parou', () => {
  const { carregarApp, texto, doTipo, clicar } = require('./painel-dom-fixture');
  const app = carregarApp().ctx;
  const bloco = app.promocoesDasLojas({ lojas: { amazon: { em: SP(10, 40), vistas: 3, paginas: [{ nome: 'Alimentos', lidas: 2, parou: 'teto' }, { nome: 'Limpeza', lidas: 1, parou: 'fim' }],
    itens: [{ produto: 'Café Andorinha 500g', preco: 10, de: 20, frete: null, pagina: 'Alimentos', item: 'Café' }], outras: [{ produto: 'Biscoito Bom 100g', preco: 5, frete: 0, pagina: 'Alimentos' }, { produto: 'Sabão Bom 1kg', preco: 9, pagina: 'Limpeza' }] },
  shopee: { em: 0, vistas: 0, paginas: [], itens: [], outras: [], leitura: { frase: 'A leitura das 10:45 parou porque o app da Shopee pediu para entrar na conta. Ainda não houve leitura completa.' } } } });
  const antes = texto(bloco);
  assert.match(antes, /Da sua lista \(1\)/);
  assert.match(antes, /Café Andorinha 500g/);
  assert.match(antes, /antes R\$\s20,00/);
  assert.doesNotMatch(antes, /Biscoito/);
  assert.match(antes, /Amazon: 3 promoções vistas.*Alimentos 2 \(parou no limite de telas\) · Limpeza 1 \(até o fim\)/);
  assert.match(antes, /Shopee: ainda não li\. A leitura das 10:45 parou porque o app da Shopee pediu para entrar na conta/);
  clicar(doTipo(bloco, 'button').find((b) => /outras promoções/.test(b.textContent)));
  assert.match(texto(bloco), /Biscoito Bom 100g/);
  assert.match(texto(bloco), /frete grátis/);
  assert.match(texto(app.promocoesDasLojas({ lojas: { amazon: {} } })), /Ainda não li as promoções das lojas/);
  assert.equal(app.promocoesDasLojas(null), null);
});
