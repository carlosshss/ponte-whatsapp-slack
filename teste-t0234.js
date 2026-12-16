'use strict';
// T-0232/R3 — Memória e continuidade da conversa do balcão. Só fakes: armazenamento em memória,
// relógio injetado. Cobrem round-trip do "reinício", TTL, janela, limpeza e o não-vazar-segredo.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarConversaAvisos } = require('./conversa-avisos');

const DIA = 24 * 3600000;
const armazenamentoFake = () => {
  let salvo = null;
  return { gravar: (d) => { salvo = JSON.parse(JSON.stringify(d)); }, ler: () => (salvo ? JSON.parse(JSON.stringify(salvo)) : null), limpar: () => { salvo = null; } };
};

test('conversa do balcão: turnos sobrevivem ao reinício (round-trip pelo armazenamento)', () => {
  let t = Date.now();
  const arq = armazenamentoFake();
  const a = criarConversaAvisos({ armazenamento: arq, agora: () => t });
  const c1 = a.para('avisos:5548');
  c1.registrar('dono', 'a fatura da luz vence dia 10');
  c1.registrar('ponte', 'Anotado: fatura da luz vence dia 10.');
  const b = criarConversaAvisos({ armazenamento: arq, agora: () => t }); // "reinício"
  const c2 = b.para('avisos:5548');
  assert.equal(c2.resumo(), 'dono: a fatura da luz vence dia 10\nponte: Anotado: fatura da luz vence dia 10.');
  assert.equal(c2.metadados().turnos, 2);
});

test('conversa do balcão: TTL de 7 dias e janela de 40 turnos por conversa', () => {
  let t = Date.now();
  const arq = armazenamentoFake();
  const a = criarConversaAvisos({ armazenamento: arq, agora: () => t });
  const c = a.para('canal');
  c.registrar('dono', 'turno antigo');
  t += 8 * DIA;
  c.registrar('dono', 'turno novo');
  assert.equal(c.resumo().includes('turno antigo'), false, 'TTL de 7 dias derruba o turno velho');
  for (let i = 0; i < 50; i++) c.registrar('dono', 'turno ' + i);
  assert.equal(c.metadados().turnos, 40, 'janela de 40 turnos');
  assert.match(c.resumo(), /turno 49/);
  assert.doesNotMatch(c.resumo(), /turno 8\n/);
});

test('conversa do balcão: limpar apaga de verdade (também no armazenamento)', () => {
  const arq = armazenamentoFake();
  const a = criarConversaAvisos({ armazenamento: arq });
  const c = a.para('canal');
  c.registrar('dono', 'combinamos do corte de cabelo');
  assert.equal(c.metadados().turnos, 1);
  c.limpar();
  assert.equal(c.metadados().turnos, 0);
  const b = criarConversaAvisos({ armazenamento: arq }); // "reinício": não pode voltar
  assert.equal(b.para('canal').metadados().turnos, 0);
});

test('conversa do balcão: não vaza segredo — texto sensível não é guardado nem encontrado', () => {
  const arq = armazenamentoFake();
  const a = criarConversaAvisos({ armazenamento: arq });
  const c = a.para('canal');
  c.registrar('dono', 'minha senha do banco é 12345678');
  c.registrar('ponte', 'guardado o token abc123secret');
  assert.equal(c.metadados().turnos, 0, 'nada sensível entra no rolante');
  assert.deepEqual(c.sobre('senha'), []);
  assert.equal(JSON.stringify(arq.ler() || {}), '{}', 'nem no arquivo cifrado');
});

test('conversa do balcão: busca por assunto acha o rolante e cai no histórico quando falta', () => {
  const arq = armazenamentoFake();
  // os tokens chegam normalizados (sem acento) — assim é a busca em disco também
  const historico = (alvos) => (alvos.includes('orcamento') ? [{ em: 1, quem: 'dono', texto: 'o orçamento da Nio era 300' }] : []);
  const a = criarConversaAvisos({ armazenamento: arq, historico });
  const c = a.para('canal');
  c.registrar('dono', 'a fatura da luz vence dia 10');
  const achaRolante = c.sobre('aquela fatura');
  assert.equal(achaRolante.length, 1);
  assert.equal(achaRolante[0].fonte, 'conversa');
  assert.match(achaRolante[0].texto, /fatura da luz/);
  const achaHistorico = c.sobre('orçamento da Nio');
  assert.equal(achaHistorico.length, 1);
  assert.equal(achaHistorico[0].fonte, 'historico');
  assert.deepEqual(c.sobre('assunto inexistente xyz'), []);
});

test('conversa do balcão: busca no histórico em disco acha por assunto e não devolve sensível', () => {
  const fs2 = require('node:fs'), path2 = require('node:path'), os2 = require('node:os');
  const base = fs2.mkdtempSync(path2.join(os2.tmpdir(), 't0234-h-'));
  try {
    fs2.mkdirSync(path2.join(base, 'historico'));
    fs2.writeFileSync(path2.join(base, 'historico', '2026-12.jsonl'), [
      JSON.stringify({ t: 1, c: 'loja', de: 'loja', x: 'o orçamento do conserto ficou 300' }),
      JSON.stringify({ t: 2, c: 'banco', de: 'banco', x: 'sua senha é 12345678' }),
      JSON.stringify({ t: 3, c: 'loja', de: 'dono', x: 'ok, aprovo o orçamento' }),
    ].join('\n'));
    const { buscaHistorico } = require('./conversa-avisos');
    const achados = buscaHistorico(base)(['orcamento']);
    assert.equal(achados.length, 2);
    assert.match(achados[0].texto, /aprovo/); // o mais recente primeiro
    assert.deepEqual(buscaHistorico(base)(['senha']), [], 'sensível não volta');
  } finally { fs2.rmSync(base, { recursive: true, force: true }); }
});

test('conversa do balcão: painel recebe só metadados e o botão de limpar apaga tudo', () => {
  const arq = armazenamentoFake();
  const a = criarConversaAvisos({ armazenamento: arq });
  a.para('canal').registrar('dono', 'combinamos do corte de cabelo');
  const cb = { metadados: () => a.resumoGeral(), limpar: () => a.limparTudo() };
  const fs2 = require('node:fs'), path2 = require('node:path'), os2 = require('node:os');
  const base = fs2.mkdtempSync(path2.join(os2.tmpdir(), 't0234-'));
  try {
    const estado = { extras: { estoque: {} } };
    const extras = require('./extras').criarExtras({ base, estado, salvarEstado() {}, log() {} });
    const casa = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras, conversaBalcao: () => cb });
    const d = casa.dados();
    assert.equal(d.conversaBalcao.turnos, 1);
    assert.equal(JSON.stringify(d.conversaBalcao).includes('corte'), false, 'conteúdo nunca vai ao painel');
    const r = casa.acao({ acao: 'limparConversaBalcao' });
    assert.equal(r.ok, true);
    assert.equal(cb.metadados().turnos, 0, 'limpou de verdade');
  } finally { fs2.rmSync(base, { recursive: true, force: true }); }
});

test('conversa do balcão: máx. 4 conversas abertas — a mais antiga sai', () => {
  const arq = armazenamentoFake();
  let t = Date.now();
  const a = criarConversaAvisos({ armazenamento: arq, agora: () => t });
  for (let i = 0; i < 5; i++) { a.para('canal' + i).registrar('dono', 'turno do canal ' + i); t += 1000; }
  const b = criarConversaAvisos({ armazenamento: arq, agora: () => t });
  assert.equal(b.para('canal0').metadados().turnos, 0, 'o mais antigo foi embora');
  assert.equal(b.para('canal4').metadados().turnos, 1);
});
