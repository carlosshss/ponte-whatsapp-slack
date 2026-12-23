'use strict';
// Contrato do folha.json: validar, ler e gravar (usados também pela leitura automática do Wiipo). Valores fictícios.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const Folha = require('./folha');
const dados = () => ({ fonte: 'teste', salarioBase: 10000, folhas: [
  { tipo: 'mensal', competencia: '2026-11', pagoEm: '2026-12-04', liquido: 7000, proventos: { HORAS: 10000 }, descontos: { INSS: 3000 } },
  { tipo: 'ferias', competencia: '2026-12', pagoEm: '2026-12-18', liquido: 900, inicio: '2026-12-22', fim: '2027-01-05', dias: 15, retorno: '2027-01-06', proventos: { FERIAS: 1000 }, descontos: { INSS: 100 } },
  { tipo: 'outro', competencia: '2026-12', pagoEm: '2026-12-20', liquido: 50, proventos: { X: 50 }, descontos: {} }] });

test('folha.json: valida formato, datas e a soma de cada folha', () => {
  assert.deepEqual(Folha.validar(dados()), { ok: true, motivo: '' });
  const ruim = (muda) => { const d = dados(); muda(d); return Folha.validar(d); };
  for (const [muda, re] of [[(d) => { d.folhas[0].liquido = 7001; }, /mensal de 2026-11 não fecha/], [(d) => { d.folhas[0].tipo = 'plr'; }, /campo inválido/], [(d) => { d.folhas[0].pagoEm = '2026-02-30'; }, /campo inválido/],
    [(d) => { d.folhas[1].fim = '2026-12-01'; }, /férias/], [(d) => { d.salarioBase = '10000'; }, /formato/], [(d) => { d.folhas[0].proventos.HORAS = null; }, /campo inválido/], [(d) => { d.ferias = { inicio: 'x', fim: 'y' }; }, /férias/]]) {
    const r = ruim(muda); assert.equal(r.ok, false); assert.match(r.motivo, re);
  }
  assert.equal(Folha.validar(null).ok, false);
});

test('folha.json: grava de forma atômica com 600, recusa inválido, não regrava igual e a Ponte relê sem reiniciar', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'folha-')), arq = path.join(base, 'folha.json'), logs = [];
  t.after(() => { Folha.configurar(''); fs.rmSync(base, { recursive: true, force: true }); });
  assert.equal(Folha.atual(), null, 'sem configurar não lê nada');
  Folha.configurar(base, { log: (x) => logs.push(x) }); assert.equal(Folha.atual(), null); assert.equal(Folha.ler(base), null);
  assert.deepEqual(Folha.gravar(base, dados()), { mudou: true }); assert.deepEqual(Folha.gravar(base, dados()), { mudou: false });
  assert.deepEqual(Folha.ler(base), dados()); assert.deepEqual(Folha.atual(), dados()); assert.deepEqual(fs.readdirSync(base), ['folha.json'], 'sem temporário');
  if (process.platform !== 'win32') { assert.equal(fs.statSync(arq).mode & 0o777, 0o600); fs.chmodSync(arq, 0o644); Folha.ler(base); assert.equal(fs.statSync(arq).mode & 0o777, 0o600, 'permissão aberta é fechada'); }
  const novo = dados(); novo.salarioBase = 11000; Folha.gravar(base, novo); assert.equal(Folha.atual().salarioBase, 11000);
  const errado = dados(); errado.folhas[0].liquido = 7654; assert.throws(() => Folha.gravar(base, errado), /não fecha/); assert.equal(Folha.ler(base).salarioBase, 11000, 'o bom continua lá');
  fs.writeFileSync(arq, JSON.stringify(errado)); assert.equal(Folha.atual(), null); assert.equal(Folha.ler(base), null);
  fs.writeFileSync(arq, '{ruim'); assert.equal(Folha.atual(), null);
  assert.equal(logs.length, 2); assert.ok(!logs.join().includes('7654'), 'o log não leva valores');
  // a cópia que o publicador testa não leva o .gitignore: lá não há git para proteger
  const ignorados = path.join(__dirname, '.gitignore');
  if (fs.existsSync(ignorados) || fs.existsSync(path.join(__dirname, '.git'))) assert.match(fs.readFileSync(ignorados, 'utf8'), /^folha\.json$/m);
});
