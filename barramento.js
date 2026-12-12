'use strict';
/**
 * Barramento local entre os agentes da ponte — o método facilitado para conectar todos.
 *
 * Por que existe: cada parte da ponte pode virar um processo pequeno (um agente), e eles
 * precisam conversar sem um saber onde o outro mora. O barramento é UM processo só, que
 * guarda as mensagens em disco e entrega por HTTP em 127.0.0.1, com token.
 *
 * Operações FIXAS (nunca RPC genérico, nunca executar código de fora):
 *   publicar  -> põe uma mensagem num tópico
 *   assinar   -> long-poll: devolve as mensagens do tópico a partir de um número
 *   pedir     -> publica e espera a resposta (o outro lado chama responder)
 *   responder -> publica na resposta daquele pedido
 *   batida    -> "estou vivo" (o status mostra quem sumiu)
 *   status    -> quem está vivo, quantas mensagens, até onde a fila andou
 *
 * Um agente novo se conecta assim:
 *   const { conectar } = require('./barramento');
 *   const b = await conectar('meu-agente', { base: __dirname });
 *   b.receber('pedido', async (m) => { const r = await fazer(m.dados); await b.responder(m.pedido, r); });
 *
 * Ligar o servidor:  node barramento.js
 * Ver quem está vivo: node barramento.js status
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORTA_PADRAO = 3997;
const ESPERA_MAX_MS = 25000;
const MAX_CORPO = 1024 * 1024;
const MAX_MENSAGENS = 20000;
const ARQUIVO_MAX = 8 * 1024 * 1024;

// ------------------------------------------------------------------ token
/** Lê o token do barramento em barramento/token.txt; cria um na primeira vez. */
function tokenDoBase(base) {
  const pasta = path.join(base, 'barramento');
  const arq = path.join(pasta, 'token.txt');
  try { const t = fs.readFileSync(arq, 'utf8').trim(); if (t) return t; } catch { /* ainda não existe */ }
  fs.mkdirSync(pasta, { recursive: true });
  const t = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(arq, t + '\n', { mode: 0o600 });
  return t;
}

function responderJson(res, codigo, dados) {
  const corpo = JSON.stringify(dados);
  res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(corpo) });
  res.end(corpo);
}

// ------------------------------------------------------------------ servidor
/** Cria o servidor do barramento (não escuta até chamar iniciar()). */
function criarBarramento({ base = process.cwd(), porta = PORTA_PADRAO, host = '127.0.0.1', token = null, log = () => {} } = {}) {
  const pasta = path.join(base, 'barramento');
  const diario = path.join(pasta, 'journal.jsonl');
  fs.mkdirSync(pasta, { recursive: true });
  const chave = token || tokenDoBase(base);
  let servidor = null, portaReal = 0, iniciadoEm = 0;
  let mensagens = [], sequencia = 0;
  const batidas = new Map();
  const ouvintes = new Set();

  function carregar() {
    mensagens = []; sequencia = 0;
    let txt = '';
    try { txt = fs.readFileSync(diario, 'utf8'); } catch { return; }
    for (const linha of txt.split('\n')) {
      if (!linha.trim()) continue;
      try {
        const m = JSON.parse(linha);
        if (typeof m.seq !== 'number' || !m.topico) continue;
        mensagens.push(m);
        if (m.seq > sequencia) sequencia = m.seq;
      } catch { /* linha quebrada (queda no meio da gravação): ignora */ }
    }
    if (mensagens.length > MAX_MENSAGENS) { mensagens = mensagens.slice(-MAX_MENSAGENS); compactar(); }
  }

  function compactar() {
    try {
      const tmp = diario + '.tmp';
      fs.writeFileSync(tmp, mensagens.map((m) => JSON.stringify(m)).join('\n') + '\n');
      fs.renameSync(tmp, diario);
    } catch (e) { log('! barramento: compactação falhou: ' + e.message); }
  }

  function gravar(m) {
    mensagens.push(m);
    if (mensagens.length > MAX_MENSAGENS) mensagens.shift();
    try {
      fs.appendFileSync(diario, JSON.stringify(m) + '\n');
      if (fs.statSync(diario).size > ARQUIVO_MAX) compactar();
    } catch (e) { log('! barramento: não gravei a mensagem ' + m.seq + ': ' + e.message); }
  }

  function autenticado(req, url) {
    const t = String(req.headers['x-token'] || url.searchParams.get('token') || '');
    if (!t || t.length !== chave.length) return false;
    try { return crypto.timingSafeEqual(Buffer.from(t), Buffer.from(chave)); } catch { return false; }
  }

  function lerCorpo(req) {
    return new Promise((ok, erro) => {
      let n = 0; const partes = [];
      req.on('data', (d) => { n += d.length; if (n > MAX_CORPO) { erro(new Error('corpo grande demais')); req.destroy(); } else partes.push(d); });
      req.on('end', () => { try { ok(partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {}); } catch { erro(new Error('JSON inválido')); } });
      req.on('error', erro);
    });
  }

  const doTopico = (topico, desde) => mensagens.filter((m) => m.topico === topico && m.seq > desde);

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

  async function tratar(req, res) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return responderJson(res, 400, { erro: 'url inválida' }); }
    if (!autenticado(req, url)) return responderJson(res, 401, { erro: 'token inválido' });
    try {
      if (req.method === 'POST' && url.pathname === '/publicar') {
        const c = await lerCorpo(req);
        const topico = String(c.topico || '').slice(0, 200);
        if (!topico) return responderJson(res, 400, { erro: 'faltou o topico' });
        const m = { seq: ++sequencia, t: Date.now(), de: String(c.de || '').slice(0, 60), topico, dados: c.dados === undefined ? null : c.dados };
        if (c.pedido) m.pedido = String(c.pedido).slice(0, 100);
        gravar(m);
        acordar();
        return responderJson(res, 200, { ok: true, seq: m.seq });
      }
      if (req.method === 'POST' && url.pathname === '/batida') {
        const c = await lerCorpo(req);
        const nome = String(c.agente || '').slice(0, 60);
        if (!nome) return responderJson(res, 400, { erro: 'faltou o agente' });
        batidas.set(nome, Date.now());
        return responderJson(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/assinar') {
        const topico = String(url.searchParams.get('topico') || '');
        if (!topico) return responderJson(res, 400, { erro: 'faltou o topico' });
        const desde = Number(url.searchParams.get('desde') || 0) || 0;
        const bruto = Number(url.searchParams.get('espera') || 0);
        const espera = Math.min(ESPERA_MAX_MS, bruto > 0 ? bruto : ESPERA_MAX_MS);
        const agente = String(url.searchParams.get('agente') || '').slice(0, 60);
        if (agente) batidas.set(agente, Date.now());
        let achadas = doTopico(topico, desde);
        if (!achadas.length && espera > 0) { await esperarNovidade(espera); achadas = doTopico(topico, desde); }
        return responderJson(res, 200, { ok: true, sequencia, mensagens: achadas.slice(0, 200) });
      }
      if (req.method === 'GET' && url.pathname === '/status') {
        const agora = Date.now();
        const agentes = [...batidas.entries()]
          .map(([nome, t]) => ({ nome, vistoHa: Math.round((agora - t) / 1000) }))
          .sort((a, b) => a.nome.localeCompare(b.nome));
        return responderJson(res, 200, { ok: true, ligadoHa: Math.round((agora - iniciadoEm) / 1000), sequencia, guardadas: mensagens.length, agentes });
      }
      if (req.method === 'GET' && url.pathname === '/') return responderJson(res, 200, { ok: true, servico: 'barramento', versao: 1 });
      return responderJson(res, 404, { erro: 'rota desconhecida' });
    } catch (e) { return responderJson(res, 400, { erro: e.message }); }
  }

  function iniciar() {
    return new Promise((ok, erro) => {
      carregar();
      servidor = http.createServer((req, res) => { tratar(req, res).catch(() => { try { res.destroy(); } catch { /* já foi */ } }); });
      servidor.on('error', erro);
      servidor.listen(porta, host, () => {
        portaReal = servidor.address().port;
        iniciadoEm = Date.now();
        ok({ porta: portaReal, token: chave });
      });
    });
  }

  async function fechar() {
    acordar();
    if (!servidor) return;
    await new Promise((ok) => servidor.close(() => ok()));
    servidor = null;
  }

  return { iniciar, fechar, porta: () => portaReal, token: () => chave, mensagens: () => mensagens.slice() };
}

// ------------------------------------------------------------------ cliente
function cabecalhos(chave) { return { 'content-type': 'application/json', 'x-token': chave }; }

async function requisitar(urlBase, chave, caminho, { metodo = 'GET', corpo, timeoutMs = 40000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(urlBase + caminho, {
      method: metodo,
      signal: ctl.signal,
      headers: cabecalhos(chave),
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || ('barramento respondeu ' + r.status));
    return j;
  } finally { clearTimeout(t); }
}

/**
 * Conecta um agente ao barramento. Devolve o "controle remoto" com as operações fixas.
 * opcoes: { base, url, token, esperaMs = 20000, batidaMs = 30000, log }
 */
async function conectar(nome, { base = process.cwd(), url = null, token = null, esperaMs = 20000, batidaMs = 30000, log = () => {} } = {}) {
  const chave = token || process.env.BARRAMENTO_TOKEN || tokenDoBase(base);
  const alvo = String(url || process.env.BARRAMENTO_URL || ('http://127.0.0.1:' + PORTA_PADRAO)).replace(/\/$/, '');
  const pastaOffsets = path.join(base, 'barramento', 'offsets');

  // confere se o servidor está de pé (erro claro em vez de "fetch failed")
  try { await requisitar(alvo, chave, '/status', { timeoutMs: 5000 }); }
  catch (e) { throw new Error('barramento não respondeu em ' + alvo + ' (' + e.message + '). Ligue com: node barramento.js'); }

  const lerOffsets = () => { try { return JSON.parse(fs.readFileSync(path.join(pastaOffsets, nome + '.json'), 'utf8')); } catch { return {}; } };
  const gravarOffsets = (o) => {
    try { fs.mkdirSync(pastaOffsets, { recursive: true }); fs.writeFileSync(path.join(pastaOffsets, nome + '.json'), JSON.stringify(o)); }
    catch (e) { log('! barramento: offset não salvo: ' + e.message); }
  };
  const offsets = lerOffsets();
  let parado = false;
  let relogio = null;

  const bater = () => requisitar(alvo, chave, '/batida', { metodo: 'POST', corpo: { agente: nome }, timeoutMs: 5000 }).catch(() => {});

  const api = {
    nome,
    publicar: (topico, dados = {}, extra = {}) => requisitar(alvo, chave, '/publicar', { metodo: 'POST', corpo: { de: nome, topico: String(topico), dados, pedido: extra.pedido }, timeoutMs: 10000 }),
    assinar: (topico, desde = 0, espera = esperaMs) => requisitar(alvo, chave, '/assinar?agente=' + encodeURIComponent(nome) + '&topico=' + encodeURIComponent(topico) + '&desde=' + (Number(desde) || 0) + '&espera=' + (Number(espera) || 0), { timeoutMs: Number(espera || esperaMs) + 15000 }),
    status: () => requisitar(alvo, chave, '/status'),
    responder: (id, dados = {}) => api.publicar('resposta:' + id, dados),
    batida: bater,
    /** Fica ouvindo o tópico. fn recebe a mensagem inteira { seq, de, topico, dados, pedido? }. */
    receber(topico, fn) {
      const loop = async () => {
        let desde = Number(offsets[topico] || 0);
        while (!parado) {
          const j = await api.assinar(topico, desde, esperaMs);
          for (const m of j.mensagens) {
            desde = m.seq;
            offsets[topico] = m.seq;
            try { await fn(m); } catch (e) { log('! ' + nome + ' em "' + topico + '": ' + e.message); }
            gravarOffsets(offsets);
          }
        }
      };
      loop().catch((e) => { if (!parado) log('! ' + nome + ': assinatura de "' + topico + '" caiu: ' + e.message); });
      return api;
    },
    /** Publica e espera a resposta. Lança erro se ninguém responder no prazo. */
    async pedir(topico, dados = {}, { timeoutMs = 120000 } = {}) {
      const id = crypto.randomUUID();
      await api.publicar(topico, dados, { pedido: id });
      const resposta = 'resposta:' + id;
      const fim = Date.now() + timeoutMs;
      while (!parado && Date.now() < fim) {
        const espera = Math.min(esperaMs, Math.max(500, fim - Date.now()));
        const j = await api.assinar(resposta, 0, espera);
        if (j.mensagens.length) return j.mensagens[0].dados;
      }
      throw new Error('ninguém respondeu "' + topico + '" em ' + Math.round(timeoutMs / 1000) + ' s');
    },
    async fechar() { parado = true; if (relogio) clearInterval(relogio); relogio = null; },
  };

  await bater();
  relogio = setInterval(bater, Math.max(5000, batidaMs));
  if (relogio.unref) relogio.unref();
  log('barramento: ' + nome + ' conectado em ' + alvo);
  return api;
}

module.exports = { criarBarramento, conectar, tokenDoBase, PORTA_PADRAO };

// ------------------------------------------------------------------ linha de comando
if (require.main === module) {
  const base = __dirname;
  const [cmd, ...args] = process.argv.slice(2);
  const url = process.env.BARRAMENTO_URL || ('http://127.0.0.1:' + (process.env.BARRAMENTO_PORTA || PORTA_PADRAO));
  const sair = (texto, codigo = 0) => { console.log(texto); process.exit(codigo); };

  if (!cmd || cmd === 'servidor') {
    const s = criarBarramento({ base, porta: Number(process.env.BARRAMENTO_PORTA || PORTA_PADRAO), log: (t) => console.log(new Date().toLocaleTimeString('pt-BR') + ' ' + t) });
    s.iniciar().then(({ porta }) => {
      console.log('Barramento ouvindo em http://127.0.0.1:' + porta);
      console.log('Token em barramento/token.txt. Para desligar: Ctrl+C.');
    }).catch((e) => sair('Não subiu: ' + e.message, 1));
    process.on('SIGINT', async () => { await s.fechar(); process.exit(0); });
  } else if (cmd === 'status') {
    conectar('cli', { base, url, batidaMs: 0 }).then(async (b) => {
      const s = await b.status();
      const linhas = (s.agentes || []).map((a) => '  ' + a.nome.padEnd(18) + ' visto há ' + a.vistoHa + 's').join('\n');
      await b.fechar();
      sair('Barramento ligado há ' + s.ligadoHa + 's · ' + s.guardadas + ' mensagens guardadas · sequência ' + s.sequencia + '\n' + (linhas || '  (nenhum agente batendo)'));
    }).catch((e) => sair('! ' + e.message, 1));
  } else if (cmd === 'publicar') {
    const [topico, corpo] = args;
    conectar('cli', { base, url, batidaMs: 0 }).then(async (b) => {
      const dados = corpo ? JSON.parse(corpo) : {};
      const r = await b.publicar(topico, dados);
      await b.fechar();
      sair('publicado em "' + topico + '" (seq ' + r.seq + ')');
    }).catch((e) => sair('! ' + e.message, 1));
  } else if (cmd === 'ouvir') {
    const [topico] = args;
    conectar('cli', { base, url, batidaMs: 0, esperaMs: 20000 }).then((b) => {
      console.log('ouvindo "' + topico + '" (Ctrl+C para sair)');
      b.receber(topico, (m) => console.log(JSON.stringify({ seq: m.seq, de: m.de, dados: m.dados, pedido: m.pedido })));
    }).catch((e) => sair('! ' + e.message, 1));
  } else {
    sair('Uso: node barramento.js [servidor|status|publicar <topico> <json>|ouvir <topico>]', 1);
  }
}
