'use strict';
// T-0235/UX22 — reconciliação financeira: identidade comprovada, sinal, escopo, pedidos e categorias.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const O = require('./orcamento');

test('UX22: identificadores comprovados deduplicam; compras iguais com IDs distintos contam duas', () => {
  const r = O.conciliarLancamentos({
    banco: [
      { dia: '2026-12-05', valor: 50, estab: 'Mercado', pluggyId: 'p1' },
      { dia: '2026-12-05', valor: 50, estab: 'Mercado', id: 'b1' },
      { dia: '2026-12-05', valor: 50, estab: 'Mercado', id: 'b2' },
    ],
    pedido: [{ dia: '2026-12-05', valor: 50, estab: 'Mercado', pluggyId: 'p1' }],
  });
  assert.equal(r.unicos.length, 3, 'pluggyId igual conta uma; dois IDs distintos contam duas');
  assert.equal(r.duplicados.length, 1);
  assert.equal(r.divergencias.length, 0);
  const c = O.conciliarLancamentos({
    a: [{ dia: '2026-12-01', valor: 100, estab: 'X', pluggyId: 'z' }],
    b: [{ dia: '2026-12-01', valor: 120, estab: 'X', pluggyId: 'z' }],
  });
  assert.equal(c.divergencias.length, 1, 'valor divergente do mesmo fato fica visível');
  assert.equal(c.unicos.length, 1, 'não soma duas vezes o mesmo fato');
});

test('UX22: sem id, compra repetida legítima conta duas e repetição entre fontes fica a conferir', () => {
  const mesmaFonte = O.conciliarLancamentos({ banco: [
    { dia: '2026-12-05', valor: 30, estab: 'Padaria' },
    { dia: '2026-12-05', valor: 30, estab: 'Padaria' },
  ] });
  assert.equal(mesmaFonte.unicos.length, 2, 'duas compras iguais no mesmo dia e lugar não somem');
  const entreFontes = O.conciliarLancamentos({ banco: [{ dia: '2026-12-05', valor: 30, estab: 'Padaria' }],
    pedido: [{ dia: '2026-12-05', valor: 30, estab: 'Padaria' }] });
  assert.equal(entreFontes.unicos.length, 1, 'mesma data/valor/estabelecimento sem id não soma em dobro');
  assert.equal(entreFontes.ambiguos.length, 1, 'mas fica visível como a conferir');
});

test('UX22: estorno/negativo reduz o realizado; valor ausente é excluído e não vira zero silencioso', () => {
  const r = O.resumo({}, '2026-12', { gastos: [
    { dia: '2026-12-02', valor: 100, cat: 'alimentacao', id: 'a' },
    { dia: '2026-12-03', valor: -20, cat: 'alimentacao', id: 'b' },
    { dia: '2026-12-04', cat: 'alimentacao', id: 'c' },
    { dia: '2026-12-05', valor: null, cat: 'alimentacao', id: 'd' },
  ] });
  assert.equal(r.total.realizado, 80, '100 de compra menos 20 de estorno');
  assert.equal(r.semValor, 2, 'dois lançamentos sem valor ficam fora e contados');
  const linha = r.linhas.find((l) => l.categoria === 'alimentacao');
  assert.equal(linha.realizado, 80);
  assert.equal(linha.definido, false);
  assert.equal(linha.restante, 0, 'sem orçamento definido não gera saldo negativo');
});

test('UX22: orçamento zero cadastrado é diferente de indefinido e total por categoria bate', () => {
  const X = {};
  O.definir(X, '2026-12', 'alimentacao', 0);
  O.definir(X, '2026-12', 'limpeza', 100);
  const r = O.resumo(X, '2026-12', { gastos: [
    { dia: '2026-12-01', valor: 50, cat: 'alimentacao', id: '1' },
    { dia: '2026-12-02', valor: 40, cat: 'limpeza', id: '2' },
    { dia: '2026-12-03', valor: 10, cat: 'categoria-desconhecida', id: '3' },
  ] });
  const ali = r.linhas.find((l) => l.categoria === 'alimentacao'), lim = r.linhas.find((l) => l.categoria === 'limpeza');
  assert.equal(ali.definido, true);
  assert.equal(ali.previsto, 0);
  assert.equal(ali.restante, -50, 'orçamento zero definido mostra estouro');
  assert.equal(lim.restante, 60);
  assert.equal(r.linhas.find((l) => l.categoria === 'outros').realizado, 10, 'só o não classificado vai para Outros');
  const soma = Math.round(r.linhas.reduce((s, l) => s + l.conhecido, 0) * 100) / 100;
  assert.equal(soma, r.total.conhecido, 'total por categorias igual ao total conhecido');
});

test('UX22: pedido pago não vira compromisso; pedido pendente não vira pago; vínculo bancário não duplica', () => {
  const estado = { extras: { gastos: [
    { dia: '2026-12-02', valor: 120, cat: 'alimentacao', estab: 'Amazon', id: 1, banco: true, pluggyId: 'banco-1' },
  ] }, compras: { pedidos: [
    { id: 'p1', registros: [
      { id: 'r1', loja: 'amazon', situacao: 'anotado', cat: 'alimentacao', comprovantes: { compra: { dia: '2026-12-02', centavos: 12000 } }, vinculos: { compra: { id: 'x' } } },
    ] },
    { id: 'p2', registros: [
      { id: 'r2', loja: 'shopee', situacao: 'anotado', cat: 'higiene', comprovantes: { compra: { dia: '2026-12-08', centavos: 5000 } } },
      { id: 'r3', loja: 'shopee', numero: 'S2', situacao: 'anotado', cat: 'higiene', leituraLoja: { em: Date.now(), situacao: 'processing' }, comprovantes: { compra: { dia: '2026-12-09', centavos: 3000 } } },
      { id: 'r4', loja: 'amazon', numero: 'A3', situacao: 'anotado', cat: 'outros' },
    ] },
  ] } };
  // O vínculo do r1 aponta para o gasto do banco pelo id real da fonte
  const F = require('./compras-financeiro');
  const fontes = F.fontesFinanceiras(estado);
  assert.ok(fontes.length >= 1);
  estado.compras.pedidos[0].registros[0].vinculos = { compra: { id: fontes[0].id } };
  const r = O.doPainel(estado, '2026-12');
  assert.equal(r.total.realizado, 120, 'vínculo bancário não duplica; pedido sem etapa comprovada não vira pago');
  assert.equal(r.total.comprometido, 30, 'pedido em separação fica comprometido, não pago');
  assert.equal(r.pedidosSemEtapa.length, 1, 'comprovante registrado sem etapa comprovada fica explícito fora do pago');
  assert.ok(r.semData >= 1, 'pedido sem data/valor fica excluído explicitamente');
  assert.ok(r.excluidosPorMotivo.pedido_sem_data_ou_valor >= 1);
  assert.equal(r.parcial, true);
});

test('UX22: tela mostra exclusão explícita e orçamento zero definido', () => {
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /excluída, não zero/);
  assert.match(app, /'Sem limite definido' : 'Limite ' \+ reais\(l\.previsto \|\| 0\)/);
  assert.match(app, /sem identificador/);
});
