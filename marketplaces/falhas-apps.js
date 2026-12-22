'use strict';
/**
 * Prova da falha de leitura: a última foto e a árvore da tela, para achar a causa depois.
 * Fica numa pasta própria dentro dos logs (fora do Git), com teto de arquivos e de dias. Nunca lança.
 */
const fs = require('node:fs');
const path = require('node:path');

const LIMITES = { maxArquivos: 20, dias: 7, intervalo: 30 * 60000 };

function criarFalhasApps({ pasta = null, agora = Date.now, log = () => {}, limites = {} } = {}) {
  const l = { ...LIMITES, ...limites };
  const listar = () => {
    try { return fs.readdirSync(pasta).map((nome) => ({ nome, em: Number((/^(\d{13})-/.exec(nome) || [])[1]) || 0 })).filter((f) => f.em).sort((a, b) => b.em - a.em || a.nome.localeCompare(b.nome)); }
    catch { return []; }
  };
  function limpar() {
    listar().forEach((f, i) => { if (i >= l.maxArquivos || agora() - f.em > l.dias * 86400000) try { fs.unlinkSync(path.join(pasta, f.nome)); } catch { /* já saiu */ } });
  }
  /**
   * Guarda { png, xml } da falha e devolve o nome (sem extensão) ou null. A mesma falha do mesmo app não é
   * gravada de novo por meia hora: 24 itens que falham igual não apagam a prova dos outros apps.
   */
  function guardar({ loja, codigo, png = null, xml = '' }) {
    try {
      if (!pasta || !fs.existsSync(path.dirname(pasta))) return null; // só onde a pasta de logs já existe
      const fim = `-${loja}-${codigo}`;
      if (listar().some((f) => f.nome.replace(/\.\w+$/, '').endsWith(fim) && agora() - f.em < l.intervalo)) return null;
      if (!(png && png.length) && !xml) return null;
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      const nome = `${agora()}${fim}`;
      if (xml) fs.writeFileSync(path.join(pasta, nome + '.xml'), xml, { mode: 0o600 });
      if (png && png.length) fs.writeFileSync(path.join(pasta, nome + '.png'), png, { mode: 0o600 });
      limpar();
      return nome;
    } catch (e) { log('! apps: não guardei a prova da falha: ' + e.message); return null; }
  }
  return { guardar, limpar, listar };
}
module.exports = { criarFalhasApps, LIMITES };
