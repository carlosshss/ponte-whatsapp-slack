'use strict';
// T-0232/R4 — Motor de notificações: agrupamento por assunto, ordem de prioridade, digest do
// silêncio e preferências por tipo (janela de silêncio e teto diário). Só fakes.
const test = require('node:test');
const assert = require('node:assert/strict');

test('avisos: ordem de entrega explícita — prazos/remédio primeiro, resumos por último', () => {
  const { ordemDeEntrega } = require('./avisos').criarAvisos({
    base: require('node:os').tmpdir(), estado: {}, salvarEstado() {}, log() {}, destino: () => null, fallback: async () => true,
  });
  const ordem = ['resumos', 'mercado', 'emails', 'banco', 'prazos'].sort((a, b) => ordemDeEntrega([a]) - ordemDeEntrega([b]));
  assert.deepEqual(ordem, ['prazos', 'banco', 'emails', 'mercado', 'resumos']);
  assert.ok(ordemDeEntrega(['prazos', 'resumos']) < ordemDeEntrega(['agenda']));
});

test('avisos: agrupamento por assunto — primeira novidade sai, as seguintes da janela vão juntas', async () => {
  const entregues = [];
  const estado = {};
  const { criarAvisos } = require('./avisos');
  const avisos = criarAvisos({
    base: require('node:os').tmpdir(), estado, salvarEstado() {}, log() {},
    destino: () => null, destinoGrupo: () => 'grupo-meu', fallback: async (t) => { entregues.push(t); return true; },
  });
  const p1 = avisos.enviar('primeira novidade do mercado', 'mercado');
  avisos.fecharLotes();
  await p1;
  assert.deepEqual(entregues, ['primeira novidade do mercado'], 'a primeira segue o caminho normal');
  const p2 = avisos.enviar('segunda novidade do mercado', 'mercado');
  const p3 = avisos.enviar('segunda novidade do mercado', 'mercado'); // repetida: não duplica
  const p4 = avisos.enviar('terceira novidade do mercado', 'mercado');
  assert.equal(entregues.length, 1, 'as seguintes ficam acumuladas');
  avisos.fecharAssuntos();
  await Promise.all([p2, p3, p4]);
  assert.equal(entregues.length, 2, 'as seguintes saem em UMA mensagem');
  assert.match(entregues[1], /segunda novidade do mercado/);
  assert.match(entregues[1], /terceira novidade do mercado/);
  assert.doesNotMatch(entregues[1], /segunda novidade do mercado\nsegunda/, 'sem texto repetido');
});

test('avisos: teto diário por assunto — o que passar do limite fica de fora, registrado', async () => {
  // sem ativo:true: criarAvisos com ativo dispara a conexão do número de avisos (rede!)
  const estado = { avisos: { limiteDiarioPorTipo: { mercado: 1 } } };
  const entregues = [];
  const { criarAvisos } = require('./avisos');
  const avisos = criarAvisos({
    base: require('node:os').tmpdir(), estado, salvarEstado() {}, log() {},
    destino: () => null, destinoGrupo: () => 'g', fallback: async (t) => { entregues.push(t); return true; },
  });
  const r1 = await avisos.enviar('oferta 1', 'mercado', { imediato: true });
  const r2 = await avisos.enviar('oferta 2', 'mercado', { imediato: true });
  assert.equal(r1, 'grupo');
  assert.equal(r2, 'mudo', 'o excedente não sai');
  assert.deepEqual(entregues, ['oferta 1']);
});

test('avisos: janela de silêncio por assunto — o tipo adiável nesse horário espera', async () => {
  const estado = { avisos: { silencioPorTipo: { mercado: '0-24' } } };
  const { criarAvisos } = require('./avisos');
  const avisos = criarAvisos({
    base: require('node:os').tmpdir(), estado, salvarEstado() {}, log() {},
    destino: () => null, destinoGrupo: () => 'g', fallback: async () => true,
  });
  const r = await avisos.enviar('oferta do dia', 'mercado', { imediato: true });
  assert.equal(r, 'em espera', 'vai para a fila do silêncio, sem mudar de destino');
});

test('avisos-adiados: digest do silêncio — vários itens viram UMA mensagem, 0 perda', async () => {
  const { criarAvisosAdiados } = require('./avisos-adiados');
  const lotes = [], entregas = [], registros = [];
  const fila = criarAvisosAdiados({
    estado: {}, salvarEstado: () => true, log: () => {}, silencio: () => false,
    origem: () => ({ numero: '55@c.us', grupo: 'g' }),
    decidir: () => 'liberar',
    entregar: async (p) => { entregas.push(p.texto); },
    entregarLote: async (ps) => { lotes.push(ps.map((p) => p.texto)); },
    registrar: (s, p) => registros.push([s, p.texto]),
    ordem: (p) => ({ prazos: 0, banco: 2, resumos: 8 }[p.tipo] ?? 9),
  });
  const destino = { numero: '55@c.us', grupo: 'g' };
  for (let i = 1; i <= 12; i++) fila.adiar('evento ' + i, 'resumos', 1, destino);
  fila.adiar('conta vence amanhã', 'banco', 1, destino);
  fila.adiar('pagar a luz', 'prazos', 1, destino);
  await fila.processar();
  assert.equal(lotes.length, 1, 'UM digest');
  assert.equal(lotes[0].length, 14, '0 perda: todos os 14 itens entraram');
  assert.equal(lotes[0][0], 'pagar a luz', 'prioridade primeiro');
  assert.equal(lotes[0][1], 'conta vence amanhã');
  assert.deepEqual(entregas, []);
  assert.deepEqual(registros, [], 'sucesso não registra por item (o envio registra o conjunto)');
  assert.equal(fila.total(), 0);
});

test('avisos-adiados: um item só segue envio normal; destinos diferentes saem em mensagens separadas', async () => {
  const { criarAvisosAdiados } = require('./avisos-adiados');
  const lotes = [], entregas = [];
  const fila = criarAvisosAdiados({
    estado: {}, salvarEstado: () => true, log: () => {}, silencio: () => false,
    origem: () => ({ numero: '55@c.us', grupo: 'g' }),
    decidir: () => 'liberar',
    entregar: async (p) => { entregas.push(p.texto); },
    entregarLote: async (ps) => { lotes.push(ps.map((p) => p.texto)); },
    registrar: () => {},
  });
  fila.adiar('sozinho', 'mercado', 1, { numero: '55@c.us', grupo: 'g' });
  fila.adiar('do grupo', 'grupos', 1, { numero: null, grupo: 'outro-grupo' });
  fila.adiar('tambem do grupo', 'grupos', 1, { numero: null, grupo: 'outro-grupo' });
  await fila.processar(); // primeiro destino (o mais antigo)
  await fila.processar(); // segundo destino
  assert.deepEqual(entregas, ['sozinho'], 'um item só não vira digest');
  assert.deepEqual(lotes, [['do grupo', 'tambem do grupo']], 'cada destino tem o seu digest');
  assert.equal(fila.total(), 0);
});
