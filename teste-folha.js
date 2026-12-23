'use strict';
// Previsão do salário pela folha de pagamento (pedido do dono de 23/12/2026). Valores fictícios, relógio fixo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const Folha = require('./folha');
const { criarContas } = require('./contas');
const { calcularTotais, frasePodeGastar } = require('./totais-painel');
const { carregarApp, texto, clicar } = require('./painel-dom-fixture');

const AGORA = Date.parse('2026-12-23T12:00:00-03:00'), HOJE = new Date(AGORA);
const f = (tipo, competencia, pagoEm, proventos, descontos) => ({ tipo, competencia, pagoEm, proventos, descontos,
  liquido: Math.round((Object.values(proventos).reduce((a, b) => a + b, 0) - Object.values(descontos).reduce((a, b) => a + b, 0)) * 100) / 100 });
/** Base 10.000; INSS no teto; IR = (10.000 - 988,07) x 27,5% - 908,73 = 1.569,55; consignado 500. Férias de 22/12 a 05/01: 10 dias em dezembro e 5 em janeiro. */
const dados = (mais = {}) => ({ salarioBase: 10000, ferias: { inicio: '2026-12-22', fim: '2027-01-05', dias: 15, retorno: '2027-01-06' }, folhas: [
  f('adiantamento13', '2026-11', '2026-11-30', { '13o SALARIO ADIANTADO': 4000 }, {}),
  f('mensal', '2026-11', '2026-12-04', { 'HORAS NORMAIS': 10000, 'REEMBOLSO DESPESAS VIAGEM': 700, 'TROCO DO MES': 0.5 }, { 'IMPOSTO DE RENDA R. FONTE': 1569.55, 'I.N.S.S.': 988.07, 'Empréstimo eConsignado': 300, 'Empréstimo eConsignado 2': 200, 'UNIMED CO-PARTICIPAÇÃO': 50 }),
  f('13', '2026-12', '2026-12-18', { '13. SALARIO INTEGRAL': 9000 }, { 'DESC.ADTO. 13 SALARIO': 4000, 'IRRF S/ 13.SALARIO': 1200, 'I.N.S.S 13 SALARIO': 988.07 }),
  f('ferias', '2026-12', '2026-12-18', { 'HORAS FERIAS DIURNAS': 5000, '1.3 DE FERIAS': 1500 }, { 'I.R. FONTE S/FERIAS': 700, 'I.N.S.S. S/FERIAS': 600, 'Prov eConsignado Férias': 300 }),
], ...mais });
const L = (n, tipo, nome, valor, data, mais = {}) => ({ id: 'i' + n, n, tipo, nome, valor, data, pago: false, serieId: nome === 'Salario' ? 'sal' : null, fixo: nome === 'Salario', diaFixo: nome === 'Salario' ? 8 : null, ...mais });
const cartao = { nome: 'Alfa', aVista: 460, vence: '2027-01-10', fecha: '2026-12-30', fechada: null, parcelas: [], compras: [], ajuste: 0, parcial: false, valorPagar: 460 };
const estado = (lanc) => ({ contas: { lanc: lanc || [L(1, 'despesa', 'Aluguel', 2000, '2027-01-10'), L(2, 'entrada', 'Salario', 9000, '2026-12-08', { pago: true }), L(3, 'entrada', 'Salario', 9000, '2027-01-08'), L(4, 'entrada', 'Salario', 9000, '2027-02-08')] },
  banco: { saldos: { em: AGORA, total: 5000, contas: [{ id: 'c', nome: 'Banco fictício', valor: 5000 }], guardado: [], totalGuardado: 0 }, cartoes: { em: AGORA, lista: [cartao] } } });
const motor = (e, d = dados()) => criarContas({ estado: e, salvarEstado() {}, folha: () => d });
const totais = (c, e, q = HOJE) => { const p = c.doPainel(q); return calcularTotais(e, q, { contasPainel: p, livre: c.livre(p) }); };
const relogio = (t, agora = AGORA) => t.mock.timers.enable({ apis: ['Date'], now: agora });
const pix = (id, data, valor) => ({ id, date: data + 'T15:00:00Z', amount: valor, type: 'CREDIT', contaTipo: 'BANK', accountId: 'nu', conta: 'Banco fictício', description: 'Transferência Recebida|Fulano Ficticio', paymentData: { payer: { name: 'Fulano Ficticio', routingNumberISPB: '82639451' } } });
const NOMES = { meus: ['fulano ficticio'] }, LIQ = Object.fromEntries(dados().folhas.map((x) => [x.tipo, x.liquido]));

test('folha: mês normal, mês com férias pagas antes, faixa e volta ao normal', () => {
  const d = dados(); assert.equal(Folha.validar(d).ok, true);
  const p = (m) => Folha.previsaoDoPagamento(d, m);
  assert.equal(p('2027-03').valor, 6942.38); assert.equal(p('2027-03').menor, ''); assert.equal(p('2027-03').faixa, null);
  const jan = p('2027-01'); // 20/30 do salário; INSS 988,07 - 400; IR com redutor; consignado 500 - 200
  assert.deepEqual([jan.valor, jan.data, jan.competencia, jan.menor], [5106.7, '2027-01-07', '2026-12', 'menor por causa das férias']);
  assert.deepEqual(jan.conta, { salarioBase: 10000, diasFerias: 10, jaPagoNasFerias: 3333.33, bruto: 6666.67, inss: 588.07, ir: 671.9, consignado: 300, feriasPagasEm: '2026-12-18' });
  assert.equal(Math.round((jan.conta.bruto - jan.conta.inss - jan.conta.ir - jan.conta.consignado) * 100), Math.round(jan.valor * 100), 'as linhas fecham');
  assert.equal(jan.faixa.de, jan.valor); assert.ok(jan.faixa.ate > jan.valor && jan.faixa.ate <= 6942.38);
  const fev = p('2027-02'); assert.deepEqual([fev.valor, fev.data, fev.conta.diasFerias], [5979.04, '2027-02-05', 5]);
  assert.deepEqual([p('2026-12').valor, p('2026-12').situacao], [LIQ.mensal, 'folha liberada, falta cair'], 'mês com folha fechada: vale o líquido dela');
  // a folha reduzida de dezembro chega: não vira referência dos meses cheios
  const com = dados(); com.folhas.push(f('mensal', '2026-12', '2027-01-07', { 'HORAS NORMAIS': 6666.67 }, { 'IMPOSTO DE RENDA R. FONTE': 671.9, 'I.N.S.S.': 588.07, 'Empréstimo eConsignado': 300 }));
  assert.equal(Folha.previsaoDoPagamento(com, '2027-03').valor, 6942.38);
});

test('folha: 5º dia útil com sábado, feriado e virada de ano; sábado recua para a sexta', () => {
  assert.deepEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'].map(Folha.dataDoPagamento), ['2026-09-04', '2026-10-06', '2026-11-06', '2026-12-04', '2027-01-07', '2027-02-05']);
  assert.ok(Folha.feriadoNacional('2027-03-26'), 'Sexta-feira Santa'); assert.equal(Folha.feriadoNacional('2027-03-25'), false);
});

test('folha: não inventa quando a referência não bate, a renda sai da faixa', () => {
  const p = (muda, m = '2027-03') => { const d = dados(); muda(d); return Folha.previsaoDoPagamento(d, m); };
  assert.match(p((d) => { d.folhas[1].descontos['IMPOSTO DE RENDA R. FONTE'] = 1500; }).motivo, /IR da última folha não bate/);
  assert.match(p((d) => { d.salarioBase = 4000; }).motivo, /faixa de 27,5%/);
  assert.match(p((d) => { d.ferias = { inicio: '2026-12-01', fim: '2026-12-20' }; }, '2027-01').motivo, /faixa de 27,5%/, '10 dias de salário: fora da faixa, não inventa');
  assert.match(p((d) => { d.folhas = []; }).motivo, /referência/);
  const d = dados(); d.folhas[1].descontos['IMPOSTO DE RENDA R. FONTE'] = 1500;
  const s = motor(estado(), d).doPainel(HOJE).proximoSalario;
  assert.deepEqual([s.valor, s.data, s.folha], [9000, '2027-01-08', undefined]); assert.match(s.semFolha, /não bate/);
});

test('folha.json ausente ou inválido: tudo como hoje; quando aparece, vale na leitura seguinte', (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'folha-')), arq = path.join(pasta, 'folha.json');
  t.after(() => { Folha.configurar(''); fs.rmSync(pasta, { recursive: true, force: true }); });
  Folha.configurar(pasta);
  const salario = () => calcularTotais(estado(), HOJE).podeGastar.salario, comoHoje = { nome: 'Salario', valor: 9000, data: '2027-01-08' };
  assert.deepEqual(salario(), comoHoje); assert.equal(criarContas({ estado: estado(), salvarEstado() {} }).doPainel(HOJE).proventos, undefined);
  fs.writeFileSync(arq, '{ruim'); assert.deepEqual(salario(), comoHoje);
  Folha.gravar(pasta, dados()); assert.equal(salario().valor, 5106.7);
});

test('Pode gastar, Próximo mês, Longo prazo e WhatsApp usam a folha sem regravar o lançamento', (t) => {
  relogio(t);
  const e = estado(), c = motor(e), T = totais(c, e), p = c.doPainel(HOJE);
  assert.equal(T.podeGastar.valor, 7646.7, '5.000 + 5.106,70 - 2.000 - 460');
  assert.deepEqual([T.podeGastar.salario.valor, T.podeGastar.salario.data], [5106.7, '2027-01-07']);
  assert.match(frasePodeGastar(T), /salário de R\$ 5\.106,70 previsto para 07\/01 \(menor por causa das férias\)/);
  assert.deepEqual(p.proximo.entradas.map((x) => [x.valor, x.data]), [[5106.7, '2027-01-07']]);
  assert.equal(c.projecao(HOJE).totais.entra, 5106.7);
  assert.match(c.textoProjecao(HOJE), /Entra \(previsão\): 🟢 \+R\$ 5\.106,70/);
  const per = require('./financeiro-assistente').projecaoDoPeriodo({ contas: c, periodo: { de: '2027-02-01', ate: '2027-02-28' }, agora: AGORA });
  assert.equal(per.meses[0].entra, 5979.04);
  assert.deepEqual(e.contas.lanc.filter((x) => x.nome === 'Salario' && !x.pago).slice(0, 2).map((x) => [x.valor, x.data]), [[9000, '2027-01-08'], [9000, '2027-02-08']], 'o que está anotado não muda');
});

test('o valor que o dono editou vence só naquele mês; mudar só a data mantém o valor da folha', (t) => {
  relogio(t);
  const e = estado(), c = motor(e), s = () => c.doPainel(HOJE).proximoSalario;
  assert.equal(c.editar(3, { valor: 5106.7, data: '2027-01-06' }).ok, true);
  assert.deepEqual([s().valor, s().data, e.contas.lanc[2].valor], [5106.7, '2027-01-06', 9000]);
  assert.equal(c.editar(3, { valor: 9000, data: '2027-01-06' }).ok, true); // igual ao anotado, mas é o que ele quer
  assert.deepEqual([s().valor, s().folha], [9000, undefined]);
  assert.equal(c.doPainel(new Date('2027-02-01T12:00:00-03:00')).proximoSalario.valor, 5979.04, 'o mês seguinte segue a folha');
  // edição feita antes desta versão: só há o "original"; a cópia dela para outro mês não conta
  const o = { valor: 9000, data: '2027-01-08', em: 1 }, v = estado([L(3, 'entrada', 'Salario', 8000, '2027-01-08', { original: o }), L(4, 'entrada', 'Salario', 8000, '2027-02-08', { original: o })]), cv = motor(v);
  assert.equal(cv.doPainel(HOJE).proximoSalario.valor, 8000);
  assert.equal(cv.doPainel(new Date('2027-02-01T12:00:00-03:00')).proximoSalario.valor, 5979.04);
});

test('salário reduzido que cai em janeiro é Salário, tira a previsão e não vira Bonificação', (t) => {
  const quando = new Date('2027-01-07T18:00:00-03:00'); relogio(t, quando.getTime());
  const e = estado(), c = motor(e), trs = [pix('a', '2027-01-07', 5200)]; // 5.200 é menos de 80% dos 9.000 anotados
  c.atualizarRenda(trs, NOMES, quando);
  const r = c.rendaDoMes(quando);
  assert.deepEqual(r.partes.map((x) => [x.nome, x.valor, x.nota]), [['Salário', 5200, 'caiu 07/01']]); assert.equal(r.total, 5200);
  assert.deepEqual([e.contas.lanc[2].pago, e.contas.lanc[2].valor], [true, 5200]);
  const prox = c.doPainel(quando).proximoSalario; assert.deepEqual([prox.valor, prox.data], [5979.04, '2027-02-05'], 'o próximo é o de fevereiro');
  // sem a folha, como antes: seria bonificação e a previsão sobraria
  const e2 = estado(), c2 = motor(e2, null); c2.atualizarRenda(trs, NOMES, quando);
  assert.deepEqual(c2.rendaDoMes(quando).partes.map((x) => x.nome), ['Bonificação', 'Salário']);
});

test('depósitos ganham o nome da folha, o total não muda, e férias ou 13º não tomam o lugar do salário', (t) => {
  relogio(t);
  const trs = [pix('a', '2026-12-04', LIQ.mensal), pix('b', '2026-12-18', LIQ['13']), pix('c', '2026-12-19', LIQ.ferias), pix('d', '2026-12-21', 777)];
  const e = estado([L(2, 'entrada', 'Salario', 9000, '2026-12-08'), L(3, 'entrada', 'Salario', 9000, '2027-01-08')]), c = motor(e);
  c.atualizarRenda(trs, NOMES, HOJE);
  const T = totais(c, e), soma = Math.round((LIQ.mensal + LIQ['13'] + LIQ.ferias + 777) * 100) / 100;
  assert.deepEqual(T.mes.entradas.map((x) => x.nome).sort(), ['13º salário', 'Bonificação', 'Férias', 'Reembolso', 'Salário'].sort());
  assert.equal(T.mes.entrou, soma); assert.equal(T.mes.entradas.find((x) => x.nome === 'Reembolso').valor, 700);
  assert.equal(motor(structuredClone(e), null).rendaDoMes(HOJE).total, soma, 'o total é o mesmo sem a folha');
  assert.equal(e.contas.lanc[1].pago, false, 'janeiro continua previsto');
  assert.match(c.resumo(HOJE), /• 13º salário: [\s\S]*• Férias: R\$ 4\.900,00 \(caiu 19\/12\)/);
  assert.deepEqual(require('./financeiro-assistente').situacaoFinanceira({ contas: c, agora: AGORA }).entradasDoMes.map((x) => x.nome).sort(), T.mes.entradas.map((x) => x.nome).sort());
  // só o 13º caiu: o salário do mês continua previsto, mesmo com valor alto
  const alto = dados(); alto.folhas[2] = f('13', '2026-12', '2026-12-18', { X: 9500 }, {});
  const e3 = estado([L(2, 'entrada', 'Salario', 9000, '2026-12-08')]), c3 = motor(e3, alto); c3.atualizarRenda([pix('b', '2026-12-18', 9500)], NOMES, HOJE);
  assert.equal(e3.contas.lanc[0].pago, false); assert.deepEqual(c3.rendaDoMes(HOJE).partes.map((x) => x.nome), ['13º salário', 'Salário']);
  const n = (valor, data) => Folha.nomeDoDeposito(dados(), { valor, data });
  assert.deepEqual([n(4000, '2026-12-03'), n(4000, '2026-12-04'), n(4000.01, '2026-11-30')], ['Adiantamento do 13º', '', ''], 'centavos iguais e até 3 dias');
});

test('Banco (mês a mês) separa férias e 13º do salário com a mesma soma', (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'folha-')), arq = pasta;
  t.after(() => { Folha.configurar(''); fs.rmSync(pasta, { recursive: true, force: true }); });
  const trs = [pix('a', '2026-12-04', LIQ.mensal), pix('c', '2026-12-18', LIQ.ferias)], F = require('./fluxo');
  const antes = F.porMes(trs, ['2026-12'], NOMES)[0]; Folha.gravar(arq, dados()); Folha.configurar(arq);
  const depois = F.porMes(trs, ['2026-12'], NOMES)[0];
  assert.deepEqual(antes.deOnde.map((x) => x.nome), ['Salário']); assert.deepEqual(depois.deOnde.map((x) => x.nome).sort(), ['Férias', 'Reembolso', 'Salário']);
  assert.equal(antes.entradas, depois.entradas);
});

test('tela: apoio diz por que é menor e o detalhe mostra a conta como previsão', (t) => {
  relogio(t);
  const e = estado(), c = motor(e), T = totais(c, e), app = carregarApp();
  app.ctx.dados = JSON.parse(JSON.stringify({ totais: T, dia: { contas: c.doPainel(HOJE), projecao: c.projecao(HOJE) }, banco: { conectado: true, meses: [], atualizadoEm: AGORA } }));
  assert.match(app.definir('podeGastarNaTela(dados.totais).apoio'), /^já conta o salário de R\$\s*5\.106,70 previsto para 07\/01, menor por causa das férias$/);
  app.definir('abrirContaPodeGastar(dados)');
  const corpo = texto(app.ctx.document.body);
  assert.match(corpo, /Previsão do salário de 07\/01[\s\S]*Salário base\s*R\$\s*10\.000,00[\s\S]*Férias já pagas\s*10 dias\s*R\$\s*3\.333,33[\s\S]*INSS\s*R\$\s*588,07[\s\S]*Imposto de renda\s*R\$\s*671,90[\s\S]*Consignado\s*R\$\s*300,00[\s\S]*Líquido previsto\s*R\$\s*5\.106,70[\s\S]*Pode ficar entre/);
  assert.match(corpo, /É uma previsão/);
  app.definir('fecharJanelaAberta(); globalThis.prox = el("div", {}, telaProjecao(dados.dia.projecao));');
  assert.match(texto(app.ctx.prox), /previsão pela folha[\s\S]*Líquido previsto/);
});

test('projeta 13º em duas partes e férias marcadas; avos em ano de admissão; nada sem data conhecida', () => {
  const itens = (d, hoje, meses = 12) => Folha.projetar(d, { hoje, meses }).itens.filter((x) => x.tipo !== 'salario').map((x) => [x.nome, x.data, x.valor]);
  assert.deepEqual(itens(dados(), '2027-01-10'), [['13º, 1ª parte', '2027-11-30', 5000], ['13º, 2ª parte', '2027-12-20', 2442.38]], 'metade sem desconto; depois 10.000 - 5.000 - INSS - IR');
  // admissão em 10/03: 10 avos; a 1ª parte já paga sai da conta da 2ª
  const novo = dados({ admissao: '2026-03-10' }); novo.folhas = novo.folhas.filter((x) => x.tipo !== '13');
  const c = Folha.projetar(novo, { hoje: '2026-12-10', meses: 1 }).itens.find((x) => x.tipo === '13b');
  assert.deepEqual([c.data, c.conta.avos, c.conta.integral, c.conta.primeira, c.valor], ['2026-12-18', 10, 8333.33, 4000, Math.round((8333.33 - 968.16 - c.conta.ir - 4000) * 100) / 100]);
  // férias marcadas e ainda não pagas: entram na data do pagamento e reduzem o salário do mês
  const f2 = dados(); f2.ferias = { inicio: '2027-06-14', fim: '2027-06-28' }; f2.folhas = f2.folhas.filter((x) => x.tipo !== 'ferias');
  const fer = Folha.projetar(f2, { hoje: '2027-01-10' }).itens.find((x) => x.tipo === 'ferias');
  assert.equal(fer.data, '2027-06-11'); assert.equal(fer.conta.bruto, 6666.67); assert.ok(fer.valor < fer.conta.bruto);
  assert.ok(Folha.previsaoDoPagamento(f2, '2027-02').ok); assert.match(Folha.previsaoDoPagamento(f2, '2027-07').motivo || '', /faixa/, 'meio mês de salário fica abaixo da faixa');
  const com = dados(); com.folhas.at(-1).diasRestantes = 15; const p = Folha.projetar(com, { hoje: '2027-01-10' });
  assert.equal(p.diasRestantes, 15); assert.ok(!p.itens.some((x) => x.tipo === 'ferias'), 'dias sem data não entram');
});

test('tabela nova: a folha real do ano novo guia o mês cheio; sem ela, vale a regra de 2026', () => {
  const d = dados(); d.folhas.push(f('mensal', '2027-02', '2027-03-05', { 'HORAS NORMAIS': 10000 }, { 'IMPOSTO DE RENDA R. FONTE': 1500, 'I.N.S.S.': 1020, 'Empréstimo eConsignado': 500 }));
  assert.equal(Folha.previsaoDoPagamento(d, '2027-04').valor, 6980);
  // folha com hora extra no ano novo: não dá para separar o imposto; usa a última que serve
  d.folhas.push(f('mensal', '2027-03', '2027-04-06', { 'HORAS NORMAIS': 10000, 'HORAS EXTRAS': 800 }, { 'IMPOSTO DE RENDA R. FONTE': 1700, 'I.N.S.S.': 1020, 'Empréstimo eConsignado': 400 }));
  assert.equal(Folha.previsaoDoPagamento(d, '2027-05').valor, 7080, 'com o consignado da folha mais nova');
});

test('13º entra em Próximo mês e Longo prazo pelo mês em que cai, nunca no Pode gastar agora', (t) => {
  const quando = new Date('2027-10-20T12:00:00-03:00'); relogio(t, quando.getTime());
  const e = estado([L(3, 'entrada', 'Salario', 9000, '2027-10-08', { pago: true }), L(4, 'entrada', 'Salario', 9000, '2027-11-08')]), c = motor(e);
  const pr = c.projecao(quando); assert.deepEqual(pr.entra.map((x) => [x.nome, x.valor]), [['Salario', 6942.38], ['13º, 1ª parte', 5000]]); assert.equal(pr.totais.entra, 11942.38);
  assert.match(c.textoProjecao(quando), /13º, 1ª parte R\$ 5\.000,00/);
  assert.equal(totais(c, e, quando).podeGastar.salario.valor, 6942.38);
  const semFolha = motor(structuredClone(e), null); assert.equal(totais(c, e, quando).podeGastar.valor - totais(semFolha, e, quando).podeGastar.valor < 0, true, 'o 13º não soma');
  const per = require('./financeiro-assistente').projecaoDoPeriodo({ contas: c, periodo: { de: '2027-12-01', ate: '2027-12-31' }, agora: quando.getTime() });
  assert.equal(per.meses[0].entra, 9384.76); assert.deepEqual(per.meses[0].proventos.map((x) => x.nome), ['13º, 2ª parte']);
});

test('folha nova troca a previsão pelo líquido, o depósito encerra, e fica o previsto x real', (t) => {
  relogio(t);
  const e = estado(); let d = dados(); const c = criarContas({ estado: e, salvarEstado() {}, folha: () => d });
  c.atualizarRenda([pix('x', '2026-12-04', LIQ.mensal)], NOMES, HOJE); // grava a previsão de janeiro
  assert.equal(e.contas.folhaPrevistos['salario|2027-01'].previsto, 5106.7);
  const nova = f('mensal', '2026-12', '2027-01-07', { 'HORAS NORMAIS': 6666.67, 'REEMBOLSO DESPESAS VIAGEM': 300 }, { 'IMPOSTO DE RENDA R. FONTE': 671.9, 'I.N.S.S.': 588.07, 'Empréstimo eConsignado': 200 });
  d = dados(); d.folhas.push(nova);
  const dia5 = new Date('2027-01-05T12:00:00-03:00'), T = totais(c, e, dia5);
  assert.equal(T.podeGastar.salario.valor, nova.liquido); assert.match(frasePodeGastar(T), /folha liberada, falta cair/);
  c.atualizarRenda([pix('y', '2027-01-07', nova.liquido)], NOMES, new Date('2027-01-07T18:00:00-03:00'));
  const p = c.doPainel(new Date('2027-01-07T18:00:00-03:00'));
  assert.deepEqual(p.proventos.historico, [{ mes: '2027-01', nome: 'Salário', previsto: 5106.7, real: nova.liquido, reembolso: 300, diferenca: 100 }]);
  assert.ok(!p.proventos.itens.some((x) => x.mes === '2027-01'), 'caiu: sai da previsão'); assert.equal(p.proximoSalario.data, '2027-02-05');
  // férias liberadas e ainda não caídas aparecem; depois do depósito, somem
  const g = estado(), cg = motor(g), dia18 = new Date('2026-12-18T09:00:00-03:00');
  assert.deepEqual(cg.doPainel(dia18).proventos.itens.filter((x) => x.mes === '2026-12').map((x) => [x.nome, x.situacao]), [['13º, 2ª parte', 'folha liberada, falta cair'], ['Férias', 'folha liberada, falta cair']]);
  cg.atualizarRenda([pix('b', '2026-12-18', LIQ['13']), pix('c', '2026-12-18', LIQ.ferias)], NOMES, dia18);
  assert.equal(cg.doPainel(dia18).proventos.itens.filter((x) => x.mes === '2026-12').length, 0);
});

test('tela Longo prazo: três meses da empresa, a janela com doze e o erro da previsão', (t) => {
  relogio(t);
  const e = estado(); e.contas.folhaPrevistos = { 'salario|2026-12': { nome: 'Salário', previsto: 7000, em: '2026-12-01', real: 6900, realEm: '2026-12-04' } };
  const c = motor(e), app = carregarApp();
  app.ctx.dados = JSON.parse(JSON.stringify({ totais: totais(c, e), dia: { contas: c.doPainel(HOJE), projecao: c.projecao(HOJE) } }));
  app.definir('globalThis.bloco = blocoProventos(dados.dia.contas)');
  assert.match(texto(app.ctx.bloco), /Da empresa[\s\S]*Janeiro de 2027[\s\S]*Salário 07\/01, menor por causa das férias[\s\S]*5\.106,70[\s\S]*Março de 2027/); assert.doesNotMatch(texto(app.ctx.bloco), /13º/);
  clicar(app.ctx.bloco.querySelector('button'));
  assert.match(texto(app.ctx.document.body), /13º, 1ª parte 30\/11, R\$\s*5\.000,00[\s\S]*Previsto e o que caiu[\s\S]*previsto R\$\s*7\.000,00, R\$\s*100,00 a menos/);
  assert.equal(app.definir('blocoProventos({ mes: "2026-12" })'), null);
});
