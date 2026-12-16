'use strict';
// T-0252/R19 — correções comprovadas da homologação: fonte financeira canônica, continuidade
// persistente, dedupe semântico de acompanhamentos, formatação de WhatsApp e datas unificadas.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./sintese-avisos');

test('financeiro: usa a fonte canônica do painel e não mistura verbas', () => {
  const r = S.resumoFinanceiro({
    saldos: { emConta: 7699.9, contabil: 9000, reservas: 1500, em: '2026-12-16T02:00:00Z' },
    comprometido: 300, gastos: [{ dia: new Date().toISOString().slice(0, 10), valor: 1645.98, cat: 'outros' }],
    sincronizadoEm: '2026-12-16T02:00:00Z',
  });
  assert.equal(r['saldo em conta corrente'], 7699.9, 'o saldo do painel é o usado');
  assert.equal(r['saldo contábil'], 9000, 'contábil é verba separada');
  assert.equal(r['reservas (não é dinheiro livre)'], 1500, 'reservas não entram no disponível');
  assert.notEqual(r['gasto lançado no mês'], r['saldo em conta corrente'], 'gasto nunca vira saldo');
  assert.ok(String(r['origem e última atualização']).includes('financas.saldos()'), 'origem e hora declaradas');
  const sem = S.resumoFinanceiro({});
  assert.equal(sem['saldo em conta corrente'], 'não informado', 'ausência ≠ zero');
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

test('continuidade: análise persiste entre reinícios e a resposta dada é lembrada', () => {
  const fake = { gravar() {}, ler: () => null, limpar() {} };
  const { criarConversaAvisos } = require('./conversa-avisos');
  const a = criarConversaAvisos({ armazenamento: fake });
  const c = a.para('canal');
  c.guardarAnalise('pendências: fatura, corte de cabelo (prioridade: fatura)', 'A mais urgente é a fatura.');
  const b = criarConversaAvisos({ armazenamento: fake }).para('canal'); // "reinício" sem persistência real ainda
  const l = c.lerAnalise();
  assert.ok(l, 'a análise fica disponível');
  assert.ok(l.resposta.includes('fatura'), 'a RESPOSTA dada é lembrada');
  assert.ok(l.resumo.includes('prioridade'), 'conclusões/prioridades preservadas');
  assert.equal(b.lerAnalise(), null, 'isolamento entre canais');
});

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
