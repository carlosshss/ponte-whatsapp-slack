'use strict';
/**
 * O registro do que o leitor já leu: um arquivo por dia em leitor/resultados/, uma linha por resultado, numerada (n).
 * Só cresce. Quem consome guarda o último n aplicado e pede "desde N"; cair no meio de uma escrita perde só a linha pela metade.
 * `serie` identifica o registro: se a pasta for apagada, a série muda e quem consome sabe que o n recomeçou.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const horaSp = require('./hora-sp');

const LIMITES = { dias: 14, lote: 40, bytes: 2 * 1024 * 1024 };

function criarResultados({ pasta, agora = Date.now, log = () => {}, limites = {} }) {
  const l = { ...LIMITES, ...limites };
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const arqSerie = path.join(pasta, 'serie.txt');
  let serie = '';
  try { serie = fs.readFileSync(arqSerie, 'utf8').trim(); } catch { /* primeira vez */ }
  if (!serie) { serie = randomBytes(6).toString('hex'); fs.writeFileSync(arqSerie, serie, { mode: 0o600 }); }
  const dias = () => fs.readdirSync(pasta).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort();

  /** Onde está cada resultado: [{ n, arq, ini, tam }], em ordem. */
  let indice = [];
  for (const arq of dias()) {
    const caminho = path.join(pasta, arq), buf = fs.readFileSync(caminho);
    let ini = 0;
    for (let fim; (fim = buf.indexOf(10, ini)) >= 0; ini = fim + 1) {
      const n = Number(/^\{"n":(\d+),/.exec(buf.toString('latin1', ini, Math.min(fim, ini + 24)))?.[1]);
      if (n > (indice.at(-1)?.n || 0)) indice.push({ n, arq, ini, tam: fim - ini });
    }
    if (ini < buf.length) { log(`! leitor: ${arq}: linha cortada no fim, descartada`); fs.truncateSync(caminho, ini); }
  }
  let ultimo = indice.at(-1)?.n || 0;

  function limpar() {
    const corte = horaSp.somarDias(horaSp.dia(agora()), -l.dias) + '.jsonl';
    for (const arq of dias()) if (arq < corte) { fs.rmSync(path.join(pasta, arq), { force: true }); indice = indice.filter((x) => x.arq !== arq); }
  }
  /** Grava e só então devolve o número: depois disso o resultado não se perde. */
  function registrar(ev) {
    const arq = horaSp.dia(agora()) + '.jsonl', caminho = path.join(pasta, arq), n = ultimo + 1;
    const linha = Buffer.from(JSON.stringify({ n, em: agora(), ...ev }) + '\n');
    const novo = !fs.existsSync(caminho);
    const fd = fs.openSync(caminho, 'a', 0o600);
    let ini;
    try {
      ini = fs.fstatSync(fd).size;
      try { fs.writeSync(fd, linha); fs.fsyncSync(fd); }
      catch (e) { try { fs.ftruncateSync(fd, ini); } catch { /* a linha cortada sai na próxima abertura */ } throw e; }
    } finally { fs.closeSync(fd); }
    ultimo = n;
    indice.push({ n, arq, ini, tam: linha.length - 1 });
    if (novo) limpar();
    return n;
  }
  function ler(x) {
    const fd = fs.openSync(path.join(pasta, x.arq), 'r');
    try { const b = Buffer.alloc(x.tam); fs.readSync(fd, b, 0, x.tam, x.ini); return JSON.parse(b.toString('utf8')); } finally { fs.closeSync(fd); }
  }
  /** Os resultados depois de n, em ordem; um lote de cada vez. */
  function desde(n) {
    const saida = [];
    let bytes = 0;
    for (const x of indice) {
      if (x.n <= n) continue;
      if (saida.length && (saida.length >= l.lote || bytes + x.tam > l.bytes)) break;
      saida.push(ler(x)); bytes += x.tam;
    }
    return saida;
  }
  /** Passa pelos resultados a partir de um instante, um por vez, sem segurar todos na memória. */
  function recentes(em, fn) {
    const dia = horaSp.dia(em) + '.jsonl';
    for (const x of indice) if (x.arq >= dia) { const ev = ler(x); if (ev.em >= em) fn(ev); }
  }
  return { serie, registrar, desde, recentes, ultimo: () => ultimo, adiantar: (n) => { ultimo = Math.max(ultimo, n || 0); } };
}
module.exports = { criarResultados };
