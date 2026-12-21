'use strict';
// R29 — finanças canônicas: o WhatsApp lê as MESMAS métricas do painel (contas.js real), a fatura
// de 800 com 300 listados continua 800, e sem saldo verificado nada de lançamento vira saldo.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./hora-sp');
const FA = require('./financeiro-assistente');
const { criarFontes, gastosDoPeriodo } = require('./fontes-balcao');

function cenario({ comSaldo = true, guardado = [] } = {}) {
  const agora = Date.parse('2026-12-17T15:00:00Z'), mes = H.mes(agora), hoje = H.dia(agora);
  const l = (n, nome, valor, tipo, data, extra = {}) => ({ id: 'i' + n, n, tipo, nome, valor, data, pago: false, ...extra });
  const estado = {
    contas: { lanc: [l(1, 'Salario', 5000, 'entrada', mes + '-05'), l(2, 'Luz', 300, 'despesa', mes + '-28'), l(3, 'Água', 80.35, 'despesa', mes + '-27')] },
    banco: {
      ...(comSaldo ? { saldos: { em: agora - 600000, contas: [{ id: 'nu', nome: 'Nubank', valor: 2400 }, { id: 'it', nome: 'Itaú', valor: 150.1 }], total: 2550.1, guardado, totalGuardado: guardado.reduce((a, g) => a + g.valor, 0) } } : {}),
      cartoes: { em: agora - 600000, lista: [
        { nome: 'Nubank', aVista: 800, vence: H.somarDias(hoje, 10), fecha: H.somarDias(hoje, 3), fechada: null, parcelas: [{ nome: 'TV', cartao: 'Nubank', valor: 200, numero: 3, total: 10, faltam: 8, resta: 1600 }],
          compras: [{ id: 'c1', nome: 'Mercado', valor: 300, dia: hoje }], ajuste: 500, conferencia: { faturaAberta: 800, somaCompras: 300, diferenca: 500, bate: false } },
      ] },
    },
  };
  const contas = require('./contas').criarContas({ estado, salvarEstado() {} });
  return { estado, contas, agora };
}

test('R29: painel e WhatsApp mostram o MESMO valor para a mesma métrica e leitura', async () => {
  const { estado, contas, agora } = cenario({ guardado: [{ nome: 'Nubank', valor: 1000 }] });
  const painel = contas.livre(contas.doPainel(new Date(agora)));
  const s = await criarFontes({ estado, contas: () => contas, agora: () => agora }).financas({});
  const m = s.metricas;
  assert.equal(m.saldo_livre.valor, painel.livre);
  assert.equal(m.saldo_conta_corrente.valor, painel.conta);
  assert.equal(m.reservas.valor, painel.guardado);
  assert.equal(m.compromissos_do_mes.valor, painel.composicao.compromisso.total);
  assert.equal(m.reservas_livres.valor, painel.composicao.saldo.guardadoLivre);
  assert.equal(m.saldo_livre.snapshot, painel.em, 'a mesma leitura do banco');
  assert.equal(FA.textoCurto(s).includes(FA.brl(m.saldo_livre.valor)), true, 'o atalho fala o mesmo número');
  assert.equal(m.limite_credito.status, 'indisponivel', 'limite nunca vira saldo');
  for (const x of Object.values(m)) assert.ok(x.definicao, 'cada métrica tem definição');
});

test('R29: fatura de 800 com 300 listados continua 800 (não 1300) e a diferença não é gasto', () => {
  const { contas, agora } = cenario();
  const s = FA.situacaoFinanceira({ contas, agora });
  const aberta = s.faturas.find((f) => f.estado === 'aberta');
  assert.equal(aberta.valor, 800);
  assert.equal(aberta.totalDoCiclo, 1000, '800 do banco + 200 da parcela do ciclo');
  assert.equal(aberta.conferencia.totalDoBanco, 800);
  assert.equal(aberta.conferencia.comprasListadas, 300);
  assert.match(aberta.conferencia.nota, /não some/i);
  assert.equal(s.metricas.fatura_atual.valor, 1000);
  // só os valores: timestamps (snapshot) podem conter '1300' por acaso e davam falha intermitente
  assert.ok(!JSON.stringify(Object.values(s.metricas).map((x) => x.valor)).includes('1300'));
  assert.equal(s.metricas.parcelas_futuras.valor, 1400, '1600 restantes − 200 deste ciclo');
});

test('R29: sem saldo verificado, lançamento do controle não vira saldo', () => {
  const { contas, agora } = cenario({ comSaldo: false });
  const s = FA.situacaoFinanceira({ contas, agora });
  assert.equal(s.disponivel.status, 'indisponivel');
  assert.equal(s.metricas.saldo_conta_corrente.valor, null);
  assert.equal(s.metricas.saldo_livre.status, 'indisponivel');
  assert.ok(s.alertas.some((a) => /NÃO substituem o saldo/.test(a)));
  assert.match(s.mes.nota, /não use estes números como saldo/);
  assert.match(FA.textoCurto(s), /^Não consigo dizer quanto sobra/);
  // fonte fora do ar: mesma forma, métricas indisponíveis com motivo
  const fora = FA.situacaoFinanceira({ contas: null, agora });
  assert.equal(fora.metricas.saldo_livre.status, 'indisponivel');
  assert.match(fora.metricas.saldo_livre.motivo, /não carregado/);
});

test('R29: lançamento importado repetido conta uma vez; zero lido é zero, ausente é indisponível', () => {
  const ag = Date.parse('2026-12-16T15:00:00Z');
  const g = [{ id: 1, pluggyId: 'X', dia: '2026-12-15', valor: 50, cat: 'mercado' }, { id: 2, pluggyId: 'X', dia: '2026-12-15', valor: 50, cat: 'mercado' }, { id: 3, dia: '2026-12-15', valor: 10, cat: 'farmacia' }];
  const r = gastosDoPeriodo(g, { de: '2026-12-14', ate: '2026-12-20', rotulo: 'esta semana' }, ag);
  assert.equal(r.total, 60);
  assert.equal(r.lancamentos, 2);
  const { contas, agora } = cenario();
  const est = contas; void est;
  const zero = cenario(); zero.estado.banco.saldos.total = 0; zero.estado.banco.saldos.contas = [{ id: 'nu', nome: 'Nubank', valor: 0 }];
  const s0 = FA.situacaoFinanceira({ contas: zero.contas, agora });
  assert.deepEqual([s0.metricas.saldo_conta_corrente.status, s0.metricas.saldo_conta_corrente.valor], ['ok', 0]);
});

test('R29: mês inicial sem dados invalida saldo acumulado mesmo fora da janela', () => {
  const contas = { projecao: () => ({ mes: '2027-01', semDados: true, saldo: 900, totais: { entra: 0, contas: 0, cartoes: 0 } }),
    doPainel: () => ({ aReceber: [{ data: '2027-02-12', valor: 20 }] }) };
  const p = FA.projecaoDoPeriodo({ contas, periodo: { de: '2027-02-01', ate: '2027-02-28' } });
  assert.equal(p.status, 'parcial');
  assert.equal(p.meses[0].saldoPrevistoFim, null);
  assert.equal(FA.metricas({}, { painel: { cartoes: { lista: [] } } }).fatura_atual.valor, null);
});
