'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { gravarAtomico } = require('./gravacao-atomica');

const VERSAO = 1;
const objeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function validarEstado(dados) {
  const estado = JSON.parse(dados);
  if (!objeto(estado) || (estado.versaoEsquema !== undefined && estado.versaoEsquema !== VERSAO)) {
    throw new Error('Formato ou versão de estado incompatível');
  }
  for (const chave of ['canais', 'ultimoWaTs', 'vistos', 'novos']) {
    if (estado[chave] !== undefined && !objeto(estado[chave])) throw new Error('Estado inválido em ' + chave);
  }
  if (estado.vistos && Object.values(estado.vistos).some((ids) => !Array.isArray(ids))) {
    throw new Error('Estado inválido em vistos');
  }
  if (estado.slackProcessadas !== undefined && !Array.isArray(estado.slackProcessadas)) {
    throw new Error('Estado inválido em slackProcessadas');
  }
  return estado;
}

function abrirEstado(arquivo, padrao) {
  const anterior = arquivo + '.valido';
  let ultimo;
  try {
    ultimo = fs.readFileSync(arquivo, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT' || fs.existsSync(anterior)) throw e;
  }
  const estado = { ...padrao, ...(ultimo === undefined ? {} : validarEstado(ultimo)) };
  function gravar() {
    const atual = JSON.stringify({ ...estado, versaoEsquema: VERSAO });
    validarEstado(atual);
    // Não sobrescreve uma edição concorrente ou corrupção detectada durante a execução.
    let existente;
    try { existente = fs.readFileSync(arquivo, 'utf8'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (existente !== ultimo) throw new Error('Estado alterado fora da ponte. Gravação bloqueada.');
    if (atual === ultimo) return;
    if (ultimo !== undefined) gravarAtomico(anterior, ultimo);
    gravarAtomico(arquivo, atual);
    ultimo = atual;
  }
  return { estado, gravar };
}

function recuperar(arquivo) {
  const dados = fs.readFileSync(arquivo + '.valido', 'utf8');
  validarEstado(dados);
  let original;
  try { original = fs.readFileSync(arquivo); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (original && original.equals(Buffer.from(dados))) return null;
  const preservado = arquivo + '.anterior-' + new Date().toISOString().replace(/[:.]/g, '-');
  if (original) gravarAtomico(preservado, original, { somenteNovo: true });
  gravarAtomico(arquivo, dados);
  return original ? path.basename(preservado) : null;
}

module.exports = { abrirEstado, validarEstado };

if (require.main === module) {
  const arquivo = path.join(__dirname, 'estado.json');
  try {
    if (process.argv[2] === 'verificar') {
      for (const nome of [arquivo, arquivo + '.valido']) {
        try {
          validarEstado(fs.readFileSync(nome, 'utf8'));
          console.log(path.basename(nome) + ' válido');
        } catch (e) { console.log(path.basename(nome) + ' indisponível: ' + e.message); process.exitCode = 1; }
      }
    } else if (process.argv[2] === 'recuperar' && process.argv[3] === '--ponte-parada') {
      const preservado = recuperar(arquivo);
      console.log('Recuperação registrada em ' + new Date().toISOString() + (preservado ? '. Original preservado em ' + preservado : ''));
    } else {
      console.log('Uso: node estado-disco.js verificar | recuperar --ponte-parada');
      process.exitCode = 1;
    }
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
