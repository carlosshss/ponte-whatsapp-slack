'use strict';

const crypto = require('node:crypto');
const { promisify } = require('node:util');
const derivar = promisify(crypto.scrypt);
const opcoes = { N: 16384, r: 8, p: 1 };
const LIMITE_ORIGEM = 5;
const LIMITE_GLOBAL = 50;
const MINUTO = 60000;

function criarLogin({ log = () => {}, agora = Date.now } = {}) {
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

  async function validar(ip, senha, reg) {
    let valido = false;
    if (typeof senha === 'string' && senha.length <= 200 && typeof reg.salt === 'string' && /^[a-f\d]{128}$/i.test(reg.hash)) {
      const recebido = await derivar(senha, reg.salt, 64, opcoes);
      valido = crypto.timingSafeEqual(recebido, Buffer.from(reg.hash, 'hex'));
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

  return { iniciar, validar, limpar };
}

module.exports = { criarLogin };
