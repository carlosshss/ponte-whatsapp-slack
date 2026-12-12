'use strict';
/**
 * Agentes da ponte: status, reinício e log, para o painel.
 *
 * Cada estação grava o próprio PID em <pasta>/<nome>.pid e o log em <base>/<nome>.log.
 * Assim o painel sabe se está vivo (process.kill(pid, 0)), desde quando e o que escreveu,
 * e consegue reiniciar sem adivinhar qual processo é qual.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const AGENTES = [
  { nome: 'ponte', script: 'ponte.js', arquivo: 'ponte.log', descricao: 'cérebro: WhatsApp, Slack, comandos' },
  { nome: 'zap', script: 'zap.js', arquivo: 'zap.log', descricao: 'estação do WhatsApp' },
  { nome: 'ia', script: 'ia.js', arquivo: 'ia.log', descricao: 'estação de IA' },
  { nome: 'vigia', script: 'vigia.js', arquivo: 'vigia.log', descricao: 'alarme e auto-cura' },
];

function vivo(pid) {
  if (!pid || Number.isNaN(pid)) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/** Lista os processos node com a linha de comando (fonte de verdade dos agentes). */
function processosNode() {
  try {
    if (process.platform === 'win32') {
      const r = require('child_process').spawnSync('powershell', ['-NoProfile', '-Command',
        "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { $_.ProcessId.ToString() + '|' + $_.CommandLine }"],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 });
      return String(r.stdout || '').split(/\r?\n/).filter((l) => l.includes('|')).map((l) => {
        const i = l.indexOf('|');
        return { pid: Number(l.slice(0, i)), cmd: l.slice(i + 1) };
      }).filter((x) => x.pid > 0);
    }
    // Linux/Android (S20): ps do sistema, só as linhas de node
    const r = require('child_process').spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8', timeout: 10000 });
    return String(r.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^(\d+)\s+(.*)$/);
      return m ? { pid: Number(m[1]), cmd: m[2] } : null;
    }).filter((x) => x && x.pid > 0 && /node/.test(x.cmd));
  } catch { return []; }
}

/** O processo cuja linha de comando roda este script (evita confundir ia.js com vigia.js). */
function acharProcesso(script, lista) {
  const rx = new RegExp('(^|[\\s"])' + script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[\\s"])');
  return (lista || processosNode()).find((p) => rx.test(p.cmd)) || null;
}

function criarAgentes({ base = __dirname, portaPonte = 3999, log = () => {}, usarProcessos = true } = {}) {
  const arquivoPid = (nome) => path.join(base, nome + '.pid');
  const pastaDe = (nome) => (nome === 'ponte' ? base : path.join(base, nome));

  function lerPid(nome) {
    try {
      const p = Number(String(fs.readFileSync(path.join(pastaDe(nome), nome + '.pid'), 'utf8')).trim());
      return p > 0 ? p : null;
    } catch { return null; }
  }

  function escreverPid(nome, pid = process.pid) {
    try { fs.mkdirSync(pastaDe(nome), { recursive: true }); fs.writeFileSync(path.join(pastaDe(nome), nome + '.pid'), String(pid)); } catch { /* segue */ }
  }

  function desde(pid) {
    try {
      if (process.platform === 'win32') {
        const r = require('child_process').spawnSync('powershell', ['-NoProfile', '-Command', '(Get-Process -Id ' + pid + ' -ErrorAction SilentlyContinue).StartTime.ToString("o")'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
        const t = String(r.stdout || '').trim();
        return t ? Date.parse(t) : null;
      }
      // Linux/Android: "ps -o lstart=" devolve algo como "Fri Dec 12 09:00:00 2026"
      const r = require('child_process').spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 8000 });
      const t = String(r.stdout || '').trim();
      return t ? Date.parse(t) : null;
    } catch { return null; }
  }

  /** Status de cada agente: vivo, pid, há quanto tempo, porta e log. */
  function listar() {
    const procs = usarProcessos ? processosNode() : [];
    return AGENTES.map((a) => {
      const achado = acharProcesso(a.script, procs);
      const pid = achado ? achado.pid : lerPid(a.nome);
      const ligado = !!pid && vivo(pid);
      const inicio = ligado ? desde(pid) : null;
      const arq = path.join(base, a.arquivo);
      let bytes = 0, modificado = null;
      try { const st = fs.statSync(arq); bytes = st.size; modificado = st.mtimeMs; } catch { /* sem log */ }
      return {
        nome: a.nome, descricao: a.descricao, vivo: ligado, pid,
        haSegundos: inicio ? Math.round((Date.now() - inicio) / 1000) : null,
        log: a.arquivo, logBytes: bytes, logModificado: modificado,
        reiniciavel: a.nome !== 'ponte', // a ponte reinicia pelo botão dela (roda testes antes)
        aviso: a.nome === 'zap' ? 'reiniciar o WhatsApp pode pedir QR de novo' : '',
      };
    });
  }

  /** Últimas linhas do log do agente. */
  function logDe(nome, linhas = 80) {
    const a = AGENTES.find((x) => x.nome === nome);
    if (!a) throw new Error('agente desconhecido');
    const arq = path.join(base, a.arquivo);
    let txt = '';
    try { txt = fs.readFileSync(arq, 'utf8'); } catch { return ''; }
    const l = txt.split(/\r?\n/).filter(Boolean);
    return l.slice(-Math.max(1, Math.min(500, linhas))).join('\n');
  }

  /** Sobe o processo do agente, desanexado, com a saída indo para o log dele. */
  function subir(nome) {
    const a = AGENTES.find((x) => x.nome === nome);
    if (!a || nome === 'ponte') throw new Error('esse agente não sobe por aqui');
    const saida = fs.openSync(path.join(base, a.arquivo), 'a');
    const p = spawn(process.execPath, [a.script], { cwd: base, detached: true, stdio: ['ignore', saida, saida], windowsHide: true });
    p.unref();
    log('agentes: subi ' + nome + ' (pid ' + p.pid + ')');
    return p.pid;
  }

  /** Reinicia um agente: mata o pid (se estiver vivo) e sobe de novo. */
  function reiniciar(nome) {
    const a = AGENTES.find((x) => x.nome === nome);
    if (!a) throw new Error('agente desconhecido');
    if (nome === 'ponte') throw new Error('para reiniciar a ponte use o botão da ponte (ela roda testes antes)');
    const achado = usarProcessos ? acharProcesso(a.script) : null;
    const pid = achado ? achado.pid : (nome === 'ponte' ? null : lerPid(nome));
    if (pid && vivo(pid)) {
      try { process.kill(pid); } catch (e) { log('! agentes: não consegui parar ' + nome + ': ' + e.message); }
      // espera o processo soltar a porta
      const fim = Date.now() + 8000;
      while (vivo(pid) && Date.now() < fim) { try { require('child_process').execSync(process.platform === 'win32' ? 'timeout /t 1 >nul' : 'sleep 1', { windowsHide: true }); } catch { /* segue */ } }
    }
    return subir(nome);
  }

  return { listar, logDe, reiniciar, subir, escreverPid, lerPid, AGENTES };
}

/** Grava o PID do processo atual e devolve um log que também escreve em arquivo. */
function registrar({ base = __dirname, nome, arquivo }) {
  const pidArq = path.join(nome === 'ponte' ? base : path.join(base, nome), nome + '.pid');
  try { fs.mkdirSync(path.dirname(pidArq), { recursive: true }); fs.writeFileSync(pidArq, String(process.pid)); } catch { /* segue */ }
  const arq = path.join(base, arquivo);
  return (texto) => {
    const linha = new Date().toLocaleString('pt-BR') + ' ' + texto;
    try { fs.appendFileSync(arq, linha + '\n'); } catch { /* segue */ }
    console.log(linha);
  };
}

module.exports = { criarAgentes, registrar, processosNode, acharProcesso, AGENTES };
