'use strict';
/**
 * Segredos e criptografia local.
 *  - segredos.json: chaves de integração (Google, Pluggy, Tuya, mapas). Fica só no PC.
 *    Se a variável de ambiente PONTE_SENHA existir, o arquivo é guardado criptografado
 *    (segredos.enc) e o texto puro é apagado por `node cripto.js proteger`.
 *  - cifrar/decifrar: AES-256-GCM, chave derivada da senha com scrypt.
 * Importante: a senha não fica em nenhum arquivo da ponte; só na variável de ambiente do Windows.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { gravarAtomico } = require('./gravacao-atomica');

const MAGIA = Buffer.from('PNT1');
function chave(senha, sal) { return crypto.scryptSync(String(senha), sal, 32); }
function cifrar(buf, senha) {
  const sal = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chave(senha, sal), iv);
  const dados = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIA, sal, iv, c.getAuthTag(), dados]);
}
function decifrar(buf, senha) {
  if (!buf.subarray(0, 4).equals(MAGIA)) throw new Error('arquivo não está no formato criptografado');
  const sal = buf.subarray(4, 20), iv = buf.subarray(20, 32), tag = buf.subarray(32, 48);
  const d = crypto.createDecipheriv('aes-256-gcm', chave(senha, sal), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(48)), d.final()]);
}

/** Lê os segredos (criptografados se houver senha, senão o JSON puro). */
function lerSegredos(base) {
  const enc = path.join(base, 'segredos.enc'), puro = path.join(base, 'segredos.json');
  try {
    if (fs.existsSync(enc)) {
      if (!process.env.PONTE_SENHA) throw new Error('defina PONTE_SENHA para abrir segredos.enc');
      return JSON.parse(decifrar(fs.readFileSync(enc), process.env.PONTE_SENHA).toString('utf8'));
    }
    if (fs.existsSync(puro)) return JSON.parse(fs.readFileSync(puro, 'utf8'));
  } catch (e) { throw new Error(`segredos: ${e.message}`); }
  return {};
}
function gravarSegredos(base, obj) {
  const enc = path.join(base, 'segredos.enc'), puro = path.join(base, 'segredos.json');
  const senha = process.env.PONTE_SENHA;
  if (!senha) throw new Error('defina PONTE_SENHA antes de gravar credenciais');
  const claro = Buffer.from(JSON.stringify(obj));
  const protegido = cifrar(claro, senha);
  gravarAtomico(enc, protegido);
  if (!decifrar(fs.readFileSync(enc), senha).equals(claro)) throw new Error('não foi possível verificar segredos.enc');
  if (fs.existsSync(puro)) fs.unlinkSync(puro);
}

/** Criptografa uma pasta inteira (arquivo.ext -> arquivo.ext.enc). */
function cifrarPasta(pasta, senha) {
  let n = 0;
  const ir = (p) => {
    for (const f of fs.readdirSync(p, { withFileTypes: true })) {
      const q = path.join(p, f.name);
      if (f.isDirectory()) ir(q);
      else if (!f.name.endsWith('.enc')) { fs.writeFileSync(q + '.enc', cifrar(fs.readFileSync(q), senha)); fs.unlinkSync(q); n++; }
    }
  };
  if (fs.existsSync(pasta)) ir(pasta);
  return n;
}
function decifrarPasta(pasta, senha) {
  let n = 0;
  const ir = (p) => {
    for (const f of fs.readdirSync(p, { withFileTypes: true })) {
      const q = path.join(p, f.name);
      if (f.isDirectory()) ir(q);
      else if (f.name.endsWith('.enc')) { fs.writeFileSync(q.slice(0, -4), decifrar(fs.readFileSync(q), senha)); fs.unlinkSync(q); n++; }
    }
  };
  if (fs.existsSync(pasta)) ir(pasta);
  return n;
}

module.exports = { cifrar, decifrar, lerSegredos, gravarSegredos, cifrarPasta, decifrarPasta };

if (require.main === module) {
  const base = __dirname, [cmd, alvo] = process.argv.slice(2);
  const senha = process.env.PONTE_SENHA;
  const pastas = ['documentos-recebidos', 'historico', 'grupos', 'cofre'].map((x) => path.join(base, x));
  if (!senha && cmd !== 'ajuda') { console.error('Defina a senha antes: setx PONTE_SENHA "sua senha" (e abra um terminal novo).'); process.exit(1); }
  if (cmd === 'proteger') { gravarSegredos(base, lerSegredos(base)); console.log('segredos protegidos em segredos.enc'); }
  else if (cmd === 'cifrar') { let t = 0; for (const p of (alvo ? [path.join(base, alvo)] : pastas.slice(0, 3))) t += cifrarPasta(p, senha); console.log(`${t} arquivo(s) criptografado(s)`); }
  else if (cmd === 'decifrar') { let t = 0; for (const p of (alvo ? [path.join(base, alvo)] : pastas.slice(0, 3))) t += decifrarPasta(p, senha); console.log(`${t} arquivo(s) abertos`); }
  else console.log('uso: node cripto.js proteger | cifrar [pasta] | decifrar [pasta]\nPrecisa da variável PONTE_SENHA.');
}
