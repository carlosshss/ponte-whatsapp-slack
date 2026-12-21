'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { executar, reprocessar, caminhoPadrao } = require('./reprocessar-casa');

// fixture anonimizada: café sem tamanho com leitura de 500 g, arroz com tamanho e leitura de outro tipo
function fixture() {
  const em = Date.parse('2026-12-20T12:00:00Z');
  return {
    extras: { estoque: { 'café': { estado: 'acabou' }, 'arroz 1kg': { estado: 'acabou', qtdPacote: 1, unPacote: 'kg' }, 'sal': { estado: 'acabou', qtdPacote: 1, unPacote: 'kg' } } },
    embalagensItens: { respostas: { sal: { qtd: 1, un: 'kg', em } } },
    linksCompra: [{ chave: 'x|amazon', loja: 'amazon', titulo: 'Sal Fictício 1kg', historico: [{ preco: 3 }] }],
    precosEstoque: { migracaoCentavos1512: true, itens: {
      'café': { nome: 'café', atual: { loja: 'amazon', titulo: 'Café Torrado e Moído 500g', preco: 22.9, em, compativel: true }, hist: [{ dia: '2026-12-19', em: em - 86400000, titulo: 'Café Torrado e Moído 500g', preco: 21, compativel: true }] },
      'arroz 1kg': { nome: 'arroz 1kg', atual: { loja: 'amazon', titulo: 'Feijão Preto 1kg', preco: 8, em, compativel: true }, hist: [{ dia: '2026-12-18', em: em - 2 * 86400000, titulo: 'Arroz Branco 1kg', preco: 6, compativel: true }] },
    } },
  };
}
function arquivo(est) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rep-'));
  const f = path.join(dir, 'estado.json');
  fs.writeFileSync(f, JSON.stringify(est));
  return { dir, f };
}
const agora = Date.parse('2026-12-21T12:00:00Z');
const mudo = () => {};

test('reprocessar: --simular mostra antes/depois e não grava nem cria backup', () => {
  const { dir, f } = arquivo(fixture());
  const antes = fs.readFileSync(f, 'utf8');
  const saidas = [];
  const r = executar(f, { simular: true, agora, log: (t) => saidas.push(t) });
  assert.equal(fs.readFileSync(f, 'utf8'), antes);
  assert.deepEqual(fs.readdirSync(dir), ['estado.json']);
  assert.equal(r.gravou, false);
  assert.deepEqual(r.flagsAntes, { compativel: 2, incompativel: 0 }, 'gravação antiga marcava tudo como compatível');
  assert.deepEqual(r.flagsDepois, { compativel: 1, incompativel: 1 }, 'feijão deixa de valer como arroz');
  assert.ok(r.depois['a_confirmar'] >= 1 && r.depois['incompativel'] >= 1, JSON.stringify(r.depois));
  assert.ok(saidas.some((l) => /simulação/.test(l)) && r.amostra.length >= 1);
});

test('reprocessar: gravar faz backup datado, preserva histórico e o que o dono classificou', () => {
  const { dir, f } = arquivo(fixture());
  const original = JSON.parse(fs.readFileSync(f, 'utf8'));
  const r = executar(f, { agora, log: mudo });
  assert.equal(r.gravou, true);
  assert.match(path.basename(r.backup), /^estado\.json\.bak-\d{8}-\d{6}$/);
  assert.deepEqual(JSON.parse(fs.readFileSync(r.backup, 'utf8')), original, 'backup é o arquivo anterior');
  const novo = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const k of ['embalagensItens', 'extras', 'linksCompra']) assert.deepEqual(novo[k], original[k], k + ' do dono intacto');
  // histórico preservado: mesmas entradas, mesmos preços e títulos
  const hist = (e, k) => e.precosEstoque.itens[k].hist.map((h) => [h.titulo, h.preco, h.em]);
  for (const k of Object.keys(original.precosEstoque.itens)) assert.deepEqual(hist(novo, k), hist(original, k));
  assert.equal(novo.precosEstoque.itens['arroz 1kg'].atual.compativel, false, 'feijão não é arroz');
  assert.equal(novo.precosEstoque.itens['arroz 1kg'].atual.preco, 8, 'preço lido continua guardado');
});

test('reprocessar: rodar duas vezes dá o mesmo resultado e a segunda não grava nem faz backup', () => {
  const { dir, f } = arquivo(fixture());
  executar(f, { agora, log: mudo });
  const depoisUma = fs.readFileSync(f, 'utf8');
  const arquivos = fs.readdirSync(dir).sort();
  const r2 = executar(f, { agora: agora + 5000, log: mudo });
  assert.equal(fs.readFileSync(f, 'utf8'), depoisUma);
  assert.deepEqual(fs.readdirSync(dir).sort(), arquivos);
  assert.equal(r2.gravou, false);
  assert.equal(r2.itensMudados, 0);
});

test('reprocessar: a resposta do dono é respeitada e o caminho padrão não é um dado real fixo', () => {
  const est = fixture();
  est.extras.estoque['café'].qtdPacote = 500; est.extras.estoque['café'].unPacote = 'g';
  const r = reprocessar(est, { agora });
  assert.equal(est.precosEstoque.itens['café'].atual.compativel, true, 'café com tamanho confirmado continua compatível');
  assert.equal(r.depois['a_confirmar'] || 0, 0);
  assert.equal(caminhoPadrao({ BASE: '/tmp/x' }), path.join('/tmp/x', 'estado.json'));
  assert.equal(caminhoPadrao({}), path.join(__dirname, 'estado.json'));
});
