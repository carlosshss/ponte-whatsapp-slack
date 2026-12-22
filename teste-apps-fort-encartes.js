'use strict';
// Encartes do Fort: 3 capas na lista são 3 encartes, cada um lido uma vez, e a página lida vale enquanto o encarte valer.
// As telas de Folhetos são do aparelho (22/12/2026): 3 capas sem texto, duas na mesma linha, e a lista só rola 387 px.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { criarAppsCelular, LOJAS_APP } = require('./marketplaces/apps-celular');
const { criarFotosEncarte } = require('./marketplaces/fotos-encarte');
const { criarAppsCasa } = require('./apps-casa');
const { criarOfertas, ofertasParaCasa } = require('./ofertas');

const HORA = 3600000, DIA = 24 * HORA, T0 = Date.UTC(2026, 11, 22, 15);
const tela = (nome) => fs.readFileSync(path.join(__dirname, 'testes', 'telas-apps', nome + '.xml'), 'utf8');
const TOPO = tela('fort-folhetos'), ROLADA = tela('fort-folhetos-2'), PAGINA = tela('fort-folheto-pagina');
const pkg = LOJAS_APP.fort.pacote;
const no = (desc, b, clicavel = true) => `<node text="" content-desc="${desc}" package="${pkg}" clickable="${clicavel}" bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]" />`;
const PAGINAS = [4, 3, 2];

/** PNG cinza 8 bits: `atras` pinta a borda da folha (linhas 249-256, a lista que aparece atrás), `corpo` a página. */
function png(corpo, atras) {
  const w = 8, h = 700, bloco = (nome, dados) => { const b = Buffer.alloc(12 + dados.length); b.writeUInt32BE(dados.length, 0); b.write(nome, 4, 'latin1'); dados.copy(b, 8); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8;
  const cru = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cru[y * (w + 1) + 1 + x] = y >= 249 && y < 257 ? atras : y > 300 ? corpo + (x % 3) : 9;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(cru)), bloco('IEND', Buffer.alloc(0))]);
}
function fort({ mapa = [0, 1, 2] } = {}) {
  let onde = 'inicio', rolada = false, enc = 0, pag = 0;
  const abertos = [];
  const rodape = no('+99&#10;Promoções', [259, 2054, 481, 2214]) + no('Clube', [504, 2054, 641, 2214]);
  const telas = {
    inicio: () => `<hierarchy>${rodape}</hierarchy>`,
    promo: () => `<hierarchy>${no('Promoções', [248, 124, 872, 189], false)}${no('Clube +&#10;R$ 9,98&#10;R$ 8,98&#10;Maçã Pink Lady', [56, 590, 523, 1540])}${rodape}</hierarchy>`,
    clube: () => `<hierarchy>${no('Clube Mais', [248, 124, 1024, 189], false)}${no('Folhetos&#10;Confira as nossas ofertas', [56, 924, 595, 1262])}</hierarchy>`,
    folhetos: () => (rolada ? ROLADA : TOPO),
    pagina: () => PAGINA.replace('1/4', `${pag + 1}/${PAGINAS[enc]}`),
  };
  const rodar = async (args) => {
    const c = args.join(' ');
    if (/monkey/.test(c)) { onde = 'inicio'; rolada = false; }
    if (/uiautomator dump/.test(c)) return telas[onde]();
    const sw = /input swipe 540 (\d+) 540 (\d+)/.exec(c), tap = /input tap (\d+) (\d+)/.exec(c);
    if (sw && onde === 'folhetos') rolada = +sw[2] < +sw[1];
    if (sw && onde === 'pagina') pag = Math.min(pag + 1, PAGINAS[enc] - 1);
    if (/keyevent BACK/.test(c) && onde === 'pagina') onde = 'folhetos';
    if (tap) {
      const x = +tap[1], y = +tap[2];
      if (onde === 'inicio') onde = 'promo'; else if (onde === 'promo' && x > 500 && y > 2000) onde = 'clube'; else if (onde === 'clube') onde = 'folhetos';
      else if (onde === 'folhetos') { const i = y > (rolada ? 1500 : 1880) ? 2 : x < 540 ? 0 : 1; abertos.push(i); enc = mapa[i]; pag = 0; onde = 'pagina'; }
    }
    return '';
  };
  return { rodar, abertos, capturarPng: async () => png(20 + enc * 40 + pag * 5, rolada ? 200 : 100) };
}
const comTmp = (fn) => async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-fort-'));
  try { await fn(tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
};
const celular = (c, tmp, extra = {}) => criarAppsCelular({ rodar: c.rodar, capturarPng: c.capturarPng, esperar: async () => {}, pastaCapturas: tmp, ...extra });

test('Fort: as 3 capas do aparelho viram 3 encartes; o da direita também é aberto e nenhum é lido duas vezes', comTmp(async (tmp) => {
  const c = fort(), logs = [];
  const r = await celular(c, tmp, { log: (m) => logs.push(m) }).lerMercado('fort');
  assert.deepEqual(c.abertos, [0, 1, 2]);
  assert.deepEqual([r.encartes.vistos, r.encartes.encartes, r.encartes.paginas, r.encartes.parou], [3, 3, 9, 'fim']);
  assert.deepEqual(r.encartes.porEncarte.map((e) => [e.paginas, e.total]), [[4, 4], [3, 3], [2, 2]]);
  assert.ok(logs.some((m) => /fort: 3 encartes na lista/.test(m)));
}));
test('Fort: capa que já foi aberta nesta leitura é reconhecida e não conta de novo', comTmp(async (tmp) => {
  const r = await celular(fort({ mapa: [0, 0, 2] }), tmp).lerMercado('fort');
  assert.deepEqual([r.encartes.vistos, r.encartes.encartes, r.encartes.paginas, r.encartes.parou], [2, 2, 6, 'fim']);
  assert.equal(r.capturas.length, 6);
}));
test('Fort: a lista que aparece atrás da folha não faz a mesma página parecer outra', () => {
  const { digestDaPagina } = require('./marketplaces/apps-celular');
  assert.notEqual(digestDaPagina(png(20, 100)), digestDaPagina(png(20, 200)), 'com a margem comum, mudava');
  assert.equal(digestDaPagina(png(20, 100), 300), digestDaPagina(png(20, 200), 300));
  assert.notEqual(digestDaPagina(png(20, 100), 300), digestDaPagina(png(60, 100), 300));
});
test('Fort: página lida com a impressão digital antiga não volta para a IA', comTmp(async (tmp) => {
  const { digestDaPagina } = require('./marketplaces/apps-celular');
  const antigas = Object.fromEntries([0, 1, 2, 3].map((p) => [digestDaPagina(png(20 + p * 5, 100)), T0 - DIA]));
  const r = await celular(fort(), tmp, { agora: () => T0, paginasLidas: { fort: antigas } }).lerMercado('fort');
  assert.deepEqual([r.encartes.puladas, r.encartes.paginas], [4, 5]);
}));

/** A casa inteira do Fort: celular, fila de fotos e ofertas de verdade, com a IA de mentira. */
function casaDoFort(tmp, { validade = '2026-12-31', c = { t: T0, ia: 0 }, estado = {} } = {}) {
  const fotos = criarFotosEncarte({ arquivo: path.join(tmp, 'fila.json'), agora: () => c.t, lerImagem: async (arq, loja, o) => {
    c.ia++; (c.opcoes = c.opcoes || []).push(o);
    const n = c.ia;
    return [{ produto: `Sabonete Marca${String.fromCharCode(64 + n)} 80g`, preco: 3, ...(o.lerValidade && validade ? { inicio: '2026-12-18', validade } : {}) }];
  } });
  estado.appsLojas = estado.appsLojas || {}; estado.appsLojas.paginasLidas = estado.appsLojas.paginasLidas || {};
  const a = fort();
  const apps = celular(a, tmp, { agora: () => c.t, fotos, paginasLidas: estado.appsLojas.paginasLidas });
  const casa = criarAppsCasa({ estado, apps, fotos, agora: () => c.t, ofertas: criarOfertas({ base: tmp, estado }) });
  return { c, casa, estado, fotos };
}
test('página lida vale até o último dia do encarte: sem IA nova e com as ofertas presentes todo dia', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  await comTmp(async (tmp) => {
    const x = casaDoFort(tmp);
    await x.casa.atualizar('fort').fim;
    assert.equal(x.c.ia, 9);
    assert.equal(x.c.opcoes.filter((o) => o.lerValidade).length, 3, 'a data é procurada uma vez por encarte, não por página');
    const encarte = (e, quando) => ofertasParaCasa(e, [], quando).ofertas.filter((o) => /Sabonete/.test(o.produto));
    assert.equal(encarte(x.estado, T0).length, 9);
    assert.ok(encarte(x.estado, T0).every((o) => o.validade === '2026-12-31'));
    x.c.t = T0 + 9 * DIA; // 31/12, último dia: passou dos 7 dias e ainda vale
    t.mock.timers.setTime(x.c.t);
    const y = casaDoFort(tmp, { c: x.c, estado: x.estado });
    await y.casa.atualizar('fort').fim;
    assert.equal(x.c.ia, 9, 'nenhuma página voltou para a IA');
    assert.equal(encarte(x.estado, x.c.t).length, 9);
    assert.equal(x.estado.ofertasMercado.hist.filter((o) => /Sabonete/.test(o.produto)).length, 9, 'e a oferta não é gravada outra vez');
    x.c.t = T0 + 10 * DIA; t.mock.timers.setTime(x.c.t);
    await casaDoFort(tmp, { c: x.c, estado: x.estado }).casa.atualizar('fort').fim;
    assert.equal(x.c.ia, 18, 'vencido o encarte, a página volta a ser lida');
  })();
});
test('sem data no encarte: a página vale 7 dias e as ofertas não somem depois de 2', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  await comTmp(async (tmp) => {
    const x = casaDoFort(tmp, { validade: null });
    await x.casa.atualizar('fort').fim;
    for (const d of [3, 6]) {
      x.c.t = T0 + d * DIA; t.mock.timers.setTime(x.c.t);
      await casaDoFort(tmp, { c: x.c, estado: x.estado, validade: null }).casa.atualizar('fort').fim;
      assert.equal(ofertasParaCasa(x.estado, [], x.c.t).ofertas.filter((o) => /Sabonete/.test(o.produto)).length, 9, d + ' dias depois');
    }
    assert.equal(x.c.ia, 9);
  })();
});
test('data vencida ou longe demais é erro de leitura e não vira validade; no Jornal do Brasil nem se procura', comTmp(async (tmp) => {
  const opcoes = [];
  let validade = '2026-12-01';
  const fila = criarFotosEncarte({ agora: () => T0, lerImagem: async (a, l, o) => { opcoes.push(o); return [{ produto: 'Café 500g', preco: 9, validade }]; } });
  const ler = async (loja, n) => { fila.guardar({ loja, arq: path.join(tmp, loja + n), digest: 'd' + n, capa: 'c' + n }); const r = await fila.ler(loja); fila.confirmar(r); return r[0].itens; };
  assert.deepEqual(await ler('fort', 1), [{ produto: 'Café 500g', preco: 9 }]);
  validade = '2027-06-01';
  assert.deepEqual(await ler('fort', 2), [{ produto: 'Café 500g', preco: 9 }]);
  validade = '2026-12-24';
  assert.deepEqual(await ler('fort', 3), [{ produto: 'Café 500g', preco: 9, validade: '2026-12-24' }]);
  assert.deepEqual(await ler('brasilAtacadista', 4), [{ produto: 'Café 500g', preco: 9 }]);
  assert.deepEqual(opcoes.map((o) => o.lerValidade), [true, true, true, false]);
}));
