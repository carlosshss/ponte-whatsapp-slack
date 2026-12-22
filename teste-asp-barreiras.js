'use strict';
// Barreiras do aspirador (parede virtual e zona proibida): quadros, coordenadas, sequência, painel e tela. Sem robô, sem rede externa.
// O envio pela conexão Tuya local, contra o robô falso, fica em teste-robo-aspirador.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const B = require('./robo-barreiras');
const { carregarApp, texto, doTipo, comClasse, clicar } = require('./painel-dom-fixture');

// relatos REAIS do robô, da referência (_qt_barriers_check.py e ANALISE-BARREIRAS.md)
const REAL_2_2 = 'qgIjAM+qAiAAzKoiJAIAUAAAAtoAAALa/YAAUP2A/qICdgEiAnYBIv/2/qL/9qSqEiEC+1r+FvwE/0L8Dv3a/lz/TA8=';
const REAL_1_0 = 'qgIjAM+qAiAAzKoSJAH53gAA+vYAAPr2/o753v6Oh6oCIQDN';
const quadro = (corpo, relato) => { const s = corpo.reduce((a, n) => a + n, relato ? 0xaa + corpo.length : 0) % 256; return Buffer.from([0xaa, corpo.length, ...corpo, s]); };
const fio = (itens) => itens.flat().flatMap(([x, y]) => { const b = Buffer.alloc(4); b.writeInt16BE(x, 0); b.writeInt16BE(y, 2); return [...b]; });
const relatar = ({ paredes = [], zonas = [], outras = 0 }) => Buffer.concat([quadro([0x23, outras], true), quadro([0x20, 0], true), quadro([0x24, zonas.length, ...fio(zonas)], true), quadro([0x21, paredes.length, ...fio(paredes)], true)]).toString('base64');
// PNG de 381x145: só o cabeçalho importa para a conversão
const png = (() => { const b = Buffer.alloc(33); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b); b.writeUInt32BE(381, 16); b.writeUInt32BE(145, 20); return b.toString('base64'); })();
const GEO = { origin_x: 2370, origin_y: 1150, offset_x: 11, offset_y: 25 };
const PAREDE = [[0.2, 0.5], [0.3, 0.5]], OUTRA = [[0.5, 0.2], [0.5, 0.6]], ZONA = [[0.1, 0.1], [0.2, 0.1], [0.2, 0.3], [0.1, 0.3]];
const mapa = (extra = {}) => ({ imagemPng: png, geometria: GEO, paredes: [{ points: PAREDE, label: 'Parede' }], areas: [], comodos: [], ...extra });

test('barreiras: relato real do robô é lido e remontado byte a byte; comando soma só o corpo', () => {
  const r = B.lerRelato(REAL_2_2);
  assert.equal(r.zonas.length, 2); assert.equal(r.paredes.length, 2);
  assert.equal(relatar(r), REAL_2_2, 'mesmos bytes');
  assert.deepEqual([B.lerRelato(REAL_1_0).zonas.length, B.lerRelato(REAL_1_0).paredes.length], [1, 0]);
  assert.equal(relatar(B.lerRelato(REAL_1_0)), REAL_1_0);
  const cmd = Buffer.from(B.comandoParedes([[[-1190, -490], [-1020, -492]]]), 'base64');
  assert.equal(cmd.toString('hex'), 'aa0a1101fb5afe16fc04fe148d');
  assert.equal(Buffer.from(B.LIMPAR_PAREDES, 'base64').toString('hex'), 'aa02110011'); assert.equal(Buffer.from(B.LIMPAR_ZONAS, 'base64').toString('hex'), 'aa02140014');
  assert.equal(Buffer.from(B.SINCRONIZAR, 'base64').toString('hex'), 'aa013030'); assert.deepEqual(JSON.parse(Buffer.from(B.TRAJETO, 'base64')), { cmd: 101, data: { startno: 0 } });
});
test('barreiras: todas as paredes num comando e todas as zonas em outro, com a quantidade; 15 zonas é o que cabe no quadro', () => {
  const p = [[1, 2], [3, 4]], z = [[1, 2], [3, 4], [5, 6], [7, 8]];
  const c = B.comandosPara({ paredes: [p, p], zonas: [z] });
  assert.equal(c.length, 4); assert.deepEqual(c.slice(0, 2), [B.LIMPAR_PAREDES, B.LIMPAR_ZONAS]);
  assert.deepEqual([...Buffer.from(c[2], 'base64').subarray(1, 4)], [18, 0x11, 2]); assert.deepEqual([...Buffer.from(c[3], 'base64').subarray(1, 4)], [18, 0x14, 1]);
  assert.deepEqual(B.comandosPara({ paredes: [], zonas: [] }), [B.LIMPAR_PAREDES, B.LIMPAR_ZONAS]);
  assert.equal(Buffer.from(B.comandoZonas(Array(15).fill(z)), 'base64')[1], 242);
  assert.throws(() => B.comandoZonas(Array(16).fill(z)));
});
test('barreiras: relato inválido, cortado ou só de sincronização não conta', () => {
  for (const v of [null, 105, '', 'q3AAAAAO', B.SINCRONIZAR, B.LIMPAR_PAREDES, REAL_2_2.slice(0, 40), REAL_2_2.replace('/', 'A'), 'x'.repeat(5000)]) assert.equal(B.lerRelato(v), null, String(v).slice(0, 20));
  const mente = quadro([0x21, 2, ...fio([[[1, 2], [3, 4]]])], true).toString('base64');
  assert.equal(B.lerRelato(mente), null, 'diz 2 paredes e traz 1');
  assert.equal(B.lerRelato(relatar({ outras: 3 })).outras, 3);
});
test('barreiras: fração → fio → fração, com Y invertido e origem do mapa', () => {
  const g = B.geometriaDe(mapa());
  assert.deepEqual(B.paraFio([0, 0], g), [110 - 2370, 1150 - 250]);
  assert.deepEqual(B.paraFio([1, 1], g), [3920 - 2370, 1150 - 1700], 'para baixo na planta, Y menor no robô');
  for (const r of [B.lerRelato(REAL_2_2), B.lerRelato(REAL_1_0)]) for (const p of [...r.paredes, ...r.zonas].flat()) {
    const tela = B.paraFracao(p, g).map((n) => Math.round(n * 1e5) / 1e5); // como vai e volta pelo navegador
    assert.deepEqual(B.paraFio(tela, g), p);
  }
  for (const m of [null, {}, mapa({ geometria: null }), mapa({ geometria: { ...GEO, origin_x: '1' } }), mapa({ imagemPng: 'AAAA' })]) assert.equal(B.geometriaDe(m), null);
});
test('barreiras: comparação aceita outra ordem e o arredondamento, e nada além', () => {
  const p = [[10, 10], [50, 10]], z = [[0, 0], [9, 0], [9, 9], [0, 9]];
  assert.ok(B.mesmas({ paredes: [p, z.slice(0, 2)], zonas: [z] }, { paredes: [z.slice(0, 2).reverse(), [[11, 9], [50, 10]]], zonas: [[z[2], z[3], z[0], z[1]]] }));
  assert.ok(!B.mesmas({ paredes: [p], zonas: [] }, { paredes: [[[12, 10], [50, 10]]], zonas: [] }));
  assert.ok(!B.mesmas({ paredes: [p, p], zonas: [] }, { paredes: [p, z.slice(0, 2)], zonas: [] }), 'mesma quantidade não basta');
  assert.ok(!B.mesmas({ paredes: [p], zonas: [] }, { paredes: [], zonas: [] }));
});
test('barreiras: validação do pedido é lista fechada', () => {
  const v = '0123456789abcdef', bom = { paredes: [PAREDE], zonas: [ZONA], versao: v };
  assert.deepEqual(B.validarPedido(bom).pedido, { ...bom, substituir: false });
  const ruins = [{ paredes: null }, { paredes: [[[0, 0]]] }, { paredes: [[[0, 0], [1.01, 0]]] }, { paredes: [[[0, 0], [NaN, 0]]] }, { paredes: [[[0, 0], ['1', 0]]] }, { paredes: Array(21).fill(PAREDE) }, { zonas: Array(16).fill(ZONA) },
    { zonas: [[ZONA[0], ZONA[2], ZONA[1], ZONA[3]]] }, { zonas: [Array(4).fill([0.1, 0.1])] }, { zonas: [PAREDE] }, { versao: '' }, { versao: undefined }, { substituir: 'sim' }];
  for (const r of ruins) assert.ok(B.validarPedido({ ...bom, ...r }).erro, JSON.stringify(r).slice(0, 80));
});

/** Transporte de mentira: um "robô" que guarda barreiras e só relata na sincronização. */
function transporte(robo) {
  Object.assign(robo, { enviados: [], pronto: true, relata: true, reservas: 0, ...robo });
  return { reservar: () => { robo.reservas++; return () => { robo.reservas--; }; },
    async usar(fn) {
      const s = { aoRelato: null, estado: async () => ({ pronto: robo.pronto, texto: 'limpando' }), esperar: async (_ms, ate) => !!(ate && ate()),
        async enviar(dps) {
          robo.enviados.push(dps);
          if (robo.cairEm && robo.enviados.length === robo.cairEm) throw Object.assign(new Error('O robô fechou a conexão.'), { motivo: 'ocupado' });
          const q = '105' in dps ? B.lerQuadrosCurtos(dps[105])[0] : null;
          if (q && [0x11, 0x14].includes(q.cmd)) robo[q.cmd === 0x11 ? 'paredes' : 'zonas'] = q.dados[0] ? B.lerRelato(quadro([q.cmd + 0x10, ...q.dados], true).toString('base64'))[q.cmd === 0x11 ? 'paredes' : 'zonas'] : [];
          if (q && q.cmd === 0x11 && robo.depois) robo.resposta = robo.depois;
          if (q && q.cmd === 0x30 && robo.relata) s.aoRelato(robo.resposta || relatar(robo));
        } };
      return fn(s);
    } };
}
function montarBarreiras(robo, m = mapa()) {
  const disco = { obj: null }, logs = [];
  const b = B.criarBarreiras({ conexao: transporte(robo), lerMapa: () => m, log: (t) => logs.push(t), guardado: { ler: () => { if (!disco.obj) throw new Error('não há'); return disco.obj; }, gravar: (o) => { disco.obj = JSON.parse(JSON.stringify(o)); } } });
  return { b, disco, logs, fim: async () => { await b._trabalho(); return b.situacao(); } };
}
const G = B.geometriaDe(mapa()), noFio = (l) => l.map((p) => p.map((q) => B.paraFio(q, G)));
const mexeu = (robo) => robo.enviados.some((d) => '105' in d && [0x11, 0x14].includes(B.lerQuadrosCurtos(d[105])[0].cmd));

test('barreiras: ler só sincroniza (não limpa nem cria) e guarda o que o robô relatou', async () => {
  const robo = { paredes: noFio([PAREDE, OUTRA]), zonas: noFio([ZONA]) }, t = montarBarreiras(robo);
  assert.equal(t.b.situacao().origem, 'notebook'); assert.equal(t.b.situacao().paredes.length, 1);
  assert.equal(t.b.ler().ok, true); assert.equal(t.b.ler().motivo, 'barreiras', 'uma de cada vez');
  const s = await t.fim();
  assert.deepEqual(robo.enviados, [{ 104: 'in_map' }, { 106: B.TRAJETO }, { 108: 'save_rooms' }, { 105: B.SINCRONIZAR }]);
  assert.equal(s.ultimo.situacao, 'lidas'); assert.equal(s.origem, 'robo'); assert.ok(s.lidoEm); assert.equal(s.confirmadoEm, null);
  assert.deepEqual([s.paredes.length, s.zonas.length, robo.reservas], [2, 1, 0]);
  assert.ok(Math.abs(s.paredes[0][0][0] - 0.2) < 0.001);
});
test('barreiras: enviar lê antes, limpa, recria num comando por tipo, sincroniza e só confirma com os mesmos pontos', async () => {
  const robo = { paredes: noFio([PAREDE]), zonas: [] }, t = montarBarreiras(robo), v = t.b.situacao().versao;
  assert.equal(t.b.enviar({ paredes: [PAREDE, OUTRA], zonas: [ZONA], versao: v }).ok, true);
  const s = await t.fim();
  assert.equal(s.ultimo.situacao, 'confirmado', s.ultimo.texto); assert.ok(s.confirmadoEm); assert.deepEqual([robo.paredes.length, robo.zonas.length], [2, 1]);
  const cmds = robo.enviados.filter((d) => '105' in d).map((d) => B.lerQuadrosCurtos(d[105])[0]).map((q) => [q.cmd, q.dados[0]]);
  assert.deepEqual(cmds, [[0x30, undefined], [0x11, 0], [0x14, 0], [0x11, 2], [0x14, 1], [0x30, undefined]]);
  robo.enviados.length = 0;
  assert.equal(t.b.enviar({ paredes: s.paredes, zonas: s.zonas, versao: s.versao }).ok, true);
  assert.equal((await t.fim()).ultimo.situacao, 'iguais'); assert.ok(!mexeu(robo), 'iguais: não limpa à toa');
});
test('barreiras: robô com barreiras que a tela não mostrava não é substituído em silêncio', async () => {
  const robo = { paredes: noFio([PAREDE, OUTRA]), zonas: [] }, t = montarBarreiras(robo), v = t.b.situacao().versao;
  t.b.enviar({ paredes: [PAREDE], zonas: [ZONA], versao: v });
  let s = await t.fim();
  assert.equal(s.ultimo.situacao, 'diferentes'); assert.ok(!mexeu(robo)); assert.equal(s.paredes.length, 2, 'a tela passa a mostrar as do robô');
  assert.equal(t.b.enviar({ paredes: [PAREDE], zonas: [ZONA], versao: v }).motivo, 'mudou', 'versão velha não envia');
  t.b.enviar({ paredes: [PAREDE], zonas: [ZONA], versao: s.versao });
  s = await t.fim();
  assert.equal(s.ultimo.situacao, 'confirmado');
});
test('barreiras: sem leitura não envia; "substituir" só vale depois de uma leitura que falhou', async () => {
  const robo = { paredes: noFio([OUTRA]), zonas: [], relata: false }, t = montarBarreiras(robo), v = t.b.situacao().versao;
  t.b.enviar({ paredes: [PAREDE], zonas: [], versao: v, substituir: true });
  let s = await t.fim();
  assert.equal(s.ultimo.situacao, 'sem-leitura'); assert.ok(!mexeu(robo), 'o primeiro "substituir" ainda tenta ler');
  t.b.enviar({ paredes: [PAREDE], zonas: [], versao: v, substituir: true });
  s = await t.fim();
  assert.ok(mexeu(robo)); assert.equal(s.ultimo.situacao, 'nao-confirmado'); assert.equal(s.confirmadoEm, null); assert.match(s.ultimo.texto, /Leia as barreiras/);
});
test('barreiras: contagem certa com pontos errados, relato parcial ou q3AAAAAO não confirmam', async () => {
  const casos = [[relatar({ paredes: noFio([OUTRA]) }), /diferente do que foi enviado/], [quadro([0x21, 1, ...fio(noFio([PAREDE]))], true).toString('base64'), /não confirmou/], ['q3AAAAAO', /não confirmou/]];
  for (const [depois, erro] of casos) {
    const robo = { paredes: [], zonas: [], depois }, t = montarBarreiras(robo, mapa({ paredes: [] }));
    t.b.enviar({ paredes: [PAREDE], zonas: [], versao: t.b.situacao().versao });
    const s = await t.fim();
    assert.equal(s.ultimo.situacao, 'nao-confirmado', depois); assert.match(s.ultimo.texto, erro); assert.equal(s.confirmadoEm, null);
  }
});
test('barreiras: robô andando, queda no meio, mapa de outro robô, tamanho mínimo e mapa sem coordenadas', async () => {
  let robo = { paredes: noFio([PAREDE]), zonas: [], pronto: false }, t = montarBarreiras(robo);
  t.b.ler(); assert.equal((await t.fim()).ultimo.situacao, 'recusado'); assert.equal(robo.enviados.length, 0);
  robo = { paredes: noFio([PAREDE]), zonas: [], cairEm: 6 }; t = montarBarreiras(robo);
  t.b.enviar({ paredes: [OUTRA], zonas: [], versao: t.b.situacao().versao });
  let s = await t.fim();
  assert.equal(s.ultimo.situacao, 'interrompido'); assert.match(s.ultimo.texto, /pode ter ficado sem barreiras/); assert.equal(robo.reservas, 0);
  robo = { cairEm: 1 }; t = montarBarreiras(robo); t.b.ler(); s = await t.fim();
  assert.equal(s.ultimo.situacao, 'erro'); assert.match(s.ultimo.texto, /não foram alteradas/);
  assert.equal(montarBarreiras({}, mapa({ outroRobo: true })).b.ler().motivo, 'mapa');
  assert.equal(montarBarreiras({}, mapa({ geometria: null })).b.situacao().editavel, false);
  t = montarBarreiras({}); assert.equal(t.b.enviar({ paredes: [[[0.5, 0.5], [0.504, 0.5]]], zonas: [], versao: t.b.situacao().versao }).motivo, 'pequena');
});

test('painel: rotas das barreiras com sessão, CSRF, lista fechada, confirmação e sem dado interno', async () => {
  const { once } = require('node:events');
  const { criarPainel, hashSenha } = require('./painel');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-barr-'));
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123')));
  const robo = { paredes: noFio([PAREDE]), zonas: [] }, t = montarBarreiras(robo, mapa({ dispositivo: 'iddoaparelho' })), logs = [];
  const aspirador = { configurado: () => true, comodos: () => [], mapa: () => mapa(), planoAtual: () => null, barreiras: () => t.b };
  const srv = criarPainel({ base, estado: {}, salvarEstado() {}, log: (x) => logs.push(x), opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0, aspirador }).iniciar();
  try {
    if (!srv.listening) await once(srv, 'listening');
    const url = 'http://127.0.0.1:' + srv.address().port, tipo = { 'content-type': 'application/json' };
    const e = await fetch(url + '/api/login', { method: 'POST', headers: tipo, body: JSON.stringify({ senha: 'senha-de-teste-123' }) });
    const cookie = String(e.headers.get('set-cookie')).split(';')[0], { csrf } = await fetch(url + '/api/sessao', { headers: { cookie } }).then((r) => r.json());
    const mandar = async (c, h = { cookie, 'x-csrf': csrf }) => { const r = await fetch(url + '/api/aspirador', { method: 'POST', headers: { ...tipo, ...h }, body: JSON.stringify(c) }); return { status: r.status, corpo: await r.json() }; };
    const g = await fetch(url + '/api/aspirador', { headers: { cookie } }).then((r) => r.json());
    assert.equal(g.barreiras.paredes.length, 1); assert.doesNotMatch(JSON.stringify(g), /iddoaparelho|origin_x|"ip"/);
    const pedido = { acao: 'barreirasEnviar', paredes: [OUTRA], zonas: [], versao: g.barreiras.versao };
    assert.equal((await mandar(pedido, {})).status, 401); assert.equal((await mandar(pedido, { cookie })).status, 403);
    assert.equal((await mandar(pedido)).corpo.codigo, 'confirmar');
    assert.equal((await mandar({ ...pedido, confirmado: true, ip: '1.2.3.4' })).status, 400);
    assert.equal((await mandar({ ...pedido, confirmado: true, paredes: [[[0, 0], [2, 0]]] })).status, 400);
    assert.equal((await mandar({ acao: 'barreirasLer', paredes: [] })).status, 400);
    assert.equal((await mandar({ ...pedido, confirmado: true, versao: '0'.repeat(16) })).status, 409);
    assert.equal(robo.enviados.length, 0, 'nada saiu até aqui');
    assert.equal((await mandar({ ...pedido, confirmado: true })).status, 202);
    assert.equal((await t.fim()).ultimo.situacao, 'confirmado');
    const cinco = (n) => Math.round(n * 1e5) / 1e5;
    const cheio = { ...pedido, confirmado: true, versao: t.b.situacao().versao, paredes: Array(20).fill(PAREDE).map((p, i) => p.map(([x, y]) => [cinco(x + i / 777), cinco(y + 0.12345)])), zonas: Array(15).fill(ZONA).map((p, i) => p.map(([x, y]) => [cinco(x + i / 777), cinco(y + 0.12345)])) };
    assert.equal((await mandar(cheio)).status, 202, 'o máximo cabe no corpo do pedido'); await t.fim();
  } finally { srv.close(); fs.rmSync(base, { recursive: true, force: true }); }
});

// ---------- tela ----------
const COMODOS = [{ nome: 'Sala', limites: [0, 0, 0.4, 1] }, { nome: 'Quarto', limites: [0.4, 0, 1, 1] }];
const situacao = (x = {}) => ({ editavel: true, largura: 381, altura: 145, paredes: [PAREDE], zonas: [], outras: 0, cortadas: false, versao: 'a'.repeat(16), origem: 'notebook', lidoEm: null, confirmadoEm: null, limites: B.LIMITES, andamento: null, ultimo: null, ...x });
function montarTela(barreiras = situacao(), extra = {}) {
  const app = carregarApp('#aspirador');
  app.ctx.__x = { configurado: true, plano: null, estado: { ok: true, estado: 'charging', estadoTexto: 'Carregando na base' }, comodos: [], mapa: { imagem: 'data:image/png;base64,' + png, comodos: COMODOS }, barreiras, ...extra };
  app.definir('aspiradorPainel = { dados: __x, erro: false, lendoEstado: false, acao: "", lidoEm: 0 }; globalThis.envios = []; enviarAspirador = c => envios.push(c); globalThis.recados = []; avisar = t => recados.push(t)');
  app.tela = () => app.ctx.cartaoMapaAspirador(app.ctx.__x);
  app.botao = (r) => doTipo(app.tela(), 'button').find((b) => b.textContent.startsWith(r) || b.attrs['aria-label'] === r);
  /** Arrasta na planta, que aqui mede 1000 x 400 pixels. */
  app.arrastar = (de, ate, { subir = 'pointerup' } = {}) => {
    const j = comClasse(app.tela(), 'planta-janela')[0];
    app.definir('plantaNos.folha').getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 400 });
    const ev = (type, [x, y]) => ({ type, pointerId: 1, button: 0, clientX: x * 1000, clientY: y * 400 });
    j.listeners.pointerdown[0](ev('pointerdown', de)); if (ate) j.listeners.pointermove[0](ev('pointermove', ate)); j.listeners[subir][0](ev(subir, ate || de));
  };
  app.itens = () => JSON.parse(app.definir('JSON.stringify(planta.itens)'));
  return app;
}
const desligado = (b) => b.attrs.disabled != null;
test('tela: mostra parede e lista com o cômodo, diz de onde vieram, e sem coordenadas só mostra a planta', () => {
  let app = montarTela(), t = app.tela();
  assert.match(texto(t), /Planta da casa.*Parede 1 Sala.*ainda não conferi com o robô/s); assert.equal(comClasse(t, 'planta-rotulo').length, 1);
  app = montarTela(situacao({ confirmadoEm: '2026-12-21T18:05:00', lidoEm: '2026-12-21T18:05:00' })); assert.match(texto(app.tela()), /Confirmadas pelo robô .* às 18:05/);
  app = montarTela({ editavel: false, texto: 'Sem coordenadas.' }); t = app.tela();
  assert.equal(doTipo(t, 'button').length, 0); assert.match(texto(t), /Sem coordenadas/); assert.equal(doTipo(t, 'img').length, 1);
  assert.equal(montarTela(null, { mapa: null }).tela(), null);
  assert.doesNotMatch(texto(montarTela().tela()), /Limpar (zona|ponto)|Dividir|Unir/);
});
test('tela: desenhar, mover, esticar, apagar e desfazer com o ponteiro é só rascunho', () => {
  const app = montarTela();
  clicar(app.botao('Editar barreiras'));
  assert.ok(desligado(app.botao('Enviar')), 'sem mudança não envia');
  app.arrastar([0.5, 0.2], [0.502, 0.8]);
  assert.deepEqual(app.itens()[1], { tipo: 'parede', pontos: [[0.5, 0.2], [0.5, 0.8]] }, 'traço quase reto fica reto');
  app.arrastar([0.6, 0.6]); assert.equal(app.itens().length, 2); assert.match(app.ctx.recados.at(-1), /Arraste/);
  app.arrastar([0.6, 0.1], [0.9, 0.9], { subir: 'pointercancel' }); assert.equal(app.itens().length, 2, 'gesto cancelado não desenha');
  clicar(app.botao('Zona proibida')); app.arrastar([0.9, 0.6], [0.7, 0.3]);
  assert.deepEqual(app.itens()[2].pontos, [[0.7, 0.3], [0.9, 0.3], [0.9, 0.6], [0.7, 0.6]]);
  clicar(app.botao('Selecionar')); app.arrastar([0.8, 0.45], [0.7, 0.45]); assert.deepEqual(app.itens()[2].pontos[0], [0.6, 0.3]);
  app.arrastar([0.8, 0.6], [0.95, 0.9]); assert.deepEqual(app.itens()[2].pontos, [[0.6, 0.3], [0.95, 0.3], [0.95, 0.9], [0.6, 0.9]], 'puxa o canto');
  clicar(app.botao('Apagar')); app.arrastar([0.5, 0.5]); assert.equal(app.itens().length, 2);
  clicar(app.botao('Desfazer')); assert.equal(app.itens().length, 3);
  assert.match(texto(app.tela()), /2 paredes, 1 zona/); assert.equal(app.ctx.envios.length, 0);
});
test('tela: teclado cria, move, estica e apaga; a lista remove', () => {
  const app = montarTela();
  clicar(app.botao('Editar barreiras'));
  const tecla = (key, extra = {}) => comClasse(app.tela(), 'planta-janela')[0].listeners.keydown[0]({ key, preventDefault() {}, ...extra });
  tecla('Enter'); const [a, b] = app.itens()[1].pontos;
  tecla('ArrowRight', { shiftKey: true }); assert.ok(app.itens()[1].pontos[0][0] > a[0]);
  tecla('ArrowDown', { altKey: true }); assert.ok(app.itens()[1].pontos[1][1] > b[1]); assert.equal(app.itens()[1].pontos[0][1], a[1]);
  tecla('Delete'); assert.equal(app.itens().length, 1); tecla('z', { ctrlKey: true }); assert.equal(app.itens().length, 2);
  clicar(app.botao('Remover parede 1, Sala')); assert.equal(app.itens().length, 1);
});
test('tela: enviar mostra o resumo e pede confirmação; diferença e falta de leitura exigem escolha', () => {
  const app = montarTela();
  clicar(app.botao('Editar barreiras')); app.arrastar([0.5, 0.2], [0.5, 0.8]);
  clicar(app.botao('Enviar 2 paredes, 0 zonas')); assert.equal(app.ctx.envios.length, 0);
  assert.match(texto(app.tela()), /Enviar 2 paredes e 0 zonas ao robô\?.*substituídas/s);
  clicar(app.botao('Enviar ao robô'));
  const e = JSON.parse(JSON.stringify(app.ctx.envios[0]));
  assert.deepEqual([e.acao, e.confirmado, e.versao, e.paredes.length, e.zonas.length, e.substituir], ['barreirasEnviar', true, 'a'.repeat(16), 2, 0, undefined]);
  assert.ok(B.validarPedido(e).pedido);
  // o robô tinha outras
  Object.assign(app.ctx.__x.barreiras, { versao: 'b'.repeat(16), paredes: [OUTRA, PAREDE], ultimo: { tipo: 'enviar', ok: false, situacao: 'diferentes', texto: 'Nada foi enviado.' } });
  assert.match(texto(app.tela()), /Nada foi enviado\..*Trazer as do robô.*Manter o meu desenho/s);
  clicar(app.botao('Manter o meu desenho')); clicar(app.botao('Enviar ao robô')); assert.equal(app.ctx.envios[1].versao, 'b'.repeat(16));
  // leitura falhou
  app.ctx.__x.barreiras.ultimo = { tipo: 'enviar', ok: false, situacao: 'sem-leitura', texto: 'O robô não informou.' };
  clicar(app.botao('Substituir mesmo assim')); assert.match(texto(app.tela()), /o que estiver lá se perde/); clicar(app.botao('Enviar ao robô'));
  assert.equal(app.ctx.envios[2].substituir, true);
  // andamento trava a edição; confirmado encerra o rascunho
  app.ctx.__x.barreiras.andamento = { tipo: 'enviar', texto: 'Esperando o robô confirmar.' };
  assert.match(texto(app.tela()), /Enviando ao robô.*Esperando/s); app.arrastar([0.6, 0.2], [0.6, 0.8]); assert.equal(app.itens().length, 2);
  Object.assign(app.ctx.__x.barreiras, { andamento: null, ultimo: { tipo: 'enviar', ok: true, situacao: 'confirmado', texto: 'O robô confirmou.' } });
  assert.match(texto(app.tela()), /Planta da casa.*O robô confirmou/s); assert.equal(app.definir('planta.editando'), false);
});
test('tela: com plano andando dá para desenhar, mas não para ler nem enviar', () => {
  const app = montarTela(situacao(), { plano: { situacao: 'rodando', itens: [], atual: null } });
  assert.ok(desligado(app.botao('Ler do robô'))); assert.match(texto(app.tela()), /Há uma limpeza em andamento/);
  clicar(app.botao('Editar barreiras')); app.arrastar([0.5, 0.2], [0.5, 0.8]); assert.ok(desligado(app.botao('Enviar')));
});
