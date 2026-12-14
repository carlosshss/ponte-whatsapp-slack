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
    if (somenteNovo) fs.linkSync(tmp, arquivo);
    else fs.renameSync(tmp, arquivo);
    sincronizarPasta(path.dirname(arquivo));
  } finally {
    if (fd !== undefined) {
      try { fs.unlinkSync(tmp); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  }
}

module.exports = { gravarAtomico, sincronizarPasta };
