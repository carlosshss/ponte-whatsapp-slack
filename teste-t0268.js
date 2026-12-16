'use strict';
// T-0268 — `node google.js autorizar`: aceita a resposta do Google e não troca o formato dos segredos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const G = require('./google');
const C = require('./cripto');

const inicial = { outro: { k: 1 }, google: { clientId: 'a', clientSecret: 'b', refreshToken: 'velho' } };
async function comPasta(senha, f) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 't0268-'));
  const antes = { senha: process.env.PONTE_SENHA, fetch: global.fetch, log: console.log };
  if (senha) process.env.PONTE_SENHA = senha; else delete process.env.PONTE_SENHA;
  try { return await f(base); } finally {
    global.fetch = antes.fetch; console.log = antes.log;
    if (antes.senha === undefined) delete process.env.PONTE_SENHA; else process.env.PONTE_SENHA = antes.senha;
    fs.rmSync(base, { recursive: true, force: true });
  }
}
const portaLivre = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
async function logar(base) {
  const porta = await portaLivre();
  global.fetch = async () => new Response(JSON.stringify({ refresh_token: 'novo' }));
  let status, chegou;
  const resposta = new Promise((ok) => { chegou = ok; });
  console.log = (x) => {
    const m = String(x).match(/state=([0-9a-f]+)/);
    if (!m) return;
    const req = http.get(`http://127.0.0.1:${porta}/?code=x&state=${m[1]}`, { agent: false, timeout: 3000 }, (r) => {
      status = r.statusCode; r.resume(); chegou();
      if (status !== 200) process.nextTick(() => http.get(`http://127.0.0.1:${porta}/?error=teste&state=${m[1]}`, { agent: false }, (q) => q.resume()));
    });
    req.on('timeout', () => req.destroy());
  };
  await G.autorizar(base, { porta });
  await resposta;
  assert.equal(status, 200);
}

test('T-0268: aceita a volta do Google e mantém segredos.json aberto, sem pedir senha', () => comPasta('', async (base) => {
  fs.writeFileSync(path.join(base, 'segredos.json'), JSON.stringify(inicial));
  await logar(base);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(base, 'segredos.json'))), { ...inicial, google: { ...inicial.google, refreshToken: 'novo' } });
  assert.equal(fs.existsSync(path.join(base, 'segredos.enc')), false);
}));

test('T-0268: PONTE_SENHA definida não converte um segredos.json aberto', () => comPasta('senha-de-teste', async (base) => {
  fs.writeFileSync(path.join(base, 'segredos.json'), JSON.stringify(inicial));
  await logar(base);
  assert.equal(fs.existsSync(path.join(base, 'segredos.json')), true);
  assert.equal(fs.existsSync(path.join(base, 'segredos.enc')), false);
}));

test('T-0268: quem já usa segredos.enc continua cifrado', () => comPasta('senha-de-teste', async (base) => {
  C.gravarSegredos(base, inicial);
  await logar(base);
  assert.equal(C.lerSegredos(base).google.refreshToken, 'novo');
  assert.equal(fs.existsSync(path.join(base, 'segredos.json')), false);
}));

test('T-0268: revogar também mantém o formato aberto', () => comPasta('', async (base) => {
  fs.writeFileSync(path.join(base, 'segredos.json'), JSON.stringify(inicial));
  global.fetch = async () => new Response('{}');
  console.log = () => {};
  await G.revogar(base);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(base, 'segredos.json'))), { ...inicial, google: { clientId: 'a', clientSecret: 'b' } });
  assert.equal(fs.existsSync(path.join(base, 'segredos.enc')), false);
}));
