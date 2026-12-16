'use strict';
// T-0232/R6+/T-0243/R12 — orçamento de IA, cache de intenção, saúde de provedores e latências.
// - teto por canal configurável; ILIMITADO por padrão (0 = sem teto) para o dono.
// - cache: SÓ planos de reexecução (consultar/pesquisar) entram — resposta pronta pode estar
//   desatualizada mesmo sem números, então nunca é reaproveitada. Chave isolada por canal,
//   conversa e contexto (o chamador monta a chave com a impressão do contexto); plano com
//   escrita, anexo, citação ou retomada nunca entra.
// - expiração efetiva, limpeza automática e teto de memória (entradas e bytes).
// - saúde de modelo: erro/limite coloca o modelo de fora por uma janela (fallback não insiste).
// - latências por rota com p50/p95/p99; consumo e erros persistem entre reinícios.
const REEXECUCAO = new Set(['consultar', 'pesquisar']);

function criarOrcamentoIa({ tetoPorCanal = 0, janelaCache = 5 * 60000, maxEntradas = 200, maxBytes = 200000, janelaIndisponivel = 10 * 60000, estado = null, salvarEstado = () => {}, agora = Date.now } = {}) {
  const interno = { dia: '', porCanal: {}, erros: {}, lat: {} };
  const cache = new Map();
  const indisponiveis = new Map(); // modelo -> até quando fica de fora
  const dados = () => (estado ? (estado.iaUso = Object.assign({ dia: '', porCanal: {}, erros: {}, lat: {} }, estado.iaUso)) : interno);
  const hoje = () => require('./hora-sp').dia(agora()); // R25: o dia vira à meia-noite de São Paulo, não às 21h
  const aproveitavel = (acoes) => Array.isArray(acoes) && acoes.length > 0 && acoes.every((a) => REEXECUCAO.has(a && a.acao));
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
    podeUsar(canal) {
      const e = renovar();
      const teto = (typeof tetoPorCanal === 'function' ? Number(tetoPorCanal()) || 0 : tetoPorCanal);
      return !teto || (e.porCanal[canal] || 0) < teto;
    },
    registrar(canal) {
      const e = renovar();
      e.porCanal[canal] = (e.porCanal[canal] || 0) + 1;
      if (estado) salvarEstado();
    },
    contaDoDia(canal) { const e = dados(); return e.dia === hoje() ? (e.porCanal[canal] || 0) : 0; },
    teto: tetoPorCanal,
    lembrar(chave, acoes) {
      if (!aproveitavel(acoes)) return; // só reexecução fresca; resposta pronta nunca
      podarCache();
      const bytes = JSON.stringify(acoes).length + String(chave).length;
      cache.set(String(chave), { acoes, em: agora(), bytes });
      podarCache();
    },
    relembrar(chave) {
      const r = cache.get(String(chave));
      if (!r) return null;
      if (agora() - r.em >= janelaCache) { cache.delete(String(chave)); return null; }
      return aproveitavel(r.acoes) ? r.acoes : null;
    },
    /** Erro/limite tira o modelo de circulação por uma janela: o fallback não insiste. */
    sairDeServico(modelo, motivo = 'erro') {
      indisponiveis.set(String(modelo), agora() + janelaIndisponivel);
      const e = dados();
      e.erros[String(modelo)] = (e.erros[String(modelo)] || 0) + 1;
      if (estado) salvarEstado();
      return motivo;
    },
    disponivel(modelo) {
      const ate = indisponiveis.get(String(modelo));
      return !ate || agora() >= ate;
    },
    /** Latência por rota (ia, busca, balcao...) com p50/p95/p99. */
    registrarLatencia(rota, ms) {
      if (!Number.isFinite(ms) || ms < 0) return;
      const e = dados();
      const l = (e.lat[rota] = e.lat[rota] || []);
      l.push(Math.round(ms));
      if (l.length > 300) l.splice(0, l.length - 300);
      if (estado) salvarEstado();
    },
    percentis(rota) {
      const l = ((dados().lat || {})[rota] || []).slice().sort((a, b) => a - b);
      if (!l.length) return null;
      const p = (q) => l[Math.min(l.length - 1, Math.floor(q * l.length))];
      return { n: l.length, p50: p(0.5), p95: p(0.95), p99: p(0.99) };
    },
    errosPorModelo() { return { ...(dados().erros || {}) }; },
  };
}

module.exports = { criarOrcamentoIa };
