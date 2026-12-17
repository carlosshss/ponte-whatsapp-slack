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
  let falha = null, gravacaoIncerta = false;

  function gravar() {
    try {
      if (gravacaoIncerta) throw Object.assign(new Error('A última gravação precisa de verificação.'), { code: 'ESTADO_INCERTO' });
      const atual = JSON.stringify({ ...estado, versaoEsquema: VERSAO });
      validarEstado(atual);
      // Não sobrescreve uma edição concorrente ou corrupção detectada durante a execução.
      let existente;
      try { existente = fs.readFileSync(arquivo, 'utf8'); }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (existente !== ultimo) throw Object.assign(new Error('Estado alterado fora da ponte. Gravação bloqueada.'), { code: 'ESTADO_ALTERADO' });
      if (atual === ultimo) return;
      // Só grava quando algo mudou; o painel mostra o horário real da fonte (esta gravação).
      estado.salvoEm = Date.now();
      const comHora = JSON.stringify({ ...estado, versaoEsquema: VERSAO });
      if (ultimo !== undefined) gravarAtomico(anterior, ultimo);
      try { gravarAtomico(arquivo, comHora); }
      catch (e) {
        // A troca do arquivo ocorreu, mas a durabilidade da última versão ainda não está confirmada.
        if (e.instalado) { gravacaoIncerta = true; e.code = 'ESTADO_INCERTO'; }
        throw e;
      }
      ultimo = comHora;
      falha = null;
    } catch (e) {
      const rotulos = {
        ENOSPC: 'Sem espaço para gravar o estado', EDQUOT: 'Limite de armazenamento atingido',
        EROFS: 'Armazenamento em somente leitura', EACCES: 'Gravação sem permissão', EPERM: 'Gravação sem permissão',
        ESTADO_ALTERADO: 'O estado foi alterado fora da Ponte', ESTADO_INCERTO: 'A última gravação precisa de verificação',
      };
      falha = { codigo: Object.hasOwn(rotulos, e.code || '') ? e.code : 'ERRO_IO',
        motivo: rotulos[e.code] || 'Não foi possível gravar o estado', desde: falha?.desde || Date.now() };
      throw e;
    }
  }
  const status = () => falha ? { gravavel: false, ...falha } : { gravavel: true };
  return { estado, gravar, status };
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

function servirModoDegradado(arquivo, porta, log) {
  const resposta = () => {
    let copiaValida = false;
    try { validarEstado(fs.readFileSync(arquivo + '.valido', 'utf8')); copiaValida = true; } catch { /* operador verifica a cópia */ }
    return { ok: false, modo: 'degradado', whatsapp: 'desconectado', slack: 'desconectado',
      motivo: 'Estado indisponível', copiaValida, verificar: 'node estado-disco.js verificar' };
  };
  const servidor = require('node:http').createServer((req, res) => {
    const consulta = req.method === 'GET' && req.url === '/status';
    res.writeHead(consulta ? 503 : req.method === 'GET' ? 404 : 405, {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(consulta ? resposta() : { erro: 'Use GET /status' }));
  });
  servidor.on('error', () => { log('! estado: diagnóstico local indisponível'); process.exitCode = 2; });
  servidor.listen(porta, '127.0.0.1');
}

module.exports = { abrirEstado, validarEstado, servirModoDegradado };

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
