'use strict';
// R19 (T-0235): histórico confiável de preços. Evento imutável com ID idempotente (o mesmo
// pedido/item/preço/data não vira dois registros), custo unitário pela quantidade líquida com
// frete, taxa, cupom, desconto, cashback e estorno identificáveis, mediana correta (par) com
// tamanho de amostra e janelas REAIS por data (7/30/90 dias) — nunca os últimos N registros.
// Falta de dado não é preço zero; estorno ajusta o total uma única vez.

const { createHash } = require('node:crypto');
const DIA = 86400000;

/** ID idempotente: mesmo evento (origem, pedido, item, preço, data, tipo) sempre mesmo ID. */
function idEvento({ origem = '', pedido = '', item = '', preco = 0, em = 0, tipo = '' }) {
  return createHash('sha256').update(JSON.stringify([origem, pedido, item, preco, em, tipo])).digest('hex').slice(0, 16);
}

/** Evento imutável de preço. preco em centavos; qtdLiquida na unidade canônica (g/ml/un). */
function eventoDePreco(dados) {
  const preco = Number(dados && dados.preco);
  const qtd = Number(dados && dados.qtdLiquida);
  if (!dados || !Number.isSafeInteger(preco) || preco < 0 || !(qtd > 0)) return null;
  const custos = { subtotal: 0, frete: 0, taxa: 0, cupom: 0, desconto: 0, cashback: 0, estorno: 0, ...(dados.custos || {}) };
  const composto = custos.subtotal + custos.frete + custos.taxa - custos.cupom - custos.desconto;
  return {
    id: idEvento({ origem: dados.origem, pedido: dados.pedido, item: dados.item, preco, em: dados.em, tipo: dados.tipo }),
    produto: String(dados.produto || '').slice(0, 80), variante: String(dados.variante || '').slice(0, 60),
    qtd: Number(dados.qtd) || 1, qtdLiquida: qtd, unidade: String(dados.unidade || 'un').slice(0, 8),
    loja: String(dados.loja || '').slice(0, 30), preco, precoUnitario: Math.round(preco / qtd * 1000) / 1000,
    tipo: ['anunciado', 'pago', 'regular', 'promocao'].includes(dados.tipo) ? dados.tipo : 'anunciado',
    em: Number(dados.em) || Date.now(), origem: String(dados.origem || '').slice(0, 40),
    pedido: String(dados.pedido || '').slice(0, 40), item: String(dados.item || '').slice(0, 40),
    custos, composto, faltandoDados: dados.faltandoDados === true,
  };
}

/** Registro idempotente: repetir o mesmo evento não duplica; migra registros antigos simples. */
function registrar(historico, evento) {
  const lista = Array.isArray(historico) ? historico : [];
  const ev = evento && evento.id ? evento : eventoDePreco(evento || {});
  if (!ev) return lista;
  if (lista.some((x) => x && x.id === ev.id)) return lista;
  return [...lista, ev];
}

/** Estorno idempotente: ajusta o total uma única vez (evento negativo ligado ao original). */
function estornar(historico, eventoId, em = Date.now()) {
  const lista = Array.isArray(historico) ? historico : [];
  const alvo = lista.find((x) => x && x.id === eventoId);
  if (!alvo) return lista;
  const id = createHash('sha256').update('estorno' + eventoId).digest('hex').slice(0, 16);
  if (lista.some((x) => x && x.id === id)) return lista;
  return [...lista, { ...alvo, id, tipo: alvo.tipo, em, estornoDe: eventoId, preco: -alvo.preco, custos: { ...alvo.custos, estorno: alvo.preco } }];
}

/** Janela REAL por data: eventos dos últimos N dias. Não confundir com últimos N registros. */
function janela(historico, dias, agora = Date.now()) {
  const limite = agora - dias * DIA;
  return (Array.isArray(historico) ? historico : []).filter((x) => x && Number.isFinite(x.em) && x.em >= limite && x.em <= agora);
}

/** Mediana correta: par = média dos dois do meio. Devolve { mediana, amostra }. */
function mediana(valores) {
  const v = (Array.isArray(valores) ? valores : []).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return { mediana: null, amostra: 0 };
  const meio = Math.floor(v.length / 2);
  return { mediana: v.length % 2 ? v[meio] : Math.round((v[meio - 1] + v[meio]) / 2 * 1000) / 1000, amostra: v.length };
}

/** Referência explícita e rastreável: mediana do preço pago na janela, com amostra e data. */
function referencia(historico, { dias = 90, agora = Date.now(), loja = null, produto = null } = {}) {
  const eventos = janela(historico, dias, agora)
    .filter((x) => x.tipo === 'pago' && !x.estornoDe && (!loja || x.loja === loja) && (!produto || x.produto === produto));
  const m = mediana(eventos.map((x) => x.preco));
  return { mediana: m.mediana, amostra: m.amostra, dias, atualizadoEm: eventos.length ? Math.max(...eventos.map((x) => x.em)) : null,
    fonte: 'precos pagos na janela de ' + dias + ' dias' };
}

/** Economia/sobrecusto contra a referência (centavos; positivo = pagou menos que a referência). */
function compararCom(evento, ref) {
  if (!evento || !ref || !Number.isFinite(ref.mediana) || !Number.isFinite(evento.preco)) return null;
  return { economia: ref.mediana - evento.preco, referencia: ref.mediana, amostra: ref.amostra };
}

module.exports = { idEvento, eventoDePreco, registrar, estornar, janela, mediana, referencia, compararCom, DIA };
