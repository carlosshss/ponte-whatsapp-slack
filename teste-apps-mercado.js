'use strict';
// Falhas de leitura dos apps de mercado (21/12/2026): leitura interrompida por reinício, ADB fora,
// Catarinão que não abre e Fort que lia 1 encarte de 3. Celular de mentira: nada toca o aparelho.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarAppsCelular, LOJAS_APP } = require('./marketplaces/apps-celular');
const { criarAppsCasa } = require('./apps-casa');

const semEspera = () => Promise.resolve();
const SP = (h, m = 0) => Date.UTC(2026, 11, 21, h + 3, m); // America/Sao_Paulo é UTC-3 (sem horário de verão)
const produto = (loja) => ({ loja, produto: 'Café Um 500g', preco: 10, de: null });

// ---------- C: leitura interrompida por reinício ----------
function casaCom(estado, lerMercado) {
  return criarAppsCasa({ estado, salvarEstado() {}, ofertas: { registrarDoApp() {} }, listar: () => [], apps: { lerMercado }, agora: Date.now });
}
test('reinício no meio da leitura das 07:00: Catarinão e Brasil voltam para a fila, o Fort não', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: SP(7, 0) });
  const estado = {};
  // 1ª execução: só o Fort chega a registrar tentativa; os outros morrem sem registro (a Ponte caiu)
  const casa1 = casaCom(estado, async (loja) => { if (loja !== 'fort') throw new Error('Ponte reiniciada'); return { loja, produtos: [produto(loja)], capturas: [], codigo: null, motivo: null }; });
  assert.deepEqual(casa1.tique(), ['mercados']);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(estado.appsLojas.feitos.mercados, '2026-12-21 07:00');
  assert.ok(estado.appsLojas.apps.fort.tentou >= SP(7, 0));
  assert.equal(estado.appsLojas.apps.catarinao?.tentou, undefined);

  // reinício: instância nova, mesmo estado (vindo do disco)
  t.mock.timers.setTime(SP(7, 28));
  const lidos = [];
  const casa2 = casaCom(JSON.parse(JSON.stringify(estado)), async (loja) => { lidos.push(loja); return { loja, produtos: [produto(loja)], capturas: [], codigo: null, motivo: null }; });
  assert.deepEqual(casa2.tique(), [], 'o horário das 07:00 já estava marcado: nada novo dispara');
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(lidos.sort(), ['brasilAtacadista', 'catarinao']);
  // uma vez só: o próximo tique não repete
  casa2.tique(); casa2.tique();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(lidos.sort(), ['brasilAtacadista', 'catarinao']);
});

test('reenfileirar não duplica o que já está na fila e ignora horário de mais de 3 horas atrás', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: SP(7, 28) });
  const estado = { appsLojas: { feitos: { mercados: '2026-12-21 07:00' } } };
  const lidos = [];
  let soltar; const trava = new Promise((r) => { soltar = r; });
  const casa = casaCom(estado, async (loja) => { lidos.push(loja); await trava; return { loja, produtos: [produto(loja)], capturas: [], codigo: null, motivo: null }; });
  const pedido = casa.atualizar('catarinao', { dono: true }); // já está na fila
  assert.equal(casa.retomarInterrompidas().sort().join(), 'brasilAtacadista,catarinao,fort');
  await new Promise((r) => setTimeout(r, 20));
  soltar();
  await pedido.fim;
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(lidos.filter((l) => l === 'catarinao').length, 1, 'catarinão não entrou duas vezes');

  t.mock.timers.setTime(SP(11, 0));
  const casa2 = casaCom({ appsLojas: { feitos: { mercados: '2026-12-21 07:00' } } }, async () => assert.fail('horário velho demais'));
  assert.deepEqual(casa2.retomarInterrompidas(), []);
});

// ---------- D: ADB fora ----------
test('adb sem o celular: roda adb connect no alvo configurado e repete o comando uma vez', async () => {
  const chamadas = [];
  let falhou = false;
  const rodar = async (args, semAparelho) => {
    chamadas.push(args.join(' '));
    if (args[0] === 'devices') return 'List of devices attached\n\n';
    if (args[0] === 'connect') return 'connected to 127.0.0.1:5555\n';
    if (args.join(' ') === 'shell echo oi' && !falhou) { falhou = true; throw Object.assign(new Error('x'), { stderr: "error: device '127.0.0.1:5555' not found" }); }
    return 'oi\n';
  };
  const c = criarAppsCelular({ rodar, esperar: semEspera, serial: '127.0.0.1:5555' });
  assert.equal((await c.sh('echo oi')).trim(), 'oi');
  assert.deepEqual(chamadas.filter((x) => /echo oi|connect/.test(x)), ['shell echo oi', 'connect 127.0.0.1:5555', 'shell echo oi']);
  assert.ok(!chamadas.some((x) => /adb-religar/.test(x)));
});
test('adb sem o celular e o comando falha de novo: o erro sobe, sem terceira tentativa', async () => {
  const chamadas = [];
  const rodar = async (args) => {
    chamadas.push(args.join(' '));
    if (args[0] === 'devices') return 'List of devices attached\n\n';
    if (args[0] === 'connect') return 'failed to connect';
    if (args[0] === 'shell' && /settings get/.test(args[1])) throw Object.assign(new Error('x'), { stderr: 'error: no devices/emulators found' });
    return '';
  };
  const r = await criarAppsCelular({ rodar, esperar: semEspera, serial: '10.0.0.9:5555' }).lerMercado('catarinao');
  assert.equal(r.codigo, 'celular');
  assert.match(r.motivo, /celular|resposta/i);
  assert.equal(chamadas.filter((x) => x === 'connect 10.0.0.9:5555').length, 1);
  assert.equal(chamadas.filter((x) => /settings get system screen_brightness_mode/.test(x)).length, 2, 'repetiu uma vez só');
});

// ---------- B: Catarinão não abre ----------
const LAUNCHER = '<hierarchy><node text="" content-desc="" package="com.sec.android.app.launcher" bounds="[0,0][1080,2400]" /></hierarchy>';
function celularCatarinao(telas, extra = () => null) {
  const pkg = LOJAS_APP.catarinao.pacote, comandos = [];
  let i = 0;
  const xml = (nome) => fs.readFileSync(path.join(__dirname, 'testes', 'telas-apps', nome + '.xml'), 'utf8').replace(/package="[^"]*"/g, `package="${pkg}"`);
  const rodar = async (args) => {
    const c = args.join(' ');
    comandos.push(c);
    if (/get system screen_brightness_mode/.test(c)) return '1\n';
    if (/get system screen_brightness$/.test(c)) return '77\n';
    if (/uiautomator dump/.test(c)) { const t = telas[Math.min(i++, telas.length - 1)]; return t.startsWith('<') ? t : xml(t); }
    return extra(c) ?? '';
  };
  return { comandos, rodar };
}
test('Catarinão: força a parada antes e o launcher na 1ª olhada não derruba a leitura', async () => {
  const c = celularCatarinao([LAUNCHER, 'catarinao-inicio', 'catarinao-ofertas']);
  const esperas = [];
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: async (ms) => { esperas.push(ms); } }).lerMercado('catarinao');
  assert.equal(r.motivo, null);
  assert.ok(r.produtos.length > 0);
  const monkeys = c.comandos.map((x, k) => [x, k]).filter(([x]) => /monkey/.test(x));
  assert.equal(monkeys.length, 2);
  assert.ok(c.comandos.findIndex((x) => x === `shell am force-stop ${LOJAS_APP.catarinao.pacote}`) < monkeys[0][1], 'force-stop antes de abrir');
  assert.ok(esperas.filter((ms) => ms === 12000).length >= 2, 'espera de 12 s depois de cada abertura');
});
const diagFechou = (cmd) => {
  if (/dumpsys window/.test(cmd)) return '  mCurrentFocus=Window{abc u0 com.sec.android.app.launcher/.Launcher}\n';
  if (/pm list packages/.test(cmd)) return `package:${LOJAS_APP.catarinao.pacote}\n`;
  return null;
};
test('Catarinão: app que abre e volta ao launcher na leitura lança naoAbriu e grava o diagnóstico', async () => {
  const c = celularCatarinao(['catarinao-inicio', LAUNCHER], diagFechou);
  const logs = [];
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, log: (m) => logs.push(m) }).lerMercado('catarinao');
  assert.equal(r.codigo, 'naoAbriu');
  const texto = logs.join('\n');
  assert.equal(logs.filter((m) => /o app fechou durante a leitura \(voltou ao launcher\)/.test(m)).length, 1);
  assert.match(texto, /apps: catarinao: o app fechou durante a leitura/);
  assert.match(texto, /diagnóstico foco: .*mCurrentFocus=Window/);
  assert.match(texto, /diagnóstico instalado: package:/);
  assert.equal(logs.filter((m) => /diagnóstico foco/.test(m)).length, 1, 'uma vez por leitura');
});
test('Catarinão: launcher depois de ler ofertas para a lista sem lançar nela e grava o diagnóstico uma vez', async () => {
  const c = celularCatarinao(['catarinao-inicio', 'catarinao-ofertas', 'catarinao-ofertas', 'catarinao-ofertas', LAUNCHER], diagFechou);
  const logs = [];
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, log: (m) => logs.push(m) }).lerMercado('catarinao');
  // a lista devolve o que leu; o passo seguinte (voltar ao Jornal) é que acusa o launcher
  assert.equal(r.codigo, 'naoAbriu');
  assert.ok(c.comandos.some((x) => /input swipe 540 1800 540 700/.test(x)), 'leu a lista antes de fechar');
  const texto = logs.join('\n');
  assert.equal(logs.filter((m) => /o app fechou durante a leitura/.test(m)).length, 1);
  assert.match(texto, /apps: catarinao: o app fechou durante a leitura \(voltou ao launcher\)/);
  assert.match(texto, /diagnóstico foco: /);
  assert.equal(logs.filter((m) => /diagnóstico foco/.test(m)).length, 1);
});
test('Catarinão: launcher nas 2 tentativas lança naoAbriu e deixa o diagnóstico no log', async () => {
  const pacote = LOJAS_APP.catarinao.pacote;
  const c = celularCatarinao([LAUNCHER], (cmd) => {
    if (/dumpsys window/.test(cmd)) return '  mCurrentFocus=Window{abc u0 com.sec.android.app.launcher/.Launcher}\n';
    if (/pm list packages/.test(cmd)) return `package:${pacote}\n`;
    if (/logcat -d -b crash/.test(cmd)) throw new Error('logcat indisponível');
    return null;
  });
  const logs = [];
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, log: (m) => logs.push(m) }).lerMercado('catarinao');
  assert.equal(r.codigo, 'naoAbriu');
  assert.equal(c.comandos.filter((x) => /monkey/.test(x)).length, 2);
  const texto = logs.join('\n');
  assert.match(texto, /diagnóstico foco: .*mCurrentFocus=Window\{abc u0 com\.sec\.android\.app\.launcher/);
  assert.match(texto, new RegExp(`diagnóstico instalado: package:${pacote.replace(/\./g, '\\.')}`));
  assert.match(texto, /diagnóstico crash falhou: logcat indisponível/);
  assert.ok(c.comandos.some((x) => x.includes('pm list packages ' + pacote)) && c.comandos.some((x) => x.includes('mCurrentFocus')));
});

// ---------- A: Fort lê só 1 encarte ----------
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
const no = (pkg, { desc = '', clickable = false, b }) => `<node text="" content-desc="${esc(desc)}" package="${pkg}" clickable="${clickable}" bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]" />`;
const xmlDe = (pkg, nos) => `<hierarchy rotation="0">${nos.map((n) => no(pkg, n)).join('')}</hierarchy>`;

/** Fort cuja tela de Folhetos rola: 1 cartão no topo e mais 2 depois de rolar ~60% da tela. */
function fortRolando({ comTexto = true } = {}) {
  const pkg = LOJAS_APP.fort.pacote;
  const card = 'Clube +\nOferta\nR$ 9,98\n-10%\nR$ 8,98\nMaçã Pink Lady';
  const rodape = [{ desc: 'Início', clickable: true, b: [107, 2054, 236, 2214] }, { desc: '+99\nPromoções', clickable: true, b: [259, 2054, 481, 2214] }, { desc: 'Clube', clickable: true, b: [504, 2054, 641, 2214] }];
  const ABS = [1000, 2500, 2950], ROLAGEM = 1440;
  let st = { nome: 'home', rolagem: 0 };
  const comandos = [], abertos = [];
  const cartoes = () => ABS.map((y, i) => ({ i, y1: y - st.rolagem * ROLAGEM })).filter((c) => c.y1 >= 0 && c.y1 < 2050);
  const telas = {
    home: () => [...rodape, { desc: 'Folheto de Ofertas', clickable: true, b: [56, 948, 281, 1280] }],
    promo: () => [{ desc: 'Promoções', b: [248, 124, 872, 189] }, { desc: 'Todos', clickable: true, b: [56, 306, 234, 407] }, { desc: card, clickable: true, b: [56, 590, 523, 1540] }, ...rodape],
    clube: () => [{ desc: 'Clube Mais', b: [248, 124, 1024, 189] }, { desc: 'Folhetos\nConfira as nossas ofertas', clickable: true, b: [56, 924, 595, 1262] }, { desc: card, clickable: true, b: [56, 1810, 518, 2400] }],
    folhetos: () => [{ desc: 'Encartes disponíveis para a loja: Rio do Sul - 255', b: [56, 851, 1024, 981] },
      ...cartoes().map((c) => ({ desc: comTexto ? `Encarte ${'ABC'[c.i]}` : '', clickable: true, b: [56, c.y1, 1024, c.y1 + 350] }))],
    viewer: () => [{ desc: '', b: [0, 0, 1080, 2400] }, { desc: '1 de 1', b: [400, 2200, 700, 2300] }],
  };
  const rodar = async (args) => {
    const c = args.join(' ');
    comandos.push(c);
    if (/get system screen_brightness_mode/.test(c)) return '1\n';
    if (/get system screen_brightness$/.test(c)) return '77\n';
    if (/uiautomator dump/.test(c)) return xmlDe(pkg, telas[st.nome]());
    const sw = /input swipe 540 (\d+) 540 (\d+)/.exec(c);
    if (sw && st.nome === 'folhetos') st = { ...st, rolagem: Number(sw[2]) < Number(sw[1]) ? 1 : 0 };
    const tap = /input tap (\d+) (\d+)/.exec(c);
    if (tap) {
      const x = Number(tap[1]), y = Number(tap[2]);
      if (st.nome === 'home' && y > 1900 && x >= 259 && x <= 481) st = { ...st, nome: 'promo' };
      else if (st.nome === 'promo' && y > 1900 && x >= 504 && x <= 641) st = { ...st, nome: 'clube' };
      else if (st.nome === 'clube' && y >= 924 && y <= 1262) st = { ...st, nome: 'folhetos' };
      else if (st.nome === 'folhetos') {
        const alvo = cartoes().find((k) => y >= k.y1 && y <= k.y1 + 350);
        if (alvo) { abertos.push(alvo.i); st = { ...st, nome: 'viewer', card: alvo.i }; }
      }
    }
    if (/keyevent BACK/.test(c) && st.nome === 'viewer') st = { ...st, nome: 'folhetos' };
    return '';
  };
  const capturarPng = async () => Buffer.from(st.nome === 'viewer' ? `enc${st.card}` : 'fora' + comandos.length);
  return { rodar, capturarPng, comandos, abertos };
}
const comTmp = (fn) => async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-apps-mercado-'));
  try { await fn(tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
};

test('Fort: a lista de encartes rola e acha os 3 (1 no topo e 2 depois de rolar), um por vez', comTmp(async (tmp) => {
  const c = fortRolando();
  const logs = [];
  const logsDir = path.join(tmp, 'logs'); fs.mkdirSync(logsDir);
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: c.capturarPng, pastaLogs: logsDir, log: (m) => logs.push(m) }).lerMercado('fort');
  assert.equal(r.motivo, null);
  assert.deepEqual(c.abertos, [0, 1, 2], 'abriu cada encarte, voltando ao topo e rolando até ele');
  assert.deepEqual([r.encartes.encartes, r.encartes.paginas, r.encartes.parou], [3, 3, 'fim']);
  assert.ok(logs.includes('apps: fort: 3 encartes na lista (Encarte A | Encarte B | Encarte C)'), logs.join('\n'));
  assert.ok(logs.some((m) => /encartes lidos 3,/.test(m)));
  assert.match(fs.readFileSync(path.join(logsDir, 'fort-folhetos.xml'), 'utf8'), /Encartes disponíveis/);
}));
test('Fort: cartões sem texto também são 3 (chave pela posição acumulada) e sem pasta de logs nada é gravado', comTmp(async (tmp) => {
  const c = fortRolando({ comTexto: false });
  const logs = [];
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: c.capturarPng, pastaLogs: path.join(tmp, 'nao-existe'), log: (m) => logs.push(m) }).lerMercado('fort');
  assert.equal(r.encartes.encartes, 3);
  assert.deepEqual(c.abertos, [0, 1, 2]);
  assert.equal(fs.existsSync(path.join(tmp, 'nao-existe')), false);
}));
