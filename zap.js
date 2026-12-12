'use strict';
/**
 * Estação WhatsApp — o processo que É dono do WhatsApp.
 *
 * Ela guarda a sessão (.sessao-whatsapp), abre o Chrome, reconecta sozinha e oferece
 * operações FIXAS por HTTP em 127.0.0.1 com token. Quem quiser mandar mensagem ou ler
 * conversa pede a ela. Assim, reiniciar a ponte (ou a IA) NÃO mexe no WhatsApp.
 *
 * Operações (todas com ?token= ou header x-token):
 *   GET  /status            conectado?, número, estado
 *   GET  /info              número e nome
 *   GET  /chats             conversas
 *   GET  /chat?id=          uma conversa
 *   GET  /mensagens?chat=&n= últimas mensagens
 *   POST /enviar            { chat, texto, citar }
 *   GET  /numero?n=         id de um número
 *   GET  /lid?jid=          telefone/lid de um contato
 *   POST /parear            { numero } pede código de pareamento (8 letras) em vez do QR
 *   POST /parear-cancelar   volta para o QR
 *   GET  /eventos?desde=    long-poll dos eventos novos (mensagem, queda, qr, codigo)
 *
 * Rode: node zap.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const PORTA_PADRAO = 3994;
const ESPERA_MAX_MS = 25000;
const MAX_CORPO = 1024 * 1024;
const MAX_ENVIO = 90 * 1024 * 1024; // arquivo a enviar (base64 de até ~60 MB)
const INTERVALO_MEMORIA_MS = 60000;
const BYTES_POR_MIB = 1024 * 1024;
const LIMITE_MEMORIA_BYTES = 1100 * BYTES_POR_MIB;
const MAX_LINHAS_MEMORIA = 2000;

function lerProcessosWindows(pids) {
  // Só consulta os PIDs da sessão. Um processo pode sair entre as duas leituras.
  const comando = [
    "$ErrorActionPreference = 'Stop'",
    "$processos = Get-Process -Id ([int[]]($env:PONTE_ZAP_PIDS -split ',')) -ErrorAction SilentlyContinue",
    "foreach ($p in $processos) { '{0},{1}' -f $p.Id,$p.PrivateMemorySize64 }",
  ].join('\n');
  return new Promise((ok, erro) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', comando],
      { windowsHide: true, timeout: 15000, env: { ...process.env, PONTE_ZAP_PIDS: pids.join(',') } }, (e, saida) => {
        if (e) return erro(new Error('consulta de memória do Windows falhou'));
        const linhas = saida.trim() ? saida.trim().split(/\r?\n/) : [];
        if (!linhas.every((linha) => /^\d+,\d+$/.test(linha))) return erro(new Error('amostra de memória inválida'));
        ok(linhas.map((linha) => linha.split(',').map(Number)));
      });
  });
}

function criarVigiaMemoria({ base, obterNavegador, lerProcessos = lerProcessosWindows, log = () => {} }) {
  const pasta = path.join(base, 'zap');
  const arq = path.join(pasta, 'memoria.jsonl');
  let timer = null, medindo = false, linhas, anterior, acimaSeguidas = 0;

  function registrar(dados) {
    if (linhas === undefined) {
      fs.mkdirSync(pasta, { recursive: true });
      linhas = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8').split('\n').filter(Boolean).length : 0;
    }
    if (linhas >= MAX_LINHAS_MEMORIA) {
      fs.renameSync(arq, arq + '.1');
      linhas = 0;
    }
    fs.appendFileSync(arq, JSON.stringify({ t: new Date().toISOString(), ...dados }) + '\n');
    linhas++;
  }

  async function medir() {
    if (medindo) return;
    const vigia = timer;
    const navegador = obterNavegador();
    if (anterior !== navegador) { anterior = navegador; acimaSeguidas = 0; }
    const pid = navegador?.process()?.pid;
    if (!pid) return;
    medindo = true;
    try {
      // Usa o canal DevTools que o Puppeteer já abriu para esta instância.
      const sessao = await navegador.target().createCDPSession();
      let pids;
      try {
        const { processInfo } = await sessao.send('SystemInfo.getProcessInfo');
        pids = new Set(processInfo.map((p) => p.id));
      } finally {
        await sessao.detach().catch(() => {}); // o navegador pode ter fechado
      }
      if (timer !== vigia || obterNavegador() !== navegador) return;
      if (!pids.has(pid)) throw new Error('processo da sessão não encontrado');
      const amostras = (await lerProcessos([...pids])).filter(([id]) => pids.has(id));
      if (timer !== vigia || obterNavegador() !== navegador) return;
      if (!amostras.some(([id]) => id === pid)) throw new Error('processo da sessão não encontrado no Windows');
      const bytes = amostras.reduce((soma, [, memoria]) => soma + memoria, 0);
      acimaSeguidas = bytes > LIMITE_MEMORIA_BYTES ? acimaSeguidas + 1 : 0;
      // Só mede por enquanto: o reload pode interromper operações da estação.
      registrar({ pid, processos: amostras.length, bytes, mb: Number((bytes / BYTES_POR_MIB).toFixed(1)), acimaSeguidas });
    } catch (e) {
      acimaSeguidas = 0;
      if (timer === vigia) log('! zap: memória: ' + e.message);
    } finally { medindo = false; }
  }

  return {
    iniciar() { if (!timer) timer = setInterval(medir, INTERVALO_MEMORIA_MS).unref(); },
    parar() { clearInterval(timer); timer = null; anterior = null; acimaSeguidas = 0; },
  };
}

function tokenDoBase(base) {
  const pasta = path.join(base, 'zap');
  const arq = path.join(pasta, 'token.txt');
  try { const t = fs.readFileSync(arq, 'utf8').trim(); if (t) return t; } catch { /* ainda não existe */ }
  fs.mkdirSync(pasta, { recursive: true });
  const t = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(arq, t + '\n', { mode: 0o600 });
  return t;
}

// O número que entrou por último. O WhatsApp apaga a sessão no LOGOUT e, sem este
// arquivo, ninguém mais sabe QUAL número precisa entrar de novo (nem dá para pedir código).
function lerNumeroConhecido(base) {
  try { return String(fs.readFileSync(path.join(base, 'zap', 'numero.txt'), 'utf8')).replace(/\D/g, ''); } catch { return ''; }
}
function guardarNumeroConhecido(base, numero) {
  if (!numero) return;
  try {
    fs.mkdirSync(path.join(base, 'zap'), { recursive: true });
    fs.writeFileSync(path.join(base, 'zap', 'numero.txt'), numero + '\n');
  } catch { /* sem permissão: segue só na memória */ }
}

function responderJson(res, codigo, dados) {
  const corpo = JSON.stringify(dados);
  res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(corpo) });
  res.end(corpo);
}

/** Tira do _data o que é pesado ou inútil (a ponte já fazia isso) e mantém as árvores de menu. */
function dadosSaneados(m) {
  const d = { ...(m._data || {}) };
  for (const k of ['mediaData', 'deprecatedMms3Url', 'directPath', 'mediaKey', 'encFilehash', 'filehash', 'thumbnail', 'jpegThumbnail']) delete d[k];
  for (const k of ['body', 'caption']) if (typeof d[k] === 'string' && d[k].length > 2000) d[k] = d[k].slice(0, 2000) + '…';
  return d;
}

/** Mensagem do whatsapp-web.js vira objeto simples (o que a ponte precisa saber). */
function resumoMensagem(m) {
  return {
    id: (m.id && (m.id._serialized || m.id.id)) || '',
    idCurto: (m.id && m.id.id) || '',
    chat: (m.id && m.id.remote) || '',
    tipo: m.type || '',
    texto: m.body || '',
    deMim: !!m.fromMe,
    autor: (m.author || (m.id && m.id.participant) || ''),
    ts: m.timestamp || Math.floor(Date.now() / 1000),
    temMidia: !!m.hasMedia,
    citada: !!m.hasQuotedMsg,
    encaminhada: !!(m.isForwarded || (m._data && m._data.isForwarded)),
    vcards: m.vCards || [],
    dados: dadosSaneados(m),
  };
}

/**
 * Args do Chromium. `limites` (SÓ no Android, ligado por PONTE_CHROMIUM_LIMITES=1) troca o teto
 * do heap V8 de 384 MB para 256 MB e põe teto de 3 processos de renderização. Fica desligado por
 * padrão: se o teto de heap for baixo para a conta do WhatsApp Web, a página morre — e a estação
 * pode pedir QR ao voltar. Os testes chamam esta função direto; o processo lê a variável no boot.
 */
function argumentosNavegador({ android = false, limites = false } = {}) {
  const apertado = android && limites;
  return [
    '--disable-gpu', '--disable-software-rasterizer', '--disable-extensions', '--disable-sync', '--disable-default-apps',
    '--disable-translate', '--disable-notifications', '--mute-audio', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-features=TranslateUI,MediaRouter,OptimizationHints',
    // Um só --js-flags: repetir o switch faria o Chromium usar apenas o último valor.
    '--js-flags=--max-old-space-size=' + (apertado ? 256 : 384),
    // Android/Termux (Chromium do repo x11): sem sandbox e sem /dev/shm grande
    ...(android ? ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] : []),
    // A página do WhatsApp Web continua sendo uma folha; os outros são workers/iframes.
    ...(apertado ? ['--renderer-process-limit=3'] : []),
  ];
}

/**
 * Cria a estação. `cliente` pode ser injetado (testes) — precisa ter getState, sendMessage,
 * getChats, getChatById, getNumberId, getContactLidAndPhone e info.
 */
function criarZap({ base = __dirname, cfg = {}, cliente = null, porta = PORTA_PADRAO, host = '127.0.0.1', token = null, log = () => {} } = {}) {
  const chave = token || tokenDoBase(base);
  const eventos = [];
  let seq = 0, pronto = false, numero = '', numeroConhecido = lerNumeroConhecido(base), estado = 'iniciando';
  const ouvintes = new Set();
  let servidor = null, portaReal = 0;
  let wa = cliente || null;
  const memoria = !cliente && process.platform === 'win32' ? criarVigiaMemoria({
    base, log, obterNavegador: () => wa?.pupBrowser,
  }) : null;

  function emitir(tipo, dados = {}) {
    const e = { seq: ++seq, t: Date.now(), tipo, dados };
    eventos.push(e);
    if (eventos.length > 2000) eventos.shift();
    for (const f of ouvintes) f();
    ouvintes.clear();
    if (tipo !== 'mensagem') log('zap: ' + tipo + (dados.motivo ? ' (' + dados.motivo + ')' : ''));
  }

  function acordar() { for (const f of ouvintes) f(); ouvintes.clear(); }

  function esperarNovidade(ms) {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      let feito = false;
      const fim = () => { if (feito) return; feito = true; ouvintes.delete(acordarAqui); clearTimeout(t); resolve(); };
      const acordarAqui = () => fim();
      ouvintes.add(acordarAqui);
      const t = setTimeout(fim, ms);
      if (t.unref) t.unref();
    });
  }

  /** Acha o Chrome/Edge instalado (mesma lógica da ponte). */
  function acharNavegador() {
    if (process.env.NAVEGADOR) return process.env.NAVEGADOR;
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    const candidatos = [
      path.join(pf, 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(pf86, 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(local, 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(pf86, 'Microsoft\\Edge\\Application\\msedge.exe'),
      path.join(pf, 'Microsoft\\Edge\\Application\\msedge.exe'),
    ];
    return candidatos.find((p) => fs.existsSync(p));
  }

  // PONTE_CHROMIUM_LIMITES=1 é opt-in: a estação sobe com os args de sempre se ninguém ligar.
  const LIMITES_CHROMIUM = process.env.PONTE_CHROMIUM_LIMITES === '1';
  const ARGS_NAVEGADOR = argumentosNavegador({ android: process.platform === 'android', limites: LIMITES_CHROMIUM });

  /** Voto numa enquete, já resumido: { enquete: <id curto>, opcoes: [nomes], deMim }. Só o próprio número conta como "deMim". */
  async function dadosDoVoto(v) {
    const serial = (x) => String((x && (x._serialized || x.$1)) || x || '');
    const usuario = (x) => serial(x).split('@')[0].split(':')[0];
    const meus = await wa.pupPage.evaluate(() => {
      const me = window.require('WAWebUserPrefsMeUser');
      return [me.getMaybeMePnUser && me.getMaybeMePnUser(), me.getMaybeMeLidUser && me.getMaybeMeLidUser()].map((x) => (x && (x.user || x._serialized)) || '').filter(Boolean);
    }).catch(() => []);
    if (wa.info && wa.info.wid) meus.push(wa.info.wid.user);
    const pk = v.parentMsgKey || {};
    return {
      enquete: pk.id || serial(pk).split('_')[2] || '',
      opcoes: (v.selectedOptions || []).map((o) => o && o.name).filter(Boolean),
      deMim: meus.map(usuario).includes(usuario(v.voter)),
    };
  }

  /** Liga o cliente de verdade (whatsapp-web.js) e assina os eventos. */
  async function ligarCliente() {
    if (LIMITES_CHROMIUM) log('zap: Chromium com limites de memória (PONTE_CHROMIUM_LIMITES=1)');
    const { Client, LocalAuth } = require('whatsapp-web.js');
    wa = new Client({
      authStrategy: new LocalAuth({ dataPath: path.join(base, '.sessao-whatsapp') }),
      puppeteer: { headless: true, executablePath: acharNavegador(), args: ARGS_NAVEGADOR },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      authTimeoutMs: 90000,
    });
    wa.on('qr', (qr) => { pronto = false; estado = 'aguardando_qr'; emitir('qr', { qr, numero: numeroConhecido }); });
    wa.on('authenticated', () => { estado = 'autenticado'; emitir('autenticado'); });
    wa.on('ready', () => {
      pronto = true; estado = 'conectado'; numero = (wa.info && wa.info.wid && wa.info.wid.user) || '';
      if (numero) { numeroConhecido = numero; guardarNumeroConhecido(base, numero); }
      emitir('conectado', { numero });
    });
    wa.on('code', (codigo) => { emitir('codigo', { codigo: String(codigo || ''), numero: numeroConhecido }); });
    wa.on('change_state', (s) => { estado = String(s); emitir('estado', { estado }); });
    wa.on('auth_failure', (m) => { pronto = false; estado = 'falha_auth'; emitir('falha_auth', { motivo: String(m).slice(0, 120) }); });
    wa.on('disconnected', (motivo) => { pronto = false; estado = 'desconectado'; emitir('desconectado', { motivo: String(motivo || '') }); reconectar(); });
    wa.on('message_create', (m) => { emitir('mensagem', { mensagem: resumoMensagem(m) }); });
    wa.on('vote_update', (v) => { dadosDoVoto(v).then((d) => emitir('voto', d)).catch((e) => log('! zap: voto: ' + e.message)); });
    wa.on('message_ack', (m, ack) => { emitir('ack', { id: resumoMensagem(m).id, ack }); });
    await wa.initialize();
  }

  // Reconexão própria: só ela reinicia o WhatsApp, e só quando cai.
  let tentativa = 0;
  function reconectar() {
    if (!wa || !wa.initialize) return;
    tentativa += 1;
    const espera = Math.min(5 * 60000, 15000 * tentativa);
    log('zap: reconectando em ' + Math.round(espera / 1000) + ' s (tentativa ' + tentativa + ')');
    setTimeout(() => {
      wa.initialize().then(() => { tentativa = 0; }).catch((e) => { log('! zap: reconexão falhou: ' + e.message); reconectar(); });
    }, espera).unref && setTimeout(() => {}, 0);
  }

  /** O código de pareamento só sai com o WhatsApp Web carregado (window.require já existindo na página). */
  async function esperarWhatsappWeb(ms = 20000) {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      if (wa && wa.pupPage) {
        const ok = await wa.pupPage.evaluate(() => {
          try { return typeof window.require === 'function' && !!window.require('WAWebAltDeviceLinkingApi'); } catch { return false; }
        }).catch(() => false);
        if (ok) return true;
      }
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    return false;
  }

  function autenticadoSrv(req, url) {
    const t = String(req.headers['x-token'] || url.searchParams.get('token') || '');
    return t && t.length === chave.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(chave));
  }

  function lerCorpo(req, max = MAX_CORPO) {
    return new Promise((ok, erro) => {
      let n = 0; const partes = [];
      req.on('data', (d) => { n += d.length; if (n > max) { erro(new Error('corpo grande demais')); req.destroy(); } else partes.push(d); });
      req.on('end', () => { try { ok(partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {}); } catch { erro(new Error('JSON inválido')); } });
      req.on('error', erro);
    });
  }

  async function tratar(req, res) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return responderJson(res, 400, { erro: 'url inválida' }); }
    if (!autenticadoSrv(req, url)) return responderJson(res, 401, { erro: 'token inválido' });
    try {
      if (url.pathname === '/status') return responderJson(res, 200, { pronto, numero, numeroConhecido, estado, eventos: seq });
      if (url.pathname === '/info') return responderJson(res, 200, { numero: numero || numeroConhecido, nome: (wa && wa.info && wa.info.pushname) || '' });
      if (url.pathname === '/chats') {
        const chats = await wa.getChats();
        return responderJson(res, 200, { chats: chats.map((c) => ({ id: c.id && c.id._serialized, nome: c.name, grupo: !!c.isGroup, timestamp: c.timestamp })) });
      }
      if (url.pathname === '/chat') {
        const c = await wa.getChatById(String(url.searchParams.get('id') || ''));
        return responderJson(res, 200, { id: c.id && c.id._serialized, nome: c.name, grupo: !!c.isGroup });
      }
      if (url.pathname === '/mensagens') {
        const c = await wa.getChatById(String(url.searchParams.get('chat') || ''));
        const n = Math.min(50, Math.max(1, Number(url.searchParams.get('n') || 10)));
        const msgs = await c.fetchMessages({ limit: n });
        return responderJson(res, 200, { mensagens: msgs.map(resumoMensagem) });
      }
      if (req.method === 'POST' && url.pathname === '/pareamento') {
        const c = await lerCorpo(req);
        const numero = String(c.numero || '').replace(/\D/g, '');
        if (!numero) return responderJson(res, 400, { erro: 'faltou o numero' });
        if (!wa || !wa.requestPairingCode) return responderJson(res, 503, { erro: 'cliente sem pareamento por código' });
        const codigo = await wa.requestPairingCode(numero);
        return responderJson(res, 200, { ok: true, codigo });
      }
      if (url.pathname === '/midia') {
        const m = await wa.getMessageById(String(url.searchParams.get('id') || ''));
        if (!m) return responderJson(res, 404, { erro: 'mensagem não encontrada' });
        const media = await m.downloadMedia();
        if (!media) return responderJson(res, 404, { erro: 'sem mídia' });
        return responderJson(res, 200, { data: media.data, mimetype: media.mimetype, filename: media.filename || '' });
      }
      if (url.pathname === '/citada') {
        const m = await wa.getMessageById(String(url.searchParams.get('id') || ''));
        if (!m || !m.hasQuotedMsg) return responderJson(res, 404, { erro: 'sem citação' });
        return responderJson(res, 200, { citada: resumoMensagem(await m.getQuotedMessage()) });
      }
      if (url.pathname === '/contato') {
        const c = await wa.getContactById(String(url.searchParams.get('jid') || ''));
        if (!c) return responderJson(res, 404, { erro: 'contato não encontrado' });
        return responderJson(res, 200, {
          id: (c.id && c.id._serialized) || '', numero: (c.id && c.id.user) || '', nome: c.name || '',
          pushname: c.pushname || '', verificado: c.verifiedName || '',
          negocio: !!c.isBusiness, empresa: !!c.isEnterprise,
        });
      }
      if (url.pathname === '/numero') {
        const r = await wa.getNumberId(String(url.searchParams.get('n') || ''));
        return responderJson(res, 200, { id: r ? (r._serialized || String(r)) : null });
      }
      if (url.pathname === '/lid') return responderJson(res, 200, { contato: (await wa.getContactLidAndPhone([String(url.searchParams.get('jid') || '')])) || null });
      // Pareamento por código (WhatsApp → Aparelhos conectados → "Conectar com número de telefone").
      // Só funciona depois que o WhatsApp Web carregou; o código vale poucos minutos.
      if (req.method === 'POST' && url.pathname === '/parear') {
        const c = await lerCorpo(req);
        const alvo = String(c.numero || '').replace(/\D/g, '');
        if (alvo.length < 12 || alvo.length > 15) return responderJson(res, 400, { erro: 'número inválido: mande DDI + DDD + número, só dígitos (ex.: 5547933838183)' });
        if (pronto) return responderJson(res, 409, { erro: 'o WhatsApp já está conectado' });
        if (!wa || typeof wa.requestPairingCode !== 'function') return responderJson(res, 503, { erro: 'esta versão do whatsapp-web.js não sabe pedir código de pareamento' });
        if (!(await esperarWhatsappWeb())) return responderJson(res, 503, { erro: 'o WhatsApp Web ainda não carregou; tente de novo em alguns segundos' });
        try {
          const codigo = await wa.requestPairingCode(alvo, true);
          numeroConhecido = alvo;
          guardarNumeroConhecido(base, alvo);
          estado = 'aguardando_codigo';
          return responderJson(res, 200, { ok: true, codigo: String(codigo || ''), numero: alvo });
        } catch (e) {
          return responderJson(res, 500, { erro: 'não consegui pedir o código: ' + e.message });
        }
      }
      if (req.method === 'POST' && url.pathname === '/parear-cancelar') {
        if (!wa || typeof wa.cancelPairingCode !== 'function') return responderJson(res, 503, { erro: 'sem cliente para cancelar o pareamento' });
        await wa.cancelPairingCode().catch(() => {});
        estado = 'aguardando_qr';
        return responderJson(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/enviar') {
        const c = await lerCorpo(req, MAX_ENVIO);
        if (!c.chat) return responderJson(res, 400, { erro: 'faltou chat' });
        const opcoes = c.citar ? { quotedMessageId: String(c.citar) } : {};
        if (c.midia) {
          const { MessageMedia } = require('whatsapp-web.js');
          const media = new MessageMedia(String(c.midia.mimetype || 'application/octet-stream'), String(c.midia.data || ''), String(c.midia.filename || 'arquivo'));
          if (c.legenda) opcoes.caption = String(c.legenda);
          if (c.voz) opcoes.sendAudioAsVoice = true;
          if (c.documento) opcoes.sendMediaAsDocument = true;
          const m = await wa.sendMessage(String(c.chat), media, opcoes);
          return responderJson(res, 200, { ok: true, id: resumoMensagem(m).id });
        }
        if (c.enquete && Array.isArray(c.enquete.opcoes) && c.enquete.opcoes.length >= 2) {
          const { Poll } = require('whatsapp-web.js');
          const m = await wa.sendMessage(String(c.chat), new Poll(String(c.enquete.titulo || '').slice(0, 250), c.enquete.opcoes.map(String), { allowMultipleAnswers: false }));
          return responderJson(res, 200, { ok: true, id: resumoMensagem(m).id });
        }
        if (!c.texto) return responderJson(res, 400, { erro: 'faltou texto ou mídia' });
        const m = await wa.sendMessage(String(c.chat), String(c.texto), opcoes);
        return responderJson(res, 200, { ok: true, id: resumoMensagem(m).id });
      }
      if (url.pathname === '/estado') return responderJson(res, 200, { estado: await wa.getState() });
      if (url.pathname === '/contatos') {
        const cs = await wa.getContacts();
        return responderJson(res, 200, { contatos: cs.map((c) => ({
          id: (c.id && c.id._serialized) || '', numero: (c.id && c.id.user) || '', nome: c.name || '',
          pushname: c.pushname || '', verificado: c.verifiedName || '', grupo: !!c.isGroup,
          meu: !!c.isMe, usuario: !!c.isUser, negocio: !!c.isBusiness, empresa: !!c.isEnterprise,
        })) });
      }
      if (req.method === 'POST' && url.pathname === '/print-dia') {
        const c = await lerCorpo(req);
        const r = await require('./zap-print').imprimirDia({
          wa, base, nome: String(c.nome || ''), dia: String(c.dia || ''), ate: c.ate || null, log,
        });
        return responderJson(res, 200, r);
      }
      if (req.method === 'POST' && url.pathname === '/tela') {
        const c = await lerCorpo(req);
        const pasta = path.join(base, 'prints');
        fs.mkdirSync(pasta, { recursive: true });
        const pg = wa.pupPage;
        await wa.interface.openChatWindow(String(c.chat));
        await new Promise((ok) => setTimeout(ok, 2500));
        const arquivo = path.join(pasta, 'estacao-' + Date.now() + '.png');
        await pg.screenshot({ path: arquivo });
        return responderJson(res, 200, { ok: true, arquivo });
      }
      if (req.method === 'POST' && url.pathname === '/menu') {
        // Clica uma opção de menu na página (operação fixa: nada de código vindo de fora).
        const c = await lerCorpo(req);
        const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
        const pg = wa.pupPage;
        try { await wa.interface.openChatWindowAt(String(c.msg)); } catch { await wa.interface.openChatWindow(String(c.chat)); }
        await new Promise((ok) => setTimeout(ok, 2000));
        const resultado = await pg.evaluate(async (id, rotulo, simular) => {
          const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
          const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
          const alvo = norm(rotulo);
          const el = document.querySelector('[data-id="' + id + '"]');
          if (!el) return 'a mensagem do menu não está na tela';
          const b = el.querySelector('button, [role="button"]');
          if (!b) return 'não achei o botão do menu';
          b.click();
          await pausa(1200);
          const janela = document.querySelector('[role="dialog"]') || document.querySelector('[data-animate-modal-popup="true"]');
          if (!janela) return 'o menu não abriu';
          const itens = [...janela.querySelectorAll('[role="radio"], [role="button"], button, [role="listitem"], li')]
            .filter((e) => (e.innerText || '').trim());
          const achado = itens.find((e) => norm(e.innerText).includes(alvo) || alvo.includes(norm(e.innerText).slice(0, 20)));
          if (!achado) return 'não achei a opção "' + rotulo + '" no menu';
          if (simular) { document.body.click(); return 'ok (simulado)'; }
          achado.click();
          await pausa(1500);
          return 'ok';
        }, String(c.msg || ''), String(c.rotulo || ''), !!c.simular).catch((e) => 'erro na página: ' + e.message);
        return responderJson(res, 200, { ok: resultado === 'ok' || resultado === 'ok (simulado)', resultado });
      }
      if (req.method === 'POST' && url.pathname === '/ler-mais') {
        const c = await lerCorpo(req);
        const pg = wa.pupPage;
        try { await wa.interface.openChatWindowAt(String(c.msg)); } catch { await wa.interface.openChatWindow(String(c.chat)); }
        await new Promise((ok) => setTimeout(ok, 1500));
        const r2 = await pg.evaluate((id) => {
          const el = document.querySelector('[data-id="' + id + '"]');
          if (!el) return 'mensagem não está na tela';
          const b = [...el.querySelectorAll('button, [role="button"]')].find((x) => /ler mais|read more/i.test(x.innerText || x.getAttribute('aria-label') || ''));
          if (!b) return 'não achei "Ler mais"';
          b.click();
          return 'ok';
        }, String(c.msg || '')).catch((e) => 'erro: ' + e.message);
        return responderJson(res, 200, { ok: r2 === 'ok', resultado: r2 });
      }
      if (req.method === 'POST' && url.pathname === '/tocar-opcao') {
        const c = await lerCorpo(req);
        const pg = wa.pupPage;
        try { await wa.interface.openChatWindowAt(String(c.msg)); } catch { await wa.interface.openChatWindow(String(c.chat)); }
        await new Promise((ok) => setTimeout(ok, 2000));
        const r3 = await pg.evaluate(async (id, rotulo, simular) => {
          const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
          const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
          const el = document.querySelector('[data-id="' + id + '"]');
          if (!el) return 'mensagem do menu não está na tela';
          const op = norm(rotulo);
          const ehMenu = el.querySelector('[role="listitem"], li, [role="radio"], [role="button"]');
          if (!ehMenu) return 'essa mensagem não tem opções';
          const alvo = [...el.querySelectorAll('[role="listitem"], li, [role="radio"], [role="button"]')]
            .find((x) => norm(x.innerText).includes(op));
          if (!alvo) return 'opção não encontrada';
          if (simular) return 'ok (simulado)';
          alvo.click();
          await pausa(1500);
          return 'ok';
        }, String(c.msg || ''), String(c.rotulo || ''), !!c.simular).catch((e) => 'erro: ' + e.message);
        return responderJson(res, 200, { ok: r3 === 'ok' || r3 === 'ok (simulado)', resultado: r3 });
      }
      if (url.pathname === '/eventos') {
        const desde = Number(url.searchParams.get('desde') || 0) || 0;
        let novos = eventos.filter((e) => e.seq > desde);
        if (!novos.length) { await esperarNovidade(ESPERA_MAX_MS); novos = eventos.filter((e) => e.seq > desde); }
        return responderJson(res, 200, { ok: true, seq, eventos: novos.slice(0, 200) });
      }
      return responderJson(res, 404, { erro: 'rota desconhecida' });
    } catch (e) { return responderJson(res, 500, { erro: e.message }); }
  }

  async function iniciar() {
    servidor = http.createServer((req, res) => { tratar(req, res).catch(() => { try { res.destroy(); } catch { /* já foi */ } }); });
    await new Promise((ok, erro) => {
      servidor.on('error', erro);
      servidor.listen(porta, host, () => { portaReal = servidor.address().port; ok(); });
    });
    if (memoria) memoria.iniciar();
    if (!wa) { try { await ligarCliente(); } catch (e) { log('! zap: cliente não subiu: ' + e.message); estado = 'erro'; emitir('erro', { motivo: e.message }); } }
    return { porta: portaReal, token: chave };
  }

  async function fechar() {
    if (memoria) memoria.parar();
    acordar();
    if (servidor) await new Promise((ok) => servidor.close(() => ok()));
    servidor = null;
    if (wa && wa.destroy) { try { await wa.destroy(); } catch { /* já foi */ } }
  }

  return { iniciar, fechar, porta: () => portaReal, token: () => chave, eventos: () => eventos.slice(), emitir, definirCliente: (c) => { wa = c; } };
}

module.exports = { criarZap, criarVigiaMemoria, argumentosNavegador, resumoMensagem, tokenDoBase, PORTA_PADRAO };

if (require.main === module) {
  const logar = require('./agentes').registrar({ base: __dirname, nome: 'zap', arquivo: 'zap.log' });
  // ZAP_HOST permite a ponte (no S20) falar com a estação pela rede local. Padrão: só este PC.
  const z = criarZap({ base: __dirname, host: process.env.ZAP_HOST || '127.0.0.1', log: logar });
  z.iniciar().then(({ porta }) => console.log('Estação WhatsApp em http://127.0.0.1:' + porta + ' (token em zap/token.txt)')).catch((e) => {
    // se já existe uma estação rodando, não sobe outra (nem abre um segundo Chrome)
    if (/EADDRINUSE/.test(String(e && e.message))) { console.log('estação: já tem uma rodando, não subi outra.'); process.exit(0); }
    console.error('Não subiu:', e.message);
    process.exitCode = 1;
  });
  process.on('SIGINT', () => { z.fechar().then(() => process.exit(0)); });
}
