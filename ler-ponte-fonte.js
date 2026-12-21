'use strict';
const fs = require('node:fs');
const path = require('node:path');

function arquivosPonte() {
  return ['ponte.js', ...fs.readdirSync(__dirname).filter(nome => /^ponte-.*\.js$/.test(nome)).sort()];
}

function lerPonteFonte() {
  return arquivosPonte().map(nome => fs.readFileSync(path.join(__dirname, nome), 'utf8')).join('\n');
}

module.exports = { arquivosPonte, lerPonteFonte };
