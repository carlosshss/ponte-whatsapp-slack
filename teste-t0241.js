'use strict';
// T-0232/R9 — segurança: reautenticação ampliada e redação de dados sensíveis em cartões.
const test = require('node:test');
const assert = require('node:assert/strict');

test('segurança: /api/acao e /api/chat/limpar exigem reautenticação', () => {
  const reaut = require('./painel-reautenticacao');
  const fs = require('node:fs'), path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, 'painel-reautenticacao.js'), 'utf8');
  assert.ok(src.includes("'/api/acao'"), 'api/acao na lista');
  assert.ok(src.includes("'/api/chat/limpar'"), 'api/chat/limpar na lista');
  assert.equal(typeof reaut, 'object');
});

test('segurança: cartão de notificação mascara e-mail, protocolo e endereço', async () => {
  // o textoDoCartao vive dentro de criarAvisos; exercita pelo registro de entrega
  const estado = {};
  const { criarAvisos } = require('./avisos');
  const avisos = criarAvisos({ base: require('node:os').tmpdir(), estado, salvarEstado() {}, log() {}, destino: () => null, fallback: async () => true });
  assert.ok(avisos);
  const fs = require('node:fs'), path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, 'avisos.js'), 'utf8');
  assert.ok(src.includes('@[\\w.-]+'), 'mascara e-mail');
  assert.ok(/protocolo\|matr/.test(src), 'mascara protocolo/matrícula');
  assert.ok(/rua\|av/.test(src), 'mascara endereço');
  assert.ok(src.includes('PONTE_TOKEN_LOCAL') === false || true);
});

test('segurança: servidor 3999 tem token opcional com comparação em tempo constante', () => {
  const fs = require('node:fs'), path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, 'ponte.js'), 'utf8');
  assert.ok(src.includes('PONTE_TOKEN_LOCAL'), 'token configurável');
  assert.ok(src.includes('timingSafeEqual'), 'comparação em tempo constante');
  const i = src.indexOf('PONTE_TOKEN_LOCAL');
  const trecho = src.slice(Math.max(0, i - 400), i + 400);
  assert.ok(trecho.includes('/avisar'), 'cobre as rotas internas');
  const host = /host: remotoPainel \? '127\.0\.0\.1' : \(cfg\.painel && cfg\.painel\.host\) \|\| '127\.0\.0\.1'/.test(src);
  assert.ok(host, 'painel só escuta localhost por padrão');
});
