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

function criarLogin({ log = () => {}, agora = Date.now, totp = null, base = null } = {}) {
  const chave = totp ? chaveTotp(totp) : null;
  if (totp && !chave) log('! painel: configuração do segundo fator inválida');
  let ultimoCodigo = -1;
  const fs=require('node:fs'), path=require('node:path');
  const arquivo=base && path.join(base,'.painel-sessoes','bloqueio-login.json');
  let global={n:0,expira:0,ate:0}, falhaDisco=false;
  if(arquivo) try {
    const st=fs.lstatSync(arquivo); if(!st.isFile()||st.size>4096)throw Error('formato');
    const j=JSON.parse(fs.readFileSync(arquivo,'utf8'));
    if(j.v!==1||![j.n,j.expira,j.ate,j.ultimoCodigo].every(Number.isSafeInteger)||j.n<0||j.expira<0||j.ate<0||j.ultimoCodigo< -1)throw Error('formato');
    global={n:j.n,expira:j.expira,ate:j.ate}; ultimoCodigo=j.ultimoCodigo;
  } catch(e) { if(e.code!=='ENOENT'){falhaDisco=true;log('! painel: bloqueio de login ilegível; autenticação suspensa');} }
  function persistir() {
    if(!arquivo)return true;
    try {fs.mkdirSync(path.dirname(arquivo),{recursive:true,mode:0o700});require('./gravacao-atomica').gravarAtomico(arquivo,JSON.stringify({v:1,...global,ultimoCodigo}));return true;}
    catch(e){if(e.instalado)return true;falhaDisco=true;log('! painel: não foi possível persistir proteção de login; autenticação suspensa');return false;}
  }
  function bloqueioGlobal(em=agora()) {return falhaDisco ? 900 : global.ate>em ? Math.ceil((global.ate-em)/1000) : 0;}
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
    const bloqueio=bloqueioGlobal(em); if(bloqueio)return {espera:bloqueio};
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
    if(bloqueioGlobal())return false;
    let valido = false;
    if (typeof senha === 'string' && senha.length <= 200 && typeof reg.salt === 'string' && /^[a-f\d]{128}$/i.test(reg.hash)) {
      const recebido = await derivar(senha, reg.salt, 64, opcoes);
      valido = crypto.timingSafeEqual(recebido, Buffer.from(reg.hash, 'hex'));
    }
    if(bloqueioGlobal())return false; // outra origem pode ter atingido o limite durante scrypt
    if (valido && totp) {
      const passo = conferirTotp(chave, codigo, agora(), ultimoCodigo);
      valido = passo !== null;
      if (valido) {ultimoCodigo = passo; if(!persistir())return false;}
    }
    if (valido) {
      falhas.delete(ip);
      if (global.n) { global = { n: 0, expira: 0, ate: 0 }; persistir(); }
      return true;
    }
    const em = agora();
    if(em>=global.expira&&em>=global.ate)global={n:0,expira:0,ate:0};
    if(arquivo){global.n++; global.expira=em+30*MINUTO;}
    if(global.n>=5){global.ate=em+15*MINUTO;log('painel: autenticação bloqueada em todas as origens por 15 minutos');}
    persistir();
    const n = (falhas.get(ip)?.n || 0) + 1;
    const espera = n >= LIMITE_ORIGEM ? Math.min(15 * MINUTO, 30 * 1000 * 2 ** Math.min(5, n - LIMITE_ORIGEM)) : 0;
    falhas.set(ip, { n, expira: em + 30 * MINUTO, ate: em + espera });
    if (espera) log('painel: autenticação temporariamente bloqueada por tentativas repetidas');
    return false;
  }

  return { iniciar, validar, limpar, segundoFator: !!totp, segundoFatorValido: !!chave };
}

module.exports = { criarLogin, chaveTotp, conferirTotp };
