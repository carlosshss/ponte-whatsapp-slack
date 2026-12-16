'use strict';
/**
 * Google (Agenda, Gmail só leitura, Drive só arquivos criados pela ponte) via OAuth.
 * Configuração em segredos.json: { "google": { "clientId": "...", "clientSecret": "...", "refreshToken": "..." } }
 * O refreshToken sai de `node google.js autorizar` (você entra na sua conta no navegador; a ponte
 * nunca vê sua senha). Sem refreshToken, tudo aqui devolve "não configurado" e a ponte segue normal.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { randomBytes } = require('node:crypto');
const { lerSegredos, gravarSegredos } = require('./cripto');
const { gravarAtomico } = require('./gravacao-atomica');

/** Grava no formato que já está em uso: segredos.json continua aberto; segredos.enc (ou nenhum dos dois) exige PONTE_SENHA. */
const emTextoPuro = (base) => !fs.existsSync(path.join(base, 'segredos.enc')) && fs.existsSync(path.join(base, 'segredos.json'));
function guardar(base, segredos) {
  if (emTextoPuro(base)) gravarAtomico(path.join(base, 'segredos.json'), JSON.stringify(segredos, null, 2));
  else gravarSegredos(base, segredos);
}

const ESCOPOS = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/drive.file'];

function criarGoogle({ base, log = () => {} }) {
  let acesso = null, expira = 0, recusado = false;
  const leituras = {};
  const cfgG = () => {
    try { return lerSegredos(base).google || {}; }
    catch { return {}; }
  };
  const configurado = () => { const g = cfgG(); return !!(g.clientId && g.clientSecret && g.refreshToken); };

  async function token() {
    if (acesso && Date.now() < expira - 60000) return acesso;
    const g = cfgG();
    if (!g.refreshToken) throw new Error('Google não configurado (falta autorizar)');
    const r = await fetch('https://oauth2.googleapis.com/token', { signal: AbortSignal.timeout(20000), method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: g.clientId, client_secret: g.clientSecret, refresh_token: g.refreshToken, grant_type: 'refresh_token' }) });
    const j = await r.json();
    recusado = !r.ok;
    if (!r.ok) throw new Error(`Google recusou o acesso: ${j.error_description || j.error}`);
    acesso = j.access_token; expira = Date.now() + j.expires_in * 1000;
    return acesso;
  }
  async function api(url, opcoes = {}) {
    const u = new URL(url);
    const servico = u.hostname === 'gmail.googleapis.com' ? 'gmail' : u.pathname.startsWith('/calendar') ? 'agenda' : 'drive';
    const estado = (leituras[servico] ||= {});
    estado.tentativaEm = Date.now();
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000), ...opcoes, headers: { authorization: `Bearer ${await token()}`, ...(opcoes.headers || {}) } });
      const j = await r.json();
      if (!r.ok) throw new Error(`Google respondeu HTTP ${r.status}`);
      estado.validaEm = Date.now();
      estado.falhou = false;
      return j;
    } catch (e) { estado.falhou = true; throw e; }
  }

  // ---------- Agenda ----------
  async function criarEvento({ titulo, inicio, fim, local = '', descricao = '' }) {
    const f = fim || new Date(new Date(inicio).getTime() + 3600000);
    const j = await api('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ summary: titulo, location: local || undefined, description: descricao || undefined, start: { dateTime: new Date(inicio).toISOString() }, end: { dateTime: new Date(f).toISOString() }, reminders: { useDefault: true } }),
    });
    return { id: j.id, link: j.htmlLink };
  }
  /** Tira da agenda um evento que a própria ponte criou. Já apagado (404/410) conta como feito. */
  async function apagarEvento(id) {
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(id)}`, {
      method: 'DELETE', signal: AbortSignal.timeout(30000), headers: { authorization: `Bearer ${await token()}` } });
    if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google respondeu HTTP ${r.status}`);
  }
  /** Muda um evento de data, com uma hora de duração. */
  async function moverEvento(id, inicio) {
    const i = new Date(inicio);
    await api(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ start: { dateTime: i.toISOString() }, end: { dateTime: new Date(i.getTime() + 3600000).toISOString() } }),
    });
  }

  // ---------- Gmail (envio: só o que o dono viu e mandou enviar, ver email.js) ----------
  async function enviarEmail({ para, assunto, texto, thread = '', msgId = '' }) {
    if (!/^[^\s<>,;"]+@[^\s<>,;"]+\.[^\s<>,;"]+$/.test(para)) throw new Error('destinatário inválido');
    const linha = (x) => String(x || '').replace(/[\r\n]+/g, ' ');
    const b64 = (x) => Buffer.from(String(x), 'utf8').toString('base64');
    const mime = ['To: ' + para, 'Subject: =?UTF-8?B?' + b64(linha(assunto)) + '?=', ...(msgId ? ['In-Reply-To: ' + linha(msgId), 'References: ' + linha(msgId)] : []), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(texto).replace(/(.{76})/g, '$1\r\n')].join('\r\n');
    const r = await api('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ raw: Buffer.from(mime).toString('base64url'), ...(thread ? { threadId: thread } : {}) }) });
    return { id: r.id, thread: r.threadId };
  }

  // ---------- Gmail (leitura) ----------
  async function emails(consulta, max = 10, { pagina = '', sinal } = {}) {
    const ler = (url) => {
      sinal?.throwIfAborted();
      return api(url, sinal ? { signal: AbortSignal.any([sinal, AbortSignal.timeout(30000)]) } : {});
    };
    const lista = await ler(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${max}&q=${encodeURIComponent(consulta)}${pagina ? '&pageToken=' + encodeURIComponent(pagina) : ''}`);
    const saida = [];
    for (const m of lista.messages || []) {
      const d = await ler(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=full`);
      const h = (n) => ((d.payload.headers || []).find((x) => x.name.toLowerCase() === n) || {}).value || '';
      const corpo = [], html = [], pdfs = [];
      const ir = (p) => { if (!p) return; if (/\.pdf$/i.test(p.filename || '') && p.body && p.body.attachmentId && p.body.size < 10e6) pdfs.push({ nome: p.filename, ler: async () => Buffer.from((await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}/attachments/${p.body.attachmentId}`)).data, 'base64url') }); else if (p.mimeType === 'text/plain' && p.body && p.body.data) corpo.push(Buffer.from(p.body.data, 'base64url').toString('utf8')); else if (p.mimeType === 'text/html' && p.body && p.body.data) html.push(Buffer.from(p.body.data, 'base64url').toString('utf8')); (p.parts || []).forEach(ir); };
      ir(d.payload);
      if (!corpo.length && html.length) corpo.push(html.join('\n').replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t\r\n]+/g, ' ')); // e-mail só em HTML (ex.: faturas)
      saida.push({ id: m.id, pdfs, de: h('from'), para: h('to'), responder: h('reply-to'), thread: d.threadId || '', msgId: h('message-id'), enviado: (d.labelIds || []).includes('SENT'), assunto: h('subject'), data: h('date'), texto: (corpo.join('\n') || d.snippet || '').slice(0, 6000) });
    }
    if (lista.nextPageToken) saida.proximaPagina = lista.nextPageToken; // R27: o balcão pagina ("mais e-mails")
    return saida;
  }

  /** Somente cabeçalhos necessários para sugerir pedidos, sem baixar corpos ou anexos. */
  async function metadadosPedidos(dominios) {
    const host = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
    const q = 'newer_than:45d {' + dominios.map((d) => 'from:' + d).join(' ') + '}';
    const lista = await api(host + '?' + new URLSearchParams({ q, maxResults: '15' }));
    const ids = (lista.messages || []).map((i) => i.id).filter((i) => /^[a-zA-Z0-9]+$/.test(i));
    const p = new URLSearchParams({ format: 'metadata' });
    for (const nome of ['From', 'Subject', 'Authentication-Results']) p.append('metadataHeaders', nome);
    const mensagens = [];
    for (let i = 0; i < ids.length; i += 3) {
      mensagens.push(...await Promise.all(ids.slice(i, i + 3).map((id) => api(host + '/' + id + '?' + p))));
    }
    return mensagens;
  }

  // ---------- Drive (só arquivos que a ponte cria) ----------
  async function pastaDrive(nome) {
    const q = encodeURIComponent(`name='${nome.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const l = await api(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`);
    if (l.files && l.files[0]) return l.files[0].id;
    const c = await api('https://www.googleapis.com/drive/v3/files', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: nome, mimeType: 'application/vnd.google-apps.folder' }) });
    return c.id;
  }
  async function enviarAoDrive(arquivo, pastaNome = 'Ponte WhatsApp') {
    const pai = await pastaDrive(pastaNome);
    const dados = fs.readFileSync(arquivo), limite = 'ponte' + Date.now();
    const meta = JSON.stringify({ name: path.basename(arquivo), parents: [pai] });
    const corpo = Buffer.concat([Buffer.from(`--${limite}\r\ncontent-type: application/json\r\n\r\n${meta}\r\n--${limite}\r\ncontent-type: application/octet-stream\r\n\r\n`), dados, Buffer.from(`\r\n--${limite}--`)]);
    return api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', { method: 'POST', headers: { 'content-type': `multipart/related; boundary=${limite}` }, body: corpo });
  }

  /** Uma leitura mínima só para saber se o serviço responde. */
  const testar = async (servico) => api(servico === 'agenda' ? 'https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=1' : 'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)');

  return { testar, recusado: () => recusado, leituras: () => ({ ...leituras }), configurado, criarEvento, moverEvento, apagarEvento, emails, enviarEmail, metadadosPedidos, enviarAoDrive, token };
}

/** `node google.js autorizar`: abre o navegador para você entrar na sua conta e guarda o refreshToken. */
async function autorizar(base, { porta = 8765 } = {}) {
  if (!emTextoPuro(base) && !process.env.PONTE_SENHA) throw new Error('Defina PONTE_SENHA antes de autorizar o Google.');
  const segredos = lerSegredos(base), g = segredos.google || {};
  if (!g.clientId || !g.clientSecret) { console.error('Preencha google.clientId e google.clientSecret em segredos.json (veja o LEIAME, seção 5p).'); process.exit(1); }
  const redirect = `http://127.0.0.1:${porta}/`;
  const state = randomBytes(32).toString('hex');
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: g.clientId, redirect_uri: redirect, response_type: 'code', scope: ESCOPOS.join(' '),
    access_type: 'offline', prompt: 'consent', state,
  });
  const code = await new Promise((ok, erro) => {
    const s = http.createServer((req, res) => {
      let c;
      try { c = new URL(req.url, redirect); } catch { res.writeHead(400); return res.end(); }
      res.setHeader('Cache-Control', 'no-store');
      if (req.method !== 'GET' || c.origin + '/' !== redirect || c.pathname !== '/') {
        res.writeHead(404);
        return res.end();
      }
      if (c.searchParams.get('state') !== state || (!c.searchParams.get('code') && !c.searchParams.has('error'))) {
        res.writeHead(400);
        return res.end('Esta resposta de autorização não corresponde ao pedido.');
      }
      clearTimeout(timer);
      s.close();
      if (c.searchParams.has('error')) {
        res.end('Autorização encerrada. Pode fechar esta aba.');
        return erro(new Error('Autorização do Google não concedida.'));
      }
      res.end('Autorização recebida. Pode fechar esta aba.');
      ok(c.searchParams.get('code'));
    });
    const timer = setTimeout(() => { s.close(); erro(new Error('O prazo de autorização venceu.')); }, 10 * 60000);
    s.once('error', (e) => { clearTimeout(timer); erro(e); });
    s.listen(porta, '127.0.0.1', () => console.log('Abra este endereço no navegador para autorizar a ponte:\n' + url));
  });
  const r = await fetch('https://oauth2.googleapis.com/token', { signal: AbortSignal.timeout(20000), method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: g.clientId, client_secret: g.clientSecret, redirect_uri: redirect, grant_type: 'authorization_code' }) });
  const j = await r.json();
  if (!j.refresh_token) { console.error('O Google não devolveu uma autorização renovável.'); process.exit(1); }
  segredos.google = { ...g, refreshToken: j.refresh_token };
  guardar(base, segredos);
  console.log('Google autorizado. Reinicie a ponte (comando "reinicia" no grupo).');
}

async function revogar(base) {
  if (!emTextoPuro(base) && !process.env.PONTE_SENHA) throw new Error('Defina PONTE_SENHA antes de revogar o Google.');
  const segredos = lerSegredos(base);
  const g = segredos.google;
  if (!g?.refreshToken) return console.log('A ponte está sem autorização Google salva.');
  const r = await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({ token: g.refreshToken }),
  });
  if (!r.ok) throw new Error('O Google não confirmou a revogação. HTTP ' + r.status);
  delete g.refreshToken;
  guardar(base, segredos);
  console.log('Autorização Google revogada.');
}

module.exports = { criarGoogle, ESCOPOS, autorizar, revogar };
if (require.main === module) {
  const acao = { autorizar, revogar }[process.argv[2]];
  if (acao) acao(__dirname).catch((e) => { console.error(e.message); process.exitCode = 1; });
}
