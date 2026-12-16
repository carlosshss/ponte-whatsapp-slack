'use strict';
// R35 — confiabilidade: pedido travado passa do prazo com erro rastreável e a fila segue; reinício no
// meio mantém o estado e não executa a mesma mensagem duas vezes; estado explícito e diagnóstico
// por ID. Transporte simulado, sem envio real.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarPedidosDiretos, estadoExplicito, diagnostico } = require('./pedidos-diretos');

test('R35: pedido que passa do prazo vira erro rastreável e os outros continuam', async () => {
  const estado = {};
  const fila = criarPedidosDiretos({ estado, esperaAviso: 60000, prazoPedido: 80 });
  const envios = [];
  const diz = async (t) => { envios.push(t); return true; };
  let tardio;
  const p1 = fila.adicionar('avisos:a', async (enviar, tarefa) => { tarefa.registrar('interpretacao'); tardio = enviar; return new Promise(() => {}); }, diz, { mensagemId: 'm1' });
  const p2 = fila.adicionar('avisos:a', (enviar) => enviar('Saldo: R$ 10,00'), diz, { mensagemId: 'm2' });
  await p1; await p2;
  assert.match(envios[0], /^⚠️ O pedido \*W1\* passou do tempo.*tempo esgotado após .*última etapa: interpretacao.*Nada foi feito.*pedido W1/);
  assert.equal(envios[1], 'Saldo: R$ 10,00', 'o segundo pedido não ficou preso atrás do travado');
  const [i1, i2] = estado.pedidosDiretos.itens;
  assert.equal(i1.situacao, 'falhou');
  assert.deepEqual(estadoExplicito(i1), { estado: 'falhou', entrega: 'entregue' });
  assert.deepEqual(estadoExplicito(i2), { estado: 'concluido', entrega: 'entregue' });
  assert.equal(await tardio('resposta atrasada'), false, 'resposta depois do prazo é descartada');
  assert.equal(envios.length, 2);
  assert.ok(i1.eventos.some((e) => e.etapa === 'entrega_tardia_descartada'));
  const st = fila.comando('pedido W1', 'avisos:a');
  assert.match(st, /W1/); assert.match(st, /Motivo: tempo esgotado/); assert.match(st, /entrega: entregue/);
});

test('R35: reinício no meio mantém o estado e não repete a mesma mensagem', async () => {
  const estado = {};
  const fila = criarPedidosDiretos({ estado, esperaAviso: 60000, prazoPedido: () => Infinity });
  let execucoes = 0;
  fila.adicionar('avisos:a', async (enviar, tarefa) => { execucoes++; tarefa.iniciarAcao(); return new Promise(() => {}); }, async () => true, { mensagemId: 'msg-1' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(estado.pedidosDiretos.itens[0].situacao, 'rodando');
  const gravado = JSON.parse(JSON.stringify(estado)); // o que estava no disco quando o processo caiu
  const depois = criarPedidosDiretos({ estado: gravado, esperaAviso: 60000 });
  const item = gravado.pedidosDiretos.itens[0];
  assert.equal(item.situacao, 'interrompido', 'ação já começada não é refeita sozinha');
  assert.equal(estadoExplicito(item).estado, 'interrompido');
  const r = await depois.adicionar('avisos:a', async () => { execucoes++; }, async () => true, { mensagemId: 'msg-1' });
  assert.equal(r, null, 'a mesma mensagem reentregue pelo WhatsApp não roda de novo');
  assert.equal(execucoes, 1);
  assert.match(depois.comando('pedido W1', 'avisos:a'), /interrompido; confira antes de repetir/);
});

test('R35: diagnóstico por ID traz estados, tempos e etapas sem conteúdo', async () => {
  const estado = {};
  const fila = criarPedidosDiretos({ estado, esperaAviso: 60000 });
  await fila.adicionar('avisos:a', async (enviar, tarefa) => { tarefa.registrar('fontes'); await new Promise((r) => setTimeout(r, 20)); return enviar('pronto'); }, async () => true);
  const g = diagnostico(estado.pedidosDiretos.itens[0]);
  assert.equal(g.id, 'W1'); assert.equal(g.estado, 'concluido'); assert.equal(g.entrega, 'entregue');
  assert.ok(g.primeiraRespostaMs >= 15 && g.totalMs >= g.primeiraRespostaMs, JSON.stringify(g));
  assert.deepEqual(g.etapas.map((e) => e.etapa), ['fila', 'rodando', 'fontes', 'encerrado']);
  assert.doesNotMatch(JSON.stringify(g), /pronto/);
  assert.deepEqual(estadoExplicito({ situacao: 'fila' }), { estado: 'recebido', entrega: 'pendente' });
  assert.deepEqual(estadoExplicito({ situacao: 'rodando', eventos: [{ etapa: 'rodando' }] }).estado, 'planejado');
  assert.deepEqual(estadoExplicito({ situacao: 'encerrado', respostasSemConfirmacao: 1 }), { estado: 'concluido', entrega: 'falhou' });
});
