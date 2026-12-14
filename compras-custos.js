'use strict';

const CAMPOS = ['frete', 'taxas', 'desconto'];
const PAGAMENTOS = {
  pix: 'Pix',
  aVista: 'Cartão à vista',
  parcelado: 'Cartão parcelado',
};

function lerValor(v) {
  if (v === '' || v == null) return null;
  const valor = String(v).trim().replace(',', '.');
  return /^\d{1,7}(?:\.\d{1,2})?$/.test(valor) ? Math.round(Number(valor) * 100) : NaN;
}

function custoTotal({ subtotal, frete, taxas, desconto }) {
  return [frete, taxas, desconto].every(Number.isSafeInteger) ? subtotal + frete + taxas - desconto : null;
}

function lerCondicoes(compra, subtotal) {
  const custos = Object.fromEntries(CAMPOS.map((k) => [k, lerValor(compra[k])]));
  const pagamentos = Object.fromEntries(Object.keys(PAGAMENTOS).map((k) => [k, lerValor(compra.pagamentos?.[k])]));
  if ([...Object.values(custos), ...Object.values(pagamentos)].some(Number.isNaN)) {
    return { erro: 'Informe os valores em reais.' };
  }
  const numero = compra.pagamentos?.parcelas;
  const parcelas = Number(numero);
  const temParcelamento = pagamentos.parcelado !== null;
  if (temParcelamento && (!/^\d{1,2}$/.test(String(numero || '')) || parcelas < 2 || parcelas > 24 ||
      pagamentos.parcelado < parcelas)) {
    return { erro: 'Informe o total parcelado e a quantidade de parcelas entre 2 e 24.' };
  }
  if (!temParcelamento && numero != null && numero !== '') return { erro: 'Informe o valor total parcelado.' };
  if (temParcelamento) pagamentos.parcelas = parcelas;
  const total = custoTotal({ subtotal, ...custos });
  if (total !== null && total < 0) return { erro: 'O desconto supera o total da loja.' };
  return { ...custos, total, pagamentos };
}

function cenariosDePagamento(lojas) {
  if (!lojas.length) return [];
  return Object.entries(PAGAMENTOS).flatMap(([id, nome]) => {
    if (!lojas.every((l) => Number.isSafeInteger(l.pagamentos?.[id]))) return [];
    return [{ id, nome, total: lojas.reduce((soma, l) => soma + l.pagamentos[id], 0) }];
  }).sort((a, b) => a.total - b.total);
}

module.exports = { lerCondicoes, custoTotal, cenariosDePagamento, PAGAMENTOS };
