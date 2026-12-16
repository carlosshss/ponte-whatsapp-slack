'use strict';
// T-0271/R34 — cache curto das LEITURAS de fontes do balcão (não das respostas).
// - chave = canal + fontes + período + filtros + ordenação + página: outra conversa, outro período ou
//   outro filtro nunca reaproveita a leitura;
// - só guarda leitura sem falha (todas as fontes ok ou vazias) e por pouco tempo (90 s): a pergunta
//   repetida logo em seguida não relê o banco, o e-mail e os preços de novo;
// - "atualiza"/"agora" (plano.atualizar) apaga o que havia daquele canal e lê de novo;
// - a resposta continua dizendo quando cada dado foi lido (lidoEm vem da leitura original).
function criarCacheConsultas({ ttl = 90000, max = 30, agora = Date.now } = {}) {
  const mapa = new Map();
  const chave = (canal, fontes, o = {}) => JSON.stringify([String(canal || ''), [...fontes].sort(), o.periodo ? [o.periodo.de, o.periodo.ate, o.periodo.rotulo] : null, o.filtros || {}, o.ordenacao || null, o.pagina || null]);
  const limpa = (estados) => Object.values(estados || {}).every((e) => ['ok', 'vazio'].includes(e && e.estado));
  return {
    chave,
    obter(k) {
      const r = mapa.get(k);
      if (!r) return null;
      if (agora() - r.em >= ttl) { mapa.delete(k); return null; }
      return { ...r.consulta, doCache: true, idadeMs: agora() - r.em };
    },
    guardar(k, consulta) {
      if (!consulta || !limpa(consulta.estados)) return false;
      mapa.delete(k); mapa.set(k, { em: agora(), consulta });
      while (mapa.size > max) mapa.delete(mapa.keys().next().value);
      return true;
    },
    invalidar(canal) {
      let n = 0;
      for (const k of [...mapa.keys()]) if (canal == null || JSON.parse(k)[0] === String(canal)) { mapa.delete(k); n++; }
      return n;
    },
    tamanho: () => mapa.size,
  };
}
module.exports = { criarCacheConsultas };
