'use strict';
// R29 (T-0235): automação confiável da Casa — modelo comum de execução para as rotinas
// (coletores, monitoramentos, avisos). Deduplicação e trava de reentrância por rotina e por
// entidade, retomada após falha ou reinício, timeout por etapa, backoff com trava contra
// tarefa presa, execução parcial sinalizada, cache por identidade/fonte/validade, eventos
// estruturados idempotentes e digest de avisos com outbox INJETADO (nos testes, simulado).
// Nada aqui envia mensagem real: o transporte é sempre o avisar que chegar por injeção.

const DIA = 86400000;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function criarAutomacaoCasa({ estado = {}, salvarEstado = () => {}, agora = Date.now, avisar = null, log = () => {} } = {}) {
  const A = (estado.automacaoCasa = estado.automacaoCasa && typeof estado.automacaoCasa === 'object' ? estado.automacaoCasa : {});
  A.rotinas = A.rotinas && typeof A.rotinas === 'object' ? A.rotinas : {};
  A.eventos = Array.isArray(A.eventos) ? A.eventos : [];
  A.duplicados = Number.isFinite(A.duplicados) ? A.duplicados : 0;
  A.metricas = A.metricas && typeof A.metricas === 'object' ? A.metricas : {};
  A.cache = A.cache && typeof A.cache === 'object' ? A.cache : {};
  A.pausados = A.pausados && typeof A.pausados === 'object' ? A.pausados : {};
  const travas = new Map(); // em memória: trava viva só existe durante a execução

  const estadoDe = (id) => (A.rotinas[id] = A.rotinas[id] || {
    id, execucoes: 0, falhas: 0, tentativas: 0, ultimaEm: null, ultimaDuracao: null, emAndamento: null,
    parcial: false, proximaEm: 0, ultimoErro: null, fontesFalhas: {},
  });

  /** Evento estruturado e idempotente: mesmo tipo + chave no mesmo dia é UM evento. */
  function evento({ tipo, chave, assunto = null, prioridade = 'normal', dados = {}, em = null } = {}) {
    const t = String(tipo || '').slice(0, 40);
    if (!t) return { ok: false, motivo: 'sem_tipo' };
    const chaveDia = t + '|' + String(chave || '') + '|' + new Date((em ?? agora()) - 3 * 3600000).toISOString().slice(0, 10);
    const existente = A.eventos.find((e) => e.chaveDia === chaveDia);
    if (existente) { A.duplicados++; return { ok: true, novo: false, evento: { ...existente } }; }
    const ev = {
      id: 'ev' + (A.eventos.length + 1) + '-' + (em ?? agora()), chaveDia, tipo: t,
      chave: String(chave || '').slice(0, 80), assunto: String(assunto || t).slice(0, 40),
      prioridade: ['alta', 'normal', 'baixa'].includes(prioridade) ? prioridade : 'normal',
      dados, em: em ?? agora(), entregue: false,
    };
    A.eventos.push(ev);
    if (A.eventos.length > 400) {
      let retirar = A.eventos.length - 380;
      A.eventos = A.eventos.filter((e) => !(e.entregue && retirar-- > 0));
    }
    salvarEstado();
    return { ok: true, novo: true, evento: { ...ev } };
  }

  /**
   * Executa uma rotina com trava, timeout por etapa, backoff e retomada. Falha em uma fonte
   * NÃO bloqueia as outras: cada rotina tem seu estado e a próxima execução retoma o trabalho.
   */
  async function executarRotina({ id, fonte = id, executar, timeoutMs = 30000, atrasoMs = 0 } = {}) {
    const r = estadoDe(id);
    const ms = agora();
    if (travas.has(id)) return { ok: false, motivo: 'ja_em_execucao', parcial: r.parcial };
    if (r.proximaEm > ms) return { ok: false, motivo: 'aguardando_backoff', proximaEm: r.proximaEm };
    if (A.pausados[id]) return { ok: false, motivo: 'pausada' };
    travas.set(id, ms);
    r.emAndamento = ms;
    r.tentativas++;
    const comTimeout = Promise.race([
      Promise.resolve().then(() => executar({ agora: ms, fonte })),
      new Promise((_, falha) => { const t = setTimeout(() => falha(new Error('timeout da rotina')), timeoutMs); if (t.unref) t.unref(); }),
    ]);
    const inicio = Date.now();
    try {
      if (atrasoMs > 0) await new Promise((ok) => setTimeout(ok, atrasoMs));
      const resultado = await comTimeout;
      r.execucoes++; r.falhas = 0; r.ultimoErro = null; r.parcial = !!(resultado && resultado.parcial);
      r.proximaEm = 0;
      registrarMetrica(id, { duracao: Date.now() - inicio, sucesso: true, fonte });
      salvarEstado();
      return { ok: true, resultado, parcial: r.parcial };
    } catch (e) {
      r.falhas++; r.ultimoErro = String(e && e.message ? e.message : e).slice(0, 120);
      r.fontesFalhas[fonte] = (r.fontesFalhas[fonte] || 0) + 1;
      // Backoff exponencial com teto de 1 hora; a próxima execução retoma de onde parou.
      r.proximaEm = ms + Math.min(3600000, 30000 * 2 ** Math.min(6, r.falhas - 1));
      registrarMetrica(id, { duracao: Date.now() - inicio, sucesso: false, fonte, erro: r.ultimoErro });
      salvarEstado();
      log('! automacao ' + id + ': ' + r.ultimoErro);
      return { ok: false, motivo: 'falhou', erro: r.ultimoErro, proximaEm: r.proximaEm };
    } finally {
      travas.delete(id);
      r.emAndamento = null;
    }
  }

  /** Trava de reentrância PERDIDA (reinício no meio): marca tarefa presa e libera para retomar. */
  function tarefasPresa(limiteMs = 5 * 60000) {
    const ms = agora();
    return Object.values(A.rotinas).filter((r) => r.emAndamento && ms - r.emAndamento > limiteMs)
      .map((r) => ({ id: r.id, desde: r.emAndamento, atrasadaMs: ms - r.emAndamento }));
  }
  function liberarPresas() {
    for (const p of tarefasPresa(0)) { A.rotinas[p.id].emAndamento = null; A.rotinas[p.id].parcial = true; }
    salvarEstado();
  }

  function registrarMetrica(id, { duracao, sucesso, fonte, erro = null }) {
    const m = (A.metricas[id] = A.metricas[id] || { execucoes: 0, falhas: 0, duracaoTotal: 0, duracaoMax: 0, porFonte: {} });
    m.execucoes++;
    if (sucesso) { m.duracaoTotal += duracao; m.duracaoMax = Math.max(m.duracaoMax, duracao); }
    else { m.falhas++; m.ultimoErro = erro; }
    m.porFonte[fonte] = m.porFonte[fonte] || { execucoes: 0, falhas: 0 };
    m.porFonte[fonte].execucoes++;
    if (!sucesso) m.porFonte[fonte].falhas++;
  }

  /** Cache por identidade + fonte + validade; atualização forçada ignora o cache. */
  async function comCache(chave, validadeMs, fn, { forcar = false } = {}) {
    const ms = agora();
    const c = A.cache[chave];
    if (!forcar && c && ms - c.em < validadeMs) return { ...c.valor, cache: true, lidoEm: c.em };
    const valor = await fn();
    A.cache[chave] = { em: ms, valor: JSON.parse(JSON.stringify(valor ?? null)) };
    salvarEstado();
    return { ...(valor || {}), cache: false, lidoEm: ms };
  }

  /**
   * Digest de avisos: agrupa eventos não entregues por assunto, ordena por prioridade e envia
   * UM resumo pelo outbox injetado. Pausar/retomar por assunto; reexecutar não reenvia o que já
   * foi entregue.
   */
  let emEnvio = false;
  async function digest(opcoes) {
    if (emEnvio) return { novos: 0, texto: null, ocupado: true };
    emEnvio = true;
    try { return await enviarResumo(opcoes); } finally { emEnvio = false; }
  }
  async function enviarResumo({ assuntos = null, limite = 10 } = {}) {
    const pendentes = A.eventos.filter((e) => !e.entregue && !e.emEspera && (!assuntos || assuntos.includes(e.assunto)) && !A.pausados['assunto:' + e.assunto]);
    if (!pendentes.length) return { novos: 0, texto: null };
    const peso = { alta: 0, normal: 1, baixa: 2 };
    pendentes.sort((a, b) => (peso[a.prioridade] - peso[b.prioridade]) || (b.em - a.em));
    const usados = pendentes.slice(0, limite);
    const porAssunto = new Map();
    for (const e of usados) porAssunto.set(e.assunto, [...(porAssunto.get(e.assunto) || []), e]);
    const linhas = [...porAssunto.entries()].map(([assunto, evs]) => '• ' + assunto + ': ' + evs.length + ' (' + evs.map((e) => (e.dados?.nome || e.chave) + ' — ' + (e.tipo === 'ruptura_prevista' ? 'reposição prevista' : e.tipo.replace(/_/g, ' '))).join(', ') + ')');
    const texto = ['📋 *Resumo da casa* (' + usados.length + ' aviso(s))', ...linhas].join('\n');
    let via;
    try { via = await avisar?.(texto); } catch { via = false; }
    if (via === 'em espera') {
      for (const e of usados) e.emEspera = true;
      salvarEstado();
      return { novos: 0, texto, emEspera: true };
    }
    if (![true, 'avisos', 'grupo'].includes(via)) return { novos: 0, texto: null, falha: true };
    for (const e of usados) e.entregue = true;
    salvarEstado();
    return { novos: usados.length, texto };
  }

  const pausarAssunto = (assunto, pausado = true) => { A.pausados['assunto:' + String(assunto)] = !!pausado; salvarEstado(); return !pausado; };
  const pausarRotina = (id, pausada = true) => { A.pausados[String(id)] = !!pausada; salvarEstado(); return !pausada; };

  /** Métricas com fila, sucesso e comparação antes/depois por rotina. */
  function metricas() {
    const ms = agora();
    const rotinas = Object.values(A.rotinas).map((r) => ({
      id: r.id, execucoes: r.execucoes, falhas: r.falhas, tentativas: r.tentativas,
      ultimaEm: r.ultimaEm, ultimaDuracao: r.ultimaDuracao, emAndamento: !!r.emAndamento,
      parcial: r.parcial, fila: r.proximaEm > ms ? r.proximaEm - ms : 0, ultimoErro: r.ultimoErro,
      taxaSucesso: r.tentativas ? Math.round(((r.tentativas - r.falhas) / r.tentativas) * 100) : null,
    }));
    return {
      rotinas, eventos: A.eventos.length, duplicadosEvitados: A.duplicados,
      tarefasPresas: tarefasPresa(), cache: Object.keys(A.cache).length,
      antes: A.metricasAntes || null, agora: A.metricas || {},
    };
  }

  /** Congela a linha de base para comparar antes/depois (latência e repetição de chamadas). */
  function marcarAntes() { A.metricasAntes = JSON.parse(JSON.stringify(A.metricas)); salvarEstado(); return { ...A.metricasAntes }; }

  return { evento, executarRotina, tarefasPresa, liberarPresas, comCache, digest, pausarAssunto, pausarRotina, metricas, marcarAntes, estadoDe };
}

/**
 * Eventos estruturados da Casa a partir do estado atual: ruptura prevista, validade, garantia e
 * manutenção. Cada um vem com tipo, chave estável, assunto e prioridade — a idempotência
 * (tipo + chave + dia) fica por conta de evento().
 */
function eventosDaCasa({ estoque = [], previsao = [], equipamentos = null, agora = Date.now } = {}) {
  const evs = [];
  const faltam = (iso) => Math.round((Date.parse(String(iso) + 'T23:59:59') - agora()) / DIA);
  for (const p of Array.isArray(previsao) ? previsao : []) {
    if (!p || !p.nome) continue;
    const risco = p.estado === 'acabou' || p.estado === 'acabando' || (Number.isFinite(p.duracaoDias) && p.duracaoDias <= 3);
    if (risco && !(p.cobertura && p.comprar === 0)) evs.push({ tipo: 'ruptura_prevista', chave: p.nome, assunto: 'estoque', prioridade: p.estado === 'acabou' ? 'alta' : 'normal', dados: { estado: p.estado ?? null, duracaoDias: p.duracaoDias ?? null } });
  }
  for (const i of Array.isArray(estoque) ? estoque : []) {
    if (!i || !i.nome || !i.validade) continue;
    const dias = faltam(i.validade);
    if (dias <= 7) evs.push({ tipo: 'validade', chave: i.nome + ':' + i.validade, assunto: 'estoque', prioridade: dias < 0 ? 'alta' : 'normal', dados: { validade: i.validade, dias } });
  }
  const v = equipamentos && equipamentos.vencimentos ? equipamentos.vencimentos() : null;
  if (v) {
    for (const g of v.garantiasVencendo || []) evs.push({ tipo: 'garantia', chave: 'g:' + g.id, assunto: 'manutencao', prioridade: 'normal', dados: { ...g } });
    for (const g of v.garantiasVencidas || []) evs.push({ tipo: 'garantia', chave: 'g:' + g.id, assunto: 'manutencao', prioridade: 'alta', dados: { ...g } });
    for (const m of v.preventivasVencidas || []) evs.push({ tipo: 'manutencao', chave: 'm:' + m.id + ':' + m.tipo, assunto: 'manutencao', prioridade: 'alta', dados: { ...m } });
    for (const m of v.preventivasProximas || []) evs.push({ tipo: 'manutencao', chave: 'm:' + m.id + ':' + m.tipo, assunto: 'manutencao', prioridade: 'baixa', dados: { ...m } });
  }
  return evs;
}

module.exports = { criarAutomacaoCasa, eventosDaCasa };
