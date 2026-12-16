'use strict';
// R25c — Inteligência transversal: o que só aparece CRUZANDO fontes.
//
// Cada fonte sozinha diz uma coisa ("café acabando", "oferta de café no Fort", "sobram R$ 300",
// "luz vence dia 20", "salário cai dia 25"). O dono quer a consequência: "o café que está acabando
// está em oferta no Fort até sexta", "a luz vence antes do salário e o saldo não cobre". Aqui isso é
// calculado de forma determinística (nada é inventado pela IA), com o motivo e as fontes de cada
// conclusão, e entra na lista de prioridades com o tipo certo:
//   risco_caixa (falta dinheiro antes da próxima entrada) · oportunidade (oferta para o que falta) ·
//   reposicao_acima_do_livre · gasto_acima_do_normal (conferir).

const H = require('./hora-sp');
const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const cent = (v) => Math.round((Number(v) || 0) * 100);
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * @param {object} d  { financas (situacaoFinanceira), estoque [{nome,estado}], precos [{nome,preco}],
 *                      ofertas [{loja,produto,preco,validade,itens:[nome do estoque]}], gastos (gastosDoPeriodo) }
 * @returns {Array<{tipo,titulo,porque,fontes,valor?,prazo?}>}
 */
function cruzar({ financas = null, estoque = [], precos = [], ofertas = [], gastos = null } = {}, agora = Date.now()) {
  const out = [];
  const hoje = H.dia(agora);
  const baixos = (estoque || []).filter((i) => ['acabou', 'acabando', 'pouco'].includes(i.estado));

  // 1) oferta vigente para o que está faltando em casa (a Casa já casou oferta × item do estoque)
  const melhorPorItem = {};
  for (const o of ofertas || []) {
    if (o.validade && o.validade < hoje) continue;
    for (const nome of o.itens || []) if (!melhorPorItem[nome] || o.preco < melhorPorItem[nome].preco) melhorPorItem[nome] = o;
  }
  for (const i of baixos) {
    const o = melhorPorItem[i.nome];
    if (!o) continue;
    const ref = (precos || []).find((p) => norm(p.nome) === norm(i.nome) && Number.isFinite(Number(p.preco)) && p.preco != null);
    const economia = ref && ref.preco > o.preco ? ref.preco - o.preco : 0;
    out.push({ tipo: 'oportunidade', titulo: `${i.nome} ${i.estado === 'acabou' ? 'acabou' : 'está acabando'} e está em oferta no ${o.loja} por ${brl(o.preco)}${o.validade ? ` até ${H.diaBR(o.validade)}` : ''}`,
      porque: `estoque × ofertas dos mercados${economia ? `; ${brl(economia)} abaixo do preço acompanhado (${brl(ref.preco)})` : ''}`, fontes: ['estoque', 'precos'], valor: o.preco, prazo: o.validade || null });
  }

  const fin = financas && financas.status !== 'indisponivel' ? financas : null;
  const livre = fin && fin.livre && fin.livre.status === 'ok' ? fin.livre.valor : null;
  const emConta = fin && fin.disponivel && fin.disponivel.status === 'ok' ? fin.disponivel.emConta : null;

  // 2) reposição estimada × o que sobra no mês
  if (livre != null && baixos.length) {
    let total = 0, comPreco = 0;
    for (const i of baixos) {
      const o = melhorPorItem[i.nome], p = (precos || []).find((x) => norm(x.nome) === norm(i.nome) && x.preco != null);
      const v = o ? o.preco : p ? Number(p.preco) : null;
      if (Number.isFinite(v)) { total += cent(v); comPreco++; }
    }
    if (comPreco && total / 100 > livre) {
      out.push({ tipo: 'reposicao_acima_do_livre', titulo: `Repor o que está faltando custa cerca de ${brl(total / 100)} e sobram ${brl(livre)} no mês`,
        porque: `estoque × preços × saldo livre (${comPreco} de ${baixos.length} item(ns) com preço; priorize os essenciais)`, fontes: ['estoque', 'precos', 'financas'], valor: total / 100 - livre });
    }
  }

  // 3) contas que vencem ANTES da próxima entrada × dinheiro em conta hoje
  if (fin && emConta != null) {
    const entradas = ((fin.previsoes && fin.previsoes.aReceberEsteMes) || []).filter((e) => e.data >= hoje).sort((a, b) => (a.data < b.data ? -1 : 1));
    const proxima = entradas[0] || null;
    const ate = proxima ? proxima.data : H.ultimoDiaDoMes(H.mes(agora));
    const antes = [
      ...((fin.compromissos && fin.compromissos.contasEmAberto) || []).filter((c) => c.vence >= hoje && c.vence < ate || c.vencida).map((c) => ({ nome: c.nome, valor: c.valor, vence: c.vence })),
      ...(fin.faturas || []).filter((f) => (f.estado === 'fechada' || f.estado === 'vencida') && f.vence && f.vence < ate).map((f) => ({ nome: 'fatura ' + f.cartao, valor: f.valor, vence: f.vence })),
    ];
    const soma = antes.reduce((s, c) => s + cent(c.valor), 0) / 100;
    if (antes.length && soma > emConta) {
      const primeiro = antes.map((c) => c.vence).sort()[0];
      out.push({ tipo: 'risco_caixa', titulo: `Até ${proxima ? H.diaBR(proxima.data) + ` (${proxima.nome})` : 'o fim do mês'} vencem ${brl(soma)} e há ${brl(emConta)} em conta`,
        porque: `contas e faturas × saldo × próxima entrada: faltam ${brl(soma - emConta)}; a primeira vence ${H.diaBR(primeiro)} (${antes.map((c) => c.nome).join(', ')})`,
        fontes: ['financas', 'contas'], valor: soma - emConta, prazo: primeiro });
    }
  }

  // 4) gasto de uma categoria bem acima do período anterior de mesmo tamanho
  if (gastos && gastos.comparacao && gastos.porCategoria) {
    for (const [cat, v] of Object.entries(gastos.porCategoria)) {
      const antes = Number(gastos.comparacao.porCategoria[cat]) || 0;
      if (v >= 50 && antes > 0 && v >= antes * 1.3) {
        out.push({ tipo: 'gasto_acima_do_normal', titulo: `${cat[0].toUpperCase() + cat.slice(1)}: ${brl(v)} em ${gastos.periodo.rotulo}, ${Math.round((v / antes - 1) * 100)}% acima de ${gastos.comparacao.periodo}`,
          porque: 'gastos deste período × período anterior do mesmo tamanho', fontes: ['gastos'], valor: v - antes });
      }
    }
  }
  return out;
}

module.exports = { cruzar };
