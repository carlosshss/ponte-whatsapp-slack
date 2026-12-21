'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregarApp, texto, doTipo } = require('./painel-dom-fixture');

for (const parte of ['agora', 'mes', 'longo-prazo', 'cartoes', 'extrato']) {
  test('Dinheiro com leitura parcial e blocos recolhidos em ' + parte, () => {
    const app = carregarApp('#dinheiro/' + parte);
    const d = { resumo: { mes: '2026-12' }, dia: {}, banco: {}, meses: [], combustivel: [], gastos: { itens: [] },
      vigiaFontes: [{ chave: 'banco-saldo', nome: 'Saldo teste', estado: 'sem_leitura' }, { chave: 'apps-mercado', nome: 'Outras fontes' }] };
    const tela = app.ctx.dinheiroComAtalhos(d, ...app.destinoAtual().slice(1));
    assert.match(texto(tela), /Mês.*Contas.*Extrato.*Longo prazo/s);
    if (parte === 'agora') {
      assert.match(texto(tela), /Saldo teste.*sem leitura válida/is);
      assert.doesNotMatch(texto(tela), /Outras fontes/);
    }
    const blocos = doTipo(tela, 'details').filter(n => n.classList.contains('din-bloco'));
    assert.equal(blocos.length, parte === 'agora' ? 0 : parte === 'longo-prazo' ? 2 : 5);
    assert.deepEqual(blocos.filter(n => n.open).map(n => n.dataset.dobra), ['cartoes','extrato'].includes(parte) ? ['din-' + parte] : []);
  });
}
test('Destino conforme os componentes do total', () => {
  const app = carregarApp();
  for (const tipos of [['parcela'], ['conta'], ['conta', 'fatura_fechada']]) {
    const itens = tipos.map(tipo => ({ tipo, valor: 10 }));
    const bloco = app.ctx.blocoFaltaPagar({ dia: { contas: { aPagar: [] }, livre: { detalheCompromissos: { itens, total: itens.length * 10 } } } });
    assert.equal(texto(bloco).includes('Ver cartões'), tipos.some(t => t !== 'conta'));
    assert.equal(texto(bloco).includes('Ver e marcar como pagas'), tipos.includes('conta'));
  }
});

test('Agora usa apenas os compromissos do mês mesmo com conta na janela de janeiro', t => {
  const now = Date.parse('2026-12-21T12:00:00-03:00');
  t.mock.timers.enable({ apis: ['Date'], now });
  const estado = { contas: { lanc: [] }, banco: { saldos: { em: now, total: 100, contas: [{ nome: 'Banco teste', valor: 100 }] } } };
  const motor = require('./contas').criarContas({ estado, salvarEstado() {} });
  const contas = { mes: '2026-12', aReceber: [], aPagar: [{ nome: 'Janeiro', data: '2027-01-02', valor: 50 }],
    cartoes: { total: 30, totalParcelas: 0, lista: [{ nome: 'Teste', aVista: 30 }], parcelas: [] } };
  const app = carregarApp('#dinheiro/agora');
  for (const n of [0, 1]) {
    if (n) contas.aPagar.push({ nome: 'Dezembro', data: '2026-12-22', valor: 20 });
    const livre = motor.livre(contas);
    assert.equal(livre.detalheCompromissos.total, n ? 50 : 30);
    const bloco = app.ctx.blocoFaltaPagar({ dia: { livre, contas } });
    assert.ok(texto(bloco).includes(n ? '1 conta do mês' : '0 contas do mês'), texto(bloco));
    const destinos = doTipo(bloco, 'a').map(a => a.attrs.href);
    assert.deepEqual(destinos, n ? ['#dinheiro/cartoes', '#dinheiro/contas'] : ['#dinheiro/cartoes']);
  }
});

test('Saldo ausente usa texto normal e a ação cabe ao lado da conta', () => {
  const app = carregarApp();
  const tela = app.ctx.blocoSaldoAgora({ dia: { livre: {} } });
  assert.equal(doTipo(tela, 'span').find(n => n.classList.contains('livre')).classList.contains('din-sem-valor'), true);
  assert.match(require('node:fs').readFileSync(__dirname + '/painel-web/app.css', 'utf8'), /\.din-tela \.conta-com-acoes > \.conta-link \{ flex: 1 1 0/);
});
