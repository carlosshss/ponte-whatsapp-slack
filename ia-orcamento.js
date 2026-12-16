'use strict';
// T-0232/R6+ — orçamento de IA e cache de intenção (correções do dono).
// - teto por canal configurável; ILIMITADO por padrão (0 = sem teto) para o dono.
// - cache isolado por canal/conversa/contexto (a chave traz canal + marcador de contexto).
// - só entra no cache plano de reexecução fresca: 'consultar'/'pesquisar' rodam de novo com dado
//   atual; 'responder' pronto só entra se não trouxer números (informação pode estar desatualizada);
//   plano com escrita nunca entra. Anexos, citações, retomadas e assunto citado ficam fora da
//   consulta (o chamador nem checa o cache nesses casos).
// - expiração efetiva por idade, limpeza automática e teto de memória (entradas e bytes).
// - consumo por canal persiste entre reinícios (estado + salvarEstado injetados).
const REEXECUCAO = new Set(['consultar', 'pesquisar']);

function criarOrcamentoIa({ tetoPorCanal = 0, janelaCache = 5 * 60000, maxEntradas = 200, maxBytes = 200000, estado = null, salvarEstado = () => {}, agora = Date.now } = {}) {
  const interno = { dia: '', porCanal: {} };
  const cache = new Map();
  const dados = () => (estado ? (estado.iaUso = estado.iaUso || { dia: '', porCanal: {} }) : interno);
  const hoje = () => new Date(agora()).toISOString().slice(0, 10);
  const aproveitavel = (acoes) => Array.isArray(acoes) && acoes.length > 0 && acoes.every((a) =>
    REEXECUCAO.has(a && a.acao) || (a && a.acao === 'responder' && typeof a.texto === 'string' && !/\d/.test(a.texto)));
  function renovar() {
    const e = dados();
    if (e.dia !== hoje()) { e.dia = hoje(); e.porCanal = {}; if (estado) salvarEstado(); }
    return e;
  }
  function podarCache() {
    for (const [k, v] of cache) if (agora() - v.em >= janelaCache) cache.delete(k);
    while (cache.size > maxEntradas) cache.delete(cache.keys().next().value);
    let bytes = 0;
    for (const [, v] of cache) bytes += v.bytes;
    while (bytes > maxBytes && cache.size) {
      const k = cache.keys().next().value;
      bytes -= cache.get(k).bytes;
      cache.delete(k);
    }
  }

  return {
    /** true se o canal ainda pode chamar a IA hoje (sem teto configurado, sempre pode). */
    podeUsar(canal) {
      const e = renovar();
      return !tetoPorCanal || (e.porCanal[canal] || 0) < tetoPorCanal;
    },
    registrar(canal) {
      const e = renovar();
      e.porCanal[canal] = (e.porCanal[canal] || 0) + 1;
      if (estado) salvarEstado(); // persiste entre reinícios e publicações
    },
    contaDoDia(canal) { const e = dados(); return e.dia === hoje() ? (e.porCanal[canal] || 0) : 0; },
    teto: tetoPorCanal,
    /** Guarda a interpretação só quando é reaproveitável de forma segura. */
    lembrar(chave, acoes) {
      if (!aproveitavel(acoes)) return;
      podarCache();
      const bytes = JSON.stringify(acoes).length + String(chave).length;
      cache.set(String(chave), { acoes, em: agora(), bytes });
      podarCache();
    },
    /** Devolve o plano guardado se jovem e aproveitável; expirado sai na hora. */
    relembrar(chave) {
      const r = cache.get(String(chave));
      if (!r) return null;
      if (agora() - r.em >= janelaCache) { cache.delete(String(chave)); return null; }
      return aproveitavel(r.acoes) ? r.acoes : null;
    },
  };
}

module.exports = { criarOrcamentoIa };
