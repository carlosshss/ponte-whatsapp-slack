'use strict';
/**
 * Cliente da estação de IA. A ponte chama `perguntar()` e recebe o texto.
 * Erros trazem as marcas que a ponte já entende: limiteUso, voltaEm e transitorio.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');

function tokenDoBase(base) {
  try { return fs.readFileSync(path.join(base, 'ia', 'token.txt'), 'utf8').trim(); } catch { return ''; }
}

// Usa o http do Node e não o fetch: o fetch desiste sozinho se a resposta demora mais de 5 minutos
// (UND_ERR_HEADERS_TIMEOUT) e uma pesquisa longa passa disso. `sinal` (AbortSignal) cancela o pedido:
// a estação percebe a conexão fechada e para o Claude.
function pedir(alvo, chave, caminho, { metodo = 'GET', corpo, timeoutMs = 40000, sinal } = {}) {
  return new Promise((ok, falha) => {
    const url = new URL(alvo + caminho);
    const dados = corpo === undefined ? null : Buffer.from(JSON.stringify(corpo));
    let terminou = false, req = null, timer = null;
    const aoCancelar = () => { try { req && req.destroy(); } catch { /* já fechou */ } fim(falha, Object.assign(new Error('cancelado'), { cancelado: true })); };
    function fim(fn, v) {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      if (sinal) sinal.removeEventListener('abort', aoCancelar);
      fn(v);
    }
    if (sinal && sinal.aborted) return falha(Object.assign(new Error('cancelado'), { cancelado: true }));
    req = http.request({
      hostname: url.hostname, port: url.port, path: url.pathname + url.search, method: metodo, agent: false,
      headers: { 'content-type': 'application/json', 'x-token': chave, ...(dados ? { 'content-length': dados.length } : {}) },
    }, (res) => {
      const partes = [];
      res.on('data', (d) => partes.push(d));
      res.on('error', (e) => fim(falha, e));
      res.on('end', () => {
        let j = {};
        try { j = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { /* sem JSON */ }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          const e = new Error(j.erro || ('estação de IA respondeu ' + res.statusCode));
          e.limiteUso = !!j.limiteUso; e.voltaEm = j.voltaEm || null; e.transitorio = !!j.transitorio;
          return fim(falha, e);
        }
        fim(ok, j);
      });
    });
    timer = setTimeout(() => { try { req.destroy(); } catch { /* já fechou */ } fim(falha, new Error('a estação de IA não respondeu a tempo')); }, timeoutMs);
    if (sinal) sinal.addEventListener('abort', aoCancelar, { once: true });
    req.on('error', (e) => fim(falha, e));
    req.end(dados);
  });
}

async function conectarIA({ base = process.cwd(), url = null, token = null, log = () => {} } = {}) {
  const chave = token || process.env.IA_TOKEN || tokenDoBase(base);
  const alvo = String(url || process.env.IA_URL || 'http://127.0.0.1:3993').replace(/\/$/, '');
  if (!chave) throw new Error('token da estação de IA não encontrado (ia/token.txt)');
  await pedir(alvo, chave, '/status', { timeoutMs: 8000 }).catch((e) => { throw new Error('estação de IA não respondeu em ' + alvo + ': ' + e.message); });
  return {
    url: alvo,
    perguntar: (o) => pedir(alvo, chave, '/perguntar', {
      metodo: 'POST', timeoutMs: (o && o.timeoutMs ? o.timeoutMs : 120000) + 20000,
      corpo: { modelo: o.modelo, entrada: o.entrada, sistema: o.sistema, ferramentas: o.ferramentas, pasta: o.pasta, timeoutMs: o.timeoutMs },
      sinal: o.sinal,
    }).then((j) => j.texto),
    chat: (o) => pedir(alvo, chave, '/chat', {
      metodo: 'POST', timeoutMs: (o.timeoutMs || 100000) + 10000, corpo: o,
    }),
    status: () => pedir(alvo, chave, '/status', { timeoutMs: 8000 }),
    modo: (m) => pedir(alvo, chave, '/modo', { metodo: 'POST', corpo: { modo: m } }),
    liberarLimite: () => pedir(alvo, chave, '/liberar-limite', { metodo: 'POST', corpo: {} }),
  };
}

module.exports = { conectarIA, tokenDoBase };
