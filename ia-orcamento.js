'use strict';
// T-0232/R6 — Orçamento de IA por canal e cache de intenção.
// Teto diário de chamadas por canal (default conservador) e reaproveitamento da interpretação de
// pedidos idênticos numa janela curta — só para planos SEM ação de escrita (responder/consultar/
// pesquisar): a consulta em si roda de novo, com dado atual; pedido novo nunca serve do cache.
const SEGUROS = new Set(['responder', 'consultar', 'pesquisar']);

function criarOrcamentoIa({ tetoPorCanal = 120, janelaCache = 5 * 60000, agora = Date.now } = {}) {
  let dia = '', porCanal = {};
  const cache = new Map();
  const hoje = () => new Date(agora()).toISOString().slice(0, 10);
  const seguro = (acoes) => Array.isArray(acoes) && acoes.length > 0 && acoes.every((a) => SEGUROS.has(a && a.acao));

  return {
    /** true se o canal ainda pode chamar a IA hoje. */
    podeUsar(canal) {
      if (dia !== hoje()) { dia = hoje(); porCanal = {}; }
      return (porCanal[canal] || 0) < tetoPorCanal;
    },
    registrar(canal) {
      if (dia !== hoje()) { dia = hoje(); porCanal = {}; }
      porCanal[canal] = (porCanal[canal] || 0) + 1;
    },
    contaDoDia(canal) { return dia === hoje() ? (porCanal[canal] || 0) : 0; },
    teto: tetoPorCanal,
    /** Guarda a interpretação só quando o plano é de leitura. */
    lembrar(chave, acoes) { if (seguro(acoes)) cache.set(String(chave), { acoes, em: agora() }); },
    /** Devolve o plano guardado se ainda for jovem e seguro; pedido novo (chave outra) nunca casa. */
    relembrar(chave) {
      const r = cache.get(String(chave));
      return r && agora() - r.em < janelaCache && seguro(r.acoes) ? r.acoes : null;
    },
  };
}

module.exports = { criarOrcamentoIa };
