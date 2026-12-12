'use strict';
/**
 * Receptor de webhooks da Pluggy (o endereço "seu", no lugar do webhook.site).
 *
 * Enquanto a ponte só consulta a Pluggy de tempo em tempos, isso serve de teste.
 * Quando a produção for aprovada, este é o endereço que recebe os eventos de verdade:
 * nada de dado bancário passando por serviço de terceiros.
 *
 * Segurança: só 127.0.0.1, token no caminho, e (se você gerar o "secret de assinatura"
 * no painel da Pluggy) confere o header X-Pluggy-Signature com HMAC-SHA256 — exatamente
 * como a documentação deles manda: v1 = HMAC(secret, "<t>.<corpo bruto>").
 *
 * Uso:  node webhook.js          (escuta na 3996)
 *       node webhook.js testar   (manda um evento falso para si mesmo)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORTA_PADRAO = 3996;
const MAX_CORPO = 1024 * 1024;

function tokenDoBase(base) {
  const pasta = path.join(base, 'webhook');
  const arq = path.join(pasta, 'token.txt');
  try { const t = fs.readFileSync(arq, 'utf8').trim(); if (t) return t; } catch { /* ainda não existe */ }
  fs.mkdirSync(pasta, { recursive: true });
  const t = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(arq, t + '\n', { mode: 0o600 });
  return t;
}

/** Confere X-Pluggy-Signature: t=<timestamp>,v1=<hmac sha256 de "<t>.<corpo>">. */
function assinaturaValida(cabecalho, corpoBruto, segredo) {
  try {
    const partes = String(cabecalho || '').split(',').reduce((o, p) => {
      const i = p.indexOf('=');
      if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim();
      return o;
    }, {});
    if (!partes.t || !partes.v1) return false;
    const esperado = crypto.createHmac('sha256', segredo).update(partes.t + '.' + corpoBruto).digest('hex');
    const a = Buffer.from(esperado, 'hex'), b = Buffer.from(partes.v1, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch { return false; }
}

function criarReceptor({ base = __dirname, porta = PORTA_PADRAO, host = '127.0.0.1', token = null, segredo = null, log = () => {}, aoEvento = null } = {}) {
  const pasta = path.join(base, 'webhook');
  const arquivo = path.join(pasta, 'eventos.jsonl');
  fs.mkdirSync(pasta, { recursive: true });
  const chave = token || tokenDoBase(base);
  let servidor = null, portaReal = 0, recebidos = 0;

  function responder(res, codigo, dados) {
    const corpo = JSON.stringify(dados);
    res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(corpo) });
    res.end(corpo);
  }

  function lerCorpo(req) {
    return new Promise((ok, erro) => {
      let n = 0; const partes = [];
      req.on('data', (d) => { n += d.length; if (n > MAX_CORPO) { erro(new Error('corpo grande demais')); req.destroy(); } else partes.push(d); });
      req.on('end', () => ok(Buffer.concat(partes).toString('utf8')));
      req.on('error', erro);
    });
  }

  async function tratar(req, res) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return responder(res, 400, { erro: 'url inválida' }); }
    if (req.method === 'GET' && url.pathname === '/status') return responder(res, 200, { ok: true, recebidos, porta: portaReal, assinatura: !!segredo });
    if (req.method !== 'POST' || url.pathname !== '/pluggy') return responder(res, 404, { erro: 'rota desconhecida' });
    if (String(url.searchParams.get('token') || '') !== chave) return responder(res, 401, { erro: 'token inválido' });
    const bruto = await lerCorpo(req);
    let corpo = {};
    try { corpo = JSON.parse(bruto || '{}'); } catch { return responder(res, 400, { erro: 'JSON inválido' }); }
    const assinaturaOk = segredo ? assinaturaValida(req.headers['x-pluggy-signature'], bruto, segredo) : null;
    if (segredo && !assinaturaOk) { log('! webhook: assinatura inválida — evento descartado'); return responder(res, 401, { erro: 'assinatura inválida' }); }
    recebidos += 1;
    const registro = { recebido: Date.now(), evento: corpo.event || '(sem event)', id: corpo.eventId || null, itemId: corpo.itemId || null, assinaturaOk, corpo };
    try { fs.appendFileSync(arquivo, JSON.stringify(registro) + '\n'); } catch (e) { log('! webhook: não gravei: ' + e.message); }
    log('webhook: ' + registro.evento + (registro.itemId ? ' (' + registro.itemId + ')' : ''));
    if (aoEvento) { try { await aoEvento(registro); } catch (e) { log('! webhook: aoEvento: ' + e.message); } }
    return responder(res, 200, { ok: true });
  }

  function iniciar() {
    return new Promise((ok, erro) => {
      servidor = http.createServer((req, res) => { tratar(req, res).catch((e) => { try { responder(res, 500, { erro: e.message }); } catch { /* já foi */ } }); });
      servidor.on('error', erro);
      servidor.listen(porta, host, () => {
        portaReal = servidor.address().port;
        ok({ porta: portaReal, token: chave });
      });
    });
  }

  async function fechar() { if (!servidor) return; await new Promise((ok) => servidor.close(() => ok())); servidor = null; }

  return { iniciar, fechar, porta: () => portaReal, token: () => chave, recebidos: () => recebidos };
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
