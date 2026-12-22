'use strict';
// T-0235/UX34 — orçamento rastreável, histórico NF e economia sem falso zero.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const O = require('./orcamento');
const { resumoDaCasa } = require('./compras-economia');

const app = () => require('./painel-web-fonte').lerAppWeb();

test('UX34: orçamento detalha Outros, fontes, exclusões e meses sem misturar pago/comprometido', () => {
  const estado = { extras: {
    orcamentos: { '2026-12': { outros: 300, alimentacao: 0 } },
    gastos: [
      { id: 1, dia: '2026-12-01', valor: 100, cat: 'outros', estab: 'Mercado A', area: 'casa' },
      { id: 2, dia: '2026-12-02', valor: 50, cat: 'outros', estab: 'Mercado B', nota: true, area: 'casa' },
      { id: 3, dia: '2026-12-03', valor: -20, cat: 'outros', estab: 'Mercado A', banco: true, area: 'casa' },
      { id: 4, dia: '2026-12-04', valor: 30, cat: 'alimentacao', estab: 'Feira', area: 'casa' },
      { id: 5, dia: '2026-12-05', valor: 0, cat: 'outros', estab: 'Loja Zero', area: 'casa' },
      { id: 6, dia: '2026-12-06', valor: null, cat: 'outros', estab: 'Sem valor', area: 'casa' },
      { id: 7, dia: '', valor: 10, cat: 'outros', estab: 'Sem data', area: 'casa' },
      { id: 8, dia: '2026-11-30', valor: 99, cat: 'outros', estab: 'Outro mês', area: 'casa' },
    ],
  }, compras: { pedidos: [
    { id: 'p1', registros: [{ id: 'r1', loja: 'amazon', numero: 'A1', situacao: 'anotado', em: Date.parse('2026-12-10T12:00:00Z'),
      leituraLoja: { situacao: 'processing', envio: null, pagamentos: ['approved'], em: Date.parse('2026-12-15T11:00:00Z') },
      comprovantes: { compra: { dia: '2026-12-10', centavos: 2500 } }, cat: 'outros' }] },
    { id: 'p2', registros: [{ id: 'r2', loja: 'shopee', numero: 'S1', situacao: 'anotado', em: Date.parse('2026-12-11T12:00:00Z'),
      leituraLoja: { situacao: 'confirmed', envio: 'shipped', pagamentos: ['approved'], em: Date.parse('2026-12-15T11:05:00Z') },
      comprovantes: { compra: { dia: '2026-12-11', centavos: 1000 } } }] },
  ] } };
  const agora = Date.parse('2026-12-15T12:00:00Z');
  const r = O.doPainel(estado, '2026-12', agora);
  assert.equal(r.total.realizado, 160, '100 + 50 - 20 + 30 do mês, sem o de novembro e sem o sem valor');
  assert.equal(r.total.comprometido, 35, 'pedidos em separação e enviado são compromisso');
  assert.equal(r.total.restante, 105);
  assert.equal(r.excluidosPorMotivo.sem_valor, 1);
  assert.equal(r.excluidosPorMotivo.sem_data, 1);
  assert.equal(r.semValor, 1);
  assert.equal(r.semData, 1);
  assert.equal(r.porFonte.manual.n, 3);
  assert.equal(r.porFonte.nota.n, 1);
  assert.equal(r.porFonte.banco.n, 1);
  assert.equal(r.porFonte.pedido.n, 2);
  const outros = r.detalheOutros.filter((x) => x.cat === 'outros');
  assert.equal(outros.some((x) => x.estab === 'Mercado A' && x.origem === 'manual'), true);
  assert.equal(outros.some((x) => x.origem === 'nota'), true);
  assert.equal(outros.some((x) => x.origem === 'banco'), true);
  assert.equal(outros.some((x) => x.origem === 'pedido'), true);
  assert.equal(r.porMes && typeof r.porMes, 'object');
  // zero definido é diferente de não definido
  const zero = r.linhas.find((l) => l.categoria === 'alimentacao');
  assert.equal(zero.definido, true);
  assert.equal(zero.previsto, 0);
  // mês diferente selecionado retorna os dados do mês
  const outro = O.doPainel(estado, '2026-11', agora);
  assert.equal(outro.total.realizado, 99);
  assert.equal(Object.prototype.hasOwnProperty.call(outro.porMes, '2026-12'), true);
});

test('UX34: economia não vira R$ 0 quando não há base; explica cobertura, critério e universo separado', () => {
  const agora = Date.parse('2026-12-15T12:00:00Z');
  const e = resumoDaCasa({ extras: { gastos: [] }, compras: { pedidos: [
    { id: 'a', registros: [{ em: agora - 1000 }] }, { id: 'b', registros: [{ em: agora - 2000 }] },
  ], economia: [] }, mercadoProd: { compras: [{ dia: '2026-12-01', loja: 'X', nome: 'Arroz', total: 10 }] } }, agora);
  assert.equal(e.quantidade, 0);
  assert.ok(e.comprasMes >= 2);
  const a = app();
  const econ = a.slice(a.indexOf('function economiaDaCasa'), a.indexOf('function recorrenciaDaCasa'));
  for (const texto of ['Sem base de comparação', 'Economia ainda não calculável', 'preço pago foi confirmado',
    'mesmo anúncio/medida', 'mediana de 90 dias', 'preço anunciado não conta', 'não é R$ 0 de resultado',
    'nota fiscal', 'são outra conta e não entram aqui']) assert.ok(econ.includes(texto) || a.includes(texto), texto);
});

test('UX34: tela de orçamento tem mês que governa os dados, exclusões por motivo, Outros detalhado e link ao Dinheiro', () => {
  const a = app();
  const orc = a.slice(a.indexOf('function orcamentoDaCasa'), a.indexOf('// "Este mês R$ 0,00'));
  for (const texto of ["rascunhos.get('orc-ver') || baseO?.mes", "rascunhos.get('orc-mes') || (baseO?.mes && selecionado)", 'baseO.porMes?.[selecionado]',
    "mes.addEventListener('change'", 'De onde veio: ', 'excluidosPorMotivo', 'sem data', 'sem valor',
    'Gastos em Outros', 'Nada muda de categoria sozinho', "atalho('dinheiro/gastos', rotulo, classe)", 'Ver todos os gastos do mês',
    "'Ainda a pagar', aPagar === 0 && foraDaConta ? 'Não disponível'", 'não garante que o banco já debitou', 'Definir orçamento']) assert.ok(orc.includes(texto), texto);
  const nf = a.slice(a.indexOf('function comprasRegistradas'), a.indexOf('// ---------- Melhorias'));
  for (const texto of ['Origem: nota fiscal', 'Pacote/quantidade:', 'Preço por medida:', 'Notas não são somadas a gastos bancários sem conciliação',
    'm.lojaOriginal && m.lojaOriginal === m.loja', 'm.lojas.join']) assert.ok(nf.includes(texto), texto);
});
