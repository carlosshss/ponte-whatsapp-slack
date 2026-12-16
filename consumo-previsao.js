'use strict';
// R10 (T-0235): previsão de consumo e reposição da Casa. Usa o histórico real de uso e de
// compras do estoque, conta o que já está a caminho e estima quando o produto acaba.
// Estimativa honesta: sem histórico suficiente não existe previsão — nunca número inventado.

const { chaveProduto } = require('./util');
const DIA = 86400000;

/** Taxa de consumo em unidades por dia, só com dados de verdade (usos ou ciclos de compra). */
function taxaDe(item) {
  const usos = (Array.isArray(item.usos) ? item.usos : [])
    .filter((u) => u && Number.isFinite(u.em) && Number.isFinite(u.qtd) && u.qtd > 0)
    .sort((a, b) => a.em - b.em);
  if (usos.length >= 2) {
    const span = (usos[usos.length - 1].em - usos[0].em) / DIA;
    const total = usos.reduce((s, u) => s + u.qtd, 0);
    if (span > 0 && total > 0) {
      return { taxa: total / Math.max(1, span),
        confianca: usos.length >= 4 && span >= 7 ? 'alta' : span >= 2 ? 'media' : 'baixa', fonte: 'uso' };
    }
  }
  const compras = (Array.isArray(item.histCompras) ? item.histCompras : []).filter((em) => Number.isFinite(em)).sort((a, b) => a - b);
  if (compras.length >= 2) {
    const span = (compras[compras.length - 1] - compras[0]) / DIA;
    const ciclo = span / (compras.length - 1);
    if (span >= 7 && ciclo >= 1) return { taxa: 1 / ciclo, confianca: compras.length >= 3 ? 'media' : 'baixa', fonte: 'compras' };
  }
  return null;
}

/** Estimativa de um item: duração, data de término, data de reposição e quanto comprar. */
function estimar(item, { agora = Date.now(), aCaminho = 0, diasAlvo = 30 } = {}) {
  const t = taxaDe(item);
  if (!t || !Number.isFinite(item.qtd)) return null;
  const disponivel = Math.max(0, item.qtd) + Math.max(0, aCaminho);
  const minimo = Number.isFinite(item.minimo) ? item.minimo : 1;
  const duracaoDias = disponivel / t.taxa;
  const ateMinimo = Math.max(0, (disponivel - minimo) / t.taxa);
  return {
    nome: item.nome, estado: item.estado || null, essencial: !!item.essencial, aCaminho: Math.max(0, aCaminho),
    confianca: t.confianca, fonte: t.fonte, taxaDia: Math.round(t.taxa * 10000) / 10000,
    duracaoDias: Math.round(duracaoDias * 10) / 10,
    terminaEm: new Date(agora + duracaoDias * DIA).toISOString().slice(0, 10),
    reposicaoEm: new Date(agora + ateMinimo * DIA).toISOString().slice(0, 10),
    sugerido: Math.max(1, Math.ceil(t.taxa * diasAlvo - disponivel + minimo)),
  };
}

/** Previsões dos itens: essenciais primeiro e depois pelo que acaba antes. */
function prever(itens, { agora = Date.now(), aCaminhoPorNome = new Map(), diasAlvo = 30 } = {}) {
  const saida = [];
  for (const item of itens || []) {
    const e = estimar(item, { agora, aCaminho: aCaminhoPorNome.get(chaveProduto(item.nome)) || 0, diasAlvo });
    if (e) saida.push(e);
  }
  return saida.sort((a, b) => Number(b.essencial) - Number(a.essencial) || a.duracaoDias - b.duracaoDias);
}

module.exports = { taxaDe, estimar, prever };
