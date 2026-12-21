'use strict';
// Lê o código do painel como um texto só: os <script src="/app*.js"> do painel-web/index.html, na ordem, concatenados.
// Os arquivos do painel são scripts clássicos que dividem o mesmo escopo; cada um (menos o primeiro) começa com 'use strict';
// acrescentado pelo corte, e esta linha sai aqui para a concatenação ficar idêntica ao app.js de antes da divisão.
// Usado pelos testes que conferem o código real do painel e por painel-web-destinos.js.
const fs = require('fs'), path = require('path');
const PASTA = path.join(__dirname, 'painel-web');
const USO_ESTRITO = "'use strict';\n";

function arquivosAppWeb() {
  const html = fs.readFileSync(path.join(PASTA, 'index.html'), 'utf8');
  const nomes = [...html.matchAll(/<script\b[^>]*\bsrc="\/(app[\w-]*\.js)"/g)].map((m) => m[1]);
  if (!nomes.length) throw new Error('index.html sem <script src="/app*.js">');
  return nomes;
}

function lerAppWeb() {
  return arquivosAppWeb().map((nome, i) => {
    const texto = fs.readFileSync(path.join(PASTA, nome), 'utf8');
    return i > 0 && texto.startsWith(USO_ESTRITO) ? texto.slice(USO_ESTRITO.length) : texto;
  }).join('');
}

module.exports = { lerAppWeb, arquivosAppWeb };
