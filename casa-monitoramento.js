'use strict';
// R27 (T-0235): acompanhamento ÚNICO de preços entre o mercado/Casa e a proatividade do balcão.
// Registro canônico por intenção + produto/variante + condição + dono; listar, alterar, pausar,
// retomar e cancelar SEM duplicar. A busca continua sendo do mercado.js (dono da vigia de
// produto): aqui fica a identidade do acompanhamento e o ciclo de vida, para o balcão e a Casa
// falarem do MESMO registro. Nada aqui envia mensagem: o aviso é do mercado, com o transporte
// dele (nos testes, outbox simulado).

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** "abaixo de 12,50" / "menos que 12.50" / "até 12" → alvo numérico para o mercado vigiar. */
function lerCondicao(condicao) {
  const s = norm(condicao);
  if (!s) return { texto: null, alvo: null };
  const n = s.match(/(\d+(?:[.,]\d{1,2})?)/);
  const alvo = n ? Number(n[1].replace(',', '.')) : null;
  return { texto: String(condicao || '').slice(0, 60), alvo: Number.isFinite(alvo) && alvo > 0 && alvo <= 100000 ? alvo : null };
}

function criarMonitoramentoPrecos({ estado = {}, mercado = null, agora = Date.now, avisar = null, log = () => {} } = {}) {
  const M = (estado.casaMonitoramentos = estado.casaMonitoramentos && typeof estado.casaMonitoramentos === 'object' ? estado.casaMonitoramentos : {});
  M.itens = Array.isArray(M.itens) ? M.itens : [];
  M.seq = Number.isFinite(M.seq) ? M.seq : 0;

  const identidade = ({ intencao = 'preco', produto, variante = '', dono = 'dono' }) =>
    'i:' + norm(intencao) + '|p:' + norm(produto) + '|v:' + norm(variante) + '|d:' + norm(dono);
  const chaveCompleta = (r) => r.identidade + '|c:' + norm(r.condicao || '');
  const achar = (ref, dono = null) => {
    const s = String(ref ?? '');
    return M.itens.find((r) => String(r.id) === s || r.chave === s || r.identidade === s)
      || M.itens.find((r) => (!dono || norm(r.dono) === norm(dono)) && norm(r.produto) === norm(ref))
      || null;
  };

  /**
   * Começa (ou reusa) o acompanhamento do produto. Mesmo produto + dono = MESMO registro:
   * pedir de novo com condição diferente só atualiza a condição (alteração visível).
   */
  function acompanhar({ termo = '', produto = null, variante = '', condicao = null, dono = 'dono', marca = '', qtd = null, un = null } = {}) {
    const nome = String(produto || termo || '').trim().slice(0, 80);
    if (!nome) return { ok: false, motivo: 'sem_produto', registro: null };
    const id = identidade({ produto: nome, variante, dono });
    const existente = M.itens.find((r) => r.identidade === id);
    const cond = lerCondicao(condicao);
    if (existente) {
      let alterado = false;
      if (condicao !== null && condicao !== undefined && (existente.condicao || '') !== cond.texto) { existente.condicao = cond.texto; existente.alvo = cond.alvo; alterado = true; }
      if (variante && norm(existente.variante) !== norm(variante)) { existente.variante = String(variante).slice(0, 40); alterado = true; }
      if (alterado) { existente.chave = chaveCompleta(existente); existente.atualizadoEm = agora(); }
      if (existente.estado === 'cancelado') { existente.estado = 'ativo'; alterado = true; }
      return { ok: true, novo: false, alterado, registro: { ...existente } };
    }
    const registro = {
      id: ++M.seq, identidade: id, intencao: 'preco', produto: nome,
      variante: String(variante || '').slice(0, 40), condicao: cond.texto, alvo: cond.alvo,
      dono: String(dono || 'dono').slice(0, 40), estado: 'ativo',
      criadoEm: agora(), atualizadoEm: agora(), mercadoId: null,
    };
    registro.chave = chaveCompleta(registro);
    if (mercado && typeof mercado.acompanhar === 'function') {
      try {
        const item = mercado.acompanhar(nome, { alvo: cond.alvo ?? undefined, marca, qtd, un });
        registro.mercadoId = item && item.id != null ? item.id : null;
      } catch (e) { log('! monitoramento mercado: ' + e.message); }
    }
    M.itens.push(registro);
    return { ok: true, novo: true, alterado: false, registro: { ...registro } };
  }

  function listar({ dono = null, incluirCancelados = false } = {}) {
    return M.itens
      .filter((r) => (!dono || norm(r.dono) === norm(dono)) && (incluirCancelados || r.estado !== 'cancelado'))
      .map((r) => ({ ...r, situacao: r.estado === 'pausado' ? '⏸ pausado' : r.estado === 'cancelado' ? '🗑 cancelado' : 'ativo' }));
  }

  function alterar(ref, mudancas = {}, dono = null) {
    const r = achar(ref, dono);
    if (!r) return { ok: false, motivo: 'nao_encontrado' };
    if (mudancas.condicao !== undefined) {
      const cond = lerCondicao(mudancas.condicao);
      r.condicao = cond.texto; r.alvo = cond.alvo;
      if (mercado && r.mercadoId != null && typeof mercado.definirAlvo === 'function') {
        try { mercado.definirAlvo(r.mercadoId, cond.alvo); } catch (e) { log('! monitoramento alvo: ' + e.message); }
      }
    }
    if (mudancas.variante !== undefined) r.variante = String(mudancas.variante || '').slice(0, 40);
    if (mudancas.produto !== undefined) {
      const novo = String(mudancas.produto || '').trim().slice(0, 80);
      if (novo) r.produto = novo;
    }
    r.identidade = identidade(r);
    r.chave = chaveCompleta(r);
    r.atualizadoEm = agora();
    return { ok: true, registro: { ...r } };
  }

  const mudarEstado = (ref, estado, acaoMercado, dono = null) => {
    const r = achar(ref, dono);
    if (!r) return { ok: false, motivo: 'nao_encontrado' };
    if (acaoMercado && mercado && r.mercadoId != null && typeof mercado[acaoMercado] === 'function') {
      try { mercado[acaoMercado](r.mercadoId); } catch (e) { log('! monitoramento ' + acaoMercado + ': ' + e.message); }
    }
    r.estado = estado;
    r.atualizadoEm = agora();
    return { ok: true, registro: { ...r } };
  };

  const pausar = (ref, dono = null) => mudarEstado(ref, 'pausado', 'pausarProduto', dono);

  function retomar(ref, dono = null) {
    const r = achar(ref, dono);
    if (!r) return { ok: false, motivo: 'nao_encontrado' };
    if (mercado && r.mercadoId != null && typeof mercado.retomarProduto === 'function') {
      try { mercado.retomarProduto(r.mercadoId); } catch (e) { log('! monitoramento retomar: ' + e.message); }
    }
    r.estado = 'ativo'; r.atualizadoEm = agora();
    return { ok: true, registro: { ...r } };
  }

  /** Cancelar TIRA o registro e a vigia do produto (mesma regra da lista da Casa). */
  function cancelar(ref, dono = null) {
    const r = achar(ref, dono);
    if (!r) return { ok: false, motivo: 'nao_encontrado' };
    if (mercado) {
      try {
        if (r.mercadoId != null && typeof mercado.parar === 'function') mercado.parar(r.mercadoId);
        else if (typeof mercado.pararPorNome === 'function') mercado.pararPorNome(r.produto);
      } catch (e) { log('! monitoramento cancelar: ' + e.message); }
    }
    M.itens = M.itens.filter((x) => x !== r);
    return { ok: true, registro: { ...r }, cancelado: true };
  }

  /** Resolve "esse café" / "o café" para o registro de acompanhamento do dono. */
  function porReferencia(texto, dono = null) {
    const { chaveProduto } = require('./util');
    const alvo = chaveProduto(String(texto || ''));
    if (!alvo) return null;
    return listar({ dono }).find((r) => {
      const p = chaveProduto(r.produto);
      return p === alvo || p.includes(alvo) || alvo.includes(p);
    }) || null;
  }

  function texto(dono = null) {
    const lista = listar({ dono });
    if (!lista.length) return '🔎 Nenhum preço sendo acompanhado agora.';
    return ['🔎 *Preços que acompanho*', ...lista.map((r) => '• ' + r.produto + (r.variante ? ' (' + r.variante + ')' : '') + (r.condicao ? ' — condição: ' + r.condicao : '') + (r.estado === 'pausado' ? ' [pausado]' : ''))].join('\n');
  }

  return { acompanhar, listar, alterar, pausar, retomar, cancelar, porReferencia, texto, lerCondicao };
}

module.exports = { criarMonitoramentoPrecos, lerCondicao };
