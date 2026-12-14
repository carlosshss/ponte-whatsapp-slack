'use strict';

const fs = require('node:fs');
const os = require('node:os');

function ler(caminho) {
  try { return fs.readFileSync(caminho, 'utf8').trim(); } catch { return null; }
}
const numerico = (v) => v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;

function recursosProcesso(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return { rss: null, pss: null };
  if (pid === process.pid && process.platform === 'win32') return { rss: process.memoryUsage().rss, pss: null };
  const rss = ler('/proc/' + pid + '/status')?.match(/^VmRSS:\s+(\d+)\s+kB/m)?.[1];
  const pss = ler('/proc/' + pid + '/smaps_rollup')?.match(/^Pss:\s+(\d+)\s+kB/m)?.[1];
  return { rss: rss ? Number(rss) * 1024 : null, pss: pss ? Number(pss) * 1024 : null };
}

function temperatura() {
  const bruta = numerico(ler('/sys/class/power_supply/battery/temp'));
  if (bruta === null) return null;
  const graus = bruta / 10;
  return graus >= -20 && graus <= 100 ? graus : null;
}

function criarDiagnostico({ base, agentes, conexoes, tarefas = () => null }) {
  const historico = [];
  let anterior = null, cache = null;

  function cpu() {
    const cpus = os.cpus();
    const total = cpus.reduce((s, c) => s + Object.values(c.times).reduce((t, v) => t + v, 0), 0);
    const ocioso = cpus.reduce((s, c) => s + c.times.idle, 0);
    const uso = anterior && total > anterior.total
      ? Math.min(100, Math.max(0, 100 - 100 * (ocioso - anterior.ocioso) / (total - anterior.total))) : null;
    anterior = { total, ocioso };
    return uso === null ? null : Math.round(uso);
  }
  function amostrar() {
    const em = Date.now();
    if (cache && em - cache.em < 20000) return cache;
    let disco = null;
    try {
      const x = fs.statfsSync(base);
      disco = { total: x.blocks * x.bsize, livre: x.bavail * x.bsize };
    } catch { /* pode faltar acesso */ }
    let processos = [];
    try { processos = agentes().map((a) => ({ ...a, ...recursosProcesso(a.pid) })); } catch { /* processo encerrou */ }
    let rede = null;
    try { rede = Object.values(os.networkInterfaces()).filter((ips) => ips?.some((i) => !i.internal)).length; } catch { /* Android pode omitir interfaces */ }
    const sample = { em, cpu: cpu(), memoriaLivre: os.freemem(), discoLivre: disco?.livre ?? null, temperatura: temperatura(), rede };
    historico.push(sample);
    if (historico.length > 48) historico.shift();
    let filas = null;
    try { filas = tarefas(); } catch { /* o limitador ainda não subiu */ }
    cache = { ...sample, processos, canais: conexoes(), disco, tarefas: filas };
    return cache;
  }
  return { ler: () => ({ ...amostrar(), historico: historico.slice() }) };
}

module.exports = { criarDiagnostico };
