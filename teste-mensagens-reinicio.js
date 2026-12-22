'use strict';
// Nenhuma mensagem do dono ao número de avisos some calada quando a ponte reinicia (mensagens-dono.js + avisos.js).
// Motor falso (soquete do Baileys de mentira): nunca o WhatsApp real. Esperas por condição, não por tempo fixo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const motores = require('./avisos-baileys');
const { criarRegistroMensagens } = require('./mensagens-dono');
const { criarAvisos } = require('./avisos');

const agoraS = () => Math.floor(Date.now() / 1000);
const MIN = 60;
const pastaTmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'msg-reinicio-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
async function ate(cond, motivo = 'condição', limiteMs = 8000) {
  const ini = Date.now();
  while (!cond()) {
    if (Date.now() - ini > limiteMs) assert.fail('não aconteceu: ' + motivo);
    await new Promise((r) => setTimeout(r, 5));
  }
}
const poucos = () => new Promise((r) => setTimeout(r, 40)); // só para provar que algo NÃO acontece depois de a condição contrária já valer

function msg(id, texto, { jid = '200@s.whatsapp.net', ts = agoraS(), grupo = null } = {}) {
  return { key: { remoteJid: grupo || jid, id, fromMe: false, ...(grupo ? { participant: jid } : {}) }, message: { conversation: texto }, messageTimestamp: ts };
}

/** Sobe um número de avisos com soquete falso. `aoReceber` é o que a ponte faria com a mensagem do dono. */
async function montar(t, base, { aoReceber, destino = () => '200@c.us', aoDireto = null, aoGrupo = null } = {}) {
  const envios = [];
  const s = {
    ev: new EventEmitter(), user: { id: '100:2@s.whatsapp.net' }, end() {},
    presenceSubscribe: async () => {}, sendPresenceUpdate: async () => {}, readMessages: async () => {},
    sendMessage: async (jid, corpo) => { envios.push({ jid, corpo }); return { key: { id: 'ENV' + envios.length } }; },
  };
  const B = {
    default: () => s, useMultiFileAuthState: async () => ({ state: {}, saveCreds() {} }),
    fetchLatestBaileysVersion: async () => ({}), Browsers: { macOS: () => [] }, DisconnectReason: { loggedOut: 401 },
  };
  const original = motores.criarMotorBaileys;
  motores.criarMotorBaileys = (op) => original({ ...op, carregarBaileys: async () => B });
  t.after(() => { motores.criarMotorBaileys = original; });
  t.mock.method(Math, 'random', () => 0);
  const avisos = criarAvisos({
    base, estado: { avisos: { ativo: true } }, salvarEstado() {}, log() {}, destino,
    fallback: async () => 'grupo', aoReceber, aoDireto, aoGrupo,
  });
  motores.criarMotorBaileys = original;
  await ate(() => s.ev.listenerCount('messages.upsert') > 0, 'motor ligado');
  const abrir = async () => { s.ev.emit('connection.update', { connection: 'open' }); await ate(() => avisos.pronto(), 'número de avisos pronto'); };
  const chegou = (m, type = 'notify') => s.ev.emit('messages.upsert', { messages: [m], type });
  const textos = () => envios.map((e) => e.corpo && e.corpo.text).filter(Boolean);
  return { avisos, s, envios, abrir, chegou, textos };
}
const lerRegistro = (base) => JSON.parse(fs.readFileSync(path.join(base, 'mensagens-dono.json'), 'utf8'));

test('reinício: SIGTERM com tratamento lento espera, termina, grava e não aceita mensagem nova', async (t) => {
  const base = pastaTmp(t);
  const chamadas = [];
  let soltar; const portao = new Promise((r) => { soltar = r; });
  const x = await montar(t, base, { aoReceber: async (m) => { chamadas.push(m.body); if (m.body === 'lento') await portao; return true; } });
  await x.abrir();
  x.chegou(msg('M1', 'lento'));
  await ate(() => chamadas.length === 1, 'tratamento começou');
  assert.equal(lerRegistro(base).itens.M1.situacao, 'em tratamento');

  let saiu = false;
  const desligando = x.avisos.aguardarMensagens(5000).then((n) => { saiu = true; return n; });
  x.chegou(msg('M2', 'chegou desligando'));
  await ate(() => (lerRegistro(base).itens.M2 || {}).situacao === 'recebida', 'mensagem nova guardada sem tratar');
  await poucos();
  assert.equal(saiu, false, 'ainda esperando a mensagem em tratamento');
  assert.deepEqual(chamadas, ['lento'], 'nenhuma mensagem nova foi aceita');

  soltar();
  assert.equal(await desligando, 0, 'nada ficou sem terminar');
  const reg = lerRegistro(base);
  assert.equal(reg.itens.M1.situacao, 'terminada');
  assert.equal(reg.itens.M1.texto, undefined, 'o texto some quando termina');
  assert.equal(reg.itens.M2.texto, 'chegou desligando', 'a que ficou para depois guarda o texto');
  assert.ok(reg.vivoEm > 0, 'último momento de pé gravado');
  assert.equal(fs.statSync(path.join(base, 'mensagens-dono.json')).mode & 0o777, 0o600);

  // próxima partida: a que chegou desligando é tratada, uma vez
  const y = await montar(t, base, { aoReceber: async (m) => { chamadas.push('2:' + m.body); return true; } });
  await y.abrir();
  await ate(() => chamadas.includes('2:chegou desligando'), 'tratada na partida');
  await ate(() => lerRegistro(base).itens.M2.situacao === 'terminada', 'registrada como terminada');
  await y.avisos.retomarMensagens();
  assert.equal(chamadas.filter((c) => c === '2:chegou desligando').length, 1);
});

test('reinício: sem nada em tratamento o desligamento é imediato', async (t) => {
  const base = pastaTmp(t);
  const x = await montar(t, base, { aoReceber: async () => true });
  await x.abrir();
  const ini = Date.now();
  assert.equal(await x.avisos.aguardarMensagens(25000), 0);
  assert.ok(Date.now() - ini < 1000);
});

test('reinício: tratamento que passa do prazo vira aviso na partida, sem reexecutar', async (t) => {
  const base = pastaTmp(t);
  let soltar; const portao = new Promise((r) => { soltar = r; });
  const antes = [];
  const x = await montar(t, base, { aoReceber: async (m) => { antes.push(m.body); await portao; return true; } });
  await x.abrir();
  x.chegou(msg('G1', 'Gastei 50 reais no posto'));
  await ate(() => antes.length === 1, 'tratamento começou');
  assert.equal(await x.avisos.aguardarMensagens(30), 1, 'estourou o prazo com uma mensagem em tratamento');
  const reg = lerRegistro(base);
  assert.equal(reg.itens.G1.situacao, 'em tratamento');
  assert.equal(reg.itens.G1.texto, 'Gastei 50 reais no posto');

  // nova partida (processo novo): não reexecuta; avisa uma vez
  const depois = [];
  const y = await montar(t, base, { aoReceber: async (m) => { depois.push(m.body); return true; } });
  await y.abrir();
  await ate(() => y.textos().length === 1, 'aviso ao dono');
  assert.equal(y.textos()[0], 'Reiniciei enquanto lia sua mensagem "Gastei 50 reais no posto". Confira se foi feita; se não, mande de novo.');
  assert.equal(y.envios[0].jid, '200@s.whatsapp.net');
  await ate(() => lerRegistro(base).itens.G1.situacao === 'terminada', 'aviso registrado');
  assert.equal(lerRegistro(base).itens.G1.interrompida, true);
  await y.avisos.retomarMensagens();
  await poucos();
  assert.equal(y.textos().length, 1, 'avisa uma vez só');
  assert.deepEqual(depois, [], 'não reexecutou a mensagem');

  // e a mesma mensagem entregue de novo pelo WhatsApp também não roda
  y.chegou(msg('G1', 'Gastei 50 reais no posto'));
  await poucos();
  assert.deepEqual(depois, []);
  soltar();
});

test('reinício: mensagem recebida e não iniciada é tratada uma vez na partida', async (t) => {
  const base = pastaTmp(t);
  const reg = criarRegistroMensagens({ base });
  assert.equal(reg.registrar('R1', { texto: 'comprei pão 8,50', tipo: 'chat', dono: '200@c.us' }), true);
  const chamadas = [];
  const x = await montar(t, base, { aoReceber: async (m) => { chamadas.push([m.id._serialized, m.body, m.type]); return true; } });
  await x.abrir();
  await ate(() => chamadas.length === 1, 'tratada');
  await ate(() => lerRegistro(base).itens.R1.situacao === 'terminada', 'terminada');
  await x.avisos.retomarMensagens();
  x.chegou(msg('R1', 'comprei pão 8,50'));
  await poucos();
  assert.deepEqual(chamadas, [['R1', 'comprei pão 8,50', 'chat']]);
  assert.equal(lerRegistro(base).itens.R1.texto, undefined);
});

test('reinício: mensagem de outro dono ou de foto não refeita é só avisada, nunca reexecutada', async (t) => {
  const base = pastaTmp(t);
  const reg = criarRegistroMensagens({ base });
  reg.registrar('O1', { texto: 'de outro dono', tipo: 'chat', dono: '999@c.us' });
  reg.registrar('F1', { texto: '', tipo: 'image', dono: '200@c.us' });
  const chamadas = [];
  const x = await montar(t, base, { aoReceber: async (m) => { chamadas.push(m.body); return true; } });
  await x.abrir();
  await ate(() => x.textos().length === 1, 'aviso da foto');
  assert.match(x.textos()[0], /^Reiniciei enquanto lia sua mensagem "\(foto\)"\./);
  await ate(() => lerRegistro(base).itens.F1.situacao === 'terminada' && lerRegistro(base).itens.O1.situacao === 'terminada', 'ambas fechadas');
  assert.deepEqual(chamadas, []);
});

test('reinício: "append" do dono, recente e novo, é tratado uma vez; antigo, de terceiro e de grupo são ignorados', async (t) => {
  const base = pastaTmp(t);
  // a ponte esteve de pé até 5 h atrás (batimento gravado)
  const velho = criarRegistroMensagens({ base, agora: () => Date.now() - 5 * 3600000 });
  velho.batida();
  const chamadas = [], diretas = [], grupos = [];
  const x = await montar(t, base, {
    aoReceber: async (m) => { chamadas.push(m.body); return true; },
    aoDireto: async (m) => { diretas.push(m.body); },
    aoGrupo: async (m) => { grupos.push(m.body); },
  });
  await x.abrir();
  x.chegou(msg('A1', 'recente do dono', { ts: agoraS() - 30 * MIN }), 'append');
  x.chegou(msg('A2', 'com mais de 2 h', { ts: agoraS() - 3 * 3600 }), 'append');
  x.chegou(msg('A3', 'de antes da ponte cair', { ts: agoraS() - 6 * 3600 }), 'append');
  x.chegou(msg('A4', 'de terceiro', { jid: '300@s.whatsapp.net', ts: agoraS() - 10 * MIN }), 'append');
  x.chegou(msg('A5', 'de grupo', { jid: '200@s.whatsapp.net', grupo: '123@g.us', ts: agoraS() - 10 * MIN }), 'append');
  x.chegou(msg('A6', 'recente sem hora', { ts: NaN }), 'append');
  await ate(() => chamadas.length === 1, 'a recente foi tratada');
  await poucos();
  assert.deepEqual(chamadas, ['recente do dono']);
  assert.deepEqual(diretas, [], 'o que chegou offline de terceiros não vira oferta');
  assert.deepEqual(grupos, [], 'grupo offline continua ignorado');

  // a mesma entregue de novo (como append ou como notify) conta uma só
  x.chegou(msg('A1', 'recente do dono', { ts: agoraS() - 30 * MIN }), 'append');
  x.chegou(msg('A1', 'recente do dono'), 'notify');
  await poucos();
  assert.deepEqual(chamadas, ['recente do dono']);
});

test('reinício: primeira partida com este código (sem registro) não reprocessa histórico', async (t) => {
  const base = pastaTmp(t);
  const chamadas = [];
  const x = await montar(t, base, { aoReceber: async (m) => { chamadas.push(m.body); return true; } });
  await x.abrir();
  x.chegou(msg('P1', 'recente, mas sem registro anterior', { ts: agoraS() - 5 * MIN }), 'append');
  await poucos();
  assert.deepEqual(chamadas, []);
  // mensagem ao vivo continua funcionando
  x.chegou(msg('P2', 'ao vivo'));
  await ate(() => chamadas.length === 1, 'ao vivo tratada');
  assert.deepEqual(chamadas, ['ao vivo']);
});

test('reinício: a mesma mensagem entregue duas vezes ao vivo conta uma; terceiros seguem como antes', async (t) => {
  const base = pastaTmp(t);
  const chamadas = [], diretas = [];
  const x = await montar(t, base, { aoReceber: async (m) => { chamadas.push(m.body); return true; }, aoDireto: async (m) => { diretas.push(m.body); } });
  await x.abrir();
  x.chegou(msg('D1', 'uma só vez'));
  x.chegou(msg('D1', 'uma só vez'));
  x.chegou(msg('T1', 'oferta do mercado', { jid: '300@s.whatsapp.net' }));
  await ate(() => chamadas.length === 1 && diretas.length === 1, 'dono e terceiro tratados');
  await poucos();
  assert.deepEqual(chamadas, ['uma só vez']);
  assert.deepEqual(diretas, ['oferta do mercado']);
  assert.equal(Object.keys(lerRegistro(base).itens).length, 1, 'terceiros não entram no registro');
});

test('reinício: o registro tem limite de quantidade e de dias e guarda o texto só até terminar', (t) => {
  const base = pastaTmp(t);
  let agora = Date.UTC(2026, 11, 1);
  const reg = criarRegistroMensagens({ base, agora: () => agora, maxItens: 3, maxDias: 7 });
  for (let i = 1; i <= 5; i++) { reg.registrar('I' + i, { texto: 'texto ' + i }); reg.iniciar('I' + i); reg.terminar('I' + i); agora += 1000; }
  const itens = lerRegistro(base).itens;
  assert.deepEqual(Object.keys(itens).sort(), ['I3', 'I4', 'I5'], 'só as 3 mais novas');
  assert.ok(Object.values(itens).every((i) => i.texto === undefined));
  reg.registrar('ABERTA', { texto: 'em andamento' });
  agora += 10 * 86400000;
  reg.registrar('NOVA', {});
  const depois = lerRegistro(base).itens;
  assert.equal(depois.I3, undefined, 'passou de 7 dias');
  assert.equal(depois.ABERTA.texto, 'em andamento', 'o que não terminou não é podado');
  const lido = criarRegistroMensagens({ base, agora: () => agora });
  assert.equal(lido.existe('NOVA'), true);
  assert.equal(fs.readdirSync(base).filter((f) => f.endsWith('.tmp')).length, 0);
});

test('reinício: SIGTERM/SIGINT da ponte esperam as mensagens antes de salvar o estado e sair', () => {
  // ponte.js é um script de partida (não dá para importar): confere a ordem no código.
  const fonte = fs.readFileSync(path.join(__dirname, 'ponte.js'), 'utf8');
  const corpo = fonte.slice(fonte.indexOf('async function encerrar('), fonte.indexOf("process.on('unhandledRejection'"));
  assert.ok(corpo.indexOf('avisos?.aguardarMensagens(PRAZO_MENSAGENS_MS)') > 0, 'espera as mensagens do dono');
  assert.ok(corpo.indexOf('aguardarMensagens') < corpo.indexOf('salvarEstado(true)'), 'espera antes de salvar');
  assert.ok(corpo.indexOf('salvarEstado(true)') < corpo.indexOf('wa.destroy()') && corpo.indexOf('wa.destroy()') < corpo.indexOf('process.exit'));
  assert.match(corpo, /process\.on\('SIGTERM', \(\) => encerrar\(0\)\)/);
  assert.match(corpo, /process\.on\('SIGINT'.*encerrar\(0\)/);
  const prazo = Number(/const PRAZO_MENSAGENS_MS = (\d+)/.exec(fonte)[1]);
  assert.ok(prazo > 0 && prazo < 40000, 's20/aplicar.js espera 40 s pelo /parar antes de mandar SIGTERM; o prazo fica abaixo');
  // a cópia que o publicador testa não leva o .gitignore: lá não há git para proteger
  const ignorados = path.join(__dirname, '.gitignore');
  if (fs.existsSync(ignorados)) assert.ok(fs.readFileSync(ignorados, 'utf8').split('\n').includes('mensagens-dono.json'), 'registro fora do git');
});
