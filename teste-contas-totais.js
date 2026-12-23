'use strict';
// Pedidos do dono de 23/12/2026: a Casa na lista de contas, a fatura com as parcelas, o Total a pagar (contas + cartões)
// e o "Pode gastar agora" com o próximo salário. Dados fictícios, relógio fixo.
const test = require('node:test');
const assert = require('node:assert/strict');
const { calcularTotais, frasePodeGastar } = require('./totais-painel');
const { criarContas } = require('./contas');
const { criarCoerencia } = require('./coerencia');
const F = require('./financeiro-assistente');
const { carregarApp, texto, comClasse, doTipo, clicar } = require('./painel-dom-fixture');

const AGORA = Date.parse('2026-12-23T12:00:00-03:00'), HOJE = new Date(AGORA);
const L = (n, nome, valor, data, mais = {}) => ({ id: 'i' + n, n, tipo: 'despesa', nome, valor, data, pago: false, ...mais });
const S = (n, nome, valor, data, mais = {}) => L(n, nome, valor, data, { tipo: 'entrada', ...mais });
const parcela = (valor, cartao) => ({ nome: 'Loja fictícia', valor, numero: 2, total: 5, faltam: 4, resta: valor * 4, cartao });
const cartao = (nome, aVista, parcelas = 0, mais = {}) => ({ nome, aVista, vence: '2027-01-10', fecha: '2026-12-30', fechada: null, parcelas: parcelas ? [parcela(parcelas, nome)] : [], compras: [{ id: 'x', nome: 'Compra', data: '2026-12-12', valor: aVista }], ajuste: 0, parcial: aVista === null, valorPagar: Math.max(0, aVista || 0) + parcelas, ...mais });
const contrato = (...pagamentos) => ({ f1: { id: 'f1', nome: 'IMOVEL FICTICIO', pagas: 9, total: 100, aVencer: 91, saldoDevedor: 1000, pagamentos: pagamentos.map(([data, valor]) => ({ data, valor })) } });
/** Contas: luz 100 + casa 2000 = 2100. Cartões: 10 + (300 + 150) = 460. Saldo 5000. Salário 3000 em 08/01. */
function estado({ lanc, cartoes, saldo = 5000, fin = contrato(['2026-12-07', 2000]) } = {}) {
  return { contas: { fin, lanc: lanc || [L(1, 'Luz', 100, '2027-01-07'), L(2, 'Casa', 2000, '2026-12-10', { pago: true }), L(3, 'Casa', 2000, '2027-01-10'), S(4, 'Salario', 3000, '2027-01-08'), S(5, 'VR', 800, '2027-01-01'), S(6, 'Bonificação', 900, '2027-01-05')] },
    banco: { saldos: { em: AGORA, total: saldo, contas: [{ id: 'c', nome: 'Banco fictício', valor: saldo }], guardado: [], totalGuardado: 0 }, cartoes: { em: AGORA, lista: cartoes || [cartao('Alfa', 10), cartao('Beta', 300, 150)] } } };
}
const relogio = (t, agora = AGORA) => t.mock.timers.enable({ apis: ['Date'], now: agora });
const motor = (e) => criarContas({ estado: e, salvarEstado() {} });
const totais = (e, quando = HOJE) => calcularTotais(e, quando);

test('Casa: entra na lista como conta normal, uma vez só, com o mesmo Falta pagar em todo lugar', async (t) => {
  relogio(t);
  const e = estado(), c = motor(e), p = c.doPainel(HOJE), T = totais(e);
  assert.deepEqual(p.aPagar.map((x) => [x.n, x.nome, x.valor, x.data]), [[1, 'Luz', 100, '2027-01-07'], [3, 'Casa', 2000, '2027-01-10']]);
  assert.deepEqual([T.faltaPagar.total, T.faltaPagar.quantidade], [2100, 2]);
  assert.equal(p.totais.contasProximos30.valor, 2100);
  const zap = c.aPagar(HOJE);
  assert.match(zap, /^Total: R\$ 2\.100,00$/m); assert.equal(zap.match(/Casa —/g).length, 1);
  const s = F.situacaoFinanceira({ contas: c, agora: AGORA });
  assert.equal(s.metricas.falta_pagar_30_dias.valor, 2100); assert.match(s.metricas.falta_pagar_30_dias.definicao, /inclui a prestação da casa/);
  const b = await require('./fontes-balcao').criarFontes({ estado: e, contas: () => c, agora: () => AGORA }).contas({ periodo: null, filtros: {} });
  assert.deepEqual([b.faltaPagar.total, b.totalAPagar.total, b.casaForaDaLista], [2100, 2560, undefined]);
});

test('Casa em aberto neste mês não conta duas vezes: compromissos, margem, projeção, mês e assistente', (t) => {
  relogio(t);
  const e = estado({ fin: contrato(['2026-11-07', 2000]), lanc: [L(1, 'Luz', 100, '2026-12-28'), L(2, 'Casa', 2000, '2026-12-29'), S(4, 'Salario', 6000, '2026-12-05', { pago: true })] });
  const c = motor(e), p = c.doPainel(HOJE), v = c.livre(p), pr = c.projecao(HOJE);
  assert.equal(p.cartoes.casa.paga, false);
  assert.equal(v.abertas, 2100); assert.equal(v.compromissosBrutos, 2560); assert.equal(v.livre, 2440);
  assert.equal(v.detalheCompromissos.confere, true); assert.equal(v.detalheCompromissos.itens.filter((x) => /casa/i.test(x.nome)).length, 1);
  assert.equal(pr.faltaMes.filter((x) => x.nome === 'Casa').length, 1); assert.equal(pr.totais.faltaMes, 2100);
  assert.deepEqual([p.fechamento.contas, p.fechamento.faturas, p.saldo], [2100, 460, 6000 - 2100 - 460]);
  const s = F.situacaoFinanceira({ contas: c, agora: AGORA });
  assert.equal(s.compromissos.casa, null, 'já está em contasEmAberto'); assert.equal(s.compromissos.contasEmAberto.filter((x) => x.nome === 'Casa').length, 1);
  assert.equal(s.compromissos.total, 2560);
  // contrato em aberto e nenhum lançamento da casa: continua contado uma vez, por fora
  const sem = estado({ fin: contrato(['2026-11-07', 2000]), lanc: [L(1, 'Luz', 100, '2026-12-28')] }), c2 = motor(sem);
  assert.equal(c2.livre(c2.doPainel(HOJE)).abertas, 2100);
});

test('Casa paga sai da lista uma vez só: à mão, conciliada com o extrato, pelo contrato lido e pelo contrato sem baixa', async (t) => {
  relogio(t);
  const fin = () => contrato(['2026-11-07', 2000]), lanc = () => [L(1, 'Luz', 100, '2026-12-28'), L(2, 'Casa', 2000, '2026-12-22')];
  const depois = (e) => { const c = motor(e), p = c.doPainel(HOJE); return [totais(e).faltaPagar.total, p.aPagar.map((x) => x.nome), c.livre(p).abertas]; };
  const certo = [100, ['Luz'], 100];
  assert.equal(depois(estado({ fin: fin(), lanc: lanc() }))[0], 2100, 'antes de pagar');
  const mao = estado({ fin: fin(), lanc: lanc() }); motor(mao).marcar(2, true); assert.deepEqual(depois(mao), certo);
  const ext = estado({ fin: fin(), lanc: lanc() });
  motor(ext).conciliar([{ id: 't1', type: 'DEBIT', amount: -2005, date: '2026-12-22T12:00:00Z', description: 'Pagamento|GCI CAIXA HABITACAO' }], HOJE); assert.deepEqual(depois(ext), certo);
  const lido = estado({ fin: fin(), lanc: lanc() });
  await criarContas({ estado: lido, salvarEstado() {}, financiamentos: async () => [{ ...contrato(['2026-12-22', 2010]).f1 }] }).atualizarFin(); assert.deepEqual(depois(lido), certo);
  assert.deepEqual(depois(estado({ fin: contrato(['2026-12-22', 2010]), lanc: lanc() })), certo, 'o contrato mostra paga e o lançamento ainda não');
  // outro financiamento pago no mês não tira a casa da lista
  const carro = { c1: { id: 'c1', nome: 'VEICULO', pagamentos: [{ data: '2026-12-05', valor: 300 }] }, ...fin() };
  assert.equal(depois(estado({ fin: carro, lanc: lanc() }))[0], 2100);
});

test('Fatura: compras + parcelas + fechada em aberto, sem somar parcela duas vezes; sem prova fica "a conferir"', (t) => {
  relogio(t);
  const fechada = { total: 80, pago: 30, falta: 50, vence: '2026-12-20', fecha: '2026-12-10' };
  const c = motor(estado({ cartoes: [cartao('Beta', 300, 150, { fechada, valorPagar: 500 }), cartao('Junto', 200, 80, { valorPagar: 200 }), cartao('Crédito', -30, 0, { valorPagar: 0 }), cartao('Dúvida', null, 0)] }));
  const k = c.doPainel(HOJE).cartoes, de = (n) => k.lista.find((x) => x.nome === n);
  assert.deepEqual(de('Beta').contaFatura, { compras: 300, parcelas: 150, fechada: 50, total: 500 });
  assert.deepEqual(de('Junto').contaFatura, { compras: 120, parcelas: 80, fechada: 0, total: 200 }, 'total do banco que já traz as parcelas não cresce');
  assert.equal(de('Crédito').valorFatura, -30);
  assert.deepEqual([de('Dúvida').aConferir, de('Dúvida').valorFatura], [true, null]);
  const z = c.textoCartoes();
  assert.match(z, /Faturas dos cartões: R\$ 700,00 incompleto, falta conferir Dúvida/);
  assert.match(z, /Beta: R\$ 500,00 .*\n   compras R\$ 300,00 \+ parcelas R\$ 150,00 \+ fatura fechada R\$ 50,00/);
  assert.match(z, /Dúvida: a conferir/); assert.match(z, /Crédito: crédito de R\$ 30,00/);
});

test('Conta coberta pelo cartão não volta à lista nem soma de novo', (t) => {
  relogio(t);
  const e = estado(); e.contas.lanc.push(L(9, 'cartao beta parcelados', 150, '2027-01-10'));
  assert.equal(totais(e).totalAPagar.total, 2710, 'antes de dizer que vem no cartão');
  motor(e).irNoCartao('cartao beta parcelados', true, new Date('2027-01-05T12:00:00-03:00'));
  assert.deepEqual([totais(e).faltaPagar.total, totais(e).totalAPagar.total], [2100, 2560]);
});

test('Pode gastar = saldo + próximo salário − contas − cartões, igual no painel, no WhatsApp e no assistente', (t) => {
  relogio(t);
  const e = estado(), c = motor(e), T = totais(e);
  assert.deepEqual([T.totalAPagar.contas, T.totalAPagar.cartoes, T.totalAPagar.total, T.totalAPagar.incompleto], [2100, 460, 2560, false]);
  assert.deepEqual(T.podeGastar, { valor: 5440, saldo: 5000, salario: { nome: 'Salario', valor: 3000, data: '2027-01-08' }, contas: 2100, cartoes: 460, incompleto: false, motivos: [], antesDoSalario: null }, 'VR e bonificação não entram');
  const frase = frasePodeGastar(T);
  assert.match(frase, /gastar agora \*R\$ 5\.440,00\*.*salário de R\$ 3\.000,00 previsto para 08\/01/);
  assert.ok(c.textoLivre().includes(frase)); assert.match(c.aPagar(HOJE), /🧮 Contas \+ cartões até 22\/01: R\$ 2\.560,00/);
  const s = F.situacaoFinanceira({ contas: c, agora: AGORA });
  assert.deepEqual([s.metricas.pode_gastar_agora.valor, s.metricas.total_a_pagar_30_dias.valor], [5440, 2560]);
  assert.match(F.textoPodeGastar(s), /\*R\$ 5\.440,00\*/);
  // um salário só, mesmo com dois na janela
  e.contas.lanc.push(S(7, 'Salario', 3000, '2027-01-20')); assert.equal(totais(e).podeGastar.valor, 5440);
  // sem salário na janela: calcula sem ele e diz
  e.contas.lanc = e.contas.lanc.filter((x) => x.nome !== 'Salario');
  assert.deepEqual([totais(e).podeGastar.valor, totais(e).podeGastar.salario], [2440, null]); assert.match(frasePodeGastar(totais(e)), /Não há salário previsto até lá/);
});

test('Salário recebido sai da previsão: marcado, caído antes do dia e caído ainda no mês anterior; bonificação não o consome', (t) => {
  relogio(t);
  const cred = (id, data, valor) => ({ id, type: 'CREDIT', amount: valor, date: data + 'T15:00:00.000Z', description: 'Transferência Recebida|FULANO FICTICIO', conta: 'Banco', contaTipo: 'BANK', operationType: 'PIX', paymentData: { payer: { routingNumberISPB: '82639451' } } });
  const nomes = { meus: ['fulano ficticio'] }, sal = (e, q = HOJE) => totais(e, q).podeGastar.salario;
  const mao = estado(); motor(mao).marcar(4, true); assert.equal(sal(mao), null);
  // caiu dia 05/01, previsto para 08/01
  const antes = estado(), dia5 = new Date('2027-01-05T18:00:00-03:00');
  motor(antes).atualizarRenda([cred('a', '2027-01-05', 3000)], nomes, dia5);
  assert.equal(sal(antes, dia5), null);
  // só a bonificação caiu: o salário continua previsto
  const bonus = estado(); motor(bonus).atualizarRenda([cred('b', '2027-01-05', 900)], nomes, dia5); assert.equal(sal(bonus, dia5).valor, 3000);
  // caiu em 30/12 (o de dezembro já tinha caído dia 04): não é previsto de novo, nem em dezembro nem depois da virada
  const cedo = estado(); cedo.contas.lanc.push(S(8, 'Salario', 3000, '2026-12-04', { pago: true }));
  const dia30 = new Date('2026-12-30T18:00:00-03:00'), dia2 = new Date('2027-01-02T12:00:00-03:00');
  motor(cedo).atualizarRenda([cred('d', '2026-12-04', 3000), cred('e', '2026-12-30', 3000)], nomes, dia30);
  assert.equal(sal(cedo, dia30), null);
  motor(cedo).atualizarRenda([], nomes, dia2); assert.equal(sal(cedo, dia2), null);
  assert.equal(motor(cedo).rendaDoMes(dia2).partes.filter((x) => x.nome === 'Salário').length, 0, 'já contou em dezembro');
  // o único salário de dezembro, atrasado para o dia 30, é o de dezembro
  const tarde = estado(); motor(tarde).atualizarRenda([cred('f', '2026-12-30', 3000)], nomes, dia30); assert.equal(sal(tarde, dia30).valor, 3000);
});

test('Pode gastar incompleto diz por quê; negativo é negativo; avisa quando não cobre até o salário', (t) => {
  relogio(t);
  const duvida = totais(estado({ cartoes: [cartao('Alfa', 10), cartao('Dúvida', null)] }));
  assert.deepEqual([duvida.podeGastar.incompleto, duvida.podeGastar.motivos, duvida.podeGastar.valor], [true, ['fatura Dúvida a conferir'], 5890]);
  assert.match(frasePodeGastar(duvida), /^Ainda não dá para dizer um número certo.*fatura Dúvida a conferir/);
  assert.equal(totais(estado({ cartoes: [cartao('Dúvida', null)] })).totalAPagar.cartoes, null, 'nunca zero');
  const semValor = estado(); semValor.contas.lanc[0].valor = null;
  assert.deepEqual([totais(semValor).podeGastar.valor, totais(semValor).podeGastar.motivos], [null, ['Luz sem valor']]);
  const semLeitura = estado(); delete semLeitura.banco.cartoes;
  assert.deepEqual(totais(semLeitura).podeGastar.motivos, ['faturas dos cartões sem leitura']);
  const s = F.situacaoFinanceira({ contas: motor(estado({ cartoes: [cartao('Alfa', 10), cartao('Dúvida', null)] })), agora: AGORA });
  assert.equal(s.metricas.pode_gastar_agora.status, 'parcial'); assert.equal(s.faturas.find((f) => f.cartao === 'Dúvida').valor, null);
  // negativo, com a frase clara
  const neg = totais(estado({ saldo: -600 })); assert.equal(neg.podeGastar.valor, -160); assert.match(frasePodeGastar(neg), /faltam \*R\$ 160,00\*/);
  // antes do dia 08 vencem a luz (100, dia 07) e a fatura que vence dia 05 (450); a casa e o Alfa são depois
  const e = estado({ saldo: 500, cartoes: [cartao('Alfa', 10), cartao('Beta', 300, 150, { vence: '2027-01-05' })] });
  assert.deepEqual(totais(e).podeGastar.antesDoSalario, { falta: 50, data: '2027-01-08' }); assert.match(frasePodeGastar(totais(e)), /não cobre até o salário cair em 08\/01: faltam R\$ 50,00/);
});

test('Só entra fatura que vence na janela ou já venceu; a que fica fora é dita', (t) => {
  relogio(t);
  const e = estado({ cartoes: [cartao('Alfa', 10, 0, { vence: '2027-02-05', valorPagar: 40, fechada: { total: 30, pago: 0, falta: 30, vence: '2026-12-15' } }), cartao('Beta', 300, 150, { vence: '2027-01-22' })] });
  const T = totais(e);
  assert.deepEqual(T.cartoes.itens.map((x) => [x.nome, x.tipo, x.valor]), [['Alfa', 'fechada', 30], ['Beta', 'aberta', 450]]);
  assert.deepEqual(T.cartoes.foraDaJanela, [{ nome: 'Alfa', valor: 10, vence: '2027-02-05', tipo: 'aberta' }]);
  assert.equal(T.totalAPagar.total, 2580); assert.match(motor(e).aPagar(HOJE), /Fora desta soma: Alfa, R\$ 10,00, vence 05\/02/);
});

test('Coerência: contas, cartões, total e pode gastar conferem; uma diferença em qualquer um avisa', async (t) => {
  relogio(t);
  const checar = (e, ajustar = (x) => x) => criarCoerencia({ estado: e, agora: () => AGORA, contas: ajustar(motor(e)), extrato: async () => [] }).checar();
  assert.deepEqual((await checar(estado())).divergencias, []);
  assert.deepEqual((await checar(estado({ fin: contrato(['2026-11-07', 2000]), lanc: [L(2, 'Casa', 2000, '2026-12-29')] }))).divergencias, []);
  const zap = await checar(estado(), (x) => ({ ...x, aPagar: (h) => x.aPagar(h).replace('22/01: R$ 2.560,00', '22/01: R$ 2.410,00') }));
  assert.deepEqual(zap.divergencias.map((d) => d.numero), ['total a pagar (contas + cartões)']);
  // a casa contada por fora e também na lista
  const dobro = await checar(estado({ fin: contrato(['2026-11-07', 2000]), lanc: [L(2, 'Casa', 2000, '2026-12-29')] }), (x) => ({ ...x, livre: (p) => { const v = x.livre(p); return { ...v, abertas: v.abertas + 2000 }; } }));
  assert.deepEqual(dobro.divergencias.map((d) => d.numero), ['contas em aberto do mês (livre)']);
  assert.ok((await checar(estado({ cartoes: [cartao('Dúvida', null)] }))).naoConferidos.some((x) => /total a pagar \(fatura Dúvida a conferir\)/.test(x)));
});

const tela = (e, sub, hash = '#dinheiro/' + sub) => {
  const app = carregarApp(hash), c = motor(e), p = c.doPainel(HOJE), v = c.livre(p);
  const d = { resumo: { mes: '2026-12' }, meses: [], gastos: { itens: [] }, banco: {}, totais: calcularTotais(e, HOJE, { contasPainel: p, livre: v }), dia: { contas: p, livre: v, projecao: null, categorias: [], aExplicar: [] } };
  return { app, d, nos: app.ctx.telaDinheiro(d, sub === 'contas' ? 'mes' : sub, sub) };
};
const bloco = (nos, titulo) => comClasse(nos, 'din-pn-bloco').find((b) => b.attrs['aria-label'].startsWith(titulo));

test('Tela Contas: total em cada quadro, em cada grupo e a soma no fim, depois dos dois quadros', (t) => {
  relogio(t);
  const e = estado(); e.contas.lanc.push(L(8, 'Net', 50, '2026-12-28'));
  const { app, nos } = tela(e, 'contas'), contas = bloco(nos, 'Contas'), cartoes = bloco(nos, 'Cartões'), soma = bloco(nos, 'Total a pagar');
  assert.match(texto(contas), /^Contas até 22\/01\s*3 contas\s*R\$\s*2\.150,00/);
  assert.match(texto(contas), /Vence até 02\/01\s*1 conta\s*R\$\s*50,00[\s\S]*Net[\s\S]*Depois, até 22\/01\s*2 contas\s*R\$\s*2\.100,00[\s\S]*Casa/);
  assert.match(texto(cartoes), /^Cartões\s*R\$\s*460,00[\s\S]*Beta[\s\S]*450,00/);
  assert.match(texto(soma), /Contas\s*R\$\s*2\.150,00\s*Cartões\s*R\$\s*460,00\s*Contas \+ cartões\s*R\$\s*2\.610,00/);
  const ordem = comClasse(nos, 'din-pn-bloco').map((b) => b.attrs['aria-label']); assert.deepEqual(ordem.slice(0, 3), ['Contas até 22/01', 'Cartões', 'Total a pagar'], 'a ordem do celular');
  const casa = comClasse(contas, 'din-linha-conta').find((x) => /Casa/.test(x.textContent));
  assert.deepEqual(doTipo(casa, 'button').map((b) => b.textContent), ['Paguei', '⋯']);
  clicar(doTipo(cartoes, 'button').find((b) => /Beta/.test(b.textContent)));
  assert.match(texto(app.ctx.document.body), /Compras R\$\s*300,00 \+ parcelas R\$\s*150,00 = R\$\s*450,00/);
  // um grupo só: sem subtotal repetido
  assert.equal(comClasse(tela(estado(), 'contas').nos, 'din-grupo-cab').length, 0);
});

test('Tela Contas: cartão sem valor fica "a conferir" e a soma diz que está incompleta; fatura fora da janela é dita', (t) => {
  relogio(t);
  const { nos } = tela(estado({ cartoes: [cartao('Dúvida', null), cartao('Longe', 70, 0, { vence: '2027-02-05' })] }), 'contas');
  assert.match(texto(bloco(nos, 'Cartões')), /Dúvida[\s\S]*a conferir[\s\S]*Longe[\s\S]*fora do total/); assert.doesNotMatch(texto(bloco(nos, 'Cartões')), /R\$\s*0,00/);
  assert.match(texto(bloco(nos, 'Total a pagar')), /Total a pagar\s*até 22\/01 · incompleto[\s\S]*Cartões\s*a conferir[\s\S]*Incompleto: fatura Dúvida a conferir[\s\S]*Fora da soma: fatura Longe de R\$\s*70,00, que só vence em 05\/02/);
});

test('Tela Mês e Hoje: Pode gastar com o salário no apoio, a conta no detalhe, incompleto e negativo por extenso', (t) => {
  relogio(t);
  const { app, d, nos } = tela(estado(), 'mes');
  assert.match(texto(nos), /Pode gastar agora\s*R\$\s*5\.440,00\s*já conta o salário de R\$\s*3\.000,00 previsto para 08\/01/);
  clicar(doTipo(nos, 'button').find((b) => /Ver a conta/.test(b.textContent)));
  assert.match(texto(app.ctx.document.body), /Saldo em conta\s*R\$\s*5\.000,00[\s\S]*Salário previsto\s*08\/01\s*R\$\s*3\.000,00[\s\S]*− Contas[\s\S]*2\.100,00[\s\S]*− Cartões[\s\S]*460,00[\s\S]*Pode gastar\s*R\$\s*5\.440,00/);
  assert.match(texto(app.ctx.indicadoresHoje(d)), /5\.440,00[\s\S]*já conta o salário[\s\S]*Falta pagar[\s\S]*2\.100,00[\s\S]*2 contas · com os cartões, R\$\s*2\.560,00/);
  const hoje = (e) => { const x = tela(e, 'mes'); return texto(x.app.ctx.indicadoresHoje(x.d)); };
  assert.match(hoje(estado({ cartoes: [cartao('Alfa', 10), cartao('Dúvida', null)] })), /Pode gastar agora\s*Incompleto\s*Falta: fatura Dúvida a conferir/);
  assert.match(hoje(estado({ saldo: -600 })), /-\s*R\$\s*160,00\s*faltam R\$\s*160,00/);
  assert.match(texto(tela(estado({ saldo: 500, cartoes: [cartao('Beta', 300, 150, { vence: '2027-01-05' })] }), 'mes').nos), /O dinheiro não cobre até o salário cair em 08\/01: faltam R\$\s*50,00/);
});
