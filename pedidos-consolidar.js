'use strict';
// R25 (T-0235): consolidação do ciclo real do pedido. Chave por loja + identificador externo +
// pedido + item (sem número, identidade provisória rastreável — dois pedidos sem número nunca
// viram um só); histórico de transições em que fonte desatualizada NÃO rebaixa etapa já
// confirmada (pedido entregue não volta a pago); múltiplos pacotes com rastreio e previsão
// por pacote; app e registro local do mesmo pedido se conciliam com precedência explícita.

const { createHash } = require('node:crypto');

/** Chave do pedido/item: loja + externo + pedido + item. Sem número, nasce provisória datada. */
function chavePedido({ loja, numero, externo = null, item = null, em = 0, nome = '' } = {}) {
  const n = String(numero || '').trim().toUpperCase();
  if (n) return 'l:' + loja + '|n:' + n + '|e:' + (externo || '') + '|i:' + (item || '');
  const provisoria = createHash('sha256').update(JSON.stringify([loja, em, String(nome || '').slice(0, 40), item || ''])).digest('hex').slice(0, 16);
  return 'l:' + loja + '|p:' + provisoria;
}

const ORDEM = ['aguardando_pagamento', 'pago', 'separando', 'enviado', 'em_transito', 'saiu_para_entrega', 'entregue'];
const TERMINAS = new Set(['entregue', 'cancelado', 'devolvido', 'reembolsado']);
const rank = (etapa) => {
  const i = ORDEM.indexOf(etapa);
  if (i >= 0) return i;
  return TERMINAS.has(etapa) ? 100 : -1;
};

/**
 * Fusão de transição: leitura nova só AVANÇA etapa confirmada; leitura desatualizada nunca
 * rebaixa (entregue continua entregue). Desconhecido não altera o que já se sabe.
 */
function fundirTransicoes(anterior = {}, nova = {}) {
  const etapaAtual = anterior.etapa || 'desconhecido';
  const confirma = (e) => e && e !== 'desconhecido';
  let etapa = etapaAtual, fonte = anterior.fonte || nova.fonte || null, em = anterior.em || 0;
  if (confirma(nova.etapa) && rank(nova.etapa) > rank(etapaAtual)) { etapa = nova.etapa; fonte = nova.fonte || fonte; em = nova.em || em; }
  else if (confirma(nova.etapa) && nova.etapa === etapaAtual && (nova.em || 0) > (anterior.em || 0)) { fonte = nova.fonte || fonte; em = nova.em || em; }
  const transicoes = [...(Array.isArray(anterior.transicoes) ? anterior.transicoes : []),
    ...(confirma(nova.etapa) && nova.etapa !== etapaAtual ? [{ etapa: nova.etapa, em: nova.em || 0, fonte: nova.fonte || null }] : [])].slice(-30);
  return { ...anterior, etapa, fonte, em, transicoes, atualizadoEm: Math.max(anterior.atualizadoEm || 0, nova.em || 0) };
}

/** Pacotes de um pedido: rastreio, previsão e etapa por pacote; entrega parcial é por pacote. */
function consolidarPacotes(registro = {}, leituras = []) {
  const pacotes = Array.isArray(registro.pacotes) ? registro.pacotes.map((p) => ({ ...p })) : [];
  for (const l of leituras || []) {
    const codigo = String(l && l.rastreio || '').trim().toUpperCase();
    if (!codigo) continue;
    let p = pacotes.find((x) => x.codigo === codigo);
    if (!p) { p = { codigo, etapa: 'desconhecido', previsao: l.previsao || null, itens: l.itens || [] }; pacotes.push(p); }
    p.etapa = fundirTransicoes(p, { etapa: l.etapa, em: l.em, fonte: l.fonte || 'app' }).etapa;
    if (l.previsao) p.previsao = l.previsao;
    if (Array.isArray(l.itens) && l.itens.length) p.itens = l.itens;
  }
  return pacotes.slice(0, 10);
}

/**
 * Reconcilia leitura de app com registro local do mesmo pedido: número igual = mesmo pedido;
  // sem número, identidade provisória mantém dois pedidos distintos.
 */
function reconciliarApps(leiturasApps = [], registros = []) {
  const pareados = [], soApp = [], soLocal = [];
  const usados = new Set();
  for (const app of leiturasApps || []) {
    const nApp = String(app.numero || '').trim().toUpperCase();
    const local = registros.find((r) => !usados.has(r) && (nApp && String(r.numero || '').trim().toUpperCase() === nApp
      || (app.chave && app.chave === chavePedido({ loja: app.loja, numero: r.numero, externo: r.externo, item: r.item, em: r.em, nome: r.nome }))));
    if (local) { usados.add(local); pareados.push({ app, local, chave: chavePedido({ loja: app.loja, numero: app.numero, em: app.em, nome: app.nome }) }); }
    else soApp.push({ ...app, chave: chavePedido({ loja: app.loja, numero: app.numero, em: app.em, nome: app.nome }) });
  }
  for (const r of registros || []) if (!usados.has(r)) soLocal.push(r);
  return { pareados, soApp, soLocal };
}

module.exports = { chavePedido, fundirTransicoes, consolidarPacotes, reconciliarApps, ORDEM };
