'use strict';
// R25 — correções da auditoria: fonte financeira fora do ar sem quebrar, fuso de São Paulo único e
// nenhum corte que perca informação em silêncio.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const F = require('./financeiro-assistente');
const H = require('./hora-sp');
const S = require('./sintese-avisos');
const P = require('./prioridades');

test('R25 finanças: fonte fora do ar devolve a forma completa e ninguém quebra em s.livre.status', () => {
  const casos = [
    F.situacaoFinanceira({}),
    F.situacaoFinanceira({ contas: { livre() { return null; }, doPainel() { throw new Error('banco caiu'); } } }),
    F.situacaoFinanceira({ contas: { livre() { return null; }, doPainel() { return null; } } }),
  ];
  for (const s of casos) {
    assert.equal(s.status, 'indisponivel');
    assert.equal(s.livre.status, 'indisponivel', 'livre existe e diz que está fora');
    assert.equal(s.disponivel.status, 'indisponivel');
    assert.deepEqual(s.faturas, []);
    assert.match(F.textoCurto(s), /Não consigo dizer quanto sobra agora: /);
    assert.doesNotThrow(() => P.classificar(P.coletar({ financas: s })));
  }
  assert.match(casos[1].motivo, /banco caiu/);
  assert.match(F.textoCurto(undefined), /sem dados do banco/);
  assert.match(F.textoCurto({ status: 'indisponivel', motivo: 'x' }), /Não consigo/, 'objeto antigo (sem livre) também não quebra');
});

test('R25 finanças: o balcão responde "quanto sobra?" com a fonte fora, sem erro', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r25-'));
  const { criarAgente } = require('./agente');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  const ditas = [];
  const ag = criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado: {}, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
    situacaoFinanceira: () => F.situacaoFinanceira({ contas: { livre() { return null; }, doPainel() { throw new Error('Pluggy fora'); } } }),
  });
  try {
    await ag.pedidoLivre('quanto sobra depois das contas?', async (x) => { ditas.push(String(x)); return true; });
    assert.match(ditas.at(-1), /Não consigo dizer quanto sobra agora: .*Pluggy fora/);
  } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R25 fuso: dia, mês e prazos em America/Sao_Paulo', () => {
  // 17/12 01:30 UTC = 16/12 22:30 em São Paulo
  assert.equal(H.dia('2026-12-17T01:30:00Z'), '2026-12-16');
  assert.equal(H.dia('2026-12-20'), '2026-12-20', 'dia puro não é deslocado');
  assert.equal(H.mes(Date.parse('2027-01-01T02:00:00Z')), '2026-12', 'réveillon às 23h ainda é dezembro');
  assert.equal(new Date(H.inicioDoDia('2026-12-16')).toISOString(), '2026-12-16T03:00:00.000Z');
  assert.equal(H.legivel('2026-12-16T11:49:00Z'), '16/12 08:49');
  const agora = Date.parse('2026-12-16T12:00:00Z');
  // compromisso gravado em ISO UTC às 01:00 do dia 17 é no dia 16 às 22h: é HOJE, não amanhã
  const [c] = P.classificar(P.coletar({ agenda: [{ texto: 'reunião', quando: '2026-12-17T01:00:00Z' }] }, agora), agora);
  assert.equal(c.prazo, '2026-12-16'); assert.equal(c.diasAtePrazo, 0);
});

test('R25 fuso: o orçamento de IA vira o dia à meia-noite de São Paulo, não às 21h', () => {
  let t = Date.parse('2026-12-16T23:30:00Z'); // 20:30 em SP
  const o = require('./ia-orcamento').criarOrcamentoIa({ tetoPorCanal: 1, agora: () => t });
  o.registrar('avisos');
  t = Date.parse('2026-12-17T01:00:00Z'); // 22:00 em SP: mesmo dia
  assert.equal(o.podeUsar('avisos'), false, 'antes zerava às 21h');
  t = Date.parse('2026-12-17T03:05:00Z'); // 00:05 em SP
  assert.equal(o.podeUsar('avisos'), true);
});

test('R25 períodos: pedidos complementares mudam a janela no calendário de SP', () => {
  const agora = Date.parse('2026-12-16T11:49:00Z'); // quarta
  const p = (t) => H.periodoDoTexto(t, agora);
  assert.deepEqual([p('e amanhã?').de, p('e amanhã?').ate], ['2026-12-17', '2026-12-17']);
  assert.deepEqual([p('e no próximo mês?').de, p('e no próximo mês?').ate], ['2027-01-01', '2027-01-31']);
  assert.deepEqual([p('e semana que vem?').de, p('e semana que vem?').ate], ['2026-12-21', '2026-12-27']);
  assert.equal(p('mês passado').de, '2026-11-01');
  assert.equal(p('últimos 7 dias').de, '2026-12-09');
  assert.equal(p('sexta-feira').de, '2026-12-18');
  assert.equal(p('e a segunda?'), null, '"a segunda" é ordinal, não segunda-feira');
  assert.equal(p('quanto sobra?'), null);
});

test('R25 sem corte: fonte grande perde itens inteiros com aviso, resposta longa sai inteira', () => {
  const fonte = { contas: Array.from({ length: 600 }, (_, i) => ({ nome: 'conta ' + i, valor: i })), total: 179700 };
  const txt = S.consolidar('analisa', { dados: { contas: fonte }, indisponiveis: [] });
  const json = JSON.parse(txt.split('FONTE CONTAS:\n')[1]);
  assert.equal(json.total, 179700, 'campo depois da lista continua lá (antes o slice cortava)');
  assert.match(String(json.contas.at(-1)), /^\[\+\d+ item\(ns\) desta lista não couberam/);
  const pequeno = { contas: [{ nome: 'luz', valor: 120 }], total: 120 };
  assert.deepEqual(JSON.parse(S.consolidar('x', { dados: { c: pequeno }, indisponiveis: [] }).split('FONTE C:\n')[1]), pequeno, 'fonte que cabe vai inteira');
  const longa = Array.from({ length: 400 }, (_, i) => `Parágrafo ${i}: ` + 'texto '.repeat(10)).join('\n\n');
  const saida = S.cortesia(longa);
  assert.ok(saida.length > 20000 && /Parágrafo 399/.test(saida), 'antes cortava em 12000 e prometia um "continua" que não existia');
});
