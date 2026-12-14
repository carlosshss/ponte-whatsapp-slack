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
  const valido = (l, id) => Number.isSafeInteger(l.pagamentos?.[id]) && l.pagamentos[id] >= 0 &&
    (id !== 'parcelado' || (Number.isInteger(l.pagamentos.parcelas) && l.pagamentos.parcelas >= 2 &&
      l.pagamentos.parcelas <= 24 && l.pagamentos.parcelado >= l.pagamentos.parcelas));
  const totalDe = (valores) => {
    const total = valores.reduce((soma, v) => soma + v, 0);
    return Number.isSafeInteger(total) ? total : null;
  };
  const cenarios = Object.entries(PAGAMENTOS).flatMap(([id, nome]) => {
    if (!lojas.every((l) => valido(l, id))) return [];
    const total = totalDe(lojas.map((l) => l.pagamentos[id]));
    return total === null ? [] : [{ id, nome, total }];
  });
  // Alternativas independentes: cada loja pode aceitar uma forma de pagamento diferente.
  // Não preencher lacunas com zero nem assumir que uma modalidade não cotada é mais cara.
  const escolhas = lojas.map((l) => {
    const ids = Object.keys(PAGAMENTOS).filter((id) => valido(l, id))
      .sort((a, b) => l.pagamentos[a] - l.pagamentos[b]);
    if (!ids.length || typeof l.loja !== 'string' || !l.loja) return null;
    const id = ids[0];
    return { loja: l.loja, id, nome: PAGAMENTOS[id], total: l.pagamentos[id],
      ...(id === 'parcelado' ? { parcelas: l.pagamentos.parcelas } : {}) };
  });
  if (lojas.length > 1 && escolhas.every(Boolean) && new Set(escolhas.map((e) => e.loja)).size === lojas.length) {
    const total = totalDe(escolhas.map((e) => e.total));
    if (total !== null && new Set(escolhas.map((e) => e.id)).size > 1 &&
        cenarios.every((c) => c.total > total)) {
      cenarios.push({ id: 'misto', nome: 'Combinação por loja', total, escolhas });
    }
  }
  return cenarios.sort((a, b) => a.total - b.total);
}

module.exports = { lerCondicoes, custoTotal, cenariosDePagamento, PAGAMENTOS };
