'use strict';
// T-0235/UX40 — orçamento da Casa: escopo doméstico comprovado, conjunto canônico deduplicado e estado de pagamento honesto.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const O = require('./orcamento');
const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const agora = Date.parse('2026-12-17T15:00:00Z');

const estadoBase = () => ({ extras: {
  orcamentos: { '2026-12': { alimentacao: 300, manutencao: 200 } },
  gastos: [
    { id: 1, dia: '2026-12-01', valor: 100, cat: 'mercado', estab: 'Mercado A', area: 'casa' },
    { id: 2, dia: '2026-12-02', valor: 50, cat: 'construção', estab: 'Material', area: 'casa' },
    { id: 3, dia: '2026-12-03', valor: 16.97, cat: 'mercado', nota: true, documento: 'NF-1', estab: 'Mercado B' },
    { id: 4, dia: '2026-12-04', valor: 60, cat: 'combustível', estab: 'Posto' },
    { id: 5, dia: '2026-12-05', valor: 40, cat: 'lazer', estab: 'Cinema' },
    { id: 6, dia: '2026-12-06', valor: 30, cat: 'estudo e trabalho', estab: 'Software' },
    { id: 7, dia: '2026-12-07', valor: 20, cat: 'beleza', estab: 'Salão' },
    { id: 8, dia: '2026-12-08', valor: 25, cat: 'roupas', estab: 'Roupas' },
    { id: 9, dia: '2026-12-09', valor: 35, cat: 'comida fora', estab: 'Restaurante' },
    { id: 10, dia: '2026-12-10', valor: 70, cat: 'outros', estab: 'Área indefinida' },
    { id: 11, dia: '2026-12-11', valor: -20, cat: 'mercado', estab: 'Mercado A', area: 'casa' },
    { id: 12, dia: '2026-12-12', valor: null, cat: 'mercado', area: 'casa' },
    { id: 13, dia: '2026-11-12', valor: null, cat: 'mercado', area: 'casa' },
    { id: 14, dia: '2026-12-13', valor: 10, cat: 'mercado', area: 'casa', estab: 'Mercado C' },
    { id: 15, dia: '2026-12-14', valor: 10, cat: 'mercado', area: 'casa', estab: 'Mercado C' },
    { id: 16, dia: '2026-12-15', valor: 5, cat: 'outros', area: 'casa', estab: 'Casa' },
  ],
}, compras: { pedidos: [
  { id: 'p1', registros: [{ id: 'r1', loja: 'shopee', numero: 'S1', situacao: 'anotado', em: agora - 1000, cat: 'mercado',
    comprovantes: { compra: { dia: '2026-12-16', centavos: 2500 } } }] },
  { id: 'p2', registros: [{ id: 'r2', loja: 'amazon', numero: 'A2', situacao: 'anotado', em: agora - 1000, cat: 'mercado',
    leituraLoja: { situacao: 'processing', envio: null, pagamentos: ['approved'], em: agora - 500 },
    comprovantes: { compra: { dia: '2026-12-16', centavos: 3000 } } }] },
  { id: 'p3', registros: [{ id: 'r3', loja: 'amazon', numero: 'A3', situacao: 'anotado', em: agora - 1000, cat: 'mercado',
    leituraLoja: { situacao: 'confirmed', envio: null, pagamentos: ['approved'], em: agora - 500 },
    comprovantes: { compra: { dia: '2026-12-16', centavos: 4000 } } }] },
] } });

test('UX40: só gasto doméstico comprovado entra; fora do escopo e a classificar ficam separados', () => {
  const r = O.doPainel(estadoBase(), '2026-12', agora);
  // doméstico: 100 - 20 + 16.97 + 10 + 10 + 5 + 50 + pedido pago 40 = 211.97
  assert.equal(r.total.realizado, 211.97);
  assert.equal(r.total.comprometido, 30, 'pedido em separação é compromisso comprovado, não pago');
  assert.equal(r.total.conhecido, 241.97);
  assert.ok(!JSON.stringify(r).includes('R$ 1.781') && r.total.conhecido < 400, 'combustível/lazer/etc ficam fora do total Casa');
  assert.equal(r.excluidosPorMotivo.fora_escopo, 6, 'combustível, lazer, digital, salão, roupa e comida fora');
  assert.equal(r.excluidosPorMotivo.sem_escopo_domestico, 1, 'área indefinida fica pendente');
  assert.equal(r.aClassificar.quantidade, 1);
  assert.equal(r.aClassificar.total, 70);
  assert.equal(r.aClassificar.itens[0].estab, 'Área indefinida');
  assert.equal(r.semValor, 1, 'sem valor só no mês; novembro não conta em dezembro');
  assert.equal(r.linhas.find((l) => l.categoria === 'alimentacao').realizado, 156.97);
  assert.equal(r.linhas.find((l) => l.categoria === 'manutencao').realizado, 50);
  // a classificar e fora do escopo não aparecem em Outros do total confirmado
  assert.equal(r.linhas.find((l) => l.categoria === 'outros').realizado, 5);
  assert.equal(r.detalheOutros.every((x) => x.estab === 'Casa'), true);
});

test('UX40: pedido desconhecido com comprovante não vira pago; comprovante registrado fica explícito', () => {
  const r = O.doPainel(estadoBase(), '2026-12', agora);
  const p1 = r.pedidosSemEtapa?.find((x) => /S1/.test(x.id || '') || /S1/.test(x.numero || ''));
  assert.ok(p1, 'pedido desconhecido aparece fora do pago');
  assert.equal(p1.estadoPagamento, 'indefinido');
  assert.equal(p1.comprovanteRegistrado, true);
  assert.equal(r.total.realizado, 211.97, 'os 25 do pedido desconhecido não entram como pago');
});

test('UX40: conjunto canônico deduplicado fecha por fonte, categoria, detalhe e total centavo a centavo', () => {
  const r = O.doPainel(estadoBase(), '2026-12', agora);
  const somaFonte = Math.round(Object.values(r.porFonte).reduce((s, f) => s + f.total, 0) * 100) / 100;
  const somaCat = Math.round(r.linhas.reduce((s, l) => s + l.conhecido, 0) * 100) / 100;
  assert.equal(somaFonte, r.total.conhecido);
  assert.equal(somaCat, r.total.conhecido);
  assert.equal(r.porFonte.pedido.total, 70, 'pedido pago 40 + compromisso 30');
  // dois registros iguais de ids distintos na mesma fonte contam duas vezes
  const c = O.conciliarLancamentos({ banco: [{ id: 1, dia: '2026-12-01', valor: 10, estab: 'Mercado' }, { id: 2, dia: '2026-12-01', valor: 10, estab: 'Mercado' }] });
  assert.equal(c.unicos.length, 2);
  // id igual em fontes diferentes sem vínculo comprovado não deduplica
  const x = O.conciliarLancamentos({ banco: [{ id: '1', dia: '2026-12-01', valor: 10, estab: 'Mercado' }], pedido: [{ id: '1', dia: '2026-12-01', valor: 10, estab: 'Mercado' }] });
  assert.equal(x.unicos.length, 2, 'id não é prova entre fontes');
  // pluggyId é global e deduplica
  const y = O.conciliarLancamentos({ banco: [{ pluggyId: 'p', dia: '2026-12-01', valor: 10, estab: 'Mercado' }], pedido: [{ pluggyId: 'p', dia: '2026-12-01', valor: 10, estab: 'Mercado' }] });
  assert.equal(y.unicos.length, 1);
});

test('UX40: definir valida mês real, valor BRL e não atribui data ausente a mês aleatório', () => {
  const X = {};
  assert.equal(O.definir(X, '2026-13', 'alimentacao', 10).ok, false);
  assert.equal(O.definir(X, '2026-00', 'alimentacao', 10).ok, false);
  assert.equal(O.definir(X, '2026-12', 'alimentacao', '1.234,56').ok, true);
  assert.equal(X.orcamentos['2026-12'].alimentacao, 1234.56);
  assert.equal(O.definir(X, '2026-12', 'alimentacao', 'abc').ok, false);
  const semData = { extras: { gastos: [{ id: 1, dia: '', valor: 99, cat: 'mercado', area: 'casa' }, { id: 2, dia: '2026-12-01', valor: 10, cat: 'mercado', area: 'casa' }] } };
  const r = O.doPainel(semData, '2026-12', agora);
  assert.equal(r.total.realizado, 10, 'valor sem data fica fora do total do mês');
  assert.ok((r.excluidosPorMotivo.sem_data || 0) >= 1);
});

test('UX40: tela separa gasto doméstico, compromisso comprovado, a classificar e total conhecido', () => {
  const a = app();
  const orc = a.slice(a.indexOf('function orcamentoDaCasa'), a.indexOf('// "Este mês R$ 0,00'));
  for (const texto of ['Gasto doméstico identificado', 'Compromissos comprovados', 'A classificar (fora do total)', 'Total conhecido da Casa', 'Pago ou registrado',
    'categoria bancária', 'classificação doméstica', 'filtravel(\'orc-outros\'', 'nenhum lançamento é reclassificado automaticamente']) assert.ok(orc.includes(texto), texto);
});

test('UX46: saúde genérica não vira higiene da casa nem some do diagnóstico', () => {
  const r = O.doPainel({ extras: { gastos: [
    { id: 1, dia: '2026-12-01', valor: 100, cat: 'Saúde', estab: 'Farmácia' },
    { id: 2, dia: '2026-12-02', valor: 20, cat: 'higiene', estab: 'Mercado' },
  ] } }, '2026-12', agora);
  assert.equal(r.linhas.find((l) => l.categoria === 'higiene').realizado, 20);
  assert.equal(r.total.realizado, 20);
  assert.equal(r.aClassificar.quantidade, 1);
  assert.equal(r.aClassificar.total, 100);
  assert.equal(O.escopoDoGasto({ cat: 'saude', area: 'casa' }).cat, 'outros');
});
