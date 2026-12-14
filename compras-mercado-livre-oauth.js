'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { cifrar, decifrar } = require('./cripto');
const { gravarAtomico } = require('./gravacao-atomica');

const MARGEM_MS = 60000;
const URI_TOKEN = 'https://api.mercadolibre.com/oauth/token';
const texto = (v) => typeof v === 'string' ? v.trim() : '';
const hash = (v) => createHash('sha256').update(v).digest('hex');
const erro = (codigo) => Object.assign(new Error('A credencial do Mercado Livre precisa de atenção'), { codigo });

function criarOAuthMercadoLivre({ base, agora = Date.now }) {
  const arquivo = path.join(base, 'oauth-mercado-livre.enc');
  const renovando = new Map();
  const senha = () => process.env.PONTE_SENHA;
  const podeRenovar = (c) => !!(senha() && /^\d+$/.test(String(c.clientId || '')) && texto(c.clientSecret) && texto(c.refreshToken));
  const habilitado = (c) => !!texto(c.accessToken) || podeRenovar(c);
  const chaveDaConfiguracao = (c) => hash(JSON.stringify([String(c.clientId), texto(c.clientSecret), texto(c.refreshToken)]));

  function ler(chave) {
    try {
      const dado = JSON.parse(decifrar(fs.readFileSync(arquivo), senha()).toString('utf8'));
      return dado?.chave === chave ? dado : null;
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw erro('reautorizar');
    }
  }

  function gravar(dados) {
    gravarAtomico(arquivo, cifrar(Buffer.from(JSON.stringify(dados)), senha()));
  }

  async function renovar(c, chave, anterior) {
    const inicio = agora();
    const reserva = path.join(base, 'oauth-mercado-livre.' + hash(anterior.refreshToken) + '.em-renovacao');
    try { gravarAtomico(reserva, Buffer.from('renovação iniciada\n'), { somenteNovo: true }); }
    catch (e) { throw erro(e.code === 'EEXIST' ? 'reautorizar' : 'indisponivel'); }
    let liberar = false;
    try {
      // Um refresh pode consumir o token. Se a resposta se perder, a reserva impede repetir a troca.
      const resposta = await fetch(URI_TOKEN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'refresh_token', client_id: String(c.clientId), client_secret: texto(c.clientSecret),
          refresh_token: anterior.refreshToken,
        }),
        redirect: 'error', signal: AbortSignal.timeout(7000),
      });
      if (resposta.status === 429) { liberar = true; throw erro('limite'); }
      if (!resposta.ok) throw erro('reautorizar');
      const dado = await resposta.json().catch(() => null);
      const accessToken = texto(dado?.access_token), refreshToken = texto(dado?.refresh_token);
      if (!accessToken || !refreshToken || !Number.isSafeInteger(dado.expires_in) || dado.expires_in <= 0) throw erro('reautorizar');
      try {
        gravar({ chave, accessToken, refreshToken, expira: inicio + dado.expires_in * 1000 });
      } catch { throw erro('reautorizar'); }
      liberar = true;
      return accessToken;
    } catch (e) {
      throw e.codigo === 'limite' ? e : erro('reautorizar');
    } finally {
      if (liberar) {
        try { fs.unlinkSync(reserva); } catch { /* O novo token, se gravado, já tem outra reserva. */ }
      }
    }
  }

  async function obter(config, rejeitado = null) {
    if (!podeRenovar(config)) {
      if (rejeitado || !texto(config.accessToken)) throw erro('sem_acesso');
      return texto(config.accessToken);
    }
    const chave = chaveDaConfiguracao(config);
    if (renovando.has(chave)) return renovando.get(chave);
    const anterior = ler(chave) || {
      accessToken: texto(config.accessToken), refreshToken: texto(config.refreshToken),
      expira: Number(config.accessTokenAte) || 0,
    };
    if (anterior.accessToken && anterior.accessToken !== rejeitado && (!anterior.expira || anterior.expira - MARGEM_MS > agora())) {
      return anterior.accessToken;
    }
    const operacao = renovar(config, chave, anterior).finally(() => renovando.delete(chave));
    renovando.set(chave, operacao);
    return operacao;
  }

  return { habilitado, obter };
}

module.exports = { criarOAuthMercadoLivre };
