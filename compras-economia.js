'use strict';
// R14 (T-0235): histórico de economia. Quando um pedido é recebido, compara o preço pago com o
// preço usual do mesmo anúncio (histórico de 90 dias) e anota a diferença. Só registra quando há
// histórico de verdade — nunca inventa economia — e nada aqui move dinheiro.

const inteligencia = require('./compras-inteligencia');
const { idExterno } = require('./compras-normalizacao');

/** Eventos de economia dos itens recebidos: mediana do histórico menos o preço pago, por quantidade. */
function avaliarCompra(itens, loja, historicoPrecos, agora = Date.now()) {
  const saida = [];
  for (const i of itens || []) {
    const o = i && i.oferta;
    if (!o || o.loja !== loja || !Number.isSafeInteger(o.preco) || !(o.preco > 0) || !Number.isSafeInteger(i.qtd) || !(i.qtd > 0)) continue;
    const oferta = { ...o, idExterno: idExterno(o.url) };
    const h = (inteligencia.historico(historicoPrecos, oferta) || []).map((x) => x.preco).filter((p) => Number.isSafeInteger(p) && p > 0);
    if (h.length < 3) continue;
    const ordenados = [...h].sort((a, b) => a - b);
    const usual = ordenados[Math.floor(ordenados.length / 2)];
    if (!(usual > o.preco)) continue;
    saida.push({ em: agora, item: String(i.nome || '').slice(0, 60), loja: o.loja, qtd: i.qtd, preco: o.preco, usual, economia: (usual - o.preco) * i.qtd });
  }
  return saida;
}

/** Resumo do período: total economizado (em centavos) e os eventos mais recentes. */
function resumo(economia = [], desde = 0, agora = Date.now()) {
  const eventos = (Array.isArray(economia) ? economia : []).filter((e) => e && Number.isSafeInteger(e.economia) && e.em >= desde && e.em <= agora);
  return { total: eventos.reduce((s, e) => s + e.economia, 0), quantidade: eventos.length, eventos: eventos.slice(-20).reverse() };
}

module.exports = { avaliarCompra, resumo };
