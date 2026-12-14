'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs'), path = require('node:path');

const ENV = ['PONTE_PAINEL_REMOTO_HOST','PONTE_PAINEL_CF_TEAM','PONTE_PAINEL_CF_AUD','PONTE_PAINEL_CF_EMAIL'];
function carregarEnvPainel(base, env = process.env) {
  try {
    for (const linha of fs.readFileSync(path.join(base, '.env'), 'utf8').split(/\r?\n/)) {
      const m = linha.match(/^\s*(PONTE_PAINEL_[A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* sem .env */ }
  return env;
}
function configRemota(env = process.env) {
  // Credenciais preparadas não são autorização de ativação.
  if (env.PONTE_PAINEL_REMOTO_ATIVO !== '1') return null;
  const vals = ENV.map(k => String(env[k] || '').trim());
  const [host,team,aud,email] = vals;
  const dominio = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (!dominio.test(host) || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(team) ||
      !/^[a-f0-9]{64}$/.test(aud) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
    throw Error('Modo remoto incompleto ou inválido: confira as quatro variáveis PONTE_PAINEL.');
  return {host,team,aud,email:email.toLowerCase(), ...(env.PONTE_PAINEL_REMOTO_SEM_ACCESS === '1' ? {semAccess:true} : {})};
}
const loopback = ip => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
function criarChaveRemota(base) {
  const arquivo = path.join(base, '.painel-sessoes', 'remoto-ativo');
  function ler() {
    try {
      const st=fs.lstatSync(arquivo);
      if(!st.isFile() || st.size>65 || (process.platform!=='win32' && (st.mode&0o077)!==0)) return null;
      const valor=fs.readFileSync(arquivo,'utf8').trim();
      return /^[a-f0-9]{64}$/.test(valor) ? valor : null;
    } catch { return null; }
  }
  function desligar() {
    try { fs.unlinkSync(arquivo); } catch(e) { if(e.code!=='ENOENT') return false; }
    try { require('./gravacao-atomica').sincronizarPasta(path.dirname(arquivo)); } catch(e) { if(e.code!=='ENOENT') return false; }
    return ler()===null;
  }
  return {ler,desligar};
}
function criarAcessoRemoto({config, buscar=globalThis.fetch, agora=Date.now}) {
  const issuer = 'https://' + config.team + '.cloudflareaccess.com';
  const origem = 'https://' + config.host;
  let chaves = new Map(), validade=0, ultimaBusca=-Infinity, emVoo=null;
  async function atualizar() {
    if(emVoo) return emVoo;
    if(agora()-ultimaBusca<30000) return;
    ultimaBusca=agora();
    emVoo=(async()=>{
      try {
        const r=await buscar(issuer+'/cdn-cgi/access/certs',{redirect:'error',signal:AbortSignal.timeout(5000),headers:{accept:'application/json'}});
        if(!r.ok) throw Error('jwks');
        const texto=await r.text(); if(texto.length>131072) throw Error('jwks');
        const j=JSON.parse(texto); if(!Array.isArray(j.keys)||j.keys.length>32) throw Error('jwks');
        const novas=new Map();
        for(const k of j.keys) {
          if(k.kty!=='RSA'||typeof k.kid!=='string'||k.kid.length>256|| (k.alg && k.alg!=='RS256') || (k.use && k.use!=='sig')) continue;
          const pub=crypto.createPublicKey({key:k,format:'jwk'});
          if(pub.asymmetricKeyDetails?.modulusLength<2048) continue;
          novas.set(k.kid,pub);
        }
        if(!novas.size) throw Error('jwks');
        chaves=novas; validade=agora()+5*60000;
      } finally { /* emVoo limpo pelo chamador */ }
    })();
    try { await emVoo; } finally { emVoo=null; }
  }
  const dec = t => JSON.parse(Buffer.from(t,'base64url').toString('utf8'));
  async function verificar(token) {
    try {
      if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return null;
      const [h,p,s]=token.split('.'), cab=dec(h), j=dec(p);
      if(cab.alg!=='RS256'||typeof cab.kid!=='string'||!cab.kid||cab.kid.length>256||cab.crit||j.iss!==issuer||j.type!=='app'||
         !Array.isArray(j.aud)||!j.aud.includes(config.aud)||typeof j.email!=='string'||j.email.toLowerCase()!==config.email||
         typeof j.sub!=='string'||!j.sub||j.sub.length>256) return null;
      const dentroDoPrazo=()=>{const t=agora()/1000;return Number.isFinite(j.exp)&&j.exp>t&&Number.isFinite(j.iat)&&j.iat<=t+30&&j.iat<j.exp&&(j.nbf===undefined||(Number.isFinite(j.nbf)&&j.nbf<=t+30));};
      if(!dentroDoPrazo()) return null;
      if(agora()>=validade||!chaves.has(cab.kid)) await atualizar();
      const pub=chaves.get(cab.kid);
      if(!pub||agora()>=validade||!dentroDoPrazo()) return null;
      if(!crypto.verify('RSA-SHA256',Buffer.from(h+'.'+p),pub,Buffer.from(s,'base64url'))) return null;
      return {sub:j.sub};
    } catch { return null; }
  }
  async function autorizar(req) {
    if(!loopback(req.socket.remoteAddress)) return {ok:false,status:403};
    const host=String(req.headers.host||'').toLowerCase();
    if(host!==config.host&&host!==config.host+':443') return {ok:false,status:421};
    if(req.headers['x-forwarded-proto'] !== 'https') return {ok:false,status:403};
    if(!['GET','HEAD','POST'].includes(req.method)) return {ok:false,status:405};
    if(req.method==='POST'&&req.headers.origin!==origem) return {ok:false,status:403};
    if(config.semAccess === true) return {ok:true};
    const identidade=await verificar(req.headers['cf-access-jwt-assertion']);
    return identidade ? {ok:true,...identidade} : {ok:false,status:403};
  }
  return {autorizar,verificar};
}
module.exports={carregarEnvPainel, configRemota,criarAcessoRemoto,criarChaveRemota,loopback};
