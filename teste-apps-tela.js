'use strict';
// Tela do S20 durante a leitura dos apps: ele não tem senha, mas apaga sozinho depois de 30 s sem toque.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { criarAppsCelular, fotoVazia, LOJAS_APP } = require('./marketplaces/apps-celular');
const semEspera = async () => {};
const xml = (nome, pacote) => fs.readFileSync(path.join(__dirname, 'testes', 'telas-apps', nome + '.xml'), 'utf8').replace(/package="[^"]*"/g, `package="${pacote}"`);
const SISTEMA = '<hierarchy><node text="12:00" content-desc="" package="com.android.systemui" bounds="[0,0][1080,2400]" /></hierarchy>';

/** Celular com tela de verdade: acende, desliza, apaga quando mandam. `apagaNoDump`: em quais leituras a tela está apagada. */
function celular({ prazo = '30000', senha = false, precisaDeslizar = false, nuncaLibera = false, apagaNoDump = [], tela = null, telas = null } = {}) {
  const c = { comandos: [], prazo, acesa: false, trancada: true, dumps: 0 };
  c.rodar = async (args) => {
    const x = args.join(' '); c.comandos.push(x);
    if (/get system screen_off_timeout/.test(x)) return c.prazo + '\n';
    if (/put system screen_off_timeout/.test(x)) { c.prazo = x.match(/(\d+)$/)[1]; return ''; }
    if (/get system screen_brightness_mode/.test(x)) return '1\n';
    if (/get system screen_brightness$/.test(x)) return '77\n';
    if (/KEYCODE_WAKEUP/.test(x)) { c.acesa = !nuncaLibera; return ''; }
    if (/dismiss-keyguard/.test(x)) { if (c.acesa && !precisaDeslizar && !senha) c.trancada = false; return ''; }
    if (/input swipe 540 1900 540 500/.test(x)) { if (c.acesa && !senha) c.trancada = false; return ''; }
    if (/dumpsys power/.test(x)) return `  mWakefulness=${c.acesa ? 'Awake' : 'Dozing'}\n      showing=${c.trancada}\n      secure=${senha}\n`;
    if (/uiautomator dump/.test(x)) {
      if (apagaNoDump.includes(c.dumps++)) { c.acesa = false; c.trancada = true; }
      return c.acesa && !c.trancada ? (telas ? telas(c) : tela) : SISTEMA;
    }
    if (telas && c.aoRodar) c.aoRodar(x);
    return '';
  };
  return c;
}
const amazon = () => xml('amazon-busca', LOJAS_APP.amazon.pacote);

test('tempo de tela: estica só durante a leitura e volta ao que era, também quando dá erro', async () => {
  const c = celular({ prazo: '45000', tela: amazon() });
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).buscarNaLoja('amazon', 'café');
  assert.equal(r.produtos.length, 7);
  assert.equal(c.prazo, '45000');
  const puts = c.comandos.filter((x) => /put system screen_off_timeout/.test(x)).map((x) => x.match(/(\d+)$/)[1]);
  assert.deepEqual(puts, ['601000', '45000']);
  const e = celular({ prazo: '45000', senha: true, tela: amazon() });
  await criarAppsCelular({ rodar: e.rodar, esperar: semEspera }).buscarNaLoja('amazon', 'café');
  assert.equal(e.prazo, '45000');
});

test('ponte que caiu no meio da leitura: ao ligar devolve o tempo de tela guardado', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-tela-')), arq = path.join(tmp, 'prazo.txt');
  try {
    fs.writeFileSync(arq, '45000');
    const c = celular({ prazo: '601000' });
    assert.equal(await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, arquivoTempoDeTela: arq }).restaurarTela(), true);
    assert.equal(c.prazo, '45000');
    const semArquivo = celular({ prazo: '601000' });
    await criarAppsCelular({ rodar: semArquivo.rodar, esperar: semEspera }).restaurarTela();
    assert.equal(semArquivo.prazo, '30000');
    const normal = celular({ prazo: '120000' });
    assert.equal(await criarAppsCelular({ rodar: normal.rodar, esperar: semEspera }).restaurarTela(), false);
    assert.equal(normal.prazo, '120000');
    const dNovo = celular({ prazo: '601000', tela: amazon() }); // a leitura seguinte também reconhece o resto
    await criarAppsCelular({ rodar: dNovo.rodar, esperar: semEspera, arquivoTempoDeTela: arq }).buscarNaLoja('amazon', 'café');
    assert.equal(dNovo.prazo, '45000');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('tela que apaga no meio: acende, libera e segue a leitura sem erro', async () => {
  const c = celular({ tela: amazon(), apagaNoDump: [1] });
  const logs = [];
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, log: (m) => logs.push(m) }).buscarNaLoja('amazon', 'café');
  assert.deepEqual([r.motivo, r.produtos.length], [null, 7]);
  assert.ok(logs.some((m) => /liberando e seguindo/.test(m)));
});

test('tela de deslizar: desliza e segue', async () => {
  const c = celular({ tela: amazon(), precisaDeslizar: true });
  assert.equal((await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).buscarNaLoja('amazon', 'café')).motivo, null);
});

test('"bloqueado" só com senha de verdade; sem senha, o motivo é que a tela não acendeu', async () => {
  const comSenha = celular({ tela: amazon(), senha: true });
  const r = await criarAppsCelular({ rodar: comSenha.rodar, esperar: semEspera }).buscarNaLoja('amazon', 'café');
  assert.deepEqual([r.codigo, r.motivo], ['bloqueado', 'O celular está com senha na tela']);
  assert.ok(!comSenha.comandos.some((x) => /input (tap|text)|am start/.test(x)), 'com senha não toca em nada');
  const apagada = celular({ tela: amazon(), nuncaLibera: true });
  const r2 = await criarAppsCelular({ rodar: apagada.rodar, esperar: semEspera }).buscarNaLoja('amazon', 'café');
  assert.deepEqual([r2.codigo, r2.motivo], ['telaApagada', 'A tela do celular não acendeu para a leitura']);
});

function png(largura, altura, cor) {
  const bloco = (nome, dados) => { const b = Buffer.alloc(12 + dados.length); b.writeUInt32BE(dados.length, 0); b.write(nome, 4, 'latin1'); dados.copy(b, 8); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(largura, 0); ihdr.writeUInt32BE(altura, 4); ihdr[8] = 8; ihdr[9] = 6;
  const cru = Buffer.alloc((1 + largura * 4) * altura);
  for (let y = 0; y < altura; y++) for (let x = 0; x < largura; x++) { const o = y * (1 + largura * 4) + 1 + x * 4; const [r, g, b] = cor(x, y); cru[o] = r; cru[o + 1] = g; cru[o + 2] = b; cru[o + 3] = 255; }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(cru)), bloco('IEND', Buffer.alloc(0))]);
}
test('foto vazia: tela preta ou branca é recusada; uma página com qualquer coisa passa', () => {
  assert.equal(fotoVazia(png(60, 400, () => [0, 0, 0])), true);
  assert.equal(fotoVazia(png(60, 400, (x, y) => (y < 40 ? [x, 9, 9] : [255, 255, 255]))), true, 'a barra do relógio não conta');
  assert.equal(fotoVazia(png(60, 400, (x, y) => (y === 200 && x === 30 ? [200, 0, 0] : [255, 255, 255]))), false);
  assert.equal(fotoVazia(Buffer.from('nao-e-png')), false);
});
test('encarte com foto preta não vira página lida', async () => {
  const c = celular({ tela: amazon() });
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, capturarPng: async () => png(60, 400, () => [0, 0, 0]) }).lerEncarte('catarinao', { encartes: [1, 2] });
  assert.deepEqual([r.capturas.length, r.resumo.encartes, r.resumo.parou], [0, 0, 'erro']);
});

// ---- cada app tem o seu sinal de pronto ----
const no = (pkg, texto, desc, [x1, y1, x2, y2], clicavel = false) => `<node text="${texto}" content-desc="${desc}" package="${pkg}" clickable="${clicavel}" bounds="[${x1},${y1}][${x2},${y2}]" />`;
const arvore = (...nos) => `<hierarchy>${nos.join('')}</hierarchy>`;
function catarinao({ carregando = 0, saiNoVoltar = false } = {}) {
  const pkg = LOJAS_APP.catarinao.pacote;
  let onde = 'fora', vistas = 0, aberturas = 0, saiu = false;
  const T = {
    fora: '<hierarchy><node text="" content-desc="" package="com.sec.android.app.launcher" bounds="[0,0][1080,2400]" /></hierarchy>',
    carregando: arvore(no(pkg, 'Aguarde', '', [0, 900, 1080, 1000])),
    inicio: arvore(no(pkg, 'Promoções', '', [61, 779, 244, 824]), no(pkg, 'Encartes', '', [838, 779, 984, 824])),
    promo: arvore(no(pkg, 'Promoções', '', [143, 126, 360, 180]), no(pkg, 'Em Promoção', '', [151, 652, 424, 753]), no(pkg, '1 produtos encontrados', '', [0, 748, 1080, 860]),
      no(pkg, 'OFERTA APP', '', [191, 1065, 402, 1108]), no(pkg, 'Achoc. Pirakids Tp200ml', '', [112, 1510, 365, 1597]), no(pkg, 'R$ 1,59', '', [106, 1628, 230, 1673]), no(pkg, 'R$ 1,29', '', [106, 1681, 272, 1738])),
    encartes: arvore(no(pkg, 'Encartes', '', [154, 126, 1080, 180]), no(pkg, 'OFERTAS DE DEZEMBRO', '', [225, 545, 663, 610])),
    pagina: arvore(no(pkg, 'OFERTAS DE DEZEMBRO', '', [154, 112, 627, 165])),
  };
  const c = celular({ telas: () => (onde === 'inicio' && vistas++ < carregando ? T.carregando : T[onde]) });
  c.voltasNoInicio = 0;
  c.aoRodar = (x) => {
    if (/monkey/.test(x)) { onde = 'inicio'; aberturas++; }
    const m = x.match(/input tap (\d+) (\d+)/);
    if (m) { const px = +m[1], y = +m[2]; if (onde === 'inicio' && y < 900) onde = px < 500 ? 'promo' : 'encartes'; else if (onde === 'encartes') onde = 'pagina'; }
    if (/keyevent BACK/.test(x)) {
      if (onde === 'inicio') { c.voltasNoInicio++; onde = 'fora'; }
      else if (onde === 'promo') { if (saiNoVoltar && !saiu) { saiu = true; onde = 'fora'; } else onde = 'inicio'; }
      else if (onde === 'pagina') onde = 'encartes'; else if (onde === 'encartes') onde = 'inicio';
    }
  };
  c.aberturas = () => aberturas;
  return c;
}
test('Catarinão que demora a carregar: espera a tela inicial aparecer e nunca aperta "voltar" nela', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-cat-'));
  try {
    const c = catarinao({ carregando: 6 });
    const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp }).lerMercado('catarinao');
    assert.deepEqual([r.motivo, r.produtos.length, r.capturas.length, c.voltasNoInicio, c.aberturas()], [null, 1, 1, 0, 1]);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('Catarinão que sai do app no "voltar": reabre uma vez, lê os encartes e guarda as ofertas já lidas', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-cat-'));
  try {
    const c = catarinao({ saiNoVoltar: true });
    const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp }).lerMercado('catarinao');
    assert.deepEqual([r.motivo, r.produtos.length, r.capturas.length, c.aberturas()], [null, 1, 1, 2]);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
test('Catarinão que nunca carrega: diz que não achou as ofertas e não aperta "voltar"', async () => {
  const c = catarinao({ carregando: 9999 });
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).lerMercado('catarinao');
  assert.equal(r.codigo, 'semCaminho');
  assert.ok(!c.comandos.some((x) => /keyevent BACK/.test(x)));
});
test('Brasil Atacadista que demora: espera a aba Descontos em vez de desistir', async () => {
  const pkg = LOJAS_APP.brasilAtacadista.pacote;
  let vistas = 0;
  const pronta = arvore(no(pkg, '', 'Guia 1 de 1', [0, 100, 300, 200], true), no(pkg, '', 'Café Um 500g&#10;R$ 10,00&#10;R$ 8,00', [0, 600, 500, 900]));
  const c = celular({ telas: () => (vistas++ < 8 ? arvore(no(pkg, 'Carregando', '', [0, 900, 900, 1000])) : pronta) });
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).lerMercado('brasilAtacadista');
  assert.deepEqual([r.motivo, r.produtos.map((p) => p.produto)], [null, ['Café Um 500g']]);
});

// ---- a lista do Catarinão carrega de 20 em 20 (medido no aparelho em 22/12/2026) ----
test('Catarinão: rola até o total que o app diz ter, mesmo com 6 roladas sem novidade entre os grupos e com a árvore vindo pela metade', async () => {
  const pkg = LOJAS_APP.catarinao.pacote, total = 100;
  let roladas = 0, vezes = 0;
  const carregados = () => Math.min(total, 20 * (1 + Math.floor(roladas / 6)));
  const promo = () => arvore(no(pkg, 'Promoções', '', [143, 126, 360, 180]), no(pkg, 'Em Promoção', '', [151, 652, 424, 753]), no(pkg, total + ' produtos encontrados', '', [0, 748, 1080, 860]),
    ...Array.from({ length: carregados() }, (_, i) => i).slice(vezes++ % 3 === 2 ? -6 : 0).map((i) => no(pkg, 'OFERTA APP', '', [191, 1065, 402, 1108]) + no(pkg, `Produto Teste ${i} 500g`, '', [112, 1510, 365, 1597]) + no(pkg, 'R$ 9,99', '', [106, 1628, 230, 1673]) + no(pkg, 'R$ 7,99', '', [106, 1681, 272, 1738])));
  const c = celular({ telas: promo });
  c.aoRodar = (x) => { if (/input swipe 540 1800 540 700/.test(x)) roladas++; };
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).lerMercado('catarinao');
  assert.deepEqual([r.produtos.length, r.lista], [100, { lidas: 100, total: 100, parou: 'fim' }]);
});
test('Catarinão: produto que o app mostra sem preço (Saiba Mais) conta como visto, e a lista fica completa', async () => {
  const pkg = LOJAS_APP.catarinao.pacote;
  const tela = arvore(no(pkg, 'Promoções', '', [143, 126, 360, 180]), no(pkg, 'Em Promoção', '', [151, 652, 424, 753]), no(pkg, '20 produtos encontrados', '', [0, 748, 1080, 860]),
    ...Array.from({ length: 20 }, (_, i) => no(pkg, i < 15 ? 'OFERTA APP' : 'PACK VIRTUAL', '', [191, 1065, 402, 1108]) + no(pkg, `Produto Teste ${i} 500g`, '', [112, 1510, 377, 1604]) + (i < 15 ? no(pkg, 'R$ 5,00', '', [112, 1700, 206, 1736]) + no(pkg, 'R$ 4,00', '', [112, 1750, 206, 1786]) : no(pkg, 'Saiba Mais', '', [112, 1700, 206, 1736]))));
  const r = await criarAppsCelular({ rodar: celular({ telas: () => tela }).rodar, esperar: semEspera }).lerMercado('catarinao');
  assert.deepEqual([r.produtos.length, r.lista], [15, { lidas: 15, total: 20, parou: 'fim', semPreco: 5 }]);
});
test('Catarinão: rolagem que vira toque abre um produto; volta para a lista e segue do mesmo ponto', async () => {
  const pkg = LOJAS_APP.catarinao.pacote, total = 100;
  let roladas = 0, noProduto = false, desvios = 0, voltas = 0;
  const lista = () => arvore(no(pkg, 'Promoções', '', [143, 126, 360, 180]), no(pkg, 'Em Promoção', '', [151, 652, 424, 753]), no(pkg, total + ' produtos encontrados', '', [0, 748, 1080, 860]),
    ...Array.from({ length: Math.min(total, 20 * (1 + Math.floor(roladas / 6))) }, (_, i) => no(pkg, 'OFERTA APP', '', [191, 1065, 402, 1108]) + no(pkg, `Produto Teste ${i} 500g`, '', [112, 1510, 377, 1604]) + no(pkg, 'R$ 5,00', '', [112, 1700, 206, 1736]) + no(pkg, 'R$ 4,00', '', [112, 1750, 206, 1786])));
  const produto = arvore(no(pkg, 'Promoções', '', [143, 126, 360, 180]), no(pkg, 'Veja também', '', [100, 700, 500, 760]), no(pkg, 'Saiba Mais', '', [112, 900, 377, 950]));
  const c = celular({ telas: () => (noProduto ? produto : lista()) });
  c.aoRodar = (x) => {
    if (noProduto) { if (/keyevent BACK/.test(x)) { noProduto = false; voltas++; } return; } // rolar dentro do produto não anda a lista
    if (/input swipe 540 1800 540 700/.test(x) && ++roladas % 9 === 0 && desvios < 2) { noProduto = true; desvios++; }
  };
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).lerMercado('catarinao');
  assert.deepEqual([r.produtos.length, r.lista, voltas], [100, { lidas: 100, total: 100, parou: 'fim' }, 2]);
});
