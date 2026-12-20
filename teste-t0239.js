'use strict';
// T-0232/R7 — proatividade com freio: janela do dono, teto diário, dedupe, descarte, follow-up
// sem repetir pergunta e sugestão sem repetição. Só fakes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarProatividade } = require('./proatividade');

const H = 3600000;
// Referência fixa: 2026-12-20 meia-noite BRT (UTC-3) = 2026-12-20 03:00:00 UTC
const BASE_BRT = Date.UTC(2026, 11, 20, 3, 0, 0, 0);
function montar({ hora = 10, cfg = {}, } = {}) {
  const enviados = [], perguntas = [];
  const agoraMs = BASE_BRT + hora * H;
  const p = criarProatividade({
    estado: {}, salvarEstado() {}, cfg,
    avisar: async (t) => { enviados.push(t); },
    perguntar: async (t, o) => { perguntas.push([t, o]); return true; },
    agora: () => agoraMs,
  });
  return { p, enviados, perguntas, agoraMs };
}

test('proatividade: janela do dono, teto diário e dedupe de assunto', async () => {
  const fora = montar({ hora: 3 });
  assert.equal(await fora.p.alertar({ categoria: 'resumos', texto: 'nada' }), 'adiado', 'relevante fora da janela adia, nunca some');
  assert.deepEqual(fora.enviados, []);

  const m = montar({ hora: 10, cfg: { maxProativosDia: 2 } });
  assert.equal(await m.p.alertar({ categoria: 'resumos', texto: 'um' }), 'enviado');
  assert.equal(await m.p.alertar({ categoria: 'resumos', texto: 'um' }), 'duplicado', 'mesmo assunto não repete');
  assert.equal(await m.p.alertar({ categoria: 'resumos', texto: 'dois' }), 'enviado');
  assert.equal(await m.p.alertar({ categoria: 'resumos', texto: 'tres' }), 'adiado', 'teto bloqueia e adia o relevante');
  assert.equal(await m.p.alertar({ categoria: 'outra', texto: 'tres' }), 'enviado', 'o teto é por categoria');
  assert.equal(m.enviados.length, 3);
});

test('proatividade: toda alerta traz descarte e o descarte desliga a categoria', async () => {
  const m = montar({});
  await m.p.alertar({ categoria: 'alertas', texto: 'algo aconteceu' });
  assert.equal(m.perguntas.length, 1, 'enquete de descarte');
  assert.ok(m.perguntas[0][1].some((o) => o.includes('desligar')), 'opção de parar vira comando');
  m.p.desligar('alertas');
  assert.equal(await m.p.alertar({ categoria: 'alertas', texto: 'de novo' }), 'descartado');
});

test('proatividade: follow-up não repete a mesma pergunta; sugestão igual não volta', async () => {
  const m = montar({});
  m.p.assunto({ id: 'fatura', assunto: 'fatura da luz', prazo: m.agoraMs - 1000, pergunta: 'já pagamos a fatura?' });
  await m.p.tique();
  assert.equal(m.enviados.length, 1);
  assert.match(m.enviados[0], /fatura da luz/);
  await m.p.tique();
  assert.equal(m.enviados.length, 1, 'não repete a mesma pergunta');

  assert.ok(await m.p.sugerir('orcamento-luz', 'sugiro renegociar a conta de luz'));
  assert.equal(await m.p.sugerir('orcamento-luz', 'sugiro renegociar a conta de luz'), false, 'sugestão repetida não volta');
});
