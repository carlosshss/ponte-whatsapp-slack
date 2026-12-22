'use strict';

const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

const { ROTAS, codigoDaAcao, legenda } = require('./auditoria-nomes');

function criarAuditoria({ estado, salvarEstado, log = () => {} }) {
  const referencias = new WeakMap(), codigos = new WeakMap();
  function correlacionar(req, pedido) {
    if (typeof pedido === 'string' && /^W[1-9]\d*$/.test(pedido)) referencias.set(req, pedido);
  }
  /** Guarda qual ação foi pedida: só o código da lista fixa, nunca o corpo. Não pode atrapalhar o pedido. */
  function anotar(req, corpo) {
    try {
      const codigo = codigoDaAcao(String(req.url).split('?')[0], corpo);
      if (codigo) codigos.set(req, codigo);
    } catch { /* fica sem detalhe */ }
  }
  function observar(req, res) {
    if (req.method !== 'POST') return;
    const rota = String(req.url).split('?')[0];
    if (!Object.prototype.hasOwnProperty.call(ROTAS, rota)) return;
    const id = randomUUID();
    const inicio = performance.now();
    res.setHeader('X-Request-Id', id);
    let gravado = false;
    const gravar = (resultado) => {
      if (gravado) return;
      gravado = true;
      const pedido = referencias.get(req), acao = codigos.get(req);
      const eventos = (estado.auditoriaPainel ||= []);
      eventos.push({ id, rota, em: Date.now(), resultado, duracaoMs: Math.round(performance.now() - inicio),
        ...(acao ? { acao } : {}), ...(pedido ? { pedido } : {}) });
      estado.auditoriaPainel = eventos.slice(-200);
      try { salvarEstado(); } catch { log('! auditoria: não consegui salvar a operação ' + id); }
    };
    res.once('finish', () => gravar(res.statusCode));
    res.once('close', () => gravar(res.writableFinished ? res.statusCode : 499));
  }
  return { observar, anotar, correlacionar, listar: () => (estado.auditoriaPainel || []).slice(-120).reverse().map((i) => ({ ...i, ...legenda(i) })) };
}

module.exports = { criarAuditoria };
