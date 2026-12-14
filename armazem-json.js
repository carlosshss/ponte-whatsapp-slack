'use strict';
/**
 * M05: leitura e gravação segura dos arquivos JSON pequenos da Ponte (comprovantes, lições, agenda...).
 * O estado principal tem o seu próprio caminho (estado-disco.js); este módulo cobre o resto.
 *
 * Regras:
 *  - gravação atômica com fsync (gravacao-atomica.js): nunca fica meio arquivo;
 *  - antes de trocar, a última versão boa vira `<arquivo>.valido`;
 *  - arquivo ilegível NUNCA é tratado como vazio e sobrescrito: a leitura usa a cópia válida, e a gravação preserva o
 *    arquivo ruim em `<arquivo>.corrompido-<data>` antes de instalar o novo conteúdo;
 *  - `validar` recusa dados com formato errado antes de tocar no disco.
 */

const fs = require('node:fs');
const { gravarAtomico } = require('./gravacao-atomica');

const carimbo = () => new Date().toISOString().replace(/[:.]/g, '-');

function tentarLer(arquivo, validar) {
  let bruto;
  try { bruto = fs.readFileSync(arquivo, 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return { ausente: true }; throw e; }
  try {
    const dados = JSON.parse(bruto);
    if (validar && !validar(dados)) return { invalido: true, bruto };
    return { dados, bruto };
  } catch { return { invalido: true, bruto }; }
}

/** @returns {{dados:any, origem:'arquivo'|'copia'|'padrao', corrompido:boolean}} */
function lerJsonSeguro(arquivo, padrao, { validar = null } = {}) {
  const principal = tentarLer(arquivo, validar);
  if (principal.dados !== undefined) return { dados: principal.dados, origem: 'arquivo', corrompido: false };
  const copia = tentarLer(arquivo + '.valido', validar);
  if (copia.dados !== undefined) return { dados: copia.dados, origem: 'copia', corrompido: !!principal.invalido };
  return { dados: padrao, origem: 'padrao', corrompido: !!principal.invalido };
}

/** Grava com segurança. Devolve o nome do arquivo ruim preservado, se havia um. */
function gravarJsonSeguro(arquivo, dados, { validar = null, indentacao = 1 } = {}) {
  if (validar && !validar(dados)) throw new Error('dados inválidos para ' + require('node:path').basename(arquivo));
  const texto = JSON.stringify(dados, null, indentacao);
  if (texto === undefined) throw new Error('dados não serializáveis');
  let preservado = null;
  const atual = tentarLer(arquivo, validar);
  if (atual.dados !== undefined) {
    gravarAtomico(arquivo + '.valido', atual.bruto);
  } else if (atual.invalido) {
    preservado = arquivo + '.corrompido-' + carimbo();
    try { gravarAtomico(preservado, atual.bruto, { somenteNovo: true }); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  gravarAtomico(arquivo, texto + '\n');
  return preservado ? require('node:path').basename(preservado) : null;
}

module.exports = { lerJsonSeguro, gravarJsonSeguro };
