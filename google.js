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
const { lerSegredos, gravarSegredos } = require('./cripto');

const ESCOPOS = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/drive.file'];

function criarGoogle({ base, log = () => {} }) {
  let acesso = null, expira = 0, recusado = false;
  const cfgG = () => (lerSegredos(base).google || {});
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
    const r = await fetch(url, { signal: AbortSignal.timeout(30000), ...opcoes, headers: { authorization: `Bearer ${await token()}`, ...(opcoes.headers || {}) } });
    const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { /* resposta não JSON */ }
    if (!r.ok) throw new Error(`Google ${r.status}: ${(j.error && (j.error.message || j.error)) || t.slice(0, 120)}`);
    return j;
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
  /** Muda um evento de data, com uma hora de duração. */
  async function moverEvento(id, inicio) {
    const i = new Date(inicio);
    await api(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ start: { dateTime: i.toISOString() }, end: { dateTime: new Date(i.getTime() + 3600000).toISOString() } }),
    });
  }

  // ---------- Gmail (leitura) ----------
  async function emails(consulta, max = 10) {
    const lista = await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${max}&q=${encodeURIComponent(consulta)}`);
    const saida = [];
    for (const m of lista.messages || []) {
      const d = await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=full`);
      const h = (n) => ((d.payload.headers || []).find((x) => x.name.toLowerCase() === n) || {}).value || '';
      const corpo = [], html = [], pdfs = [];
      const ir = (p) => { if (!p) return; if (/\.pdf$/i.test(p.filename || '') && p.body && p.body.attachmentId && p.body.size < 10e6) pdfs.push({ nome: p.filename, ler: async () => Buffer.from((await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}/attachments/${p.body.attachmentId}`)).data, 'base64url') }); else if (p.mimeType === 'text/plain' && p.body && p.body.data) corpo.push(Buffer.from(p.body.data, 'base64url').toString('utf8')); else if (p.mimeType === 'text/html' && p.body && p.body.data) html.push(Buffer.from(p.body.data, 'base64url').toString('utf8')); (p.parts || []).forEach(ir); };
      ir(d.payload);
      if (!corpo.length && html.length) corpo.push(html.join('\n').replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t\r\n]+/g, ' ')); // e-mail só em HTML (ex.: faturas)
      saida.push({ id: m.id, pdfs, de: h('from'), assunto: h('subject'), data: h('date'), texto: (corpo.join('\n') || d.snippet || '').slice(0, 6000) });
    }
    return saida;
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

  return { recusado: () => recusado, configurado, criarEvento, moverEvento, emails, enviarAoDrive, token };
}

/** `node google.js autorizar`: abre o navegador para você entrar na sua conta e guarda o refreshToken. */
async function autorizar(base) {
  if (!process.env.PONTE_SENHA) throw new Error('Defina PONTE_SENHA antes de autorizar o Google.');
  const segredos = lerSegredos(base), g = segredos.google || {};
  if (!g.clientId || !g.clientSecret) { console.error('Preencha google.clientId e google.clientSecret em segredos.json (veja o LEIAME, seção 5p).'); process.exit(1); }
  const porta = 8765, redirect = `http://127.0.0.1:${porta}/`;
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: g.clientId, redirect_uri: redirect, response_type: 'code', scope: ESCOPOS.join(' '), access_type: 'offline', prompt: 'consent' });
  console.log('Abra este endereço no navegador e entre na sua conta Google:\n\n' + url + '\n');
  try { require('child_process').exec(`start "" "${url}"`); } catch { /* abre à mão */ }
  const code = await new Promise((ok) => { const s = http.createServer((q, r) => { const c = new URL(q.url, redirect).searchParams.get('code'); r.end('Pronto! Pode fechar esta aba.'); if (c) { s.close(); ok(c); } }).listen(porta, '127.0.0.1'); });
  const r = await fetch('https://oauth2.googleapis.com/token', { signal: AbortSignal.timeout(20000), method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: g.clientId, client_secret: g.clientSecret, redirect_uri: redirect, grant_type: 'authorization_code' }) });
  const j = await r.json();
  if (!j.refresh_token) { console.error('Não veio o refresh token:', j.error_description || j.error || JSON.stringify(j)); process.exit(1); }
  segredos.google = { ...g, refreshToken: j.refresh_token };
  gravarSegredos(base, segredos);
  console.log('Google autorizado. Reinicie a ponte (comando "reinicia" no grupo).');
}

module.exports = { criarGoogle, ESCOPOS };
if (require.main === module && process.argv[2] === 'autorizar') autorizar(__dirname).catch((e) => { console.error(e.message); process.exit(1); });
