'use strict';
// T-0244/R13 — proatividade v2: gerenciador de acompanhamentos, importância e correção do
// "follow-up marcado como enviado sem ter saído". Só fakes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarProatividade } = require('./proatividade');

const H = 3600000;
// Referência fixa: 2026-12-20 meia-noite BRT (UTC-3) = 2026-12-20 03:00:00 UTC
const BASE_BRT = Date.UTC(2026, 11, 20, 3, 0, 0, 0);
function montar({ hora = 10, cfg = {}, estado = {} } = {}) {
  const enviados = [], perguntas = [];
  let h = hora;
  const agoraMs = () => BASE_BRT + h * H;
  const p = criarProatividade({
    estado, salvarEstado() {}, cfg,
    avisar: async (t) => { enviados.push(t); },
    perguntar: async (t, o) => { perguntas.push([t, o]); return true; },
    agora: agoraMs,
  });
  return { p, enviados, perguntas, agoraMs, setHora: (n) => { h = n; } };
}

test('proatividade: follow-up bloqueado não conta como enviado e sai quando a janela abre', async () => {
  const m = montar({ hora: 3 });
  m.p.assunto({ id: 'fatura', assunto: 'fatura da luz', prazo: 1, pergunta: 'já pagamos?' });
  const a = m.p.achar('fatura');
  a.prazo = m.agoraMs() - 1000;
  await m.p.tique();
  assert.equal(m.enviados.length, 0, 'fora da janela não envia');
  assert.equal(a.perguntadoEm, 0, 'NÃO é marcado como perguntado (bug R13 corrigido)');
  m.setHora(10);
  a.prazo = m.agoraMs() - 1000;
  await m.p.tique();
  assert.equal(m.enviados.length, 1, 'na janela certa ele sai (o adiado também)');
  assert.ok(a.perguntadoEm > 0, 'agora sim, marcado como enviado');
});

test('proatividade: urgente passa por cima; informativo é contido; relevante adia', async () => {
  const m = montar({ hora: 3, cfg: { maxProativosDia: 1 } });
  assert.equal(await m.p.alertar({ categoria: 'urgente', texto: 'caiu o sistema', importancia: 'urgente' }), 'enviado', 'urgente ignora janela');
  assert.equal(await m.p.alertar({ categoria: 'info', texto: 'dica 1', importancia: 'informativo' }), 'fora da janela');
  assert.equal(await m.p.alertar({ categoria: 'resumos', texto: 'um', importancia: 'relevante' }), 'adiado');
  m.setHora(10);
  assert.equal(await m.p.alertar({ categoria: 'resumos', texto: 'dois', importancia: 'relevante' }), 'enviado');
  assert.equal(await m.p.alertar({ categoria: 'resumos', texto: 'tres', importancia: 'relevante' }), 'adiado', 'no teto, o relevante adia');
  await m.p.tique();
  assert.ok(m.enviados.length >= 2, 'o adiado não some: quando o teto deixa, sai (hoje o teto segura)');
});

test('proatividade: gerenciador de acompanhamentos — ciclo de vida e "só novidade"', async () => {
  const m = montar({});
  m.p.assunto({ id: 'port', assunto: 'portabilidade', objetivo: 'saber a resposta', prazo: 1, pergunta: 'teve resposta?', soNovidade: true, frequenciaH: 6 });
  const a = m.p.achar('port');
  a.prazo = m.agoraMs() - 1000;
  await m.p.tique();
  assert.equal(m.enviados.length, 0, 'sem novidade não avisa');
  m.p.registrarMudanca('port');
  await m.p.tique();
  assert.equal(m.enviados.length, 1, 'com novidade avisa');
  await m.p.tique();
  assert.equal(m.enviados.length, 1, 'frequência de 6 h segura');
  assert.ok(m.p.listar().some((x) => x.id === 'port'));
  assert.ok(m.p.pausar('port'));
  assert.ok(m.p.retomar('port'));
  assert.ok(m.p.encerrar('port'));
  assert.equal(m.p.listar().some((x) => x.id === 'port'), false);
});
