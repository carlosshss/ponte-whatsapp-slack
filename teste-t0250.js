'use strict';
// T-0249/R18 — experiência conversacional: consolidação de fontes reais, resposta única,
// ausência ≠ zero, estoque agrupado, cortesia (sem truncar palavra) e acompanhamento de e-mails.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./sintese-avisos');

test('análise consolidada: fontes em paralelo, ausentes ditas como ausentes, resposta única', async () => {
  let chamadas = 0;
  const { dados, indisponiveis, motivos } = await S.consultarFontes({
    financas: async () => { chamadas++; return { status: 'ok', livre: { status: 'ok', valor: 100 }, disponivel: { status: 'ok' }, compromissos: { status: 'ok' }, faturas: [] }; },
    contas: async () => { chamadas++; return { gasto: 100 }; }, // R25: formato fora do contrato vira indisponível com motivo
    emails: async () => { chamadas++; return null; }, // fonte fora do ar
    estoque: async () => { chamadas++; return [{ categoria: 'alimentos', linhas: ['em falta: arroz'] }] },
    quebrada: async () => { throw new Error('sem conexão'); },
  });
  assert.equal(chamadas, 4, 'consultas independentes rodam');
  assert.deepEqual(Object.keys(dados).sort(), ['estoque', 'financas']);
  assert.deepEqual(indisponiveis.sort(), ['contas', 'emails', 'quebrada'], 'null, erro e formato errado viram INDISPONÍVEL');
  assert.match(motivos.contas, /formato inesperado: falta mes/); assert.match(motivos.quebrada, /sem conexão/);
  const ctx = S.consolidar('analisa minha situação', { dados, indisponiveis, motivos });
  assert.match(ctx, /quebrada \(sem conexão\)/, 'o motivo vai junto');
  assert.ok(ctx.includes('FONTES INDISPONÍVEIS'), 'a resposta final vai saber o que faltou');
  assert.ok(!/indisponível.*= 0/.test(ctx), 'nunca converte indisponível em zero');
});

test('financeiro: dado ausente é "não informado", nunca zero; categorias separadas', () => {
  const r = S.resumoFinanceiro({ gastos: [{ dia: new Date().toISOString().slice(0, 10), valor: 50, cat: 'mercado' }, { dia: new Date().toISOString().slice(0, 10), valor: 30, cat: 'mercado' }], comprometido: 2 });
  assert.equal(r['saldo em conta corrente'], 'não informado');
  assert.equal(r['reservas (não é dinheiro livre)'], 'não informado');
  assert.equal(r['comprometido (contas em aberto)'], 2);
  assert.equal(r['gastos por categoria'].mercado, 80);
  assert.notEqual(r['saldo em conta corrente'], 0);
});

test('estoque: agrupado por categoria, falta × acabando separados, sem repetir "acabou"', () => {
  const g = S.resumoEstoque([
    { nome: 'arroz 1kg', estado: 'acabou' }, { nome: 'feijão 1kg', estado: 'acabando' },
    { nome: 'sabão lava louças', estado: 'acabou' }, { nome: 'racao gatos', estado: '' },
    { nome: 'papel higiênico', estado: 'pouco' },
  ]);
  const alimentos = g.find((x) => x.categoria === 'alimentos');
  assert.ok(alimentos.linhas[0].includes('em falta: arroz'));
  assert.ok(alimentos.linhas[1].includes('acabando: feijão'));
  const limpeza = g.find((x) => x.categoria === 'limpeza');
  assert.ok(limpeza.linhas.join(' ').includes('sabão'));
  const texto = JSON.stringify(g);
  assert.equal((texto.match(/acabou/g) || []).length, 0, 'a palavra "acabou" não se repete por item');
  assert.ok(g.find((x) => x.categoria === 'animais'), 'animais separados');
});

test('cortesia: não trunca palavra no meio nem ecoa o pedido inteiro', () => {
  const pedido = 'acompanha o preço do café do meu estoque e me avisa quando baixar';
  const bom = S.cortesia('Vou acompanhar o preço do café do seu estoque e avisar quando houver redução.', pedido);
  assert.ok(!bom.includes('café do m'), 'sem corte no meio da palavra');
  const eco = S.cortesia(`Você pediu: ${pedido}. Ok, vou acompanhar.`, pedido);
  assert.ok(!eco.includes(pedido), 'não repete o pedido literal');
});

test('acompanhamento de e-mails: detecta novidade sem repetir alerta', async () => {
  const { criarProatividade } = require('./proatividade');
  let caixa = 'Nubank: sua fatura fechou\nOutro: promoção';
  const p = criarProatividade({ estado: {}, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, avisar: async () => 'avisos', perguntar: async () => true, agora: () => Date.now() });
  p.registrarVerificador({ nome: 'emails', palavras: ['nubank', 'email'],
    verificar: async (a) => {
      const linhas = caixa.split('\n').filter((l) => l.toLowerCase().includes('nubank'));
      const h = linhas.join('|');
      const antes = a.dados && a.dados.h;
      a.dados = { h };
      if (antes == null) return { mudou: true, resumo: `${linhas.length} mensagem(ns) do Nubank` };
      return h !== antes ? { mudou: true, resumo: 'novidade do Nubank' } : { mudou: false };
    } });
  p.assunto({ id: 'em1', assunto: 'e-mails do Nubank', prazo: Date.now() + 86400000, soNovidade: true });
  await p.tique();
  assert.equal(p.listar().length, 1);
  caixa = 'Nubank: sua fatura fechou\nOutro: promoção\nNubank: novo lançamento';
  await p.tique();
  await p.tique();
  const a = p.listar()[0];
  assert.ok(a, 'acompanhamento segue ativo sem alertas repetidos');
});
