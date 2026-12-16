'use strict';
// T-0232/R8 — painel: controle do assistente (ligar/desligar avisos, preferências, limpar conversa)
// pelos MESMOS comandos do WhatsApp, sem duplicar comportamento e sem expor conteúdo de conversa.
const test = require('node:test');
const assert = require('node:assert/strict');

test('painel: ações do assistente delegam aos comandos do balcão', async () => {
  const comandos = [];
  const fakeAvisos = {
    tipos: () => [{ chave: 'resumos', ligado: true }],
    ligado: () => true,
    comando: async (t) => { comandos.push(t); return 'ok: ' + t; },
  };
  const estado = { extras: { estoque: {} } };
  const base = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 't0240-'));
  try {
    const extras = require('./extras').criarExtras({ base, estado, salvarEstado() {}, log() {} });
    const casa = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras, avisosDoBalc: () => fakeAvisos, conversaBalcao: () => ({ metadados: () => ({ turnos: 3 }), limpar: () => true }) });
    const r1 = await casa.acao({ acao: 'avisosDesligar' });
    assert.equal(r1.ok, true);
    const r2 = await casa.acao({ acao: 'avisosLigar' });
    assert.equal(r2.ok, true);
    await casa.acao({ acao: 'avisoSilencio', tipo: 'mercado', valor: '22-7' });
    await casa.acao({ acao: 'avisoLimite', tipo: 'resumos', valor: '5' });
    assert.deepEqual(comandos, ['avisos desligar', 'avisos ligar', 'aviso silencio mercado 22-7', 'aviso limite resumos 5']);
  } finally { require('node:fs').rmSync(base, { recursive: true, force: true }); }
});

test('painel: payload cobre o estado do assistente sem conteúdo de conversa', () => {
  const estado = { extras: { estoque: {} } };
  const base = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 't0240-'));
  try {
    const extras = require('./extras').criarExtras({ base, estado, salvarEstado() {}, log() {} });
    const fakeAvisos = { tipos: () => [{ chave: 'resumos', ligado: true }, { chave: 'banco', ligado: false }], ligado: () => true, comando: async () => '' };
    const casa = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras, avisosDoBalc: () => fakeAvisos, conversaBalcao: () => ({ metadados: () => ({ turnos: 3, conversas: 1 }), limpar: () => true }) });
    const d = casa.dados();
    assert.equal(d.avisosBalcao.ligado, true);
    assert.equal(d.avisosBalcao.tipos.length, 2);
    assert.equal(d.conversaBalcao.turnos, 3);
    assert.equal(JSON.stringify(d).includes('conteudo'), false);
  } finally { require('node:fs').rmSync(base, { recursive: true, force: true }); }
});
