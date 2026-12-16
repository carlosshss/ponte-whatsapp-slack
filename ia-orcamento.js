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

// R25 — rotas: cada tipo de chamada tem uma ordem de preferência de modelos. Planejar e explicar
// são baratos (econômico primeiro); analisar pede o avançado; interpretar (JSON de ações) segue a
// complexidade. Acima do teto de custo do dia, tudo vai para o econômico. Modelo fora do ar (janela
// de backoff) sai da lista; o padrão é sempre o último recurso.
const ROTAS = {
  planejar: ['economico', 'padrao'],
  explicar: ['economico', 'avancado', 'padrao'],
  analisar: ['avancado', 'economico', 'padrao'],
  interpretar: ['economico', 'avancado', 'padrao'],
  interpretar_complexo: ['avancado', 'economico', 'padrao'],
  revisar: ['forte', 'avancado', 'padrao'],
};
// R34: prazo por rota (a chamada que passa disso conta como falha e vai para o reserva) e níveis de
// execução: local (regras, sem IA), rápido (modelo econômico) e capaz (avançado/forte/padrão).
const TIMEOUT_ROTA = { planejar: 30000, explicar: 60000, analisar: 150000, interpretar: 90000, interpretar_complexo: 150000, revisar: 180000 };
const NIVEL = { economico: 'rapido', avancado: 'capaz', forte: 'capaz', padrao: 'capaz' };
const FALHAS_PARA_ABRIR = 3; // disjuntor: 3 falhas seguidas (mesmo não transitórias) tiram o modelo por uma janela
function provedorDe(modelo) {
  const m = String(modelo || '').toLowerCase();
  if (!m) return 'anthropic';
  if (/deepseek/.test(m)) return 'deepseek';
  if (/gpt|codex|\bo\d|openai/.test(m)) return 'openai';
  if (/mimo|xiaomi/.test(m)) return 'mimo';
  if (/gemini/.test(m)) return 'google';
  return 'anthropic';
}
const TRANSITORIO = /ban|bloque|indispon|timeout|timed out|429|overload|sobrecarg|5\d\d|ECONNRESET|ECONNREFUSED|socket hang up|n[aã]o respondeu/i;

function criarOrcamentoIa({ tetoPorCanal = 0, janelaCache = 5 * 60000, maxEntradas = 200, maxBytes = 200000, janelaIndisponivel = 10 * 60000, estado = null, salvarEstado = () => {}, agora = Date.now, custoDoDia = () => null, tetoCustoDia = () => 0 } = {}) {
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
    /** Todas as chamadas de IA do dia (todas as conversas e canais). */
    totalDoDia() { const e = dados(); return e.dia === hoje() ? Object.values(e.porCanal || {}).reduce((a, b) => a + (Number(b) || 0), 0) : 0; },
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
    /**
     * Ordem de modelos para um tipo de chamada. `modelos`: { economico, avancado, padrao, forte }
     * (nomes; vazio = não configurado). Sem nenhum disponível, devolve o padrão (melhor tentar que parar).
     */
    rota(tipo, modelos = {}) {
      const bruto = custoDoDia(), custo = bruto == null ? NaN : Number(bruto), teto = Number(typeof tetoCustoDia === 'function' ? tetoCustoDia() : tetoCustoDia) || 0;
      const estourou = teto > 0 && Number.isFinite(custo) && custo >= teto;
      const ordem = estourou ? ['economico', 'padrao'] : (ROTAS[tipo] || ROTAS.interpretar);
      const nomes = [...new Set(ordem.map((k) => modelos[k]).filter(Boolean))];
      const vivos = nomes.filter((n) => this.disponivel(n));
      const lista = vivos.length ? vivos : [modelos.padrao || nomes[0] || null];
      return { modelos: lista.length ? lista : [null], economia: estourou, custo: Number.isFinite(custo) ? custo : null, teto };
    },
    /** Resultado de uma chamada: métrica por modelo e rota; erro transitório tira o modelo por uma janela. */
    sucesso(modelo, rota, ms) {
      const e = dados(), k = String(modelo || 'padrao');
      if (e.seguidas) delete e.seguidas[k];
      const m = ((e.modelos = e.modelos || {})[k] = e.modelos[k] || { ok: 0, erro: 0, fallback: 0, rotas: {} });
      m.ok++; m.ultimoOk = agora(); m.rotas[rota] = (m.rotas[rota] || 0) + 1;
      this.registrarLatencia('ia:' + k, ms); this.registrarLatencia('rota:' + rota, ms);
    },
    falha(modelo, rota, erro) {
      const e = dados(), k = String(modelo || 'padrao'), msg = String((erro && erro.message) || erro || '');
      const m = ((e.modelos = e.modelos || {})[k] = e.modelos[k] || { ok: 0, erro: 0, fallback: 0, rotas: {} });
      m.erro++; m.ultimoErro = { em: agora(), rota, motivo: msg.slice(0, 120) };
      const seg = (e.seguidas = e.seguidas || {}); seg[k] = (seg[k] || 0) + 1;
      const abre = (erro && erro.limiteUso) || TRANSITORIO.test(msg) || seg[k] >= FALHAS_PARA_ABRIR;
      if (abre) { this.sairDeServico(k, msg.slice(0, 60)); seg[k] = 0; } // meia-abertura: depois da janela, uma tentativa de prova
      else if (estado) salvarEstado();
      return !!abre;
    },
    /**
     * R34: uma linha por TENTATIVA (provedor, modelo, nível, rota, ms, tokens, custo, motivo). As
     * tentativas de uma mesma chamada têm o mesmo `chamada`; só a última traz `final: true`. Assim um
     * fallback aparece como duas tentativas e um resultado. Tokens/custo ficam null quando o provedor
     * não informa (indisponível ≠ zero).
     */
    tentativa(t) {
      const e = dados();
      const l = (e.tentativas = Array.isArray(e.tentativas) ? e.tentativas : []);
      l.push({ em: agora(), chamada: t.chamada, rota: t.rota, provedor: provedorDe(t.modelo), modelo: t.modelo || 'padrao', nivel: t.nivel || null,
        ordem: t.ordem || 1, ok: !!t.ok, final: !!t.final, ms: Math.round(t.ms || 0), tokens: t.tokens ?? null, custoUsd: t.custoUsd ?? null,
        fallback: (t.ordem || 1) > 1, motivo: t.motivo ? String(t.motivo).slice(0, 120) : null });
      if (l.length > 100) l.splice(0, l.length - 100);
      if (estado) salvarEstado();
    },
    tentativas(n = 20) { return (dados().tentativas || []).slice(-n); },
    usouFallback(modelo) { const e = dados(), k = String(modelo || 'padrao'); const m = ((e.modelos = e.modelos || {})[k] = e.modelos[k] || { ok: 0, erro: 0, fallback: 0, rotas: {} }); m.fallback++; },
    /** Painel/diagnóstico: por modelo (sucessos, erros, fallbacks, p50/p95) e por rota, custo do dia e teto. */
    metricas() {
      const e = dados(), bruto = custoDoDia(), custo = bruto == null ? NaN : Number(bruto);
      const modelos = Object.fromEntries(Object.entries(e.modelos || {}).map(([k, m]) => [k, { ...m, taxaErro: m.ok + m.erro ? Math.round((m.erro / (m.ok + m.erro)) * 100) : 0, latencia: this.percentis('ia:' + k), foraAte: indisponiveis.get(k) > agora() ? indisponiveis.get(k) : null }]));
      const rotas = Object.fromEntries(Object.keys(ROTAS).map((r) => [r, this.percentis('rota:' + r)]).filter(([, v]) => v));
      const ts = e.tentativas || [], porNivel = {};
      for (const t of ts) { const n = (porNivel[t.nivel || 'capaz'] = porNivel[t.nivel || 'capaz'] || { tentativas: 0, falhas: 0 }); n.tentativas++; if (!t.ok) n.falhas++; }
      return { modelos, rotas, porNivel, tentativas: ts.slice(-20), local: this.percentis('local'), custoDoDia: Number.isFinite(custo) ? custo : null, tetoCustoDia: Number(typeof tetoCustoDia === 'function' ? tetoCustoDia() : tetoCustoDia) || 0 };
    },
  };
}

/**
 * Custo do dia (US$) somado do registros/uso.jsonl, no dia de São Paulo. Lê só o fim do arquivo e
 * guarda por 60 s (o celular não relê o histórico inteiro a cada pergunta).
 */
function criarLeitorDeCusto(arquivo, { agora = Date.now } = {}) {
  let cache = { em: 0, dia: '', usd: null };
  return () => {
    const fs = require('node:fs'), H = require('./hora-sp');
    if (agora() - cache.em < 60000 && cache.dia === H.dia(agora())) return cache.usd;
    let usd = 0;
    try {
      const st = fs.statSync(arquivo), ini = Math.max(0, st.size - 2 * 1024 * 1024);
      const fd = fs.openSync(arquivo, 'r'), buf = Buffer.alloc(st.size - ini);
      try { fs.readSync(fd, buf, 0, buf.length, ini); } finally { fs.closeSync(fd); }
      const hoje = H.dia(agora());
      for (const l of buf.toString('utf8').split('\n')) {
        if (!l.startsWith('{')) continue;
        try { const j = JSON.parse(l); if (j && j.t && H.dia(j.t) === hoje) usd += Number(j.usd) || 0; } catch { /* linha cortada */ }
      }
    } catch { usd = null; }
    cache = { em: agora(), dia: H.dia(agora()), usd: usd == null ? null : Math.round(usd * 10000) / 10000 };
    return cache.usd;
  };
}

module.exports = { criarOrcamentoIa, criarLeitorDeCusto, ROTAS, TIMEOUT_ROTA, NIVEL, provedorDe, FALHAS_PARA_ABRIR };
