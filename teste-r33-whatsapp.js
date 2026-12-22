'use strict';
// R33 — experiência no WhatsApp: aviso único de espera, formatação, voz igual a texto.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarPedidosDiretos, avisoEspera } = require('./pedidos-diretos');
const { renderWhatsapp, cortesia } = require('./sintese-avisos');
const { normalizarTranscricao } = require('./transcricao');
const P = require('./planejador-consultas');

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

test('R33: consulta rápida não gera aviso de espera antes da resposta', async () => {
  const fila = criarPedidosDiretos({ estado: {}, esperaAviso: 40 });
  const envios = []; const t0 = Date.now();
  await fila.adicionar('avisos:ficticio', (enviar) => enviar('Saldo: R$ 10,00'), async (t) => { envios.push([t, Date.now() - t0]); return true; });
  await esperar(80);
  assert.deepEqual(envios.map((e) => e[0]), ['Saldo: R$ 10,00']);
});

test('R33: consulta lenta recebe um só aviso informativo e a resposta chega sozinha', async () => {
  const estado = {};
  const fila = criarPedidosDiretos({ estado, esperaAviso: 20 });
  const envios = [];
  await fila.adicionar('avisos:ficticio', async (enviar) => { await esperar(120); return enviar('Relatório pronto'); },
    async (t) => { envios.push(t); return true; });
  const avisos = envios.filter((t) => t.startsWith('⏳'));
  assert.equal(avisos.length, 1, envios.join(' | '));
  assert.match(avisos[0], /estou cuidando disso e te respondo aqui assim que terminar/i);
  assert.doesNotMatch(avisos[0], /Consulte \*pedido/); // o número é só referência, não tarefa do dono
  assert.equal(envios.at(-1), 'Relatório pronto');
  const [item] = estado.pedidosDiretos.itens;
  assert.ok(item.primeiraRespostaEm >= item.criadoEm, 'latência inicial registrada');
});

test('R33: sem aviso de espera se algo já foi dito ao dono', async () => {
  const fila = criarPedidosDiretos({ estado: {}, esperaAviso: 30 });
  const envios = [];
  await fila.adicionar('avisos:ficticio', async (enviar) => { await enviar('1/2 lendo saldos'); await esperar(90); return enviar('2/2 pronto'); },
    async (t) => { envios.push(t); return true; });
  assert.deepEqual(envios, ['1/2 lendo saldos', '2/2 pronto']);
});

test('R33: aviso de áudio diz que recebeu o áudio', () => {
  assert.match(avisoEspera({ tipo: 'audio', situacao: 'rodando', id: 'W7' }), /^⏳ Recebi seu áudio; estou cuidando disso e te respondo aqui assim que terminar\.$/);
  assert.doesNotMatch(avisoEspera({ tipo: 'pedido', situacao: 'rodando', id: 'W9' }), /W9|\(W/, 'sem código interno para o dono');
  assert.match(avisoEspera({ tipo: 'pedido', situacao: 'fila', id: 'W8' }), /outro pedido na frente/);
});

test('R33: relatório financeiro com tabela quebrada sai sem tabela Markdown', () => {
  const ia = '### Situação financeira\n| Conta | Saldo | Fonte |\n| Nubank | R$ 1.234,56 | Pluggy |\n| Itaú Personnalité | R$ 9.876,00 |\n\n' +
    '| Fatura | Vence |\n|:--|--:|\n| Nubank | 20/12 |\n\n**Saldo livre:** R$ 3.210,00 ✅\n- [Abrir extrato](https://exemplo.invalid/extrato?mes=12&ano=2026)';
  const t = cortesia(ia);
  assert.doesNotMatch(t, /\|/);
  assert.doesNotMatch(t, /\*\*|^#/m);
  assert.match(t, /^\*Situação financeira\*$/m);
  assert.match(t, /• Conta: Itaú Personnalité · Saldo: R\$ 9\.876,00/); // nome inteiro, valor inteiro
  assert.match(t, /• Fatura: Nubank · Vence: 20\/12/);
  assert.match(t, /\*Saldo livre:\* R\$ 3\.210,00 ✅/);
  assert.match(t, /• Abrir extrato: https:\/\/exemplo\.invalid\/extrato\?mes=12&ano=2026/);
});

test('R33: emoji, acentos, riscado e itálico sobrevivem; asterisco solto some', () => {
  const t = renderWhatsapp('Atenção ⚠️: ~~R$ 30,00~~ agora _R$ 21,90_ ** \n* café 500g ção');
  assert.equal(t, 'Atenção ⚠️: ~R$ 30,00~ agora _R$ 21,90_\n• café 500g ção');
});

test('R33: relatório longo não é cortado no meio', () => {
  const linhas = Array.from({ length: 400 }, (_, i) => `• Item ${i + 1}: Café Torrado e Moído Tradicional 500g — R$ ${(20 + i / 100).toFixed(2).replace('.', ',')}`);
  const t = cortesia(linhas.join('\n'));
  assert.ok(t.endsWith(linhas.at(-1)), 'última linha inteira');
  assert.equal(t.split('\n').length, 400);
});

test('R33: transcrição é normalizada e áudio ilegível não inventa pedido', () => {
  assert.equal(normalizarTranscricao('é... quanto eu gastei essa semana?'), 'quanto eu gastei essa semana?');
  assert.equal(normalizarTranscricao('acompanha os imeios do nu bank'), 'acompanha os e-mails do Nubank');
  assert.equal(normalizarTranscricao('isso é caro?'), 'isso é caro?');
  for (const x of ['', '  ', '[Música]', 'Legendas pela comunidade Amara.org', '...', 'hum']) assert.equal(normalizarTranscricao(x), '', x);
});

test('R33: áudio "quanto eu gastei essa semana?" segue a mesma regra de período que o texto', () => {
  const agora = Date.parse('2026-12-16T15:00:00-03:00'); // quarta-feira
  const texto = P.planejarPorRegras('Quanto eu gastei essa semana?', { agora });
  const audio = P.planejarPorRegras(normalizarTranscricao('ééh, quanto quanto eu gastei essa semana'), { agora });
  assert.deepEqual(audio.fontes, texto.fontes);
  assert.deepEqual(audio.periodo, texto.periodo);
  assert.ok(texto.periodo, 'tem período');
  assert.match(JSON.stringify(texto.periodo), /2026-12-14/); // segunda
  assert.match(JSON.stringify(texto.periodo), /2026-12-20/); // domingo
});
