'use strict';

const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

const ACOES = new Set(['/api/login', '/api/sair', '/api/acao', '/api/agenda', '/api/conversas', '/api/compras',
  '/api/notificacoes', '/api/tarefas/cancelar', '/api/memoria', '/api/avisos', '/api/opcoes', '/api/ia', '/api/melhorias', '/api/reiniciar', '/api/agentes/reiniciar', '/api/chat/publicacoes']);

function criarAuditoria({ estado, salvarEstado, log = () => {} }) {
  function observar(req, res) {
    if (req.method !== 'POST') return;
    const rota = String(req.url).split('?')[0];
    if (!ACOES.has(rota)) return;
    const id = randomUUID();
    const inicio = performance.now();
    res.setHeader('X-Request-Id', id);
    res.once('finish', () => {
      const eventos = (estado.auditoriaPainel ||= []);
      eventos.push({ id, rota, em: Date.now(), resultado: res.statusCode, duracaoMs: Math.round(performance.now() - inicio) });
      estado.auditoriaPainel = eventos.slice(-200);
      try { salvarEstado(); } catch { log('! auditoria: não consegui salvar a operação ' + id); }
    });
  }
  return { observar, listar: () => (estado.auditoriaPainel || []).slice(-120).reverse() };
}

module.exports = { criarAuditoria };
