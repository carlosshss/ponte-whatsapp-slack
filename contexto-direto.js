'use strict';

// Histórico efêmero para perguntas e pesquisas. Não persiste credenciais, documentos
// nem ações de escrita; o histórico nunca é autorização. Filtro conservador,
// complementar à retenção apenas em RAM.
const SENSIVEL = /\b(?:senhas?|password|passcode|token|secret|api.?key|credencia\w*|pin|cpf|cnpj|rg|pix|cart[aã]o|cvv|c[oó]digo|documento|cofre|endere[cç]o|conta banc[aá]ria|diagn[oó]stico|receita m[eé]dica)\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\d{7,}|(?:\d[ .-]?){11,}/i;
const ERRO = /^(?:⚠️|⏸️|⛔|❓|Não consegui|Não foi possível)/i;
function criarContextoDireto({ agora = Date.now, ttl = 30 * 60000, limite = 6 } = {}) {
  let identidade = null, itens = [];
  function limpar() { itens = []; }
  function selecionar(canal) {
    const id = String(canal || '');
    if (id !== identidade || !id) limpar();
    identidade = id;
  }
  function ler() {
    const corte = agora() - ttl;
    itens = itens.filter((i) => i.em >= corte);
    return identidade ? itens.map(({ pedido, resposta }) => ({ pedido, resposta })) : [];
  }
  function guardar(pedido, acoes, respostas) {
    ler();
    if (!identidade || !Array.isArray(acoes) || !acoes.length || !acoes.every((a) => a.acao === 'responder' || a.acao === 'pesquisar')) return;
    if (!Array.isArray(respostas) || !respostas.length) return;
    const p = String(pedido || ''), r = respostas.map(String).join('\n');
    if (!p.trim() || !r.trim() || SENSIVEL.test(p) || SENSIVEL.test(r) || respostas.some((x) => ERRO.test(String(x).trim()))) return;
    itens.push({ em: agora(), pedido: p.slice(0, 800), resposta: r.slice(0, 1800) });
    itens = itens.slice(-limite);
  }
  return { selecionar, ler, guardar, limpar };
}
module.exports = { criarContextoDireto };
