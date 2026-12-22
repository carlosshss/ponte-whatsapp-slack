'use strict';
// Jornal do Brasil Atacadista: uma imagem comprida que a cada leitura para em outra altura. O que já foi lido não volta para a IA.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const T = require('./marketplaces/trecho-jornal');
const { chaveDaOferta, mesmaOferta } = require('./marketplaces/mesma-oferta');
const { criarFotosEncarte } = require('./marketplaces/fotos-encarte');
const { criarAppsCelular, LOJAS_APP } = require('./marketplaces/apps-celular');
const { criarAppsCasa } = require('./apps-casa');

const HORA = 3600000, T0 = Date.UTC(2026, 11, 22, 10);
const LARGURA = 240, TELA = 2400, TOPO = 246, VISIVEL = 1984 - 246, PASSO = 1277, CELULA = 230;
const comTmp = (fn) => async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-jornal-'));
  try { await fn(tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
};
/** Jornal de mentira: linhas de cinco ofertas, cada uma um desenho sorteado a partir do número dela. */
function desenhar(ofertas) {
  const linhas = Math.ceil(ofertas.length / 5) * CELULA, px = Buffer.alloc(linhas * LARGURA * 3, 250);
  ofertas.forEach((semente, i) => {
    let s = semente * 7919 + 17;
    const sorte = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) >> 16;
    for (let by = 0; by < 10; by++) for (let bx = 0; bx < 5; bx++) {
      const cor = [sorte() & 255, sorte() & 255, sorte() & 255];
      for (let y = 0; y < 20; y++) for (let x = 0; x < 8; x++) {
        const o = ((Math.floor(i / 5) * CELULA + 10 + by * 20 + y) * LARGURA + 20 + (i % 5) * 40 + bx * 8 + x) * 3;
        px[o] = cor[0]; px[o + 1] = cor[1]; px[o + 2] = cor[2];
      }
    }
  });
  return { px, linhas };
}
/** A tela com o Jornal rolado até `y`, que pode ser fracionado como no aparelho. */
function fotografar({ px, linhas }, y) {
  const linha = LARGURA * 3 + 1, tela = Buffer.alloc(linha * TELA, 255), f = y - Math.floor(y);
  for (let v = 0; v < VISIVEL; v++) {
    const a = Math.min(linhas - 1, Math.floor(y) + v) * LARGURA * 3, b = Math.min(linhas - 1, Math.floor(y) + v + 1) * LARGURA * 3, d = (TOPO + v) * linha + 1;
    for (let x = 0; x < LARGURA * 3; x++) tela[d + x] = px[a + x] * (1 - f) + px[b + x] * f;
  }
  return T.recortar({ largura: LARGURA, canais: 3, px: tela, linha, topo: 0 }, 0, TELA);
}
const no = (desc, b, clicavel = false) => `<node text="" content-desc="${desc}" package="${LOJAS_APP.brasilAtacadista.pacote}" clickable="${clicavel}" bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]" />`;
/** O app aberto no Jornal. `passos`: quanto cada rolagem anda. `preso`: a lista para antes do fim. */
function celular(jornal, { passos = [], preso = null } = {}) {
  const fim = jornal.linhas - VISIVEL;
  let y = 0, aberto = false, n = 0;
  const c = { comandos: [], alturas: [], capturarPng: async () => { c.alturas.push(y); return fotografar(jornal, y); } };
  c.rodar = async (args) => {
    const x = args.join(' ');
    c.comandos.push(x);
    if (/get system screen_brightness_mode/.test(x)) return '1\n';
    if (/input tap 5\d\d/.test(x)) { aberto = true; y = 0; }
    if (/input swipe/.test(x) && aberto) y = /540 900 540 1400/.test(x) ? Math.max(0, y - 477) : Math.min(preso ?? fim, y + (passos[n++] ?? PASSO));
    if (!/uiautomator dump/.test(x)) return '';
    const cartao = no('', [84, 246, 996, Math.min(2265, TOPO + jornal.linhas - Math.floor(y))], true);
    return `<hierarchy>${aberto ? no('Jornal de ofertas', [45, 113, 578, 206]) + cartao : no('Guia 1 de 1', [0, 100, 300, 200], true) + no('Arroz 1kg&#10;R$ 9,99&#10;R$ 7,99', [0, 600, 500, 900])}${no('Descontos', [207, 1998, 361, 2167], true)}${no('Jornal', [526, 1998, 618, 2167], true)}</hierarchy>`;
  };
  return c;
}
function montar(tmp) {
  const m = { t: T0, ia: async () => [], lidas: [], paginasLidas: {} };
  m.fila = () => criarFotosEncarte({ arquivo: path.join(tmp, 'fila.json'), agora: () => m.t, lerImagem: async (arq) => {
    const itens = await m.ia(arq);
    m.lidas.push({ altura: fs.readFileSync(arq).readUInt32BE(20) });
    return itens;
  } });
  /** Uma leitura do app e, em seguida, a da IA. Devolve o que o app respondeu e as alturas das fotos que a IA leu. */
  m.ler = async (c, { ia = true } = {}) => {
    m.t += 3 * HORA; m.lidas = [];
    const fotos = m.fila();
    const apps = criarAppsCelular({ rodar: c.rodar, capturarPng: c.capturarPng, esperar: async () => {}, agora: () => m.t, pastaCapturas: tmp, fotos, paginasLidas: m.paginasLidas });
    const r = await apps.lerMercado('brasilAtacadista');
    if (ia) { const l = await fotos.ler('brasilAtacadista'); apps.marcarLidas('brasilAtacadista', l.map((f) => f.digest)); fotos.confirmar(l); }
    return { ...r.encartes, jaLidas: r.jaLidas, ia: m.lidas.map((f) => f.altura), fotos };
  };
  return m;
}
const ofertas = (n, de = 1) => Array.from({ length: n }, (_, i) => de + i);

test('a segunda leitura, com as fotos em outras alturas, não manda nada para a IA e chega ao fim', comTmp(async (tmp) => {
  const jornal = desenhar(ofertas(150)), m = montar(tmp);
  const um = await m.ler(celular(jornal));
  assert.equal(um.parou, 'fim');
  assert.equal(um.ia.length, 6);
  const c = celular(jornal, { passos: [1262.4, 1275.7, 1269.3, 1271.6, 1266.2] });
  const dois = await m.ler(c);
  assert.ok(c.alturas.slice(1, 5).every((y) => y % PASSO), 'nenhuma foto caiu na altura da primeira leitura');
  assert.deepEqual([dois.ia, dois.paginas, dois.puladas, dois.parou], [[], 0, 6, 'fim']);
  assert.equal(dois.jaLidas.length, 6, 'as seis páginas continuam no app: as ofertas delas seguem valendo');
}));

test('uma oferta trocada: só o pedaço dela vai para a IA, e a página antiga deixa de valer', comTmp(async (tmp) => {
  const lista = ofertas(150), m = montar(tmp);
  await m.ler(celular(desenhar(lista)));
  lista[72] = 999; // linha 14: das alturas 3220 a 3450
  const passos = [1270.5, 1270.5, 1270.5, 1270.5, 1270.5];
  const c = celular(desenhar(lista), { passos });
  let recorte = null;
  m.ia = async (arq) => { recorte = fs.readFileSync(arq); return []; };
  const dois = await m.ler(c);
  assert.equal(dois.ia.length, 1);
  assert.ok(dois.ia[0] >= CELULA && dois.ia[0] <= VISIVEL * 2 / 3, `recorte de ${dois.ia[0]} linhas`);
  assert.ok(dois.jaLidas.length < 6, 'a página que mudou não repete a oferta velha');
  // o recorte traz a oferta nova inteira
  const esperado = fotografar(desenhar(lista), 3220), img = (b) => T.abrirPng(Buffer.from(b));
  const alvo = T.medir(img(esperado)).brilho.subarray(20 * 45, 21 * 45);
  const linhas = recorte.readUInt32BE(20), tela = Buffer.alloc((LARGURA * 3 + 1) * TELA, 255);
  const px = require('node:zlib').inflateSync(recorte.subarray(41, recorte.length - 16)), passo = LARGURA * 3 + 1;
  for (let y = 0; y < linhas; y++) for (let x = 1; x < passo; x++) tela[(TOPO + y) * passo + x] = px[y * passo + x] + (y ? tela[(TOPO + y - 1) * passo + x] : 0);
  for (let y = 0; y < TELA; y++) tela[y * passo] = 0;
  const brilho = T.medir({ largura: LARGURA, canais: 3, px: tela, linha: passo, topo: TOPO, base: TOPO + linhas }).brilho;
  let achou = false;
  for (let y = 0; y < linhas - CELULA && !achou; y++) achou = alvo.every((v, k) => Math.abs(v - brilho[y * 45 + k]) <= 12);
  assert.ok(achou);
  m.ia = async () => [];
  await m.ler(celular(desenhar(lista), { passos })); // relê o que sobrou da página que deixou de valer
  assert.deepEqual((await m.ler(celular(desenhar(lista)))).ia, []);
}));

test('ofertas novas no começo empurram o Jornal: só elas são lidas', comTmp(async (tmp) => {
  const m = montar(tmp);
  await m.ler(celular(desenhar(ofertas(150))));
  const r = await m.ler(celular(desenhar([...ofertas(15, 500), ...ofertas(150)])));
  assert.equal(r.ia.length, 1);
  assert.equal(r.jaLidas.length, 6);
}));

test('rolagem que dispara: volta um pouco e lê o que ficou entre as duas fotos', comTmp(async (tmp) => {
  const m = montar(tmp), c = celular(desenhar(ofertas(150)), { passos: [PASSO, 1753] });
  const r = await m.ler(c);
  assert.equal(c.comandos.filter((x) => /input swipe 540 900 540 1400/.test(x)).length, 1);
  const lidos = c.alturas.map((y) => [y, y + VISIVEL]);
  assert.ok(lidos.some(([a, b]) => a <= PASSO + VISIVEL - 230 && b >= PASSO + VISIVEL + 230), 'a emenda saiu inteira numa foto');
  assert.ok(r.ia.some((h) => h < TELA), 'da emenda vai só o pedaço');
  assert.equal(r.parou, 'fim');
  assert.deepEqual((await m.ler(celular(desenhar(ofertas(150)), { passos: [1270, 1270] }))).ia, []);
}));

test('lista que para de andar antes do fim não é "chegou ao fim", e as páginas não vistas continuam valendo', comTmp(async (tmp) => {
  const m = montar(tmp), jornal = desenhar(ofertas(150));
  await m.ler(celular(jornal));
  const r = await m.ler(celular(jornal, { preso: 2000 }));
  assert.equal(r.parou, 'repetiu');
  assert.ok(r.jaLidas.length < 6);
  assert.deepEqual((await m.ler(celular(jornal))).ia, []);
}));

test('com a IA no limite, a leitura seguinte reconhece as fotos que já esperam', comTmp(async (tmp) => {
  const m = montar(tmp), jornal = desenhar(ofertas(150));
  await m.ler(celular(jornal), { ia: false });
  const r = await m.ler(celular(jornal, { passos: [1270.3, 1270.3, 1270.3] }), { ia: false });
  assert.deepEqual([r.paginas, r.esperando, r.fotos.pendentes('brasilAtacadista')], [0, 6, 6]);
}));

test('página lida há mais de 7 dias é lida de novo, e só o Brasil compara trechos', comTmp(async (tmp) => {
  const m = montar(tmp), jornal = desenhar(ofertas(60));
  const um = await m.ler(celular(jornal));
  m.t += 7 * 24 * HORA;
  assert.equal((await m.ler(celular(jornal))).ia.length, um.ia.length);
  assert.deepEqual([um.fotos.abrirJornal('fort'), um.fotos.abrirJornal('catarinao')], [null, null]);
}));

test('a mesma oferta escrita de dois jeitos é uma só; na dúvida, são duas', () => {
  const igual = (a, b, pa = 9.99, pb = pa) => mesmaOferta(chaveDaOferta({ produto: a, preco: pa }), chaveDaOferta({ produto: b, preco: pb }));
  for (const [a, b] of [
    ['Pão de Alho Nossa Massa c/ Queijo 320g (Clube)', 'Pao de Alho Nossa Massa com Queijo 320gr'],
    ['Suco Simples Assim 1l', 'Suco Simples Assim 1000ml (Clube, limite 24 un)'],
    ['Lasanha à Bolonhesa Perdigão 1kg', 'Lasanha Perdigao 1kg Bolonhesa'],
    ['Vinho Argentino Marraso 750ml', 'Vinho Argentino Marrasso 750ml'],
    ['Cerveja Praya 330ml (leve 6 pague 5, cada)', 'Cerveja Praya 330ml (pague 5 leve 6, cada)'],
  ]) assert.ok(igual(a, b), `${a} = ${b}`);
  for (const [a, b] of [
    ['Água Mineral Zuppa 500ml c/ Gás', 'Água Mineral Zuppa 500ml s/ Gás'],
    ['Sidra Gota de Prata 660ml Branca', 'Sidra Gota de Prata 660ml Rosé'],
    ['Refrigerante Fanta 2L', 'Refrigerante Fanta 2L Uva'],
    ['Lâmpada Elgin Bulbo LED 9W', 'Lâmpada Elgin Bulbo LED 12W'],
    ['Panettone Parati 400g', 'Panettone Bauducco 400g'],
    ['Panettone Tommy 400g', 'Panettone Tommy 500g'],
    ['Limpador Veja Perfumes', 'Limpador Veja Perfumes 2L'],
    ['Fralda Huggies Máxima G c/58', 'Fralda Huggies Máxima M c/66'],
  ]) assert.ok(!igual(a, b), `${a} ≠ ${b}`);
  assert.ok(!igual('Arroz 5kg', 'Arroz 5kg', 9.99, 9.98), 'preço diferente é outra oferta');
});

test('de ponta a ponta: a oferta da sobreposição, escrita de dois jeitos, entra uma vez e não vira "nova" na segunda leitura', comTmp(async (tmp) => {
  const jornal = desenhar(ofertas(150)), m = montar(tmp), estado = {}, registradas = [];
  const nomes = ['Pão de Alho c/ Queijo 320g', 'Pao de Alho com Queijo 320gr (Clube)'];
  m.ia = async () => [{ produto: nomes[m.lidas.length % 2], preco: 9.99 }, { produto: `Oferta ${m.lidas.length} 1kg`, preco: 5 }];
  const ler = async (passos) => {
    m.t += 3 * HORA; m.lidas = []; registradas.length = 0;
    const c = celular(jornal, { passos }), fotos = m.fila();
    const apps = criarAppsCelular({ rodar: c.rodar, capturarPng: c.capturarPng, esperar: async () => {}, agora: () => m.t, pastaCapturas: tmp, fotos, paginasLidas: m.paginasLidas });
    const casa = criarAppsCasa({ estado, apps, fotos, agora: () => m.t, ofertas: { registrarDoApp: (l, p) => registradas.push(...p.map((x) => x.produto)) } });
    await casa.atualizar('brasilAtacadista').fim;
    return registradas.filter((n) => !/^Arroz/.test(n)).sort();
  };
  const um = await ler([]);
  assert.deepEqual(um, ['Oferta 0 1kg', 'Oferta 1 1kg', 'Oferta 2 1kg', 'Oferta 3 1kg', 'Oferta 4 1kg', 'Oferta 5 1kg', nomes[0]]);
  assert.deepEqual(await ler([1270.4, 1270.4, 1270.4]), um, 'as mesmas ofertas, com os mesmos nomes');
  assert.equal(m.lidas.length, 0, 'sem gastar a IA');
}));
