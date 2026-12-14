'use strict';

// Histórico curto de consultas. Persistência opcional exclusivamente cifrada;
// o filtro de dados sensíveis é conservador, não uma garantia de anonimização.
// O histórico nunca representa autorização.
const SENSIVEL = /\b(?:senhas?|password|passcode|token|secret|api.?key|credencia\w*|pin|cpf|cnpj|rg|pix|cart[aã]o|cvv|c[oó]digo|documento|cofre|endere[cç]o|conta banc[aá]ria|diagn[oó]stico|receita m[eé]dica)\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\d{7,}|(?:\d[ .-]?){11,}/i;
const ERRO = /^(?:⚠️|⏸️|⛔|❓|Não consegui|Não foi possível)/i;
function criarContextoDireto({ agora = Date.now, ttl = 30 * 60000, limite = 6, armazenamento = null } = {}) {
  const hash = v => require('node:crypto').createHash('sha256').update(String(v)).digest('hex');
  let identidade = null, itens = [], timer = null;
  function persistir() {
    if (timer) clearTimeout(timer);
    timer = null;
    try {
      if (identidade && itens.length) armazenamento?.gravar({ identidade, itens });
      else armazenamento?.limpar();
    } catch { /* memória volátil permanece funcional */ }
    if (itens.length && armazenamento) {
      timer = setTimeout(() => { ler(); }, Math.max(1, itens[0].em + ttl - agora() + 1));
      timer.unref?.();
    }
  }
  try {
    const salvo = armazenamento?.ler();
    if (salvo && /^[a-f0-9]{64}$/.test(salvo.identidade) && Array.isArray(salvo.itens)) {
      identidade = salvo.identidade;
      itens = salvo.itens.filter(i => i && Number.isFinite(i.em) && i.em <= agora() && i.em >= agora()-ttl &&
        typeof i.pedido === 'string' && typeof i.resposta === 'string' && !SENSIVEL.test(i.pedido) && !SENSIVEL.test(i.resposta))
        .sort((a,b)=>a.em-b.em).slice(-limite);
      persistir();
    }
  } catch { /* conteúdo inválido nunca entra no prompt */ }
  function limpar() { itens = []; persistir(); }
  function selecionar(canal) {
    const id = canal ? hash(canal) : '';
    if (id !== identidade || !id) limpar();
    identidade = id;
  }
  function ler() {
    const corte = agora() - ttl;
    const antes = itens.length;
    itens = itens.filter((i) => i.em >= corte);
    if (antes !== itens.length) persistir();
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
    persistir();
  }
  return { selecionar, ler, guardar, limpar };
}
module.exports = { criarContextoDireto };
