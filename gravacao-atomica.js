'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function sincronizarPasta(pasta) {
  if (process.platform === 'win32') return;
  const fd = fs.openSync(pasta, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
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
    if (!somenteNovo) fs.renameSync(tmp, arquivo);
    else {
      try { fs.linkSync(tmp, arquivo); }
      catch (e) {
        // Alguns sistemas de arquivos do Android não deixam criar hardlink (EACCES/EPERM/ENOSYS).
        // Confere a existência e renomeia, que continua atômico (T-0041).
        if (!['EACCES', 'EPERM', 'ENOSYS', 'EXDEV', 'EOPNOTSUPP'].includes(e.code)) throw e;
        if (fs.existsSync(arquivo)) throw Object.assign(new Error('arquivo já existe: ' + arquivo), { code: 'EEXIST' });
        fs.renameSync(tmp, arquivo);
      }
    }
    sincronizarPasta(path.dirname(arquivo));
  } finally {
    if (fd !== undefined) {
      try { fs.unlinkSync(tmp); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  }
}

module.exports = { gravarAtomico, sincronizarPasta };
