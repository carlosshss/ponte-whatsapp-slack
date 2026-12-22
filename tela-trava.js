'use strict';
/**
 * Trava da tela do celular: um processo por vez usa o adb. Fica num arquivo (leitor/tela.trava), então vale entre a
 * Ponte, o leitor e os testes manuais. Dentro de um processo quem organiza a vez é o próprio apps-celular.
 *
 * Arquivo: { chave, quem, pid, nasceu, sinal, tela: { modo, brilho, prazo } | null }
 *   nasceu = hora em que o processo nasceu (/proc/<pid>/stat): número de processo reaproveitado não engana.
 *   sinal  = último sinal de vida, a cada 15 s.
 *   tela   = os ajustes do dono antes da leitura. Quem assume uma trava velha devolve estes ajustes primeiro.
 * É velha quando o processo morreu, quando o número foi reaproveitado ou quando está há 2 minutos sem sinal.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const LIMITES = { sinal: 15000, semSinal: 120000, espera: 40 * 60000, passo: 2000, criando: 30000 };

/** Hora de nascimento do processo, no relógio do próprio Linux. null = não deu para saber. */
function nascimento(pid) {
  try {
    const t = fs.readFileSync(`/proc/${pid}/stat`, 'latin1');
    return t.slice(t.lastIndexOf(')') + 2).split(' ')[19] || null; // campo 22; o nome do programa pode ter espaço
  } catch { return null; }
}
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function criarTravaDaTela({ arquivo, quem = path.basename(process.argv[1] || 'node', '.js'), agora = Date.now, limites = {}, log = () => {}, dormir = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const l = { ...LIMITES, ...limites };
  let minha = null, timer = null;
  const ler = () => { try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return null; } };
  /** Idade do arquivo que existe mas não dá para ler (criado pela metade). null = não existe. */
  const idade = () => { try { return agora() - fs.statSync(arquivo).mtimeMs; } catch { return null; } };
  const ehMinha = () => !!minha && ler()?.chave === minha.chave;

  /** Por que a trava é velha, ou null se ela vale. */
  function porqueVelha(t) {
    if (!t || !(t.pid > 0)) return (idade() ?? 0) > l.criando ? 'está ilegível' : null;
    if (!vivo(t.pid)) return 'o processo morreu';
    const n = nascimento(t.pid);
    if (n && t.nasceu && n !== t.nasceu) return 'o número do processo foi reaproveitado';
    if (agora() - t.sinal > l.semSinal) return 'está sem sinal de vida';
    return null;
  }
  function criar() {
    const dados = { chave: randomBytes(8).toString('hex'), quem, pid: process.pid, nasceu: nascimento(process.pid), sinal: agora(), tela: null };
    try { fs.writeFileSync(arquivo, JSON.stringify(dados), { flag: 'wx', mode: 0o600 }); }
    catch (e) { if (e.code === 'EEXIST') return false; throw e; }
    minha = dados;
    timer = setInterval(sinal, l.sinal);
    timer.unref?.();
    return true;
  }
  function gravar() {
    const tmp = arquivo + '.' + minha.chave;
    fs.writeFileSync(tmp, JSON.stringify(minha), { mode: 0o600 });
    fs.renameSync(tmp, arquivo);
  }
  function sinal() {
    try { if (ehMinha()) { minha.sinal = agora(); gravar(); } } catch (e) { log('! trava da tela: ' + e.message); }
  }
  /** Tira a trava velha. Só um processo por vez faz isso, conferindo de novo: a trava nova de outro nunca é apagada. */
  function tirarVelha() {
    const vez = arquivo + '.assumindo';
    try { fs.mkdirSync(vez); } catch {
      try { if (agora() - fs.statSync(vez).mtimeMs > l.criando) fs.rmdirSync(vez); } catch { /* outro já terminou */ }
      return null;
    }
    try {
      const t = ler(), motivo = porqueVelha(t);
      if (!motivo) return null;
      log(`! trava da tela: assumindo a de ${t?.quem || 'alguém'} porque ${motivo}`);
      fs.rmSync(arquivo, { force: true });
      return criar() ? { herdada: t?.tela || null } : null;
    } finally { try { fs.rmdirSync(vez); } catch { /* já saiu */ } }
  }
  /** Uma tentativa: null = outro processo está com a tela; senão { herdada }, os ajustes de tela que o dono anterior não devolveu. */
  function tentar() {
    if (ehMinha()) return { herdada: null };
    soltar();
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    if (criar()) return { herdada: null };
    return porqueVelha(ler()) ? tirarVelha() : null;
  }
  /** Espera a vez. `aoEsperar` é chamado a cada volta (quem espera não está travado). */
  async function pegar({ aoEsperar = () => {} } = {}) {
    const ate = agora() + l.espera;
    for (let avisou = false; ;) {
      const t = tentar();
      if (t) return t;
      if (!avisou) { log(`apps: o celular está com ${ler()?.quem || 'outro programa'}; esperando a vez`); avisou = true; }
      if (agora() > ate) throw Object.assign(new Error('outro programa está usando o celular'), { codigo: 'celular' });
      aoEsperar();
      await dormir(l.passo);
    }
  }
  /** Guarda os ajustes de tela do dono, para outro processo devolver se este morrer. */
  function anotar(tela) { if (ehMinha()) { minha.tela = tela; minha.sinal = agora(); gravar(); } }
  function soltar() {
    clearInterval(timer); timer = null;
    if (ehMinha()) fs.rmSync(arquivo, { force: true });
    minha = null;
  }
  return { tentar, pegar, anotar, soltar, ehMinha, ler, porqueVelha };
}
module.exports = { criarTravaDaTela, nascimento, vivo, LIMITES };
