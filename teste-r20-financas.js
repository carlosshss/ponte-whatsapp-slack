'use strict';
// R20 — integração financeira do assistente com o contrato REAL de contas.js (o mesmo do painel).
// Nenhum objeto é montado com os campos que a implementação procura: o estado é o que o vigia do
// banco grava (estado.banco.saldos com o formato de financas.saldos(); estado.banco.cartoes).
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarContas } = require('./contas');
const { situacaoFinanceira, textoCurto } = require('./financeiro-assistente');

function cenario({ saldos = undefined, cartoes = undefined } = {}) {
  const agora = Date.now();
  const h = new Date(agora - 3 * 3600000).toISOString().slice(0, 10), mes = h.slice(0, 7);
  const ontem = new Date(agora - 27 * 3600000).toISOString().slice(0, 10);
  const l = (n, nome, valor, tipo = 'despesa', data = mes + '-28') => ({ id: 'i' + n, n, tipo, nome, valor, data, pago: false });
  const estado = { contas: { lanc: [l(1, 'Salario', 5000, 'entrada'), l(2, 'Luz', 300), l(3, 'Net', 130, 'despesa', ontem < mes + '-01' ? mes + '-28' : ontem)] } };
  if (saldos !== undefined) estado.banco = { ...(estado.banco || {}), saldos };
  if (cartoes !== undefined) estado.banco = { ...(estado.banco || {}), cartoes };
  return { estado, contas: criarContas({ estado, salvarEstado() {} }), agora, mes, hoje: h };
}

// o MESMO formato que financas.saldos() devolve (em, contas, total, guardado, totalGuardado)
const saldosReais = (total, guardado = []) => ({ em: Date.now() - 10 * 60000, contas: [{ id: 'nu', nome: 'Nubank', valor: total }], total, guardado, totalGuardado: guardado.reduce((s, g) => s + g.valor, 0) });

test('R20 finanças: saldo lido do banco chega ao assistente (a R19 dizia "não informado")', () => {
  const { contas, agora } = cenario({ saldos: saldosReais(7699.9) });
  const s = situacaoFinanceira({ contas, agora });
  assert.equal(s.disponivel.status, 'ok');
  assert.equal(s.disponivel.emConta, 7699.9, 'campo real "total" de financas.saldos()');
  assert.equal(s.atualizacao.saldo.ha, '10 min', 'origem e idade da leitura');
  assert.match(s.fonte, /painel/);
});

test('R20 finanças: "livre" é exatamente o do painel (mesma fonte, sem cálculo paralelo)', () => {
  const { contas, agora } = cenario({ saldos: saldosReais(2000) });
  const s = situacaoFinanceira({ contas, agora });
  assert.equal(s.livre.valor, contas.livre().livre, 'mesmo número do painel');
  assert.equal(s.livre.valor, 2000 - 300 - 130, 'saldo − contas em aberto; o salário previsto não entra');
  assert.equal(s.previsoes.totalAReceber, 5000, 'previsão fica separada');
  assert.equal(s.compromissos.conferencia.confere, true);
  assert.match(textoCurto(s), /Sobram \*R\$ 1\.570,00\*/);
});

test('R20 finanças: saldo zero é zero; saldo não lido é indisponível', () => {
  const zero = cenario({ saldos: saldosReais(0) });
  const z = situacaoFinanceira({ contas: zero.contas, agora: zero.agora });
  assert.equal(z.disponivel.status, 'ok'); assert.equal(z.disponivel.emConta, 0);
  assert.equal(z.livre.valor, -430); assert.ok(z.alertas.some((a) => /faltam R\$ 430,00/.test(a)));
  const sem = cenario();
  const n = situacaoFinanceira({ contas: sem.contas, agora: sem.agora });
  assert.equal(n.disponivel.status, 'indisponivel'); assert.equal(n.livre.status, 'indisponivel');
  assert.equal(n.disponivel.emConta, undefined, 'nada de 0 inventado');
  assert.match(textoCurto(n), /Não consigo dizer/);
  assert.equal(situacaoFinanceira({}).status, 'indisponivel');
});

test('R20 finanças: faturas aberta, fechada, vencida, paga e futura, sem contar duas vezes', () => {
  const { contas, agora, mes } = cenario({ saldos: saldosReais(5000, [{ id: 'nu', nome: 'Nubank', valor: 1000 }]) });
  const venceu = mes + '-01';
  const cartoes = { em: Date.now(), lista: [
    { nome: 'Caixa', aVista: 50, vence: '2099-01-10', fecha: '2099-01-01', fechada: { total: 900, pago: 0, falta: 900, vence: venceu }, parcelas: [{ nome: 'Loja', valor: 100, numero: 5, total: 10, faltam: 6, resta: 600, cartao: 'Caixa', fim: '2099-06' }] },
    { nome: 'Inter', aVista: 0, vence: '2099-01-15', fechada: { total: 400, pago: 400, falta: 0, vence: venceu }, parcelas: [] },
  ] };
  const c2 = cenario({ saldos: saldosReais(5000), cartoes });
  const s = situacaoFinanceira({ contas: c2.contas, agora: c2.agora });
  const por = (e) => s.faturas.filter((f) => f.estado === e);
  assert.equal(por('vencida').length, 1); assert.equal(por('vencida')[0].valor, 900);
  assert.equal(por('paga')[0].cartao, 'Inter'); assert.equal(por('paga')[0].valor, 0);
  assert.equal(por('aberta')[0].valor, 50); assert.equal(por('aberta')[0].parcelasNoCiclo, 100);
  assert.equal(por('futura')[0].restante, 500, 'parcelas seguintes só informativas');
  assert.ok(s.alertas.some((a) => /fatura Caixa vencida/.test(a)));
  // compromisso = contas 430 + aberta 50 + parcela do ciclo 100 + fechada 900; a futura e a paga não entram
  assert.equal(s.compromissos.total, 1480);
  assert.equal(s.livre.valor, 5000 - 1480);
  assert.equal(s.livre.valor, c2.contas.livre().livre);
  void contas; void agora;
});
