'use strict';

const { createHash, randomBytes } = require('node:crypto');

const PRAZO = 90000;
// T-0232/R9 (P5): /api/acao e /api/chat/limpar entram na lista de reautenticação.
const ACESSOS = new Set(['/api/reiniciar', '/api/agentes/reiniciar', '/api/chat/publicacoes', '/api/publicacoes/acao', '/api/compras/conexao', '/api/acao', '/api/chat/limpar']);

function sensivel(rota, corpo) {
  return ACESSOS.has(rota) || (rota === '/api/chat' && corpo?.publicar === true) ||
    (rota === '/api/compras' && corpo?.acao === 'autorizar') ||
    (rota === '/api/compras/sincronizar' && ['executar','reconciliar'].includes(corpo?.acao)) ||
    (rota === '/api/compras/editar-externo' && corpo?.acao === 'executar') ||
    (rota === '/api/compras/cupom-externo' && corpo?.acao === 'executar') ||
    (rota === '/api/conversas' && corpo?.acao === 'continuar');
}

function vinculo(rota, corpo) {
  return createHash('sha256').update(JSON.stringify([rota, corpo])).digest('hex');
}

function criarReautenticacao() {
  const pendentes = new Map();

  function conceder(sessao, rota, corpo) {
    const agora = Date.now();
    for (const [id, p] of pendentes) if (p.ate <= agora) pendentes.delete(id);
    const token = randomBytes(24).toString('hex');
    pendentes.set(sessao, { token, acao: vinculo(rota, corpo), ate: agora + PRAZO });
    return token;
  }

  function consumir(sessao, token, rota, corpo) {
    const p = pendentes.get(sessao);
    if (!p || p.ate <= Date.now() || p.token !== token || p.acao !== vinculo(rota, corpo)) return false;
    pendentes.delete(sessao);
    return true;
  }

  return { conceder, consumir, remover: (sessao) => pendentes.delete(sessao) };
}

module.exports = { sensivel, criarReautenticacao };
