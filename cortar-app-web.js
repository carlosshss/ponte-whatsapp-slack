'use strict';
// Corta painel-web/app.js em vários arquivos por ÂNCORAS (regex de início de linha), sem reescrever nada: só copia faixas de linhas.
// Uso: node cortar-app-web.js [app.js de origem] [pasta de destino]   (padrão: painel-web/app.js -> painel-web/)
// Aborta, sem gravar nada, se alguma âncora faltar ou estiver fora de ordem. Os arquivos 2 em diante começam com 'use strict';
// (a concatenação sem essas linhas é idêntica ao original: ver painel-web-fonte.js). O último, app.js, só é escrito se a origem for outra pasta.
const fs = require('fs'), path = require('path');

const ANCORAS = [
  ['app-nucleo', null],
  ['app-dinheiro', /^\/\/ ---------- Dinheiro ----------/],
  ['app-casa', /^\/\/ ---------- Casa ----------/],
  ['app-ofertas', /^\/\/ ---------- Casa: faturas e pedidos/],
  ['app-compras', /^let painelCompras = /],
  ['app-arvore', /^\/\/ ---------- Melhorias ----------/],
  ['app-robo', /^\/\/ ---------- Robô ----------/],
  ['app-chat', /^\/\/ ---------- Chat ----------/],
  ['app-aspirador', /^\/\/ ---------- tela ----------/],
  ['app-extrato', /^const telas = /],
  ['app', /^function marcaPainel/],
];

function cortar(texto) {
  const linhas = texto.split('\n');
  if (linhas[linhas.length - 1] === '') linhas.pop();
  let de = 0;
  const inicios = ANCORAS.map(([nome, re], i) => {
    if (!re) return 0;
    const k = linhas.findIndex((l, n) => n > de && re.test(l));
    if (k < 0) {
      const fora = linhas.findIndex((l) => re.test(l));
      throw new Error(`âncora ${nome} ${re} ${fora < 0 ? 'não encontrada' : `fora de ordem (linha ${fora + 1}, antes da âncora anterior)`}`);
    }
    de = k;
    return k;
  });
  return ANCORAS.map(([nome], i) => {
    const fim = i + 1 < ANCORAS.length ? inicios[i + 1] : linhas.length;
    return { nome, de: inicios[i] + 1, ate: fim, texto: (i === 0 ? '' : "'use strict';\n") + linhas.slice(inicios[i], fim).join('\n') + '\n' };
  });
}

if (require.main === module) {
  const origem = path.resolve(process.argv[2] || path.join(__dirname, 'painel-web', 'app.js'));
  const destino = path.resolve(process.argv[3] || path.join(__dirname, 'painel-web'));
  const partes = cortar(fs.readFileSync(origem, 'utf8'));
  fs.mkdirSync(destino, { recursive: true });
  for (const p of partes) {
    fs.writeFileSync(path.join(destino, p.nome + '.js'), p.texto);
    console.log(p.nome.padEnd(14), 'linhas', String(p.de).padStart(5), '-', String(p.ate).padStart(5), '=', p.ate - p.de + 1);
  }
}
module.exports = { cortar, ANCORAS };
