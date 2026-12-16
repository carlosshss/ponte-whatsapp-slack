'use strict';
// R26 (T-0235): tarefas domésticas recorrentes — checklist, vencimento, conclusão,
// reagendamento e histórico. O alerta tem ID persistente por tarefa + vencimento: reexecutar
// (inclusive após reinício) não duplica alerta, tarefa nem sugestão. A conclusão aceita
// eventoId e o mesmo acontecimento nunca é registrado duas vezes.

const { somarMeses } = require('./equipamentos');

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const limpar = (x, max) => String(x ?? '').replace(/[\u0000-\u001f*_~]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** Hoje no fuso America/Sao_Paulo (UTC-03:00, sem horário de verão desde 2019). */
const hojeSP = (ms) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10);
const dm = (iso) => (String(iso || '').length === 10 ? iso.split('-').reverse().join('/') : '');
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);

function normalizarTarefas(estado) {
  const T = (estado.tarefasCasa = estado.tarefasCasa && typeof estado.tarefasCasa === 'object' ? estado.tarefasCasa : {});
  T.itens = Array.isArray(T.itens) ? T.itens : [];
  T.seq = Number.isFinite(T.seq) ? T.seq : 0;
  T.alertas = T.alertas && typeof T.alertas === 'object' && !Array.isArray(T.alertas) ? T.alertas : {};
  T.eventos = Array.isArray(T.eventos) ? T.eventos : [];
  return T;
}

/** Estado da tarefa no dia de referência. */
function situacao(t, hoje) {
  if (t.pausada) return 'pausada';
  if (!t.vencimento) return t.concluidaEm ? 'concluida' : 'sem_vencimento';
  const dias = diasEntre(hoje, t.vencimento);
  if (dias < 0) return 'vencida';
  if (dias === 0) return 'vence_hoje';
  return 'pendente';
}

/** Lista pura (sem criar nada): usada pelo painel e pela fábrica. Aceita instante ou relógio. */
function listarDe(estado, { agora = Date.now } = {}) {
  const T = normalizarTarefas(estado);
  const hoje = hojeSP(typeof agora === 'function' ? agora() : agora);
  return T.itens.map((t) => {
    const dias = t.vencimento ? diasEntre(hoje, t.vencimento) : null;
    return {
      id: t.id, titulo: t.titulo, vencimento: t.vencimento, dias,
      situacao: situacao(t, hoje),
      checklist: (t.checklist || []).map((c) => ({ ...c })),
      feitos: (t.checklist || []).filter((c) => c.feito).length,
      totalChecklist: (t.checklist || []).length,
      intervaloDias: t.intervaloDias ?? null, intervaloMeses: t.intervaloMeses ?? null,
      recorrente: !!(t.intervaloDias || t.intervaloMeses),
      responsavel: t.responsavel || '', obs: t.obs || '',
      ultimaConclusao: t.concluidaEm || null,
      historico: (t.historico || []).slice(-5).reverse().map((h) => ({ ...h })),
      totalHistorico: (t.historico || []).length,
    };
  }).sort((a, b) => (a.vencimento || '9999').localeCompare(b.vencimento || '9999'));
}

function criarTarefasCasa({ estado = {}, salvarEstado = () => {}, agora = Date.now, avisar = null } = {}) {
  const T = normalizarTarefas(estado);
  const erro = (texto) => ({ ok: false, texto });
  const bom = (texto, extra = {}) => ({ ok: true, texto, ...extra });
  const achar = (id) => T.itens.find((t) => t.id === Number(id)) || null;

  function criar({ titulo, checklist = [], intervaloDias = null, intervaloMeses = null, vencimento = null, alertaDias = 3, responsavel = '', obs = '' } = {}) {
    const n = limpar(titulo, 80);
    if (!n) return erro('Informe o título da tarefa.');
    if (T.itens.some((t) => t.titulo.toLowerCase() === n.toLowerCase())) return erro('Já existe uma tarefa com esse nome.');
    const dias = intervaloDias === null || intervaloDias === undefined || String(intervaloDias).trim() === '' ? null : Number(intervaloDias);
    const meses = intervaloMeses === null || intervaloMeses === undefined || String(intervaloMeses).trim() === '' ? null : Number(intervaloMeses);
    if (dias !== null && (!Number.isFinite(dias) || dias < 1 || dias > 365)) return erro('Intervalo em dias deve ser de 1 a 365.');
    if (meses !== null && (!Number.isFinite(meses) || meses < 1 || meses > 60)) return erro('Intervalo em meses deve ser de 1 a 60.');
    const venc = DATA.test(String(vencimento || '')) ? vencimento : null;
    if (vencimento && !venc) return erro('Data de vencimento inválida.');
    const alerta = Number(alertaDias);
    const t = {
      id: ++T.seq, titulo: n,
      checklist: (Array.isArray(checklist) ? checklist : []).slice(0, 20).map((c) => ({ texto: limpar(typeof c === 'string' ? c : c && c.texto, 80), feito: false })).filter((c) => c.texto),
      intervaloDias: dias, intervaloMeses: meses, vencimento: venc,
      alertaDias: Number.isFinite(alerta) && alerta >= 0 ? Math.trunc(alerta) : 3,
      responsavel: limpar(responsavel, 40), obs: limpar(obs, 120),
      pausada: false, concluidaEm: null, criadoEm: agora(), historico: [],
    };
    T.itens.push(t); salvarEstado();
    return bom(t.titulo + ' criada.' + (t.vencimento ? ' Vence em ' + dm(t.vencimento) + '.' : ''), { id: t.id });
  }

  function editar(id, dados = {}) {
    const t = achar(id);
    if (!t) return erro('Tarefa não encontrada.');
    if (dados.titulo !== undefined) {
      const n = limpar(dados.titulo, 80);
      if (!n) return erro('Informe o título da tarefa.');
      if (T.itens.some((x) => x !== t && x.titulo.toLowerCase() === n.toLowerCase())) return erro('Já existe uma tarefa com esse nome.');
      t.titulo = n;
    }
    // Preferências preservadas: só o que chega explícito muda.
    for (const campo of ['responsavel', 'obs']) if (dados[campo] !== undefined) t[campo] = limpar(dados[campo], campo === 'obs' ? 120 : 40);
    if (dados.intervaloDias !== undefined) t.intervaloDias = Number(dados.intervaloDias) || null;
    if (dados.intervaloMeses !== undefined) t.intervaloMeses = Number(dados.intervaloMeses) || null;
    if (dados.alertaDias !== undefined) t.alertaDias = Number(dados.alertaDias) || 0;
    if (dados.vencimento !== undefined) {
      if (dados.vencimento && !DATA.test(String(dados.vencimento))) return erro('Data de vencimento inválida.');
      t.vencimento = dados.vencimento || null;
    }
    if (Array.isArray(dados.checklist)) {
      const anteriores = new Map((t.checklist || []).map((c) => [c.texto, c.feito]));
      t.checklist = dados.checklist.slice(0, 20).map((c) => ({ texto: limpar(typeof c === 'string' ? c : c && c.texto, 80), feito: anteriores.get(limpar(typeof c === 'string' ? c : c && c.texto, 80)) || false })).filter((c) => c.texto);
    }
    salvarEstado();
    return bom(t.titulo + ' atualizada.');
  }

  /** Conclusão idempotente por eventoId; recorrência avança UM ciclo por acontecimento. */
  function concluir(id, { em = null, obs = '', eventoId = null } = {}) {
    const t = achar(id);
    if (!t) return erro('Tarefa não encontrada.');
    const ev = eventoId ? String(eventoId).slice(0, 60) : null;
    if (ev && T.eventos.some((e) => e.eventoId === ev)) return bom('Essa conclusão já estava registrada.', { repetido: true, id: t.id });
    const data = DATA.test(String(em || '')) ? em : hojeSP(agora());
    if (t.intervaloDias || t.intervaloMeses) {
      const base = t.vencimento && t.vencimento > data ? t.vencimento : data;
      t.vencimento = t.intervaloMeses ? somarMeses(base, t.intervaloMeses) : somaDias(base, t.intervaloDias);
    } else {
      t.vencimento = null; t.concluidaEm = data;
    }
    for (const c of t.checklist || []) c.feito = false;
    t.historico = [...(t.historico || []), { tipo: 'conclusao', em: data, obs: limpar(obs, 120), ...(ev ? { eventoId: ev } : {}) }].slice(-50);
    T.eventos.push({ ...(ev ? { eventoId: ev } : { eventoId: 'auto:' + t.id + ':' + data + ':' + t.historico.length }), tipo: 'conclusao', tarefa: t.id, em: data });
    if (T.eventos.length > 400) T.eventos.splice(0, T.eventos.length - 380);
    salvarEstado();
    return bom('✅ ' + t.titulo + ' concluída em ' + dm(data) + '.' + (t.vencimento ? ' Próxima em ' + dm(t.vencimento) + '.' : ' Sem recorrência: tarefa encerrada.'), { repetido: false, id: t.id, proximaEm: t.vencimento });
  }

  function reagendar(id, { para, obs = '' } = {}) {
    const t = achar(id);
    if (!t) return erro('Tarefa não encontrada.');
    if (!DATA.test(String(para || ''))) return erro('Data inválida para reagendar.');
    const anterior = t.vencimento;
    t.vencimento = para;
    t.historico = [...(t.historico || []), { tipo: 'reagendamento', em: hojeSP(agora()), de: anterior, para, obs: limpar(obs, 120) }].slice(-50);
    salvarEstado();
    return bom(t.titulo + ' reagendada para ' + dm(para) + '.');
  }

  function pausar(id, pausada = true) {
    const t = achar(id);
    if (!t) return erro('Tarefa não encontrada.');
    t.pausada = !!pausada; salvarEstado();
    return bom(t.titulo + (t.pausada ? ' pausada.' : ' retomada.'));
  }

  function marcarChecklist(id, indice, feito = true) {
    const t = achar(id);
    if (!t) return erro('Tarefa não encontrada.');
    const c = (t.checklist || [])[Number(indice)];
    if (!c) return erro('Item do checklist não encontrado.');
    c.feito = !!feito; salvarEstado();
    return bom((c.feito ? '☑ ' : '☐ ') + c.texto);
  }

  function remover(id) {
    const antes = T.itens.length;
    T.itens = T.itens.filter((t) => t.id !== Number(id));
    if (T.itens.length === antes) return erro('Tarefa não encontrada.');
    salvarEstado();
    return bom('Tarefa removida.');
  }

  /**
   * Alertas de vencimento com ID persistente (tarefa + vencimento): rodar de novo — inclusive
   * depois de reinício — não reenvia. O envio é injetado: nos testes, outbox simulado.
   */
  async function processar({ agora: ms = agora() } = {}) {
    const instanteMs = typeof ms === 'function' ? ms() : ms;
    const hoje = hojeSP(instanteMs);
    const novos = [];
    for (const t of T.itens) {
      if (t.pausada || !t.vencimento) continue;
      const dias = diasEntre(hoje, t.vencimento);
      if (dias > t.alertaDias) continue;
      const chave = 'tarefa:' + t.id + ':' + t.vencimento;
      if (T.alertas[chave]) continue;
      T.alertas[chave] = hojeSP(instanteMs);
      novos.push({ chave, texto: (dias < 0 ? '🔴 ' + t.titulo + ' está vencida desde ' + dm(t.vencimento) + '.' : dias === 0 ? '⏰ ' + t.titulo + ' vence hoje.' : '📋 ' + t.titulo + ' vence em ' + dm(t.vencimento) + ' (' + dias + ' dias).') });
    }
    if (novos.length) salvarEstado();
    if (novos.length && typeof avisar === 'function') {
      try { await avisar(novos.map((n) => n.texto).join('\n')); }
      catch { /* outbox indisponível: o alerta fica registrado e sai na próxima */ }
    }
    return { novos: novos.length, total: T.itens.length, textos: novos.map((n) => n.texto) };
  }

  function textoTarefas() {
    const lista = listarDe(estado, { agora: agora() }).filter((t) => t.situacao !== 'concluida');
    if (!lista.length) return '📋 Nenhuma tarefa doméstica aberta.';
    return ['📋 *Tarefas da casa*', ...lista.slice(0, 10).map((t) => {
      const quando = t.vencimento ? (t.dias < 0 ? 'vencida em ' + dm(t.vencimento) : t.dias === 0 ? 'vence hoje' : 'em ' + dm(t.vencimento)) : 'sem data';
      return '• ' + t.titulo + ' — ' + quando + (t.recorrente ? ' (recorrente)' : '') + (t.totalChecklist ? ' [' + t.feitos + '/' + t.totalChecklist + ']' : '');
    })].join('\n');
  }

  return { criar, editar, concluir, reagendar, pausar, marcarChecklist, remover, processar, textoTarefas, achar, listar: (opcoes = {}) => listarDe(estado, { agora: agora(), ...opcoes }) };
}

const somaDias = (iso, dias) => new Date(Date.parse(iso + 'T12:00:00Z') + Number(dias) * 86400000).toISOString().slice(0, 10);

module.exports = { criarTarefasCasa, listarDe, situacao };
