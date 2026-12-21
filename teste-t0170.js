'use strict';
// T-0170: no número de avisos TUDO passa pelo Claude: foto, documento, vídeo, figurinha, localização e toques nos menus.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const AL = require('./anexo-livre');
const LEITURA = 'RESUMO: Cupom fiscal do Mercado Fort, total R$ 52,30.\nCONTEÚDO:\nArroz 5kg R$ 25,90\nTOTAL: R$ 52,30';

function criar(extra = {}) {
  const { criarAgente } = require('./agente');
  const logs = [];
  const agente = criarAgente({ cfg: { claudeCaminho: process.execPath, contatos: [] }, estado: {}, salvarEstado() {}, log: (x) => logs.push(x), avisarSlack: async () => {}, ...extra });
  return { agente, logs };
}
function responderFalso(ditas) {
  const r = async (t) => { ditas.push(String(t)); return true; };
  r.origemPesquisa = 'avisos:t0170'; r.autorizado = () => true; r.arquivo = async () => true;
  return r;
}
function fotoFalsa({ body = '', type = 'image', mimetype = 'image/jpeg', data = Buffer.from('foto-falsa').toString('base64'), filename = null } = {}) {
  const chamadas = { baixou: 0 };
  return { chamadas, msg: { id: { _serialized: 'MSG' + Math.random() }, type, body, _data: {}, async downloadMedia() { chamadas.baixou++; return { mimetype, data, filename }; } } };
}
// IA falsa: leitura do arquivo (formato RESUMO/CONTEÚDO) e decisão (JSON) separadas pelo sistema
function iaFalsa(decidir, pedidos = []) {
  return async (p) => {
    pedidos.push(p);
    if (/RESUMO:/.test(p.sistema) && /CONTE[UÚ]DO/.test(p.sistema)) return LEITURA;
    return decidir(p);
  };
}

test('T-0170 anexo-livre: legenda antiga vira função de reserva; tipos e localização descritos', () => {
  assert.deepEqual(AL.usoDaLegenda('nota mercado fort', 'image'), { uso: 'nota', texto: 'mercado fort' });
  assert.deepEqual(AL.usoDaLegenda('Comi no almoço', 'image'), { uso: 'refeicao', texto: 'no almoço' });
  assert.deepEqual(AL.usoDaLegenda('produto', 'image'), { uso: 'produto', texto: '' });
  assert.equal(AL.usoDaLegenda('acha na amazon', 'image').uso, 'amazon');
  assert.deepEqual(AL.usoDaLegenda('guardar contrato aluguel', 'document'), { uso: 'guardar', texto: 'contrato aluguel' });
  assert.equal(AL.usoDaLegenda('investigar isso', 'document').uso, 'investigar');
  assert.equal(AL.usoDaLegenda('o que é isso?', 'image'), null);
  assert.equal(AL.usoDaLegenda('comi', 'document'), null, 'comi só vale para foto');
  const loc = AL.pedidoSemArquivo({ type: 'location', body: 'quanto tempo daqui?', location: { latitude: -27.1, longitude: -48.6, name: 'Praia', address: 'Rua A' } });
  assert.match(loc, /localização: Praia — Rua A/); assert.match(loc, /-27\.100000, -48\.600000/); assert.match(loc, /quanto tempo daqui\?/);
  assert.match(AL.pedidoSemArquivo({ type: 'poll_creation', body: '' }), /não consegue abrir/);
  assert.equal(AL.nomeDoTipo('sticker'), 'figurinha');
  assert.deepEqual(AL.decisaoDoToque('{"acao":"executar"}'), { acao: 'executar' });
  assert.deepEqual(AL.decisaoDoToque('ok {"acoes":[{"acao":"responder","texto":"Oi"}]}'), { acao: 'responder', texto: 'Oi' });
  assert.equal(AL.decisaoDoToque('{"acao":"comprar"}'), null, 'ação inventada não vale');
  assert.equal(AL.decisaoDoToque('lixo'), null);
});

test('T-0170 foto sem legenda: o Claude lê o cupom e registra a nota pela função do robô', async () => {
  const { definirRemoto } = require('./rascunho');
  const { agente } = criar();
  const ditas = [], pedidos = [], usos = [];
  const { msg, chamadas } = fotoFalsa();
  definirRemoto(iaFalsa(() => JSON.stringify({ acoes: [{ acao: 'anexo', uso: 'nota', texto: '' }] }), pedidos));
  try {
    await agente.receberAnexoLivre(msg, responderFalso(ditas), async (uso, texto, m, autorizado) => {
      usos.push(uso);
      const media = await m.downloadMedia();
      assert.equal(media.data, Buffer.from('foto-falsa').toString('base64'), 'a função recebe o mesmo arquivo');
      assert.equal(m.type, 'image'); assert.equal(autorizado(), true);
      return '🧾 Nota registrada: R$ 52,30.';
    });
  } finally { definirRemoto(null); }
  assert.deepEqual(usos, ['nota']);
  assert.ok(ditas.includes('🧾 Nota registrada: R$ 52,30.'), ditas.join(' | '));
  assert.equal(chamadas.baixou, 1, 'baixa uma vez só');
  const decisao = pedidos.find((p) => /ARQUIVO JUNTO/.test(p.sistema));
  assert.ok(decisao, 'o Claude decide com as instruções do arquivo');
  assert.match(decisao.entrada, /Cupom fiscal do Mercado Fort/);
  assert.match(decisao.entrada, /sem legenda/);
  assert.match(decisao.sistema, /"uso":"<nota\|produto\|amazon\|refeicao\|ler>"/, 'só oferece o que existe (sem cofre nem pesquisa neste teste)');
});

test('T-0170 foto com pergunta: o Claude só responde (nenhuma função chamada)', async () => {
  const { definirRemoto } = require('./rascunho');
  const { agente } = criar();
  const ditas = [], usos = [];
  definirRemoto(iaFalsa(() => JSON.stringify({ acoes: [{ acao: 'responder', texto: 'É um cupom do Mercado Fort de R$ 52,30.' }] })));
  try { await agente.receberAnexoLivre(fotoFalsa({ body: 'quanto deu?' }).msg, responderFalso(ditas), async (u) => { usos.push(u); return 'x'; }); }
  finally { definirRemoto(null); }
  assert.deepEqual(usos, []);
  assert.ok(ditas.some((t) => /52,30/.test(t)), ditas.join(' | '));
});

test('T-0170 IA fora: a legenda antiga (comi) ainda chama a função; sem legenda conhecida, avisa que nada foi feito', async () => {
  const { definirRemoto } = require('./rascunho');
  const { agente } = criar();
  let ditas = [], usos = [];
  definirRemoto(iaFalsa(() => { throw new Error('estação fora'); }));
  try {
    await agente.receberAnexoLivre(fotoFalsa({ body: 'comi no almoço' }).msg, responderFalso(ditas), async (uso, texto) => { usos.push([uso, texto]); return '🍽️ 650 kcal somadas.'; });
    assert.deepEqual(usos, [['refeicao', 'no almoço']]);
    assert.ok(ditas.some((t) => /A IA não respondeu; usei a função pela legenda/.test(t)));
    assert.ok(ditas.includes('🍽️ 650 kcal somadas.'));
    ditas = []; usos = [];
    await agente.receberAnexoLivre(fotoFalsa({ body: 'o que acha?' }).msg, responderFalso(ditas), async (uso) => { usos.push(uso); return 'x'; });
    assert.deepEqual(usos, []);
    assert.ok(ditas.some((t) => /Nenhuma ação foi executada/.test(t)), ditas.join(' | '));
  } finally { definirRemoto(null); }
});

test('T-0170 função não oferecida para o tipo (figurinha → nota) é recusada com o motivo', async () => {
  const { definirRemoto } = require('./rascunho');
  const { agente } = criar();
  const ditas = [], usos = [];
  definirRemoto(iaFalsa(() => JSON.stringify({ acoes: [{ acao: 'anexo', uso: 'nota' }] })));
  try { await agente.receberAnexoLivre(fotoFalsa({ type: 'sticker', mimetype: 'image/webp' }).msg, responderFalso(ditas), async (u) => { usos.push(u); return 'x'; }); }
  finally { definirRemoto(null); }
  assert.deepEqual(usos, []);
  assert.ok(ditas.some((t) => /não está disponível para este arquivo/.test(t)), ditas.join(' | '));
});

test('T-0170 arquivo acima de 20 MB: não lê nem chama a IA', async () => {
  const { definirRemoto } = require('./rascunho');
  const { agente } = criar();
  const ditas = [], pedidos = [];
  definirRemoto(iaFalsa(() => '{}', pedidos));
  try { await agente.receberAnexoLivre(fotoFalsa({ data: Buffer.alloc(21 * 1024 * 1024).toString('base64') }).msg, responderFalso(ditas), async () => 'x'); }
  finally { definirRemoto(null); }
  assert.equal(pedidos.length, 0);
  assert.ok(ditas.some((t) => /20 MB/.test(t)));
});

test('T-0170 documento: guardar no cofre pela decisão do Claude', async () => {
  const { definirRemoto } = require('./rascunho');
  const salvos = [];
  const { agente } = criar({ cofre: { salvar: (item, arquivos) => { salvos.push([item, arquivos]); return { id: 77, titulo: item.titulo }; }, listar: () => [], resumo: () => [] } });
  const ditas = [];
  definirRemoto(iaFalsa(() => JSON.stringify({ acoes: [{ acao: 'anexo', uso: 'guardar', texto: 'contrato aluguel' }] })));
  try { await agente.receberAnexoLivre(fotoFalsa({ type: 'document', mimetype: 'application/pdf', filename: 'contrato.pdf', body: 'guarda isso' }).msg, responderFalso(ditas), null); }
  finally { definirRemoto(null); }
  assert.equal(salvos.length, 1); assert.equal(salvos[0][0].titulo, 'contrato aluguel'); assert.equal(salvos[0][1][0].nome, 'contrato.pdf');
  assert.ok(ditas.some((t) => /guardado no cofre: \*contrato aluguel\*\. ID: 77/.test(t)), ditas.join(' | '));
});

test('T-0170 vídeo: três quadros (10%, 50%, 90%) e o áudio, sem lançar quando o ffmpeg falha', async () => {
  const chamadas = [];
  const executar = async (exe, args) => {
    chamadas.push(args);
    if (args.length === 3) { const e = new Error('sem saída'); e.stderr = '  Duration: 00:00:10.00, start: 0'; throw e; }
    fs.writeFileSync(args[args.length - 1], args.includes('-vn') ? Buffer.alloc(2000) : Buffer.from('jpg'));
  };
  const r = await AL.quadrosDoVideo(Buffer.from('video'), { executar });
  assert.equal(r.duracao, 10); assert.equal(r.quadros.length, 3); assert.ok(r.audio);
  assert.deepEqual(chamadas.filter((a) => a.includes('-frames:v')).map((a) => a[a.indexOf('-ss') + 1]), ['1.00', '5.00', '9.00']);
  const nada = await AL.quadrosDoVideo(Buffer.from('video'), { executar: async () => { throw new Error('sem ffmpeg'); } });
  assert.deepEqual(nada, { quadros: [], audio: null, duracao: 0 });
});

test('T-0170 vídeo de verdade (ffmpeg do aparelho): tira quadros JPEG', { timeout: 120000 }, async (t) => {
  const { execFileSync } = require('child_process');
  // nunca pendurar a suíte: sem stdin, com tempo máximo em cada chamada ao programa externo
  const opcoes = { stdio: ['ignore', 'ignore', 'pipe'], timeout: 30000 };
  try { execFileSync('ffmpeg', ['-version'], opcoes); } catch (e) { t.skip(e.code === 'ETIMEDOUT' ? 'ffmpeg do aparelho não respondeu em 30s' : 'sem ffmpeg'); return; }
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 't0170-'));
  try {
    const arq = path.join(pasta, 'v.mp4');
    try { execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=4:size=160x120:rate=5', '-f', 'lavfi', '-i', 'sine=duration=4', '-shortest', '-pix_fmt', 'yuv420p', arq], opcoes); }
    catch (e) { if (e.code === 'ETIMEDOUT') { t.skip('ffmpeg do aparelho não respondeu em 30s'); return; } throw e; }
    const r = await AL.quadrosDoVideo(fs.readFileSync(arq));
    assert.equal(r.quadros.length, 3);
    assert.equal(r.quadros[0][0], 0xff); assert.equal(r.quadros[0][1], 0xd8, 'é JPEG');
    assert.ok(r.audio && r.audio.length > 1000, 'áudio extraído');
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('T-0170 toque em enquete: o Claude roteia, mas a função é sempre a do caminho exato; sem IA, caminho exato', async () => {
  const { definirRemoto } = require('./rascunho');
  const { agente } = criar();
  const pedidos = [];
  let exatos = 0;
  const exato = (r) => async () => { exatos++; return r; };
  const info = { opcao: 'Gasto 5: Mercado', titulo: 'Compra sem categoria: R$ 30', opcoes: ['Gasto 5: Mercado', 'Gasto 5: Lazer'], comando: 'categoria 5 mercado' };
  try {
    definirRemoto(async (p) => { pedidos.push(p); return '{"acao":"executar"}'; });
    assert.equal(await agente.toqueLivre(info, exato('✅ Gasto 5 em Mercado.')), '✅ Gasto 5 em Mercado.');
    assert.equal(exatos, 1);
    assert.match(pedidos[0].entrada, /Compra sem categoria/); assert.match(pedidos[0].entrada, /Gasto 5: Lazer/); assert.match(pedidos[0].entrada, /categoria 5 mercado/);
    // "responder" não pula a função de uma opção válida
    definirRemoto(async () => '{"acao":"responder","texto":"não faço"}');
    assert.equal(await agente.toqueLivre(info, exato('✅ Gasto 5 em Mercado.')), '✅ Gasto 5 em Mercado.');
    assert.equal(exatos, 2);
    // opção sem função no robô: vale a resposta do Claude
    definirRemoto(async () => '{"acao":"responder","texto":"Essa enquete é antiga; nada a fazer."}');
    assert.equal(await agente.toqueLivre({ opcao: 'Talvez' }, exato(null)), 'Essa enquete é antiga; nada a fazer.');
    // IA fora: caminho exato, nunca sem resposta
    definirRemoto(async () => { throw new Error('fora'); });
    assert.equal(await agente.toqueLivre(info, exato('✅ ok exato')), '✅ ok exato');
    assert.equal(exatos, 4);
  } finally { definirRemoto(null); }
});

test('T-0170 Baileys: vídeo, figurinha, localização e documento com legenda chegam; toque leva título e opções', async () => {
  const crypto = require('crypto');
  const { EventEmitter } = require('node:events');
  const { criarMotorBaileys } = require('./avisos-baileys');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-t0170-'));
  const enquete = { pollCreationMessageV3: { name: 'Remédio da manhã: já tomou?', options: [{ optionName: 'Tomei' }, { optionName: 'Não tomei' }] } };
  fs.mkdirSync(path.join(base, '.sessao-avisos-baileys'), { recursive: true });
  fs.writeFileSync(path.join(base, '.sessao-avisos-baileys', 'enquetes.json'), JSON.stringify([['ENQ1', { message: enquete, jid: '200@s.whatsapp.net' }]]));
  const s = { ev: new EventEmitter(), user: { id: '100:2@s.whatsapp.net' }, end() {}, presenceSubscribe: async () => {}, sendPresenceUpdate: async () => {}, sendMessage: async () => ({}), readMessages: async () => {} };
  const B = { default: () => s, useMultiFileAuthState: async () => ({ state: {}, saveCreds() {} }), fetchLatestBaileysVersion: async () => ({}), Browsers: { macOS: () => [] }, DisconnectReason: { loggedOut: 401 } };
  const recebidas = [], votos = [];
  const motor = criarMotorBaileys({ base, log() {}, onQr() {}, onPronto() {}, onMensagem: async (msg) => { recebidas.push(msg); }, onVoto: async (nome, jid, ctx) => { votos.push([nome, ctx.titulo, ctx.opcoes]); }, onCaiu() {}, carregarBaileys: async () => B });
  const chega = async (id, message) => { s.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { remoteJid: '200@s.whatsapp.net', id, fromMe: false }, message }] }); for (let i = 0; i < 4; i++) await new Promise(setImmediate); };
  try {
    await motor.iniciar();
    s.ev.emit('connection.update', { connection: 'open' });
    await chega('V1', { ephemeralMessage: { message: { videoMessage: { caption: 'quantas calorias?', mimetype: 'video/mp4' } } } });
    await chega('S1', { stickerMessage: { mimetype: 'image/webp' } });
    await chega('L1', { locationMessage: { degreesLatitude: -27.5, degreesLongitude: -48.5, name: 'Casa' } });
    await chega('D1', { documentWithCaptionMessage: { message: { documentMessage: { caption: 'ler', fileName: 'a.pdf', mimetype: 'application/pdf' } } } });
    await chega('P1', { protocolMessage: { type: 0 } });
    assert.deepEqual(recebidas.map((m) => [m.type, m.body]), [['video', 'quantas calorias?'], ['sticker', ''], ['location', ''], ['document', 'ler']]);
    assert.deepEqual(recebidas[2].location, { latitude: -27.5, longitude: -48.5, name: 'Casa', address: '' });
    assert.equal(recebidas[0].hasMedia, true); assert.equal(recebidas[2].hasMedia, false);
    const sha = (x) => crypto.createHash('sha256').update(Buffer.from(x)).digest();
    s.ev.emit('messages.update', [{ key: { id: 'ENQ1' }, update: { pollUpdates: [{ pollUpdateMessageKey: { id: 'T1' }, vote: { selectedOptions: [new Uint8Array(sha('Tomei'))] } }] } }]);
    for (let i = 0; i < 4; i++) await new Promise(setImmediate);
    assert.deepEqual(votos, [['Tomei', 'Remédio da manhã: já tomou?', ['Tomei', 'Não tomei']]]);
  } finally { await motor.destruir(); fs.rmSync(base, { recursive: true, force: true }); }
});

// Lembrete do remédio: "não tomei" não para os avisos; só "tomei" para; esquema 2+1+1 no texto e no "teve".
function lembreteFixo(t, inicio, cfg = {}, estado = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: inicio });
  const enviados = [];
  const c = require('./lembretes').criarLembretes({ cfg, estado, salvarEstado() {}, log() {}, enviar: async (x) => { enviados.push(x); } });
  return { c, enviados, estado, ir: (ms) => t.mock.timers.setTime(ms) };
}
const sexta = (h, m = 0) => new Date(2026, 11, 25, h, m).getTime();

test('lembrete do remédio: "não tomei" (texto ou voto da enquete) não para os avisos; só "tomei" para', async (t) => {
  const x = lembreteFixo(t, sexta(8, 0));
  await x.c.tique(); assert.equal(x.enviados.length, 1);
  assert.match(await x.c.comando('nao tomei'), /^📝 Anotado: ainda não tomou\. Continuo lembrando de 60 em 60 min até você tomar\.$/);
  assert.equal(x.estado.lembrete.historico.at(-1).resposta, 'nao tomei');
  x.ir(sexta(9, 0)); await x.c.tique(); assert.equal(x.enviados.length, 2, 'novo aviso 1 h depois');
  // o voto "Não tomei" chega ao mesmo comando (ponte.js: mapa 'nao tomei')
  assert.match(await x.c.comando('nao tomei'), /Continuo lembrando/);
  x.ir(sexta(10, 0)); await x.c.tique(); assert.equal(x.enviados.length, 3);
  assert.match(await x.c.comando('hoje nao'), /Continuo lembrando/);
  assert.match(await x.c.comando('tomei'), /Paro os lembretes de hoje/);
  x.ir(sexta(11, 0)); await x.c.tique(); assert.equal(x.enviados.length, 3, 'depois do "tomei" não avisa mais');
});

test('lembrete do remédio: o último aviso antes da hora fim diz que é o último de hoje', async (t) => {
  const x = lembreteFixo(t, sexta(20, 0));
  await x.c.tique(); assert.doesNotMatch(x.enviados[0], /Último aviso/);
  x.ir(sexta(21, 0)); await x.c.tique(); assert.match(x.enviados[1], /Último aviso de hoje/);
  x.ir(sexta(22, 0)); await x.c.tique(); assert.equal(x.enviados.length, 2, 'depois da hora fim não avisa');
});

test('lembrete do remédio: dose dupla no 1º dia e 1 comprimido no dia seguinte a um "tomei"', async (t) => {
  const x = lembreteFixo(t, sexta(8, 0));
  await x.c.tique();
  assert.match(x.enviados[0], /dose dupla \(2 comprimidos\), de 2 a 24 h antes da relação/);
  assert.match(x.c.comando('remedio'), /Sequência: não iniciada\. Próxima dose: dose dupla/);
  await x.c.comando('tomei');
  assert.match(x.c.comando('remedio'), /Sequência: em andamento.*Próxima dose: 1 comprimido amanhã/);
  x.ir(new Date(2026, 11, 26, 8, 0).getTime()); await x.c.tique();
  assert.match(x.enviados[1], /1 comprimido, por volta do mesmo horário de ontem/);
  assert.doesNotMatch(x.enviados[1], /dupla/);
  // sequência interrompida: 2 dias depois do "tomei" volta a ser dose dupla
  x.ir(new Date(2026, 11, 27, 8, 0).getTime()); await x.c.tique();
  assert.match(x.enviados[2], /dose dupla/);
  for (const m of x.enviados) assert.doesNotMatch(m, /PrEP|HIV/i);
});

test('lembrete do remédio: "teve hoje" com "tomei" antes mostra as datas e não traz o aviso de PEP', async (t) => {
  const x = lembreteFixo(t, sexta(8, 0));
  await x.c.comando('tomei');
  const r = await x.c.comando('teve hoje');
  assert.match(r, /1 comprimido em 26\/12 e 27\/12/);
  assert.doesNotMatch(r, /PEP|dose dupla antes/);
});

test('lembrete do remédio: "teve ontem" sem "tomei" antes traz o aviso de PEP e as próximas doses', async (t) => {
  const x = lembreteFixo(t, sexta(8, 0));
  const r = await x.c.comando('teve ontem');
  assert.match(r, /1 comprimido em 25\/12 e 26\/12/);
  assert.match(r, /⚠️ Sem a dose dupla antes da relação, a PrEP sob demanda não cobre essa vez\. O indicado é procurar um serviço de saúde para PEP em até 72 h\./);
});

test('lembrete do remédio: o 1º "tomei" do dia gera a pergunta "Algo a anotar?" uma vez; "teve ontem" estende; "Nada" não muda nada', async (t) => {
  const x = lembreteFixo(t, sexta(8, 0));
  let perguntas = 0;
  const c = require('./lembretes').criarLembretes({ cfg: {}, estado: x.estado, salvarEstado() {}, log() {}, enviar: async () => {}, anotar: async () => { perguntas++; }, atraso: 0 });
  await c.comando('tomei'); await new Promise((r) => setTimeout(r, 20));
  assert.equal(perguntas, 1);
  await c.comando('tomei'); await new Promise((r) => setTimeout(r, 20));
  assert.equal(perguntas, 1, 'só uma vez por dia');
  const antes = JSON.stringify(x.estado.lembrete);
  assert.equal(c.comando('anotar nada'), 'Ok.');
  assert.equal(JSON.stringify(x.estado.lembrete), antes, '"Nada" não muda o estado');
  assert.equal(x.estado.lembrete.estenderAte, undefined);
  assert.match(c.comando('teve ontem'), /1 comprimido em 25\/12 e 26\/12/);
  assert.equal(x.estado.lembrete.estenderAte, '2026-12-26');
  // dia seguinte: pergunta de novo
  x.ir(new Date(2026, 11, 26, 8, 0).getTime());
  await c.comando('tomei'); await new Promise((r) => setTimeout(r, 20));
  assert.equal(perguntas, 2);
});
