'use strict';
// f05 etapa 6: reprocessar-orcamento. Fixture anonimizada em pasta temporária, relógio fixo.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { executar, caminhoPadrao } = require('./reprocessar-orcamento');
const O = require('./orcamento');

const AGORA = Date.parse('2026-12-21T15:00:00Z');
const DIA = 86400000;
const fixture = () => ({
  extras: {
    gastos: [
      { id: 'g1', dia: '2026-12-03', valor: 100, cat: 'mercado', estab: 'Mercado Alfa' },
      { id: 'g2', dia: '2026-12-05', valor: 40.5, cat: 'outros', estab: 'LOJA BETA 01/03', banco: true },
      { id: 'g3', dia: '2026-12-06', valor: 25, cat: 'outros', estab: 'Loja Gama', banco: true },
      { id: 'g4', dia: '2026-12-08', valor: 60, cat: 'outros', estab: 'Loja Delta', banco: true },
      { id: 'g5', dia: '2026-12-09', valor: 15, cat: 'lazer', estab: 'Cinema Épsilon', confirmado: true, explicado: 'ingresso' },
      { id: 'g6', dia: '2026-11-20', valor: 30, cat: 'outros', estab: 'Loja Beta', banco: true, domestica: false },
    ],
    escopoCasa: {
      'LOJA  BETA': { casa: true, em: AGORA - 5 * DIA, origem: 'dono' },
      'loja beta': { casa: false, em: AGORA - 20 * DIA, origem: 'dono' },
      'Loja Gama': { casa: false, em: AGORA - 2 * DIA, origem: 'dono' },
      'loja zeta': { casa: 'talvez', em: AGORA },
    },
    escopoPerguntas: {
      'loja gama': { estab: 'Loja Gama', opcoes: ['a', 'b'], em: AGORA - DIA },
      'loja antiga': { estab: 'Loja Antiga', opcoes: ['a', 'b'], em: AGORA - 40 * DIA },
      'loja delta': { estab: 'Loja Delta', opcoes: ['a', 'b'], em: AGORA - DIA },
    },
  },
});
function montar(est = fixture()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rep-orc-'));
  const f = path.join(dir, 'estado.json');
  fs.writeFileSync(f, JSON.stringify(est));
  return { dir, f };
}
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const mudo = () => {};
const relogio = (t) => t.mock.timers.enable({ apis: ['Date'], now: AGORA });

test('--simular não altera o arquivo, não cria backup e mostra os números', (t) => {
  relogio(t);
  const { dir, f } = montar();
  const h = hash(f), saidas = [];
  const r = executar(f, { simular: true, agora: Date.now(), log: (x) => saidas.push(x) });
  assert.equal(hash(f), h);
  assert.deepEqual(fs.readdirSync(dir), ['estado.json']);
  assert.equal(r.gravou, false);
  const txt = saidas.join('\n');
  assert.match(txt, /simulação/);
  assert.match(txt, /2026-12: sem regra: identificado 100,00, a classificar 125,50/);
  assert.match(txt, /depois: identificado 140,50, a classificar 60,00 \(1\), fora por regra 25,00 \(1\)/);
  assert.match(txt, /A gravar: 2 chave\(s\) normalizada\(s\), 1 duplicada\(s\) juntada\(s\), 1 regra\(s\) inválida\(s\) removida\(s\), 2 pergunta\(s\) removida\(s\)/);
  assert.ok(r.mudou);
});

test('gravar faz backup datado e normaliza e junta as chaves (vale a mais recente)', (t) => {
  relogio(t);
  const { f } = montar();
  const original = JSON.parse(fs.readFileSync(f, 'utf8'));
  const r = executar(f, { agora: Date.now(), log: mudo });
  assert.equal(r.gravou, true);
  assert.match(path.basename(r.backup), /^estado\.json\.bak-\d{8}-\d{6}$/);
  assert.deepEqual(JSON.parse(fs.readFileSync(r.backup, 'utf8')), original);
  const novo = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.deepEqual(Object.keys(novo.extras.escopoCasa), ['loja beta', 'loja gama']);
  assert.equal(novo.extras.escopoCasa['loja beta'].casa, true, 'a resposta de 5 dias vale mais que a de 20');
  assert.equal(novo.extras.escopoCasa['loja gama'].casa, false);
  assert.deepEqual(Object.keys(novo.extras.escopoPerguntas), ['loja delta'], 'respondida e antiga saem');
  assert.equal(O.doPainel(novo, '2026-12', AGORA, { comPorMes: false }).aClassificar.total, 60);
});

test('a segunda execução não muda nada nem cria backup', (t) => {
  relogio(t);
  const { dir, f } = montar();
  executar(f, { agora: Date.now(), log: mudo });
  const h = hash(f), arquivos = fs.readdirSync(dir).sort();
  const r2 = executar(f, { agora: Date.now() + 5000, log: mudo });
  assert.equal(hash(f), h);
  assert.deepEqual(fs.readdirSync(dir).sort(), arquivos);
  assert.equal(r2.gravou, false);
  assert.equal(r2.mudou, false);
});

test('gastos e classificação manual ficam byte a byte iguais', (t) => {
  relogio(t);
  const { f } = montar();
  const antes = JSON.parse(fs.readFileSync(f, 'utf8'));
  executar(f, { agora: Date.now(), log: mudo });
  const depois = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.equal(JSON.stringify(depois.extras.gastos), JSON.stringify(antes.extras.gastos));
  const g5 = depois.extras.gastos.find((g) => g.id === 'g5');
  assert.equal(g5.confirmado, true); assert.equal(g5.explicado, 'ingresso'); assert.equal(g5.cat, 'lazer');
  assert.equal(depois.extras.gastos.find((g) => g.id === 'g6').domestica, false);
});

test('o total do mês fecha: identificado + a classificar + fora por regra = lançamentos elegíveis por escopo', (t) => {
  relogio(t);
  const { f } = montar();
  const est = JSON.parse(fs.readFileSync(f, 'utf8'));
  const r = executar(f, { simular: true, agora: Date.now(), log: mudo });
  const novo = JSON.parse(JSON.stringify(est)); require('./reprocessar-orcamento').higiene(novo, AGORA);
  for (const [estado, nums] of [[est, r.antes], [novo, r.depois]]) for (const mes of r.meses) {
    let soma = 0;
    for (const g of estado.extras.gastos.filter((x) => x.dia.startsWith(mes))) {
      const e = O.escopoDoGasto(g, estado.extras.escopoCasa);
      if (e.elegivel || e.motivo === 'sem_escopo_domestico' || e.regra === 'dono') soma += g.valor;
    }
    const n = nums[mes];
    assert.equal(Math.round((n.identificado + n.aClassificar + n.foraPorRegra) * 100), Math.round(soma * 100), mes);
  }
});

test('caminho padrão usa BASE e nenhum dado real fixo', () => {
  assert.equal(caminhoPadrao({ BASE: '/tmp/x' }), path.join('/tmp/x', 'estado.json'));
  assert.equal(caminhoPadrao({}), path.join(__dirname, 'estado.json'));
});
