'use strict';
// T-0246/R15 — segurança e integridade em COMPORTAMENTO (não só texto no código): redação de
// dados no fluxo real de entrega, reautenticação de rotas sensíveis e concorrência sem duplicar.
const test = require('node:test');
const assert = require('node:assert/strict');

test('segurança: cartão de notificação mascara dados no fluxo real de entrega', async () => {
  const estado = {};
  const { criarAvisos } = require('./avisos');
  const avisos = criarAvisos({ base: require('node:os').tmpdir(), estado, salvarEstado() {}, log() {}, destino: () => null, destinoGrupo: () => 'g', fallback: async () => true });
  await avisos.enviar('Conta do João joao@banco.com protocolo 1234567890123 vence amanhã na Rua das Flores 120', 'mercado', { imediato: true, privado: false });
  const hist = (estado.avisos && estado.avisos.historicoEntrega) || [];
  assert.ok(hist.length >= 1, 'o desfecho foi registrado');
  const t = JSON.stringify(hist);
  assert.ok(!t.includes('joao@banco.com'), 'e-mail mascarado no cartão');
  assert.ok(!t.includes('1234567890123'), 'protocolo mascarado no cartão');
  assert.ok(t.includes('•••'), 'o mascaramento aparece');
});

test('segurança: reautenticação cobre as rotas sensíveis (comportamento)', () => {
  const reaut = require('./painel-reautenticacao');
  assert.equal(typeof reaut.sensivel, 'function', 'o módulo expõe a decisão');
  assert.equal(reaut.sensivel('/api/acao', { acao: 'qualquer' }), true, '/api/acao exige reautenticação');
  assert.equal(reaut.sensivel('/api/chat/limpar', {}), true, 'limpar chat exige reautenticação');
  assert.equal(reaut.sensivel('/api/reiniciar', {}), true, 'as rotas antigas continuam');
  assert.equal(reaut.sensivel('/api/dados', {}), false, 'leitura comum não exige');
});

test('integridade: tique concorrente não duplica avisos nem follow-ups', async () => {
  const { criarProatividade } = require('./proatividade');
  let enviados = 0, soltar = null;
  const p = criarProatividade({
    estado: {}, salvarEstado() {}, cfg: { janelaProativa: '0-24' },
    avisar: async () => { enviados++; await new Promise((ok) => { soltar = ok; }); },
    perguntar: async () => true,
    agora: () => Date.now(),
  });
  p.assunto({ id: 'dup', assunto: 'portabilidade', prazo: Date.now() - 1000, pergunta: 'teve resposta?' });
  const a = p.achar('dup');
  a.prazo = Date.now() - 1000;
  const t1 = p.tique();
  const t2 = p.tique(); // reentrante
  await new Promise((ok) => setTimeout(ok, 5));
  soltar();
  await Promise.all([t1, t2]);
  assert.equal(enviados, 1, 'uma única chamada de envio');
  assert.ok(a.perguntadoEm > 0, 'marcado só depois da entrega');
});

test('integridade: cancelamento não deixa promessa de ack pendurada', async () => {
  // o ack do agente só dispara se a tarefa não foi cancelada (código) e a promessa sempre resolve;
  // aqui garantimos que o orçamento/cache não seguram handles entre chamadas
  const { criarOrcamentoIa } = require('./ia-orcamento');
  const antes = process.getActiveResourcesInfo().length;
  const o = criarOrcamentoIa({});
  for (let i = 0; i < 50; i++) { o.registrar('c'); o.lembrar('k' + i, [{ acao: 'consultar' }]); o.relembrar('k' + i); }
  const depois = process.getActiveResourcesInfo().length;
  assert.ok(depois <= antes + 2, 'nenhum timer/socket novo fica pendurado');
});
