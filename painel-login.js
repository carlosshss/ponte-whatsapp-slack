'use strict';

const crypto = require('node:crypto');
const { promisify } = require('node:util');
const derivar = promisify(crypto.scrypt);
const opcoes = { N: 16384, r: 8, p: 1 };
const LIMITE_ORIGEM = 5;
const LIMITE_GLOBAL = 50;
const MINUTO = 60000;

function chaveTotp(texto) {
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const t = String(texto).toUpperCase().replace(/\s+/g, '').replace(/=+$/, '');
  if (!/^[A-Z2-7]{16,128}$/.test(t)) return null;
  let acumulado = 0, bits = 0;
  const bytes = [];
  for (const letra of t) {
    acumulado = (acumulado << 5) | alfabeto.indexOf(letra);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acumulado >>> bits) & 255);
    }
  }
  return Buffer.from(bytes);
}

function conferirTotp(chave, codigo, em, ultimo) {
  if (!chave || !/^\d{6}$/.test(String(codigo || ''))) return null;
  const janela = Math.floor(em / 30000);
  for (const passo of [janela, janela - 1, janela + 1]) {
    if (passo <= ultimo || passo < 0) continue;
    const contador = Buffer.alloc(8);
    contador.writeBigUInt64BE(BigInt(passo));
    const digest = crypto.createHmac('sha1', chave).update(contador).digest();
    const offset = digest.at(-1) & 15;
    const esperado = String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
    if (crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(String(codigo)))) return passo;
  }
  return null;
}

function criarLogin({ log = () => {}, agora = Date.now, totp = null } = {}) {
  const chave = totp ? chaveTotp(totp) : null;
  if (totp && !chave) log('! painel: configuração do segundo fator inválida');
  let ultimoCodigo = -1;
  const falhas = new Map();
  const origensAtivas = new Set();
  let janela = 0;
  let tentativas = 0;

  function limpar() {
    for (const [ip, f] of falhas) {
      if (agora() >= Math.max(f.expira, f.ate)) falhas.delete(ip);
    }
  }

  function iniciar(ip) {
    limpar();
    const em = agora();
    if (em >= janela) {
      janela = em + MINUTO;
      tentativas = 0;
    }
    const f = falhas.get(ip);
    if (f && f.ate > em) return { espera: Math.ceil((f.ate - em) / 1000) };
    if (tentativas >= LIMITE_GLOBAL) return { espera: Math.max(1, Math.ceil((janela - em) / 1000)) };
    if (origensAtivas.has(ip) || origensAtivas.size >= 2) return { espera: 2 };
    origensAtivas.add(ip);
    tentativas++;
    return { terminar: () => origensAtivas.delete(ip) };
  }

  async function validar(ip, senha, reg, codigo) {
    let valido = false;
    if (typeof senha === 'string' && senha.length <= 200 && typeof reg.salt === 'string' && /^[a-f\d]{128}$/i.test(reg.hash)) {
      const recebido = await derivar(senha, reg.salt, 64, opcoes);
      valido = crypto.timingSafeEqual(recebido, Buffer.from(reg.hash, 'hex'));
    }
    if (valido && totp) {
      const passo = conferirTotp(chave, codigo, agora(), ultimoCodigo);
      valido = passo !== null;
      if (valido) ultimoCodigo = passo;
    }
    if (valido) {
      falhas.delete(ip);
      return true;
    }
    const em = agora();
    const n = (falhas.get(ip)?.n || 0) + 1;
    const espera = n >= LIMITE_ORIGEM ? Math.min(15 * MINUTO, 30 * 1000 * 2 ** Math.min(5, n - LIMITE_ORIGEM)) : 0;
    falhas.set(ip, { n, expira: em + 30 * MINUTO, ate: em + espera });
    if (espera) log('painel: autenticação temporariamente bloqueada por tentativas repetidas');
    return false;
  }

  return { iniciar, validar, limpar, segundoFator: !!totp };
}

module.exports = { criarLogin };
