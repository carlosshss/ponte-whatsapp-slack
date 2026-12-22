'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { montarCartao, nomeLoja, pagamentosDeFaturaNoExtrato } = require('./cartoes');
const { criarFinancas } = require('./financas');
const { criarContas } = require('./contas');

const faturaFechada = (extra = {}) => ({
  id: 'bill-1',
  dueDate: '2026-12-07T00:00:00.000Z',
  billClosingDate: '2026-12-02T00:00:00.000Z',
  totalAmount: 900,
  payments: [
    { amount: 850, paymentDate: '2026-12-04T00:00:00.000Z' },
    { amount: 45, paymentDate: '2026-11-20T00:00:00.000Z' },
    { amount: 5, paymentDate: '2026-11-10T00:00:00.000Z' },
  ],
  ...extra,
});

const trsDoCartao = () => [
  { id: 'c1', date: '2026-12-15T23:06:27.000Z', amount: 15, type: 'DEBIT', status: 'PENDING', description: 'LOJA A*COM', creditCardMetadata: { cardNumber: '0000', billForecastDate: '2027-01', paymentType: 'SINGLE' } },
  { id: 'e1', date: '2026-12-14T04:11:35.000Z', amount: -30, type: 'CREDIT', status: 'PENDING', description: 'Pagamento recebido via Estorno – LOJA B*DIGITAL', category: 'Transfers', operationType: 'PAGAMENTO_FATURA', creditCardMetadata: { cardNumber: '0000', billForecastDate: '2027-01', paymentType: 'SINGLE' } },
  { id: 'c2', date: '2026-12-13T00:00:23.000Z', amount: 30, type: 'DEBIT', status: 'PENDING', description: 'LOJA B*DIGITAL', creditCardMetadata: { cardNumber: '0000', billForecastDate: '2027-01', paymentType: 'SINGLE' } },
  { id: 'c3', date: '2026-12-09T10:29:15.000Z', amount: 120, type: 'DEBIT', status: 'PENDING', description: 'LOJA B*DIGITAL', creditCardMetadata: { cardNumber: '0000', billForecastDate: '2027-01', paymentType: 'SINGLE' } },
  { id: 'pg1', date: '2026-12-05T01:28:50.000Z', amount: -850, type: 'CREDIT', status: 'POSTED', description: 'Pagamento recebido via Saldo', category: 'Credit card payment', operationType: 'PAGAMENTO_FATURA', creditCardMetadata: { cardNumber: '0000', billId: 'bill-1', paymentType: 'SINGLE' } },
];

const pagamentosDoBanco = () => [
  { valor: 850, data: '2026-12-05' },
  { valor: 200, data: '2026-12-08' },
];

test('cartões: estorno com texto de pagamento cancela a compra e não paga a fatura fechada', () => {
  const c = montarCartao({ nome: 'Exemplo', conta: { balance: 400 }, faturas: [faturaFechada()], trs: trsDoCartao(), hoje: '2026-12-17', pagamentos: pagamentosDoBanco() });
  assert.deepEqual(c.compras.map((x) => [x.nome, x.valor, x.data]), [['Loja A · Com', 15, '2026-12-15'], ['Loja B · Digital', 120, '2026-12-09']]);
  assert.equal(c.conferencia.somaCompras, 135);
  assert.equal(c.conferencia.faturaAberta, 400);
  assert.equal(c.conferencia.diferenca, 265);
  assert.equal(c.conferencia.bate, false);
  assert.equal(c.conferencia.pagamentoAntecipado, 200);
  assert.equal(c.conferencia.comprasNaoDetalhadas, 465);
  assert.equal(c.valores.pagamentoAntecipado.valor, 200);
  assert.equal(c.valores.comprasNaoDetalhadas.valor, 465);
  assert.equal(c.conferencia.somaCompras + c.conferencia.diferenca, c.conferencia.faturaAberta);
  assert.equal(Math.round((c.conferencia.somaCompras + c.conferencia.comprasNaoDetalhadas - c.conferencia.pagamentoAntecipado) * 100) / 100, c.conferencia.faturaAberta);
  assert.deepEqual([c.fechada.total, c.fechada.pago, c.fechada.falta], [900, 900, 0], 'estorno e pagamento antecipado não mexem na fatura fechada já paga');
  assert.equal(nomeLoja('Pagamento recebido via Estorno – LOJA B*DIGITAL'), 'Loja B · Digital');
  const semExtrato = montarCartao({ nome: 'Exemplo', conta: { balance: 400 }, faturas: [faturaFechada()], trs: trsDoCartao(), hoje: '2026-12-17' });
  assert.equal(semExtrato.conferencia.pagamentoAntecipado, 0);
  assert.equal(semExtrato.conferencia.comprasNaoDetalhadas, 265);
});

test('cartões: estorno de operação ESTORNO não é pagamento e estorno parcial fica como crédito', () => {
  const trs = [
    { id: 'c1', date: '2026-12-03T10:00:00.000Z', amount: 100, type: 'DEBIT', description: 'LOJA X' },
    { id: 'e1', date: '2026-12-04T10:00:00.000Z', amount: -25, type: 'CREDIT', description: 'LOJA X', operationType: 'ESTORNO' },
  ];
  const c = montarCartao({ nome: 'Exemplo', conta: { balance: 75 }, faturas: [faturaFechada({ payments: [{ amount: 900 }] })], trs, hoje: '2026-12-17' });
  assert.deepEqual(c.compras.map((x) => [x.nome, x.valor]), [['Loja X', -25], ['Loja X', 100]]);
  assert.deepEqual([c.aVista, c.ajuste, c.conferencia.bate], [75, 0, true]);
});

test('cartões: estorno com texto Pagamento não abate fatura fechada em aberto', () => {
  const fatura = faturaFechada({ totalAmount: 900, payments: [{ amount: 300 }] });
  const trs = [
    { id: 'c1', date: '2026-12-03T10:00:00.000Z', amount: 50, type: 'DEBIT', description: 'LOJA X' },
    { id: 'e1', date: '2026-12-06T10:00:00.000Z', amount: -50, type: 'CREDIT', description: 'Pagamento recebido via Estorno – LOJA X', operationType: 'PAGAMENTO_FATURA', category: 'Transfers' },
  ];
  const c = montarCartao({ nome: 'Exemplo', conta: { balance: 0 }, faturas: [fatura], trs, hoje: '2026-12-17' });
  assert.deepEqual([c.fechada.total, c.fechada.pago, c.fechada.falta], [900, 300, 600]);
  assert.deepEqual(c.compras, []);
});

test('cartões: pagamentos de fatura no extrato do banco ignoram Pix, compra e estorno', () => {
  const trs = [
    { id: 'b1', date: '2026-12-08T22:51:20.000Z', amount: -200, type: 'DEBIT', description: 'Fatura de cartão de crédito - Pagamento de fatura', operationType: 'OUTROS' },
    { id: 'b2', date: '2026-12-08T22:50:48.000Z', amount: 200, type: 'CREDIT', description: 'Pix Fulano', operationType: 'PIX' },
    { id: 'b3', date: '2026-12-07T10:00:00.000Z', amount: -50, type: 'DEBIT', description: 'Mercado', operationType: 'PIX' },
    { id: 'b4', date: '2026-12-05T01:28:49.000Z', amount: -850, type: 'DEBIT', description: 'Fatura de cartão de crédito - Pagamento de fatura', operationType: 'OUTROS' },
    { id: 'b5', date: '2026-12-04T10:00:00.000Z', amount: -30, type: 'DEBIT', description: 'Estorno de fatura', operationType: 'OUTROS' },
  ];
  assert.deepEqual(pagamentosDeFaturaNoExtrato(trs), [{ valor: 850, data: '2026-12-05' }, { valor: 200, data: '2026-12-08' }]);
});

test('cartões: crédito sem compra no ciclo não inventa pagamento antecipado nem fecha à força', () => {
  const trs = [
    { id: 'c1', date: '2026-12-03T10:00:00.000Z', amount: 60, type: 'DEBIT', description: 'LOJA X' },
    { id: 'e1', date: '2026-12-04T10:00:00.000Z', amount: -10, type: 'CREDIT', description: 'LOJA X', operationType: 'ESTORNO' },
  ];
  const c = montarCartao({ nome: 'Outro', conta: { balance: 70 }, faturas: [faturaFechada()], trs, hoje: '2026-12-17' });
  assert.deepEqual(c.compras.map((x) => [x.nome, x.valor]), [['Loja X', 60]]);
  assert.deepEqual([c.aVista, c.ajuste, c.conferencia.bate], [70, 10, false]);
  assert.equal(c.conferencia.pagamentoAntecipado, 0);
  assert.equal(c.conferencia.comprasNaoDetalhadas, 10);
});

test('cartões: integração Pluggy → cartões → painel mostra pagamento antecipado e compras não detalhadas', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-17T15:00:00Z') });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cartoes-'));
  fs.writeFileSync(path.join(base, 'segredos.json'), JSON.stringify({ pluggy: { clientId: 'teste', clientSecret: 'teste', itemIds: ['I1'] } }));
  const fetchReal = global.fetch;
  const ok = (j) => ({ ok: true, status: 200, json: async () => j });
  const chamadas = [];
  global.fetch = async (url) => {
    const u = String(url);
    chamadas.push(u);
    if (u.endsWith('/auth')) return ok({ apiKey: 'k' });
    if (u.includes('/accounts?')) return ok({ results: [
      { id: 'bank1', name: 'Banco Exemplo', type: 'BANK', subtype: 'CHECKING_ACCOUNT', balance: 1000 },
      { id: 'card1', name: 'Exemplo Crédito', type: 'CREDIT', subtype: 'CREDIT_CARD', balance: 400 },
    ] });
    if (u.includes('/bills?')) return ok({ results: [faturaFechada()] });
    if (u.includes('/v2/transactions')) {
      if (u.includes('accountId=card1')) return ok({ results: trsDoCartao(), next: null });
      if (u.includes('accountId=bank1')) return ok({ results: [
        { id: 'b1', date: '2026-12-05T01:28:49.000Z', amount: -850, type: 'DEBIT', description: 'Fatura de cartão de crédito - Pagamento de fatura', operationType: 'OUTROS' },
        { id: 'b2', date: '2026-12-08T22:51:20.000Z', amount: -200, type: 'DEBIT', description: 'Fatura de cartão de crédito - Pagamento de fatura', operationType: 'OUTROS' },
        { id: 'b3', date: '2026-12-08T22:50:48.000Z', amount: 200, type: 'CREDIT', description: 'Pix Fulano', operationType: 'PIX' },
      ], next: null });
    }
    throw new Error('chamada inesperada: ' + u);
  };
  try {
    const f = criarFinancas({ base, estado: {}, salvarEstado() {}, claude: async () => '' });
    const lista = await f.cartoes();
    assert.equal(lista.length, 1);
    assert.ok(chamadas.some((u) => u.includes('accountId=bank1') && u.includes('/v2/transactions')));
    const card = lista[0];
    assert.deepEqual(card.compras.map((x) => [x.nome, x.valor]), [['Loja A · Com', 15], ['Loja B · Digital', 120]]);
    assert.equal(card.conferencia.pagamentoAntecipado, 200);
    assert.equal(card.conferencia.comprasNaoDetalhadas, 465);
    assert.equal(card.conferencia.diferenca, 265);
    const estado = { contas: { lanc: [] }, banco: { cartoes: { em: Date.now(), lista } } };
    const contas = criarContas({ estado, salvarEstado() {} });
    const d = contas.doPainel();
    const pcard = d.cartoes.lista[0];
    assert.equal(pcard.conferencia.pagamentoAntecipado, 200);
    assert.equal(pcard.conferencia.comprasNaoDetalhadas, 465);

    const fonte = require('./painel-web-fonte').lerAppWeb();
    const inicio = fonte.indexOf('function blocoCartoes(k) {');
    const fim = fonte.indexOf('// ---------- banco em gráficos ----------', inicio);
    assert.ok(inicio >= 0 && fim > inicio);
    const codigo = fonte.slice(inicio, fim);
    const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format;
    const ctx = {
      el: (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat(Infinity).filter((x) => x != null) }),
      dobra: (chave, titulo, ...kids) => ({ tag: 'details', chave, titulo, kids: kids.flat(Infinity).filter((x) => x != null) }),
      reais, diaMes: (x) => x.slice(8, 10) + '/' + x.slice(5, 7), quantidade: (n, s, p) => n + ' ' + (n === 1 ? s : p),
      mov: (v, cl) => ({ mov: v, classe: cl }), lista: (x) => ({ tag: 'ul', kids: x }), vazio: (x) => ({ vazio: x }),
      numero: (x) => x, botao: (t) => ({ botao: t }), ORIGEM_CONTA: {},
      idadeDeMs: () => 'agora', idadeDaLeitura: () => 'agora', quandoLeitura: () => 'agora', quandoFoi: () => '',
      integracaoDe: () => null, regraDe: () => null,
    };
    vm.runInNewContext(codigo + '; this.render = blocoCartoes;', ctx);
    const texto = JSON.stringify(ctx.render(d.cartoes));
    assert.match(texto, /Pagamento antecipado já abatido no total/);
    assert.match(texto, /Compras que o provedor não detalhou/);
    assert.match(texto, /200,00/);
    assert.match(texto, /465,00/);
    assert.match(texto, /pagamento antecipado do cartão, abatido no total/);
  } finally {
    global.fetch = fetchReal;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('cartões: pagamento por Pix que só aparece no cartão abate a fatura aberta, uma vez só', () => {
  const pagos = [{ id: 'px', date: '2026-12-12T12:52:00.000Z', amount: -700, type: 'CREDIT', status: 'PENDING', description: 'Pagamento recebido via PIX', category: 'Credit card payment', operationType: 'PAGAMENTO_FATURA' }];
  const monta = (trs, pagamentos, fatura = faturaFechada()) => montarCartao({ nome: 'Exemplo', conta: { balance: 400 }, faturas: [fatura], trs: [...trsDoCartao(), ...trs], hoje: '2026-12-17', pagamentos });
  const c = monta(pagos, pagamentosDoBanco());
  assert.equal(c.aVista, 400, 'o total do banco não muda');
  assert.equal(c.conferencia.pagamentoAntecipado, 900);
  assert.deepEqual(c.conferencia.pagamentosAntecipados, [{ valor: 200, data: '2026-12-08', origem: 'extrato' }, { valor: 700, data: '2026-12-12', origem: 'cartao' }]);
  assert.equal(c.conferencia.comprasNaoDetalhadas, 1165); // 135 + 1165 - 900 = 400
  assert.deepEqual(c.valores.diferencaNaoConciliada, { valor: 1165, sinal: 'nao_detalhada', explicada: false });
  assert.equal(monta(pagos, [...pagamentosDoBanco(), { valor: 700, data: '2026-12-12' }]).conferencia.pagamentoAntecipado, 900, 'o mesmo pagamento nos dois lugares conta uma vez');
});

test('cartões: pagamento que quitou a fatura fechada, ainda sem ligação no provedor, não vira antecipado', () => {
  const fatura = faturaFechada({ payments: [{ amount: 50, paymentDate: '2026-11-20T00:00:00.000Z' }] });
  const c = montarCartao({ nome: 'Exemplo', conta: { balance: 400 }, faturas: [fatura], trs: trsDoCartao(), hoje: '2026-12-17', pagamentos: pagamentosDoBanco() });
  assert.deepEqual([c.fechada.pago, c.fechada.falta], [900, 0]);
  assert.deepEqual(c.conferencia.pagamentosAntecipados, [{ valor: 200, data: '2026-12-08', origem: 'extrato' }]);
});
