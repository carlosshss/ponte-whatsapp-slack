'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto'), { once } = require('node:events');

test('acesso remoto: entra só com tudo certo, o botão desliga e nada religa sozinho', async (t) => {
  const { criarPainel, hashSenha } = require('./painel');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-remoto-'));
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-ficticia')));
  fs.mkdirSync(path.join(base, '.painel-sessoes'), { mode: 0o700 });
  const marca = path.join(base, '.painel-sessoes', 'remoto-ativo');
  fs.writeFileSync(marca, 'b'.repeat(64), { mode: 0o600 });
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const remoto = { host: 'painel.exemplo.com', team: 'equipe', aud: 'a'.repeat(64), email: 'dono@exemplo.com' };
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, text: async () => JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }) }));
  const agora = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const corpo = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: 'https://equipe.cloudflareaccess.com', type: 'app', aud: [remoto.aud], email: remoto.email, sub: 'dono', iat: agora, exp: agora + 600 })}`;
  const jwt = `${corpo}.${crypto.sign('RSA-SHA256', Buffer.from(corpo), privateKey).toString('base64url')}`;
  const segredo = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
  const codigo = () => {
    const chave = Buffer.from('48656c6c6f21deadbeef48656c6c6f21deadbeef', 'hex'), c = Buffer.alloc(8);
    c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const d = crypto.createHmac('sha1', chave).update(c).digest(), o = d.at(-1) & 15;
    return String((d.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
  };
  const op = { base, estado: {}, salvarEstado() {}, log() {}, tiposAvisos: {}, porta: 0, host: '127.0.0.1', totp: segredo, remoto };
  const servidores = [];
  const subir = async () => { const s = criarPainel(op).iniciar(); if (!s.listening) await once(s, 'listening'); servidores.push(s); return s.address().port; };
  const pedir = (port, rota, { metodo = 'GET', dados, extra = {}, sem = [] } = {}) => new Promise((ok, falha) => {
    const headers = { host: remoto.host, 'x-forwarded-proto': 'https', 'cf-access-jwt-assertion': jwt, origin: 'https://' + remoto.host, 'content-type': 'application/json', ...extra };
    for (const h of sem) delete headers[h];
    const r = http.request({ host: '127.0.0.1', port, path: rota, method: metodo, headers }, (res) => { let t2 = ''; res.on('data', (x) => { t2 += x; }); res.on('end', () => ok({ status: res.statusCode, corpo: t2, cookie: String(res.headers['set-cookie'] || '').split(';')[0] })); });
    r.on('error', falha); r.end(dados ? JSON.stringify(dados) : undefined);
  });
  try {
    const porta = await subir();
    assert.equal((await pedir(porta, '/api/sessao', { sem: ['cf-access-jwt-assertion'] })).status, 403, 'sem o Access');
    assert.equal((await pedir(porta, '/api/sessao', { sem: ['x-forwarded-proto'] })).status, 403, 'sem HTTPS');
    assert.equal((await pedir(porta, '/api/sessao', { extra: { host: 'outro.exemplo.com' } })).status, 421, 'outro endereço');
    assert.equal((await pedir(porta, '/api/dados')).status, 401, 'Access sozinho não basta');
    assert.equal((await pedir(porta, '/api/login', { metodo: 'POST', dados: { senha: 'senha-ficticia' } })).status, 401, 'senha sem código não entra');
    const entrou = await pedir(porta, '/api/login', { metodo: 'POST', dados: { senha: 'senha-ficticia', codigo: codigo() } });
    assert.equal(entrou.status, 200, entrou.corpo);
    const csrf = JSON.parse((await pedir(porta, '/api/sessao', { extra: { cookie: entrou.cookie } })).corpo).csrf, extra = { cookie: entrou.cookie, 'x-csrf': csrf };
    const desligou = await pedir(porta, '/api/acesso-remoto/desligar', { metodo: 'POST', dados: {}, extra });
    assert.equal(desligou.status, 200, desligou.corpo);
    assert.equal(fs.existsSync(marca), false);
    for (const rota of ['/', '/api/sessao', '/api/dados']) assert.equal((await pedir(porta, rota, { extra })).status, 403, 'desligado: ' + rota);
    const outra = await subir(); // reinício: continua desligado
    assert.equal((await pedir(outra, '/api/sessao', { extra })).status, 403);
    assert.equal(fs.existsSync(marca), false, 'nada recria o marcador');
  } finally {
    for (const s of servidores) { s.closeAllConnections?.(); await new Promise((ok) => s.close(ok)); }
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('acesso remoto: nada no boot liga o túnel e a chave desligada é o padrão', () => {
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, 's20', 'iniciar.sh'), 'utf8'), /cloudflared/);
  const { configRemota } = require('./painel-acesso-remoto');
  assert.equal(configRemota({ PONTE_PAINEL_REMOTO_ATIVO: '0', PONTE_PAINEL_REMOTO_HOST: 'x.exemplo.com' }), null);
});

test('acesso remoto: sem autenticador só sobe quando o dono pediu isso no .env', async (t) => {
  const { criarPainel } = require('./painel');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-semtotp-'));
  const op = { base, estado: {}, salvarEstado() {}, log() {}, tiposAvisos: {}, porta: 0, host: '127.0.0.1', totp: null, remoto: { host: 'painel.exemplo.com', team: 'equipe', aud: 'a'.repeat(64), email: 'dono@exemplo.com' } };
  const antes = process.env.PONTE_PAINEL_REMOTO_SEM_TOTP;
  try {
    delete process.env.PONTE_PAINEL_REMOTO_SEM_TOTP;
    assert.throws(() => criarPainel(op), /autenticador/);
    process.env.PONTE_PAINEL_REMOTO_SEM_TOTP = '1';
    assert.doesNotThrow(() => criarPainel(op));
  } finally {
    if (antes === undefined) delete process.env.PONTE_PAINEL_REMOTO_SEM_TOTP; else process.env.PONTE_PAINEL_REMOTO_SEM_TOTP = antes;
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('painel: o .env de agora vale mais que a variável herdada, só para as do painel', () => {
  const { carregarEnvPainel } = require('./painel-acesso-remoto');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'painel-env-'));
  try {
    fs.writeFileSync(path.join(base, '.env'), 'PONTE_PAINEL_REMOTO_ATIVO=1\nPONTE_PAINEL_USUARIO="carlos"\nOUTRA=nova\n');
    const env = carregarEnvPainel(base, { PONTE_PAINEL_REMOTO_ATIVO: '0', OUTRA: 'antiga' });
    assert.deepEqual(env, { PONTE_PAINEL_REMOTO_ATIVO: '1', PONTE_PAINEL_USUARIO: 'carlos', OUTRA: 'antiga' });
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('acesso remoto sem o login da Cloudflare: só quando pedido, mantendo endereço, HTTPS e origem', async () => {
  const { configRemota, criarAcessoRemoto } = require('./painel-acesso-remoto');
  const env = { PONTE_PAINEL_REMOTO_ATIVO: '1', PONTE_PAINEL_REMOTO_HOST: 'painel.exemplo.com', PONTE_PAINEL_CF_TEAM: 'equipe', PONTE_PAINEL_CF_AUD: 'a'.repeat(64), PONTE_PAINEL_CF_EMAIL: 'dono@exemplo.com' };
  const pedido = (extra = {}, metodo = 'GET') => ({ method: metodo, socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'painel.exemplo.com', 'x-forwarded-proto': 'https', ...extra } });
  assert.equal((await criarAcessoRemoto({ config: configRemota(env) }).autorizar(pedido())).ok, false, 'por padrão exige o Access');
  const livre = criarAcessoRemoto({ config: configRemota({ ...env, PONTE_PAINEL_REMOTO_SEM_ACCESS: '1' }) });
  assert.equal((await livre.autorizar(pedido())).ok, true);
  assert.equal((await livre.autorizar(pedido({ host: 'outro.exemplo.com' }))).status, 421);
  assert.equal((await livre.autorizar(pedido({ 'x-forwarded-proto': 'http' }))).status, 403);
  assert.equal((await livre.autorizar(pedido({ origin: 'https://mau.exemplo.com' }, 'POST'))).status, 403);
});
