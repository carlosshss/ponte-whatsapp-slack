'use strict';
// FIN02 (f03): uma definição só de saldo livre, em centavos. Fixture anonimizada.
// Contas A=1.000 e B=2.000; reserva bloqueada 400; reserva 500 ligada (por ID) ao cartão de fatura 300; conta de 200.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { calcularSaldo } = require('./saldo-livre');
const { criarContas } = require('./contas');
const FA = require('./financeiro-assistente');

const AGORA = Date.parse('2026-12-17T15:00:00Z');
function cenario() {
  const estado = {
    contas: { lanc: [{ id: 'l1', n: 1, tipo: 'despesa', nome: 'Conta de luz', valor: 200, data: '2026-12-20', pago: false }] },
    banco: {
      saldos: { em: AGORA - 600000, contas: [{ id: 'a', nome: 'Conta A', valor: 1000 }, { id: 'b', nome: 'Conta B', valor: 2000 }], total: 3000,
        guardado: [{ id: 'r1', nome: 'CDB preso', valor: 400, bloqueado: true }, { id: 'r2', nome: 'Reserva ligada', valor: 500 }], totalGuardado: 900 },
      cartoes: { em: AGORA - 600000, lista: [{ id: 'r2', nome: 'Cartão X', aVista: 300, vence: '2027-01-10', fecha: '2026-12-30', fechada: null, parcelas: [] }] },
    },
  };
  return { estado, contas: criarContas({ estado, salvarEstado() {} }) };
}

test('FIN02 f03: a função única fecha em centavos inteiros', () => {
  const r = calcularSaldo({ contas: [{ valor: 0.1 }, { valor: 0.2 }], reservas: [{ valor: 0.3 }], compromissosBrutos: 0.1 });
  assert.equal(r.centavos.conta, 30);
  assert.equal(r.centavos.patrimonio, 60);
  assert.equal(r.centavos.margem, 20);
  for (const v of Object.values(r.centavos)) assert.ok(Number.isInteger(v));
  const neg = calcularSaldo({ contas: [{ valor: -50 }], compromissosBrutos: 10 });
  assert.equal(neg.centavos.conta, -5000, 'saldo negativo mantém o sinal');
  assert.equal(neg.centavos.margem, -6000);
  const sem = calcularSaldo({ contas: [{ valor: null }] });
  assert.equal(sem.centavos.conta, null, 'ausência não é zero');
  assert.equal(sem.parcial, true);
});

test('FIN02 f03: Dinheiro, payload do painel, assistente e projeção devolvem o mesmo número', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: AGORA });
  const { contas } = cenario();
  const p = contas.doPainel(new Date(AGORA));
  const v = contas.livre(p);
  // números esperados, escritos à mão na fixture
  assert.equal(v.conta, 3000);
  assert.equal(v.disponivelAgora, 3000);
  assert.equal(v.guardado, 900);
  assert.equal(v.patrimonio, 3900);
  assert.equal(v.compromissosBrutos, 500);
  assert.equal(v.livre, 2500);
  assert.equal(v.margemComGarantia, 2800);
  // reservas separadas: livre 200 (500 - fatura 300), vinculada 300, indisponível 400; soma = reservas
  assert.equal(v.reservasLivres, 200);
  assert.equal(v.reservasVinculadas, 300);
  assert.equal(v.reservasIndisponiveis, 400);
  assert.equal(v.reservasLivres + v.reservasVinculadas + v.reservasIndisponiveis, v.guardado);
  assert.deepEqual([v.centavos.conta, v.centavos.reservas, v.centavos.patrimonio, v.centavos.margem], [300000, 90000, 390000, 250000]);

  const s = FA.situacaoFinanceira({ contas, agora: AGORA });
  const m = FA.metricas(s, { painel: p, livreDoPainel: v });
  assert.equal(m.saldo_livre.valor, v.livre);
  assert.equal(m.disponivel_agora.valor, v.conta);
  assert.equal(m.patrimonio_caixa_reservas.valor, v.patrimonio);
  assert.equal(m.reservas_livres.valor, v.reservasLivres);
  assert.equal(m.reservas_vinculadas.valor, v.reservasVinculadas);
  assert.equal(m.reservas_indisponiveis.valor, v.reservasIndisponiveis);
  assert.equal(s.livre.valor, v.livre);
  assert.equal(s.disponivel.emConta, v.conta);

  const proj = contas.projecao(new Date(AGORA));
  assert.equal(proj.composicao.saldo.emConta, v.conta);
  assert.equal(proj.composicao.saldo.patrimonio, v.patrimonio);
  assert.equal(proj.disponivel, v.conta);

  const texto = contas.comando('quanto posso gastar');
  assert.match(texto, /Disponível agora: R\$ 3\.000,00/);
  assert.match(texto, /Margem[^\n]*2\.500,00/);
});

test('FIN02 f03: o painel web não recalcula o saldo livre', () => {
  const app = fs.readFileSync(require('path').join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.doesNotMatch(app, /v\.conta - devido/);
  assert.match(app, /semReserva = numeroDisponivel\(v\.margemAposCompromissos\)/);
});
