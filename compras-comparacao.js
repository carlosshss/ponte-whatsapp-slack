'use strict';
/**
 * C05/C06: custo efetivo, cupons e comparação. Valores em centavos.
 * Frete, taxa ou desconto desconhecido NUNCA vira zero: o total sai marcado como parcial e a oferta não ganha
 * de uma oferta completa só por ter componentes sem informação.
 */

const conhecido = (v) => Number.isSafeInteger(v) && v >= 0;

/** Avalia um cupom com as condições declaradas. A loja continua sendo quem confirma a validade real. */
function avaliarCupom(cupom, oferta, hoje = new Date().toISOString().slice(0, 10)) {
  if (!cupom || typeof cupom !== 'object') return { elegivel: false, desconto: 0, motivo: 'Sem cupom.' };
  if (cupom.validade && !/^\d{4}-\d{2}-\d{2}$/.test(cupom.validade)) return { elegivel: false, desconto: 0, motivo: 'Validade do cupom ilegível.' };
  if (cupom.validade && cupom.validade < hoje) return { elegivel: false, desconto: 0, motivo: 'Cupom vencido.' };
  if (Array.isArray(cupom.lojas) && cupom.lojas.length && !cupom.lojas.includes(oferta.loja)) {
    return { elegivel: false, desconto: 0, motivo: 'Cupom de outra loja.' };
  }
  if (!conhecido(oferta.preco) || !oferta.preco) return { elegivel: false, desconto: 0, motivo: 'Oferta sem preço.' };
  if (conhecido(cupom.minimo) && oferta.preco < cupom.minimo) return { elegivel: false, desconto: 0, motivo: 'Abaixo do valor mínimo do cupom.' };
  let desconto;
  if (cupom.tipo === 'percentual' && cupom.valor > 0 && cupom.valor <= 100) desconto = Math.round(oferta.preco * cupom.valor / 100);
  else if (cupom.tipo === 'fixo' && conhecido(cupom.valor) && cupom.valor > 0) desconto = cupom.valor;
  else return { elegivel: false, desconto: 0, motivo: 'Cupom sem valor válido.' };
  if (conhecido(cupom.teto)) desconto = Math.min(desconto, cupom.teto);
  desconto = Math.min(desconto, oferta.preco);
  return { elegivel: true, desconto, motivo: 'Condições declaradas atendidas; a loja confirma no checkout.', verificado: false };
}

/**
 * Custo efetivo de uma oferta: preço + frete + taxas − cupom − cashback.
 * `completo` só é verdadeiro quando frete e taxas são conhecidos.
 */
function custoEfetivo(oferta, { cupom = null, cashback = 0, hoje } = {}) {
  const desconhecidos = [];
  if (!conhecido(oferta.preco) || !oferta.preco) return { total: null, completo: false, desconhecidos: ['preco'], componentes: {} };
  if (!conhecido(oferta.frete)) desconhecidos.push('frete');
  if (!conhecido(oferta.taxas)) desconhecidos.push('taxas');
  const c = cupom ? avaliarCupom(cupom, oferta, hoje) : { elegivel: false, desconto: 0, motivo: 'Sem cupom.' };
  const cash = conhecido(cashback) ? cashback : 0;
  const frete = conhecido(oferta.frete) ? oferta.frete : 0;
  const taxas = conhecido(oferta.taxas) ? oferta.taxas : 0;
  const total = Math.max(0, oferta.preco + frete + taxas - c.desconto - cash);
  return {
    total, completo: desconhecidos.length === 0, desconhecidos,
    componentes: { preco: oferta.preco, frete: conhecido(oferta.frete) ? oferta.frete : null, taxas: conhecido(oferta.taxas) ? oferta.taxas : null, cupom: c.desconto, cashback: cash },
    cupom: c,
  };
}

/** Voltagem, capacidade e marca: itens que não são o mesmo produto não competem por preço. */
function compativel(referencia, oferta) {
  const motivos = [];
  const volt = (t) => { const m = String(t || '').toLowerCase(); return /bivolt/.test(m) ? 'bivolt' : /\b(110|127)\s*v/.test(m) ? '110' : /\b220\s*v/.test(m) ? '220' : null; };
  const vr = volt(referencia.titulo), vo = volt(oferta.titulo);
  if (vr && vo && vr !== vo && vr !== 'bivolt' && vo !== 'bivolt') motivos.push('Voltagem diferente.');
  if (referencia.base && oferta.base && referencia.base !== oferta.base) motivos.push('Unidade de medida diferente.');
  else if (referencia.quantidade && oferta.quantidade) {
    // critério único de tamanho (compatibilidade.js), o mesmo da Casa
    if (!require('./compatibilidade').tamanhoDentro(oferta.quantidade, referencia.quantidade)) motivos.push('Tamanho diferente do pedido.');
  }
  if (referencia.marca && oferta.marca && referencia.marca.toLowerCase() !== oferta.marca.toLowerCase()) motivos.push('Marca diferente.');
  if (referencia.gtin && oferta.gtin && referencia.gtin !== oferta.gtin) motivos.push('Código de barras diferente.');
  return { compativel: motivos.length === 0, motivos };
}

/** Classifica como exata (mesmo GTIN, ou mesma marca e tamanho) ou similar. */
function classificar(referencia, oferta) {
  if (referencia.gtin && oferta.gtin) return referencia.gtin === oferta.gtin ? 'exata' : 'similar';
  const igualMarca = referencia.marca && oferta.marca && referencia.marca.toLowerCase() === oferta.marca.toLowerCase();
  const igualTamanho = referencia.quantidade && oferta.quantidade && referencia.base === oferta.base && referencia.quantidade === oferta.quantidade;
  return igualMarca && igualTamanho ? 'exata' : 'similar';
}

/**
 * Ordena: exatas antes de similares; dentro do grupo, custo completo antes de parcial; depois o menor total.
 * Oferta incompatível sai da comparação, com o motivo.
 */
function comparar(referencia, ofertas, opcoes = {}) {
  const itens = [], excluidas = [];
  for (const o of ofertas) {
    const comp = compativel(referencia, o);
    if (!comp.compativel && !comp.motivos.every((m) => /^(Tamanho|Marca)/.test(m))) { excluidas.push({ oferta: o, motivos: comp.motivos }); continue; }
    const custo = custoEfetivo(o, { cupom: opcoes.cupons?.[o.loja] || opcoes.cupom || null, cashback: opcoes.cashback?.[o.loja] || 0, hoje: opcoes.hoje });
    if (custo.total === null) { excluidas.push({ oferta: o, motivos: ['Sem preço.'] }); continue; }
    itens.push({ oferta: o, tipo: classificar(referencia, o), custo, avisos: comp.motivos });
  }
  itens.sort((a, b) => (a.tipo === 'exata' ? 0 : 1) - (b.tipo === 'exata' ? 0 : 1)
    || Number(b.custo.completo) - Number(a.custo.completo) || a.custo.total - b.custo.total
    || (`${a.oferta.loja}|${a.oferta.titulo}` < `${b.oferta.loja}|${b.oferta.titulo}` ? -1 : 1)); // desempate fixo
  return { itens, excluidas };
}

module.exports = { avaliarCupom, custoEfetivo, compativel, classificar, comparar };
