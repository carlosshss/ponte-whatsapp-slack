'use strict';
// Etapa 6 da f03: reprocessar faturas gravadas com crédito inventado. Fixture anonimizada, em arquivo temporário.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { executar } = require('./reprocessar-financeiro');

const fixture = () => ({
  contas: { lanc: [{ id: 'l1', n: 1, tipo: 'entrada', nome: 'Entre contas', valor: 500, data: '2026-12-07', pago: true, classificadoPeloDono: 'transferencia' }] },
  extras: { gastos: [{ id: 'g1', valor: 10, cat: 'mercado' }] },
  banco: { cartoes: { em: 1, lista: [
    { nome: 'Cartao inventado', aVista: -456.51, ajuste: -456.51, valorPagar: 0, conferencia: { saldoProvedor: 0, faturaAberta: -456.51, diferenca: -456.51, bate: false }, valores: { faturaAberta: { valor: -456.51, origem: 'derivado' }, creditoComprovado: { valor: 456.51 }, diferencaNaoConciliada: { valor: 456.51, sinal: 'abatida_sem_prova' } }, creditoComprovado: 456.51 },
    { nome: 'Cartao com credito real', aVista: -100, ajuste: -100, valorPagar: 0, conferencia: { saldoProvedor: -100, faturaAberta: -100 }, creditoComprovado: 100 },
    { nome: 'Cartao normal', aVista: 250, ajuste: 0, valorPagar: 250, conferencia: { saldoProvedor: 250, faturaAberta: 250 } },
    { nome: 'Cartao antigo', aVista: -10 },
  ] } },
});

test('f03 etapa 6: --simular não grava; gravar faz backup; segunda rodada não muda nada; o que o dono classificou fica igual', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-fin-')), arq = path.join(dir, 'estado.json');
  const original = JSON.stringify(fixture());
  fs.writeFileSync(arq, original);
  const logs = [];
  const s = executar(arq, { simular: true, log: (x) => logs.push(x) });
  assert.equal(s.mudados, 1);
  assert.equal(fs.readFileSync(arq, 'utf8'), original, 'simular não grava');
  assert.deepEqual(fs.readdirSync(dir), ['estado.json']);

  const g = executar(arq, { agora: Date.parse('2026-12-21T12:00:00Z'), log: () => {} });
  assert.equal(g.gravou, true);
  assert.equal(fs.readFileSync(g.backup, 'utf8'), original, 'o backup é o arquivo original');
  const depois = JSON.parse(fs.readFileSync(arq, 'utf8')), antes = fixture();
  const [inv, real, normal, antigo] = depois.banco.cartoes.lista;
  assert.equal(inv.aVista, null); assert.equal(inv.parcial, true); assert.equal(inv.creditoComprovado, 0);
  assert.equal(inv.valores.faturaAberta.origem, 'desconhecido'); assert.equal(inv.valorPagar, 0);
  assert.deepEqual(real, antes.banco.cartoes.lista[1], 'crédito comprovado pelo provedor é mantido');
  assert.deepEqual(normal, antes.banco.cartoes.lista[2]);
  assert.deepEqual(antigo, antes.banco.cartoes.lista[3], 'sem conferência gravada não é julgado');
  assert.deepEqual(depois.contas, antes.contas, 'o que o dono lançou e classificou não muda');
  assert.deepEqual(depois.extras, antes.extras);

  const apos = fs.readFileSync(arq, 'utf8');
  const g2 = executar(arq, { agora: Date.parse('2026-12-21T12:00:01Z'), log: () => {} });
  assert.equal(g2.gravou, false); assert.equal(g2.mudados, 0);
  assert.equal(fs.readFileSync(arq, 'utf8'), apos, 'segunda rodada dá o mesmo resultado');
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.bak-')).length, 1, 'sem novo backup');
  fs.rmSync(dir, { recursive: true });
});

test('L16: transferência própria não propõe gravação na simulação e não gera receita', t => {
  const now = Date.parse('2026-12-21T13:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'f09-fin-'));
  const arquivo = path.join(dir, 'estado.json');
  const trs = [-500,500].map((amount,i) => ({ id: 't'+i, accountId: 'a'+i, contaTipo: 'BANK', amount, type: i ? 'CREDIT' : 'DEBIT',
    date: '2026-12-07T15:00:00Z', status: 'POSTED', operationType: 'PIX', category: 'Same person transfer', description: 'Transferência Titular Exemplo' }));
  const estado = fixture();
  estado.banco.cartoes.lista = [];
  estado.banco.transacoes = trs;
  const original = JSON.stringify(estado);
  fs.writeFileSync(arquivo, original);
  const r = executar(arquivo, { simular: true, agora: now, log() {} });
  assert.equal(r.mudados, 0);
  assert.equal(fs.readFileSync(arquivo, 'utf8'), original);
  assert.deepEqual(fs.readdirSync(dir), ['estado.json']);
  assert.equal(require('./fluxo').porMes(trs, ['2026-12'], { meus: ['Titular Exemplo'] })[0].entradas, 0);
});
