'use strict';
// T-0232/R6+ — integração do fluxo real: mensagem → roteador do balcão → pedido livre montado como
// no agente (orçamento + cache + ack) → IA falsa. Nada de rede; os módulos reais são os do projeto.
const test = require('node:test');
const assert = require('node:assert/strict');
const { executar } = require('./roteador-avisos');
const { criarOrcamentoIa } = require('./ia-orcamento');

function montarFluxo({ estado = {}, teto = 0 } = {}) {
  const orcamento = criarOrcamentoIa({ tetoPorCanal: teto, estado, salvarEstado() {} });
  const saidas = [], chamadasIa = [], consultas = [];
  let plano = [{ acao: 'consultar', oQue: 'gastos' }];
  // mesmo acoplamento do agente.js: orçamento → cache → ack → IA → cache de novo
  const pedidoLivre = async (texto, responder, canal, enviarArquivo, origemPesquisa, autorizado, referencia, id) => {
    if (!orcamento.podeUsar(canal)) { await responder('⏸️ orçamento de IA esgotado'); return { situacao: 'nao_executado' }; }
    const chave = canal + '|' + String(texto).toLowerCase();
    const usavel = !referencia;
    let acoes = usavel ? orcamento.relembrar(chave) : null;
    const veioDoCache = !!acoes;
    if (!acoes) {
      const ack = setTimeout(() => responder('🔎 Entendi, analisando…'), 5);
      chamadasIa.push(texto);
      acoes = plano;
      clearTimeout(ack);
    }
    orcamento.registrar(canal);
    if (!veioDoCache && usavel) orcamento.lembrar(chave, acoes);
    for (const a of acoes) if (a.acao === 'consultar') consultas.push(a.oQue);
    await responder('resposta para: ' + texto);
    return { situacao: 'encerrado' };
  };
  const depsBase = {
    responderDireto: Object.assign((t) => { saidas.push(t); return Promise.resolve(true); }, { autorizado: () => true, origemPesquisa: 'fluxo', arquivo: null }),
    gravavel: true, temAgente: true, temMenu: false, temEmail: false, claudePrimeiro: true,
    operacoesAtivas: true, log: () => {}, acompanhar: (r) => r, pedidoLivre,
  };
  return { depsBase, saidas, chamadasIa, consultas, setPlano: (p) => { plano = p; } };
}

test('fluxo real: pedido → rota de IA → resposta; pedido igual reaproveita a interpretação', async () => {
  const f = montarFluxo();
  await executar({ type: 'chat', body: 'quanto gastei hoje' }, f.depsBase);
  await executar({ type: 'chat', body: 'quanto gastei hoje' }, f.depsBase);
  assert.equal(f.chamadasIa.length, 1, 'segunda vez não chama a IA de novo');
  assert.deepEqual(f.consultas, ['gastos', 'gastos'], 'a consulta roda de novo, com dado atual');
  assert.ok(f.saidas.some((s) => s.includes('resposta para')), 'resposta chegou');
});

test('fluxo real: citação contamina o cache (vai à IA de novo) e orçamento esgotado avisa', async () => {
  const f = montarFluxo();
  const comRef = { ...f.depsBase, sondas: { referencia: () => ({ texto: 'fatura antiga' }) } };
  await executar({ type: 'chat', body: 'quanto gastei hoje' }, f.depsBase);
  await executar({ type: 'chat', body: 'quanto gastei hoje', hasQuotedMsg: true }, comRef);
  assert.equal(f.chamadasIa.length, 2, 'pedido com referência não serve do cache');

  const g = montarFluxo({ teto: 1 });
  await executar({ type: 'chat', body: 'qualquer pedido' }, g.depsBase);
  await executar({ type: 'chat', body: 'outro pedido' }, g.depsBase);
  assert.ok(g.saidas.includes('⏸️ orçamento de IA esgotado'), 'sem orçamento, avisa e não chama a IA');
  assert.equal(g.chamadasIa.length, 1);
});
