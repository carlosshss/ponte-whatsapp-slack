'use strict';
// Encartes e jornais dos mercados (f01a): o leitor vira as páginas até o fim em Fort, Catarinão e
// Brasil Atacadista. Celular de mentira: sh, tirarPrint e nós da tela são falsos; nada toca o aparelho.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { criarAppsCelular, LOJAS_APP, digestDaPagina } = require('./marketplaces/apps-celular');

const semEspera = () => Promise.resolve();
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
const no = (pkg, { text = '', desc = '', clickable = false, b = [0, 0, 100, 100] }) =>
  `<node text="${esc(text)}" content-desc="${esc(desc)}" package="${pkg}" clickable="${clickable}" bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]" />`;
const xml = (pkg, nos) => `<hierarchy rotation="0">${nos.map((n) => no(pkg, n)).join('')}</hierarchy>`;

/**
 * Celular guionado com um visualizador de encartes. `encartes[i]` = { paginas, indicador, ignorarPrimeiro, campo }.
 * Qualquer gesto (swipe ou toque) dentro do visualizador tenta ir para a próxima página; na última, nada muda.
 * `ignorarPrimeiro`: o primeiro gesto de cada abertura não faz efeito (o app não pegou o gesto).
 */
function celular(pkg, inicio, telas, { tocar, back, encartes, nosDoVisualizador }) {
  let st = { nome: inicio }, aberturas = 0;
  const comandos = [], gestosPorAbertura = [], prints = [];
  const rodar = async (args) => {
    const c = args.join(' ');
    comandos.push(c);
    if (/get system screen_brightness_mode/.test(c)) return '1\n';
    if (/get system screen_brightness$/.test(c)) return '77\n';
    if (/uiautomator dump/.test(c)) {
      if (st.nome !== 'viewer') return xml(pkg, telas[st.nome]);
      const e = encartes[st.card];
      const ind = e.indicador ? [{ desc: `${st.pagina + 1} de ${e.paginas}`, b: [400, 2200, 700, 2300] }] : [];
      return xml(pkg, [...nosDoVisualizador, ...ind]);
    }
    const gesto = /input (swipe|tap)/.exec(c);
    if (gesto && st.nome === 'viewer') {
      const e = encartes[st.card];
      st.gestos++; gestosPorAbertura[aberturas - 1]++;
      if (!(e.ignorarPrimeiro && st.gestos === 1)) st.pagina = Math.min(st.pagina + 1, e.paginas - 1);
      return '';
    }
    if (/input tap/.test(c)) {
      const m = c.match(/input tap (\d+) (\d+)/);
      const n = tocar(st, Number(m[1]), Number(m[2]));
      if (n) { st = n; if (n.nome === 'viewer') { aberturas++; gestosPorAbertura.push(0); } }
      return '';
    }
    if (/keyevent BACK/.test(c)) { const n = back(st); if (n) st = n; return ''; }
    return '';
  };
  const capturarPng = async () => {
    const b = st.nome === 'viewer' ? Buffer.from(`enc${st.card}-pag${st.pagina}`) : Buffer.from('fora-' + prints.length);
    prints.push(b.toString());
    return b;
  };
  return { rodar, capturarPng, comandos, gestosPorAbertura, prints };
}

function comPasta(fn) {
  return async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-encartes-t-'));
    try { await fn(tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  };
}

// ---- Fort ----
function fort(encartes) {
  const pkg = LOJAS_APP.fort.pacote;
  const card = 'Clube +\nOferta\nR$ 9,98\n-10%\nR$ 8,98\nMaçã Pink Lady';
  const rodape = [{ desc: 'Início', clickable: true, b: [107, 2054, 236, 2214] }, { desc: '+99\nPromoções', clickable: true, b: [259, 2054, 481, 2214] }, { desc: 'Clube', clickable: true, b: [504, 2054, 641, 2214] }];
  const telas = {
    home: [...rodape, { desc: 'Folheto de Ofertas', clickable: true, b: [56, 948, 281, 1280] }],
    promo: [{ desc: 'Promoções', b: [248, 124, 872, 189] }, { desc: 'Todos', clickable: true, b: [56, 306, 234, 407] }, { desc: card, clickable: true, b: [56, 590, 523, 1540] }, ...rodape],
    clube: [{ desc: 'Clube Mais', b: [248, 124, 1024, 189] }, { desc: 'Folhetos\nConfira as nossas ofertas', clickable: true, b: [56, 924, 595, 1262] }, { desc: card, clickable: true, b: [56, 1810, 518, 2400] }],
    folhetos: [{ desc: 'Encartes disponíveis para a loja: Rio do Sul - 255', b: [56, 851, 1024, 981] },
      ...encartes.map((_, i) => ({ desc: '', clickable: true, b: [56, 1000 + i * 400, 1024, 1000 + i * 400 + 350] }))],
  };
  const tocar = (st, x, y) => {
    if (st.nome === 'home' && y > 1900) return x >= 259 && x <= 481 ? { nome: 'promo' } : null;
    if (st.nome === 'promo' && y > 1900 && x >= 504 && x <= 641) return { nome: 'clube' };
    if (st.nome === 'clube' && y >= 924 && y <= 1262) return { nome: 'folhetos' };
    if (st.nome === 'folhetos' && y >= 1000) return { nome: 'viewer', card: Math.floor((y - 1000) / 400), pagina: 0, gestos: 0 };
    return null;
  };
  const back = (st) => (st.nome === 'viewer' ? { nome: 'folhetos' } : null);
  return celular(pkg, 'home', telas, { tocar, back, encartes, nosDoVisualizador: [{ desc: '', b: [0, 0, 1080, 2400] }] });
}
const lerFort = (c, tmp, extra = {}) => criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: c.capturarPng, ...extra }).lerMercado('fort');

test('encarte de 1 página com indicador "1 de 1": lê uma vez e não vira a página', comPasta(async (tmp) => {
  const c = fort([{ paginas: 1, indicador: true }]);
  const r = await lerFort(c, tmp);
  assert.equal(r.motivo, null);
  assert.equal(r.capturas.length, 1);
  assert.deepEqual(c.gestosPorAbertura, [0], 'já está na última página: nenhum gesto');
  assert.deepEqual([r.encartes.encartes, r.encartes.paginas, r.encartes.parou], [1, 1, 'fim']);
}));

test('encarte de 12 páginas com indicador "N de M": lê as 12 e para em "fim"', comPasta(async (tmp) => {
  const c = fort([{ paginas: 12, indicador: true }]);
  const r = await lerFort(c, tmp);
  assert.equal(r.capturas.length, 12);
  assert.ok(r.capturas.every((f) => fs.existsSync(f)));
  assert.deepEqual(c.gestosPorAbertura, [11]);
  assert.deepEqual([r.encartes.encartes, r.encartes.paginas, r.encartes.parou], [1, 12, 'fim']);
}));

test('encarte sem indicador: vira até a imagem repetir e para em "repetiu"', comPasta(async (tmp) => {
  const c = fort([{ paginas: 7, indicador: false }]);
  const r = await lerFort(c, tmp);
  assert.equal(r.capturas.length, 7);
  assert.deepEqual([r.encartes.encartes, r.encartes.paginas, r.encartes.parou], [1, 7, 'repetiu']);
  assert.equal(c.gestosPorAbertura[0], 8, '6 viradas + 2 tentativas (1º e 2º gesto) na página repetida');
}));

test('gesto que falha na 1ª tentativa: o 2º gesto vira a página e a leitura continua', comPasta(async (tmp) => {
  const c = fort([{ paginas: 4, indicador: true, ignorarPrimeiro: true }]);
  const r = await lerFort(c, tmp);
  assert.equal(r.capturas.length, 4);
  assert.equal(r.encartes.parou, 'fim');
  const swipes = c.comandos.filter((x) => /input swipe/.test(x));
  assert.ok(new Set(swipes).size >= 2, 'o 2º gesto é diferente do 1º');
  assert.deepEqual(c.gestosPorAbertura, [4], '1 gesto perdido + 3 viradas');
}));

test('teto de páginas: para em "teto" (padrão 30) mesmo com o indicador longe do fim', comPasta(async (tmp) => {
  const c = fort([{ paginas: 45, indicador: true }]);
  const r = await lerFort(c, tmp);
  assert.equal(r.capturas.length, 30);
  assert.deepEqual([r.encartes.paginas, r.encartes.parou], [30, 'teto']);
}));

test('teto de páginas configurável', comPasta(async (tmp) => {
  const c = fort([{ paginas: 20, indicador: false }]);
  const r = await lerFort(c, tmp, { limitesEncarte: { maxPaginas: 5 } });
  assert.equal(r.capturas.length, 5);
  assert.equal(r.encartes.parou, 'teto');
}));

test('5 encartes na lista: lê os 5, com as páginas de cada um', comPasta(async (tmp) => {
  const c = fort([3, 1, 4, 2, 5].map((paginas) => ({ paginas, indicador: true })));
  const r = await lerFort(c, tmp);
  assert.equal(r.capturas.length, 15);
  assert.deepEqual([r.encartes.encartes, r.encartes.paginas, r.encartes.parou], [5, 15, 'fim']);
  assert.deepEqual(r.encartes.porEncarte.map((e) => e.paginas), [3, 1, 4, 2, 5]);
}));

test('lista com mais encartes que o teto (padrão 8): lê 8 e diz "teto"', comPasta(async (tmp) => {
  const c = fort(Array.from({ length: 10 }, () => ({ paginas: 2, indicador: true })));
  const r = await lerFort(c, tmp);
  assert.deepEqual([r.encartes.encartes, r.encartes.paginas, r.encartes.parou], [8, 16, 'teto']);
}));

test('erro no meio do encarte: guarda o que já leu e diz "erro" (não perde as ofertas da lista)', comPasta(async (tmp) => {
  const c = fort([{ paginas: 6, indicador: true }]);
  let n = 0;
  const png = c.capturarPng;
  const r = await lerFort({ ...c, capturarPng: async () => { if (++n > 3) throw new Error('adb caiu'); return png(); } }, tmp);
  assert.equal(r.capturas.length, 3);
  assert.equal(r.encartes.parou, 'erro');
  assert.equal(r.motivo, null);
}));

// ---- Catarinão ----
function celularCatarinao() {
  const pkg = LOJAS_APP.catarinao.pacote;
  const encartes = [{ paginas: 5, indicador: true }, { paginas: 3, indicador: false }, { paginas: 2, indicador: true }, { paginas: 4, indicador: true }];
  const nomes = ['OFERTAS DE DEZEMBRO', 'TABLÓIDE', 'FESTIVAL DE VERAO', 'SUPER PROMOCAO'];
  const telas = {
    home: [{ text: 'Promoções', b: [61, 779, 244, 824] }, { text: 'Encartes', b: [838, 779, 984, 824] }],
    promo: [{ text: 'Promoções', b: [143, 126, 360, 180] }, { text: 'Em Promoção', b: [151, 652, 424, 753] }],
    em: [{ text: 'Promoções', b: [143, 126, 360, 180] }, { text: 'Em Promoção', b: [151, 652, 424, 753] }, { text: '752 produtos encontrados', b: [0, 748, 1080, 860] },
      { text: 'Achoc. Pirakids Tp200ml', b: [112, 1510, 365, 1597] }, { text: 'R$ 1,59', b: [106, 1628, 230, 1673] }],
    encartes: [{ text: 'Encartes', b: [154, 126, 1080, 180] }, ...nomes.map((t, i) => ({ text: t, b: [225, 545 + i * 250, 663, 610 + i * 250] }))],
  };
  const tocar = (st, x, y) => {
    if (st.nome === 'home' && y > 700 && y < 900) return x < 500 ? { nome: 'promo' } : { nome: 'encartes' };
    if (st.nome === 'promo' && y >= 652 && y <= 753) return { nome: 'em' };
    if (st.nome === 'encartes' && y > 400 && y < 2100) return { nome: 'viewer', card: Math.max(0, Math.round((y - 577) / 250)), pagina: 0, gestos: 0 };
    return null;
  };
  const back = (st) => (st.nome === 'viewer' ? { nome: 'encartes' } : ['em', 'promo', 'encartes'].includes(st.nome) ? { nome: 'home' } : null);
  return celular(pkg, 'home', telas, { tocar, back, encartes, nosDoVisualizador: [{ text: 'OFERTAS', b: [154, 112, 627, 165] }] });
}
test('Catarinão vira a página do encarte (antes lia só a primeira) e lê todos da lista', comPasta(async (tmp) => {
  const c = celularCatarinao();
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: c.capturarPng }).lerMercado('catarinao');
  assert.equal(r.motivo, null);
  assert.equal(r.capturas.length, 14, '5 + 3 + 2 + 4 páginas');
  assert.deepEqual([r.encartes.encartes, r.encartes.paginas], [4, 14]);
}));

// ---- Brasil Atacadista (rolagem vertical do Jornal) ----
function celularBrasil(paginas = 9) {
  const pkg = LOJAS_APP.brasilAtacadista.pacote;
  const base = [
    { desc: 'Guia 1 de 1\nMinhas Ofertas Exclusivas', clickable: true, b: [0, 100, 300, 200] },
  ];
  const rodape = [{ desc: 'Descontos', clickable: true, b: [207, 1998, 361, 2167] }, { desc: 'Jornal', clickable: true, b: [526, 1998, 618, 2167] }];
  const telas = { d1: [...base, ...rodape, { desc: 'Café Um 500g\nR$ 10,00\nR$ 8,00', b: [0, 600, 500, 900] }] };
  const tocar = (st, x, y) => (st.nome === 'd1' && y > 1900 && x >= 526 && x <= 618 ? { nome: 'viewer', card: 0, pagina: 0, gestos: 0 } : null);
  return celular(pkg, 'd1', telas, { tocar, back: () => null, encartes: [{ paginas, indicador: false }], nosDoVisualizador: [{ desc: 'Jornal de ofertas', b: [45, 113, 578, 206] }] });
}
test('Brasil Atacadista rola o Jornal até o fim (antes parava na 3ª tela)', comPasta(async (tmp) => {
  const c = celularBrasil();
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: c.capturarPng }).lerMercado('brasilAtacadista');
  assert.equal(r.motivo, null);
  assert.equal(r.capturas.length, 9);
  assert.deepEqual([r.encartes.encartes, r.encartes.paginas, r.encartes.parou], [1, 9, 'repetiu']);
  assert.ok(c.comandos.some((x) => /input swipe 540 1800 540 500/.test(x)), 'rolagem vertical');
}));

// ---- Achados no aparelho (21/12/2026) ----
/** PNG RGB 8 bits sem filtro; `relogio` pinta a barra de status, `corpo` o resto da página. */
function pngFalso({ relogio, corpo, w = 40, h = 600 }) {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const pedaco = (nome, dados) => { const t = Buffer.concat([Buffer.from(nome), dados]); const n = Buffer.alloc(4); n.writeUInt32BE(dados.length); const k = Buffer.alloc(4); k.writeUInt32BE(crc(t)); return Buffer.concat([n, t, k]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const linhas = [];
  for (let y = 0; y < h; y++) linhas.push(Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, y < 100 ? relogio : corpo + y % 7)]));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pedaco('IHDR', ihdr), pedaco('IDAT', zlib.deflateSync(Buffer.concat(linhas))), pedaco('IEND', Buffer.alloc(0))]);
}
test('o digest da página ignora o relógio da barra de status, mas vê a página mudar', () => {
  assert.equal(digestDaPagina(pngFalso({ relogio: 10, corpo: 50 })), digestDaPagina(pngFalso({ relogio: 99, corpo: 50 })), 'só o relógio mudou: mesma página');
  assert.notEqual(digestDaPagina(pngFalso({ relogio: 10, corpo: 50 })), digestDaPagina(pngFalso({ relogio: 10, corpo: 60 })), 'o corpo mudou: outra página');
  assert.notEqual(digestDaPagina(Buffer.from('a')), digestDaPagina(Buffer.from('b')), 'sem PNG vale o buffer inteiro');
});

test('Fort vira o folheto na vertical (no aparelho o visualizador é um pager vertical)', comPasta(async (tmp) => {
  const c = fort([{ paginas: 3, indicador: true }]);
  const r = await lerFort(c, tmp);
  assert.equal(r.capturas.length, 3);
  assert.ok(c.comandos.some((x) => /input swipe 540 1800 540 500/.test(x)), 'gesto vertical');
  assert.ok(!c.comandos.some((x) => /input swipe 900 1200 180 1200/.test(x)), 'sem gesto horizontal');
}));

// ---- Não reler páginas já lidas (etapa 3) ----
const DIA_MS = 86400000;
/** O que o jobMercado faz depois de ler as imagens: marca como lidas as páginas da leitura. */
const marcar = (r, { paginasLidas, agora }) => criarAppsCelular({ paginasLidas, agora }).marcarLidas('fort', Object.values(r.digests));
test('2ª leitura na mesma semana: páginas já lidas não viram captura, mas contam para navegar e para o resumo', comPasta(async (tmp) => {
  const memoria = {};
  let agora = Date.UTC(2026, 11, 21, 12);
  const opcoes = { paginasLidas: memoria, agora: () => agora };
  const a = await lerFort(fort([{ paginas: 4, indicador: true }, { paginas: 3, indicador: false }]), tmp, opcoes);
  assert.equal(a.capturas.length, 7);
  assert.deepEqual([a.encartes.paginas, a.encartes.puladas || 0], [7, 0]);
  assert.equal(memoria.fort, undefined, 'ler a página não basta: só marcarLidas grava');
  marcar(a, opcoes);
  assert.equal(Object.keys(memoria.fort).length, 7, 'um digest por página lida');
  agora += 2 * DIA_MS;
  const c = fort([{ paginas: 4, indicador: true }, { paginas: 3, indicador: false }]);
  const b = await lerFort(c, tmp, opcoes);
  assert.equal(b.capturas.length, 0, 'nada novo para ler');
  assert.deepEqual([b.encartes.encartes, b.encartes.paginas, b.encartes.puladas, b.encartes.parou], [2, 0, 7, 'repetiu']);
  assert.deepEqual(c.gestosPorAbertura, [3, 4], 'ainda vira as páginas até o fim: 3 viradas e 3 + 1 gesto na repetida');
  assert.equal(b.motivo, null);
}));

test('digest lido há 8 dias é lido de novo (a janela é de 7 dias)', comPasta(async (tmp) => {
  const memoria = {};
  let agora = Date.UTC(2026, 11, 21, 12);
  const opcoes = { paginasLidas: memoria, agora: () => agora };
  marcar(await lerFort(fort([{ paginas: 3, indicador: true }]), tmp, opcoes), opcoes);
  agora += 8 * DIA_MS;
  const r = await lerFort(fort([{ paginas: 3, indicador: true }]), tmp, opcoes);
  assert.equal(r.capturas.length, 3);
  assert.equal(r.encartes.puladas || 0, 0);
  marcar(r, opcoes);
  assert.ok(Object.values(memoria.fort).every((t) => t === agora), 'releu: a data volta a ser a de agora');
}));

test('poda do estado: digests com mais de 7 dias saem e há um teto por loja', comPasta(async (tmp) => {
  const agora = Date.UTC(2026, 11, 21, 12);
  const memoria = { fort: { velho: agora - 8 * DIA_MS, limite: agora - 7 * DIA_MS + 1000 }, outra: { x: agora - 30 * DIA_MS } };
  const op1 = { paginasLidas: memoria, agora: () => agora };
  marcar(await lerFort(fort([{ paginas: 2, indicador: true }]), tmp, op1), op1);
  assert.ok(!('velho' in memoria.fort), 'passou de 7 dias: descartado');
  assert.ok('limite' in memoria.fort, 'ainda dentro da janela: fica');
  assert.equal(Object.keys(memoria.fort).length, 3, '2 páginas novas + 1 antiga dentro da janela');
  assert.ok('x' in memoria.outra, 'só poda a loja lida');
  const cheia = { fort: Object.fromEntries(Array.from({ length: 400 }, (_, i) => ['d' + i, agora - 1000 - i])) };
  const op2 = { paginasLidas: cheia, agora: () => agora };
  marcar(await lerFort(fort([{ paginas: 2, indicador: true }]), tmp, op2), op2);
  assert.equal(Object.keys(cheia.fort).length, 300, 'teto de 300 por loja');
  assert.ok('d0' in cheia.fort && !('d399' in cheia.fort), 'ficam os mais recentes');
}));

test('sem estado disponível: lê tudo como antes', comPasta(async (tmp) => {
  const c = fort([{ paginas: 3, indicador: true }]);
  const r = await lerFort(c, tmp);
  assert.equal(r.capturas.length, 3);
  assert.equal(r.encartes.puladas || 0, 0);
}));

// ---- Mostrar o resumo (etapa 4) ----
const { criarAppsCasa } = require('./apps-casa');
function casaComEncartes(resumos) {
  const estado = {};
  const casa = criarAppsCasa({ estado, salvarEstado() {}, ofertas: { registrarDoApp() {} }, listar: () => [], agora: () => Date.UTC(2026, 11, 21, 15),
    apps: { lerMercado: async (loja) => ({ loja, produtos: [{ loja, produto: 'Café Um 500g', preco: 10, de: null }], capturas: [], encartes: resumos[loja] || null, codigo: null, motivo: null }) } });
  return { casa, estado };
}
test('o resumo dos encartes vira a linha "Encartes: ..." no estado da loja e no painel', async () => {
  const { casa, estado } = casaComEncartes({
    fort: { encartes: 4, paginas: 10, parou: 'fim', puladas: 0 },
    catarinao: { encartes: 4, paginas: 5, parou: 'repetiu', puladas: 9 },
    brasilAtacadista: { encartes: 1, paginas: 30, parou: 'teto', puladas: 0 },
  });
  await casa.atualizar('mercados').fim;
  assert.equal(estado.appsLojas.apps.fort.encartes, 'Encartes: 4 lidos, 10 páginas, parou por fim do encarte');
  assert.equal(estado.appsLojas.apps.catarinao.encartes, 'Encartes: 4 lidos, 5 páginas, parou por página repetida, 9 já vistas');
  assert.equal(estado.appsLojas.apps.brasilAtacadista.encartes, 'Encartes: 1 lido, 30 páginas, parou por limite de páginas');
  const por = (id) => casa.painel().apps.find((a) => a.id === id);
  assert.equal(por('catarinao').encartes, estado.appsLojas.apps.catarinao.encartes);
  assert.equal(por('amazon').encartes, null, 'loja sem encartes não ganha a linha');
});

test('leitura sem encarte encontrado diz isso; leitura boa sem folhetos limpa a linha antiga', async () => {
  const { casa, estado } = casaComEncartes({ fort: { encartes: 0, paginas: 0, parou: null, puladas: 0 } });
  await casa.atualizar('fort').fim;
  assert.equal(estado.appsLojas.apps.fort.encartes, 'Encartes: nenhum encontrado');
  estado.appsLojas.apps.catarinao = { encartes: 'Encartes: 2 lidos, 6 páginas, parou por fim do encarte' };
  await casa.atualizar('catarinao').fim; // lerMercado devolve produtos e encartes null: leitura sem folhetos
  assert.equal(estado.appsLojas.apps.catarinao.encartes, null, 'leitura boa sem folhetos limpa a linha antiga');
});

test('o painel mostra a linha dos encartes no cartão do app', () => {
  const fonte = require('./painel-web-fonte').lerAppWeb();
  const trecho = fonte.slice(fonte.indexOf('function quadroAppsLojas'), fonte.indexOf('function formularioHorariosApps'));
  assert.match(trecho, /app\.encartes \? el\('p', \{ class: 'suave casa-app-encartes' \}, app\.encartes\)/);
});

// ---- Só vira "lida" depois que a leitura da imagem deu certo ----
async function lerComImagens(memoria, falhaEm, tmp, agora) {
  const celularFort = fort([{ paginas: 3, indicador: true }]);
  const apps = criarAppsCelular({ rodar: celularFort.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: celularFort.capturarPng, paginasLidas: memoria, agora: () => agora });
  const lidas = [];
  const casa = criarAppsCasa({ estado: {}, apps, ofertas: { registrarDoApp() {} }, listar: () => [], agora: () => agora,
    lerImagem: async (arq) => { lidas.push(arq); if (lidas.length === falhaEm) throw new Error('visão fora do ar'); return [{ produto: 'Café Um 500g', preco: 10 }]; } });
  const r = await casa.atualizar('fort').fim;
  return { lidas, r };
}
test('página cuja leitura da imagem falhou não é marcada e é capturada de novo na leitura seguinte', comPasta(async (tmp) => {
  const memoria = {}, agora = Date.UTC(2026, 11, 21, 12);
  const a = await lerComImagens(memoria, 2, tmp, agora);
  assert.equal(a.lidas.length, 3, 'as 3 páginas foram capturadas e enviadas à leitura');
  assert.equal(Object.keys(memoria.fort).length, 2, 'só as 2 que deram certo foram marcadas');
  const b = await lerComImagens(memoria, 0, tmp, agora + DIA_MS);
  assert.equal(b.lidas.length, 1, 'só a que falhou volta para a leitura');
  assert.equal(Object.keys(memoria.fort).length, 3);
}));
test('leitura bem-sucedida: as páginas são puladas na leitura seguinte', comPasta(async (tmp) => {
  const memoria = {}, agora = Date.UTC(2026, 11, 21, 12);
  const a = await lerComImagens(memoria, 0, tmp, agora);
  assert.equal(a.lidas.length, 3);
  const b = await lerComImagens(memoria, 0, tmp, agora + DIA_MS);
  assert.equal(b.lidas.length, 0, 'nada vai para a leitura de novo');
}));

// ---- O sinal `lida` de lerOfertasDaImagem (visão com erro + OCR vazio não vale como leitura) ----
const { lerOfertasDaImagem, lerImagemParaApps } = require('./ofertas');
/** Base com token da estação de IA, fetch falso e um proot-distro falso (OCR sem texto) no PATH. */
function comVisao(resposta, fn) {
  return async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-visao-t-'));
    fs.mkdirSync(path.join(base, 'ia')); fs.writeFileSync(path.join(base, 'ia', 'token.txt'), 'tk');
    fs.mkdirSync(path.join(base, 'bin')); fs.writeFileSync(path.join(base, 'bin', 'proot-distro'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const antes = { fetch: global.fetch, path: process.env.PATH };
    process.env.PATH = path.join(base, 'bin') + path.delimiter + antes.path;
    global.fetch = async () => resposta();
    try { await fn(base, path.join(base, 'encartes', 'p.png')); }
    finally { global.fetch = antes.fetch; process.env.PATH = antes.path; fs.rmSync(base, { recursive: true, force: true }); }
  };
}
const ok = (obj) => () => ({ ok: true, status: 200, text: async () => JSON.stringify({ texto: JSON.stringify(obj) }) });

test('lida: Claude com erro e OCR vazio → false', comVisao(() => ({ ok: false, status: 503, text: async () => '{"erro":"cota"}' }), async (base, img) => {
  const r = await lerOfertasDaImagem(base, img);
  assert.deepEqual([r.itens.length, r.fonte, r.lida], [0, 'ocr', false]);
  await assert.rejects(() => lerImagemParaApps(base, img), /imagem não lida/);
}));
test('lida: Claude responde 0 itens → true (a página é de fato sem oferta)', comVisao(ok({ itens: [] }), async (base, img) => {
  const r = await lerOfertasDaImagem(base, img);
  assert.deepEqual([r.itens.length, r.lida], [0, true]);
  assert.deepEqual(await lerImagemParaApps(base, img), []);
}));
test('lida: Claude acha itens → true e o wrapper devolve os itens', comVisao(ok({ itens: [{ produto: 'Café Um 500g', preco: 10 }] }), async (base, img) => {
  const r = await lerOfertasDaImagem(base, img);
  assert.deepEqual([r.itens.length, r.lida], [1, true]);
  assert.equal((await lerImagemParaApps(base, img))[0].produto, 'Café Um 500g');
}));

test('pelo leitor real de imagens: Claude fora do ar → a página não é marcada e volta na leitura seguinte', comPasta(async (tmp) => {
  const memoria = {}, agora = Date.UTC(2026, 11, 21, 12);
  const rodada = async (resposta) => {
    let r;
    await comVisao(resposta, async (base) => {
      const c = fort([{ paginas: 2, indicador: true }]);
      const apps = criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: c.capturarPng, paginasLidas: memoria, agora: () => agora });
      const casa = criarAppsCasa({ estado: {}, apps, ofertas: { registrarDoApp() {} }, listar: () => [], agora: () => agora,
        lerImagem: (arq) => lerImagemParaApps(base, arq) });
      await casa.atualizar('fort').fim;
      r = Object.keys(memoria.fort || {}).length;
    })();
    return r;
  };
  assert.equal(await rodada(() => ({ ok: false, status: 503, text: async () => '{}' })), 0, 'visão e OCR sem nada: nada marcado');
  assert.equal(await rodada(ok({ itens: [{ produto: 'Café Um 500g', preco: 10 }] })), 2, 'leu: as 2 páginas marcadas');
}));

test('L12: Fort sem folhetos não inventa uma captura', comPasta(async tmp => {
  const r = await lerFort(fort([]), tmp);
  assert.equal(r.encartes.encartes, 0);
  assert.equal(r.capturas.length, 0);
}));

for (const loja of ['catarinao', 'brasilAtacadista']) {
  for (const fim of ['erro', 'teto']) test('L12: ' + loja + ' registra ' + fim + ' no resumo', comPasta(async tmp => {
    const c = loja === 'catarinao' ? celularCatarinao() : celularBrasil(45);
    let n = 0;
    const capturarPng = async () => {
      if (fim === 'erro' && ++n >= 3) throw new Error('captura interrompida');
      return c.capturarPng();
    };
    const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng,
      limitesEncarte: { maxPaginas: fim === 'erro' ? 30 : 5, maxEncartes: 1 } }).lerMercado(loja);
    assert.equal(r.encartes.parou, fim);
    assert.equal(r.capturas.length, fim === 'erro' ? 2 : 5);
    const { casa, estado } = casaComEncartes({ [loja]: r.encartes });
    await casa.atualizar(loja).fim;
    assert.match(estado.appsLojas.apps[loja].encartes, fim === 'erro' ? /Encartes: .*parou por erro/ : /Encartes: .*limite de páginas/);
  }));
}

test('L12: Fort tenta abrir de novo após voltar ao launcher', comPasta(async tmp => {
  const c = fort([{ paginas: 2, indicador: true }]);
  let inicial = true;
  const rodar = async args => {
    if (inicial && /uiautomator dump/.test(args.join(' '))) {
      inicial = false;
      return xml('com.android.launcher', [{ desc: 'Início', b: [0, 0, 300, 200] }]);
    }
    return c.rodar(args);
  };
  const r = await lerFort({ ...c, rodar }, tmp);
  assert.equal(c.comandos.filter(x => x.includes('monkey -p')).length, 2);
  assert.equal(r.encartes.paginas, 2);
}));
