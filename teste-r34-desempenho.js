'use strict';
// R34 — modelos, desempenho e resiliência: fallback = duas tentativas e um resultado; consulta
// repetida reaproveita a leitura (mais rápida); "atualiza agora" relê; disjuntor abre após falhas
// seguidas e deixa uma tentativa de prova depois da janela. IA e fontes falsas, sem rede.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { criarOrcamentoIa, provedorDe } = require('./ia-orcamento');
const { criarCacheConsultas } = require('./cache-consultas');

function montar(pasta, { estado = {}, leituras, atraso = 60 } = {}) {
  const { criarAgente } = require('./agente');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  return criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1, modeloEconomico: 'modelo-eco', agenteModeloPedido: 'modelo-avancado', agenteModelo: 'modelo-padrao' },
    estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
    fontes: () => ({
      pendencias: async () => { leituras.n++; await new Promise((r) => setTimeout(r, atraso)); return [{ faixa: 'semana', itens: [{ titulo: 'Conta de luz', porque: 'vence dia 20' }] }]; },
    }),
  });
}

test('R34: fallback aparece como duas tentativas e um só resultado final', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r34-'));
  const { definirRemoto } = require('./rascunho');
  const estado = {}, leituras = { n: 0 }, ditas = [];
  definirRemoto(async ({ entrada, modelo }) => {
    if (/FONTE PENDENCIAS/.test(entrada)) { if (modelo === 'modelo-avancado') throw new Error('HTTP 503 sobrecarga'); return 'Pendência: *Conta de luz*, vence dia 20.'; }
    return 'ok';
  });
  try {
    const a = montar(pasta, { estado, leituras });
    await a.pedidoLivre('quais são minhas pendências?', async (x) => { ditas.push(String(x)); return true; });
    assert.match(ditas.at(-1), /Conta de luz/);
    const ts = estado.iaUso.tentativas.filter((t) => t.rota === 'analisar');
    assert.equal(ts.length, 2, JSON.stringify(ts));
    assert.equal(ts[0].chamada, ts[1].chamada);
    assert.deepEqual(ts.map((t) => [t.modelo, t.ok, t.final, t.fallback, t.nivel]), [['modelo-avancado', false, false, false, 'capaz'], ['modelo-eco', true, true, true, 'rapido']]);
    assert.match(ts[0].motivo, /503/);
    assert.equal(ts[1].tokens, null, 'token não informado é null, não zero');
    assert.equal(ts[1].provedor, 'anthropic');
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R34: consulta repetida reaproveita a leitura e "atualiza agora" relê', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r34-'));
  const { definirRemoto } = require('./rascunho');
  const estado = {}, leituras = { n: 0 }, ditas = [];
  definirRemoto(async ({ entrada }) => (/FONTE PENDENCIAS/.test(entrada) ? 'Pendência: *Conta de luz*.' : 'ok'));
  const diz = async (x) => { ditas.push(String(x)); return true; };
  try {
    const a = montar(pasta, { estado, leituras, atraso: 120 });
    await a.pedidoLivre('quais são minhas pendências?', diz);
    assert.equal(leituras.n, 1);
    await a.pedidoLivre('quais são minhas pendências?', diz);
    assert.equal(leituras.n, 1, 'a segunda pergunta igual não releu a fonte');
    const cs = estado.assistenteConsultas;
    assert.equal(cs.at(-1).doCache, true);
    assert.ok(cs.at(-1).ms < cs.at(-2).ms, `repetida mais rápida (${cs.at(-1).ms} < ${cs.at(-2).ms})`);
    await a.pedidoLivre('atualiza agora as minhas pendências', diz);
    assert.equal(leituras.n, 2, '"atualiza agora" releu');
    assert.notEqual(estado.assistenteConsultas.at(-1).doCache, true);
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R34: cache separa conversa, período e filtro; leitura com falha não é guardada', () => {
  let t = 0; const c = criarCacheConsultas({ ttl: 1000, agora: () => t });
  const ok = { dados: { a: 1 }, estados: { pendencias: { estado: 'ok' } } };
  const k1 = c.chave('avisos:1', ['pendencias'], { periodo: { de: '2026-12-16', ate: '2026-12-16', rotulo: 'hoje' } });
  const k2 = c.chave('avisos:1', ['pendencias'], { periodo: { de: '2026-12-17', ate: '2026-12-17', rotulo: 'amanhã' } });
  const k3 = c.chave('avisos:2', ['pendencias'], { periodo: { de: '2026-12-16', ate: '2026-12-16', rotulo: 'hoje' } });
  assert.ok(c.guardar(k1, ok));
  assert.equal(c.obter(k2), null); assert.equal(c.obter(k3), null);
  assert.equal(c.obter(k1).doCache, true);
  assert.equal(c.guardar(k2, { dados: {}, estados: { pendencias: { estado: 'erro' } } }), false);
  t = 1000; assert.equal(c.obter(k1), null, 'expira');
  c.guardar(k1, ok); c.guardar(k3, ok); assert.equal(c.invalidar('avisos:1'), 1); assert.ok(c.obter(k3));
});

test('R34: disjuntor abre após 3 falhas seguidas e deixa tentar de novo depois da janela', () => {
  let t = 0; const o = criarOrcamentoIa({ agora: () => t, janelaIndisponivel: 1000 });
  const erro = new Error('resposta inválida');
  o.falha('m1', 'analisar', erro); o.falha('m1', 'analisar', erro);
  assert.equal(o.disponivel('m1'), true);
  o.sucesso('m1', 'analisar', 10); // sucesso zera a contagem
  o.falha('m1', 'analisar', erro); o.falha('m1', 'analisar', erro); assert.equal(o.disponivel('m1'), true);
  o.falha('m1', 'analisar', erro); assert.equal(o.disponivel('m1'), false, 'aberto');
  t = 1000; assert.equal(o.disponivel('m1'), true, 'meia-abertura: tenta de novo');
  assert.equal(o.rota('analisar', { avancado: 'm1', economico: 'm2' }).modelos[0], 'm1');
  for (let i = 0; i < 20; i++) o.registrarLatencia('rota:analisar', i * 10);
  const p = o.percentis('rota:analisar'); assert.ok(p.p50 <= p.p95 && p.p95 <= p.p99);
  assert.deepEqual(['claude-sonnet-5-5', 'gpt-5', 'deepseek-chat', 'mimo-v2'].map(provedorDe), ['anthropic', 'openai', 'deepseek', 'mimo']);
});
