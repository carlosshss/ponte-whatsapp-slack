'use strict';
// T-0245/R14 — central de controle do assistente: payload com estado real (sem conteúdo) e ações
// de acompanhamento; os controles gerais saem de Preços online.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function montar() {
  const estado = { extras: { estoque: {} } };
  const base = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 't0245-'));
  const extras = require('./extras').criarExtras({ base, estado, salvarEstado() {}, log() {} });
  const fakeAvisos = { tipos: () => [{ chave: 'resumos', ligado: true }, { chave: 'banco', ligado: false }], ligado: () => true, comando: async (t) => 'ok: ' + t };
  const { criarProatividade } = require('./proatividade');
  const prog = criarProatividade({ estado: {}, salvarEstado() {}, avisar: async () => {}, perguntar: async () => true });
  prog.assunto({ id: 'ac1', assunto: 'portabilidade', prazo: Date.now() + 86400000, pergunta: 'teve resposta?' });
  const casa = require('./painel-casa').criarPainelCasa({
    estado, salvarEstado() {}, extras, avisosDoBalc: () => fakeAvisos,
    conversaBalcao: () => ({ metadados: () => ({ turnos: 5, longo: 2 }), limpar: () => true }),
    assistenteDoBalc: () => ({ proatividade: prog, consumo: () => ({ chamadasHoje: 3, erros: { sonnet: 1 }, latencia: { n: 4, p50: 200, p95: 900, p99: 1200 } }) }),
  });
  return { casa, estado, base };
}

test('painel: central do assistente mostra estado real e nada de conteúdo de conversa', () => {
  const { casa, base } = montar();
  try {
    const d = casa.dados();
    assert.equal(d.assistente.whatsapp, true);
    assert.equal(d.assistente.conversa.turnos, 5);
    assert.equal(d.assistente.acompanhamentos.length, 1);
    assert.equal(d.assistente.ia.chamadasHoje, 3);
    assert.equal(d.assistente.ia.latencia.p95, 900);
    assert.equal(JSON.stringify(d.assistente).includes('teve resposta'), false, 'objetivo/pergunta do acompanhamento não vaza no resumo');
    assert.equal(d.assistente.acompanhamentos[0].assunto, 'portabilidade', 'mas o nome do assunto aparece');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('painel: encerrar acompanhamento pela central funciona', async () => {
  const { casa, base } = montar();
  try {
    const r = await casa.acao({ acao: 'acompanhamentoEncerrar', id: 'ac1' });
    assert.equal(r.ok, true);
    assert.match(r.texto, /encerrado/);
    assert.equal(casa.dados().assistente.acompanhamentos.length, 0);
    const r2 = await casa.acao({ acao: 'acompanhamentoEncerrar', id: 'nao-existe' });
    assert.equal(r2.ok, false, 'id desconhecido responde honestamente');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('painel: controles gerais não moram mais na seção Preços online', () => {
  const app = require('./painel-web-fonte').lerAppWeb();
  assert.ok(!app.includes("botao('Desligar avisos', { acao: 'avisosDesligar' }), botao('Ligar avisos', { acao: 'avisosLigar' }), botao('Limpar conversa do balcão'"), 'sem controles na Preços online');
  assert.ok(app.includes('function assistenteDaCasa'), 'a central existe');
  const { carregarApp, doTipo, texto } = require('./painel-dom-fixture');
  const painel = carregarApp('#robo/assistente');
  const [, nav, corpo] = painel.ctx.abaRobo({}, ...painel.destinoAtual().slice(1));
  assert.ok(doTipo(nav, 'a').some(a => texto(a) === 'Ajustes' && a.attrs['aria-current'] === 'page'));
  assert.ok(doTipo(corpo, 'h3').some(h => texto(h) === 'Assistente'));
});
