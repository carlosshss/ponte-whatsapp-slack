'use strict';
// Lista das telas do painel (aba/seção) usada pela conferência visual. Mantida a partir de DESTINOS em painel-web/app*.js.
const fonte = require('./painel-web-fonte').lerAppWeb();
const bloco = fonte.match(/const DESTINOS = \{([\s\S]*?)\n\};/);
const destinos = ['hoje', 'busca'];
if (bloco) {
  const re = /(\w+):\s*\[([^\]]*)\]/g; let m;
  while ((m = re.exec(bloco[1]))) {
    const partes = m[2].split(',').map((s) => s.trim().replace(/['"]/g, '')).filter(Boolean);
    if (m[1] === 'busca') continue;
    if (!destinos.includes(m[1])) destinos.push(m[1]);
    for (const p of partes) destinos.push(m[1] + '/' + p);
  }
}
module.exports = [...new Set(destinos)];
