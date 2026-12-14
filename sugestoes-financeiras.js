'use strict';

const { dia } = require('./saude');
const limpar = (s) => String(s || '').trim().slice(0, 90);
const moeda = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function despesasParecidas(gastos, hoje = new Date()) {
  const fim = dia(hoje);
  const inicio = new Date(hoje);
  inicio.setDate(inicio.getDate() - 7);
  const de = dia(inicio), grupos = new Map();
  for (const g of gastos) {
    if (!g?.banco || !g.pluggyId || !(g.valor > 0) || !Number.isFinite(g.valor) || !g.cartao || g.dia < de || g.dia > fim) continue;
    const nome = limpar(g.estab || g.desc);
    if (!nome || !g.dia || !Number.isSafeInteger(g.id) || g.id < 1) continue;
    const chave = JSON.stringify([g.dia, nome.toLocaleLowerCase('pt-BR'), g.cartao, Math.round(g.valor * 100)]);
    const itens = grupos.get(chave) || new Map();
    itens.set(g.pluggyId, { id: g.id, nome, valor: g.valor, dia: g.dia });
    grupos.set(chave, itens);
  }
  return [...grupos.values()].filter((itens) => itens.size > 1)
    .sort((a, b) => b.values().next().value.dia.localeCompare(a.values().next().value.dia))
    .slice(0, 3).map((itens) => {
      const gs = [...itens.values()], g = gs[0];
      return {
        icone: '💳', titulo: 'Despesas parecidas para conferir',
        texto: `${itens.size} lançamentos distintos de ${moeda(g.valor)} no mesmo cartão e estabelecimento (${g.nome}) em ${g.dia.split('-').reverse().join('/')}.`,
        acoes: gs.slice(0, 3).map((i) => ({ rotulo: 'Ver gasto ' + i.id, aba: 'dinheiro', destino: 'dinheiro/gastos/' + i.id })),
      };
    });
}

module.exports = { despesasParecidas };
