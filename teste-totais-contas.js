'use strict';
// f06a, commit J: totais do Dinheiro vêm prontos do backend, com o nome do recorte. Fixture anonimizada, relógio fixo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const HOJE = new Date('2026-12-21T12:00:00-03:00');
const fonteApp = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');

function montar(lanc, { cartoesLidos = false } = {}) {
  const { criarContas } = require('./contas');
  const estado = { contas: { lanc, fixos: [] }, banco: { saldos: { em: HOJE.getTime(), total: 5000, contas: [{ nome: 'Banco', valor: 5000 }], guardado: [], totalGuardado: 0 } } };
  if (cartoesLidos) estado.banco.cartoes = { em: HOJE.getTime(), lista: [] };
  return criarContas({ estado, salvarEstado() {} });
}
const L = (n, nome, valor, data) => ({ n, nome, valor, data, tipo: 'despesa', pago: false });

test('totais do backend: contas do mês e dos próximos 30 dias, cada um com o nome do recorte', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: HOJE.getTime() });
  const c = montar([L(1, 'Luz fictícia', 100, '2026-12-28'), L(2, 'Água fictícia', 50.5, '2026-12-30'), L(3, 'Internet fictícia', 80, '2027-01-10'),
    L(4, 'Longe fictícia', 999, '2027-03-10'), L(5, 'Velha fictícia', 77, '2026-10-05')]);
  const p = c.doPainel(HOJE);
  assert.equal(p.totais.contasMes.valor, 150.5);
  assert.equal(p.totais.contasMes.recorte, 'mes');
  assert.equal(p.totais.contasMes.quantidade, 2);
  assert.equal(p.totais.contasProximos30.valor, 230.5, 'mês + próximos 30 dias (a mesma janela do WhatsApp), sem o que está depois');
  assert.equal(p.totais.contasProximos30.recorte, 'proximos_30_dias');
  assert.equal(p.totais.contasProximos30.janelaDias, 30);
  assert.equal(p.totais.contasProximos30.quantidade, 3);
  assert.match(c.aPagar(HOJE), /Total: R\$ 230,50/, 'o texto do WhatsApp usa a mesma janela');
});

test('totais do backend: valor de conta ausente deixa o total null (ausência não é zero)', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: HOJE.getTime() });
  const c = montar([L(1, 'Luz fictícia', 100, '2026-12-28'), L(2, 'Sem valor fictícia', null, '2026-12-29')]);
  const p = c.doPainel(HOJE);
  assert.equal(p.totais.contasMes.valor, null);
  assert.equal(p.totais.contasProximos30.valor, null);
});

test('faturas e parcelas a pagar: total pronto no backend, null sem leitura dos cartões', () => {
  const { criarContas } = require('./contas');
  const estado = { contas: { lanc: [] }, banco: { saldos: { em: 1, total: 7928.10, contas: [{ nome: 'Banco', valor: 7928.10 }], guardado: [{ id: 'pg', nome: 'Reserva fictícia', valor: 2022.15 }], totalGuardado: 2022.15 } } };
  const c = criarContas({ estado, salvarEstado() {} });
  const p = { mes: '2026-12', aPagar: [{ nome: 'Energia fictícia', valor: 200, data: '2026-12-20' }], aReceber: [],
    cartoes: { total: 862.29, totalParcelas: 200, casa: { valor: 800, paga: false }, lista: [{ id: 'pg', nome: 'Cartão fictício', aVista: 600, vence: '2027-01-10', fechada: { falta: 262.29, vence: '2026-12-20' } }], parcelas: [{ nome: 'Compra fictícia', cartao: 'Cartão fictício', valor: 200, numero: 2, total: 5 }] } };
  assert.equal(c.livre(p).detalheCompromissos.totalFaturasParcelas, 1062.29);
  p.cartoes = null;
  assert.equal(c.livre(p).detalheCompromissos.totalFaturasParcelas, null);
});

test('app.js não soma mais as listas de contas e de faturas no navegador', () => {
  const f = fonteApp();
  assert.ok(!/totalConhecido\(emAberto\)/.test(f), 'Contas em aberto (Hoje) soma no navegador');
  assert.ok(!/totalConhecido\(c\.aPagar\)/.test(f), 'Total listado em aberto soma no navegador');
  assert.ok(!/totalConhecido\(itens\)/.test(f), 'Total a pagar soma no navegador');
  assert.ok(!/detalheCompromissos\.itens\.filter/.test(f), 'Faturas e parcelas soma no navegador');
  assert.match(f, /totais\?\.contasProximos30/);
  assert.match(f, /detalheCompromissos\.totalFaturasParcelas/);
});
