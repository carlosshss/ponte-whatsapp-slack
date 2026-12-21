'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('L01: todo arquivo de teste entra no portão ou tem exceção explícita', () => {
  const fonte = fs.readFileSync(path.join(__dirname, 'teste.js'), 'utf8');
  const carregados = new Set(Array.from(fonte.matchAll(/^\s*require\(['"]\.\/(teste-[^'"]+)['"]\)/gm), m => m[1] + '.js'));
  const excecoes = [
    'teste-email.js', // suíte independente de e-mail prevista no inventário
    'teste-remoto.js', // suíte independente de acesso remoto prevista no inventário
    'teste-robo-aspirador.js', // opt-in TESTE_ASPIRADOR=1 por decisão de 15/12
  ];
  const arquivos = fs.readdirSync(__dirname).filter(n => /^teste-.*\.js$/.test(n));
  assert.deepEqual(arquivos.filter(n => !carregados.has(n)).sort(), excecoes);
});

test('L11: o aspirador continua verificável sem executar o simulador no portão', () => {
  const arquivo = require.resolve('./teste-robo-aspirador');
  const r = require('node:child_process').spawnSync(process.execPath, ['--check', arquivo], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.readFileSync(arquivo, 'utf8').match(/^test\(/gm).length >= 31);
});

test('L13: cada script clássico carrega na ordem do HTML sem símbolos removidos', () => {
  const ctx = require('./painel-dom-fixture').contextoDom('#hoje');
  const arquivos = require('./painel-web-fonte').arquivosAppWeb();
  assert.equal(arquivos.at(-1), 'app.js');
  for (const nome of arquivos) {
    let fonte = fs.readFileSync(path.join(__dirname, 'painel-web', nome), 'utf8');
    if (nome === 'app.js') fonte = fonte.replace(/\niniciar\(\);\s*$/, '\n');
    assert.doesNotMatch(fonte, /\b(?:abaMelhorias|abaChat|carregarChat|enviarChat)\s*\(/);
    new (require('node:vm').Script)(fonte, { filename: nome }).runInContext(ctx);
  }
  assert.equal(ctx.destinoAtual()[0], 'hoje');
});
test.todo('L13: desenhar não consulta a lista removida de pedidos', () => {
  assert.doesNotMatch(require('./painel-dom-fixture').carregarApp().ctx.desenhar.toString(), /#historico-pedidos/);
});
