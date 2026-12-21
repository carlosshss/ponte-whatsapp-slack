'use strict';
// Ranking e cálculo de preço da Casa (f01 etapa 5 / UX54). Uma função só decide "qual é o melhor" e "quanto custa",
// para apps-casa, painel, textos do WhatsApp, cesta e comparação de compras. Entra só o que o contrato da etapa 4
// (compatibilidade.js) diz que é o mesmo produto: exato e mesma_base. O resto não disputa preço.
// Valores em CENTAVOS inteiros. Ausência não é zero: frete desconhecido é "a confirmar", nunca grátis.
const M = require('./medida-preco');

const centavos = (v) => {
  if (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) return null;
  const e = Math.round(Number(`${Number(v)}e2`)); // 1.005 → 101 (sem o erro de ponto flutuante de 1.005 * 100)
  return Number.isFinite(e) ? e : Math.round(Number(v) * 100);
};
const reaisDe = (c) => (c == null ? null : c / 100);

/** Frete: 0 = grátis, positivo soma, null/undefined/inválido = a confirmar (nunca vira zero). */
function freteDe(p) {
  const f = p && p.frete;
  if (f === null || f === undefined || f === '' || !Number.isFinite(Number(f)) || Number(f) < 0) return { estado: 'a_confirmar', centavos: null };
  const c = centavos(f);
  return c === 0 ? { estado: 'gratis', centavos: 0 } : { estado: 'conhecido', centavos: c };
}

/**
 * Promoção condicional: o preço só vale se a condição for cumprida. Devolve null (sem condição) ou
 * { tipo, texto, leve?, pague?, minimo? }. "no app" é só informativo: todas as leituras já são dos apps.
 */
function condicaoDe(p) {
  const t = String(`${(p && p.condicao) || ''} ${(p && p.produto) || ''}`).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const lp = t.match(/leve\s*(\d+)\s*(?:e\s*)?pague\s*(\d+)/);
  if (lp && Number(lp[1]) > Number(lp[2]) && Number(lp[2]) > 0) return { tipo: 'leve_pague', leve: Number(lp[1]), pague: Number(lp[2]), texto: `leve ${lp[1]} pague ${lp[2]}` };
  const min = t.match(/acima de\s*(?:r\$)?\s*(\d+(?:[.,]\d+)?)/);
  if (min) return { tipo: 'minimo', minimo: centavos(min[1].replace(',', '.')), texto: `acima de R$ ${min[1]}` };
  if (/primeiro pedido|clube|assinante|prime\b|cupom|cartao|app exclusivo/.test(t)) return { tipo: 'nao_verificavel', texto: (p.condicao || 'condição da loja') };
  if (/\b(?:no|pelo) app\b/.test(t)) return { tipo: 'no_app', texto: 'no app' };
  return null;
}

/**
 * Cálculo de uma oferta: preço do pacote, tamanho, preço unitário (por kg, L ou un), quantos pacotes a necessidade pede,
 * custo para a necessidade e total com frete (só quando o frete é conhecido). necessidade: { qtd, base } (g, ml ou un).
 */
function avaliarOferta(p, { necessidade = null, pacotes: pacotesDados = null } = {}) {
  const preco = centavos(p.preco);
  const med = M.lerMedida(p.produto || '');
  const unit = M.precoPorMedida(p.preco, med);
  const tamanho = med.base ? med.qtd : (med.pacote > 1 ? med.pacote : null);   // total do anúncio na base (kit já multiplicado)
  const base = med.base || (med.pacote > 1 ? 'un' : null);
  const kit = p.kit === true || med.kit === true;
  let pacotes = 1, semNecessidade = true;
  if (Number(pacotesDados) >= 1) { pacotes = Math.floor(Number(pacotesDados)); semNecessidade = false; }
  else if (necessidade && necessidade.qtd > 0 && tamanho && necessidade.base === base) { pacotes = Math.max(1, Math.ceil(necessidade.qtd / tamanho - 1e-9)); semNecessidade = false; }
  const cond = condicaoDe(p);
  let custo = preco == null ? null : pacotes * preco, condicaoAplicada = true;
  if (custo != null && cond) {
    if (cond.tipo === 'leve_pague') {
      if (pacotes >= cond.leve) custo = (Math.floor(pacotes / cond.leve) * cond.pague + (pacotes % cond.leve)) * preco; else condicaoAplicada = false;
    } else if (cond.tipo === 'minimo') condicaoAplicada = custo >= cond.minimo;
    else if (cond.tipo === 'nao_verificavel') condicaoAplicada = false;
  }
  const frete = freteDe(p);
  const total = custo != null && frete.centavos != null ? custo + frete.centavos : null;
  // kit só quando a quantidade justifica: precisa de, no mínimo, a quantidade do kit
  const kitJustificado = !kit || (necessidade && base === 'un' && tamanho && necessidade.qtd >= tamanho) || false;
  return {
    preco, tamanho, base, kit, kitJustificado, pacotes, semNecessidade, custo, frete, total,
    unitario: unit ? { centavos: Math.round(unit.valor * 100), base: unit.base, rotulo: unit.rotulo } : null,
    condicao: cond, condicaoAplicada, condicional: !!cond && cond.tipo !== 'no_app' && !condicaoAplicada,
  };
}

/** Unitário efetivo em centavos: considera a promoção cumprida e o frete conhecido (frete desconhecido nunca é somado como zero para vencer). */
const unitarioFinal = (c) => {
  if (!c.custo || !c.preco || !c.pacotes) return c.unitario.centavos;
  const extra = c.condicional ? c.pacotes * c.preco : c.custo;
  return Math.round(c.unitario.centavos * (extra + (c.frete.centavos || 0)) / (c.pacotes * c.preco));
};
const chaveDesempate = (p) => `${String(p.loja || '')}|${String(p.produto || '')}|${String(p.url || p.link || '')}`;
/** Ordem do ranking: kit sem justificativa e condição não cumprida depois; frete conhecido antes do desconhecido;
 *  menor preço unitário (centavos); depois menor custo; desempate determinístico por loja e título. */
function compararAvaliadas(a, b) {
  const ra = a.calculo, rb = b.calculo;
  return (Number(ra.kit && !ra.kitJustificado) - Number(rb.kit && !rb.kitJustificado))
    || (Number(ra.condicional) - Number(rb.condicional))
    || (Number(ra.frete.estado === 'a_confirmar') - Number(rb.frete.estado === 'a_confirmar'))
    || ((ra.unitario && rb.unitario && ra.unitario.base === rb.unitario.base) ? unitarioFinal(ra) - unitarioFinal(rb) : 0)
    || (ra.total ?? ra.custo) - (rb.total ?? rb.custo)
    || (ra.preco - rb.preco)
    || (chaveDesempate(a.oferta) < chaveDesempate(b.oferta) ? -1 : chaveDesempate(a.oferta) > chaveDesempate(b.oferta) ? 1 : 0);
}

/**
 * Ordena ofertas já compatíveis com o item. Só vale o que tem preço positivo. Devolve [{ oferta, calculo, posicao }].
 * Oferta sem medida não compete por unitário com oferta medida (5 g não é comparado com 1 kg pelo preço bruto):
 * quando há medidas, só as da mesma base disputam; as demais ficam no fim, "a conferir".
 */
function ordenar(ofertas, { necessidade = null, base = null } = {}) {
  const todas = (ofertas || []).filter((p) => p && centavos(p.preco) > 0).map((oferta) => ({ oferta, calculo: avaliarOferta(oferta, { necessidade }) }));
  const medidas = todas.filter((x) => x.calculo.unitario);
  let baseAlvo = base;
  if (!baseAlvo && medidas.length) { const v = {}; for (const x of medidas) v[x.calculo.unitario.base] = (v[x.calculo.unitario.base] || 0) + 1; baseAlvo = Object.keys(v).sort((a, b) => v[b] - v[a] || (a < b ? -1 : 1))[0]; }
  const disputa = baseAlvo ? medidas.filter((x) => x.calculo.unitario.base === baseAlvo) : todas;
  const fora = todas.filter((x) => !disputa.includes(x));
  disputa.sort(compararAvaliadas);
  fora.sort((a, b) => (Number(a.calculo.kit) - Number(b.calculo.kit)) || (a.calculo.preco - b.calculo.preco) || (chaveDesempate(a.oferta) < chaveDesempate(b.oferta) ? -1 : 1));
  return [...disputa, ...fora].map((x, i) => ({ ...x, posicao: i + 1, aConferir: disputa.indexOf(x) < 0 }));
}

/** A melhor oferta (ou null): a primeira do ranking que disputa de verdade. */
function escolher(ofertas, opcoes = {}) {
  const r = ordenar(ofertas, opcoes);
  return (r[0] && (!r[0].aConferir || !r.some((x) => !x.aConferir)) ? r[0].oferta : null) || null;
}

/**
 * Ranking de lojas por cobertura da lista. itens: [{ nome, loja, custo (centavos), frete: {estado,centavos} }] já escolhidos
 * por loja. Cobertura igual compara total; cobertura menor nunca "ganha" por ser mais barata; total parcial é marcado.
 */
function rankearLojas(porLoja, necessarios = []) {
  const linhas = Object.entries(porLoja || {}).map(([loja, itens]) => {
    const nomes = new Set(itens.map((x) => x.nome));
    const cobertos = necessarios.length ? necessarios.filter((n) => nomes.has(n)).length : nomes.size;
    const custo = itens.reduce((s, x) => s + (x.custo || 0), 0);
    const fretes = itens.map((x) => x.frete).filter(Boolean);
    const freteDesconhecido = fretes.some((f) => f.estado === 'a_confirmar') || (itens.length > 0 && fretes.length === 0);
    const frete = freteDesconhecido ? null : Math.max(0, ...fretes.map((f) => f.centavos || 0));
    const completo = necessarios.length ? cobertos === necessarios.length : true;
    return { loja, cobertos, necessarios: necessarios.length || cobertos, completo, custo, frete, freteDesconhecido,
      total: frete == null ? null : custo + frete, totalParcial: !completo,
      faltam: necessarios.filter((n) => !nomes.has(n)) };
  });
  linhas.sort((a, b) => b.cobertos - a.cobertos || Number(a.freteDesconhecido) - Number(b.freteDesconhecido)
    || (a.total ?? a.custo) - (b.total ?? b.custo) || (a.loja < b.loja ? -1 : a.loja > b.loja ? 1 : 0));
  return linhas.map((l, i) => ({ ...l, posicao: i + 1 }));
}

const brl = (c) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');
/** Texto do cálculo para WhatsApp e painel: pacote, unitário e custo para a necessidade (diz quando a quantidade não foi informada). */
function textoCalculo(c) {
  if (!c || c.preco == null) return '';
  const partes = ['pacote ' + brl(c.preco) + (c.tamanho ? ' (' + (c.base === 'g' ? (c.tamanho >= 1000 ? c.tamanho / 1000 + ' kg' : c.tamanho + ' g') : c.base === 'ml' ? (c.tamanho >= 1000 ? c.tamanho / 1000 + ' L' : c.tamanho + ' ml') : c.tamanho + ' un').replace('.', ',') + ')' : '')];
  if (c.unitario) partes.push(brl(c.unitario.centavos) + ' por ' + c.unitario.rotulo);
  const n = c.pacotes + (c.pacotes === 1 ? ' pacote' : ' pacotes');
  partes.push(c.semNecessidade ? '1 pacote (quantidade necessária não informada): ' + brl(c.custo) : n + ': ' + brl(c.custo));
  partes.push(c.frete.estado === 'gratis' ? 'frete grátis' : c.frete.estado === 'conhecido' ? '+ ' + brl(c.frete.centavos) + ' de frete = ' + brl(c.total) : 'frete a confirmar');
  if (c.condicional) partes.push('condição: ' + c.condicao.texto + ' (não garantida)');
  return partes.join(' · ');
}

module.exports = { textoCalculo, unitarioFinal, centavos, reaisDe, freteDe, condicaoDe, avaliarOferta, ordenar, escolher, rankearLojas, compararAvaliadas };
