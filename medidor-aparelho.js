'use strict';
/**
 * Medidas do aparelho (S20): uso por núcleo, memória, programas e bateria, com 24 h de histórico e avisos.
 * O Android bloqueia /proc/stat; o uso de cada núcleo sai do tempo que ele passou parado (cpuidle).
 * Só lê o sistema. Nunca devolve a linha de comando dos processos, só o nome do programa.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const MINUTO = 60000, HORA = 60 * MINUTO, DIA = 24 * HORA;
const PASSO = 5 * MINUTO;
const executar = (cmd, args, prazo) => new Promise((ok, falha) => execFile(cmd, args, { encoding: 'utf8', timeout: prazo, maxBuffer: 4 << 20 }, (e, out) => (e ? falha(e) : ok(out))));
const lerProcessosSistema = () => executar('ps', ['-eo', 'rss=,args='], 5000);
const lerBateriaSistema = async () => JSON.parse(await executar('termux-battery-status', [], 15000));
const inteiro = (v) => (Number.isFinite(v) ? Math.round(v) : null);

/** Soma a memória por programa. `args` fica aqui dentro: pode conter caminho ou endereço. */
function porPrograma(saida) {
  const soma = new Map();
  for (const linha of String(saida).split('\n')) {
    const m = linha.trim().match(/^(\d+)\s+(.+)$/);
    if (!m) continue;
    const args = m[2], script = args.match(/(?:^|[\\/ ])([\w-]+\.js)(?:\s|$)/);
    const nome = /chrom/i.test(args.split(' ')[0]) ? 'Navegador do WhatsApp' : script ? script[1] : path.basename(args.split(' ')[0]).replace(/[^\w.+-]/g, '').slice(0, 30) || 'outro';
    soma.set(nome, (soma.get(nome) || 0) + Number(m[1]) * 1024);
  }
  return [...soma].map(([nome, bytes]) => ({ nome, bytes })).sort((a, b) => b.bytes - a.bytes).slice(0, 8);
}

function lerBateriaCrua(b) {
  const nivel = Number(b && b.percentage);
  if (!b || b.percentage == null || !Number.isFinite(nivel)) return null;
  return {
    nivel: Math.round(nivel),
    naTomada: b.plugged ? b.plugged !== 'UNPLUGGED' : b.status === 'CHARGING' || b.status === 'FULL',
    carregando: b.status === 'CHARGING',
    temperatura: Number.isFinite(b.temperature) ? Math.round(b.temperature * 10) / 10 : null,
    saude: b.health ? String(b.health).slice(0, 30) : null,
  };
}

function criarMedidor({ arquivo, raiz = '/', agora = Date.now, log = () => {}, avisar = null, avisoLigado = () => true, lerProcessos = lerProcessosSistema, lerBateria = lerBateriaSistema }) {
  const CPU = path.join(raiz, 'sys/devices/system/cpu');
  const ler = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return null; } };
  const numero = (f) => { const t = ler(f); return t === null || t === '' || !Number.isFinite(Number(t)) ? null : Number(t); };
  let guardado = { pontos: [], avisos: {}, partida: null };
  try {
    const g = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    guardado = { pontos: Array.isArray(g.pontos) ? g.pontos.filter((p) => p && Number.isFinite(p.em)) : [], avisos: g.avisos && typeof g.avisos === 'object' ? g.avisos : {}, partida: g.partida || null };
  } catch { /* primeira vez */ }

  let nomes = [];
  try { nomes = fs.readdirSync(CPU).filter((n) => /^cpu\d+$/.test(n)).sort((a, b) => a.slice(3) - b.slice(3)); } catch { /* sem acesso */ }
  const estados = nomes.map((n) => { try { return fs.readdirSync(path.join(CPU, n, 'cpuidle')).filter((s) => /^state\d+$/.test(s)); } catch { return []; } });
  const maximos = nomes.map((n) => numero(path.join(CPU, n, 'cpufreq/cpuinfo_max_freq')));

  const foto = () => ({
    em: agora(),
    parado: nomes.map((n, i) => {
      const t = estados[i].map((s) => numero(path.join(CPU, n, 'cpuidle', s, 'time')));
      return t.length && t.every((v) => v !== null) ? t.reduce((a, b) => a + b, 0) : null;
    }),
  });
  /** % de uso entre duas fotos. Núcleo desligado pelo Android conta 0; sem leitura, null. */
  const usos = (a, b) => nomes.map((n, i) => {
    if (numero(path.join(CPU, n, 'online')) === 0) return 0;
    const passou = (b.em - a.em) * 1000;
    if (a.parado[i] === null || b.parado[i] === null || passou <= 0 || b.parado[i] < a.parado[i]) return null;
    return Math.max(0, Math.min(100, 100 - ((b.parado[i] - a.parado[i]) / passou) * 100));
  });
  const media = (l) => { const v = l.filter((x) => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

  function memoria() {
    const m = {};
    for (const l of (ler(path.join(raiz, 'proc/meminfo')) || '').split('\n')) { const x = l.match(/^(\w+):\s+(\d+)/); if (x) m[x[1]] = Number(x[2]) * 1024; }
    if (!m.MemTotal || m.MemAvailable === undefined) return null;
    return { total: m.MemTotal, usada: m.MemTotal - m.MemAvailable, extraTotal: m.SwapTotal || 0, extraUsada: (m.SwapTotal || 0) - (m.SwapFree || 0) };
  }

  // ---------- bateria (precisa do aplicativo Termux:API) ----------
  let bateria = null, bateriaEm = 0, proximaBateria = 0, lendoBateria = null;
  function atualizarBateria() {
    if (lendoBateria) return lendoBateria;
    if (agora() < proximaBateria) return Promise.resolve();
    lendoBateria = Promise.resolve().then(lerBateria).then((b) => {
      bateria = lerBateriaCrua(b); bateriaEm = agora(); proximaBateria = agora() + (bateria ? 50000 : MINUTO);
    }).catch(() => { proximaBateria = agora() + MINUTO; }).finally(() => { lendoBateria = null; }); // falha (celular ocupado, reinício) não deixa o painel sem bateria por 10 minutos: tenta de novo em 1
    return lendoBateria;
  }
  const bateriaAtual = () => (bateria && agora() - bateriaEm < 5 * MINUTO ? bateria : null);

  // ---------- leitura ao vivo ----------
  let programas = [], programasEm = 0, lendoProgramas = null;
  function atualizarProgramas() {
    if (lendoProgramas || agora() - programasEm < 10000) return lendoProgramas || Promise.resolve();
    lendoProgramas = Promise.resolve().then(lerProcessos).then((s) => { programas = porPrograma(s); }).catch(() => { programas = []; })
      .finally(() => { programasEm = agora(); lendoProgramas = null; });
    return lendoProgramas;
  }
  let fotoTela = foto(), fotoSerie = fotoTela, ultimoUso = null;
  async function aoVivo({ serie = false } = {}) {
    await atualizarProgramas();
    const f = foto();
    if (!ultimoUso || f.em - fotoTela.em >= 1500) { ultimoUso = usos(fotoTela, f); fotoTela = f; }
    return {
      em: agora(), ligadoHa: Math.round(os.uptime()),
      nucleos: nomes.map((n, i) => ({ numero: Number(n.slice(3)), uso: inteiro(ultimoUso[i]), agora: numero(path.join(CPU, n, 'cpufreq/scaling_cur_freq')), maximo: maximos[i] })),
      cpu: inteiro(media(ultimoUso)), memoria: memoria(), programas, bateria: bateriaAtual(),
      ...(serie ? { serie: pontos() } : {}),
    };
  }
  const pontos = () => guardado.pontos.filter((p) => p.em > agora() - DIA && p.em <= agora());

  // ---------- histórico ----------
  let balde = null;
  function salvar() {
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const tmp = arquivo + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(guardado), { mode: 0o600 });
      fs.renameSync(tmp, arquivo);
    } catch (e) { log('! medidas do aparelho: não consegui gravar (' + (e.code || e.message) + ')'); }
  }
  function fecharBalde() {
    if (!balde) return;
    guardado.pontos = pontos().filter((p) => p.em !== balde.em);
    guardado.pontos.push({ em: balde.em, cpu: inteiro(media(balde.cpu)), mem: inteiro(media(balde.mem)), bat: inteiro(media(balde.bat)) });
  }

  // ---------- avisos ----------
  const desde = {};
  /** Avisa uma vez quando a situação dura `espera`; só volta a avisar depois de normalizar e passadas 6 h. */
  async function vigiar(chave, ruim, normal, espera, texto) {
    const a = guardado.avisos[chave] || {};
    if (!ruim) {
      delete desde[chave];
      if (normal && a.aberto) { guardado.avisos[chave] = { ...a, aberto: false }; return true; }
      return false;
    }
    desde[chave] = desde[chave] ?? agora();
    if (a.aberto || agora() - desde[chave] < espera || (a.em && agora() - a.em < 6 * HORA)) return false;
    if (!(await mandar(texto))) return false;
    guardado.avisos[chave] = { em: agora(), aberto: true };
    return true;
  }
  async function mandar(texto) {
    if (!avisar || !avisoLigado()) return false;
    try { return (await avisar(texto)) !== false; } catch { return false; } // WhatsApp fora: tenta no próximo minuto
  }
  async function conferirAvisos(mem, b) {
    let mudou = false;
    const partida = ler(path.join(raiz, 'proc/sys/kernel/random/boot_id'));
    if (partida && partida !== guardado.partida) {
      // Primeira leitura não é reinício. Se o aviso não sair em 1 h, deixa de ser novidade.
      if (!guardado.partida || !avisoLigado() || os.uptime() > 3600 || await mandar('📱 O S20 reiniciou e a ponte já voltou.')) { guardado.partida = partida; mudou = true; }
    }
    if (mem) {
      const p = mem.usada / mem.total * 100;
      mudou = await vigiar('memoria', p >= 92, p < 85, 10 * MINUTO, `📱 A memória do S20 está quase cheia (${Math.round(p)}%). A ponte pode ficar lenta ou ser fechada pelo Android.`) || mudou;
    }
    if (b) {
      mudou = await vigiar('tomada', !b.naTomada, b.naTomada, 5 * MINUTO, `🔌 O S20 está fora da tomada, com ${b.nivel}% de bateria.`) || mudou;
      mudou = await vigiar('bateria', !b.naTomada && b.nivel < 30, b.naTomada || b.nivel >= 35, 0, `🪫 A bateria do S20 está em ${b.nivel}%. Coloque na tomada para a ponte não parar.`) || mudou;
      if (b.temperatura !== null) mudou = await vigiar('quente', b.temperatura >= 45, b.temperatura < 41, 5 * MINUTO, `🌡️ O S20 está quente: ${String(b.temperatura).replace('.', ',')} °C.`) || mudou;
    }
    return mudou;
  }

  /** Uma vez por minuto, pelo agendador da ponte. */
  async function amostrar() {
    await atualizarBateria();
    const f = foto(), mem = memoria(), b = bateriaAtual(), cpu = media(usos(fotoSerie, f));
    fotoSerie = f;
    const em = Math.floor(agora() / PASSO) * PASSO;
    let gravar = false;
    if (balde && balde.em !== em) { fecharBalde(); balde = null; gravar = true; }
    balde = balde || { em, cpu: [], mem: [], bat: [] };
    balde.cpu.push(cpu); balde.mem.push(mem ? mem.usada / mem.total * 100 : null); balde.bat.push(b ? b.nivel : null);
    if (await conferirAvisos(mem, b)) gravar = true;
    if (gravar) salvar();
  }
  return { aoVivo, amostrar, porPrograma };
}

module.exports = { criarMedidor, porPrograma, lerBateriaCrua };
