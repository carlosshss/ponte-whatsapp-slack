'use strict';
/**
 * Receptor de webhooks da Pluggy (o endereço "seu", no lugar do webhook.site).
 *
 * Em execução com a ponte, os eventos assinados solicitam a leitura bancária já agendada.
 * O receptor grava o evento antes de responder. A rota escuta no loopback.
 *
 * Uso:  node webhook.js          (escuta na 3996)
 *       node webhook.js testar   (manda um evento falso para si mesmo)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { gravarAtomico, sincronizarPasta } = require('./gravacao-atomica');

const PORTA_PADRAO = 3996;
const MAX_CORPO = 1024 * 1024;

function tokenDoBase(base) {
  const pasta = path.join(base, 'webhook');
  const arq = path.join(pasta, 'token.txt');
  try { const t = fs.readFileSync(arq, 'utf8').trim(); if (t) return t; } catch { /* ainda não existe */ }
  fs.mkdirSync(pasta, { recursive: true });
  const t = crypto.randomBytes(24).toString('hex');
  try { gravarAtomico(arq, t + '\n', { somenteNovo: true }); }
  catch (e) { if (e.code === 'EEXIST') return fs.readFileSync(arq, 'utf8').trim(); throw e; }
  return t;
}

/** Confere assinatura, bytes originais e tolerância de cinco minutos da Pluggy. */
function assinaturaValida(cabecalho, corpoBruto, segredo) {
  const campos = new Map();
  for (const parte of String(cabecalho || '').split(',')) {
    const i = parte.indexOf('=');
    if (i <= 0) return false;
    const campo = parte.slice(0, i).trim();
    if (campos.has(campo)) return false;
    campos.set(campo, parte.slice(i + 1).trim());
  }
  const t = campos.get('t') || '', v1 = campos.get('v1') || '';
  if (!/^\d{1,12}$/.test(t) || !/^[a-f0-9]{64}$/.test(v1)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(t)) > 300) return false;
  const recebido = Buffer.from(v1, 'hex');
  const chaves = Array.isArray(segredo) ? segredo : [segredo];
  return chaves.some((chave) => {
    if (typeof chave !== 'string' || !chave) return false;
    const esperado = crypto.createHmac('sha256', chave).update(t + '.').update(corpoBruto).digest();
    return crypto.timingSafeEqual(esperado, recebido);
  });
}

function ordenarJSON(valor) {
  if (Array.isArray(valor)) return valor.map(ordenarJSON);
  if (!valor || typeof valor !== 'object') return valor;
  return Object.fromEntries(Object.keys(valor).sort().map((k) => [k, ordenarJSON(valor[k])]));
}

function chaveRegistro(registro) {
  if (!registro.id && /^[a-f0-9]{64}$/.test(registro.hashCorpo || '')) return registro.hashCorpo;
  const chave = registro.id ? ['id', registro.id] : ['corpo', ordenarJSON(registro.corpo)];
  return crypto.createHash('sha256').update(JSON.stringify(chave)).digest('hex');
}

function criarReceptor({ base = __dirname, porta = PORTA_PADRAO, host = '127.0.0.1', token = null, segredo = null, log = () => {}, aoEvento = null, guardarCorpo = true } = {}) {
  const pasta = path.join(base, 'webhook');
  const arquivo = path.join(pasta, 'eventos.jsonl');
  const conclusoes = path.join(pasta, 'processados');
  fs.mkdirSync(conclusoes, { recursive: true, mode: 0o700 });
  const chave = token || tokenDoBase(base);
  const vistos = new Set();
  const pendentes = new Map();
  let servidor = null, portaReal = 0, recebidos = 0, timer, rodando, erroDiario = false;
  let ultimoRecebido = null, ultimoEncaminhado = null, falhouEm = null;

  const status = () => ({ ok: !erroDiario, ativo: !!servidor?.listening, recebidos, pendentes: pendentes.size,
    porta: portaReal, assinatura: !!segredo, ultimoRecebido, ultimoEncaminhado, falhouEm });

  function carregar() {
    let dados;
    try { dados = fs.readFileSync(arquivo); }
    catch (e) { if (e.code === 'ENOENT') return; throw e; }
    const fim = dados.lastIndexOf(10) + 1;
    for (const linha of dados.subarray(0, fim).toString('utf8').split('\n')) {
      if (!linha.trim()) continue;
      const evento = JSON.parse(linha);
      const id = chaveRegistro(evento);
      if (evento.assinaturaOk === true && Number.isFinite(evento.recebido)) ultimoRecebido = Math.max(ultimoRecebido || 0, evento.recebido);
      vistos.add(id);
      if (aoEvento && evento.chaveIdempotencia === id && !fs.existsSync(path.join(conclusoes, id))) {
        pendentes.set(id, { evento, tentativas: 0, proxima: 0 });
      }
    }
    if (fim < dados.length) {
      const fd = fs.openSync(arquivo, 'r+');
      try {
        fs.ftruncateSync(fd, fim);
        fs.fsyncSync(fd);
      } finally { fs.closeSync(fd); }
      log('webhook: registro incompleto recuperado');
    }
  }

  function gravar(registro) {
    const fd = fs.openSync(arquivo, 'a', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(registro) + '\n');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    sincronizarPasta(pasta);
  }

  function programar() {
    if (!servidor?.listening || !aoEvento || rodando || !pendentes.size) return;
    clearTimeout(timer);
    const proxima = [...pendentes.values()].reduce((menor, p) => Math.min(menor, p.proxima), Infinity);
    timer = setTimeout(() => {
      timer = null;
      rodando = processar().finally(() => { rodando = null; programar(); });
    }, Math.max(0, proxima - Date.now()));
    timer.unref();
  }

  async function processar() {
    const p = [...pendentes.values()].find((v) => v.proxima <= Date.now());
    if (!p) return;
    const id = p.evento.chaveIdempotencia;
    try {
      const encaminhou = await aoEvento(p.evento);
      const em = Date.now();
      gravarAtomico(path.join(conclusoes, id), String(em) + '\n');
      if (encaminhou !== false) { ultimoEncaminhado = em; falhouEm = null; }
      pendentes.delete(id);
    } catch {
      p.tentativas++;
      falhouEm = Date.now();
      p.proxima = Date.now() + Math.min(30 * 60000, 5000 * 2 ** Math.min(10, p.tentativas - 1));
      log('! webhook: processamento pendente; nova tentativa programada');
    }
  }

  function responder(res, codigo, dados) {
    const corpo = JSON.stringify(dados);
    res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(corpo) });
    res.end(corpo);
  }

  async function lerCorpo(req) {
    let n = 0;
    const partes = [];
    for await (const bloco of req.iterator({ destroyOnReturn: false })) {
      n += bloco.length;
      if (n <= MAX_CORPO) partes.push(bloco);
      else { req.resume(); return null; }
    }
    return Buffer.concat(partes);
  }

  async function tratar(req, res) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return responder(res, 400, { erro: 'url inválida' }); }
    if (req.method === 'GET' && url.pathname === '/status') return responder(res, erroDiario ? 503 : 200, status());
    if (req.method !== 'POST' || url.pathname !== '/pluggy') return responder(res, 404, { erro: 'rota desconhecida' });
    const token = Buffer.from(String(url.searchParams.get('token') || ''));
    const esperado = Buffer.from(chave);
    if (token.length !== esperado.length || !crypto.timingSafeEqual(token, esperado)) return responder(res, 401, { erro: 'token inválido' });
    if (Number(req.headers['content-length']) > MAX_CORPO) return responder(res, 413, { erro: 'corpo grande demais' });
    const bruto = await lerCorpo(req);
    if (bruto === null) return responder(res, 413, { erro: 'corpo grande demais' });
    const assinaturaOk = segredo ? assinaturaValida(req.headers['x-pluggy-signature'], bruto, segredo) : null;
    if (segredo && !assinaturaOk) return responder(res, 401, { erro: 'assinatura inválida' });
    let corpo;
    try { corpo = JSON.parse(bruto.toString('utf8')); } catch { return responder(res, 400, { erro: 'JSON inválido' }); }
    if (!corpo || Array.isArray(corpo) || typeof corpo !== 'object' || typeof corpo.event !== 'string' || !corpo.event || corpo.event.length>128 || (corpo.eventId!=null && (typeof corpo.eventId!=='string'||corpo.eventId.length>256))) {
      return responder(res, 400, { erro: 'evento inválido' });
    }
    const registro = { recebido: Date.now(), evento: corpo.event, id: typeof corpo.eventId === 'string' ? corpo.eventId : null, itemId: corpo.itemId || null, assinaturaOk, corpo };
    const id = registro.chaveIdempotencia = chaveRegistro(registro);
    if (vistos.has(id)) return responder(res, 200, { ok: true, duplicado: true });
    if (erroDiario) return responder(res, 503, { erro: 'armazenamento indisponível' });
    if (!guardarCorpo) {
      if (!registro.id) registro.hashCorpo = id;
      delete registro.corpo;
      delete registro.itemId;
    }
    try { gravar(registro); }
    catch {
      erroDiario = true;
      log('! webhook: erro de gravação; receptor aguarda verificação do armazenamento');
      return responder(res, 503, { erro: 'armazenamento indisponível' });
    }
    vistos.add(id);
    recebidos++;
    ultimoRecebido = registro.recebido;
    if (aoEvento) pendentes.set(id, { evento: registro, tentativas: 0, proxima: 0 });
    responder(res, 200, { ok: true });
    programar();
  }

  function iniciar() {
    return new Promise((ok, erro) => {
      carregar();
      servidor = http.createServer((req, res) => {
        tratar(req, res).catch(() => { if (!res.headersSent && !res.destroyed) responder(res, 500, { erro: 'erro interno' }); });
      });
      servidor.requestTimeout = 15000;
      servidor.headersTimeout = 10000;
      servidor.on('error', erro);
      servidor.listen(porta, host, () => {
        portaReal = servidor.address().port;
        programar();
        ok({ porta: portaReal, token: chave });
      });
    });
  }

  async function fechar() {
    if (!servidor) return;
    clearTimeout(timer);
    await new Promise((ok) => servidor.close(ok));
    clearTimeout(timer);
    await rodando;
    servidor = null;
  }

  return { iniciar, fechar, status, porta: () => portaReal, token: () => chave, recebidos: () => recebidos };
}

module.exports = { criarReceptor, assinaturaValida, tokenDoBase, PORTA_PADRAO };

if (require.main === module) {
  const base = __dirname;
  const r = criarReceptor({ base, log: (t) => console.log(new Date().toLocaleTimeString('pt-BR') + ' ' + t) });
  if (process.argv[2] === 'testar') {
    r.iniciar().then(async ({ porta, token }) => {
      const resp = await fetch('http://127.0.0.1:' + porta + '/pluggy?token=' + token, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: 'teste/local', eventId: 'teste' }) });
      console.log('teste interno:', resp.status, await resp.text());
      await r.fechar();
    }).catch((e) => { console.error('Não subiu:', e.message); process.exitCode = 1; });
  } else {
    r.iniciar().then(({ porta }) => {
      console.log('Receptor de webhook ouvindo em http://127.0.0.1:' + porta + '/pluggy?token=<webhook/token.txt>');
      console.log('Para a Pluggy alcançar de fora: precisa de um túnel (Cloudflare) ou porta liberada. Ctrl+C para parar.');
    }).catch((e) => { console.error('Não subiu:', e.message); process.exitCode = 1; });
    process.on('SIGINT', () => { process.exit(0); });
  }
}
