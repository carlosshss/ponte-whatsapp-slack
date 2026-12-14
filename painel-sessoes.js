'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { gravarAtomico } = require('./gravacao-atomica');
// Cookie aleatório nunca é gravado; apenas SHA-256, CSRF e metadados.
// A reautenticação de operações sensíveis permanece somente em RAM.
function criarSessoes({ base, log = () => {}, maxMs = 7200000, ociosaMs = 1800000, agora = Date.now } = {}) {
  const pasta = path.join(base, '.painel-sessoes'), arquivo = path.join(pasta, 'sessoes.json');
  const chave = id => crypto.createHash('sha256').update(id).digest('hex');
  const hex = (v,n) => typeof v === 'string' && v.length === n && /^[a-f0-9]+$/.test(v);
  let dados = new Map();
  const ativa = (s, em) => s && Number.isFinite(s.criada) && Number.isFinite(s.ultima) &&
    s.criada <= s.ultima && s.ultima <= em && em-s.criada <= maxMs && em-s.ultima <= ociosaMs;
  try {
    const st = fs.lstatSync(arquivo);
    if (!st.isFile() || st.size > 512000) throw Error('formato inválido');
    const j = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    if (j.v !== 1 || !Array.isArray(j.sessoes)) throw Error('versão inválida');
    const lidos = new Map();
    for (const par of j.sessoes.slice(0,128)) {
      if (!Array.isArray(par)) continue;
      const [k,s]=par;
      if (hex(k,64) && hex(s?.csrf,48) && hex(s?.versao,64) && ativa(s,agora())) lidos.set(k,s);
    }
    dados=lidos;
  } catch(e) { if(e.code !== 'ENOENT') log('! painel: sessões persistentes ilegíveis; novo login necessário'); }
  function gravar(novo) {
    try {
      fs.mkdirSync(pasta,{recursive:true,mode:0o700});
      gravarAtomico(arquivo, JSON.stringify({v:1,sessoes:[...novo]}));
      dados=novo; return true;
    } catch(e) {
      if(e.instalado) { dados=novo; log('! painel: sincronização do diretório de sessões falhou'); return true; }
      log('! painel: não consegui persistir sessão'); return false;
    }
  }
  const copiaAtiva = () => new Map([...dados].filter(([,s])=>ativa(s,agora())));
  function validar(id,versao) {
    if (!hex(id,64) || !hex(versao,64)) return null;
    const k=chave(id), s=dados.get(k), em=agora();
    if(!s || s.versao!==versao || !ativa(s,em)) return null;
    // Até 30 segundos de atividade podem não estar no disco numa queda.
    if(em-s.ultima>=30000) {
      const novo=copiaAtiva(); novo.set(k,{...s,ultima:em}); gravar(novo);
    }
    return {...dados.get(k)};
  }
  function criar(id,csrf,versao,anterior) {
    const novo=copiaAtiva(), em=agora();
    if(hex(anterior,64)) novo.delete(chave(anterior));
    while(novo.size>=128) novo.delete(novo.keys().next().value);
    novo.set(chave(id),{csrf,versao,criada:em,ultima:em});
    return gravar(novo);
  }
  function revogar(id) { const novo=copiaAtiva(); novo.delete(chave(id)); return gravar(novo); }
  function trocarVersao(id,versao) {
    const k=chave(id), s=dados.get(k);
    return gravar(new Map(s ? [[k,{...s,versao}]] : []));
  }
  function limpar() {const novo=copiaAtiva(); if(novo.size!==dados.size) gravar(novo);}
  return {validar,criar,revogar,trocarVersao,limpar};
}
module.exports={criarSessoes};
