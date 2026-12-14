'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function sincronizarPasta(pasta) {
  if (process.platform === 'win32') return;
  const fd = fs.openSync(pasta, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function publicarNovo(tmp, arquivo) {
  try { fs.linkSync(tmp, arquivo); }
  catch (e) {
    if (!['EACCES', 'EPERM', 'ENOSYS', 'EXDEV', 'EOPNOTSUPP', 'ENOTSUP'].includes(e.code)) throw e;
    // Alguns volumes do Android recusam hardlinks. A trava mantém a operação "somente novo" entre processos.
    const trava = arquivo + '.criacao';
    try { fs.mkdirSync(trava, { mode: 0o700 }); }
    catch (falha) {
      if (falha.code === 'EEXIST' && !fs.existsSync(arquivo)) {
        throw Object.assign(new Error('criação em andamento'), { code: 'EBUSY' });
      }
      throw falha;
    }
    try {
      try {
        fs.lstatSync(arquivo);
        throw Object.assign(new Error('arquivo já existe'), { code: 'EEXIST' });
      } catch (falha) { if (falha.code !== 'ENOENT') throw falha; }
      fs.renameSync(tmp, arquivo);
    } finally {
      fs.rmdirSync(trava);
    }
  }
}

function gravarAtomico(arquivo, dados, { somenteNovo = false } = {}) {
  const tmp = arquivo + '.' + randomUUID() + '.tmp';
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, dados);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    if (somenteNovo) publicarNovo(tmp, arquivo);
    else fs.renameSync(tmp, arquivo);
    try { sincronizarPasta(path.dirname(arquivo)); }
    catch (e) { e.instalado = true; throw e; }
  } finally {
    if (fd !== undefined) {
      try { fs.unlinkSync(tmp); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  }
}

module.exports = { gravarAtomico, sincronizarPasta };
