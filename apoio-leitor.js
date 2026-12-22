'use strict';
// Liga e desliga o leitor de mentira (apoio-leitor-falso.js) numa pasta temporária. Todo processo iniciado aqui é encerrado no fim.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
async function ate(cond, oque, ms = 20000) {
  const fim = Date.now() + ms;
  for (;;) { const v = await cond(); if (v) return v; if (Date.now() > fim) throw new Error('não aconteceu: ' + oque); await dormir(15); }
}
/** Um horário daqui a 2 horas: nenhuma leitura automática dispara durante o teste, seja qual for a hora em que ele roda. */
const longe = () => [new Date(Date.now() + 2 * 3600000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })];
async function comLeitor(fn, { horarios = { mercados: longe(), lojas: longe() } } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-leitor-')), filhos = [], em = (f) => path.join(base, f);
  const celular = () => { try { return fs.readFileSync(em('celular.log'), 'utf8').trim().split('\n').map((l) => l.replace(/^\d+ /, '')); } catch { return []; } };
  if (horarios) { fs.mkdirSync(em('leitor')); fs.writeFileSync(em('leitor/estado.json'), JSON.stringify({ horarios })); }
  async function ligar({ porta = 0 } = {}) {
    const p = spawn(process.execPath, [path.join(__dirname, 'apoio-leitor-falso.js'), base], { env: { ...process.env, PORTA: String(porta), NODE_TEST_CONTEXT: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    filhos.push(p);
    let erro = '', saida = '';
    p.stderr.on('data', (d) => { erro += d; });
    const fim = new Promise((ok) => p.once('exit', (c, s) => ok(c ?? s)));
    const real = await new Promise((ok, falha) => {
      p.stdout.on('data', (d) => { saida += d; if (saida.includes('\n')) ok(Number(saida)); });
      fim.then((c) => falha(new Error(`o leitor não ligou (${c}): ${erro}`)));
    });
    const url = 'http://127.0.0.1:' + real, token = fs.readFileSync(em('leitor/token.txt'), 'utf8').trim();
    const cru = (rota, o = {}) => fetch(url + rota, { ...o, headers: { 'x-token': token } });
    const pedir = async (rota, corpo) => (await cru(rota, corpo ? { method: 'POST', body: JSON.stringify(corpo) } : {})).json();
    return { url, token, porta: real, pid: p.pid, cru, pedir, vivo: () => p.exitCode === null && p.signalCode === null, sinal: (s) => p.kill(s), matar: () => { p.kill('SIGKILL'); return fim; },
      morreu: () => Promise.race([fim, dormir(20000).then(() => { throw new Error('o leitor não encerrou'); })]),
      resultados: (pronto) => ate(async () => { const r = (await pedir('/resultados?desde=0')).resultados; return pronto(r) ? r : null; }, 'resultados do leitor') };
  }
  try { return await fn({ base, em, ligar, celular, filhos, viu: (linha) => ate(() => celular().includes(linha), linha) }); }
  finally {
    for (const p of filhos) if (p.exitCode === null && p.signalCode === null) { p.kill('SIGKILL'); await new Promise((ok) => p.once('exit', ok)); }
    fs.rmSync(base, { recursive: true, force: true });
  }
}
module.exports = { comLeitor, longe, dormir, ate };
