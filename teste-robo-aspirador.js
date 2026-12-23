'use strict';
// Robô aspirador (robo-aspirador.js / robo-comandos.js) contra um robô FALSO local que fala Tuya 3.3.
// Nada aqui toca o robô de verdade: servidor TCP em 127.0.0.1, chave e id de mentira.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const dgram = require('node:dgram');

const robo = require('./robo-aspirador');
const { interpretar, comando, tocar, tique, confirmacaoDigitada, _pendente, _reinicio, OPCOES } = require('./robo-comandos');
const P = robo._protocolo;

const CHAVE = 'abcdefghijklmnop';           // chave de mentira (16 bytes)
const ID = 'idfalso0000000000000aa';
const COMODOS = [['Quarto', 3], ['Banheiro', 6], ['Lavação', 0], ['Corredor', 7], ['Sala', 1], ['Escritório', 4], ['Fundos', 2]];
const TEMPOS = { conectar: 400, resposta: 400, retentar: 20, folga: 20, descoberta: 300, cacheDescoberta: 0, intervalo: 10, confirmaAcao: 200, inicioGeral: 200,
  enquete: 15, leitura: 600, respostaComodo: 200, autoInicio: 80, inicioPoll: 200, confirmarInicio: 20, entreTentativas: 20, aposErroEnvio: 20,
  pausaVolta: 200, assentar: 10, esperaBase: 2000, retornoBase: 2000, acordar: 400, falhaConfirma: 20, offline: 600, limiteComodo: 6000,
  recarga: 3000, cheioGraca: 60, avisoRecarga: 1000, lembretePano: 5000, limitePano: 8000,
  semResposta: 150, avisoRepetido: 2000, avisosPorHora: 200, acompanhar: 15, limiteGeral: 6000 };

/** Robô falso: estado em DPs, uma conexão TCP por vez, limpeza por cômodo que termina voltando à base. */
function roboFalso({ limpezaMs = 60, voltaMs = 50, umaPorVez = true, device22 = false, avulso = false, pararVaiParaBase = false } = {}) {
  const chave = Buffer.from(CHAVE);
  const dps = { 2: false, 3: 'chargego', 5: 'charge_done', 6: 100, 14: 'normal', 16: 0, 17: 0, 18: 0, 101: false, 102: '2', 107: false, 109: 0, 110: true, 111: 'cn', 112: 100, 113: true };
  const r = { dps, comodosLimpos: [], recebidos: [], conexoes: 0, abertas: new Set(), timers: new Set(), ignorarPausas: 0, atrasoPausa: 0, soMudando: false, pausadaIgnora: true };
  const depois = (ms, f) => { const t = setTimeout(() => { r.timers.delete(t); f(); }, ms); r.timers.add(t); };
  const limparTimers = () => { for (const t of r.timers) clearTimeout(t); r.timers.clear(); };
  const avisar = (mud) => {
    for (const s of r.abertas) s.write(P.montarQuadro(0, 8, P.codificar(chave, 8, { devId: ID, dps: mud }), 0));
  };
  const mudar = (mud) => { Object.assign(dps, mud); avisar(mud); };
  const voltarBase = () => { mudar({ 3: 'chargego', 5: 'to_charge', 2: false }); depois(voltaMs, () => mudar({ 5: 'charging' })); };
  // barreiras (DP 105): só aceita o quadro curto com a soma do CORPO e o tamanho exato; relata (soma inteira) depois da sincronização completa
  const passos = new Set();
  const quadroRelato = (corpo) => { const b = Buffer.from([0xaa, corpo.length, ...corpo]); let s = 0; for (const x of b) s = (s + x) % 256; return Buffer.concat([b, Buffer.from([s])]); };
  function comandoBarreiras(v) {
    const b = Buffer.from(String(v), 'base64'), corpo = b.subarray(2, -1);
    if (!r.barreiras || b[0] !== 0xaa || b[1] !== corpo.length || corpo.reduce((a, x) => (a + x) % 256, 0) !== b[b.length - 1]) return false;
    const bytes = { 0x11: 8, 0x14: 16 }[corpo[0]];
    if (bytes) { if (corpo.length !== 2 + corpo[1] * bytes) return false; r.barreiras[corpo[0]] = Buffer.from(corpo.subarray(1)); r.comandosBarreira = (r.comandosBarreira || 0) + 1; return true; }
    if (corpo[0] !== 0x30 || corpo.length !== 1) return false;
    if (['104', '106', '108'].every((k) => passos.has(k)) && !r.semRelato) {
      depois(30, () => avisar({ 105: Buffer.concat([[0x23, 0], [0x20, 0], [0x24, ...r.barreiras[0x14]], [0x21, ...r.barreiras[0x11]]].map(quadroRelato)).toString('base64') }));
    }
    passos.clear();
    return true;
  }
  function aplicar(novo) {
    r.recebidos.push(novo);
    for (const [k, v] of Object.entries(novo)) {
      if (r.barreiras && ['104', '106', '108'].includes(k)) { passos.add(k); continue; }
      if (k === '105' && comandoBarreiras(v)) continue;
      if (k === '105') {
        const q = P.lerQuadroComodos(v);
        if (!q || q.cmd !== 0x37 || q.ids.some((id) => !COMODOS.some((c) => c[1] === id))) { mudar({ 109: 512 }); depois(5, () => mudar({ 109: 0 })); continue; }
        if (dps[5] === 'to_charge') { mudar({ 109: 8 }); depois(5, () => mudar({ 109: 0 })); continue; }
        if (dps[5] === 'paused' && dps[2] === true && r.pausadaIgnora) continue; // tarefa pausada aberta: o comando de cômodo é ignorado
        mudar({ 109: 2048 });
        depois(10, () => {
          limparTimers();
          r.comodosLimpos.push(...q.ids);
          mudar({ 109: 0, 3: 'selectroom', 5: 'selectroom', 2: true, 101: true, 6: Math.max(1, dps[6] - 1) });
          depois(limpezaMs, voltarBase);
        });
      } else if (k === '101' && v === false) {
        // como o robô real: 101 alterna a tarefa; na volta (101 true) escrever false pausa (a resposta pode trazer o estado ou vir vazia)
        if (r.ignorarPausas > 0) { r.ignorarPausas--; continue; }
        if (dps[5] === 'to_charge') {
          const pausar = () => { if (dps[5] === 'to_charge') { limparTimers(); mudar({ 5: 'paused', 101: false, 2: true }); } };
          if (r.atrasoPausa) depois(r.atrasoPausa, pausar); else pausar();
        } else if (dps[5] === 'paused') { mudar({ 5: dps[3] === 'smart' ? 'smart' : 'selectroom', 101: true }); depois(limpezaMs, voltarBase); }
        else mudar({ 101: false });
      } else if (k === '101' && v === true) {
        if (r.soMudando && dps[101] === true) continue; // escrever o valor que já está lá não faz nada
        if (dps[5] === 'paused') { r.desfezPausa = true; mudar({ 5: 'to_charge', 101: true, 2: true }); depois(voltaMs, () => mudar({ 5: 'charging', 2: false })); } // retoma a volta
        else if (['selectroom', 'smart'].includes(dps[5])) { limparTimers(); mudar({ 5: 'paused' }); }
        else mudar({ 101: true });
      }
      else if (k === '3' && v === 'chargego') { limparTimers(); voltarBase(); }
      else if (k === '3' && v === 'smart') { limparTimers(); mudar({ 3: 'smart', 5: 'smart', 2: true }); depois(limpezaMs, voltarBase); }
      else if (k === '3') mudar({ 3: v });
      else if (k === '2' && v === false && dps[5] === 'fault') { if (!r.falhaPresa) mudar({ 5: 'standby', 18: 0 }); } // como o robô real: o aviso só some com um comando
      else if (k === '2' && v === false) { if (['selectroom', 'smart', 'paused'].includes(dps[5])) { limparTimers(); if (pararVaiParaBase) voltarBase(); else mudar({ 2: false, 5: 'standby' }); } } // pararVaiParaBase: como o robô real, parar a tarefa o manda à base
      else if (k === '13') r.localizou = true;
      else mudar({ [k]: v });
    }
  }
  const servidor = net.createServer((sock) => {
    r.conexoes++;
    if (umaPorVez && r.abertas.size) { sock.destroy(); return; }
    r.abertas.add(sock);
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const { quadros, resto } = P.lerQuadros(buf, false); buf = Buffer.from(resto);
      for (const q of quadros) {
        assert.ok(q.crcOk, 'CRC do cliente confere');
        const pedido = P.decodificar(chave, q.payload);
        if (q.cmd === 10 && device22) sock.write(P.montarQuadro(q.seq, 10, P.cifrar(chave, Buffer.from('json obj data unvalid')), 1));
        else if (q.cmd === 10) {
          if (avulso) sock.write(P.montarQuadro(0, 8, P.codificar(chave, 8, { devId: ID, dps: { 5: 'standby', 17: 3 } }), 0)); // atualização avulsa antes da resposta
          sock.write(P.montarQuadro(q.seq, 10, P.codificar(chave, 10, { devId: ID, dps: { ...dps } }), 0));
        } else if (q.cmd === 13 && device22) sock.write(P.montarQuadro(q.seq, 8, P.codificar(chave, 8, { devId: ID, dps: Object.fromEntries(Object.keys(pedido.dps).filter((k) => k in dps).map((k) => [k, dps[k]])) }), 0));
        else if (q.cmd === 7) { sock.write(P.montarQuadro(q.seq, 7, Buffer.alloc(0), 0)); aplicar(pedido.dps); }
      }
    });
    sock.on('end', () => r.abertas.delete(sock));
    sock.on('close', () => r.abertas.delete(sock));
    sock.on('error', () => {});
  });
  r.iniciar = () => new Promise((ok) => servidor.listen(0, '127.0.0.1', () => { r.porta = servidor.address().port; ok(r); }));
  r.fechar = () => { limparTimers(); for (const s of r.abertas) s.destroy(); return new Promise((ok) => servidor.close(() => ok())); };
  r.mudar = mudar;
  r.falhar = () => { limparTimers(); mudar({ 5: 'fault', 18: 1, 2: false }); }; // trava: não volta à base sozinho
  return r;
}

function pastaRobo(porta, ip = '127.0.0.1') {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'robo-teste-'));
  fs.writeFileSync(path.join(pasta, 'robo.json'), '﻿' + JSON.stringify({ ip, porta, id: ID, protocolo: '3.3', chave: CHAVE }));
  fs.writeFileSync(path.join(pasta, 'mapa.json'), JSON.stringify({ comodos: COMODOS.map(([nome, id]) => ({ nome, id, passadas: 1, incluido: true })) }));
  return pasta;
}
async function portaLivreUdp() { const s = dgram.createSocket('udp4'); await new Promise((ok) => s.bind(0, '127.0.0.1', ok)); const p = s.address().port; s.close(); return p; }
function anunciar(porta, ip) {
  const s = dgram.createSocket('udp4');
  const msg = P.montarQuadro(0, 19, P.cifrar(P.CHAVE_ANUNCIO, Buffer.from(JSON.stringify({ ip, gwId: ID, active: 2, ability: 0, mode: 0, encrypt: true, productKey: 'pfalso', version: '3.3' }))), 0);
  const t = setInterval(() => s.send(msg, porta, '127.0.0.1'), 30);
  return () => { clearInterval(t); s.close(); };
}
/** deps do robo-comandos com avisos e enquetes de mentira (registra o que sairia no WhatsApp). */
function depsTeste(r, extra = {}) {
  const d = { robo: r, avisos: [], enquetes: [], atrasoEnquete: 0, log: () => {}, ...extra };
  d.avisar = async (t) => { d.avisos.push(t); return true; };
  d.perguntar = async (titulo, opcoes) => { const id = 'enq-' + (d.enquetes.length + 1); d.enquetes.push({ id, titulo, opcoes }); return id; };
  return d;
}
// esperarAte: o prazo é folgado (x3) porque com o celular ocupado (fatias de teste + ponte) 5 s de espera não bastam; só custa tempo quando o teste falha
const esperarAte = async (f, ms = 5000) => { const fim = Date.now() + ms * 3; while (Date.now() < fim) { if (await f()) return true; await new Promise((ok) => setTimeout(ok, 10)); } return false; };

test('aspirador: quadro Tuya 3.3 (CRC, AES, cabeçalho "3.3") e o quadro curto de cômodos igual ao do app Tuya', () => {
  const chave = Buffer.from(CHAVE);
  const q = P.montarQuadro(5, 7, P.codificar(chave, 7, { devId: ID, dps: { 1: true } }));
  assert.equal(q.readUInt32BE(0), 0x000055aa);
  assert.equal(q.readUInt32BE(q.length - 4), 0x0000aa55);
  const { quadros, resto } = P.lerQuadros(Buffer.concat([Buffer.from([1, 2, 3]), q, q.subarray(0, 10)]), false);
  assert.equal(quadros.length, 1, 'acha o quadro mesmo com lixo antes e pedaço depois');
  assert.equal(resto.length, 10, 'o pedaço incompleto fica para a próxima leitura');
  assert.ok(quadros[0].crcOk);
  assert.equal(quadros[0].payload.subarray(0, 3).toString(), '3.3', 'CONTROL leva o cabeçalho de versão');
  assert.deepEqual(P.decodificar(chave, quadros[0].payload), { devId: ID, dps: { 1: true } });
  const consulta = P.codificar(chave, 10, { gwId: ID });
  assert.notEqual(consulta.subarray(0, 3).toString(), '3.3', 'DP_QUERY vai sem o cabeçalho');
  assert.throws(() => P.decodificar(Buffer.from('ponmlkjihgfedcba'), consulta), (e) => e.chave === true, 'chave errada é detectada');
  const estragado = Buffer.from(q); estragado[20] ^= 0xff;
  assert.equal(P.lerQuadros(estragado, false).quadros[0].crcOk, false, 'CRC errado é marcado');
  // valores reais do registro do notebook (DP 105 que o app mandou ao robô): cômodo 3 e cômodo 1, uma passada
  assert.equal(P.quadroComodos([3], 1), 'qgQ3AQEDPA==');
  assert.equal(P.quadroComodos([1], 1), 'qgQ3AQEBOg==');
  assert.deepEqual(P.lerQuadroComodos('qgQ3AQEHQA=='), { cmd: 0x37, passadas: 1, ids: [7] });
  // anúncio UDP 6667 (chave fixa MD5 de "yGAdlopoPVldABfn")
  const anuncio = P.montarQuadro(0, 19, P.cifrar(P.CHAVE_ANUNCIO, Buffer.from(JSON.stringify({ ip: '192.168.1.50', gwId: ID, version: '3.3' }))), 0);
  assert.deepEqual(P.lerAnuncio(anuncio), { ip: '192.168.1.50', gwId: ID, version: '3.3' });
});

test('aspirador: frases do dono viram plano na ordem certa, com passadas e troca de pano', () => {
  const comodos = () => COMODOS.map(([nome, id]) => ({ nome, id }));
  const p = interpretar('aspirador limpa a sala, o corredor e o quarto, passa 2 vezes no corredor, 3 vezes na sala, 1 vez no banheiro, troca de pano a cada 2 cômodos', { comodos });
  assert.deepEqual(p, { acao: 'plano', itens: [{ comodo: 'Sala', passadas: 3 }, { comodo: 'Corredor', passadas: 2 }, { comodo: 'Quarto', passadas: 1 }, { comodo: 'Banheiro', passadas: 1 }], opcoes: { panoACada: 2, terminarNaBase: true } });
  assert.deepEqual(interpretar('robô plano sala:3, corredor:2, banheiro:1 pano:2', { comodos }).itens.map((i) => [i.comodo, i.passadas]), [['Sala', 3], ['Corredor', 2], ['Banheiro', 1]]);
  const q = interpretar('aspirador plano lavanderia 2x, escritório pano de 2 em 2 água alta sucção forte sem base', { comodos });
  assert.deepEqual(q.itens, [{ comodo: 'Lavação', passadas: 2 }, { comodo: 'Escritório', passadas: 1 }]);
  assert.deepEqual(q.opcoes, { panoACada: 2, terminarNaBase: false, agua: 'alta', succao: 'alta' });
  assert.equal(interpretar('aspirador plano cozinha 2', { comodos }).acao, 'erro', 'cômodo que não existe não vira limpeza de outro');
  assert.equal(interpretar('aspirador limpar tudo').acao, 'iniciar');
  assert.equal(interpretar('aspirador volta pra base').acao, 'base');
  assert.equal(interpretar('aspirador para').acao, 'parar');
  assert.deepEqual(interpretar('aspirador água média'), { acao: 'ajustar', args: { agua: 'media' } });
  assert.equal(interpretar('aspirador').acao, 'estado');
  assert.equal(interpretar('já troquei', { esperandoPano: true }).acao, 'continuar');
  assert.equal(interpretar('já troquei', { esperandoPano: false }), null, '"já troquei" solto só vale com o plano esperando o pano');
  for (const t of ['status', 'robo status', 'saldo', 'para de mandar aviso', 'limpa o histórico']) assert.equal(interpretar(t, { comodos }), null, t);
  const { permitido } = require('./catalogo-comandos');
  for (const c of ['aspirador', 'aspirador plano sala 3, corredor 2 pano 2', 'aspirador base', 'aspirador parar', 'aspirador continuar', 'aspirador agua media', 'aspirador comodos'])
    assert.equal(permitido(c), 'livre', c);
  // a confirmação é só do dono: a IA não consegue mandar "confirmar aspirador" (nem pelo comando nem pelo catálogo)
  for (const c of ['confirmar aspirador AB12', 'aspirador confirmar AB12', 'robo aspirador confirma AB12']) assert.equal(permitido(c), null, c);
  assert.equal(interpretar('aspirador confirmar AB12').acao, 'confirmar-texto');
  assert.match(require('./catalogo-comandos').TEXTO, /VOCÊ SÓ PROPÕE/);
});

test('aspirador: estado e ajustes pelo robô falso; IP novo pelo anúncio UDP é gravado', async () => {
  const f = await roboFalso().iniciar();
  const portaUdp = await portaLivreUdp();
  const pasta = pastaRobo(f.porta, '127.0.0.2');   // IP antigo: ninguém atende lá
  const parar = anunciar(portaUdp, '127.0.0.1');
  try {
    const r = robo.criarRobo({ pasta, tempos: TEMPOS, portaAnuncio: portaUdp });
    const e = await r.estado();
    assert.equal(e.ok, true, e.texto);
    assert.equal(e.bateria, 100);
    assert.equal(e.estadoTexto, 'Carregado na base');
    assert.equal(e.ajustes.agua, 'media');
    assert.equal(JSON.parse(fs.readFileSync(path.join(pasta, 'robo.json'), 'utf8')).ip, '127.0.0.1', 'IP novo gravado');
    assert.equal((fs.statSync(path.join(pasta, 'robo.json')).mode & 0o777).toString(8), process.platform === 'win32' ? (fs.statSync(path.join(pasta, 'robo.json')).mode & 0o777).toString(8) : '600');
    const a = await r.acao('ajustar', { succao: 'alta', volume: 60, naoPerturbe: true });
    assert.equal(a.ok, true, a.texto);
    assert.equal(f.dps[14], 'strong'); assert.equal(f.dps[112], 60); assert.equal(f.dps[107], true);
    assert.equal((await r.acao('localizar')).ok, true); assert.equal(f.localizou, true);
    assert.deepEqual(r.comodos().map((c) => c.nome), COMODOS.map((c) => c[0]));
  } finally { parar(); await f.fechar(); }
});

test('aspirador: estado completo mesmo com atualização avulsa antes da resposta, e no tipo "device22"', async () => {
  for (const op of [{ avulso: true }, { device22: true }]) {
    const f = await roboFalso(op).iniciar();
    try {
      const e = await robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS }).estado();
      assert.equal(e.ok, true, JSON.stringify(op) + ' ' + e.texto);
      assert.equal(e.bateria, 100, JSON.stringify(op));
      assert.equal(e.estado, 'charge_done', JSON.stringify(op));
    } finally { await f.fechar(); }
  }
});

test('aspirador: robô ocupado (outra conexão aberta) responde claro e sem tentar em laço', async () => {
  const f = await roboFalso().iniciar();
  const portaUdp = await portaLivreUdp();
  const pasta = pastaRobo(f.porta);
  const parar = anunciar(portaUdp, '127.0.0.1');
  const app = net.connect(f.porta, '127.0.0.1');          // o "programa do notebook" segurando a conexão
  await new Promise((ok) => app.once('connect', ok));
  try {
    const r = robo.criarRobo({ pasta, tempos: TEMPOS, portaAnuncio: portaUdp });
    const antes = f.conexoes;
    const e = await r.estado();
    assert.equal(e.ok, false);
    assert.equal(e.motivo, 'ocupado');
    assert.match(e.texto, /notebook/);
    assert.ok(f.conexoes - antes <= 2, `tentou ${f.conexoes - antes} vezes`);
    const p = await r.plano([{ comodo: 'sala', passadas: 1 }]);
    assert.equal(p.ok, false, 'plano não começa com o robô ocupado');
    assert.equal(r.planoAtual(), null);
  } finally { app.destroy(); parar(); await f.fechar(); }
});

test('aspirador: plano cômodo a cômodo, com passadas, pausa da volta, troca de pano e volta à base', async () => {
  // volta à base demorada: dá tempo de pausar a volta entre as passadas; limpeza maior que a confirmação do início (com a máquina carregada 60 ms acabava antes dela e o cômodo era reenviado)
  const f = await roboFalso({ voltaMs: 800, limpezaMs: 400 }).iniciar();
  const avisos = [];
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS, avisar: async (t) => { avisos.push(t); } });
  try {
    const p = await r.plano([{ comodo: 'Sala', passadas: 2 }, { comodo: 'corredor', passadas: 1 }, { comodo: 'Quarto', passadas: 1 }], { panoACada: 2 });
    assert.equal(p.ok, true, p.texto);
    assert.match(p.texto, /1\) Sala ×2 → 2\) Corredor ×1 → 3\) Quarto ×1/);
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'esperando-pano', 8000), 'parou para a troca de pano: ' + JSON.stringify(r.planoAtual().mensagens.slice(-3)));
    assert.deepEqual(f.comodosLimpos, [1, 1, 7], 'sala duas vezes e corredor, antes da troca');
    assert.ok(f.recebidos.some((d) => d['101'] === false), 'pausou a volta à base entre as passadas');
    assert.ok(avisos.some((t) => /troque o pano/i.test(t)), 'avisou no WhatsApp para trocar o pano');
    await new Promise((ok) => setTimeout(ok, 100));
    assert.deepEqual(f.comodosLimpos, [1, 1, 7], 'espera o dono: não segue sozinho');
    assert.equal(r.continuar().ok, true);
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'concluido', 8000), JSON.stringify(r.planoAtual().mensagens.slice(-3)));
    assert.deepEqual(f.comodosLimpos, [1, 1, 7, 3]);
    assert.deepEqual(r.planoAtual().itens.map((i) => [i.comodo, i.feitas, i.situacao]), [['Sala', 2, 'concluido'], ['Corredor', 1, 'concluido'], ['Quarto', 1, 'concluido']]);
    assert.ok(avisos.some((t) => /Plano do aspirador concluído: 3 de 3/.test(t)));
    assert.ok(!JSON.stringify(avisos).includes(CHAVE), 'a chave nunca vai em aviso');
  } finally { await r.cancelar(); await f.fechar(); }
});

async function planoDuasPassadas(f, extra = {}) {
  const avisos = [];
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: { ...TEMPOS, ...extra }, avisar: async (t) => { avisos.push(t); } });
  const p = await r.plano([{ comodo: 'Sala', passadas: 2 }]);
  assert.equal(p.ok, true, p.texto);
  return { r, avisos };
}
const textos = (r) => r.planoAtual().mensagens.map((m) => m.texto);

test('aspirador: robô que demora para atender a pausa da volta (janela maior): a passada seguinte começa sem ir à base', async () => {
  const f = await roboFalso({ voltaMs: 2500, limpezaMs: 400 }).iniciar();
  f.atrasoPausa = 500;   // o robô só sai de to_charge 500 ms depois; a janela antiga (200) não bastava
  const { r } = await planoDuasPassadas(f, { pausaVolta: 1500 });
  try {
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'concluido', 8000), JSON.stringify(textos(r).slice(-4)));
    assert.deepEqual(f.comodosLimpos, [1, 1]);
    const m = textos(r);
    assert.equal(m.filter((t) => /pausando a volta à base/.test(t)).length, 1, 'uma mensagem por passada');
    assert.ok(!m.some((t) => /\(\d\/3\)|não atendeu/.test(t)), m.join(' | '));
    assert.ok(r.planoAtual().diagnostico.length >= 2, 'registro dos DPs no plano');
    assert.ok(r.planoAtual().diagnostico.every((x) => Object.keys(x.dps).every((k) => ['2', '3', '5', '101'].includes(k))));
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: pausa da volta com UMA escrita (101 false, o oposto do atual) e sem desfazer; a passada começa sem ir à base', async () => {
  const f = await roboFalso({ voltaMs: 2500, limpezaMs: 400 }).iniciar();
  const { r } = await planoDuasPassadas(f, { pausaVolta: 800 });
  try {
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'concluido', 8000), JSON.stringify(textos(r).slice(-4)));
    assert.deepEqual(f.comodosLimpos, [1, 1]);
    const seq = f.recebidos.filter((d) => '101' in d).map((d) => d['101']);
    assert.deepEqual(seq, [false], 'uma escrita só, false: ' + seq.join());
    assert.ok(!f.desfezPausa, 'não mandou o valor de volta');
    assert.ok(!textos(r).some((t) => /\(\d\/3\)|não atendeu|mando o robô à base/.test(t)), textos(r).join(' | '));
    assert.ok(r.planoAtual().diagnostico.some((x) => /101:false/.test(x.quando)), 'diagnóstico da escrita');
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: definir devolve paused na hora: considera pausado e a passada começa sem ir à base', async () => {
  const f = await roboFalso({ voltaMs: 2500, limpezaMs: 400 }).iniciar();   // sem atraso: o robô pausa já na escrita
  const { r } = await planoDuasPassadas(f, { pausaVolta: 800 });
  try {
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'concluido', 8000), JSON.stringify(textos(r).slice(-4)));
    assert.deepEqual(f.comodosLimpos, [1, 1]);
    assert.equal(f.recebidos.filter((d) => '101' in d).length, 1, 'não reenviou com o robô já pausado');
    assert.ok(f.recebidos.some((d) => d['2'] === false), 'encerrou a tarefa pausada antes de mandar o cômodo');
    assert.ok(r.planoAtual().diagnostico.some((x) => /antes do início/.test(x.quando) && x.dps['5'] === 'paused'), 'diagnóstico do início');
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: robô que ignora a pausa: 3 tentativas (uma escrita cada), espera a base e uma mensagem só', async () => {
  const f = await roboFalso({ voltaMs: 2500, limpezaMs: 400 }).iniciar();
  f.ignorarPausas = 1000;
  const { r } = await planoDuasPassadas(f, { pausaVolta: 100, esperaBase: 6000 });
  try {
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'concluido', 10000), JSON.stringify(textos(r).slice(-4)));
    assert.deepEqual(f.comodosLimpos, [1, 1]);
    const m = textos(r);
    assert.equal(m.filter((t) => /não atendeu a pausa; espero chegar à base/.test(t)).length, 1, m.join(' | '));
    assert.ok(!m.some((t) => /\(\d\/3\)/.test(t)));
    assert.equal(f.recebidos.filter((d) => d['101'] === false).length, 3, 'uma escrita por tentativa');
  } finally { await r.cancelar(); await f.fechar(); }
});

// ---------- cancelamento pedido pelo dono: o robô fica onde está, sem voltar à base ----------
test('aspirador: cancelar durante a limpeza (o robô vai voltar à base): a Ponte pausa a volta, a nota diz que parou onde estava e um plano novo começa dali', async () => {
  const f = await roboFalso({ voltaMs: 2500, limpezaMs: 5000, pararVaiParaBase: true }).iniciar();
  const avisos = [];
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: { ...TEMPOS, pausaVolta: 800 }, avisar: async (x) => { avisos.push(x); } });
  try {
    assert.equal((await r.plano([{ comodo: 'Sala' }])).ok, true);
    assert.ok(await esperarAte(() => avisos.some((x) => /▶️ Começou Sala/.test(x))), 'começou a limpar: ' + avisos.join(' | '));
    assert.equal((await r.cancelar()).ok, true);
    assert.equal(r.planoAtual().situacao, 'cancelado');
    assert.equal(f.dps[5], 'paused', 'o robô ficou pausado onde estava, não em to_charge');
    assert.deepEqual(f.recebidos.filter((d) => '101' in d).map((d) => d['101']), [false], 'uma escrita de pausa só');
    const nota = avisos.find((x) => /⏹️/.test(x));
    assert.ok(nota && /O robô parou onde estava \(não voltou à base\)\./.test(nota), avisos.join(' | '));
    assert.ok(!/voltando à base/.test(nota), nota);
    await new Promise((ok) => setTimeout(ok, 300));
    assert.equal(f.dps[5], 'paused', 'continua parado depois');
    // plano novo logo depois, com o robô pausado fora da base
    const novo = await r.plano([{ comodo: 'Quarto' }]);
    assert.equal(novo.ok, true, novo.texto);
    assert.ok(await esperarAte(() => f.comodosLimpos.includes(3)), 'o plano novo mandou o Quarto: ' + JSON.stringify(r.planoAtual().mensagens.slice(-3)));
    assert.deepEqual(f.comodosLimpos, [1, 3]);
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: cancelar com a pausa da volta não confirmada: a nota diz que o robô está voltando e não inventa sucesso', async () => {
  const f = await roboFalso({ voltaMs: 2500, limpezaMs: 5000, pararVaiParaBase: true }).iniciar();
  f.ignorarPausas = 1000;
  const avisos = [];
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: { ...TEMPOS, pausaVolta: 100 }, avisar: async (x) => { avisos.push(x); } });
  try {
    assert.equal((await r.plano([{ comodo: 'Sala' }])).ok, true);
    assert.ok(await esperarAte(() => avisos.some((x) => /▶️ Começou Sala/.test(x))), 'começou a limpar: ' + avisos.join(' | '));
    await r.cancelar();
    assert.equal(r.planoAtual().situacao, 'cancelado');
    // cancelar() só espera confirmaAcao*10 (2 s); com 3 tentativas de pausa a nota final chega depois
    assert.ok(await esperarAte(() => avisos.some((x) => /⏹️/.test(x))), 'a nota de cancelamento chegou: ' + avisos.join(' | '));
    const nota = avisos.find((x) => /⏹️/.test(x));
    assert.ok(nota && /O robô está voltando à base: não consegui segurar\./.test(nota), avisos.join(' | '));
    assert.ok(!/parou onde estava/.test(nota), nota);
    assert.equal(f.recebidos.filter((d) => d['101'] === false).length, 3, 'tentou 3 vezes, uma escrita cada');
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: interrupção que não foi pedida pelo dono (pausa por fora) e cancelar({parar:false}) seguem como antes: sem pausar a volta', async () => {
  const f = await roboFalso({ voltaMs: 2500, limpezaMs: 5000, pararVaiParaBase: true }).iniciar();
  const avisos = [];
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: { ...TEMPOS, pausaVolta: 800 }, avisar: async (x) => { avisos.push(x); } });
  try {
    assert.equal((await r.plano([{ comodo: 'Sala' }])).ok, true);
    assert.ok(await esperarAte(() => avisos.some((x) => /▶️ Começou Sala/.test(x))), 'começou a limpar: ' + avisos.join(' | '));
    f.mudar({ 5: 'paused' });   // alguém pausou o robô pelo app: o plano para sozinho
    assert.ok(await esperarAte(() => avisos.some((x) => /pausada por fora/.test(x))), avisos.join(' | '));
    assert.equal(r.planoAtual().situacao, 'interrompido');
    const nota = avisos.find((x) => /pausada por fora/.test(x));
    assert.ok(nota && /O robô parou\./.test(nota) && !/onde estava|não consegui segurar/.test(nota), avisos.join(' | '));
    assert.ok(!f.recebidos.some((d) => '101' in d), 'não mexeu no DP 101');
    assert.equal(f.dps[5], 'to_charge', 'o comportamento antigo: parar a tarefa manda à base');
  } finally { await r.cancelar(); await f.fechar(); }
  const g = await roboFalso({ voltaMs: 2500, limpezaMs: 5000, pararVaiParaBase: true }).iniciar();
  const avisos2 = [];
  const r2 = robo.criarRobo({ pasta: pastaRobo(g.porta), portaAnuncio: 1, tempos: { ...TEMPOS, pausaVolta: 800 }, avisar: async (x) => { avisos2.push(x); } });
  try {
    assert.equal((await r2.plano([{ comodo: 'Sala' }])).ok, true);
    assert.ok(await esperarAte(() => avisos2.some((x) => /▶️ Começou Sala/.test(x))), 'começou a limpar');
    await r2.cancelar({ parar: false, motivo: 'Plano cancelado: o robô foi mandado à base.' });
    assert.ok(!g.recebidos.some((d) => d['2'] === false || '101' in d), 'parar:false não escreve nada no robô');
  } finally { await g.fechar(); }
});

test('aspirador: plano novo aceita o robô pausado fora da base (sobra de um cancelamento) e começa o cômodo', async () => {
  const f = await roboFalso({ limpezaMs: 5000 }).iniciar();
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS });
  try {
    f.mudar({ 3: 'chargego', 5: 'paused', 2: true, 101: false });
    const p = await r.plano([{ comodo: 'Sala' }]);
    assert.equal(p.ok, true, p.texto);
    assert.ok(await esperarAte(() => f.comodosLimpos.includes(1)), JSON.stringify(r.planoAtual().mensagens.slice(-3)));
    assert.equal(f.dps[5], 'selectroom');
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: plano pelo WhatsApp vem com botões: deixar rodando, já troquei o pano e parar, só para aquele plano', async () => {
  // limpeza maior que a confirmação do início (com 60 ms o robô falso já voltava à base antes da confirmação e o cômodo era dado como não iniciado)
  const f = await roboFalso({ voltaMs: 800, limpezaMs: 400 }).iniciar();
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS });
  const d = depsTeste(r, { atrasoBotoes: 0 });
  try {
    assert.match(await comando('aspirador plano sala, corredor, quarto pano 2', d), /Confirme antes/);
    await _pendente(r).enviandoEnquete;
    assert.match(await tocar(OPCOES.SIM, d.enquetes[0].id, d), /Plano do aspirador começou/);
    assert.ok(await esperarAte(() => d.enquetes.some((e) => e.opcoes.includes(OPCOES.SEGUIR)), 3000), 'botões do plano');
    const doPlano = d.enquetes.find((e) => e.opcoes.includes(OPCOES.SEGUIR));
    assert.match(await tocar(OPCOES.SEGUIR, doPlano.id, d), /Sigo com o plano/);
    assert.match(await tocar(OPCOES.TROQUEI, doPlano.id, d) || 'nada', /nada/, 'opção que não é dessa enquete não faz nada');
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'esperando-pano', 8000), 'não chegou a esperando-pano: ' + JSON.stringify(r.planoAtual().mensagens.slice(-4)));
    assert.ok(await esperarAte(() => d.enquetes.some((e) => e.opcoes.includes(OPCOES.TROQUEI)), 3000), 'botão da troca de pano');
    const doPano = d.enquetes.find((e) => e.opcoes.includes(OPCOES.TROQUEI));
    assert.deepEqual(doPano.opcoes, [OPCOES.TROQUEI, OPCOES.PARAR]);
    assert.match(await tocar(OPCOES.TROQUEI, doPano.id, d), /🤖/);
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'concluido', 8000), JSON.stringify(r.planoAtual().mensagens.slice(-3)));
    assert.match(await tocar(OPCOES.PARAR, doPlano.id, d), /já terminou\. Nada foi feito/, 'botão de um plano que acabou não mexe no robô');
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: "para o robô" cancela o plano e para a limpeza; comando pelo texto', async () => {
  const f = await roboFalso({ limpezaMs: 5000 }).iniciar();
  const avisos = [];
  const pasta = pastaRobo(f.porta);
  const r = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS, avisar: async (t) => { avisos.push(t); } });
  try {
    assert.match(await comando('aspirador', { robo: r }), /Carregado na base · bateria 100%/);
    assert.equal(await comando('saldo', { robo: r }), null, 'o que não é do aspirador passa adiante');
    const d = depsTeste(r);
    const proposta = await comando('aspirador plano sala 3, quarto', d);
    assert.match(proposta, /Confirme antes/);
    await _pendente(r).enviandoEnquete;
    assert.match(await tocar(OPCOES.SIM, d.enquetes[0].id, d), /Plano do aspirador começou.*1\) Sala ×3 → 2\) Quarto ×1/);
    assert.ok(await esperarAte(() => f.dps[5] === 'selectroom'), 'começou a limpar');
    const segundo = await r.plano([{ comodo: 'Quarto' }]);
    assert.equal(segundo.ok, false, 'não começa dois planos');
    assert.match(await comando('aspirador', { robo: r }), /Plano em andamento: 0 de 2 cômodos · agora Sala/);
    assert.match(await comando('aspirador para', { robo: r }), /cancelado/);
    assert.equal(r.planoAtual().situacao, 'cancelado');
    assert.ok(f.recebidos.some((d) => d['2'] === false), 'mandou parar a limpeza');
    assert.equal(f.dps[5], 'standby');
    assert.ok(avisos.some((t) => /cancelado/i.test(t) && /O robô parou/.test(t)), avisos.join(' | '));
    assert.deepEqual(f.comodosLimpos, [1], 'não mandou outro cômodo depois de cancelar');
  } finally { await f.fechar(); }
});

test('aspirador: cômodo desconhecido, robô fora da base e bateria baixa não começam o plano', async () => {
  const f = await roboFalso().iniciar();
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS });
  try {
    assert.match((await r.plano([{ comodo: 'cozinha' }])).texto, /Não conheço o cômodo "cozinha"/);
    f.mudar({ 6: 10 });
    assert.match((await r.plano([{ comodo: 'sala' }])).texto, /Bateria em 10%/);
    f.mudar({ 6: 80, 5: 'smart' });
    assert.match((await r.plano([{ comodo: 'sala' }])).texto, /na base ou parado/);
    assert.deepEqual(f.comodosLimpos, []);
  } finally { await f.fechar(); }
});

// ---------- aba Aspirador do painel (rotas /api/aspirador) contra o robô FALSO ----------
const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
async function painelAspirador(aspirador) {
  const { once } = require('node:events');
  const { criarPainel, hashSenha } = require('./painel');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-asp-'));
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123')));
  const srv = criarPainel({ base, estado: {}, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0, aspirador }).iniciar();
  if (!srv.listening) await once(srv, 'listening');
  const url = 'http://127.0.0.1:' + srv.address().port;
  const r = await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste-123' }) });
  const cookie = String(r.headers.get('set-cookie')).split(';')[0];
  const { csrf } = await fetch(url + '/api/sessao', { headers: { cookie } }).then((x) => x.json());
  const ler = async (p) => { const x = await fetch(url + p, { headers: { cookie } }); return { status: x.status, corpo: await x.json(), bruto: x }; };
  const mandar = async (corpo, { semCsrf = false } = {}) => {
    const x = await fetch(url + '/api/aspirador', { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...(semCsrf ? {} : { 'x-csrf': csrf }) }, body: JSON.stringify(corpo) });
    return { status: x.status, corpo: await x.json() };
  };
  return { url, ler, mandar, fechar: () => { srv.close(); fs.rmSync(base, { recursive: true, force: true }); } };
}

test('aspirador no painel: estado, mapa, validação rigorosa, confirmação, ajustes e plano com troca de pano pelo robô falso', async () => {
  const f = await roboFalso().iniciar();
  const pasta = pastaRobo(f.porta);
  fs.writeFileSync(path.join(pasta, 'mapa.json'), JSON.stringify({ trocaPanoACada: 2, terminarNaBase: true, imagemPng: PNG_1X1,
    comodos: COMODOS.map(([nome, id]) => ({ nome, id, passadas: nome === 'Sala' ? 3 : 1, incluido: nome !== 'Fundos', limites: nome === 'Sala' ? '[0.1,0.2,0.5,0.6]' : nome === 'Quarto' ? '[0.9,0.1,0.2,0.3]' : null })) }));
  const r = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS });
  const p = await painelAspirador(r);
  try {
    assert.equal((await fetch(p.url + '/api/aspirador')).status, 401, 'sem sessão não entra');
    const g = await p.ler('/api/aspirador?mapa=1');
    assert.equal(g.status, 200);
    assert.equal(g.corpo.configurado, true);
    assert.deepEqual(g.corpo.comodos.map((c) => [c.nome, c.passadas, c.incluido]), COMODOS.map(([n]) => [n, n === 'Sala' ? 3 : 1, n !== 'Fundos']));
    assert.deepEqual(g.corpo.padroes, { panoACada: 2, terminarNaBase: true });
    assert.equal(g.corpo.mapa.imagem, 'data:image/png;base64,' + PNG_1X1);
    assert.deepEqual(g.corpo.mapa.comodos.find((c) => c.nome === 'Sala').limites, [0.1, 0.2, 0.5, 0.6]);
    assert.equal(g.corpo.mapa.comodos.find((c) => c.nome === 'Quarto').limites, null, 'retângulo invertido não vira planta inventada');
    assert.equal((await p.ler('/api/aspirador')).corpo.mapa, undefined, 'a planta só vem quando pedida');
    const e = await p.ler('/api/aspirador/estado');
    assert.equal(e.corpo.estado.ok, true, JSON.stringify(e.corpo));
    assert.equal(e.corpo.estado.bateria, 100);
    assert.equal(e.corpo.estado.estadoTexto, 'Carregado na base');
    assert.equal(e.corpo.estado.ajustes.agua, 'media');
    for (const x of [g, e]) { const t = JSON.stringify(x.corpo); assert.ok(!t.includes(CHAVE) && !t.includes(ID) && !t.includes('127.0.0.1') && !/"ip"/.test(t), 'sem chave, id ou IP: ' + t.slice(0, 200)); }

    // validação: só ações, cômodos e valores da lista; nada a mais no corpo
    assert.equal((await p.mandar({ acao: 'pausar' }, { semCsrf: true })).status, 403);
    const invalidos = [
      { acao: 'explodir' }, { acao: 'base', ip: '1.2.3.4', confirmado: true }, { acao: 'plano', itens: [{ comodo: 'Cozinha', passadas: 1 }], confirmado: true },
      { acao: 'plano', itens: [{ comodo: 'sala', passadas: 1 }], confirmado: true }, { acao: 'plano', itens: [{ comodo: 'Sala', passadas: 6 }], confirmado: true },
      { acao: 'plano', itens: [{ comodo: 'Sala', passadas: 0 }], confirmado: true }, { acao: 'plano', itens: [{ comodo: 'Sala', passadas: '2' }], confirmado: true },
      { acao: 'plano', itens: [{ comodo: 'Sala', passadas: 1 }, { comodo: 'Sala', passadas: 2 }], confirmado: true }, { acao: 'plano', itens: [], confirmado: true },
      { acao: 'plano', itens: [{ comodo: 'Sala', passadas: 1, id: 3 }], confirmado: true }, { acao: 'plano', itens: [{ comodo: 'Sala', passadas: 1 }], panoACada: 21, confirmado: true },
      { acao: 'plano', itens: [{ comodo: 'Sala', passadas: 1 }], succao: 'turbo', confirmado: true }, { acao: 'ajustar', volume: 101 }, { acao: 'ajustar', volume: 5.5 },
      { acao: 'ajustar', succao: 'turbo' }, { acao: 'ajustar', naoPerturbe: 'sim' }, { acao: 'ajustar' }, { acao: 'localizar', confirmado: 'sim' },
    ];
    for (const c of invalidos) assert.equal((await p.mandar(c)).status, 400, JSON.stringify(c));
    // o que mexe no robô só vai com a confirmação da tela
    for (const acao of ['localizar', 'base', 'iniciar', 'retomar']) {
      const x = await p.mandar({ acao });
      assert.equal(x.status, 400, acao); assert.equal(x.corpo.codigo, 'confirmar', acao);
    }
    assert.equal(f.localizou, undefined, 'sem confirmação nada chegou ao robô');
    assert.equal(f.recebidos.length, 0, 'nenhum comando foi mandado ao robô até aqui');
    const loc = await p.mandar({ acao: 'localizar', confirmado: true });
    assert.equal(loc.status, 200, JSON.stringify(loc.corpo)); assert.equal(f.localizou, true);
    const aj = await p.mandar({ acao: 'ajustar', succao: 'alta', volume: 40, panoY: false });
    assert.equal(aj.status, 200, JSON.stringify(aj.corpo));
    assert.equal(f.dps[14], 'strong'); assert.equal(f.dps[112], 40); assert.equal(f.dps[113], false);
    assert.equal(aj.corpo.estado.ajustes.succao, 'alta', 'a resposta traz o estado confirmado pelo robô');
    assert.doesNotMatch(aj.corpo.texto, /\*/, 'sem marcação do WhatsApp no painel');
    const pausar = await p.mandar({ acao: 'pausar' });
    assert.equal(pausar.status, 409, 'nada para pausar: o robô respondeu, não é erro do painel');
    assert.match(pausar.corpo.erro, /Nada para pausar/);

    // plano: na ordem da tela, troca de pano a cada cômodo e "Já troquei" pelo painel
    const pl = await p.mandar({ acao: 'plano', itens: [{ comodo: 'Corredor', passadas: 1 }, { comodo: 'Sala', passadas: 1 }], panoACada: 1, terminarNaBase: true, confirmado: true });
    assert.equal(pl.status, 200, JSON.stringify(pl.corpo));
    assert.match(pl.corpo.texto, /1\) Corredor ×1 → 2\) Sala ×1/);
    assert.equal((await p.mandar({ acao: 'plano', itens: [{ comodo: 'Quarto', passadas: 1 }], confirmado: true })).status, 409, 'não começa dois planos');
    assert.ok(await esperarAte(async () => (await p.ler('/api/aspirador')).corpo.plano.situacao === 'esperando-pano', 8000), 'esperou a troca do pano');
    const vista = (await p.ler('/api/aspirador')).corpo.plano;
    assert.deepEqual(vista.itens.map((i) => [i.comodo, i.situacao]), [['Corredor', 'concluido'], ['Sala', 'aguardando']]);
    assert.ok(vista.mensagens.length && vista.mensagens.every((m) => !m.texto.includes('*')));
    assert.deepEqual(f.comodosLimpos, [7], 'espera o dono antes do próximo cômodo');
    assert.equal((await p.mandar({ acao: 'continuar' })).status, 200);
    assert.ok(await esperarAte(async () => (await p.ler('/api/aspirador')).corpo.plano.situacao === 'concluido', 8000));
    assert.deepEqual(f.comodosLimpos, [7, 1]);
    assert.equal((await p.mandar({ acao: 'continuar' })).status, 409, 'sem plano esperando, "Já troquei" não faz nada');
  } finally { await r.cancelar(); p.fechar(); await f.fechar(); }
});

test('aspirador no painel: robô ocupado pelo programa do notebook responde "ocupado" sem laço; uma ação de cada vez', async () => {
  const f = await roboFalso().iniciar();
  const portaUdp = await portaLivreUdp();
  const parar = anunciar(portaUdp, '127.0.0.1');
  const app = net.connect(f.porta, '127.0.0.1');          // o "programa do notebook" segurando a conexão
  await new Promise((ok) => app.once('connect', ok));
  const p = await painelAspirador(robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: portaUdp, tempos: TEMPOS }));
  try {
    const antes = f.conexoes;
    const e = await p.ler('/api/aspirador/estado');
    assert.equal(e.corpo.estado.ok, false);
    assert.equal(e.corpo.estado.motivo, 'ocupado');
    assert.match(e.corpo.estado.texto, /notebook/);
    assert.ok(f.conexoes - antes <= 2, `tentou ${f.conexoes - antes} vezes`);
    const b = await p.mandar({ acao: 'base', confirmado: true });
    assert.equal(b.status, 409);
    assert.equal(b.corpo.motivo, 'ocupado');
    assert.equal((await p.ler('/api/aspirador')).corpo.estado.motivo, 'ocupado', 'a tela continua mostrando "ocupado"');
    assert.ok(f.conexoes - antes <= 4, `tentou ${f.conexoes - antes} vezes`);
  } finally { app.destroy(); parar(); p.fechar(); await f.fechar(); }

  // uma ação de cada vez pelo painel (a segunda não entra na fila nem é repetida)
  let soltar;
  const lento = { configurado: () => true, comodos: () => [], mapa: () => null, planoAtual: () => null, estado: async () => ({ ok: false, motivo: 'offline', texto: 'x' }),
    acao: (nome) => new Promise((ok) => { soltar = () => ok({ ok: true, texto: nome + ' feito' }); }), continuar: () => ({ ok: false, texto: 'Não há plano.' }), cancelar: async () => ({ ok: false, texto: 'Não há plano.' }) };
  const q = await painelAspirador(lento);
  try {
    const primeira = q.mandar({ acao: 'pausar' });
    await esperarAte(() => !!soltar);
    const segunda = await q.mandar({ acao: 'parar' });
    assert.equal(segunda.status, 409); assert.equal(segunda.corpo.motivo, 'painel');
    soltar();
    assert.equal((await primeira).status, 200);
    assert.equal((await q.mandar({ acao: 'plano', itens: [{ comodo: 'Sala', passadas: 1 }], confirmado: true })).status, 400, 'sem mapa, nenhum cômodo vale');
  } finally { q.fechar(); }
});

test('aspirador no painel: a aba existe no menu, nas telas e não lê o robô em laço', () => {
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /\['aspirador', '🧹', 'Aspirador'\]/);
  assert.ok(require('./painel-web-destinos').includes('aspirador'));
  assert.match(app, /aspirador: abaAspirador/);
  assert.equal((app.match(/api\('\/api\/aspirador\/estado'/g) || []).length, 1, 'uma só leitura do robô, a do botão/abertura da aba');
  assert.match(app, /Vai mover o robô\. Confirmar\?/);
  const css = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.css'), 'utf8');
  assert.match(css, /\.aspirador-grade/);
  assert.match(css, /repeat\(6, minmax\(0, 1fr\)\)/);
});

// ------------------------------------------------------------------ confirmação, avisos, reinício e riscos (15/12)
test('aspirador: plano só anda depois do "Sim, executar"; avisos de começo, cômodo, fim com resumo', async () => {
  const f = await roboFalso().iniciar();
  const avisosRobo = [];
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS, avisar: async (t) => { avisosRobo.push(t); } });
  const d = depsTeste(r);
  try {
    const t = await comando('aspirador plano sala 2, corredor pano 1 água média', d);
    assert.match(t, /Confirme antes de eu mexer no robô/);
    assert.match(t, /1\) Sala — 2 passadas/); assert.match(t, /2\) Corredor — 1 passada/);
    assert.match(t, /Troca de pano: a cada 1 cômodo/);
    assert.match(t, /Água: o robô usa a gravada em cada cômodo/); assert.match(t, /nível de água pedido \(média\) não vale/);
    assert.match(t, /Bateria agora: 100%/);
    await _pendente(r).enviandoEnquete;
    assert.equal(d.enquetes.length, 1);
    assert.deepEqual(d.enquetes[0].opcoes, [OPCOES.SIM, OPCOES.NAO]);
    assert.ok(!f.recebidos.length, 'nada foi mandado ao robô antes da confirmação');
    assert.equal(r.planoAtual(), null);
    assert.equal(await tocar(OPCOES.SIM, 'outra-enquete', d), null, 'enquete de outro assunto passa adiante');
    const ok = await tocar(OPCOES.SIM, d.enquetes[0].id, d);
    assert.match(ok, /Confirmado .*Plano do aspirador começou/);
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'esperando-pano', 8000));
    assert.ok(avisosRobo.some((x) => /▶️ Começou Sala: cômodo 1 de 2, 2 passadas/.test(x)), avisosRobo.join(' | '));
    assert.ok(avisosRobo.some((x) => /✅ Sala pronto/.test(x)));
    assert.ok(avisosRobo.some((x) => /Estou esperando você: troque o pano/.test(x)));
    r.continuar();
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'concluido', 8000));
    const fim = avisosRobo.find((x) => /🏁 Plano do aspirador concluído/.test(x));
    assert.match(fim, /2 de 2 cômodos \(Sala ×2 ✅, Corredor ×1 ✅\) em \d+ min · bateria \d+%/);
    assert.equal(new Set(avisosRobo).size, avisosRobo.length, 'nenhum aviso repetido');
    assert.match(await tocar(OPCOES.SIM, d.enquetes[0].id, d), /já foi respondida.*Nada foi feito/, 'tocar de novo não repete o plano');
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: "Não", confirmação vencida e código digitado; Claude não confirma', async () => {
  const f = await roboFalso().iniciar();
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS });
  let relogio = Date.now();
  const d = depsTeste(r, { agora: () => relogio, prazo: 60000 });
  try {
    await comando('aspirador base', d); await _pendente(r).enviandoEnquete;
    assert.match(await tocar(OPCOES.NAO, d.enquetes[0].id, d), /não mexi no robô/);
    assert.equal(_pendente(r), null);
    // vencida: o tique avisa e o toque depois não executa
    await comando('aspirador limpar tudo', d); await _pendente(r).enviandoEnquete;
    relogio += 61000;
    await tique(d);
    assert.ok(d.avisos.some((x) => /venceu sem confirmação\. Nada foi feito/.test(x)), d.avisos.join(' | '));
    assert.match(await tocar(OPCOES.SIM, d.enquetes[1].id, d), /venceu\. Nada foi feito/);
    // o Claude só chega ao comando(): "aspirador confirmar" não executa
    const p = await comando('aspirador localizar', d); await _pendente(r).enviandoEnquete;
    const codigo = /código (\w{4})/.exec(p)[1];
    assert.match(await comando('aspirador confirmar ' + codigo, d), /Nada foi executado/);
    assert.equal(f.localizou, undefined);
    assert.match(await confirmacaoDigitada('confirmar aspirador ZZZZ', d), /não confere/);
    assert.match(await confirmacaoDigitada('confirmar aspirador ' + codigo.toLowerCase(), d), /Confirmado/);
    assert.equal(f.localizou, true, 'digitado pelo dono com o código certo executa');
    assert.ok(!f.recebidos.some((x) => x['3'] === 'chargego' || x['3'] === 'smart'), 'base e limpar tudo não foram executados');
    // pausar e parar são imediatos; volume também (não mexe no robô)
    assert.doesNotMatch(await comando('aspirador volume 40', d), /Confirme/);
    assert.equal(f.dps[112], 40);
  } finally { await f.fechar(); }
});

test('aspirador: robô ocupado na confirmação não perde o pedido; plano duplo é recusado', async () => {
  const f = await roboFalso({ limpezaMs: 4000 }).iniciar();
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS });
  const d = depsTeste(r);
  const app = net.connect(f.porta, '127.0.0.1'); // o programa do notebook segurando a conexão
  await new Promise((ok) => app.once('connect', ok));
  try {
    const t = await comando('aspirador plano sala', d); await _pendente(r).enviandoEnquete;
    assert.match(t, /Não consegui ler o robô agora: .*notebook/);
    const conexoes = f.conexoes;
    const ocupado = await tocar(OPCOES.SIM, d.enquetes[0].id, d);
    assert.match(ocupado, /Nada foi executado: .*notebook[\s\S]*continua valendo/);
    assert.ok(f.conexoes - conexoes <= 3, 'não tentou em laço');
    assert.ok(_pendente(r), 'o pedido continua guardado');
    app.destroy(); await new Promise((ok) => setTimeout(ok, 50));
    assert.match(await tocar(OPCOES.SIM, d.enquetes[0].id, d), /Plano do aspirador começou/);
    assert.match(await comando('aspirador plano quarto', d), /Já há um plano do aspirador em andamento/);
    const [a, b] = await Promise.all([r.plano([{ comodo: 'Quarto' }]), r.plano([{ comodo: 'Quarto' }])]);
    assert.ok(!a.ok && !b.ok, 'com um plano andando, nenhum outro começa');
    assert.match(await comando('aspirador parar', d), /cancelado/);
    // dois pedidos simultâneos de plano: só um começa
    await esperarAte(() => ['standby', 'charging', 'charge_done'].includes(f.dps[5]));
    const [x, y] = await Promise.all([r.plano([{ comodo: 'Quarto' }]), r.plano([{ comodo: 'Sala' }])]);
    assert.equal([x, y].filter((z) => z.ok).length, 1, JSON.stringify([x.texto, y.texto]));
  } finally { app.destroy(); await r.cancelar(); await f.fechar(); }
});

test('aspirador: falha do robô vira aviso em português e o plano para', async () => {
  const f = await roboFalso({ limpezaMs: 3000 }).iniciar();
  const avisosRobo = [];
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS, avisar: async (t) => { avisosRobo.push(t); } });
  try {
    assert.equal((await r.plano([{ comodo: 'Sala' }, { comodo: 'Quarto' }])).ok, true);
    assert.ok(await esperarAte(() => avisosRobo.some((x) => /▶️ Começou Sala/.test(x)), 5000), avisosRobo.join(' | '));
    f.mudar({ 5: 'fault', 18: 4, 2: false });
    assert.ok(await esperarAte(() => avisosRobo.some((x) => /^🤖 ⚠️ O robô informou uma falha/.test(x)), 5000), avisosRobo.join(' | '));
    assert.equal(r.planoAtual().situacao, 'interrompido');
    const fim = avisosRobo.find((x) => /⚠️ O robô informou uma falha em Sala: escova central travada/.test(x));
    assert.ok(fim, avisosRobo.join(' | '));
    assert.match(fim, /faltaram: Sala ×1, Quarto ×1/);
    assert.deepEqual(f.comodosLimpos, [1], 'não seguiu para o próximo cômodo');
    assert.match(robo.textoFalha(1 << 22), /código 4194304 \(desconhecido/);
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: depois da falha, o dono retoma o plano do ponto em que parou (painel), mesmo com a ponte reiniciada', async () => {
  const f = await roboFalso({ limpezaMs: 250 }).iniciar(), pasta = pastaRobo(f.porta);
  const r1 = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS });
  let p = null, r2 = null;
  try {
    assert.equal(r1.planoParado(), null);
    assert.equal((await r1.retomarPlano()).motivo, 'sem-plano');
    // o defeito acontece no segundo cômodo, com uma passada já feita
    let falhou = false;
    r1.aoMudar((x) => { const it = x && x.itens[1]; if (!falhou && it.situacao === 'limpando' && it.feitas === 1 && f.dps[5] !== 'fault') { falhou = true; } });
    assert.equal((await r1.plano([{ comodo: 'Quarto' }, { comodo: 'Sala', passadas: 3 }, { comodo: 'Lavação', passadas: 2 }], { terminarNaBase: true })).ok, true);
    assert.ok(await esperarAte(() => falhou), 'chegou à segunda passada da Sala');
    assert.ok(await esperarAte(() => { if (r1.planoAtual().situacao === 'interrompido') return !!r1.planoAtual().fim; f.falhar(); return false; }), 'a falha interrompe o plano');
    const feitas = r1.planoAtual().itens[1].feitas;
    assert.ok(feitas >= 1);
    // a ponte reinicia: o plano parado continua disponível e não anda sozinho
    r2 = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS });
    assert.equal(r2.planoSalvo(), null, 'plano interrompido não volta sozinho');
    p = await painelAspirador(r2);
    const falta = [{ comodo: 'Sala', passadas: Math.max(1, 3 - feitas) }, { comodo: 'Lavação', passadas: 2 }];
    const g = (await p.ler('/api/aspirador')).corpo.plano;
    assert.deepEqual([g.situacao, g.faltam], ['interrompido', falta]);
    assert.equal((await p.mandar({ acao: 'retomarPlano' })).status, 400, 'mexe o robô: precisa confirmar na tela');
    f.falhar(); f.falhaPresa = true; // o defeito continua: o aviso não sai
    const recusado = await p.mandar({ acao: 'retomarPlano', confirmado: true });
    assert.equal(recusado.status, 409); assert.match(recusado.corpo.erro, /falha/);
    assert.deepEqual(recusado.corpo.plano.faltam, falta, 'com o robô ainda em falha, o plano continua disponível');
    assert.equal((await p.mandar({ acao: 'limparFalha' })).status, 409);
    f.falhaPresa = false; // resolvido no robô, mas ele ainda mostra a falha: retomar apaga o aviso e segue
    assert.equal(f.dps[5], 'fault');
    const antes = f.comodosLimpos.length, ok = await p.mandar({ acao: 'retomarPlano', confirmado: true });
    assert.equal(ok.status, 200, JSON.stringify(ok.corpo)); assert.match(ok.corpo.texto, /retomado de onde parou/);
    assert.deepEqual(ok.corpo.plano.faltam, [], 'andando, não oferece retomar');
    assert.ok(await esperarAte(() => r2.planoAtual().situacao === 'concluido', 8000), JSON.stringify(r2.planoAtual()));
    assert.deepEqual(f.comodosLimpos.slice(antes), [...Array(falta[0].passadas).fill(1), 0, 0], 'não repete o Quarto nem as passadas prontas');
    assert.equal(r2.planoParado(), null);
  } finally { if (p) p.fechar(); await r1.cancelar(); if (r2) await r2.cancelar(); await f.fechar(); }
});

test('aspirador: "Já está pronto" tira o cômodo do plano parado e, com o plano andando, para o da vez e segue', async () => {
  const f = await roboFalso({ limpezaMs: 3000 }).iniciar(), pasta = pastaRobo(f.porta);
  const r1 = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS });
  let p = null, r2 = null;
  try {
    assert.equal((await r1.plano([{ comodo: 'Sala', passadas: 3 }, { comodo: 'Quarto' }, { comodo: 'Lavação' }])).ok, true);
    assert.ok(await esperarAte(() => f.comodosLimpos.length === 1));
    assert.ok(await esperarAte(() => { if (r1.planoAtual().situacao === 'interrompido') return !!r1.planoAtual().fim; f.falhar(); return false; }));
    r2 = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS }); // também depois de a ponte reiniciar
    p = await painelAspirador(r2);
    const pronto = (indice, comodo, confirmado = true) => p.mandar({ acao: 'comodoPronto', indice, comodo, confirmado });
    assert.equal((await pronto(0, 'Sala', false)).status, 400, 'pede confirmação');
    assert.equal((await pronto('0', 'Sala')).status, 400);
    assert.equal((await pronto(0, 'Quarto')).status, 409, 'índice e nome têm de bater');
    const ok = await pronto(0, 'Sala');
    assert.equal(ok.status, 200, JSON.stringify(ok.corpo));
    assert.deepEqual(ok.corpo.plano.faltam, [{ comodo: 'Quarto', passadas: 1 }, { comodo: 'Lavação', passadas: 1 }]);
    assert.deepEqual(f.comodosLimpos, [1], 'parado: marcar não mexe no robô');
    assert.equal((await p.mandar({ acao: 'retomarPlano', confirmado: true })).status, 200);
    assert.ok(await esperarAte(() => f.comodosLimpos.length === 2 && f.dps[5] === 'selectroom'));
    assert.equal((await pronto(0, 'Quarto')).status, 200);
    assert.ok(await esperarAte(() => r2.planoAtual().situacao === 'concluido', 9000), JSON.stringify(r2.planoAtual()));
    assert.deepEqual(f.comodosLimpos, [1, 3, 0], 'não repete a Sala nem o Quarto');
    assert.deepEqual(r2.planoAtual().itens.map((i) => i.situacao), ['concluido', 'concluido']);
    // o último cômodo marcado como pronto encerra o plano; um que está na fila sai sem parar o da vez
    assert.equal((await r2.plano([{ comodo: 'Sala' }, { comodo: 'Quarto' }])).ok, true);
    assert.ok(await esperarAte(() => f.comodosLimpos.length === 4 && f.dps[5] === 'selectroom'));
    assert.equal((await pronto(1, 'Quarto')).status, 200);
    assert.equal(f.dps[5], 'selectroom', 'o da vez segue');
    assert.equal((await pronto(0, 'Sala')).status, 200);
    assert.ok(await esperarAte(() => r2.planoAtual().situacao === 'concluido', 9000), JSON.stringify(r2.planoAtual()));
    assert.deepEqual(f.comodosLimpos, [1, 3, 0, 1]);
  } finally { if (p) p.fechar(); await r1.cancelar(); if (r2) await r2.cancelar(); await f.fechar(); }
});

test('aspirador: "aspirador retomar" no WhatsApp segue o plano parado, com confirmação; em falha o pedido continua valendo', async () => {
  const f = await roboFalso({ limpezaMs: 300 }).iniciar();
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS }), d = depsTeste(r);
  r.definirAvisos(d.avisar);
  try {
    assert.equal((await r.plano([{ comodo: 'Sala' }, { comodo: 'Quarto' }])).ok, true);
    assert.ok(await esperarAte(() => f.comodosLimpos.length === 1));
    assert.ok(await esperarAte(() => { if (r.planoAtual().situacao === 'interrompido') return !!r.planoAtual().fim; f.falhar(); return false; }));
    assert.ok(await esperarAte(() => d.avisos.some((x) => /aspirador retomar/.test(x))), 'o aviso da falha ensina a retomar');
    const t = await comando('aspirador retomar', d);
    assert.match(t, /Retomar o plano do ponto em que parou/); assert.match(t, /1\) Sala — 1 passada[\s\S]*2\) Quarto/); assert.match(t, /ainda acusa falha/);
    const cod = _pendente(r).codigo; f.falhaPresa = true;
    assert.match(await confirmacaoDigitada('confirmar aspirador ' + cod, d), /Nada foi executado[\s\S]*continua valendo/);
    f.falhaPresa = false;
    assert.match(await comando('aspirador limpar falha', d), /Robô sem falha/); assert.equal(f.dps[5], 'standby'); f.falhar();
    assert.match(await confirmacaoDigitada('confirmar aspirador ' + cod, d), /✅ Confirmado/);
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'concluido', 8000));
    assert.deepEqual(f.comodosLimpos, [1, 1, 3]);
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: a ponte reinicia no meio do plano: continua sozinho na hora, com uma mensagem só', async () => {
  const f = await roboFalso({ limpezaMs: 400 }).iniciar();
  const pasta = pastaRobo(f.porta);
  const r1 = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS });
  try {
    assert.equal((await r1.plano([{ comodo: 'Sala' }, { comodo: 'Quarto', passadas: 2 }])).ok, true);
    assert.ok(await esperarAte(() => r1.planoAtual().itens[0].situacao === 'concluido' && r1.planoAtual().itens[1].situacao === 'limpando', 8000));
    const gravado = fs.readFileSync(path.join(pasta, 'plano.json'), 'utf8');
    assert.equal(JSON.parse(gravado).plano.situacao, 'rodando');
    assert.ok(!gravado.includes(CHAVE), 'o plano gravado não tem a chave');
    await r1.cancelar({ parar: false }); // a "ponte velha" some sem mexer no robô
    fs.writeFileSync(path.join(pasta, 'plano.json'), gravado); // como estava quando caiu
    await esperarAte(() => ['charging', 'charge_done'].includes(f.dps[5]));
    const limposAntes = f.comodosLimpos.length, recebidosAntes = f.recebidos.length;
    const r2 = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS }); // a ponte subiu de novo
    assert.deepEqual(r2.restantes(r2.planoSalvo()), [{ comodo: 'Quarto', passadas: 2 }]);
    const d = depsTeste(r2);
    await tique(d);
    assert.equal(d.avisos.length, 1, 'uma mensagem só por reinício');
    assert.match(d.avisos[0], /A ponte reiniciou no meio do plano do aspirador\. Retomei o plano do aspirador que a ponte interrompeu.*1\) Quarto ×2/);
    assert.match(d.avisos[0], /Já feitos antes: Sala\./);
    assert.ok(await esperarAte(() => f.recebidos.length > recebidosAntes, 5000), 'mandou o cômodo ao robô sem esperar toque');
    await tique(d);
    assert.equal(d.avisos.length, 1, 'não retoma duas vezes');
    assert.ok(await esperarAte(() => r2.planoAtual() && r2.planoAtual().situacao === 'concluido', 8000));
    assert.deepEqual(f.comodosLimpos.slice(limposAntes), [3, 3]);
    assert.equal(r2.planoSalvo(), null);
  } finally { await r1.cancelar(); await f.fechar(); }
});

test('aspirador: reinício com o robô no meio do cômodo: a passada dele conta, o plano pausa a volta e segue sem ir à base', async () => {
  const f = await roboFalso({ limpezaMs: 300 }).iniciar();
  const pasta = pastaRobo(f.porta);
  fs.writeFileSync(path.join(pasta, 'plano.json'), JSON.stringify({ versao: 1, plano: { id: 1, situacao: 'rodando', atual: 0, inicio: new Date().toISOString(), opcoes: { panoACada: 0, terminarNaBase: true },
    itens: [{ comodo: 'Sala', id: 1, passadas: 2, feitas: 0, situacao: 'limpando' }, { comodo: 'Quarto', id: 3, passadas: 1, feitas: 0, situacao: 'aguardando' }], mensagens: [] } }));
  f.mudar({ 3: 'selectroom', 5: 'selectroom', 2: true });
  const r = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS });
  const d = depsTeste(r);
  const fimDaPassada = setTimeout(() => f.mudar({ 3: 'chargego', 5: 'to_charge', 2: false }), 300); // o robô termina sozinho a passada da ponte velha
  try {
    await tique(d);
    assert.equal(d.avisos.length, 1, 'uma mensagem só');
    assert.match(d.avisos[0], /A ponte reiniciou no meio do plano do aspirador\. Retomei.*1\) Sala ×1 → 2\) Quarto ×1/, 'a passada que o robô estava fazendo conta como feita');
    assert.ok(await esperarAte(() => r.planoAtual() && r.planoAtual().situacao === 'concluido', 8000), JSON.stringify(r.planoAtual()));
    assert.ok(f.recebidos.some((x) => x['101'] === true), 'pausou a volta à base em vez de esperar o robô chegar');
    assert.deepEqual(f.comodosLimpos, [1, 3]);
  } finally { clearTimeout(fimDaPassada); await r.cancelar(); await f.fechar(); }
});

test('aspirador: reinício com o robô carregando na base: continua esperando os 60% em vez de sair com 33%', async () => {
  const f = await roboFalso({ limpezaMs: 100 }).iniciar();
  const pasta = pastaRobo(f.porta);
  fs.writeFileSync(path.join(pasta, 'plano.json'), JSON.stringify({ versao: 1, plano: { id: 1, situacao: 'rodando', atual: 0, inicio: new Date().toISOString(), opcoes: { panoACada: 0, terminarNaBase: true },
    itens: [{ comodo: 'Sala', id: 1, passadas: 1, feitas: 0, situacao: 'aguardando' }], mensagens: [] } }));
  f.mudar({ 3: 'chargego', 5: 'charging', 2: false, 6: 33 });
  const r = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS });
  const d = depsTeste(r);
  try {
    await tique(d);
    const espera = () => (r.planoAtual()?.mensagens || []).some((m) => /bateria em 33%; espero carregar até 60%/.test(m.texto || m));
    assert.ok(await esperarAte(espera, 5000), JSON.stringify(r.planoAtual()));
    f.mudar({ 6: 45 });
    await new Promise((ok) => setTimeout(ok, 300));
    assert.deepEqual(f.comodosLimpos, [], 'com 45% ainda espera');
    f.mudar({ 6: 61 });
    assert.ok(await esperarAte(() => r.planoAtual() && r.planoAtual().situacao === 'concluido', 8000), JSON.stringify(r.planoAtual()));
    assert.deepEqual(f.comodosLimpos, [1]);
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: bateria acaba no meio do cômodo: com 60% na base a Ponte refaz a passada, uma vez só, sem esperar encher', async () => {
  const f = await roboFalso({ limpezaMs: 100 }).iniciar();
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS });
  const tem = (re) => (r.planoAtual()?.mensagens || []).filter((m) => re.test(m.texto || m)).length;
  try {
    f.mudar({ 6: 90 });
    const inicio = await r.plano([{ comodo: 'Sala', passadas: 1 }], { terminarNaBase: true });
    assert.ok(inicio.ok, JSON.stringify(inicio));
    assert.ok(await esperarAte(() => f.comodosLimpos.length === 1, 5000));
    f.mudar({ 6: 20 });
    assert.ok(await esperarAte(() => tem(/bateria baixa \(20%\).*Com 60% ele volta/) === 1, 5000), JSON.stringify(r.planoAtual()));
    f.mudar({ 6: 59 });
    await new Promise((ok) => setTimeout(ok, 400));
    assert.deepEqual(f.comodosLimpos, [1], 'com 59% ainda carrega');
    f.mudar({ 6: 60 });
    assert.ok(await esperarAte(() => f.comodosLimpos.length === 2, 5000), JSON.stringify(r.planoAtual()));
    assert.ok(await esperarAte(() => r.planoAtual().situacao === 'concluido', 8000), JSON.stringify(r.planoAtual()));
    assert.deepEqual(f.comodosLimpos, [1, 1]);
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: reinício com o robô pausado entre passadas: manda a próxima passada na hora', async () => {
  const f = await roboFalso({ limpezaMs: 100 }).iniciar();
  const pasta = pastaRobo(f.porta);
  fs.writeFileSync(path.join(pasta, 'plano.json'), JSON.stringify({ versao: 1, plano: { id: 1, situacao: 'rodando', atual: 0, inicio: new Date().toISOString(), opcoes: { panoACada: 0, terminarNaBase: true },
    itens: [{ comodo: 'Sala', id: 1, passadas: 3, feitas: 1, situacao: 'limpando' }], mensagens: [] } }));
  f.mudar({ 3: 'chargego', 5: 'standby', 2: false }); // a ponte velha tinha acabado de pausar a volta à base
  const r = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS });
  const d = depsTeste(r);
  try {
    await tique(d);
    assert.match(d.avisos[0], /Retomei.*1\) Sala ×2/);
    assert.ok(await esperarAte(() => r.planoAtual() && r.planoAtual().situacao === 'concluido', 8000));
    assert.deepEqual(f.comodosLimpos, [1, 1]);
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: depois do reinício, o botão "Parar o plano" cancela o plano retomado e para o robô', async () => {
  const f = await roboFalso({ limpezaMs: 5000 }).iniciar();
  const pasta = pastaRobo(f.porta);
  fs.writeFileSync(path.join(pasta, 'plano.json'), JSON.stringify({ versao: 1, plano: { id: 1, situacao: 'rodando', atual: 0, inicio: new Date().toISOString(), opcoes: { panoACada: 0, terminarNaBase: true },
    itens: [{ comodo: 'Sala', id: 1, passadas: 2, feitas: 0, situacao: 'limpando' }], mensagens: [] } }));
  f.mudar({ 3: 'selectroom', 5: 'selectroom', 2: true });
  const r = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS });
  const d = depsTeste(r, { atrasoBotoes: 0 });
  try {
    await tique(d);
    assert.match(d.avisos[0], /Retomei o plano do aspirador.*Para cancelar, toque \*Parar o plano\*/);
    assert.ok(await esperarAte(() => d.enquetes.some((e) => e.opcoes.includes(OPCOES.PARAR)), 3000), 'veio com o botão de parar');
    const botoes = d.enquetes.find((e) => e.opcoes.includes(OPCOES.PARAR));
    assert.deepEqual(botoes.opcoes, [OPCOES.PARAR, OPCOES.SEGUIR]);
    const resposta = await tocar(OPCOES.PARAR, botoes.id, d);
    assert.match(resposta, /cancel/i, resposta);
    assert.ok(await esperarAte(() => f.recebidos.some((x) => x['2'] === false), 5000), 'mandou parar');
    assert.ok(await esperarAte(() => r.planoAtual() && !['rodando', 'esperando-pano'].includes(r.planoAtual().situacao), 5000), JSON.stringify(r.planoAtual()));
    assert.equal(r.planoSalvo(), null);
  } finally { await r.cancelar(); await f.fechar(); }
});

test('aspirador: robo.json com BOM funciona; com defeito, nenhuma mensagem, log ou erro mostra a chave', async () => {
  const f = await roboFalso().iniciar();
  try {
    const pasta = pastaRobo(f.porta); // já grava com BOM
    assert.equal((await robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS }).estado()).ok, true, 'BOM no começo do arquivo não atrapalha');
    const logs = [];
    fs.writeFileSync(path.join(pasta, 'robo.json'), '﻿{"ip":"127.0.0.1","porta":' + f.porta + ',"id":"' + ID + '","chave":"' + CHAVE + '",,}');
    const r = robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS, log: (t) => logs.push(t) });
    const e = await r.estado();
    assert.equal(e.ok, false); assert.equal(e.motivo, 'config-invalida');
    const resposta = await comando('aspirador', depsTeste(r));
    assert.match(resposta, /com defeito/);
    const tudo = JSON.stringify([e, resposta, logs, r.problemaConfig()]);
    assert.ok(!tudo.includes(CHAVE), 'a chave não aparece: ' + tudo);
    // chave curta demais: também "com defeito", sem repetir o conteúdo
    fs.writeFileSync(path.join(pasta, 'robo.json'), JSON.stringify({ ip: '127.0.0.1', id: ID, chave: 'curta' }));
    assert.ok(!JSON.stringify(await r.estado()).includes('curta'));
    // redigir: tira a chave conhecida e campos "chave"/"key" de qualquer texto
    await robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS }).estado(); // aprende a chave
    assert.ok(!robo.redigir(`erro: ${CHAVE}`).includes(CHAVE));
    assert.ok(!robo.redigir('{"local_key":"zzzz1234"}').includes('zzzz1234'));
    assert.ok(!robo.redigir('chave=qwerty987').includes('qwerty987'));
  } finally { await f.fechar(); }
});

test('aspirador: "limpar tudo" confirmado é acompanhado até o fim e avisa', async () => {
  const f = await roboFalso({ limpezaMs: 1500, voltaMs: 100 }).iniciar();
  const avisosRobo = [];
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: TEMPOS, avisar: async (t) => { avisosRobo.push(t); } });
  const d = depsTeste(r);
  try {
    assert.match(await comando('aspirador limpar tudo', d), /Limpar a casa toda/);
    await _pendente(r).enviandoEnquete;
    assert.match(await tocar(OPCOES.SIM, d.enquetes[0].id, d), /Limpeza geral iniciada/);
    assert.ok(await esperarAte(() => avisosRobo.some((x) => /🏁 A limpeza geral terminou/.test(x)), 5000), avisosRobo.join(' | '));
    assert.equal(r.acompanhando(), false);
  } finally { r.pararAcompanhamento(); await f.fechar(); }
});

test('aspirador: robô some no meio do cômodo: um aviso só, e o plano para depois do limite', async () => {
  const f = await roboFalso({ limpezaMs: 25000 }).iniciar();
  const avisosRobo = [];
  const r = robo.criarRobo({ pasta: pastaRobo(f.porta), portaAnuncio: 1, tempos: { ...TEMPOS, limiteComodo: 30000 }, avisar: async (t) => { avisosRobo.push(t); } });
  try {
    assert.equal((await r.plano([{ comodo: 'Sala' }])).ok, true);
    assert.ok(await esperarAte(() => f.dps[5] === 'selectroom'));
    // notebook pega o robô. O robô falso só atende uma conexão por vez e derruba a que chega com outra aberta (a do próprio plano, entre leituras):
    // 'connect' sozinho não prova que o notebook ficou com o robô, então repete até a conexão sobreviver
    let app = null;
    while (!app) {
      const c = net.connect(f.porta, '127.0.0.1'); c.on('error', () => {});
      await new Promise((ok) => c.once('connect', ok));
      const caiu = await Promise.race([new Promise((ok) => c.once('close', () => ok(true))), new Promise((ok) => setTimeout(() => ok(false), 100))]);
      if (!caiu) app = c;
    }
    try {
      assert.ok(await esperarAte(() => avisosRobo.some((x) => /Perdi a conexão/.test(x)), 8000), JSON.stringify(r.planoAtual().mensagens.slice(-3)) + ' conexões=' + f.conexoes);
    } finally { app.destroy(); }
    assert.equal(avisosRobo.filter((x) => /sem resposta do robô/.test(x)).length, 1, avisosRobo.join(' | '));
    assert.ok(avisosRobo.some((x) => /Perdi a conexão com o robô durante Sala \(robô ocupado/.test(x)), avisosRobo.join(' | '));
  } finally { await r.cancelar(); await f.fechar(); }
});

// ---------- barreiras pela rede local (sessão longa) ----------
const B = require('./robo-barreiras');
const GEO_FALSA = { origin_x: 2370, origin_y: 1150, offset_x: 11, offset_y: 25 };
const TEMPOS_BARR = { ...TEMPOS, batida: 60, passoLongo: 5, barreiras: { entreComandos: 15, antesDoSync: 15, entreSync: 10, relato: 600 } };
function roboComBarreiras(f, barreiras = { 0x11: Buffer.from([0]), 0x14: Buffer.from([0]) }) {
  f.barreiras = barreiras;
  const pasta = pastaRobo(f.porta);
  fs.writeFileSync(path.join(pasta, 'mapa.json'), JSON.stringify({ comodos: COMODOS.map(([nome, id]) => ({ nome, id, passadas: 1 })), geometria: GEO_FALSA, imagemPng: PNG_1X1, paredes: [], areas: [], dispositivo: ID }));
  // a planta do teste tem 1x1: troca o tamanho no cabeçalho do PNG
  const m = JSON.parse(fs.readFileSync(path.join(pasta, 'mapa.json'))), png = Buffer.from(m.imagemPng, 'base64'); png.writeUInt32BE(381, 16); png.writeUInt32BE(145, 20);
  fs.writeFileSync(path.join(pasta, 'mapa.json'), JSON.stringify({ ...m, imagemPng: png.toString('base64') }));
  return { pasta, r: robo.criarRobo({ pasta, portaAnuncio: 1, tempos: TEMPOS_BARR }) };
}
const P1 = [[0.2, 0.5], [0.3, 0.5]], P2 = [[0.5, 0.2], [0.5, 0.6]], Z1 = [[0.1, 0.1], [0.2, 0.1], [0.2, 0.3], [0.1, 0.3]];

test('barreiras na rede local: 2 paredes e 1 zona confirmadas pelo robô falso, em uma conexão só e com batimento', async () => {
  const f = await roboFalso().iniciar(), { r, pasta } = roboComBarreiras(f), b = r.barreiras();
  try {
    assert.equal(b.enviar({ paredes: [P1, P2], zonas: [Z1], versao: b.situacao().versao }).ok, true);
    const u = await b._trabalho(), s = b.situacao();
    assert.equal(u.situacao, 'confirmado', u.texto); assert.equal(f.conexoes, 1); assert.equal(f.barreiras[0x11][0], 2); assert.equal(f.barreiras[0x14][0], 1);
    assert.deepEqual([s.paredes.length, s.zonas.length], [2, 1]); assert.ok(s.confirmadoEm);
    const arq = path.join(pasta, 'barreiras.json'); assert.equal(fs.statSync(arq).mode & 0o777, 0o600); assert.doesNotMatch(fs.readFileSync(arq, 'utf8'), new RegExp(CHAVE + '|' + ID));
    // outro processo (ponte reiniciada) vê o que o robô confirmou
    assert.equal(robo.criarRobo({ pasta, portaAnuncio: 1 }).barreiras().situacao().versao, s.versao);
  } finally { await f.fechar(); }
});
test('barreiras na rede local: enquanto espera o relato, ler e parar são atendidos na hora, e plano novo é recusado', async () => {
  const f = await roboFalso().iniciar(), { r } = roboComBarreiras(f), b = r.barreiras();
  f.semRelato = true;
  try {
    b.ler();
    await esperarAte(() => f.recebidos.some((x) => x[105] === B.SINCRONIZAR));
    assert.equal((await r.estado()).ok, true); assert.equal((await r.acao('parar')).ok, true);
    assert.ok(b.situacao().andamento, 'atendeu sem esperar a leitura terminar'); assert.equal(f.conexoes, 1);
    for (const x of [await r.plano([{ comodo: 'sala' }]), await r.acao('iniciar'), await r.acao('base')]) { assert.equal(x.ok, false); assert.equal(x.motivo, 'barreiras'); }
    assert.equal((await b._trabalho()).situacao, 'sem-leitura'); assert.equal(f.comandosBarreira, undefined, 'ler não limpa nem cria');
    assert.equal((await r.estado()).ok, true, 'depois volta à conexão curta'); assert.equal(f.conexoes, 2);
  } finally { await f.fechar(); }
});
test('barreiras na rede local: robô limpando recusa; queda no meio avisa que pode ter ficado sem barreiras; nada é repetido', async () => {
  const f = await roboFalso().iniciar(), { r } = roboComBarreiras(f), b = r.barreiras();
  try {
    f.mudar({ 5: 'selectroom' });
    b.ler(); assert.equal((await b._trabalho()).situacao, 'recusado');
    f.mudar({ 5: 'charging' });
    b.enviar({ paredes: [P1], zonas: [], versao: b.situacao().versao });
    await esperarAte(() => f.comandosBarreira >= 1);
    for (const s of f.abertas) s.destroy();
    assert.equal((await b._trabalho()).situacao, 'interrompido');
    const n = f.recebidos.length; await new Promise((ok) => setTimeout(ok, 100)); assert.equal(f.recebidos.length, n);
    assert.equal((await r.plano([{ comodo: 'sala' }])).ok, true, 'a reserva foi solta'); await r.cancelar();
  } finally { await f.fechar(); }
});
