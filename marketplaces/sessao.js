'use strict';
/**
 * C02: sessão autorizada de cada loja. O dono entra uma vez (login, MFA e CAPTCHA por conta dele, num navegador com tela);
 * só os cookies da própria loja são guardados, cifrados com a PONTE_SENHA, num arquivo por loja, longe da sessão do WhatsApp.
 * Cookie é credencial: nunca vai para log, API, prompt nem backup em texto puro.
 */
const fs = require('node:fs');
const path = require('node:path');
const { cifrar, decifrar } = require('../cripto');
const { gravarAtomico } = require('../gravacao-atomica');
const { LOJAS } = require('./lojas');

const arquivoDe = (base, loja) => {
  if (!Object.hasOwn(LOJAS, loja)) throw new Error('Loja desconhecida.');
  return path.join(base, 'navegador-lojas', loja + '.cookies.enc');
};
const dominioDaLoja = (loja, dominio) => LOJAS[loja]?.hosts.some((h) => h.test(String(dominio || '').replace(/^\./, '')));

function chaveDe(base, criar) {
  if (process.env.PONTE_SENHA) return process.env.PONTE_SENHA;
  const arquivo = path.join(base, 'navegador-lojas', '.chave');
  try {
    if (criar) {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
      try { fs.writeFileSync(arquivo, require('node:crypto').randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    return fs.readFileSync(arquivo, 'utf8').trim() || undefined;
  } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; }
}

function filtrar(loja, cookies) {
  const agora = Date.now() / 1000;
  return (Array.isArray(cookies) ? cookies : []).filter((c) => c && typeof c.name === 'string' && typeof c.value === 'string'
    && dominioDaLoja(loja, c.domain) && (!(c.expires > 0) || c.expires > agora))
    .map(({ name, value, domain, path: caminho, expires, httpOnly, secure, sameSite }) => ({ name, value, domain, path: caminho || '/', expires, httpOnly, secure, sameSite }));
}

function guardar(base, loja, cookies, senha = chaveDe(base, true)) {
  if (!Object.hasOwn(LOJAS, loja)) throw new Error('Loja desconhecida.');
  if (!senha) throw new Error('Defina PONTE_SENHA para guardar a sessão da loja.');
  const aceitos = filtrar(loja, cookies);
  if (!aceitos.length) throw new Error('Nenhum cookie válido da loja foi encontrado.');
  fs.mkdirSync(path.dirname(arquivoDe(base, loja)), { recursive: true, mode: 0o700 });
  gravarAtomico(arquivoDe(base, loja), cifrar(Buffer.from(JSON.stringify({ salvoEm: Date.now(), cookies: aceitos })), senha));
  return { loja, cookies: aceitos.length };
}

function carregar(base, loja, senha = chaveDe(base, false)) {
  if (!Object.hasOwn(LOJAS, loja)) throw new Error('Loja desconhecida.');
  if (!senha) return { cookies: [], motivo: 'sem-senha' };
  let bruto;
  try { bruto = fs.readFileSync(arquivoDe(base, loja)); } catch (e) { if (e.code === 'ENOENT') return { cookies: [], motivo: 'sem-sessao' }; throw e; }
  try {
    const { salvoEm, cookies } = JSON.parse(decifrar(bruto, senha).toString('utf8'));
    const validos = filtrar(loja, cookies);
    return { cookies: validos, salvoEm, motivo: validos.length ? null : 'vencida' };
  } catch { return { cookies: [], motivo: 'ilegivel' }; }
}

function remover(base, loja) {
  try { fs.unlinkSync(arquivoDe(base, loja)); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}

/** Estado sem revelar valores: serve ao painel de integrações. */
function situacao(base, loja, senha = chaveDe(base, false)) {
  const s = carregar(base, loja, senha);
  return { loja, ativa: s.cookies.length > 0, cookies: s.cookies.length, salvoEm: s.salvoEm || null, motivo: s.motivo };
}

module.exports = { guardar, carregar, remover, situacao, filtrar };
