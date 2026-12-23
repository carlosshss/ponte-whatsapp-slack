'use strict';
// Medição das leituras dos apps: o que foi lido, de quanto, e por que parou. Falha no meio não joga fora o que já leu.
// Celular de mentira: nada toca o aparelho.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarAppsCelular, LOJAS_APP } = require('./marketplaces/apps-celular');
const { criarFalhasApps } = require('./marketplaces/falhas-apps');
const { criarAppsCasa } = require('./apps-casa');
const LA = require('./leitura-apps');

const semEspera = async () => {};
const SP = (h, m = 0) => Date.UTC(2026, 11, 22, h + 3, m); // Brasília
const MIN = 60000;
const copia = (x) => JSON.parse(JSON.stringify(x));
/** Deixa a fila andar: conta voltas do processamento, e não milissegundos, que faltam quando a suíte roda em 6 partes. */
const folga = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 1)); };
const LAUNCHER = '<hierarchy><node text="" content-desc="" package="com.sec.android.app.launcher" bounds="[0,0][1080,2400]" /></hierarchy>';
const no = (pkg, desc, [x1, y1, x2, y2], clicavel = false) => `<node text="" content-desc="${desc}" package="${pkg}" clickable="${clicavel}" bounds="[${x1},${y1}][${x2},${y2}]" />`;
const cafe = (loja, i = 1) => ({ loja, produto: `Café ${i} 500g`, preco: 10 + i });

/** Celular que responde ao básico e devolve a tela que `tela(n)` disser na n-ésima leitura. */
function celular(tela) {
  const comandos = [];
  let n = 0;
  const rodar = async (args) => {
    const c = args.join(' ');
    comandos.push(c);
    if (/get system screen_brightness_mode/.test(c)) return '1\n';
    if (/get system screen_brightness$/.test(c)) return '77\n';
    if (/uiautomator dump/.test(c)) return tela(n++, comandos);
    return '';
  };
  return { rodar, comandos };
}
const pastaTmp = (fn) => async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-medicao-'));
  try { await fn(tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
};

// ---------- leitor: nada do que já foi lido se perde ----------
/** Brasil com 3 guias; o app some na leitura `cai`. */
function brasil(cai) {
  const pkg = LOJAS_APP.brasilAtacadista.pacote;
  return celular((n) => (n >= cai ? LAUNCHER : `<hierarchy>${no(pkg, 'Guia 1 de 1', [0, 100, 300, 200], true)}${no(pkg, `Produto ${Math.min(n, 6)} 500g&#10;R$ 9,99&#10;R$ 7,99`, [0, 600, 500, 900])}</hierarchy>`));
}
test('app que sai no meio da lista: as ofertas lidas ficam, com o código da falha e a prova guardada', pastaTmp(async (tmp) => {
  const c = brasil(5);
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaLogs: tmp, capturarPng: async () => Buffer.from('foto') }).lerMercado('brasilAtacadista');
  assert.equal(r.codigo, 'naoAbriu');
  assert.equal(r.parcial, true);
  assert.ok(r.produtos.length >= 3, 'guardou o que leu antes de cair');
  assert.equal(r.lista.partes[0].parou, 'naoAbriu');
  const m = LA.medirMercado(r);
  assert.deepEqual([m.parou, m.promocoes.lidas, m.promocoes.total], ['appSaiu', r.produtos.length, null]);
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'falhas-apps')).sort(), [r.evidencia + '.png', r.evidencia + '.xml']);
}));
test('Brasil não diz quantas ofertas tem: o total fica null, nunca igual ao lido', async () => {
  const r = await criarAppsCelular({ rodar: brasil(999).rodar, esperar: semEspera }).lerMercado('brasilAtacadista');
  const m = LA.medirMercado(r);
  assert.deepEqual([m.parou, m.promocoes.total], ['terminou', null]);
  assert.match(LA.detalhes(m)[0], /promoções lidas \(o app não diz o total\)/);
});
test('Fort: o total sai do "• 526 produtos" e a lista que para longe dele não conta como terminada', async () => {
  const pkg = LOJAS_APP.fort.pacote;
  const tela = (total) => () => `<hierarchy>${no(pkg, 'Promoções', [248, 124, 872, 189])}${no(pkg, `• ${total} produtos`, [311, 481, 537, 529])}${no(pkg, 'Clube +&#10;R$ 9,98&#10;R$ 8,98&#10;Maçã Pink Lady', [56, 590, 523, 1540], true)}${no(pkg, '+99&#10;Promoções', [259, 2054, 481, 2214], true)}</hierarchy>`;
  const ler = async (total) => (await criarAppsCelular({ rodar: celular(tela(total)).rodar, esperar: semEspera }).lerMercado('fort')).lista;
  assert.deepEqual(await ler(1), { lidas: 1, total: 1, parou: 'fim', partes: [{ nome: 'Promoções', lidas: 1, total: 1, parou: 'fim' }] });
  const longe = await ler(526);
  assert.deepEqual([longe.lidas, longe.total, longe.parou], [1, 526, 'parouDeCarregar']);
});

test('prova da falha: no máximo 20 arquivos e 7 dias, e a mesma falha não se repete por meia hora', pastaTmp(async (tmp) => {
  let t = SP(12);
  const pasta = path.join(tmp, 'falhas-apps'), f = criarFalhasApps({ pasta, agora: () => t });
  assert.ok(f.guardar({ loja: 'fort', codigo: 'naoAbriu', png: Buffer.from('a'), xml: '<x/>' }));
  assert.equal(f.guardar({ loja: 'fort', codigo: 'naoAbriu', png: Buffer.from('a'), xml: '<x/>' }), null);
  for (let i = 0; i < 15; i++) { t += 31 * MIN; f.guardar({ loja: 'fort', codigo: 'naoAbriu', png: Buffer.from('a'), xml: '<x/>' }); }
  assert.equal(fs.readdirSync(pasta).length, 20);
  t += 8 * 24 * 60 * MIN; f.limpar();
  assert.equal(fs.readdirSync(pasta).length, 0);
  assert.equal(criarFalhasApps({ pasta: path.join(tmp, 'nao-existe', 'falhas-apps') }).guardar({ loja: 'fort', codigo: 'x', xml: 'x' }), null);
}));

// ---------- medição ----------
test('motivo da parada: o pior vence e a leitura só é completa sem nenhum deles', () => {
  const base = { produtos: [cafe('fort')], lista: { lidas: 10, total: 10, parou: 'fim' }, encartes: { vistos: 1, encartes: 1, paginas: 2, puladas: 0, parou: 'fim', porEncarte: [{ paginas: 2, total: 2, parou: 'fim' }] } };
  const parou = (x, o) => LA.medirMercado({ ...base, ...x }, o).parou;
  assert.equal(parou({}), 'terminou');
  assert.equal(parou({ lista: { lidas: 399, total: 808, parou: 'parouDeCarregar' } }), 'naoCarregou');
  assert.equal(parou({ lista: { lidas: 150, total: null, parou: 'teto' } }), 'limite');
  assert.equal(parou({ codigo: 'telaApagada' }), 'telaApagada');
  assert.equal(parou({ codigo: 'naoAbriu' }), 'appNaoPronto');
  assert.equal(parou({ codigo: 'naoAbriu', abriu: true }), 'appSaiu');
  assert.equal(parou({ encartes: { ...base.encartes, vistos: 9 } }), 'limite');
  assert.equal(parou({ encartes: { ...base.encartes, porEncarte: [{ paginas: 2, total: 4 }] } }), 'naoCarregou');
  assert.equal(parou({}, { esperandoIa: 2 }), 'iaLimite');
  assert.equal(parou({ encartes: { ...base.encartes, parou: 'repetiu' } }), 'terminou', 'no Brasil a imagem que não muda é o rodapé do Jornal');
  assert.equal(parou({ produtos: [], lista: null, encartes: null }), 'semOfertas');
  const aviso = { produtos: [], lista: null, encartes: { vistos: 2, encartes: 2, paginas: 1, esperando: 1, parou: 'repetiu' } };
  assert.deepEqual([parou(aviso), LA.criarDiarioDeLeituras().terminar('catarinao', LA.medirMercado(aviso)).situacao], ['semOfertas', 'falhou'], 'aviso por cima do app fotografado como encarte');
});

function montar({ estado = {}, lerMercado, buscarNaLoja, promocoesDaLoja, listar = () => [], hora = SP(12), ...mais }) {
  const c = { t: hora, estado, registradas: [] };
  c.casa = criarAppsCasa({ estado, salvarEstado() {}, listar, agora: () => c.t, ofertas: { registrarDoApp: (l, p) => c.registradas.push([l, p.length]) },
    apps: { lerMercado, buscarNaLoja, promocoesDaLoja: promocoesDaLoja || (async (loja) => ({ loja, produtos: [], codigo: null })) }, ...mais });
  c.app = (id) => c.casa.painel().apps.find((a) => a.id === id);
  return c;
}
const boa = (loja) => ({ loja, produtos: [cafe(loja)], capturas: [], codigo: null, motivo: null, lista: { lidas: 808, total: 808, parou: 'fim' } });

test('leitura pela metade: guarda as ofertas, diz "Lido em parte" e mantém a hora da última leitura boa', async () => {
  let r = boa('catarinao');
  const c = montar({ hora: SP(10, 27), lerMercado: async () => r });
  await c.casa.atualizar('catarinao').fim;
  assert.equal(c.app('catarinao').status, 'atualizado');
  assert.equal(c.app('catarinao').leitura.frase, 'Última leitura boa às 10:27.');
  c.t = SP(12);
  r = { ...boa('catarinao'), produtos: [cafe('catarinao', 1), cafe('catarinao', 2)], lista: { lidas: 399, total: 808, parou: 'parouDeCarregar' } };
  await c.casa.atualizar('catarinao').fim;
  const a = c.app('catarinao');
  assert.equal(a.status, 'parcial');
  assert.equal(a.ultimoSucesso, SP(10, 27), 'parcial não vira sucesso');
  assert.equal(a.leitura.frase, 'Última leitura boa às 10:27; a das 12:00 parou porque o app parou de carregar.');
  assert.deepEqual(a.leitura.detalhes, ['lidas 399 de 808 promoções']);
  assert.deepEqual(c.registradas, [['catarinao', 1], ['catarinao', 2]], 'o que foi lido entra nas ofertas');
  assert.deepEqual(c.casa.problemas(), []);
  assert.equal(c.casa.conexoes().find((x) => /Catarinão/.test(x.nome)).falhou, false);
});

test('falha que passa sozinha tenta de novo em 10 minutos, até 3 vezes, sem duplicar a fila', async () => {
  const lidos = [];
  const feitas = { feitos: { lojas: '2026-12-22 09:00' }, apps: Object.fromEntries(['amazon', 'mercadoLivre', 'shopee'].map((l) => [l, { em: SP(9, 40), tentou: SP(9, 40) }])) };
  const c = montar({ estado: { appsLojas: feitas }, hora: SP(12), lerMercado: async (loja) => { lidos.push(loja); return loja === 'fort' ? { loja, produtos: [], codigo: 'telaApagada', motivo: 'x' } : boa(loja); } });
  assert.deepEqual(c.casa.tique(), ['mercados']);
  await folga();
  const fort = () => lidos.filter((l) => l === 'fort').length;
  assert.equal(fort(), 1);
  assert.match(c.app('fort').leitura.frase, /A leitura das 12:00 parou porque a tela do celular apagou\. Ainda não houve leitura completa\. Tento de novo às 12:10\./);
  c.t += 9 * MIN; c.casa.tique(); await folga();
  assert.equal(fort(), 1, 'antes de 10 minutos não tenta');
  c.t += MIN; c.casa.tique(); c.casa.tique(); await folga();
  assert.equal(fort(), 2, 'uma vez só, mesmo com dois tiques');
  assert.equal(c.estado.appsLojas.leituras.fort.ultima.pedido, 'repeticao');
  for (let i = 0; i < 6; i++) { c.t += 10 * MIN; c.casa.tique(); await folga(); }
  assert.equal(fort(), 4, '1 do horário + 3 repetições');
  assert.equal(c.estado.appsLojas.leituras.fort.repetir, null);
  assert.equal(lidos.filter((l) => l !== 'fort').length, 2, 'os outros não são relidos');
});
test('falha que só o dono resolve não fica repetindo', async () => {
  const c = montar({ lerMercado: async (loja) => ({ loja, produtos: [], codigo: 'login', motivo: 'O app do Fort pediu para entrar na conta' }) });
  await c.casa.atualizar('fort').fim;
  assert.equal(c.estado.appsLojas.leituras.fort.repetir, null);
  assert.equal(c.app('fort').status, 'falhou');
  assert.match(c.app('fort').leitura.frase, /parou porque o app do Fort pediu para entrar na conta/);
});

test('reinício no meio: ao ligar, o painel diz que o robô reiniciou; pedido do dono volta sozinho', async () => {
  const c = montar({ hora: SP(15), lerMercado: () => new Promise(() => {}) });
  c.casa.atualizar('fort');
  await folga();
  const disco = copia(c.estado);
  assert.equal(disco.appsLojas.leituras.fort.ultima.situacao, 'lendo');
  const lidos = [];
  const d = montar({ hora: SP(15, 3), estado: disco, lerMercado: async (loja) => { lidos.push(loja); return boa(loja); } });
  assert.equal(d.app('fort').status, 'falhou');
  assert.match(d.app('fort').leitura.frase, /parou porque o robô reiniciou no meio/);
  disco.appsLojas.feitos.mercados = '2026-12-22 12:00'; disco.appsLojas.feitos.lojas = '2026-12-22 14:00';
  for (const l of ['catarinao', 'brasilAtacadista', 'amazon', 'mercadoLivre', 'shopee']) disco.appsLojas.apps[l] = { tentou: SP(14, 30), em: SP(14, 30) };
  d.casa.tique();
  await folga();
  assert.deepEqual(lidos, ['fort']);
  assert.equal(d.app('fort').status, 'atualizado');
});

// ---------- lojas ----------
const itensDe = (n) => () => Array.from({ length: n }, (_, i) => ({ nome: `Café ${i + 1} 500g` }));
test('lojas: conta itens procurados x da lista e só vira "Atualizado" quando a lista termina', async () => {
  const c = montar({ hora: SP(9), listar: itensDe(3), buscarNaLoja: async (loja, termo) => (loja === 'shopee' && /Café 2/.test(termo)
    ? { loja, produtos: [], codigo: 'login', motivo: 'O app da Shopee pediu para entrar na conta' } : { loja, produtos: [cafe(loja, 1)], codigo: null }) });
  await c.casa.atualizar('lojas', { dono: false }).fim;
  assert.equal(c.app('amazon').status, 'atualizado');
  assert.deepEqual(c.app('amazon').medicao.itens, { procurados: 3, total: 3 });
  const s = c.app('shopee');
  assert.equal(s.status, 'parcial');
  assert.equal(s.ultimoSucesso, 0);
  assert.deepEqual(s.medicao.itens, { procurados: 2, total: 3 });
  assert.equal(s.leitura.detalhes[0], 'procurados 2 de 3 itens da lista');
});
test('lojas: reinício no meio da lista não deixa as lojas como "Atualizado"', async () => {
  let n = 0;
  const c = montar({ hora: SP(9), listar: itensDe(4), buscarNaLoja: (loja) => (++n > 6 ? new Promise(() => {}) : Promise.resolve({ loja, produtos: [cafe(loja)], codigo: null })) });
  c.casa.atualizar('lojas', { dono: false });
  await folga();
  const d = montar({ hora: SP(9, 12), estado: copia(c.estado), listar: itensDe(4), buscarNaLoja: async (loja) => ({ loja, produtos: [], codigo: null }) });
  const a = d.app('amazon');
  assert.equal(a.status, 'parcial');
  assert.equal(a.leitura.detalhes[0], 'procurados 2 de 4 itens da lista');
  assert.match(a.leitura.frase, /parou porque o robô reiniciou no meio/);
});
test('lojas esperando a vez na fila não são "leitura que não chegou a rodar"', async () => {
  const logs = [];
  const c = montar({ hora: SP(9), listar: itensDe(1), log: (m) => logs.push(m), lerMercado: () => new Promise(() => {}), buscarNaLoja: async (loja) => ({ loja, produtos: [], codigo: null }) });
  c.casa.atualizar('fort');
  c.casa.tique();
  await folga();
  const antes = c.casa.painel().fila.total;
  c.t += MIN; c.casa.tique();
  assert.equal(c.casa.painel().fila.total, antes);
  assert.ok(!logs.some((m) => /não chegou a rodar/.test(m)), logs.join('\n'));
});

test('o cartão do app mostra a frase da leitura e as contagens', () => {
  const { carregarApp, texto, comClasse } = require('./painel-dom-fixture');
  const app = carregarApp().ctx;
  const quadro = app.quadroAppsLojas({ apps: [{ id: 'catarinao', nome: 'Catarinão', mercado: true, status: 'parcial', motivo: 'repetido', leitura: { frase: 'Última leitura boa às 10:27; a das 12:00 parou porque a tela do celular apagou.', detalhes: ['lidas 399 de 808 promoções'] } }] });
  assert.equal(texto(comClasse(quadro, 'casa-app-leitura')), 'Última leitura boa às 10:27; a das 12:00 parou porque a tela do celular apagou. lidas 399 de 808 promoções');
  assert.match(texto(quadro), /Lido em parte/);
  assert.doesNotMatch(texto(quadro), /repetido/);
});
