'use strict';
// FIN05 (f03): Extrato e Banco fecham o mesmo total para a mesma fixture, com as diferenças nomeadas. Dados anonimizados.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./financeiro-consolidado');
const F = require('./fluxo');

const meus = ['Titular Exemplo'];
const banco = (id, conta, data, amount, description, extra = {}) => ({ id, accountId: conta, conta: 'Banco ' + conta, contaTipo: 'BANK', status: 'POSTED', date: data + 'T12:00:00.000Z', amount, type: amount < 0 ? 'DEBIT' : 'CREDIT', description, ...extra });
const cartao = (id, nome, data, amount, description) => ({ id, accountId: 'cc-' + nome, conta: nome, contaTipo: 'CREDIT', status: 'POSTED', date: data + 'T12:00:00.000Z', amount, type: amount < 0 ? 'CREDIT' : 'DEBIT', description });

// transferência A->B 2, salário 1000 (origem comprovada), "Entre contas" 500 sem evidência, resgate 100,
// compras 300 no cartão A, pagamentos 300 (cartão A) e 200 (cartão B, sem compras lidas), estorno 20, nota 10 ligada, dois gastos iguais de 15
const fixture = () => [
  banco('t1', 'A', '2026-12-05', -2, 'Transferência enviada|Titular Exemplo', { category: 'Same person transfer', operationType: 'PIX' }),
  banco('t2', 'B', '2026-12-05', 2, 'Transferência recebida|Titular Exemplo', { category: 'Same person transfer', operationType: 'PIX' }),
  banco('s1', 'A', '2026-12-06', 1000, 'Pix recebido Titular Exemplo', { operationType: 'PIX', paymentData: { payer: { name: 'Titular Exemplo', routingNumberISPB: '82639451' } } }),
  banco('n1', 'A', '2026-12-07', 500, 'Pix recebido Titular Exemplo', { category: 'Entre contas', operationType: 'PIX', paymentData: { payer: { name: 'Titular Exemplo' } } }),
  banco('r1', 'A', '2026-12-08', 100, 'Resgate RDB', { operationType: 'RESGATE_APLIC_FINANCEIRA' }),
  banco('pa', 'A', '2026-12-09', -300, 'Pagamento de fatura Cartao A'),
  banco('pb', 'A', '2026-12-09', -200, 'Pagamento de fatura Cartao B'),
  cartao('c1', 'Cartao A', '2026-12-03', 300, 'LOJA X'),
  cartao('c2', 'Cartao A', '2026-12-04', -20, 'Estorno LOJA X'),
  banco('d1', 'A', '2026-12-10', -15, 'Compra no debito|PADARIA'),
  banco('d2', 'A', '2026-12-10', -15, 'Compra no debito|PADARIA'),
];
const gastos = [{ id: 'g1', valor: 10, dia: '2026-12-11', desc: 'Nota', nota: true, vinculo: 'v1' }];

test('FIN05 f03: Extrato (caixa) e Banco fecham o mesmo total; competência difere só pelas diferenças nomeadas', () => {
  const trs = fixture();
  const { lancamentos, avisos } = L.consolidar({ trs, gastos, meus });
  const r = L.resumir(lancamentos);
  const m = F.porMes(trs, ['2026-12'], { meus })[0];
  // caixa do Extrato = entradas/saídas do Banco, em centavos
  assert.equal(r.caixa.entradas.centavos, Math.round(m.entradas * 100));
  assert.equal(-r.caixa.saidas.centavos, Math.round(m.saidas * 100));
  assert.equal(r.receitas.centavos, 100000, 'só o salário comprovado é receita; transferências, "Entre contas" e resgate ficam fora');
  assert.equal(m.entradas, 1000);
  assert.equal(r.fora['entre-contas'].centavos, 50000, 'a transferência própria sai nas duas pontas e o "Entre contas" sem evidência não é salário');
  // ponte caixa -> competência: pagamentos de fatura cobertos (-300) saem, compras do cartão (+300 -20 de estorno) e a nota (-10) entram
  const competencia = -r.despesas.centavos;
  assert.equal(competencia, 52000);
  assert.equal(-r.caixa.saidas.centavos - 30000 + 30000 - 2000 + 1000, competencia, 'diferenças: pagamento coberto, compras do cartão, estorno e nota');
  // pagamento do cartão B (sem compras lidas) não some: cobertura parcial explícita
  assert.deepEqual(avisos.filter((a) => a.tipo === 'fatura-cobertura-parcial').map((a) => a.ids), [['b:pb']]);
  assert.equal(lancamentos.find((x) => x.id === 'b:pa').fora, 'fatura');
  assert.equal(lancamentos.find((x) => x.id === 'b:pb').fora, null);
  // dois gastos legítimos iguais, com IDs distintos, contam os dois
  assert.equal(lancamentos.filter((x) => x.id === 'b:d1' || x.id === 'b:d2').filter((x) => !x.fora).length, 2);
});

test('FIN05 f03: nome próprio sozinho (mesmo com categoria Salary) não vira salário, no Extrato como no Banco', () => {
  const trs = [banco('x', 'A', '2026-12-06', 1000, 'Pix recebido Titular Exemplo', { category: 'Salary', operationType: 'PIX', paymentData: { payer: { name: 'Titular Exemplo' } } })];
  const r = L.resumir(L.consolidar({ trs, meus }).lancamentos);
  assert.equal(r.receitas.centavos, 0);
  assert.equal(F.porMes(trs, ['2026-12'], { meus })[0].entradas, 0);
});

test('FIN05 f03: o mesmo ID repetido na leitura conta uma vez; IDs distintos iguais contam as duas', () => {
  const um = banco('d', 'A', '2026-12-10', -15, 'Compra no debito|PADARIA');
  const r = L.resumir(L.consolidar({ trs: [um, { ...um }], meus }).lancamentos);
  assert.equal(r.despesas.centavos, -1500);
  assert.equal(r.fora.duplicada.quantidade, 1);
  assert.equal(F.porMes([um, { ...um }], ['2026-12'], { meus })[0].saidas, 15);
  assert.equal(L.resumir(L.consolidar({ trs: [um, { ...um, id: 'outro' }], meus }).lancamentos).despesas.centavos, -3000);
});

test('FIN05 f03: pagamento de fatura só some da competência com compras do MESMO cartão e do período', () => {
  const pg = banco('p', 'A', '2026-12-09', -300, 'Pagamento de fatura Cartao A');
  const depois = cartao('c', 'Cartao A', '2026-12-20', 300, 'LOJA'), antigaDemais = cartao('o', 'Cartao A', '2026-08-01', 300, 'LOJA'), certa = cartao('k', 'Cartao A', '2026-11-20', 300, 'LOJA');
  for (const compra of [depois, antigaDemais]) {
    const { lancamentos, avisos } = L.consolidar({ trs: [pg, compra], meus });
    assert.equal(lancamentos.find((x) => x.id === 'b:p').fora, null, 'sem compras do cartão no período o pagamento continua contando');
    assert.equal(avisos.some((a) => a.tipo === 'fatura-cobertura-parcial' && a.ids.includes('b:p')), true);
  }
  assert.equal(L.consolidar({ trs: [pg, certa], meus }).lancamentos.find((x) => x.id === 'b:p').fora, 'fatura');
});

test('L09: compra em dezembro e baixa em janeiro com nota sem valor deixam o total parcial', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-10T15:00:00Z') });
  const trs = [cartao('c', 'Cartao A', '2026-12-31', 90, 'Loja'), banco('p', 'A', '2027-01-08', -90, 'Pagamento de fatura Cartao A')];
  const { lancamentos } = L.consolidar({ trs, meus, gastos: [{ id: 7, notaId: 'nota', dia: '2027-01-02', valor: null, estab: 'Loja B' }] });
  assert.equal(lancamentos.find(x => x.id === 'b:p').fora, 'fatura');
  const r = L.resumir(lancamentos);
  assert.equal(r.caixa.saidas.centavos, -9000);
  assert.equal(r.parcial, true);
  assert.deepEqual(r.semValor, ['g:7']);
});
