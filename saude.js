'use strict';
/**
 * Saúde da ponte:
 *  - registro diário (recebidas, enviadas, erros, tipos desconhecidos) em registros/AAAA-MM-DD.json,
 *    com resumo do dia anterior no #wa-controle;
 *  - checagem periódica da conexão do WhatsApp, reconexão e aviso se ficar fora mais de 10 min;
 *  - aviso de quanto tempo a ponte ficou desligada (ao voltar);
 *  - backup da sessão do WhatsApp (para não escanear o QR de novo) e restauração se ela sumir;
 *  - testes antes de reiniciar;
 *  - limite de uso do Claude: avisa quando acaba e quando volta.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const dia = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const hhmm = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// ------------------------------------------------------------ registro diário
function criarRegistro({ base, log = () => {} }) {
  const pasta = path.join(base, 'registros');
  let atual = null;
  function carregar() {
    const hoje = dia();
    if (atual && atual.dia === hoje) return atual;
    const arq = path.join(pasta, hoje + '.json');
    try { atual = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { atual = null; }
    if (!atual || atual.dia !== hoje) atual = { dia: hoje, recebidas: 0, enviadas: 0, erros: 0, desconhecidos: 0, porContato: {}, ultimosErros: [], tiposDesconhecidos: [] };
    return atual;
  }
  let timer = null;
  function salvar() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        fs.mkdirSync(pasta, { recursive: true });
        fs.writeFileSync(path.join(pasta, atual.dia + '.json'), JSON.stringify(atual, null, 1));
      } catch (e) { log(`! registro: ${e.message}`); }
    }, 2000);
    if (timer.unref) timer.unref();
  }
  return {
    /** tipo: recebidas | enviadas | erros | desconhecidos */
    contar(tipo, { contato, detalhe } = {}) {
      const r = carregar();
      r[tipo] = (r[tipo] || 0) + 1;
      if (contato) {
        const pc = (r.porContato[contato] = r.porContato[contato] || { recebidas: 0, enviadas: 0 });
        if (tipo in pc) pc[tipo] += 1;
      }
      if (tipo === 'erros' && detalhe) r.ultimosErros = [...r.ultimosErros, `${hhmm(Date.now())} ${String(detalhe).slice(0, 160)}`].slice(-15);
      if (tipo === 'desconhecidos' && detalhe && !r.tiposDesconhecidos.includes(detalhe)) r.tiposDesconhecidos.push(detalhe);
      salvar();
    },
    hoje: () => carregar(),
    /** Registro de um dia (AAAA-MM-DD), ou null. */
    doDia(d) {
      if (atual && atual.dia === d) return atual;
      try { return JSON.parse(fs.readFileSync(path.join(pasta, d + '.json'), 'utf8')); } catch { return null; }
    },
    texto(r) {
      if (!r) return 'Sem registro.';
      const top = Object.entries(r.porContato || {}).sort((a, b) => (b[1].recebidas + b[1].enviadas) - (a[1].recebidas + a[1].enviadas)).slice(0, 6)
        .map(([c, v]) => `${c} (${v.recebidas}↓ ${v.enviadas}↑)`).join(', ');
      return `📊 Registro de ${r.dia.split('-').reverse().join('/')}: ${r.recebidas} recebidas, ${r.enviadas} enviadas, ${r.erros} erros, ${r.desconhecidos} formatos desconhecidos.` +
        (top ? `\nMais ativos: ${top}.` : '') +
        (r.tiposDesconhecidos && r.tiposDesconhecidos.length ? `\nFormatos novos: ${r.tiposDesconhecidos.join(', ')}.` : '') +
        (r.ultimosErros && r.ultimosErros.length ? `\nÚltimos erros:\n${r.ultimosErros.slice(-5).map((e) => '• ' + e).join('\n')}` : '');
    },
  };
}

// ------------------------------------------------------- backup da sessão
const CACHES = ['Cache', 'Code Cache', 'GPUCache', 'CacheStorage', 'ScriptCache', 'GrShaderCache', 'ShaderCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Crashpad', 'component_crx_cache', 'optimization_guide_model_store'];

function robocopy(de, para) {
  // /MIR espelha; /XD tira os caches (1 GB de sobra); códigos < 8 são sucesso
  const r = spawnSync('robocopy', [de, para, '/MIR', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/XD', ...CACHES], { windowsHide: true });
  return r.status !== null && r.status < 8;
}

/**
 * Chame ANTES de abrir o WhatsApp Web (com o Chrome fechado os arquivos ficam coerentes).
 * Se a sessão sumiu e há backup, restaura. Se o backup tem mais de `horas`, refaz.
 */
function cuidarDaSessao({ pastaSessao, pastaBackup, horas = 24, log = () => {} }) {
  const marca = path.join(pastaBackup, 'feito-em.txt');
  const temSessao = fs.existsSync(path.join(pastaSessao, 'session'));
  const temBackup = fs.existsSync(marca);
  if (!temSessao && temBackup) {
    log('Sessão do WhatsApp sumiu: restaurando do backup (para não pedir QR code)...');
    if (robocopy(path.join(pastaBackup, 'dados'), pastaSessao)) { log('Sessão restaurada do backup.'); return 'restaurada'; }
    log('! não consegui restaurar a sessão do backup');
    return 'falhou';
  }
  if (!temSessao) return 'sem-sessao';
  let idade = Infinity;
  try { idade = Date.now() - Number(fs.readFileSync(marca, 'utf8')); } catch { /* sem backup */ }
  if (idade < horas * 3600000) return 'recente';
  fs.mkdirSync(pastaBackup, { recursive: true });
  if (robocopy(pastaSessao, path.join(pastaBackup, 'dados'))) {
    fs.writeFileSync(marca, String(Date.now()));
    log('Backup da sessão do WhatsApp atualizado.');
    return 'backup';
  }
  log('! não consegui fazer o backup da sessão do WhatsApp');
  return 'falhou';
}

// ------------------------------------------------------------- testes
/** Roda teste.js. Devolve { ok, resumo }. */
function rodarTestes(base) {
  // Todos os .js da pasta (uma lista à mão já tinha esquecido 20 arquivos: um erro de digitação neles só aparecia com a ponte já caindo).
  const sint = fs.readdirSync(base).filter((f) => /\.js$/.test(f)).sort()
    .map((f) => [f, spawnSync(process.execPath, ['--check', f], { cwd: base, windowsHide: true, encoding: 'utf8' })])
    .find(([, r]) => r.status !== 0);
  if (sint) return { ok: false, resumo: `erro de sintaxe em ${sint[0]}: ${(sint[1].stderr || '').split('\n').slice(0, 4).join(' ').slice(0, 300)}` };
  const r = spawnSync(process.execPath, ['teste.js'], { cwd: base, windowsHide: true, encoding: 'utf8', timeout: 120000 });
  const saida = `${r.stdout || ''}${r.stderr || ''}`;
  const placar = (saida.match(/(\d+)\s*passaram?.*?(\d+)\s*falh/i) || saida.match(/pass\s*(\d+)[\s\S]*fail\s*(\d+)/i) || []);
  if (r.status !== 0) {
    const falhas = saida.split('\n').filter((l) => /✗|falh|fail|Error/i.test(l)).slice(0, 4).join(' | ');
    return { ok: false, resumo: `testes falharam${falhas ? `: ${falhas.slice(0, 300)}` : ''}` };
  }
  return { ok: true, resumo: placar.length ? `${placar[1]} testes ok` : 'testes ok' };
}

// ---------------------------------------------------- limite de uso do Claude
/** O erro do Claude Code é de limite de uso? Devolve o horário de volta (ms) ou true, ou null. */
function limiteDeUso(textoErro) {
  const t = String(textoErro || '');
  if (!/usage limit|limit reached|hit your (?:[\w-]+[ -])?limit|\d+-hour limit|rate.?limit|limite de uso|out of (?:extra )?usage|session limit|weekly limit|resets?\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)/i.test(t)) return null;
  const epoch = t.match(/\|(\d{10})\b/);
  if (epoch) return Number(epoch[1]) * 1000;
  const h = t.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (h) {
    let hora = Number(h[1]) % 12 + (h[3] && h[3].toLowerCase() === 'pm' ? 12 : h[3] ? 0 : Number(h[1]) >= 12 ? 12 : 0);
    if (!h[3]) hora = Number(h[1]);
    const d = new Date(); d.setHours(hora, Number(h[2] || 0), 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  return true;
}

module.exports = { criarRegistro, cuidarDaSessao, rodarTestes, limiteDeUso, dia, hhmm };
