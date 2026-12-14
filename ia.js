'use strict';
/**
 * Estação de IA — o processo que fala com os modelos.
 *
 * Faz o mesmo que a ponte fazia: Claude Code local (acharClaude + perguntarAoClaude),
 * cadeia de reserva ChatGPT/DeepSeek e o modo "DeepSeek assume tudo". A diferença é que
 * vive separada: se a IA travar ou o processo cair, a ponte e o WhatsApp continuam.
 *
 * HTTP em 127.0.0.1:3993, token em ia/token.txt.
 *   POST /perguntar   { modelo, entrada, sistema, ferramentas, pasta, timeoutMs }
 *   POST /modo        { modo: 'auto' | 'deepseek' }
 *   POST /liberar-limite
 *   GET  /status      { modo, limite, uso }
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORTA_PADRAO = 3993;
const MAX_CORPO = 1024 * 1024;

function tokenDoBase(base) {
  const pasta = path.join(base, 'ia');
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

function lerCorpo(req) {
  return new Promise((ok, erro) => {
    let n = 0; const partes = [];
    req.on('data', (d) => { n += d.length; if (n > MAX_CORPO) { erro(new Error('corpo grande demais')); req.destroy(); } else partes.push(d); });
    req.on('end', () => { try { ok(partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {}); } catch { erro(new Error('JSON inválido')); } });
    req.on('error', erro);
  });
}

function criarIAEstacao({ base = __dirname, cfg = {}, porta = PORTA_PADRAO, host = '127.0.0.1', token = null, log = () => {} } = {}) {
  const chave = token || tokenDoBase(base);
  const rasc = require('./rascunho');
  const estadoLocal = {}; // só o modo; o resto o rascunho guarda sozinho
  const externa = require('./ia-externa').criarIAExterna({ base, cfg, estado: estadoLocal, log });
  rasc.definirReserva((entrada, sistema, opcoes) => externa.reserva(entrada, sistema, (t) => log('aviso: ' + String(t).slice(0, 120)), opcoes));
  rasc.definirPreferencia(() => externa.assumiu());
  let limite = null, chamadas = 0, ultimaChamada = 0, ultimoErro = '';
  rasc.definirAoLimiteDeUso((e) => { limite = { desde: Date.now(), voltaEm: e.voltaEm }; log('limite do Claude: volta às ' + new Date(e.voltaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })); });
  let exe = null;
  const acharExe = () => { if (exe === null) exe = rasc.acharClaude(cfg); return exe; };
  let servidor = null, portaReal = 0;

  async function tratar(req, res) {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return responderJson(res, 400, { erro: 'url inválida' }); }
    const t = String(req.headers['x-token'] || url.searchParams.get('token') || '');
    if (!t || t.length !== chave.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(chave))) return responderJson(res, 401, { erro: 'token inválido' });
    try {
      if (url.pathname === '/status') {
        return responderJson(res, 200, {
          modo: externa.assumiu() ? 'deepseek' : 'auto',
          limite: limite && limite.voltaEm > Date.now() ? limite : null,
          uso: { chamadas, ultima: ultimaChamada, ultimoErro },
          motores: externa.diagnostico(),
        });
      }
      if (req.method === 'POST' && url.pathname === '/modo') {
        const c = await lerCorpo(req);
        if (c.modo === 'deepseek') estadoLocal.iaModo = 'deepseek'; else delete estadoLocal.iaModo;
        return responderJson(res, 200, { ok: true, modo: externa.assumiu() ? 'deepseek' : 'auto' });
      }
      if (req.method === 'POST' && url.pathname === '/liberar-limite') { limite = null; rasc.liberarLimite(); return responderJson(res, 200, { ok: true }); }
      if (req.method === 'POST' && url.pathname === '/perguntar') {
        const c = await lerCorpo(req);
        if (!c.entrada) return responderJson(res, 400, { erro: 'faltou entrada' });
        const claude = acharExe();
        if (!claude && !externa.temCodex() && !externa.temDeepseek()) return responderJson(res, 503, { erro: 'nenhuma IA disponível nesta máquina' });
        chamadas += 1; ultimaChamada = Date.now();
        const ctl = new AbortController(); // a ponte desistiu (cancelou a pesquisa): para o Claude em vez de gastar o limite à toa
        res.on('close', () => { if (!res.writableEnded) ctl.abort(); });
        try {
          const texto = await rasc.perguntarAoClaude(claude, c.modelo, String(c.entrada), c.sistema, { ferramentas: c.ferramentas, pasta: c.pasta, timeoutMs: c.timeoutMs, sinal: ctl.signal });
          return responderJson(res, 200, { texto });
        } catch (e) {
          if (e.cancelado) return;
          // Claude no limite e o pedido era pesquisa na internet: o ChatGPT (Codex CLI, pelo seu plano)
          // pesquisa com --search em vez de deixar o dono sem preço até o limite virar.
          if (e.limiteUso && externa.temCodex() && /WebSearch|WebFetch/i.test(String(c.ferramentas || ''))) {
            try {
              log('IA: Claude no limite; pesquisa pelo ChatGPT (Codex --search)');
              const texto = await externa.codexTexto(String(c.entrada || ''), String(c.sistema || ''), c.timeoutMs || 6 * 60000, { busca: true, sinal: ctl.signal });
              return responderJson(res, 200, { texto, motor: 'codex' });
            } catch (e2) {
              if (e2.cancelado) return;
              ultimoErro = e2.message;
            }
          }
          ultimoErro = e.message;
          return responderJson(res, e.limiteUso ? 429 : 500, { erro: e.message, limiteUso: !!e.limiteUso, voltaEm: e.voltaEm || null, transitorio: !!e.transitorio });
        }
      }
      // Chat do painel: o dono escolhe o motor (Claude, ChatGPT/Codex, DeepSeek) em vez da
      // cadeia de reserva. Os CLIs e a chave vivem nesta máquina (Ubuntu/proot), não no Termux.
      if (req.method === 'POST' && url.pathname === '/chat') {
        const c = await lerCorpo(req);
        const qual = String(c.ia || '').toLowerCase();
        const entrada = String(c.entrada || '').trim();
        if (!entrada) return responderJson(res, 400, { erro: 'faltou entrada' });
        if (!require('./chats').IAS.includes(qual)) return responderJson(res, 400, { erro: 'IA inválida' });
        const sistema = String(c.sistema || require('./chats').sistemaDoChat(qual));
        const timeoutMs = c.timeoutMs || 100000;
        try {
          if (qual === 'claude') {
            // Limite do plano: avisa em vez de responder pelo DeepSeek sem o dono saber.
            if (limite && Number(limite.voltaEm) > Date.now()) {
              const h = new Date(Number(limite.voltaEm)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
              return responderJson(res, 429, { erro: 'O Claude está no limite do plano e volta às ' + h + '. Use o ChatGPT ou o DeepSeek no seletor.', limiteUso: true, voltaEm: Number(limite.voltaEm) });
            }
            const claude = acharExe();
            if (!claude) return responderJson(res, 503, { erro: 'o Claude não está instalado nesta máquina' });
            const modelo = c.modelo || cfg.modeloChat || 'sonnet';
            const texto = await rasc.perguntarClaudeDireto(claude, modelo, entrada, sistema, { timeoutMs });
            return responderJson(res, 200, { texto, motor: 'claude', modelo });
          }
          if (qual === 'codex') {
            if (!externa.temCodex()) return responderJson(res, 503, { erro: 'o ChatGPT (Codex) não está instalado nesta máquina' });
            return responderJson(res, 200, { texto: await externa.codexTexto(entrada, sistema, timeoutMs), motor: 'codex' });
          }
          if (qual === 'deepseek') {
            if (!externa.temDeepseek()) return responderJson(res, 503, { erro: 'o DeepSeek não está configurado (chave em segredos.json)' });
            const historico = Array.isArray(c.mensagens) && c.mensagens.at(-1)?.role === 'user'
              ? c.mensagens.filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
              : [{ role: 'user', content: entrada }];
            return responderJson(res, 200, { texto: await externa.deepseek([{ role: 'system', content: sistema }, ...historico], { timeoutMs, continuacoes: 0, erroSeTruncar: true }), motor: 'deepseek' });
          }
          return responderJson(res, 400, { erro: 'IA inválida' });
        } catch (e) {
          return responderJson(res, e.limiteUso ? 429 : 500, { erro: e.message, limiteUso: !!e.limiteUso, voltaEm: e.voltaEm || null, transitorio: !!e.transitorio });
        }
      }
      // Lê uma imagem (foto de encarte/promoção) com o Claude, que enxerga a imagem via Read.
      // Modelo: o mais barato (haiku) por padrão; se ele não achar nenhum item, tenta o sonnet
      // uma vez (encarte denso às vezes precisa), e o chamador ainda tem o OCR como reserva.
      if (req.method === 'POST' && url.pathname === '/ler-imagem') {
        const c = await lerCorpo(req);
        const img = String(c.imagem || '').trim();
        if (!img) return responderJson(res, 400, { erro: 'faltou imagem' });
        const claude = acharExe();
        if (!claude) return responderJson(res, 503, { erro: 'Claude não instalado nesta máquina' });
        const prompt = `Abra a imagem "${img}" (use a ferramenta Read) e responda SÓ com JSON, sem texto em volta: {"itens":[{"produto":"nome curto do produto","preco":0}]}. Liste os produtos e preços que aparecem de verdade; se não der para ler, {"itens":[]}. Preço em reais, ex.: 12.90.`;
        const barato = c.modelo || cfg.modeloVisao || 'haiku';
        const forte = cfg.modeloVisaoForte || 'sonnet';
        const perguntar = (modelo) => rasc.perguntarAoClaude(claude, modelo, prompt, 'Você lê encartes de supermercado em fotos e devolve os produtos com preço.', { ferramentas: 'Read', pasta: c.pasta || base, timeoutMs: c.timeoutMs || 180000 });
        try {
          let texto = await perguntar(barato);
          if (!c.modelo && barato !== forte && /"itens"\s*:\s*\[\s*\]/.test(String(texto))) {
            log(`IA: ${barato} não achou item na imagem; tentando ${forte}`);
            texto = await perguntar(forte);
          }
          return responderJson(res, 200, { texto });
        } catch (e) {
          return responderJson(res, e.limiteUso ? 429 : 500, { erro: e.message, limiteUso: !!e.limiteUso, voltaEm: e.voltaEm || null });
        }
      }
      return responderJson(res, 404, { erro: 'rota desconhecida' });
    } catch (e) { return responderJson(res, 400, { erro: e.message }); }
  }

  function iniciar() {
    return new Promise((ok, erro) => {
      servidor = http.createServer((req, res) => { tratar(req, res).catch(() => { try { res.destroy(); } catch { /* já foi */ } }); });
      servidor.on('error', erro);
      servidor.listen(porta, host, () => { portaReal = servidor.address().port; ok({ porta: portaReal, token: chave }); });
    });
  }
  async function fechar() { if (servidor) await new Promise((ok) => servidor.close(() => ok())); servidor = null; }
  return { iniciar, fechar, porta: () => portaReal, token: () => chave };
}

module.exports = { criarIAEstacao, tokenDoBase, PORTA_PADRAO };

if (require.main === module) {
  const base = __dirname;
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(base, 'config.json'), 'utf8')); } catch { /* sem config */ }
  const logar = require('./agentes').registrar({ base, nome: 'ia', arquivo: 'ia.log' });
  // IA_HOST permite a ponte (no S20) pedir a IA desta máquina pela rede local. Padrão: só este PC.
  const host = process.env.IA_HOST || '127.0.0.1';
  const s = criarIAEstacao({ base, cfg, host, log: logar });
  s.iniciar().then(({ porta }) => console.log('Estação de IA em http://' + host + ':' + porta + ' (token em ia/token.txt)')).catch((e) => {
    if (/EADDRINUSE/.test(String(e && e.message))) { console.log('estação de IA: já tem uma rodando.'); process.exit(0); }
    console.error('Não subiu:', e.message); process.exitCode = 1;
  });
  process.on('SIGINT', () => { s.fechar().then(() => process.exit(0)); });
}
