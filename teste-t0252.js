'use strict';
// T-0252/R19 — correções comprovadas da homologação: fonte financeira canônica, continuidade
// persistente, dedupe semântico de acompanhamentos, formatação de WhatsApp e datas unificadas.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./sintese-avisos');

test('financeiro: lê os campos REAIS de financas.saldos() (R20: a R19 testava campos inventados)', () => {
  // formato exato devolvido por financas.saldos(): { em, contas, total, guardado, totalGuardado }
  const saldos = { em: Date.parse('2026-12-16T02:00:00Z'), contas: [{ id: 'a', nome: 'Nubank', valor: 7699.9 }], total: 7699.9, guardado: [{ id: 'a', nome: 'Nubank', valor: 1500 }], totalGuardado: 1500 };
  const r = S.resumoFinanceiro({ saldos, gastos: [{ dia: new Date().toISOString().slice(0, 10), valor: 1645.98, cat: 'outros' }] });
  assert.equal(r['saldo em conta corrente'], 7699.9, 'o saldo lido aparece');
  assert.equal(r['reservas (não é dinheiro livre)'], 1500, 'reservas separadas');
  assert.notEqual(r['gasto lançado no mês'], r['saldo em conta corrente'], 'gasto nunca vira saldo');
  assert.ok(String(r['origem e última atualização']).includes('financas.saldos()'), 'origem e hora declaradas');
  const sem = S.resumoFinanceiro({});
  assert.equal(sem['saldo em conta corrente'], 'não informado', 'ausência ≠ zero');
  const zero = S.resumoFinanceiro({ saldos: { ...saldos, total: 0 } });
  assert.equal(zero['saldo em conta corrente'], 0, 'zero lido é zero');
});

test('datas: uma única conversão para America/Sao_Paulo', () => {
  assert.equal(S.fmtDataHora('2026-12-15T15:40:00Z'), '15/12/2026 12:40', 'UTC 15h40 vira 12h40 em SP');
  const ctx = S.consolidar('agenda', { dados: { agenda: [{ quando: '2026-12-15T15:40:00Z', texto: 'reunião' }] }, indisponiveis: [] });
  assert.ok(ctx.includes('15/12/2026 12:40'), 'o contexto mostra o horário de SP');
  assert.ok(!ctx.includes('T15:40'), 'sem ISO cru no contexto');
});

test('WhatsApp: tabelas viram listas, ** vira *, sem corte de palavra nem eco', () => {
  const longo = `## Resumo\n| Item | Valor |\n| --- | --- |\n| Café | R$ 20 |\n| Arroz | R$ 5 |\n\n**Conclusão:** tudo certo com os gastos do mês.`;
  const w = S.renderWhatsapp(longo);
  assert.ok(!w.includes('| --- |'), 'sem tabela markdown');
  assert.ok(w.includes('• Item: Café · Valor: R$ 20'), 'tabela vira lista organizada');
  assert.ok(w.includes('*Resumo*'), 'cabeçalho vira negrito');
  assert.ok(w.includes('*Conclusão:*'), '** vira *');
  const pedido = 'acompanha o preço do café do meu estoque e me avisa quando baixar';
  const f = S.cortesia('Vou acompanhar meus e-mails do Nubank e me avisa quando houver novidades sobre o assunto pedido pelo proprietário', pedido);
  assert.ok(!f.includes('café do m'), 'não corta palavra');
  assert.ok(!f.includes('me avisa'), 'perspectiva corrigida');
  assert.ok(f.includes('seus e-mails') || f.includes('te aviso'), 'fala do lado certo');
});

// R20: o teste de continuidade da R19 usava um armazenamento que nunca guardava nada e chamava o
// "reinício" de "isolamento". O comportamento real está em teste-r20-continuidade.js (disco cifrado,
// nova instância do agente).

test('acompanhamentos: dedupe semântico reaproveita; nome curto, não o pedido inteiro', () => {
  const { criarProatividade } = require('./proatividade');
  const p = criarProatividade({ estado: {}, salvarEstado() {}, avisar: async () => 'avisos', perguntar: async () => true, agora: () => Date.now() });
  const p1 = p.assunto({ id: 'a1', assunto: 'preço do café', objetivo: 'café — quando baixar', pergunta: 'houve novidade?' });
  const p2 = p.assunto({ id: 'a2', assunto: 'preço do café', objetivo: 'café — quando baixar', pergunta: 'houve novidade?' });
  assert.equal(p2.reaproveitado, true, 'pedido repetido não cria duplicata');
  assert.equal(p.listar().length, 1);
  assert.ok(p1.assunto.length < 40, 'nome curto e legível');
  assert.ok(p.assunto({ id: 'a3', assunto: 'e-mails do Nubank', objetivo: 'nubank — novidade' }).id !== p1.id, 'assunto diferente é outro acompanhamento');
});
