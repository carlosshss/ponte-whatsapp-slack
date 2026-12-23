'use strict';
// f11-0: um número só para cada total do painel (Falta pagar, Pode gastar, Entrou/Saiu/Sobra, categorias, gasto da casa).
const test = require('node:test');
const assert = require('node:assert/strict');
const { calcularTotais } = require('./totais-painel');

const AGORA = Date.parse('2026-12-21T12:00:00-03:00');

function estadoFixo() {
  const l = (n, tipo, nome, valor, data, pago = false) => ({ id: 'i' + n, n, tipo, nome, valor, data, pago });
  return {
    contas: { lanc: [
      l(1, 'despesa', 'Luz', 100, '2026-12-28'),
      l(2, 'despesa', 'Internet', 200, '2027-01-10'),
      l(3, 'despesa', 'Limite do 30o dia', 50, '2027-01-20'),
      l(4, 'despesa', 'Fora da janela', 999, '2027-01-21'),
      l(5, 'despesa', 'Já paga', 70, '2026-12-25', true),
      l(6, 'entrada', 'Salário', 5000, '2026-12-05', true),
    ] },
    banco: { saldos: { em: AGORA, total: 1000, contas: [{ id: 'c1', nome: 'Banco teste', valor: 1000 }], guardado: [], totalGuardado: 0 } },
    extras: {
      limites: { mercado: 400, Casa: 250 },
      gastos: [
        { id: 1, dia: '2026-12-01', valor: 100, cat: 'mercado', desc: 'Feira', manual: true },
        { id: 2, dia: '2026-12-02', valor: 50, cat: 'Supermercado', desc: 'Mercado', manual: true },
        { id: 3, dia: '2026-12-03', valor: 300, cat: 'casa', desc: 'Reparo', manual: true },
        { id: 4, dia: '2026-12-04', valor: -20, cat: 'Casa', desc: 'Estorno reparo', manual: true },
        { id: 5, dia: '2026-12-05', valor: 40, cat: 'outros', desc: 'Sem categoria ainda', banco: true },
        { id: 6, dia: '2026-12-06', valor: 10, cat: 'outros', desc: 'Confirmado como outros', manual: true, confirmado: true },
        { id: 7, dia: '2026-12-07', valor: null, cat: 'mercado', desc: 'Sem valor', manual: true },
        { id: 8, dia: '2026-11-20', valor: 999, cat: 'mercado', desc: 'Mês passado', manual: true },
      ],
    },
  };
}
const cent = (n) => Math.round(n * 100);

test('f11-0: Falta pagar conta só as contas em aberto dos próximos 30 dias, por vencimento', () => {
  const t = calcularTotais(estadoFixo(), new Date(AGORA));
  assert.equal(t.faltaPagar.total, 350);
  assert.equal(t.faltaPagar.quantidade, 3);
  assert.equal(t.faltaPagar.ate, '2027-01-20');
  assert.equal(t.faltaPagar.rotulo, 'até 20/01');
  assert.deepEqual(t.faltaPagar.contas.map((c) => c.nome), ['Luz', 'Internet', 'Limite do 30o dia']);
  assert.equal(cent(t.faltaPagar.contas.reduce((s, c) => s + c.valor, 0)), cent(t.faltaPagar.total));
});

test('f11-0: Pode gastar agora = saldo em conta - contas - cartões, sem salário previsto na janela; sem saldo lido não vira zero', () => {
  const t = calcularTotais(estadoFixo(), new Date(AGORA));
  assert.equal(t.podeGastar.saldo, 1000);
  assert.equal(t.podeGastar.valor, 650);
  assert.equal(cent(t.podeGastar.valor), cent(t.podeGastar.saldo - t.totalAPagar.total));
  assert.equal(t.podeGastar.salario, null, 'o salário deste mês já caiu');
  const sem = estadoFixo(); delete sem.banco;
  const s = calcularTotais(sem, new Date(AGORA));
  assert.equal(s.podeGastar.saldo, null);
  assert.equal(s.podeGastar.valor, null);
});

test('f11-0: categorias + sem categoria = Saiu; Sobra = Entrou - Saiu; Gasto da casa = categoria casa', () => {
  const t = calcularTotais(estadoFixo(), new Date(AGORA));
  assert.deepEqual(t.categorias, [
    { nome: 'casa', total: 280, teto: 250 },
    { nome: 'mercado', total: 150, teto: 400 },
    { nome: 'outros', total: 10, teto: null },
  ]);
  assert.deepEqual(t.semCategoria, { quantidade: 1, total: 40 });
  assert.equal(t.mes.mes, '2026-12');
  assert.equal(t.mes.rotulo, 'dezembro de 2026');
  assert.equal(t.mes.saiu, 480);
  assert.equal(cent(t.categorias.reduce((s, c) => s + c.total, 0) + t.semCategoria.total), cent(t.mes.saiu));
  assert.equal(t.mes.entrou, 5000);
  assert.equal(t.mes.sobra, 4520);
  assert.equal(cent(t.mes.sobra), cent(t.mes.entrou - t.mes.saiu));
  assert.equal(t.mes.gastosSemValor, 1, 'gasto sem valor fica de fora e é contado à parte');
  assert.equal(t.gastoCasa, t.categorias.find((c) => c.nome === 'casa').total);
  assert.equal(t.gastoCasa, 280);
  assert.equal(t.atualizadoEm, AGORA);
});

test('totais: mes.entradas detalha o Entrou e soma igual a ele, com o extrato do banco ou só com o anotado', () => {
  const soma = (l) => cent(l.reduce((s, x) => s + x.valor, 0));
  const anotado = calcularTotais(estadoFixo(), new Date(AGORA)).mes;
  assert.deepEqual(anotado.entradas.map((x) => [x.nome, x.valor]), [['Salário', 5000]]);
  const e = estadoFixo();
  e.contas.renda = { mes: '2026-12', salario: [{ id: 'a', data: '2026-12-18', valor: 1000 }, { id: 'b', data: '2026-12-04', valor: 5200 }], vr: [] };
  const banco = calcularTotais(e, new Date(AGORA)).mes;
  assert.deepEqual(banco.entradas, [{ nome: 'Salário', valor: 5200, nota: 'caiu 04/12', mov: { data: '2026-12-04', valor: 5200, conta: '', descricao: '' } }, { nome: 'Bonificação', valor: 1000, nota: 'caiu 18/12', mov: { data: '2026-12-18', valor: 1000, conta: '', descricao: '' } }]);
  assert.equal(soma(banco.entradas), cent(banco.entrou));
  const c = { entradas: 100, renda: [{ nome: 'Salário', valor: 90 }], aPagar: [] };
  assert.equal(calcularTotais({}, new Date(AGORA), { contasPainel: c, livre: null }).mes.entradas, null, 'soma que não bate não é mostrada');
});

test('f11-0: calcular os totais não grava nada no estado', () => {
  const estado = estadoFixo(), antes = JSON.stringify(estado);
  calcularTotais(estado, new Date(AGORA));
  assert.equal(JSON.stringify(estado), antes);
});

test('f11-0: o payload do painel traz `totais` iguais ao cálculo único', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: AGORA });
  const { criarPainel } = require('./painel');
  const estado = estadoFixo();
  const painel = criarPainel({ base: require('os').tmpdir(), estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0 });
  const d = await painel.dados();
  assert.ok(d.totais, 'payload tem totais');
  assert.deepEqual(d.totais, calcularTotais(estado, new Date(AGORA)));
  assert.equal(d.totais.faltaPagar.total, 350);
  assert.equal(d.totais.mes.saiu, d.totais.categorias.reduce((s, c) => s + c.total, 0) + d.totais.semCategoria.total);
});

test('WhatsApp: "contas a pagar", "quanto posso gastar" e a fonte do balcão dão o mesmo número de dados.totais (f11-0)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: AGORA });
  const { criarContas } = require('./contas');
  const F = require('./financeiro-assistente');
  const estado = estadoFixo();
  const motor = criarContas({ estado, salvarEstado() {} });
  const hoje = new Date(AGORA);
  const totais = calcularTotais(estado, hoje);
  // 1) comando direto: lista e total do Falta pagar (antes somava outra lista e podia divergir do painel)
  const texto = motor.aPagar(hoje);
  const brl = (n) => F.brl(n);
  assert.match(texto, new RegExp('Total: ' + brl(totais.faltaPagar.total).replace(/[$.]/g, '\\$&')));
  assert.equal((texto.match(/^\d+\. /gm) || []).length, totais.faltaPagar.quantidade, 'mesma quantidade de contas');
  assert.match(texto, /até 20\/01/);
  // 2) fonte FINANCAS do balcão e texto de "quanto posso gastar": mesmo Falta pagar e mesmo Pode gastar
  const s = F.situacaoFinanceira({ contas: motor, agora: AGORA });
  assert.equal(s.faltaPagar.total, totais.faltaPagar.total);
  assert.equal(s.faltaPagar.quantidade, totais.faltaPagar.quantidade);
  assert.equal(s.metricas.falta_pagar_30_dias.valor, totais.faltaPagar.total);
  assert.equal(s.metricas.pode_gastar_agora.valor, totais.podeGastar.valor);
  assert.equal(totais.podeGastar.valor, 1000 - 350);
  const balcao = await require('./fontes-balcao').criarFontes({ estado, contas: () => motor, agora: () => AGORA }).financas();
  assert.equal(balcao.metricas.falta_pagar_30_dias.valor, totais.faltaPagar.total, 'a IA do balcão lê o mesmo Falta pagar');
  assert.equal(balcao.metricas.pode_gastar_agora.valor, totais.podeGastar.valor, 'e o mesmo Pode gastar');
  const fala = F.textoPodeGastar(s);
  assert.ok(fala.includes(brl(totais.podeGastar.valor)) && fala.includes(brl(totais.podeGastar.saldo)) && fala.includes('até 20/01'), fala);
});

test('WhatsApp: "contas a pagar" sem período lista TODAS as contas do Falta pagar; com "em dezembro" filtra o mês (f11-0)', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: AGORA });
  const { criarContas } = require('./contas');
  const PC = require('./planejador-consultas');
  const estado = estadoFixo();
  const motor = criarContas({ estado, salvarEstado() {} });
  const totais = calcularTotais(estado, new Date(AGORA));
  const fontes = require('./fontes-balcao').criarFontes({ estado, contas: () => motor, agora: () => AGORA });
  // a IA do planejador "supõe" este mês; sem período dito pelo dono isso não vale
  const iaMes = async () => JSON.stringify({ tipo: 'consultar', fontes: ['contas'], periodo: 'este mês', motivo: 'contas do mês' });
  const plano = await PC.planejar('contas a pagar', { agora: AGORA, ia: iaMes });
  assert.equal(plano.periodo, null, 'sem período explícito, o planejador não impõe "este mês"');
  const r = await fontes.contas({ periodo: plano.periodo, filtros: plano.filtros || {} });
  assert.equal(r.faltaPagar.total, totais.faltaPagar.total);
  assert.equal(r.faltaPagar.quantidade, totais.faltaPagar.quantidade);
  assert.equal(r.faltaPagar.contas.length, totais.faltaPagar.quantidade, 'todas as contas, não só 3');
  assert.equal(r.faltaPagar.ate, totais.faltaPagar.ate);
  assert.equal(r.saldo, undefined, 'nenhum "saldo" do controle de contas misturado com o saldo do banco');
  // período explícito mantém o filtro de período
  const pDez = await PC.planejar('contas a pagar em dezembro', { agora: AGORA, ia: iaMes });
  assert.ok(pDez.periodo && pDez.periodo.de === '2026-12-01' && pDez.periodo.ate === '2026-12-31', JSON.stringify(pDez.periodo));
  const rDez = await fontes.contas({ periodo: pDez.periodo, filtros: pDez.filtros || {} });
  assert.deepEqual(rDez.aPagar.map((x) => x.nome), ['Luz']);
  assert.equal(rDez.faltaPagar, undefined);
});

test('WhatsApp: a fonte contas sem período traz a casa dentro do Falta pagar, os cartões à parte e a soma pronta', async () => {
  // painel fictício com os campos que contas.doPainel() já calcula; a fonte só repassa, não recalcula
  const painel = { mes: '2026-12', hoje: '2026-12-21', aPagar: [{ n: 1, nome: 'Luz', valor: 100, data: '2026-12-28' }, { n: 2, nome: 'Casa', valor: 2116.48, data: '2027-01-10' }], aReceber: [], atrasadas: [],
    totais: { contasProximos30: { valor: 2216.48, quantidade: 2, ate: '2027-01-20' } },
    cartoes: { totalDevido: 1230.87, lista: [{ nome: 'a', valorPagar: 0.87 }, { nome: 'b', valorPagar: 230 }, { nome: 'c', valorPagar: 1000 }], casa: { n: 2, valor: 2116.48 } } };
  const fontes = require('./fontes-balcao').criarFontes({ estado: {}, contas: () => ({ doPainel: () => painel }), agora: () => AGORA });
  const r = await fontes.contas({ periodo: null, filtros: {} });
  assert.equal(r.casaForaDaLista, undefined);
  assert.equal(r.faturasCartao.total, 1230.87);
  assert.equal(r.faturasCartao.quantidade, 3);
  assert.match(r.foco, /prestação da casa já está dentro desse total, não some de novo/);
  assert.match(r.foco, /nunca some por conta própria/);
  assert.equal(r.faltaPagar.total, 2216.48);
  assert.equal(r.totalAPagar.total, 3447.35, 'contas + cartões, uma vez cada');
  // sem leitura dos cartões: ausência não é zero
  const sem = await require('./fontes-balcao').criarFontes({ estado: {}, contas: () => ({ doPainel: () => ({ ...painel, cartoes: null }) }), agora: () => AGORA }).contas({ periodo: null, filtros: {} });
  assert.equal(sem.faturasCartao, null);
  assert.deepEqual([sem.totalAPagar.incompleto, sem.totalAPagar.motivos], [true, ['faturas dos cartões sem leitura']]);
});
