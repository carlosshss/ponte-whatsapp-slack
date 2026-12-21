'use strict';
// f06 etapa 5: reprocessar o histórico do Banco/Gastos gravado. Fixture anonimizada, em arquivo temporário.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { executar } = require('./reprocessar-banco');

const fixture = () => ({
  contas: { lanc: [{ id: 'l1', n: 1, tipo: 'despesa', nome: 'Aluguel', valor: 900, data: '2026-12-05', pago: false, classificadoPeloDono: 'moradia' }] },
  banco: {
    ultimo: Date.parse('2026-12-20T12:00:00Z'),
    saldos: { em: 1, contas: [{ id: 'a', nome: 'Banco A', valor: 100 }, { id: 'b', nome: 'Banco B', valor: null }] },
    vinculos: [{ id: 1, tipo: 'explicacao', n: 3, pluggyId: 'tx1', gastos: [{ id: 11, antes: { cat: 'outros' } }] }],
  },
  extras: { gastoSeq: 30, estabCats: { padaria: 'mercado' }, gastos: [
    { id: 10, dia: '2026-12-10', valor: 42.5, cat: 'outros', desc: 'Padaria', banco: true, pluggyId: 'tx1', estab: 'Padaria', documento: 'doc-1' },
    { id: 11, dia: '2026-12-10', valor: 42.5, cat: 'mercado', desc: 'Padaria', banco: true, pluggyId: 'tx1', vinculo: { tipo: 'manual', em: 5 } },
    { id: 12, dia: '2026-12-11', valor: 20, cat: 'carro', desc: 'Posto', banco: true, pluggyId: 'tx2' },
    { id: 13, dia: '2026-12-11', valor: 20, cat: 'outros', desc: 'Posto', banco: true, pluggyId: 'tx3' },
    { id: 14, dia: '2026-12-12', valor: 30, cat: 'gatos', desc: 'Ração', banco: true, pluggyId: 'tx4', vinculo: { tipo: 'manual', em: 6 } },
    { id: 15, dia: '2026-12-12', valor: 30, cat: 'mercado', desc: 'Ração', banco: true, pluggyId: 'tx4', vinculo: { tipo: 'manual', em: 7 } },
    { id: 16, dia: '2026-12-13', valor: 5, cat: 'outros', desc: 'Lanche', pluggyId: 'tx5' },
    { id: 17, dia: '2026-12-13', valor: 6, cat: 'outros', desc: 'Lanche', pluggyId: 'tx5' },
  ] },
});

test('f06 etapa 5: --simular não grava; gravar faz backup e junta duplicados; 2ª rodada não muda; escolha do dono preservada', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-banco-')), arq = path.join(dir, 'estado.json');
  const original = JSON.stringify(fixture());
  fs.writeFileSync(arq, original);
  const s = executar(arq, { simular: true, log: () => {} });
  assert.equal(s.juntados, 1); assert.equal(s.conflitos.length, 2);
  assert.equal(s.contasSemSaldo, 1); assert.equal(s.extratoAusente, true);
  assert.equal(fs.readFileSync(arq, 'utf8'), original, 'simular não grava');
  assert.deepEqual(fs.readdirSync(dir), ['estado.json']);

  const g = executar(arq, { agora: Date.parse('2026-12-21T12:00:00Z'), log: () => {} });
  assert.equal(g.gravou, true);
  assert.equal(fs.readFileSync(g.backup, 'utf8'), original, 'o backup é o arquivo original');
  const depois = JSON.parse(fs.readFileSync(arq, 'utf8')), antes = fixture();
  const porId = (id) => depois.extras.gastos.filter((x) => x.pluggyId === id);
  assert.equal(porId('tx1').length, 1);
  assert.equal(porId('tx1')[0].id, 11, 'fica o gasto que o dono decidiu');
  assert.equal(porId('tx1')[0].cat, 'mercado'); assert.deepEqual(porId('tx1')[0].vinculo, { tipo: 'manual', em: 5 });
  assert.equal(porId('tx1')[0].documento, 'doc-1', 'o que só o outro tinha passa para o que ficou');
  assert.deepEqual(depois.banco.vinculos[0].gastos, [{ id: 11, antes: { cat: 'outros' } }]);
  assert.equal(depois.banco.juntados.length, 1); assert.equal(depois.banco.juntados[0].removidos[0].id, 10);
  assert.equal(depois.banco.juntados[0].em, Date.parse('2026-12-21T12:00:00Z'));
  assert.equal(depois.extras.gastos.length, antes.extras.gastos.length - 1);
  for (const id of [12, 13, 14, 15, 16, 17]) assert.deepEqual(depois.extras.gastos.find((x) => x.id === id), antes.extras.gastos.find((x) => x.id === id), 'sem duplicata ou em conflito: intocado (id ' + id + ')');
  assert.deepEqual(depois.contas, antes.contas); assert.deepEqual(depois.extras.estabCats, antes.extras.estabCats);
  assert.deepEqual(depois.banco.saldos, antes.banco.saldos); assert.equal(depois.banco.leituras, undefined, 'não grava leituras.extrato');

  const apos = fs.readFileSync(arq, 'utf8');
  const g2 = executar(arq, { agora: Date.parse('2026-12-21T12:00:01Z'), log: () => {} });
  assert.equal(g2.gravou, false); assert.equal(g2.juntados, 0);
  assert.equal(fs.readFileSync(arq, 'utf8'), apos, 'segunda rodada dá o mesmo resultado');
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.bak-')).length, 1, 'sem novo backup');
  fs.rmSync(dir, { recursive: true });
});
