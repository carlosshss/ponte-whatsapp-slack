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
    assert.match(texto(tela), /Agora.*O mês.*Longo prazo/s);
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
