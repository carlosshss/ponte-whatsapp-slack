'use strict';
/**
 * Ligar, vigiar e trocar a versão do leitor separado (leitor.js) sem mexer na Ponte. Usado pelo vigia (a cada minuto), pelo
 * publicador (s20/aplicar.js) e pelo s20/iniciar.sh: node leitor-troca.js subir
 *
 * Só liga com "leitorSeparado": true no config.json. Tudo em leitor/:
 *   processo.json   { pid, nasceu, porta }, escrito pelo leitor ao ligar
 *   troca.json      { commit, em, tentativas, confirmada }: a versão nova que ainda precisa provar que liga
 *   anterior/       cópia dos arquivos do leitor da última versão, guardada antes de cada troca
 *   usar-anterior   existe quando a versão nova não ligou: quem liga usa a cópia, até a próxima publicação
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { nascimento, vivo } = require('./tela-trava');

const PORTA = 3992, TENTATIVAS = 3;
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };
const ligado = (base) => lerJson(path.join(base, 'config.json'))?.leitorSeparado === true;

/** Os arquivos que o leitor carrega (são estes que, mudando, pedem o reinício dele). [] se a pasta não tem leitor. */
function arvore(base) {
  const vistos = new Set();
  (function andar(arq) {
    if (vistos.has(arq) || !fs.existsSync(path.join(base, arq))) return;
    vistos.add(arq);
    for (const [, ref] of fs.readFileSync(path.join(base, arq), 'utf8').matchAll(/\brequire\s*\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g)) {
      const alvo = path.posix.join(path.posix.dirname(arq), ref);
      andar(/\.js(on)?$/.test(alvo) ? alvo : alvo + '.js');
    }
  })('leitor.js');
  return [...vistos];
}

function criarTroca({ base, log = () => {}, esperas = {} }) {
  const e = { resposta: 4000, sair: 10000, ligar: 20000, passo: 250, ...esperas };
  const em = (f) => path.join(base, 'leitor', f);
  const gravar = (f, dados) => { fs.writeFileSync(em(f + '.novo'), JSON.stringify(dados), { mode: 0o600 }); fs.renameSync(em(f + '.novo'), em(f)); };
  const usandoAnterior = () => fs.existsSync(em('usar-anterior')) && fs.existsSync(em('anterior/leitor.js'));
  /** O processo do leitor, se é ele mesmo (número reaproveitado não conta). */
  function processo() {
    const p = lerJson(em('processo.json'));
    return p && p.pid > 0 && vivo(p.pid) && (!p.nasceu || nascimento(p.pid) === p.nasceu) ? p : null;
  }
  async function pedir(rota, corpo) {
    try {
      const r = await fetch(`http://127.0.0.1:${processo()?.porta || PORTA}${rota}`, { signal: AbortSignal.timeout(e.resposta),
        headers: { 'x-token': fs.readFileSync(em('token.txt'), 'utf8').trim(), connection: 'close' }, ...(corpo ? { method: 'POST', body: JSON.stringify(corpo) } : {}) });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  }
  const saude = async () => { const s = await pedir('/saude'); return s && s.ok ? s : null; };
  /** Liga o leitor (o segundo sai sozinho: a porta é uma só). */
  function subir() {
    fs.mkdirSync(path.join(base, 'leitor'), { recursive: true, mode: 0o700 });
    const script = usandoAnterior() ? em('anterior/leitor.js') : path.join(base, 'leitor.js');
    const arqLog = path.join(base, 's20', 'logs', 'leitor.log');
    let saida = 'ignore';
    try { if (fs.existsSync(arqLog) && fs.statSync(arqLog).size > 5e6) fs.renameSync(arqLog, arqLog + '.1'); saida = fs.openSync(arqLog, 'a'); } catch { /* sem pasta de logs */ }
    const p = spawn(process.execPath, [script], { cwd: base, detached: true, stdio: ['ignore', saida, saida], windowsHide: true, env: { ...process.env, LEITOR_BASE: base } });
    p.on('error', (erro) => log('! leitor: não consegui ligar: ' + erro.message));
    p.unref();
    if (typeof saida === 'number') fs.closeSync(saida);
    return p.pid;
  }
  function voltar(motivo) {
    if (!fs.existsSync(em('anterior/leitor.js'))) { log(`! leitor: ${motivo}, e não há versão anterior guardada`); return false; }
    fs.writeFileSync(em('usar-anterior'), motivo + '\n');
    log(`! leitor: ${motivo}; voltei para a anterior, sem mexer na Ponte`);
    return true;
  }
  const confirmar = (s) => { const t = lerJson(em('troca.json')); if (t && !t.confirmada && !usandoAnterior() && s.desde >= t.em) gravar('troca.json', { ...t, confirmada: true }); };

  let calado = 0;
  /** Uma volta do vigia: responde? está travado? morreu? A versão nova que não liga em 3 tentativas dá lugar à anterior. */
  async function cuidar() {
    if (!ligado(base)) return { ligado: false };
    const s = await saude();
    if (s) { calado = 0; confirmar(s); return { ligado: true, vivo: true }; }
    const p = processo();
    if (p && ++calado < 3) return { ligado: true, vivo: false }; // pode estar ligando
    if (p) { log('! vigia: leitor sem responder há 3 minutos; encerrando para religar'); try { process.kill(p.pid, 'SIGKILL'); } catch { /* saiu agora */ } }
    calado = 0;
    const t = lerJson(em('troca.json'));
    if (t && !t.confirmada && !usandoAnterior()) {
      if (t.tentativas >= TENTATIVAS) voltar(`a versão ${t.commit} não ligou em ${TENTATIVAS} tentativas`);
      else gravar('troca.json', { ...t, tentativas: t.tentativas + 1 });
    }
    log('vigia: ligando o leitor dos apps');
    subir();
    return { ligado: true, vivo: false, subiu: true };
  }

  /** Antes de trocar os arquivos: guarda os que estão em uso. Se a versão em uso já é a cópia, ela continua valendo. */
  function guardarAnterior() {
    if (usandoAnterior() || !fs.existsSync(path.join(base, 'leitor.js'))) return false;
    fs.rmSync(em('anterior.novo'), { recursive: true, force: true });
    for (const f of arvore(base)) { const d = path.join(em('anterior.novo'), f); fs.mkdirSync(path.dirname(d), { recursive: true, mode: 0o700 }); fs.copyFileSync(path.join(base, f), d); }
    fs.rmSync(em('anterior'), { recursive: true, force: true });
    fs.renameSync(em('anterior.novo'), em('anterior'));
    return true;
  }
  async function ate(cond, ms) { for (const fim = Date.now() + ms; Date.now() < fim; await dormir(e.passo)) { const v = await cond(); if (v) return v; } return null; }
  /**
   * Depois de trocar os arquivos: pede ao leitor que saia quando puder. Lendo, não espera: o vigia liga a versão nova quando ele
   * sair. Parado, troca agora e confere. Devolve a frase para o registro da publicação; nunca lança.
   */
  async function trocar(commit) {
    try {
      fs.mkdirSync(path.join(base, 'leitor'), { recursive: true, mode: 0o700 });
      gravar('troca.json', { commit, em: Date.now(), tentativas: 0, confirmada: false });
      fs.rmSync(em('usar-anterior'), { force: true });
      const r = await pedir('/reiniciar-quando-puder', { motivo: 'versão ' + commit });
      if (r && !r.agora) return `leitor: a versão nova entra na próxima pausa (${r.lendo || 'lendo agora'}); a leitura não foi interrompida`;
      if (!r && processo()) return 'leitor: não respondeu ao pedido de troca; o vigia cuida dele';
      if (!(await ate(() => !processo(), e.sair))) return 'leitor: ainda está saindo; o vigia liga a versão nova';
      subir();
      const s = await ate(saude, e.ligar);
      if (s) { confirmar(s); return 'leitor: versão nova no ar'; }
      const p = processo();
      if (p) process.kill(p.pid, 'SIGKILL');
      if (!voltar(`a versão ${commit} não ligou`)) return 'leitor: a versão nova não ligou e não há anterior guardada';
      subir();
      return (await ate(saude, e.ligar)) ? 'leitor: a versão nova não ligou; a anterior está no ar e a Ponte não foi mexida' : 'ATENÇÃO: leitor: nem a versão anterior ligou; o vigia continua tentando';
    } catch (erro) { return 'ATENÇÃO: leitor: a troca de versão falhou: ' + erro.message; }
  }
  return { cuidar, guardarAnterior, trocar, subir, saude, processo };
}
module.exports = { criarTroca, arvore, ligado };

if (require.main === module && process.argv[2] === 'subir' && ligado(__dirname)) {
  const t = criarTroca({ base: __dirname, log: console.log }), p = t.processo();
  console.log(p ? `leitor já está rodando (pid ${p.pid})` : `leitor subiu (pid ${t.subir()})`);
}
