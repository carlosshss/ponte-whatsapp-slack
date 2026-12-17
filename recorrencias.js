'use strict';
// R20 (T-0235): compras recorrentes. Configuração por produto (quantidade, embalagem,
// periodicidade, próxima reposição, estoque mínimo, dias de antecedência, loja preferencial,
// ativo/pausado) preservando preferências ao editar. Sugestão com identificador persistente
// por item + data de reposição: recalcular não duplica tarefa, sugestão nem alerta.

const DIA = 86400000;
const ISO = (d) => new Date(d).toISOString().slice(0, 10);

function configurar(X, item, cfg = {}) {
  const e = X && X.estoque ? X.estoque[item] : null;
  if (!e) return { ok: false, motivo: 'item_fora_do_estoque' };
  const qtd = Number(cfg.qtd), aCadaDias = Number(cfg.aCadaDias);
  if (!Number.isFinite(qtd) || qtd <= 0 || qtd > 999) return { ok: false, motivo: 'quantidade_invalida' };
  if (!Number.isFinite(aCadaDias) || !Number.isInteger(aCadaDias) || aCadaDias < 1 || aCadaDias > 365) return { ok: false, motivo: 'periodo_invalido' };
  if (cfg.minimo !== undefined && cfg.minimo !== null && !(Number.isFinite(Number(cfg.minimo)) && Number(cfg.minimo) >= 0 && Number(cfg.minimo) <= 999)) return { ok: false, motivo: 'minimo_invalido' };
  const valData = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return false; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };
  if (cfg.proximaEm !== undefined && cfg.proximaEm !== null && cfg.proximaEm !== '' && !valData(cfg.proximaEm)) return { ok: false, motivo: 'data_invalida' };
  const atual = e.recorrencia || {};
  e.recorrencia = {
    qtd, aCadaDias,
    embalagem: Number(cfg.embalagem) || atual.embalagem || 1,
    proximaEm: cfg.proximaEm ? String(cfg.proximaEm) : (atual.proximaEm || null),
    minimo: Number.isFinite(Number(cfg.minimo)) ? Number(cfg.minimo) : (atual.minimo ?? 1),
    diasAntecedencia: Number.isFinite(Number(cfg.diasAntecedencia)) ? Number(cfg.diasAntecedencia) : (atual.diasAntecedencia ?? 0),
    loja: cfg.loja !== undefined ? String(cfg.loja).slice(0, 30) : (atual.loja || ''),
    ativo: cfg.ativo !== undefined ? !!cfg.ativo : atual.ativo !== false,
  };
  return { ok: true, recorrencia: { ...e.recorrencia } };
}

function pausar(X, item, ativo) {
  const e = X && X.estoque ? X.estoque[item] : null;
  if (!e || !e.recorrencia) return { ok: false, motivo: 'sem_recorrencia' };
  e.recorrencia.ativo = !!ativo;
  return { ok: true, recorrencia: { ...e.recorrencia } };
}

/** Sugestões devidas: ID persistente por item + data (recalcular é idempotente). */
function sugestoes(X, agora = Date.now()) {
  const saida = [];
  for (const [item, e] of Object.entries((X && X.estoque) || {})) {
    const r = e && e.recorrencia;
    if (!r || r.ativo === false || !r.proximaEm) continue;
    const gatilho = Date.parse(r.proximaEm + 'T12:00:00') - (Number(r.diasAntecedencia) || 0) * DIA;
    if (!Number.isFinite(gatilho) || agora < gatilho) continue;
    saida.push({ id: 'rec-' + item + '-' + r.proximaEm, item, qtd: r.qtd, embalagem: r.embalagem || 1,
      proximaEm: r.proximaEm, loja: r.loja || null, minimo: r.minimo ?? 1 });
  }
  return saida.sort((a, b) => a.proximaEm.localeCompare(b.proximaEm) || a.item.localeCompare(b.item, 'pt-BR'));
}

/** Compra feita: avança a próxima reposição em N períodos a partir da data usada. */
function consumirSugestao(X, item, id) {
  const e = X && X.estoque ? X.estoque[item] : null;
  const r = e && e.recorrencia;
  if (!r || !id || id !== 'rec-' + item + '-' + r.proximaEm) return { ok: false, motivo: 'sugestao_desatualizada' };
  const base = Date.parse(r.proximaEm + 'T12:00:00');
  r.proximaEm = ISO(base + r.aCadaDias * DIA);
  return { ok: true, proximaEm: r.proximaEm };
}

function adiar(X, item, dias) {
  const e = X && X.estoque ? X.estoque[item] : null;
  const r = e && e.recorrencia;
  if (!r || !Number.isFinite(Number(dias)) || Number(dias) < 1) return { ok: false, motivo: 'adiamento_invalido' };
  const base = Date.parse((r.proximaEm || ISO(Date.now())) + 'T12:00:00');
  r.proximaEm = ISO(base + Number(dias) * DIA);
  return { ok: true, proximaEm: r.proximaEm };
}

module.exports = { configurar, pausar, sugestoes, consumirSugestao, adiar, DIA };
