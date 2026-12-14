'use strict';

const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

const ACOES = new Set(['/api/login', '/api/sair', '/api/acao', '/api/agenda', '/api/conversas', '/api/compras',
  '/api/notificacoes', '/api/tarefas/cancelar', '/api/memoria', '/api/avisos', '/api/opcoes', '/api/ia', '/api/melhorias', '/api/reiniciar', '/api/agentes/reiniciar', '/api/chat/publicacoes',
  '/api/chat', '/api/chat/limpar', '/api/reautenticar', '/api/senha', '/api/compras/frete', '/api/compras/pedido-loja', '/api/compras/conexao']);

function criarAuditoria({ estado, salvarEstado, log = () => {} }) {
  const referencias = new WeakMap();
  function correlacionar(req, pedido) {
    if (typeof pedido === 'string' && /^W[1-9]\d*$/.test(pedido)) referencias.set(req, pedido);
  }
  function observar(req, res) {
    if (req.method !== 'POST') return;
    const rota = String(req.url).split('?')[0];
    if (!ACOES.has(rota)) return;
    const id = randomUUID();
    const inicio = performance.now();
    res.setHeader('X-Request-Id', id);
    let gravado = false;
    const gravar = (resultado) => {
      if (gravado) return;
      gravado = true;
      const pedido = referencias.get(req);
      const eventos = (estado.auditoriaPainel ||= []);
      eventos.push({ id, rota, em: Date.now(), resultado, duracaoMs: Math.round(performance.now() - inicio),
        ...(pedido ? { pedido } : {}) });
      estado.auditoriaPainel = eventos.slice(-200);
      try { salvarEstado(); } catch { log('! auditoria: não consegui salvar a operação ' + id); }
    };
    res.once('finish', () => gravar(res.statusCode));
    res.once('close', () => gravar(res.writableFinished ? res.statusCode : 499));
  }
  return { observar, correlacionar, listar: () => (estado.auditoriaPainel || []).slice(-120).reverse() };
}

module.exports = { criarAuditoria };
