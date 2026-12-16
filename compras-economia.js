'use strict';
// R14/R19 (T-0235): economia real das compras. O preço pago é comparado com a referência
// explícita do histórico (mediana real por janela de dias, nunca registros contados).
// Evento idempotente por pedido + item: pedido repetido não aumenta gasto nem economia;
// estorno ajusta o total uma única vez. Sem histórico de verdade, nada é contado.

const PH = require('./precos-historico');
const inteligencia = require('./compras-inteligencia');
const { idExterno } = require('./compras-normalizacao');
const DIA = 86400000;

/** Eventos de economia dos itens recebidos: referência menos preço pago, por quantidade. */
function avaliarCompra(itens, loja, historicoPrecos, agora = Date.now(), entrega = '') {
  const saida = [];
  for (const i of itens || []) {
    const o = i && i.oferta;
    if (!o || o.loja !== loja || !Number.isSafeInteger(o.preco) || !(o.preco > 0) || !Number.isSafeInteger(i.qtd) || !(i.qtd > 0)) continue;
    const oferta = { ...o, idExterno: idExterno(o.url) };
    // Janela REAL de 90 dias do mesmo anúncio (o registro antigo guardava os últimos 30).
    const h = (inteligencia.historico(historicoPrecos, oferta) || []).filter((x) => Number.isFinite(x.em) && x.em >= agora - 90 * DIA);
    const m = PH.mediana(h.map((x) => x.preco));
    if (m.amostra < 3 || !(m.mediana > o.preco)) continue;
    const ev = PH.eventoDePreco({ produto: String(i.nome || '').slice(0, 60), qtdLiquida: i.qtd, unidade: 'un', loja: o.loja,
      preco: (m.mediana - o.preco) * i.qtd, tipo: 'pago', em: agora, origem: 'recebimento', pedido: entrega, item: String(i.nome || '').slice(0, 40), faltandoDados: false });
    if (!ev) continue;
    saida.push({ id: PH.idEvento({ origem: 'recebimento', pedido: entrega, item: i.nome, preco: ev.preco, em: agora, tipo: 'economia' }),
      em: agora, item: ev.produto, loja: o.loja, qtd: i.qtd, preco: o.preco, usual: m.mediana, economia: ev.preco, amostra: m.amostra });
  }
  return saida;
}

/** Resumo do período: total economizado (centavos), eventos únicos por ID e estornos já líquidos. */
function resumo(economia = [], desde = 0, agora = Date.now()) {
  const vistos = new Set(), eventos = [];
  for (const e of (Array.isArray(economia) ? economia : [])) {
    if (!e || !Number.isSafeInteger(e.economia) || e.em < desde || e.em > agora) continue;
    const id = e.id || PH.idEvento(e);
    if (vistos.has(id)) continue;
    vistos.add(id);
    eventos.push({ ...e, id });
  }
  return { total: eventos.reduce((s, e) => s + e.economia, 0), quantidade: eventos.length, eventos: eventos.slice(-20).reverse() };
}

/** Estorno idempotente de um evento de economia (pedido cancelado/devolvido): ajusta uma vez. */
function estornar(economia = [], eventoId, em = Date.now()) {
  const lista = Array.isArray(economia) ? economia : [];
  const alvo = lista.find((e) => e && e.id === eventoId);
  if (!alvo || alvo.estornoDe) return lista;
  const id = 'estorno-' + eventoId;
  if (lista.some((e) => e && e.id === id)) return lista;
  return [...lista, { ...alvo, id, estornoDe: eventoId, em, economia: -alvo.economia }];
}

function resumoDaCasa(estado, agora = Date.now()) {
  const H = require('./hora-sp'), mes = H.dia(agora).slice(0, 7);
  const inicio = Date.parse(mes + '-01T00:00:00-03:00');
  const r = resumo(estado.compras?.economia || [], inicio, agora);
  // Uma nota lançada é uma compra, mesmo com vários itens. Cada item novo traz a chave da nota
  // ("loja|dia|total", mercado.js). Itens antigos, sem a chave, casam com a única nota do dia e da
  // loja; se houver mais de uma ou nenhuma, contam por dia e loja. Nota estornada não lança itens,
  // então não conta.
  const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const hoje = H.dia(agora), doMes = (dia) => dia?.slice(0, 7) === mes && dia <= hoje;
  const itensMes = (estado.mercadoProd?.compras || []).filter((c) => doMes(c.dia));
  const notas = (estado.mercadoProd?.notas || []).map((n) => String(n).split('|')).filter(([, dia]) => doMes(dia));
  const compras = new Set();
  for (const c of itensMes) {
    if (c.nota) { compras.add('nota|' + c.nota); continue; }
    const nota = notas.filter(([loja, dia]) => dia === c.dia && loja === norm(c.loja));
    compras.add(nota.length === 1 ? 'nota|' + nota[0].join('|') : c.dia + '|' + norm(c.loja));
  }
  for (const p of estado.compras?.pedidos || []) {
    for (const registro of p.registros || []) {
      if (registro.em >= inicio && registro.em <= agora) compras.add(p.id);
    }
  }
  const { apelidoLoja } = require('./casa-produtos');
  const eventos = r.eventos.map((e) => (e.loja ? { ...e, loja: apelidoLoja(estado, e.loja) } : e));
  return { ...r, eventos, comprasMes: compras.size, itensMes: itensMes.length };
}
module.exports = { avaliarCompra, resumo, resumoDaCasa, estornar };
