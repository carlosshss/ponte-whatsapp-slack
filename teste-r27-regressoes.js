'use strict';
// R27 — regressões das R25/R26 conferidas no BACKEND (não só no roteamento): o que o planejador
// decide precisa chegar à fonte (período, filtros, "atualiza") e a fonte precisa devolver só o que
// cabe na janela, com totais que batem com o filtro.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./planejador-consultas');
const H = require('./hora-sp');
const F = require('./fontes-balcao');
const S = require('./sintese-avisos');
const FA = require('./financeiro-assistente');

const ag = Date.parse('2026-12-16T15:00:00Z'); // quarta, 12h em São Paulo

/** contas.js de mentira com lançamentos por mês e a projeção do painel para janeiro. */
function contasFalsas(lanc, { proj = true } = {}) {
  const doMes = (m) => lanc.filter((l) => l.data.slice(0, 7) === m);
  return {
    doPainel(d) {
      const m = H.mes(d.getTime());
      const l = doMes(m);
      return { mes: m, aPagar: l.filter((x) => x.tipo === 'despesa'), aReceber: l.filter((x) => x.tipo === 'entrada'), atrasadas: [], cartoes: { lista: [], parcelas: [] }, entradas: 0, despesas: 0, proximo: { mes: H.somarMeses(m, 1) } };
    },
    livre() { return null; },
    projecao: () => (proj ? { mes: '2027-01', saldo: 1000, totais: { entra: 5000, contas: 3000, cartoes: 1000 }, semDados: false } : null),
  };
}

test('R27: "e semana passada?" muda o período da MESMA fonte e o total é só da janela', async () => {
  const p1 = P.planejarPorRegras('quanto gastei essa semana?', { agora: ag });
  assert.deepEqual([p1.tipo, p1.fontes, p1.periodo.de, p1.periodo.ate], ['consultar', ['gastos'], '2026-12-14', '2026-12-20'], 'esta semana vai de segunda a domingo');
  const p2 = P.planejarPorRegras('e semana passada?', { anterior: { ...p1, periodo: p1.periodo }, temAnterior: true, agora: ag });
  assert.equal(p2.tipo, 'consultar');
  assert.deepEqual(p2.fontes, ['gastos']);
  assert.deepEqual([p2.periodo.de, p2.periodo.ate], ['2026-12-07', '2026-12-13']);
  const gastos = [{ dia: '2026-12-06', valor: 99, cat: 'mercado' }, { dia: '2026-12-07', valor: 10, cat: 'mercado' }, { dia: '2026-12-13', valor: 20.5, cat: 'farmácia' }, { dia: '2026-12-15', valor: 7, cat: 'mercado' }];
  const fontes = F.criarFontes({ estado: { extras: { gastos } }, agora: () => ag });
  const r = await S.consultarFontes({ gastos: fontes.gastos }, 2000, { periodo: p2.periodo });
  assert.equal(r.dados.gastos.total, 30.5, 'só 07 a 13/12');
  assert.equal(r.dados.gastos.lancamentos, 2);
  assert.equal(r.estados.gastos.estado, 'ok');
});

test('R27: "e-mails do Nubank do mês passado" vira filtro real no Gmail, paginado', async () => {
  const p = P.planejarPorRegras('e-mails do Nubank do mês passado?', { temAnterior: true, agora: ag });
  assert.equal(p.tipo, 'consultar');
  assert.deepEqual(p.fontes, ['emails'], '"e-mails" não é complemento ("e …")');
  assert.equal(p.filtros.remetente, 'nubank');
  const consultas = [];
  const g = { configurado: () => true, emails: async (q, n, o) => { consultas.push({ q, n, o }); const l = [{ id: 'a', enviado: false, de: 'Nubank <todomundo@nubank.com.br>', para: 'eu', assunto: 'Sua fatura fechou', data: 'x', texto: 'fatura', pdfs: [] }]; l.proximaPagina = 'TOKEN2'; return l; } };
  const estado = {};
  const fontes = F.criarFontes({ estado, google: () => g, agora: () => ag });
  const r = await S.consultarFontes({ emails: fontes.emails }, 2000, { periodo: p.periodo, filtros: p.filtros });
  assert.match(consultas[0].q, /^after:2026\/11\/01 before:2026\/12\/01 from:nubank -in:spam -in:trash$/);
  assert.equal(r.dados.emails.itens.length, 1);
  assert.equal(r.dados.emails.maisPaginas, true);
  assert.equal(r.dados.emails.proximaPagina, 'TOKEN2');
  // "e do mês retrasado?"/"e em outubro?" mantém o remetente
  const p3 = P.planejarPorRegras('e em outubro?', { anterior: { tipo: 'consultar', fontes: ['emails'], filtros: p.filtros, periodo: p.periodo }, temAnterior: true, agora: ag });
  assert.equal(p3.filtros.remetente, 'nubank');
  assert.equal(p3.periodo.de, '2026-10-01');
  // enviados para alguém, com assunto
  const p4 = P.planejarPorRegras('quais emails eu mandei para a unifamma sobre colação de grau?', { agora: ag });
  assert.deepEqual(p4.filtros, { tipo: 'enviados', destinatario: 'unifamma', assunto: 'colacao de grau' });
  assert.equal(F.consultaGmail({ filtros: p4.filtros }), 'newer_than:14d to:unifamma subject:(colacao de grau) in:sent -in:spam -in:trash');
  // conector fora: motivo + última consulta, sem caixa vazia
  g.configurado = () => false;
  const fora = await S.consultarFontes({ emails: fontes.emails }, 2000, {});
  assert.equal(fora.estados.emails.estado, 'nao_configurada');
  assert.match(fora.motivos.emails, /Google não está ligado.*última consulta que funcionou: 16\/12 12:00/);
  assert.equal(fora.dados.emails, undefined);
  // erro do Gmail fica registrado
  g.configurado = () => true; g.emails = async () => { throw new Error('HTTP 503'); };
  const erro = await S.consultarFontes({ emails: fontes.emails }, 2000, {});
  assert.equal(erro.estados.emails.estado, 'erro');
  assert.match(erro.motivos.emails, /Gmail não respondeu: HTTP 503/);
  assert.equal(estado.balcaoEmails.ultimoErro.motivo, 'HTTP 503');
});

test('R27: "atualiza os preços" chega ao adaptador; produto e variante filtram; estado do dado', async () => {
  const p = P.planejarPorRegras('atualiza os preços', { agora: ag });
  assert.deepEqual([p.tipo, p.fontes, p.atualizar], ['consultar', ['precos'], true]);
  const buscas = [];
  const lista = [{ nome: 'Café torrado 500 g', estado: 'acabando' }, { nome: 'Café solúvel 200 g', estado: 'ok' }, { nome: 'Cafeteira', estado: 'ok' }, { nome: 'Arroz 5 kg', estado: 'ok' }];
  const estado = {};
  let t = ag;
  const pe = require('./precos-estoque').criarPrecosEstoque({ estado, listar: () => lista, agora: () => t,
    buscar: async (termo) => { buscas.push(termo); return /arroz/i.test(termo) ? { ofertas: [] } : { ofertas: [{ preco: 1999, nome: termo, url: 'https://www.amazon.com.br/x' }] }; } });
  const fontes = F.criarFontes({ estado, precosEstoque: () => pe, agora: () => t });
  // café de 500g: só a variante pedida, nem a cafeteira nem o solúvel
  const pv = P.planejarPorRegras('atualiza o preço do café de 500g', { agora: ag });
  assert.equal(pv.filtros.produto, 'cafe 500g');
  const r1 = await S.consultarFontes({ precos: fontes.precos }, 5000, { atualizar: true, filtros: pv.filtros });
  assert.deepEqual(buscas, ['Café torrado 500 g'], 'releu só a variante pedida');
  assert.deepEqual(r1.dados.precos.lista.map((i) => [i.nome, i.dado]), [['Café torrado 500 g', 'atualizado']]);
  assert.equal(r1.dados.precos.releitura.relidos[0].preco, 19.99);
  // geral: relê até 3, o que está acabando primeiro; arroz não achado vira "inexistente"
  buscas.length = 0;
  const r2 = await S.consultarFontes({ precos: fontes.precos }, 5000, { atualizar: true, filtros: {} });
  assert.equal(buscas[0], 'Café torrado 500 g');
  assert.equal(buscas.length, 3);
  // 4 dias depois o café lido vira "antigo"
  t = ag + 4 * 86400000;
  const r3 = await S.consultarFontes({ precos: fontes.precos }, 5000, { filtros: { produto: 'cafe' } });
  const porNome = Object.fromEntries(r3.dados.precos.lista.map((i) => [i.nome, i.dado]));
  assert.equal(porNome['Café torrado 500 g'], 'antigo');
  assert.ok(!('Cafeteira' in porNome), '"café" não casa com "cafeteira"');
  assert.equal(Object.fromEntries(r2.dados.precos.lista.map((i) => [i.nome, i.dado]))['Arroz 5 kg'] || 'nao_pesquisado', r2.dados.precos.releitura.relidos.some((x) => /Arroz/.test(x.nome)) ? 'inexistente' : 'nao_pesquisado');
  // bloqueio da loja: não contorna, diz até quando
  estado.precosEstoque.pausaAte = t + 3600000;
  const r4 = await fontes.precos({ atualizar: true, filtros: {} });
  assert.match(r4.releitura.motivo, /bloqueou a busca/);
});

test('R27: "e em março?" projeta MARÇO (não o próximo mês) e diz o que não tem dado', async () => {
  const p1 = { tipo: 'consultar', fontes: ['financas'], periodo: null };
  const p = P.planejarPorRegras('e em março?', { anterior: p1, temAnterior: true, agora: ag });
  assert.deepEqual([p.tipo, p.fontes, p.periodo.de], ['consultar', ['financas'], '2027-03-01']);
  const lanc = [
    { tipo: 'entrada', nome: 'Salário', valor: 5000, data: '2027-02-05' }, { tipo: 'despesa', nome: 'Aluguel', valor: 3500, data: '2027-02-10' },
    { tipo: 'entrada', nome: 'Salário', valor: 5000, data: '2027-03-05' }, { tipo: 'despesa', nome: 'Aluguel', valor: 4000, data: '2027-03-10' },
    { tipo: 'entrada', nome: 'Salário', valor: 5000, data: '2027-05-05' },
  ];
  const fontes = F.criarFontes({ estado: {}, contas: () => contasFalsas(lanc), agora: () => ag });
  const r = await fontes.financas({ periodo: p.periodo });
  assert.equal(r.projecaoPedida.status, 'ok');
  assert.deepEqual(r.projecaoPedida.meses.map((m) => [m.mes, m.saldoPrevistoFim]), [['2027-03', 3500]], 'jan 1000 → fev 2500 → mar 3500');
  assert.match(r.foco, /projecaoPedida/);
  // maio: abril não tem lançamento → abril em naoCobertos e o saldo de maio não é inventado
  const r2 = await fontes.financas({ periodo: H.periodoDoTexto('em abril', ag) && { de: '2027-04-01', ate: '2027-05-31', rotulo: 'abril e maio', tipo: 'intervalo' } });
  assert.deepEqual(r2.projecaoPedida.naoCobertos, ['2027-04']);
  assert.equal(r2.projecaoPedida.status, 'parcial');
  assert.equal(r2.projecaoPedida.meses.find((m) => m.mes === '2027-05').saldoPrevistoFim, null);
  // sem saldo lido: indisponível com motivo, não zero
  const sem = FA.projecaoDoPeriodo({ contas: contasFalsas(lanc, { proj: false }), periodo: p.periodo, agora: ag });
  assert.equal(sem.status, 'indisponivel');
  assert.match(sem.motivo, /sem saldo lido/);
});

test('R27: contas de período longo não omitem meses; totais = filtro; repetidas contam uma vez', async () => {
  const lanc = [];
  for (const m of ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05']) lanc.push({ n: m, tipo: 'despesa', nome: 'Internet', valor: 100, data: `${m}-20` });
  lanc.push({ n: 'x', tipo: 'despesa', nome: 'Velha', valor: 999, data: '2026-11-30' }); // fora da janela
  const c = contasFalsas(lanc);
  const antigo = c.doPainel; c.doPainel = (d) => { const p = antigo(d); if (p.mes === '2027-02') p.aPagar.push(lanc[2]); return p; }; // repetida
  const fontes = F.criarFontes({ estado: {}, contas: () => c, agora: () => ag });
  const periodo = { de: '2026-12-16', ate: '2027-05-31', rotulo: 'até maio', tipo: 'intervalo' };
  const r = await fontes.contas({ periodo });
  assert.equal(r.aPagar.length, 6, 'os seis meses, não só três a mais');
  assert.equal(r.totais.aPagar, 600);
  assert.deepEqual(r.mesesSemDados, []);
  assert.ok(!r.naoLidos);
  // mês inteiro também filtra (antes devolvia o painel inteiro)
  const rm = await fontes.contas({ periodo: { de: '2027-03-01', ate: '2027-03-31', rotulo: 'março', tipo: 'mes' } });
  assert.deepEqual(rm.aPagar.map((x) => x.data), ['2027-03-20']);
  assert.equal(rm.totais.aPagar, 100);
  // mês sem lançamento aparece em mesesSemDados
  const rv = await fontes.contas({ periodo: { de: '2027-06-01', ate: '2027-07-31', rotulo: 'jun-jul', tipo: 'intervalo' } });
  assert.deepEqual(rv.mesesSemDados, ['2027-06', '2027-07']);
});

test('R27: pedido multiassunto lê as duas fontes com o mesmo período', async () => {
  const p = P.planejarPorRegras('quanto gastei esse mês e quais contas ainda vencem?', { agora: ag });
  assert.equal(p.tipo, 'consultar');
  for (const f of ['gastos', 'contas']) assert.ok(p.fontes.includes(f), f);
  assert.equal(p.periodo.rotulo, 'este mês');
  const chamadas = {};
  const fonte = (n) => async (o) => { chamadas[n] = o.periodo.rotulo; return n === 'gastos' ? { periodo: { de: 'x' }, total: 0, porCategoria: {}, itens: [] } : { mes: '2026-12', aPagar: [], aReceber: [] }; };
  const r = await S.consultarFontes({ gastos: fonte('gastos'), contas: fonte('contas') }, 2000, { periodo: p.periodo });
  assert.deepEqual(chamadas, { gastos: 'este mês', contas: 'este mês' });
  assert.equal(r.estados.gastos.estado, 'vazio', 'zero itens é "vazio", não indisponível');
});

test('R27: fonte lenta é cancelada de verdade e as outras chegam (resultado parcial)', async () => {
  let abortou = false;
  const lenta = (o) => new Promise((res) => { o.sinal.addEventListener('abort', () => { abortou = true; res(null); }); });
  const vivo = setInterval(() => {}, 50); // o prazo da fonte é unref (não segura o processo); aqui segura
  const r = await S.consultarFontes({ agenda: lenta, estoque: async () => [] }, 80, {}).finally(() => clearInterval(vivo));
  assert.equal(abortou, true, 'a fonte recebeu o cancelamento');
  assert.equal(r.estados.agenda.estado, 'tempo_esgotado');
  assert.ok(Number.isFinite(r.estados.agenda.ms));
  assert.deepEqual(r.dados.estoque, []);
  const txt = S.consolidar('x', r, { naoAcionadas: ['emails'] });
  assert.match(txt, /SEM NENHUM ITEM.*estoque/);
  assert.match(txt, /NÃO CONSULTADAS.*emails/);
  assert.match(txt, /INDISPONÍVEIS.*agenda \(não respondeu/);
});

test('R27: atalho do saldo e planejador dão o MESMO número; atalho não responde semana passada', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  // contas.js REAL (o mesmo do painel), com saldo lido há 10 min
  const agora = Date.now(), mes = H.mes(agora);
  const l = (n, nome, valor, tipo, data) => ({ id: 'i' + n, n, tipo, nome, valor, data, pago: false });
  const estadoC = { contas: { lanc: [l(1, 'Salario', 5000, 'entrada', mes + '-05'), l(2, 'Luz', 300, 'despesa', mes + '-28')] },
    banco: { saldos: { em: agora - 600000, contas: [{ id: 'nu', nome: 'Nubank', valor: 2400 }], total: 2400, guardado: [], totalGuardado: 0 } } };
  const contas = { contas: require('./contas').criarContas({ estado: estadoC, salvarEstado() {} }) };
  const sF = FA.situacaoFinanceira({ contas: contas.contas, agora });
  assert.equal(sF.livre.status, 'ok');
  const fontes = F.criarFontes({ estado: estadoC, contas: () => contas.contas, agora: () => agora });
  const viaPlanejador = await fontes.financas({});
  assert.equal(viaPlanejador.livre.valor, sF.livre.valor);
  assert.match(FA.textoCurto(sF), new RegExp(FA.brl(sF.livre.valor).replace(/[$.]/g, '\\$&')));
  // "quanto tenho na semana passada?" não é o balanço de hoje
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r27-'));
  const { criarAgente } = require('./agente');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  const ditas = [];
  const agt = criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado: {}, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
    situacaoFinanceira: () => sF,
  });
  try {
    await agt.pedidoLivre('quanto eu tenho na semana passada?', async (x) => { ditas.push(String(x)); return true; });
    assert.doesNotMatch(ditas.join('\n'), /Sobram/, 'o atalho do saldo de hoje não responde período passado');
    ditas.length = 0;
    await agt.pedidoLivre('quanto eu tenho?', async (x) => { ditas.push(String(x)); return true; });
    assert.match(ditas.at(-1), /Sobram/);
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R27: mais e-mails mantém a busca entregue e não envia cursor ao modelo', async () => {
  const c = require('./conversa-avisos').criarConversaAvisos().para('avisos');
  const periodo = { de: '2025-11-01', ate: '2025-11-30' };
  c.guardarAnalise('resultado', 'Dez mensagens', [], { tipo: 'consultar', fontes: ['emails'], filtros: { remetente: 'nubank' }, periodo, proximaPagina: 'CURSOR_B' });
  const p = P.planejarPorRegras('mais e-mails', { anterior: c.lerAnalise().plano, temAnterior: true });
  assert.equal(p.pagina, 'CURSOR_B');
  assert.deepEqual(p.periodo, periodo);
  let pagina;
  const google = () => ({ configurado: () => true, emails: async (q, n, op) => { assert.match(q, /from:nubank/); pagina = op.pagina; return []; } });
  await F.criarFontes({ estado: {}, google }).emails(p);
  assert.equal(pagina, 'CURSOR_B');
  assert.doesNotMatch(S.compactar({ itens: [], proximaPagina: 'CURSOR_B' }), /CURSOR_B/);
  assert.equal(P.planejarPorRegras('próxima página', { anterior: p, temAnterior: true }).fimEmails, true);
});
