'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { cifrar, decifrar } = require('./cripto');
const { gravarAtomico } = require('./gravacao-atomica');

const VALIDADE = 24 * 3600000;
const MAX = 20 * 1024 * 1024;

function criarArquivosDePedidos(pasta, { agora = Date.now } = {}) {
  const senha = process.env.PONTE_SENHA;
  if (!pasta || !senha) return null;
  const arquivo = (id) => {
    if (!/^W[1-9]\d*$/.test(id)) throw new Error('Pedido inválido.');
    return path.join(pasta, id + '.enc');
  };
  function ler(id) {
    const f = arquivo(id);
    try {
      const st = fs.statSync(f);
      if (!st.isFile() || st.size > MAX * 1.4 || agora() >= st.mtimeMs + VALIDADE) return null;
      return JSON.parse(decifrar(fs.readFileSync(f), senha).toString('utf8'));
    } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  function remover(id) { fs.rmSync(arquivo(id), { force: true }); }
  function limparVencidos() {
    if (!fs.existsSync(pasta)) return;
    for (const nome of fs.readdirSync(pasta)) {
      if (!/^W[1-9]\d*\.enc$/.test(nome)) continue;
      const f = path.join(pasta, nome);
      try { if (agora() >= fs.statSync(f).mtimeMs + VALIDADE) fs.rmSync(f, { force: true }); }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  }
  function gravar(id, dados) {
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    limparVencidos();
    const protegido = cifrar(Buffer.from(JSON.stringify(dados)), senha);
    if (protegido.length > MAX * 1.4) throw new Error('Arquivo de pedido acima do limite de recuperação.');
    gravarAtomico(arquivo(id), protegido);
    return prazo(id);
  }
  function prazo(id) {
    try {
      const st = fs.statSync(arquivo(id));
      return st.isFile() && st.size <= MAX * 1.4 ? st.mtimeMs + VALIDADE : null;
    } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  return { ler, gravar, remover, limparVencidos, prazo };
}

module.exports = { criarArquivosDePedidos, VALIDADE };
