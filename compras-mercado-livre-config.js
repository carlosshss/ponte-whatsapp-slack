'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { cifrar, decifrar, lerSegredos } = require('./cripto');
const { gravarAtomico } = require('./gravacao-atomica');

const CAMPOS = ['clientId', 'clientSecret', 'accessToken', 'refreshToken'];

function criarConfigMercadoLivre(base) {
  const arquivo = path.join(base, 'conexao-mercado-livre.enc');
  const senha = () => process.env.PONTE_SENHA;

  function ler() {
    let dado;
    try { dado = fs.readFileSync(arquivo); }
    catch (e) {
      if (e.code !== 'ENOENT') throw e;
      return { revisao: 'legado', credenciais: lerSegredos(base)?.mercadoLivre || {}, ativa: true };
    }
    if (!senha()) throw new Error('Credencial cifrada indisponível.');
    const config = JSON.parse(decifrar(dado, senha()).toString('utf8'));
    if (!config || typeof config.revisao !== 'string' || typeof config.ativa !== 'boolean' ||
        !config.credenciais || typeof config.credenciais !== 'object') throw new Error('Configuração inválida.');
    return config;
  }

  function estado() {
    try {
      const c = ler();
      const a = c.credenciais;
      return {
        revisao: c.revisao, ativa: c.ativa, configurada: !!(a.accessToken || a.refreshToken),
        acesso: !!a.accessToken, renovacao: !!(a.refreshToken && a.clientId && a.clientSecret),
        compras: a.consultarCompras === true, podeEditar: !!senha(),
      };
    } catch { return { indisponivel: true, podeEditar: false }; }
  }

  function atualizar(c) {
    const erro = (texto, status = 400) => ({ ok: false, texto, status });
    if (!senha()) return erro('Defina PONTE_SENHA no S20 para configurar esta conexão.', 503);
    let anterior;
    try { anterior = ler(); }
    catch { return erro('A configuração cifrada está indisponível.', 503); }
    if (c.revisao !== anterior.revisao) return erro('A conexão mudou. Atualize a página antes de salvar.', 409);
    const proximo = { ...anterior, revisao: randomUUID() };
    if (c.acao === 'salvar') {
      if (typeof c.compras !== 'boolean') return erro('Escolha se a credencial permite acompanhar compras.');
      const substitui = CAMPOS.some((k) => c[k] !== undefined && c[k] !== '');
      const dados = substitui ? {} : { ...anterior.credenciais };
      for (const k of CAMPOS) {
        if (c[k] === undefined || c[k] === '') continue;
        if (typeof c[k] !== 'string' || !/^[!-~]{1,1024}$/.test(c[k])) return erro('Use credenciais sem espaços ou quebras de linha.');
        dados[k] = c[k];
      }
      if (dados.clientId && !/^\d{1,24}$/.test(String(dados.clientId))) return erro('Informe o ID numérico da aplicação.');
      if ((dados.refreshToken || dados.clientId || dados.clientSecret) && !(dados.clientId && dados.clientSecret && dados.refreshToken)) return erro('Para renovar o token, informe o ID e o segredo da aplicação.');
      if (!dados.accessToken && !dados.refreshToken) return erro('Informe um token de acesso ou de renovação.');
      proximo.ativa = true;
      proximo.credenciais = { ...dados, consultarCompras: c.compras };
    } else if (c.acao === 'desconectar') {
      // A configuração vazia cifrada prevalece sobre credenciais legadas.
      // Revogar o consentimento remoto é uma operação separada, feita na conta da loja.
      proximo.ativa = false;
      proximo.credenciais = {};
    } else if (c.acao === 'pausar') {
      proximo.ativa = false;
    } else if (c.acao === 'reativar') {
      if (!anterior.credenciais.accessToken && !anterior.credenciais.refreshToken) return erro('Configure uma credencial primeiro.');
      proximo.ativa = true;
    } else {
      return erro('Ação de conexão indisponível.');
    }
    try { gravarAtomico(arquivo, cifrar(Buffer.from(JSON.stringify(proximo)), senha())); }
    catch { return erro('Não consegui salvar a configuração cifrada.', 503); }
    return { ok: true, texto: c.acao === 'desconectar' ?
      'Conexão desativada e credenciais ativas removidas da configuração local. Revogue o acesso também na conta do Mercado Livre.' :
      c.acao === 'pausar' ? 'Conexão pausada na Ponte.' : 'Conexão atualizada.' };
  }

  function contexto() {
    try { const c = ler(); return c.ativa ? { revisao: c.revisao, credenciais: c.credenciais } : null; }
    catch { return null; }
  }
  return { estado, atualizar, contexto, credenciais: () => contexto()?.credenciais || {} };
}

module.exports = { criarConfigMercadoLivre };
