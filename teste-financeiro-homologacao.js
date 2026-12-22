'use strict';
process.env.TZ = 'America/Sao_Paulo'; // O relógio das fixtures representa o horário de Brasília.
// Homologação financeira FIN01–FIN12 (fixtures sintéticas, sem dados reais).
const test = require('node:test');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { montarCartao } = require('./cartoes');
const { criarContas } = require('./contas');

const p = (data, valor, loja, n, total, compra) => ({ id: loja + data + n, date: data + 'T03:00:00.000Z', amount: valor, type: 'DEBIT', description: loja, status: 'POSTED', creditCardMetadata: { installmentNumber: n, totalInstallments: total, purchaseDate: compra + 'T03:00:00.000Z' } });
const av = (id, data, valor, loja) => ({ id, date: data, amount: valor, type: 'DEBIT', description: loja, status: 'POSTED' });
const cr = (id, data, valor, desc) => ({ id, date: data, amount: -valor, type: 'CREDIT', description: desc, status: 'POSTED' });
const fat = (venc, fechou, total, payments = [], extra = {}) => ({ dueDate: venc + 'T00:00:00.000Z', billClosingDate: fechou + 'T00:00:00.000Z', totalAmount: total, payments, ...extra });

test('FIN01: saldo zero/ausente com parcelas não fabrica crédito negativo', () => {
  const trs = [p('2026-12-05', 456.52, 'LOJA', 3, 3, '2026-09-01'), av('c1', '2026-12-03', 26.73, 'MERCADO'), av('c2', '2026-12-04', -26.73, 'MERCADO')];
  const fatura = fat('2026-12-10', '2026-11-30', 0);
  for (const conta of [{ balance: 0 }, {}]) {
    const c = montarCartao({ nome: 'Caixa', conta, faturas: [fatura], trs, hoje: '2026-12-12' });
    assert.notEqual(c.aVista, -456.52);
    assert.equal(c.valores.creditoComprovado.valor, 0);
    assert.equal(c.parcial, true);
    assert.equal(c.valores.faturaAberta.origem, 'desconhecido');
    assert.equal(c.valores.comprasCiclo.valor, 0);
    assert.equal(c.valores.parcelasCiclo.valor, 456.52);
  }
});

test('FIN01: total explícito 483,25 incluindo 456,52 é devido uma única vez', () => {
  const trs = [p('2026-12-05', 456.52, 'LOJA', 3, 3, '2026-09-01'), av('c1', '2026-12-03', 26.73, 'MERCADO')];
  const faturaPaga = fat('2026-12-10', '2026-11-30', 0, [{ amount: 0 }]);
  const aberta = fat('2027-01-10', '2026-12-30', 483.25, [], { status: 'OPEN' });
  const c = montarCartao({ nome: 'Caixa', conta: { balance: 0 }, faturas: [faturaPaga, aberta], trs, hoje: '2026-12-12' });
  assert.equal(c.aVista, 26.73);
  assert.equal(c.valores.faturaAberta.origem, 'explicito');
  assert.equal(c.valores.faturaAberta.valor, 26.73, 'total explícito já inclui as parcelas do ciclo');
  assert.equal(c.valores.parcelasCiclo.valor, 456.52);
  assert.equal(c.totalDevido, 483.25);
  assert.equal(c.valorPagar, 483.25);
  assert.equal(c.valores.creditoComprovado.valor, 0);
});

test('FIN01: crédito real não aumenta o saldo disponível e fica separado', (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const c = montarCartao({ nome: 'Visa', conta: { balance: -100 }, faturas: [fat('2026-12-10', '2026-11-30', 0)], trs: [cr('e', '2026-12-06', 100, 'LOJA X')], hoje: '2026-12-12' });
  assert.equal(c.aVista, -100);
  assert.equal(c.creditoComprovado, 100);
  assert.equal(c.valores.creditoComprovado.abateDoDevido, false);
  assert.equal(c.valorPagar, 0);
  const estado = { contas: { lanc: [] }, banco: { saldos: { em: Date.parse('2026-12-21T13:00:00Z'), contas: [{ id: 'a', nome: 'Conta', valor: 1000 }], total: 1000, guardado: [], totalGuardado: 0 }, cartoes: { em: Date.parse('2026-12-21T13:00:00Z'), lista: [c] } } };
  const contas = criarContas({ estado, salvarEstado() {} });
  assert.equal(contas.livre().conta, 1000);
  assert.equal(contas.livre().cartoes, 0, 'crédito do cartão não abate outras obrigações nem vira dinheiro');
  assert.equal(contas.doPainel().cartoes.totalCreditos, 100);
});

test('FIN01: fechada paga não vira obrigação, parcial e vencida ficam explícitas', () => {
  const paga = montarCartao({ nome: 'A', conta: { balance: 0 }, faturas: [fat('2026-12-10', '2026-11-30', 300, [{ amount: 300 }])], trs: [], hoje: '2026-12-12' });
  assert.equal(paga.valorPagar, 0);
  assert.equal(paga.valores.faturaFechadaEmAberto.valor, 0);
  const parcial = montarCartao({ nome: 'B', conta: { balance: 200 }, faturas: [fat('2026-12-10', '2026-11-30', 900, [{ amount: 300 }])], trs: [], hoje: '2026-12-12' });
  assert.equal(parcial.fechada.falta, 600);
  assert.equal(parcial.valorPagar, 600);
  assert.equal(parcial.valores.diferencaNaoConciliada.sinal, 'nenhuma');
});

test('FIN01: duas transações iguais com IDs distintos continuam contando', () => {
  const trs = [av('x1', '2026-12-03', 50, 'PADARIA'), av('x2', '2026-12-03', 50, 'PADARIA')];
  const c = montarCartao({ nome: 'A', conta: { balance: 100 }, faturas: [fat('2026-12-10', '2026-11-30', 0)], trs, hoje: '2026-12-12' });
  assert.equal(c.compras.length, 2);
  assert.equal(c.aVista, 100);
});

function contasCom({ saldos, cartoes = [], contas: lanc = [] }) {
  const estado = { contas: { lanc }, banco: { saldos, cartoes: { em: Date.parse('2026-12-21T13:00:00Z'), lista: cartoes } } };
  return { estado, c: criarContas({ estado, salvarEstado() {} }) };
}
const cartaoEstado = (nome, valor, extra = {}) => ({ id: extra.id || 'card-' + nome, nome, aVista: valor, vence: '2027-01-10', fecha: '2026-12-30', fechada: null, parcelas: [], ...extra });

test('FIN02: disponível agora, reservas e compromissos têm definições distintas', (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const saldos = { em: 1234, contas: [{ id: 'a', nome: 'A', valor: 1000 }, { id: 'b', nome: 'B', valor: 2000 }], total: 3000, guardado: [{ id: 'r1', nome: 'Reserva bloqueada', valor: 500, bloqueado: true }], totalGuardado: 500 };
  const cartoes = [cartaoEstado('Cartão', 300, { id: 'card-r1' })];
  const { c } = contasCom({ saldos, cartoes, contas: [{ id: 'l1', n: 1, tipo: 'despesa', nome: 'Conta', valor: 200, data: '2026-12-20', pago: false }] });
  // fixa o mês do snapshot para a fixture
  const p = { mes: '2026-12', aPagar: [{ nome: 'Conta', valor: 200, data: '2026-12-20', origem: 'anotada', n: 1 }], aReceber: [], cartoes: { total: 300, totalParcelas: 0, totalDevido: 300, casa: null, lista: [{ ...cartoes[0], aVista: 300 }], parcelas: [] } };
  const v = c.livre(p);
  assert.equal(v.conta, 3000);
  assert.equal(v.disponivelAgora, 3000);
  assert.equal(v.guardado, 500);
  assert.equal(v.patrimonio, 3500);
  assert.equal(v.compromissosBrutos, 500);
  assert.equal(v.margemAposCompromissos, 2500);
  assert.equal(v.livre, 2500, 'margem não inclui reservas');
  assert.equal(v.reservasBloqueadas, 500);
  assert.equal(v.reservasLivres, 0);
  assert.equal(v.cobertosPorGarantia, 0, 'nome parecido não prova vínculo');
  assert.equal(v.margemComGarantia, 2500);
  assert.equal(v.metricas.saldo_conta_corrente.valor, 3000);
  assert.equal(v.metricas.margem_apos_compromissos.valor, 2500);
});

test('FIN02: garantia por ID confirmada explica margem alternativa sem assumir liquidação', (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const saldos = { em: 1, contas: [{ id: 'a', nome: 'A', valor: 3000 }], total: 3000, guardado: [{ id: 'r1', nome: 'Reserva', valor: 500, bloqueado: true }], totalGuardado: 500 };
  const card = cartaoEstado('Cartão', 300, { id: 'r1' });
  const { c } = contasCom({ saldos, cartoes: [card], contas: [{ id: 'l1', n: 1, tipo: 'despesa', nome: 'Conta', valor: 200, data: '2026-12-20', pago: false }] });
  const p = { mes: '2026-12', aPagar: [{ nome: 'Conta', valor: 200, data: '2026-12-20', origem: 'anotada', n: 1 }], aReceber: [], cartoes: { total: 300, totalParcelas: 0, totalDevido: 300, casa: null, lista: [{ ...card, aVista: 300 }], parcelas: [] } };
  const v = c.livre(p);
  assert.equal(v.cobertosPorGarantia, 300);
  assert.equal(v.margemAposCompromissos, 2500);
  assert.equal(v.margemComGarantia, 2800, 'cobertura confirmada não vira resgate automático');
  assert.equal(v.disponivelAgora, 3000);
  assert.equal(v.guardados[0].vinculoConfirmado, true);
});

test('FIN02: corrente negativa mantém sinal; zero confirmado difere de desconhecido; CDB bloqueado não é livre', (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const neg = contasCom({ saldos: { em: 1, contas: [{ id: 'a', nome: 'A', valor: 200 }], total: -50, guardado: [{ id: 'r', nome: 'CDB', valor: 500, bloqueado: true }], totalGuardado: 500 } });
  const v = neg.c.livre({ mes: '2026-12', aPagar: [], aReceber: [], cartoes: null });
  assert.equal(v.conta, -50); assert.equal(v.disponivelAgora, -50); assert.equal(v.livre, -50);
  const zero = contasCom({ saldos: { em: 1, contas: [{ id: 'a', nome: 'A', valor: 0 }], total: 0, guardado: [], totalGuardado: 0 } });
  const z = zero.c.livre({ mes: '2026-12', aPagar: [], aReceber: [], cartoes: null });
  assert.equal(z.status, 'ok'); assert.equal(z.conta, 0);
  const parcial = contasCom({ saldos: { em: 1, contas: [{ id: 'a', nome: 'A', valor: null }], total: null, guardado: [], totalGuardado: 0 } });
  const par = parcial.c.livre({ mes: '2026-12', aPagar: [], aReceber: [], cartoes: null });
  assert.equal(par.status, 'parcial');
});

test('FIN02: troca de nome não cria vínculo de garantia; dois cartões do mesmo banco ligam só pelo ID', (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const saldos = { em: 1, contas: [{ id: 'a', nome: 'A', valor: 4000 }], total: 4000, guardado: [{ id: 'res-a', nome: 'Reserva', valor: 600 }], totalGuardado: 600 };
  const cards = [cartaoEstado('Banco X Visa', 200, { id: 'res-a' }), cartaoEstado('Banco X Gold', 100, { id: 'outro' })];
  const { c } = contasCom({ saldos, cartoes: cards });
  const p = { mes: '2026-12', aPagar: [], aReceber: [], cartoes: { total: 300, totalParcelas: 0, totalDevido: 300, casa: null, lista: cards, parcelas: [] } };
  const v = c.livre(p);
  assert.equal(v.cobertosPorGarantia, 200);
  assert.equal(v.reservasLivres, 400);
  assert.equal(v.margemComGarantia, 3900);
});

const iso = (s) => new Date(s);
test('FIN03: congelado 17/12 — janeiro entra uma vez, pagas não repetem e vencida fica visível', () => {
  const estado = {
    contas: { lanc: [
      { id: 'paga', n: 1, tipo: 'despesa', nome: 'Paga em dez', valor: 100, data: '2026-12-10', pago: true, pagoEm: '2026-12-05' },
      { id: 'atrasada', n: 2, tipo: 'despesa', nome: 'Vencida nov', valor: 70, data: '2026-11-29', pago: false },
      { id: 'jan', n: 3, tipo: 'despesa', nome: 'Prevista jan', valor: 200, data: '2027-01-15', pago: false },
      { id: 'entra', n: 4, tipo: 'entrada', nome: 'Entrada jan', valor: 3000, data: '2027-01-10', pago: false },
    ] },
    banco: {
      saldos: { em: 1000, contas: [{ id: 'a', nome: 'A', valor: 3000 }], total: 3000, guardado: [{ id: 'r', nome: 'Reserva', valor: 500, bloqueado: true }], totalGuardado: 500 },
      cartoes: { em: 1000, lista: [{ id: 'c1', nome: 'Cartao', aVista: 483.25, vence: '2027-01-07', fecha: '2026-12-30', fechada: null, parcelas: [] }] },
    },
  };
  const c = criarContas({ estado, salvarEstado() {} });
  const agora = iso('2026-12-17T12:00:00Z');
  const p = c.doPainel(agora), v = c.livre(p), proj = c.projecao(agora);
  assert.equal(p.hoje, '2026-12-17');
  assert.deepEqual(p.aPagar.filter((x) => x.nome === 'Paga em dez'), [], 'conta paga não volta');
  assert.ok(p.atrasadas.some((x) => x.nome === 'Vencida nov'));
  assert.equal(v.abertas, 0, 'débito de dezembro já pago não deduz de novo');
  assert.ok(!proj.faltaMes.some((x) => x.nome.includes('Cartao')), 'fatura de janeiro não é compromisso de dezembro');
  const fatJan = proj.faturas.filter((x) => x.nome === 'Cartao');
  assert.equal(fatJan.length, 1); assert.equal(fatJan[0].valor, 483.25); assert.equal(fatJan[0].vence, '2027-01-07');
  assert.equal(proj.disponivel, 3000, 'projeção começa só pelo saldo em conta; reserva 500 fica separada');
  assert.equal(proj.saldo, 3000 + 3000 - 200 - 483.25);
  assert.ok(proj.vencidas.some((x) => x.nome === 'Vencida nov' && x.valor === 70));
  assert.equal(proj.saldoConservador, proj.saldo - 70);
  assert.equal(proj.agenda.hojeEfetivo.valor, 3000);
  assert.ok(proj.agenda.ateFimMes.itens.every((x) => x.vence <= '2026-12-31'));
  assert.ok(proj.agenda.vencidas.itens.some((x) => x.nome === 'Vencida nov'));
  assert.deepEqual([proj.agenda.proximoMes.mes, proj.totais.contas, proj.totais.cartoes], ['2027-01', 200, 483.25]);
});

test('FIN03: virada do dia no fuso de São Paulo e fim de mês 28/29/30/31', () => {
  const estado = { contas: { lanc: [{ id: 'x', n: 1, tipo: 'despesa', nome: 'Luz', valor: 10, data: '2026-12-17', pago: false, serieId: 's1', fixo: true, diaFixo: 31 }] } };
  const c = criarContas({ estado, salvarEstado() {} });
  assert.equal(c.doPainel(iso('2026-12-17T02:30:00Z')).hoje, '2026-12-16', '23h30 de 16/12 em SP');
  assert.equal(c.doPainel(iso('2026-12-17T03:30:00Z')).hoje, '2026-12-17', '00h30 de 17/12 em SP');
  const H = require('./hora-sp');
  assert.equal(H.somarMeses('2026-01-31', 1), '2026-02');
  assert.equal(H.ultimoDiaDoMes('2026-02'), '2026-02-28');
  assert.equal(H.ultimoDiaDoMes('2028-02'), '2028-02-29');
  assert.equal(H.ultimoDiaDoMes('2026-04'), '2026-04-30');
  assert.equal(H.ultimoDiaDoMes('2026-07'), '2026-07-31');
});

test('FIN04: parcelamento 3/5 gera exatamente 4/5 e 5/5 e termina sem duplicar', () => {
  const h = new Date('2026-12-12T12:00:00Z');
  const estado = { contas: { seq: 1, lanc: [{ id: 'p', n: 1, tipo: 'despesa', nome: 'Notebook', valor: 100, data: '2026-12-10', pago: false, serieId: 's1', fixo: true, diaFixo: 10 }] } };
  const c = criarContas({ estado, salvarEstado() {} });
  assert.equal(c.configurarRecorrencia(1, 'parcelada', 3, 5, h).ok, true);
  const dez = c.doPainel(new Date('2026-12-12T12:00:00Z'));
  const pJan = dez.proximo.contas.find((x) => x.nome === 'Notebook');
  assert.equal(pJan.recorrencia.parcelaNumero, 4); assert.equal(pJan.recorrencia.parcelaTotal, 5);
  const jan = c.doPainel(new Date('2027-01-12T12:00:00Z'));
  const pFev = jan.proximo.contas.find((x) => x.nome === 'Notebook');
  assert.equal(pFev.recorrencia.parcelaNumero, 5); assert.equal(pFev.recorrencia.parcelaTotal, 5);
  const mar = c.doPainel(new Date('2027-02-12T12:00:00Z'));
  assert.equal(mar.proximo.contas.find((x) => x.nome === 'Notebook'), undefined, 'depois de 5/5 não gera 6/5');
  const todas = estado.contas.lanc.filter((x) => x.nome === 'Notebook');
  assert.deepEqual(todas.map((x) => x.parcelaNumero).sort(), [3, 4, 5]);
  // releitura/ reinício não duplica
  criarContas({ estado, salvarEstado() {} }).doPainel(new Date('2027-01-12T12:00:00Z'));
  assert.equal(estado.contas.lanc.filter((x) => x.nome === 'Notebook' && x.data.startsWith('2027-01')).length, 1);
});

test('FIN04: integrada não pode ser apagada, editada nem desativada, inclusive histórico', () => {
  const estado = { contas: { seq: 2, lanc: [
    { id: 'a', n: 1, tipo: 'despesa', nome: 'Internet', valor: 150, data: '2026-10-10', pago: true, integracao: 'internet' },
    { id: 'b', n: 2, tipo: 'despesa', nome: 'Internet', valor: 150, data: '2026-12-10', pago: false, integracao: 'internet' },
  ] } };
  const c = criarContas({ estado, salvarEstado() {} });
  assert.equal(c.apagarLancamento(1).ok, false);
  assert.equal(c.apagarLancamento(2).ok, false);
  assert.equal(c.editar(1, { valor: '1', data: '2026-10-11' }).ok, false);
  assert.equal(c.editar(2, { valor: '1', data: '2026-12-11' }).ok, false);
  assert.equal(c.configurarRecorrencia(2, 'encerrada', null, null, new Date('2026-12-12T12:00:00Z')).ok, false);
});

test('FIN04: desligar série preserva pagos; conta coberta em dezembro volta em janeiro sem prova', () => {
  const estado = { contas: { seq: 3, lanc: [
    { id: 'd', n: 1, tipo: 'despesa', nome: 'Academia', valor: 100, data: '2026-12-10', pago: true, serieId: 's-ac', fixo: true, diaFixo: 10 },
    { id: 'j', n: 2, tipo: 'despesa', nome: 'Academia', valor: 100, data: '2027-01-10', pago: false, serieId: 's-ac', fixo: true, diaFixo: 10 },
  ] }, banco: { cartoes: { em: 1, lista: [{ nome: 'Cartao', aVista: 0, fechada: null, parcelas: [] }] } } };
  const c = criarContas({ estado, salvarEstado() {} });
  c.irNoCartao('Academia', true, new Date('2026-12-12T12:00:00Z'));
  const dez = c.doPainel(new Date('2026-12-12T12:00:00Z'));
  assert.ok(!dez.aPagar.some((x) => x.nome === 'Academia' && x.data.startsWith('2026-12')));
  assert.ok(dez.aPagar.some((x) => x.nome === 'Academia' && x.data === '2027-01-10'), 'a ocorrência de janeiro (dentro dos 30 dias) aparece sem prova de cobertura');
  const jan = c.doPainel(new Date('2027-01-12T12:00:00Z'));
  assert.ok(jan.aPagar.some((x) => x.nome === 'Academia'), 'cobertura de dezembro não esconde janeiro sem prova');
  assert.equal(c.configurarRecorrencia(1, 'encerrada', null, null, new Date('2026-12-12T12:00:00Z')).ok, true);
  assert.equal(c.doPainel(new Date('2027-02-12T12:00:00Z')).proximo.contas.some((x) => x.nome === 'Academia'), false);
  assert.ok(estado.contas.lanc.find((x) => x.n === 1).pago, 'pagamento histórico preservado');
});

test('FIN04: desfazer pagamento conciliado preserva a evidência do banco e impede baixa duplicada', () => {
  const h = new Date('2026-12-10T12:00:00Z');
  const estado = { contas: { lanc: [{ id: 'luz', n: 1, tipo: 'despesa', nome: 'Energia', valor: 150, data: '2026-12-10', pago: false }] } };
  const c = criarContas({ estado, salvarEstado() {} });
  const tr = { id: 'tx1', date: '2026-12-10', amount: -153.2, type: 'DEBIT', description: 'Pagamento efetuado|CELESC DISTRIBUICAO', contaTipo: 'BANK' };
  c.conciliar([tr], h);
  const l = estado.contas.lanc[0];
  assert.equal(l.pago, true); assert.equal(l.conciliado, 'tx1'); assert.equal(l.evidenciaBanco.id, 'tx1');
  const msg = c.marcar(1, false);
  assert.match(msg, /conciliado no banco/);
  assert.equal(l.pago, true); assert.equal(l.conciliado, 'tx1'); assert.equal(l.valorBanco, 153.2);
  assert.deepEqual(c.conciliar([tr], h), [], 'não baixa de novo');
  // manual continua podendo ser desfeito, sem tocar em campo de banco
  const estadoManual = { contas: { lanc: [{ id: 'x', n: 1, tipo: 'despesa', nome: 'Cabelo', valor: 50, data: '2026-12-10', pago: false }] } };
  const manual = criarContas({ estado: estadoManual, salvarEstado() {} });
  manual.marcar(1, true); assert.equal(estadoManual.contas.lanc[0].pago, true);
  assert.match(manual.marcar(1, false), /voltou para em aberto/); assert.equal(estadoManual.contas.lanc[0].pago, false);
});

test('FIN05: consolidação separa caixa, competência, transferência própria, salário, fatura por cartão e estorno', () => {
  const fin = require('./financeiro-consolidado');
  const tr = (id, o) => ({ id, date: '2026-12-10T12:00:00.000Z', description: 'Compra', amount: -10, type: 'DEBIT', conta: 'Conta A', accountId: 'A', contaTipo: 'BANK', ...o });
  const trs = [
    tr('saida-entre', { description: 'Pix enviado|Joao Silva', amount: -2, operationType: 'PIX', conta: 'Conta A', accountId: 'A' }),
    tr('entra-entre', { description: 'Pix recebido|Joao Silva', amount: 2, type: 'CREDIT', operationType: 'PIX', conta: 'Conta B', accountId: 'B' }),
    tr('sal', { description: 'Pix recebido|Joao Silva', amount: 1000, type: 'CREDIT', category: 'salary', paymentData: { payer: { name: 'Joao Silva', routingNumberISPB: '82639451' } } }),
    tr('resgate', { description: 'Resgate RDB', amount: 100, type: 'CREDIT', operationType: 'RESGATE_APLIC_FINANCEIRA' }),
    tr('compraA', { contaTipo: 'CREDIT', conta: 'Cartão A', accountId: 'KA', amount: 300, description: 'Loja A' }),
    tr('pgA', { description: 'Pagamento de fatura Cartão A', amount: -300, category: 'credit card payment' }),
    tr('pgB', { description: 'Pagamento de fatura Cartão B', amount: -200, category: 'credit card payment' }),
    tr('estA', { contaTipo: 'CREDIT', conta: 'Cartão A', accountId: 'KA', amount: -20, type: 'CREDIT', description: 'Estorno Loja A' }),
  ];
  const gastos = [
    { id: 1, dia: '2026-12-10', valor: 10, desc: 'Padaria', nota: true, documento: 'NF1' },
    { id: 2, dia: '2026-12-10', valor: 10, desc: 'Padaria', banco: true, documento: 'NF1' },
    { id: 3, dia: '2026-12-11', valor: 7, desc: 'Cafe' },
    { id: 4, dia: '2026-12-11', valor: 7, desc: 'Cafe' },
  ];
  const { lancamentos, avisos } = fin.consolidar({ trs, gastos, meus: ['Joao Silva'] });
  const r = fin.resumir(lancamentos);
  const byId = (id) => lancamentos.find((x) => x.id === 'b:' + id);
  assert.equal(byId('saida-entre').fora, 'entre-contas');
  assert.equal(byId('entra-entre').fora, 'entre-contas');
  assert.equal(byId('sal').natureza, 'salario');
  assert.equal(byId('compraA').natureza, 'compra_credito');
  assert.equal(byId('pgA').fora, 'fatura');
  assert.equal(byId('pgA').coberturaFatura, 'compras_do_mesmo_cartao');
  assert.equal(byId('pgB').fora, null, 'pagamento sem compras do cartão não some');
  assert.equal(byId('pgB').coberturaFatura, 'parcial_incerta');
  assert.ok(avisos.some((a) => a.tipo === 'fatura-cobertura-parcial' && a.ids.includes('b:pgB')));
  assert.equal(r.receitas.centavos, 100000);
  assert.equal(r.despesas.centavos, -(30000 - 2000) - 20000 - (1000 + 700 + 700));
  assert.equal(r.fora['entre-contas'].ids.length, 2);
  assert.equal(r.fora.fatura.ids.includes('b:pgA'), true);
  assert.equal(r.fora.fatura.ids.includes('b:pgB'), false);
  assert.equal(r.fora.duplicada.ids.length, 1, 'nota/banco com mesmo documento conta uma vez');
  assert.equal(r.caixa.entradas.centavos, 100000, 'salário entra no caixa; resgate é reclassificado fora da renda');
  assert.equal(r.caixa.entradas.ids.includes('b:resgate'), false);
  assert.equal(r.caixa.saidas.ids.includes('b:pgA'), true, 'pagamento de fatura é caixa');
  assert.equal(r.caixa.saidas.ids.includes('b:compraA'), false, 'compra no cartão não é saída de caixa antes de pagar');
  assert.equal(r.caixa.saidas.ids.includes('b:saida-entre'), false);
  assert.equal(r.ponte.comprasCartao.centavos, -30000);
  assert.equal(r.ponte.pagamentosFatura.quantidade, 2);
});

test('FIN05: estornos iguais com IDs distintos não são deduplicados por aparência', () => {
  const fin = require('./financeiro-consolidado');
  const t = (id) => ({ id, date: '2026-12-10T12:00:00Z', description: 'Estorno|Loja X', amount: -20, type: 'CREDIT', contaTipo: 'CREDIT', conta: 'Cartão', accountId: 'K' });
  const { lancamentos } = fin.consolidar({ trs: [t('e1'), t('e2')] });
  const r = fin.resumir(lancamentos);
  assert.equal(lancamentos.filter((x) => x.id === 'b:e1' || x.id === 'b:e2').length, 2);
  assert.equal(r.estornos.centavos, 4000, 'dois estornos iguais contam os dois');
});

test('FIN05: rótulo Entre contas não vira salário só pelo nome próprio', () => {
  const fin = require('./financeiro-consolidado');
  const tr = { id: 'x', date: '2026-12-10T12:00:00Z', description: 'Pix recebido|Joao Silva', amount: 500, type: 'CREDIT', category: 'same person transfer', contaTipo: 'BANK', conta: 'Conta A' };
  const { lancamentos } = fin.consolidar({ trs: [tr], meus: ['Joao Silva'] });
  const x = lancamentos[0];
  assert.equal(x.fora, 'entre-contas');
  assert.equal(x.natureza, 'transferencia_propria');
  assert.equal(fin.resumir(lancamentos).receitas.centavos, 0);
});

test('FIN06: histórico do banco distingue zero, ausência, negativo, parcial e positivo com ponte e cobertura', () => {
  const F = require('./fluxo');
  const t = (id, data, conta, v, desc = 'Pix', op = 'PIX') => ({ id, date: data + 'T15:00:00Z', amount: v, type: v > 0 ? 'CREDIT' : 'DEBIT', operationType: op, description: desc, conta, accountId: conta, contaTipo: 'BANK' });
  const trs = [
    t('a1', '2026-12-02', 'a', 500, 'Transferência Recebida|Fulano'),
    t('a2', '2026-12-03', 'a', -100, 'Mercado'),
    t('e1', '2026-12-04', 'a', 1000, 'Pix parcelado (empréstimo)'),
    t('c1', '2026-12-05', 'c', -30, 'Compra'),
    t('n1', '2026-11-20', 'a', -100, 'Aplicação RDB', 'APLIC'),
  ];
  const saldos = { contas: [{ id: 'a', nome: 'A', valor: 900 }, { id: 'b', nome: 'B', valor: 0 }, { id: 'c', nome: 'C', valor: -50 }, { id: 'd', nome: 'D', valor: null }], guardado: [{ id: 'a', nome: 'A', valor: 300 }] };
  const r = F.saldosPorMes(trs, ['2026-10', '2026-11', '2026-12'], saldos);
  const b = (i, nome) => r[i].bancos.find((x) => x.nome === nome);
  assert.equal(b(2, 'A').estado, 'real');
  assert.equal(b(2, 'B').estado, 'zero_confirmado');
  assert.equal(b(2, 'C').estado, 'negativo'); assert.equal(b(2, 'C').conta, -50);
  assert.equal(b(2, 'D').estado, 'parcial');
  assert.equal(b(0, 'B').estado, 'sem_dado');
  assert.equal(r[2].bancos.every((x) => x.estado), true);
  assert.equal(r[2].saldoInicial, null, 'mês anterior incompleto deixa o inicial desconhecido em vez de inventar zero');
  assert.equal(r[2].ponte.saldoFinal, r[2].total);
  assert.equal(r[2].ponte.diferencaDesconhecida, true);
  assert.ok(r[2].ponte.formula.includes('saldo inicial'));
  const m = F.porMes(trs, ['2026-12'])[0];
  assert.ok(m.deOnde.some((g) => /Pix parcelado/.test(g.nome)));
  assert.equal(m.emprestimos, 1000);
  assert.equal(m.entradasRecorrentes, m.entradas - 1000);
  assert.equal(m.paraOnde.reduce((s, g) => s + g.valor, 0), m.saidas, 'categorias conciliam com o total do gráfico');
});

test('FIN07: gastos normalizam categoria, filtram, paginam e distinguem bruto/estorno/sem valor', async () => {
  const { criarPainel } = require('./painel');
  const estado = { extras: { gastos: [
    { id: 1, dia: '2026-12-01', valor: 10, cat: 'Mercado', desc: 'Feira', banco: true, pluggyId: 'a' },
    { id: 2, dia: '2026-12-02', valor: -3, cat: 'mercado', desc: 'Estorno Feira', banco: true, pluggyId: 'b' },
    { id: 3, dia: '2026-12-03', valor: 25, cat: 'supermercado', desc: 'Mercado do mês', manual: true },
    { id: 4, dia: '2026-12-04', valor: 30, cat: 'lazer', desc: 'Cinema', manual: true },
    { id: 5, dia: '2026-12-05', valor: null, cat: 'mercado', desc: 'Sem preço', manual: true },
    { id: 6, dia: '2026-11-20', valor: 40, cat: 'mercado', desc: 'Mês passado', manual: true },
  ] } };
  const painel = criarPainel({ base: require('os').tmpdir(), estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0 });
  const todos = (await painel.dados()).gastos;
  assert.equal(todos.total, 6);
  const mercado = (await painel.dados({ gastosCat: 'Mercado' })).gastos;
  assert.equal(mercado.total, 5, 'Mercado + mercado + supermercado + sem preço + mês passado');
  assert.equal(mercado.semValor, 1);
  assert.equal(mercado.totalBruto, 75);
  assert.equal(mercado.totalEstornos, -3);
  assert.equal(mercado.totalLiquido, 72);
  assert.equal(mercado.escopo.includes('não é o extrato'), true);
  const semValor = (await painel.dados({ gastosCat: 'mercado', gastosTexto: 'sem preco' })).gastos;
  assert.equal(semValor.totalValor, null, 'filtro só com sem valor não vira zero');
  const pag = (await painel.dados({ gastosMes: '2026-12', gastosPorPagina: '2', gastosPagina: '99' })).gastos;
  assert.equal(pag.pagina, pag.paginas); assert.equal(pag.itens.length, 1);
  assert.equal((await painel.dados({ gastosDe: 'data-invalida' })).gastos.total, 6);
  const cats = todos.categorias.map((c) => c.cat);
  assert.ok(cats.includes('mercado') && cats.includes('lazer'));
  assert.equal(cats.includes('supermercado'), false, 'alias foi normalizado para mercado');
  const apre = require('./painel-web-fonte').lerAppWeb();
  assert.match(apre, /Gastos por categoria \(segue o filtro da lista\)/);
  assert.match(apre, /Voltar aos gastos/);
  assert.match(apre, /linhaAbre\('Saídas do banco para explicar'[\s\S]{0,200}montar: itensPendencias/);
});

test('FIN07: o gráfico de categorias e a lista dão o mesmo total com o mesmo filtro', async () => {
  const { criarPainel } = require('./painel');
  const estado = { extras: { gastos: [
    { id: 1, dia: '2026-12-01', valor: 10, cat: 'Mercado', desc: 'Feira', manual: true },
    { id: 2, dia: '2026-12-02', valor: -3, cat: 'mercado', desc: 'Estorno Feira', manual: true },
    { id: 3, dia: '2026-12-04', valor: 30, cat: 'lazer', desc: 'Cinema', manual: true },
    { id: 4, dia: '2026-11-20', valor: 40, cat: 'mercado', desc: 'Mês passado', manual: true },
  ] } };
  const painel = criarPainel({ base: require('os').tmpdir(), estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0 });
  for (const [filtro, esperado] of [[{}, 77], [{ gastosMes: '2026-12' }, 37], [{ gastosCat: 'mercado' }, 47], [{ gastosMes: '2026-12', gastosCat: 'mercado' }, 7]]) {
    const g = (await painel.dados(filtro)).gastos;
    assert.equal(g.totalLiquido, esperado, JSON.stringify(filtro));
    assert.equal(Math.round(g.categorias.reduce((s, c) => s + c.valor, 0) * 100) / 100, g.totalLiquido, 'a soma das categorias do gráfico é o total da lista: ' + JSON.stringify(filtro));
  }
  // o gráfico da tela lê gastos.categorias e gastos.totalLiquido do backend, sem recalcular nem usar o mês inteiro
  const app = require('./painel-web-fonte').lerAppWeb();
  const i = app.indexOf('Gastos por categoria (segue o filtro da lista)'); assert.ok(i > 0, 'título novo');
  const trecho = app.slice(i - 700, i + 1500);
  assert.match(trecho, /gg\.categorias/); assert.match(trecho, /gg\.totalLiquido/);
  assert.doesNotMatch(trecho, /d\.porCategoria|d\.resumo\.totalMes/);
});

test('FIN08: parcelamento 10x na 5/10 mostra 6 restantes, 5 futuras e total restante 600', () => {
  const faturaPaga = fat('2026-12-10', '2026-11-30', 0, [{ amount: 0 }]);
  const trs = [];
  for (let n = 1; n <= 4; n++) trs.push(p('2026-0' + ((n + 7) % 12 + 1) + '-05', 100, 'LOJA', n, 10, '2026-08-05'));
  trs.push(p('2026-12-05', 100, 'LOJA', 5, 10, '2026-08-05'));
  const c = montarCartao({ nome: 'Caixa', conta: { balance: 600 }, faturas: [faturaPaga], trs, hoje: '2026-12-12' });
  const parc = c.parcelas.find((x) => x.nome.startsWith('Loja'));
  assert.ok(parc);
  assert.equal(parc.faltam, 6, '5..10 = 6 parcelas restantes incluindo a atual');
  assert.equal(parc.numero, 5);
  assert.equal(parc.resta, 600);
  assert.equal(parc.futuras, 500);
  assert.equal(parc.parcelasDepois, 5);
  assert.equal(parc.valor, 100);
  assert.equal(c.ciclos.parcelas.futuras, 500);
});

test('FIN08: duas compras idênticas legítimas geram duas séries de parcelas futuras', () => {
  const fin = require('./financeiro-consolidado');
  const mk = (id, n) => ({ id, date: '2026-12-10T12:00:00Z', description: 'Notebook', amount: 100, type: 'DEBIT', contaTipo: 'CREDIT', conta: 'Cartão', accountId: 'K', creditCardMetadata: { installmentNumber: n, totalInstallments: 3, purchaseDate: '2026-12-01T12:00:00Z' } });
  // duas compras idênticas: cada uma tem parcelas 1/3 lançadas com IDs distintos
  const { lancamentos } = fin.consolidar({ trs: [mk('a1', 1), mk('b1', 1), mk('a2', 2), mk('b2', 2)] });
  const fut = fin.parcelasFuturas(lancamentos, { hoje: '2026-12-01' });
  assert.equal(fut.length, 2, 'uma futura 3/3 para cada compra');
  assert.equal(fut.reduce((s, x) => s + x.centavos, 0), -20000);
  assert.equal(new Set(fut.map((x) => x.id)).size, 2);
});

test('FIN08: assistente e próximas parcelas usam o mesmo contrato e mostram truncamento quando houver', () => {
  const FA = require('./financeiro-assistente');
  const pasta = '2026-12-10';
  const faturaPaga = fat('2026-12-10', '2026-11-30', 0, [{ amount: 0 }]);
  const trs = [];
  for (let n = 1; n <= 4; n++) trs.push(p('2026-0' + ((n + 7) % 12 + 1) + '-05', 100, 'LOJA', n, 10, '2026-08-05'));
  trs.push(p('2026-12-05', 100, 'LOJA', 5, 10, '2026-08-05'));
  const card = montarCartao({ nome: 'Caixa', conta: { balance: 600 }, faturas: [faturaPaga], trs, hoje: pasta });
  const estados = FA.estadosDasFaturas({ lista: [card], parcelas: card.parcelas });
  const futura = estados.find((x) => x.estado === 'futura');
  assert.equal(futura.restante, 500);
  assert.equal(futura.parcelasDepois, 5);
  assert.equal(futura.restantesTotal, 6);
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /total estimado de todas/i);
  assert.match(app, /lista truncada em/);
});

test('FIN09: dois contratos lidos são preservados e apresentados sem confundir dívidas', async () => {
  const estado = {};
  const contratos = [
    { id: 'casa', nome: 'Financiamento da casa', valorContrato: 280000, contratoEm: '2025-01-10', fimEm: '2060-07-10', total: 412, pagas: 9, aVencer: 403, atrasadas: 0, saldoDevedor: 283960.17, pagamentos: [{ data: '2026-12-07', valor: 2116.48, extra: false }] },
    { id: 'carro', nome: 'Financiamento do carro', valorContrato: 60000, contratoEm: '2024-05-01', fimEm: '2029-05-01', total: 60, pagas: 20, aVencer: 40, atrasadas: 0, saldoDevedor: 30000, pagamentos: [{ data: '2026-12-08', valor: 900, extra: false }] },
  ];
  const c = criarContas({ estado, salvarEstado() {}, financiamentos: async () => contratos });
  const r = await c.atualizarFin();
  assert.equal(Object.keys(estado.contas.fin).length, 2, 'os dois contratos ficam guardados');
  assert.equal(r.totalContratos, 2);
  const d = c.doPainel(new Date('2026-12-12T12:00:00Z'));
  assert.equal(d.financiamentos.length, 2);
  assert.deepEqual(d.financiamentos.map((x) => x.nome), ['Financiamento da casa', 'Financiamento do carro']);
  assert.equal(d.financiamentos[0].contratoEm, '2025-01-10');
  assert.equal(d.financiamentos[1].saldoDevedor, 30000);
  assert.equal(d.financiamentos[0].estadoPagamento, 'pago');
  assert.match(c.textoFin(), /Financiamento do carro[\s\S]*Saldo devedor: R\$ 30\.000,00/);
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /Contrato: /);
  assert.match(app, /lista\.map\(carta\)/);
});

test('FIN09: contrato sem cartões continua disponível e dado ausente não vira zero', () => {
  const estado = { contas: { lanc: [
    { id: 'c', n: 1, tipo: 'despesa', nome: 'Casa', valor: 2000, data: '2026-12-10', pago: false },
  ], fin: { f: { id: 'f', nome: 'Financiamento da casa', valorContrato: null, contratoEm: null, fimEm: null, total: 100, pagas: 10, aVencer: 90, saldoDevedor: null, pagamentos: [{ data: '2026-11-05', valor: 2000 }] } } } };
  const c = criarContas({ estado, salvarEstado() {} });
  const d = c.doPainel(new Date('2026-12-12T12:00:00Z'));
  assert.equal(d.financiamentos.length, 1);
  assert.equal(d.financiamentos[0].saldoDevedor, null);
  assert.equal(d.financiamentos[0].contratoEm, null);
  assert.equal(d.aPagar.filter((x) => x.nome === 'Casa').length, 1, 'prestação aparece uma vez em Contas quando não há cartão lido');
  assert.equal(d.financiamentos[0].paga, false);
});

test('FIN10: interface neutraliza acusações, mostra disponível/negativo e preserva navegação', () => {
  const app = require('./painel-web-fonte').lerAppWeb();
  const css = fs.readFileSync(require('path').join(__dirname, 'painel-web', 'app.css'), 'utf8');
  assert.match(app, /Pode gastar agora/);
  assert.match(app, /Despesa \(conta a pagar\)[\s\S]*Receita \(dinheiro que entra\)/);
  assert.match(app, /Valor não conciliado/);
  assert.doesNotMatch(app, /Abatido pelo banco, sem detalhe/);
  assert.doesNotMatch(app, /ele abateu/);
  assert.match(app, /Contrato: /);
  assert.match(app, /Parcelas futuras \(estimativa/);
  assert.match(app, /Conciliada no banco/);
  assert.match(app, /Voltar às contas/);
  for (const px of [320, 360, 390, 430, 500, 768, 1280, 1440]) assert.match(css, new RegExp('(?:max|min)-width: ' + px + 'px'), String(px));
  assert.match(css, /\.negativo/);
  assert.match(app, /resultado previsto/i);
});

test('FIN11: snapshot e frescor das fontes são explícitos e faltas viram null', (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const agora = Date.parse('2026-12-21T13:00:00Z'), velho = agora - 3 * 3600000;
  const estado = {
    contas: { lanc: [] },
    banco: {
      saldos: { em: velho, contas: [{ id: 'a', nome: 'A', valor: 1000 }], total: 1000, guardado: [], totalGuardado: 0 },
      leituras: { saldo: { validaEm: velho, tentativaEm: agora - 60000, motivo: 'Pluggy fora' }, faturas: { tentativaEm: agora - 120000, motivo: 'faturas fora' } },
    },
  };
  const c = criarContas({ estado, salvarEstado() {} });
  const v = c.livre();
  assert.equal(v.leituras.saldo.estado, 'desatualizado');
  assert.equal(v.leituras.saldo.tentativaEm, agora - 60000);
  assert.equal(v.leituras.faturas.estado, 'erro');
  assert.equal(v.snapshot.asOf.saldo, velho);
  assert.equal(typeof v.snapshot.id, 'string');
  assert.equal(v.snapshot.estado.saldo, 'desatualizado');
  assert.equal(v.conta, 1000, 'a última leitura boa é preservada em vez de estimar por compras');
  const FA = require('./financeiro-assistente');
  const s = FA.situacaoFinanceira({ contas: c, agora });
  assert.equal(s.disponivel.emConta, 1000);
  assert.equal(s.metricas.saldo_conta_corrente.fonte, 'contas.livre().conta');
  assert.equal(FA.textoCurto(s).includes('Disponível agora'), true);
  assert.equal(FA.textoCurto(s).includes('Riscos:'), true);
});

test('FIN11: saldo ausente/parcial não vira zero em métrica nem no texto', () => {
  const estado = { contas: { lanc: [] }, banco: { saldos: { em: 1, contas: [{ id: 'a', nome: 'A', valor: null }], total: null, guardado: [], totalGuardado: 0 } } };
  const c = criarContas({ estado, salvarEstado() {} });
  const v = c.livre();
  assert.equal(v.conta, null);
  assert.equal(v.disponivelAgora, null);
  assert.equal(v.livre, null);
  assert.equal(v.metricas.saldo_conta_corrente.valor, null);
  assert.equal(v.metricas.saldo_conta_corrente.status, 'indisponivel');
  assert.equal(c.projecao(), null, 'sem saldo não inventa projeção');
  const FA = require('./financeiro-assistente');
  const s = FA.situacaoFinanceira({ contas: c });
  assert.equal(s.disponivel.emConta, null);
  assert.equal(s.livre.valor, null);
  assert.equal(s.metricas.saldo_livre.status, 'indisponivel');
  assert.match(FA.textoCurto(s), /Não consigo dizer quanto sobra/);
  assert.ok(s.alertas.some((a) => /leitura parcial/.test(a)));
  assert.match(c.comando('livre'), /leitura parcial/i);
});

// FIN01 (f03): fixture anonimizada, saldo 0 e três parcelas de 152,17 (soma 456,51).
const tresParcelas = () => [1, 2, 3].map((i) => p('2026-12-0' + i, 152.17, 'LOJA ' + i, 2, 6, '2026-11-01'));
const faturaAbertaInformada = (total) => ({ id: 'aberta-1', dueDate: '2027-01-10T00:00:00.000Z', billClosingDate: '2026-12-31T00:00:00.000Z', totalAmount: total, status: 'OPEN', payments: [] });

test('FIN01 f03: total aberto informado menor que as parcelas não fabrica crédito; fica "a conferir"', () => {
  for (const total of [0, 300]) {
    const c = montarCartao({ nome: 'Exemplo', conta: { balance: 0 }, faturas: [faturaAbertaInformada(total)], trs: tresParcelas(), hoje: '2026-12-17' });
    assert.equal(c.aVista, null, 'compras à vista desconhecidas, nunca negativas');
    assert.equal(c.parcial, true);
    assert.equal(c.ajuste, null);
    assert.equal(c.creditoComprovado, 0);
    assert.equal(c.valores.diferencaNaoConciliada.explicada, false);
    assert.equal(c.valorPagar, total, 'o total informado pelo banco é preservado');
    assert.equal(c.valores.valorPagar.centavos, total * 100);
    assert.equal(c.valores.parcelasCiclo.valor, 456.51);
  }
  const ok = montarCartao({ nome: 'Exemplo', conta: { balance: 0 }, faturas: [faturaAbertaInformada(456.52)], trs: tresParcelas(), hoje: '2026-12-17' });
  assert.equal(ok.aVista, 0.01, 'total que cobre as parcelas continua calculado');
});

test('FIN01 f03: saldo negativo somado às parcelas não vira crédito maior que o saldo', (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const c = montarCartao({ nome: 'Exemplo', conta: { balance: -50 }, faturas: [], trs: tresParcelas(), hoje: '2026-12-17' });
  assert.equal(c.aVista, null);
  assert.equal(c.parcial, true);
  assert.equal(c.valorPagar, 0);
  const texto = criarContas({ estado: { contas: { lanc: [] }, banco: { cartoes: { em: Date.parse('2026-12-21T13:00:00Z'), lista: [c] } } }, salvarEstado() {} }).textoCartoes();
  assert.match(texto, /a conferir/);
  assert.doesNotMatch(texto, /crédito de/);
});

test('FIN06: mês corrente é "até agora", mês sem histórico não vira zero e conta fica separada das reservas', () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const F = require('./fluxo'), SL = require('./saldo-livre');
  const t = (d, v, desc, c, op = 'PIX') => ({ id: d + v, date: d + 'T15:00:00Z', amount: v, type: v > 0 ? 'CREDIT' : 'DEBIT', operationType: op, description: desc, accountId: c, conta: c, contaTipo: 'BANK' });
  const trs = [t('2026-11-20', -1000, 'Aplicação RDB', 'a', 'APLIC'), t('2026-12-03', 600, 'Resgate RDB', 'a', 'RESGATE_APLIC_FINANCEIRA'), t('2026-12-04', -200, 'Transferência enviada|X', 'a'), t('2026-12-05', 50, 'Transferência Recebida|Y', 'b')];
  const saldos = { contas: [{ id: 'a', nome: 'A', valor: 900 }, { id: 'b', nome: 'B', valor: 50 }], total: 950, guardado: [{ id: 'a', nome: 'A', valor: 405 }], totalGuardado: 405 };
  const r = F.saldosPorMes(trs, ['2026-10', '2026-11', '2026-12'], saldos);
  // mês corrente: "até agora", conta e reservas da definição única (saldo-livre.js), nunca somadas
  const def = SL.calcularSaldo({ contas: saldos.contas, totalInformado: saldos.total, reservas: saldos.guardado, totalGuardadoInformado: saldos.totalGuardado }).reais;
  assert.equal(r[2].atual, true); assert.equal(r[2].rotulo, 'até agora'); assert.equal(r[1].atual, false); assert.equal(r[1].rotulo, null);
  assert.equal(r[2].emConta, def.conta); assert.equal(r[2].reservas, def.reservas);
  assert.equal(r[2].emConta, 950); assert.equal(r[2].reservas, 405);
  // outubro: nenhum banco tem lançamento até lá, então "sem histórico" e não R$ 0,00 nem 1.500
  assert.equal(r[0].semHistorico, true); assert.equal(r[0].emConta, null); assert.equal(r[0].reservas, null);
  // novembro: A tem dado, B não: B é null (não zero) e o total é só do que se conhece, marcado como parcial
  const b = (i, n) => r[i].bancos.find((x) => x.nome === n);
  assert.equal(b(1, 'B').emConta, null); assert.equal(b(1, 'B').reservas, null);
  assert.equal(b(1, 'A').emConta, 500); assert.equal(r[1].emConta, 500); assert.equal(r[1].emContaParcial, true); assert.equal(r[1].semHistorico, false);
  // painel: o texto diz "sem histórico" e "até agora"
  const app = require('./painel-web-fonte').lerAppWeb();
  const i = app.indexOf('const saldoDoMesTexto'), f = app.indexOf('function blocoBanco', i);
  assert.ok(i > 0, 'helper do painel existe');
  const ctx = { reais: (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',') };
  vm.runInNewContext(app.slice(i, f) + '; this.f = saldoDoMesTexto;', ctx);
  assert.deepEqual({ ...ctx.f(r[0]) }, { emConta: 'sem histórico', reservas: 'sem histórico', rotulo: '' });
  assert.equal(ctx.f(r[2]).emConta, 'R$ 950,00'); assert.equal(ctx.f(r[2]).reservas, 'R$ 405,00'); assert.equal(ctx.f(r[2]).rotulo, ' (até agora)');
  assert.match(ctx.f(r[1]).emConta, /R\$ 500,00 \(parcial/);
});

test('FIN07: filtro, paginação, totais e ligações manuais usam o mesmo universo', async () => {
  const { criarPainel } = require('./painel');
  const gastos = [];
  for (let i = 1; i <= 57; i++) {
    const mercado = i <= 15;
    gastos.push({ id: i, dia: '2026-12-' + String(1 + (i % 28)).padStart(2, '0'), valor: mercado ? 10 : 5, cat: mercado ? (i % 2 ? 'Mercado' : 'supermercado') : 'lazer', desc: 'Gasto ' + i, manual: true });
  }
  const estado = { extras: { gastos }, banco: { vinculos: [
    { id: 1, manual: true, tipo: 'manual', n: 1, gastos: [{ id: 3 }] },
    { id: 2, manual: true, tipo: 'manual', n: 2, gastos: [{ id: 40 }] },
  ] } };
  const painel = criarPainel({ base: require('os').tmpdir(), estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0 });
  const p1 = (await painel.dados({ gastosCat: 'mercado', gastosPorPagina: '10' })).gastos;
  assert.equal(p1.total, 15); assert.equal(p1.itens.length, 10); assert.equal(p1.paginas, 2);
  const p2 = (await painel.dados({ gastosCat: 'mercado', gastosPorPagina: '10', gastosPagina: '2' })).gastos;
  assert.equal(p2.itens.length, 5); assert.equal(p2.pagina, 2);
  assert.equal(p2.totalLiquido, 150); assert.equal(p2.totalValor, 150);
  assert.equal(p2.categorias.length, 1, 'totais por categoria só do que está filtrado');
  assert.equal(p2.categorias[0].valor, p2.totalLiquido, 'categoria concilia com o total do filtro');
  assert.deepEqual(p2.vinculos.map((v) => v.id), [1], 'ligação de outro gasto (lazer) não aparece com filtro Mercado');
  const sem = (await painel.dados()).gastos;
  assert.equal(sem.total, 57); assert.deepEqual(sem.vinculos.map((v) => v.id), [1, 2]);
});

test('FIN07: explicar uma saída do banco que já virou gasto não lança o valor duas vezes e desfaz', () => {
  const { criarExtras } = require('./extras');
  const { criarBanco } = require('./banco');
  const estado = { extras: { gastos: [] } };
  const extras = criarExtras({ base: require('os').tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => {}, claude: async () => 'ok' });
  extras.lancarCompraBanco({ valor: 50, estabelecimento: 'Loja Teste', dia: '2026-12-02', id: 'tx1' });
  const banco = criarBanco({ estado, salvarEstado() {}, financas: null, extras, enviar: async () => {} });
  estado.banco.pend.push({ n: 1, id: 'tx1', valor: 50, desc: 'Loja Teste', data: '2026-12-02' });
  assert.match(banco.comando('explico 1 mercado'), /lançada em \*mercado\*/);
  assert.equal(estado.extras.gastos.length, 1, 'continua um único gasto para a transação');
  assert.equal(estado.extras.gastos[0].cat, 'mercado');
  assert.equal(estado.extras.gastos[0].confirmado, true);
  banco.comando('desfaz vinculo 1');
  assert.equal(estado.extras.gastos.length, 1, 'desfazer não apaga o gasto que já existia');
  assert.equal(estado.extras.gastos[0].cat, 'outros');
  assert.equal(estado.banco.pend.length, 1);
});

test('Gastos (decisão do dono): abre no mês corrente de São Paulo; "Todos os meses" manda sem filtro; a escolha é respeitada', () => {
  const path = require('path'), vm = require('vm');
  const app = require('./painel-web-fonte').lerAppWeb();
  const i = app.indexOf('const GASTOS_POR_PAGINA'), f = app.indexOf('function campoGastos', i);
  assert.ok(i > 0 && f > i, 'trecho dos filtros de Gastos existe');
  const montar = (agoraIso) => {
    const Real = Date;
    const ctx = { rascunhos: new Map(), Intl, URLSearchParams, Date: class extends Real { constructor(...a) { super(...(a.length ? a : [agoraIso])); } } };
    vm.runInNewContext(app.slice(i, f) + '; this.q = consultaGastos;', ctx);
    return ctx;
  };
  // 01/01/2027 02:00 UTC ainda é 31/12/2026 em São Paulo: o mês corrente é dezembro, não janeiro
  const c = montar('2027-01-01T02:00:00.000Z');
  assert.equal(new URLSearchParams(c.q()).get('gastosMes'), '2026-12', 'sem escolha do usuário: mês corrente');
  c.rascunhos.set('gastos-mes', '2026-10');
  assert.equal(new URLSearchParams(c.q()).get('gastosMes'), '2026-10', 'a escolha do usuário é respeitada');
  c.rascunhos.set('gastos-mes', '*');
  assert.equal(new URLSearchParams(c.q()).has('gastosMes'), false, '"Todos os meses" não manda filtro de mês');
  assert.match(app, /\[MES_TODOS, 'Todos os meses'\]/);
});

// ---------- FIN11: cada número com a origem e o horário da sua fonte ----------
function cenarioFontes({ extrato = null } = {}) {
  const H = require('./hora-sp'), agora = Date.parse('2026-12-17T15:00:00Z'), hoje = H.dia(agora), mes = H.mes(agora);
  const l = (n, nome, valor, tipo, data) => ({ id: 'i' + n, n, tipo, nome, valor, data, pago: false });
  const estado = {
    contas: { lanc: [l(1, 'Salario', 5000, 'entrada', mes + '-05'), l(2, 'Luz', 300, 'despesa', mes + '-28')] },
    banco: {
      saldos: { em: agora - 600000, contas: [{ id: 'nu', nome: 'Nubank', valor: 2400 }], total: 2400, guardado: [], totalGuardado: 0 },
      cartoes: { em: agora - 900000, lista: [{ nome: 'Nubank', aVista: 800, vence: H.somarDias(hoje, 10), fecha: H.somarDias(hoje, 3), fechada: null, parcelas: [], compras: [{ id: 'c1', nome: 'Mercado', valor: 300, dia: hoje }], ajuste: 500, conferencia: { faturaAberta: 800, somaCompras: 300, diferenca: 500, bate: false } }] },
      ...(extrato ? { ultimo: extrato.validaEm, leituras: { extrato } } : {}),
    },
  };
  const contas = require('./contas').criarContas({ estado, salvarEstado() {} });
  return { estado, contas, agora };
}

test('FIN11: extrato nunca lido aparece como "nunca lido" no painel e no assistente, sem inventar hora', (t) => {
  const FA = require('./financeiro-assistente');
  const { contas, agora } = cenarioFontes();
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  const painel = contas.livre(contas.doPainel(new Date(agora)));
  assert.equal(painel.leituras.extrato.estado, 'nunca_lido');
  assert.equal(painel.leituras.extrato.validaEm, null);
  assert.equal(painel.leituras.saldo.estado, 'atual');
  const s = FA.situacaoFinanceira({ contas, agora });
  assert.equal(s.atualizacao.extrato.estado, 'nunca_lido');
  assert.equal(s.atualizacao.extrato.em, undefined);
});

test('FIN11: falha do extrato fica gravada no estado, mantém o último sucesso e painel e assistente dão o mesmo estado', async (t) => {
  const FA = require('./financeiro-assistente'), { criarBanco } = require('./banco');
  const T0 = Date.parse('2026-12-17T13:00:00Z');
  const { estado, contas, agora } = cenarioFontes({ extrato: { validaEm: T0, tentativaEm: T0, motivo: null } });
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  // 1) o vigia do banco tenta ler o extrato e falha: a tentativa e o motivo vão para o estado; validaEm não anda
  const financas = { pluggyOk: () => true, transacoes: async () => { throw new Error('Pluggy 500: sem resposta'); }, saldos: async () => estado.banco.saldos, nomes: () => ({}) };
  const banco = criarBanco({ estado, salvarEstado() {}, financas, extras: null, enviar: async () => {} });
  await assert.rejects(() => banco.tique(), /Pluggy 500/);
  const gravado = estado.banco.leituras.extrato;
  assert.equal(gravado.validaEm, T0, 'o último sucesso não rejuvenesce');
  assert.equal(gravado.tentativaEm, agora);
  assert.match(gravado.motivo, /Pluggy 500/);
  // 2) o painel (outra leitura do extrato, também falhando) lê e grava do estado, não só da memória
  const painelApi = require('./painel').criarPainel({ base: require('os').tmpdir(), estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas, tiposAvisos: {}, host: '127.0.0.1', porta: 0, intervaloBanco: 5 });
  await painelApi.dados();
  await new Promise((r) => setTimeout(r, 50));
  const d = await painelApi.dados();
  assert.equal(d.banco.leituras.extrato.estado, 'desatualizado');
  assert.equal(d.banco.leituras.extrato.validaEm, T0);
  assert.match(d.banco.leituras.extrato.motivo, /Pluggy 500/);
  // 3) painel (contas) e assistente dizem o mesmo
  const viaContas = contas.livre(contas.doPainel(new Date(agora))).leituras.extrato;
  const s = FA.situacaoFinanceira({ contas, agora });
  assert.equal(viaContas.estado, 'desatualizado');
  assert.equal(s.atualizacao.extrato.estado, viaContas.estado);
  assert.equal(s.atualizacao.extrato.estado, d.banco.leituras.extrato.estado);
  assert.equal(s.atualizacao.extrato.em, viaContas.validaEm);
  assert.ok(s.atualizacao.falhas.some((f) => /^extrato: .*Pluggy 500/.test(f)));
  // 4) o estado sobrevive ao reinício: um painel novo sobre o mesmo estado ainda vê a falha (antes o cache era só de memória)
  const reinicio = require('./painel').criarPainel({ base: require('os').tmpdir(), estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: { ...financas, transacoes: async () => new Promise(() => {}) }, tiposAvisos: {}, host: '127.0.0.1', porta: 0, intervaloBanco: 5 });
  const r = await reinicio.dados();
  assert.equal(r.banco.leituras.extrato.estado, 'desatualizado');
  assert.equal(r.banco.leituras.extrato.validaEm, T0);
});

test('FIN11: "Leitura por fonte" usa o horário e o estado do backend, não a hora em que o navegador recebeu a resposta', () => {
  const path = require('path'), vm = require('vm');
  const app = require('./painel-web-fonte').lerAppWeb();
  const i = app.indexOf('const ESTADO_LEITURA'), f = app.indexOf('function fonteFinanceira', i);
  assert.ok(i > 0 && f > i, 'helper das leituras por fonte existe');
  const ctx = { quandoLeitura: (ms) => '@' + ms, ultimaLeitura: new Date(999) };
  vm.runInNewContext(app.slice(i, f) + '; this.t = textoLeituraPorFonte;', ctx);
  const d = { dia: { livre: { leituras: { saldo: { estado: 'atual', validaEm: 111 }, faturas: { estado: 'desatualizado', validaEm: 222, motivo: 'x' } } } }, banco: { leituras: {} } };
  assert.equal(ctx.t(d), 'Leitura por fonte: Saldo atual (lido @111) · Faturas desatualizado (lido @222) · Extrato nunca lido');
  assert.doesNotMatch(ctx.t(d), /@999/, 'a hora do navegador não entra');
  assert.equal(ctx.t({ banco: { leituras: { extrato: { estado: 'erro', motivo: 'falhou' } } } }), 'Leitura por fonte: Saldo nunca lido · Faturas nunca lido · Extrato erro na leitura');
  assert.match(app, /getElementById\('leitura-fontes'\)/);
  assert.doesNotMatch(app, /A última leitura completa foi/, 'a falha não chama de "leitura completa" a hora do navegador');
});

test('FIN11: o total da fatura calculado pela Ponte não é atribuído ao banco (painel e assistente)', () => {
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.match(app, /conf\.origem === 'explicito' \? 'o total informado pelo banco' : 'o total calculado pela Ponte/);
  assert.doesNotMatch(app, /'Valor não conciliado: o total informado pelo banco é '/);
  const FA = require('./financeiro-assistente'), src = fs.readFileSync(require('path').join(__dirname, 'financeiro-assistente.js'), 'utf8');
  assert.match(src, /origem === 'explicito' \? 'o total da fatura é o do banco' : 'o total da fatura foi calculado pela Ponte/);
  assert.ok(FA);
});

test('L02: totais do payload, sinal e recorte chegam a Hoje, Dinheiro e cabeçalho', t => {
  const { carregarApp, texto } = require('./painel-dom-fixture');
  const { contas, agora } = cenarioFontes();
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  const app = carregarApp('#hoje'), c = contas.doPainel(new Date(agora));
  c.totais.contasProximos30.valor = 230.50;
  // f11-4: Hoje mostra "Pode gastar agora" (saldo - falta pagar), vindo de d.totais
  const d = { dia: { contas: c, livre: { conta: -42.30, margemAposCompromissos: -95.55 } },
    totais: { podeGastar: { valor: -272.80, saldo: -42.30 }, faltaPagar: { total: 230.50, quantidade: 1, rotulo: 'até 20/01' } } };
  const hoje = texto(app.ctx.indicadoresHoje(d));
  assert.match(hoje, /Pode gastar agora.*-.*272,80/s);
  assert.match(hoje, /230,50/);
  assert.doesNotMatch(hoje, /300,00|95,55/);
  assert.match(texto(app.ctx.blocoContas(d)), /Total listado em aberto.*?230,50/s);
  assert.match(texto(app.ctx.blocoSaldoAgora(d)), /Falta em conta.*95,55/s);
  app.ctx.document.querySelector = () => app.ctx.document.createElement('a');
  app.ctx.document.getElementById('atualizar').lastChild = app.ctx.document.createTextNode('');
  app.definir('D = {}; ultimaLeitura = new Date(); atualizarCabecalho()');
  const topo = app.ctx.document.getElementById('leitura-painel').textContent;
  assert.match(topo, /Atualizado às 12:00/);
  assert.doesNotMatch(topo, /Última leitura completa/);
  const grafico = texto(app.ctx.blocoGastosPorCategoria({ gastos: { totalLiquido: 41.75, categorias: [{ cat: 'mercado', valor: 31.50 }, { cat: 'outros', valor: 10.25 }] } }));
  assert.match(grafico, /segue o filtro.*41,75.*31,50.*10,25/s);
});

test('L02: painel e assistente distinguem a origem do total da fatura', t => {
  const { carregarApp, texto } = require('./painel-dom-fixture');
  const { contas, estado, agora } = cenarioFontes();
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  for (const origem of ['calculado', 'explicito']) {
    estado.banco.cartoes.lista[0].conferencia.origem = origem;
    estado.banco.cartoes.lista[0].compras[0].data = "2026-12-17";
    const f = require('./financeiro-assistente').situacaoFinanceira({ contas, agora }).faturas.find(x => x.estado === 'aberta');
    assert.match(f.conferencia.nota, origem === 'explicito' ? /do banco/ : /calculado pela Ponte/);
    const painel = texto(carregarApp().ctx.blocoCartoes(contas.doPainel(new Date(agora)).cartoes));
    assert.match(painel, origem === 'explicito' ? /total informado pelo banco/ : /total calculado pela Ponte/);
  }
});

test('L09: fechamento hoje e fatura anterior vencida continuam distintos', t => {
  const { estado, contas, agora } = cenarioFontes();
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  const c = estado.banco.cartoes.lista[0];
  c.fecha = '2026-12-17';
  c.fechada = { total: 120, pago: 20, falta: 100, vence: '2026-12-16', fecha: '2026-11-17' };
  const f = require('./financeiro-assistente').situacaoFinanceira({ contas, agora }).faturas;
  assert.equal(f.find(x => x.estado === 'vencida').valor, 100);
  assert.equal(f.find(x => x.estado === 'aberta').fecha, '2026-12-17');
  const { carregarApp, texto } = require('./painel-dom-fixture');
  c.compras[0].data = '2026-12-17';
  const tela = texto(carregarApp().ctx.blocoCartoes(contas.doPainel().cartoes));
  assert.match(tela, /fecha 17\/12/);
  assert.match(tela, /falta R\$\s*100,00/i);
});

test('L09: saldo parcial não vira margem disponível', t => {
  const { estado, contas, agora } = cenarioFontes();
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  estado.banco.saldos.total = null;
  estado.banco.saldos.contas[0].valor = null;
  const livre = contas.livre();
  assert.equal(livre.status, 'parcial');
  assert.equal(livre.margemAposCompromissos, null);
  const { carregarApp, texto } = require('./painel-dom-fixture');
  assert.match(texto(carregarApp().ctx.blocoSaldoAgora({ dia: { livre } })), /Não disponível/);
  delete estado.banco.saldos;
  assert.equal(contas.livre(), null);
  assert.equal(require('./financeiro-assistente').situacaoFinanceira({ contas, agora }).status, 'parcial');
});

test('L09: vencimento da fatura e conciliação exigem a identidade do destinatário', t => {
  const now = Date.parse('2026-12-01T15:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const lanc = ['Energia', 'Escola'].map((nome,i) => ({ id: 'x'+i, n: i+1, tipo: 'despesa', nome, valor: 150, data: '2026-12-10', pago: false, estimado: true }));
  const estado = { contas: { lanc, busca: { energia: { chegadas: { '2026-12': { venc: '2026-12-18' } } } } } };
  const c = criarContas({ estado, salvarEstado() {} });
  c.gerarFixos(new Date(now));
  assert.equal(lanc[0].data, '2026-12-18');
  lanc[1].data = lanc[0].data;
  const tr = { date: '2026-12-18', amount: -150, type: 'DEBIT', contaTipo: 'BANK' };
  c.conciliar([{ ...tr, id: 'sem', description: 'Pagamento' }], new Date(now));
  assert.ok(lanc.every(x => !x.pago));
  c.conciliar([{ ...tr, id: 'com', description: 'Pagamento efetuado|CELESC DISTRIBUICAO' }], new Date(now));
  assert.equal(lanc[0].conciliado, 'com');
  assert.equal(lanc[1].pago, false);
});
