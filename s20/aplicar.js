'use strict';
/**
 * Roda NO CELULAR, chamado só pelo publicar.js do notebook. Troca o código da ponte de um jeito que não perde o trabalho de ninguém:
 * um por vez (trava), recusa se o celular tem código que não está no git, testa antes numa cópia, guarda a versão anterior,
 * liga, confere e volta sozinho para a anterior se a nova não subir. Os arquivos ficam somente leitura: scp por cima dá "Permission denied".
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), net = require('net');
const { spawnSync } = require('child_process');
const SOLTOS = new Set(['formatos.js', 'teste.js']); // a autocorreção escreve nestes
// trocáveis só para o ensaio com uma ponte de mentira
const PONTE = process.env.PUB_NOME || 'ponte', PORTA = process.env.PUB_PORTA || 3999;
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Conteúdo sem contar a diferença de fim de linha do Windows. */
const digital = (buf) => crypto.createHash('sha1').update(Buffer.from(buf).toString('latin1').replace(/\r/g, ''), 'latin1').digest('hex');

/** O que muda, e o que no celular não existe em nenhuma versão do git (seria perdido). atual/novo: { arquivo: digital }; conhecidos: { arquivo: [digitais] }. */
function comparar(atual, novo, conhecidos) {
  const mudam = [], perdidos = [];
  for (const [f, h] of Object.entries(novo)) {
    if ((atual[f] ?? null) === h) continue;
    mudam.push(f);
    if (atual[f] && !(conhecidos[f] || []).includes(atual[f])) perdidos.push(f);
  }
  return { mudam, perdidos };
}
/** Este processo é mesmo "node <nome>.js"? Um shell que só cita o nome no comando não é. */
function ehProcesso(args, nome) {
  if (!args.length || path.posix.basename(args[0]) !== 'node') return false;
  const script = args.slice(1).find((a) => !a.startsWith('-'));
  return !!script && path.posix.basename(script) === nome + '.js';
}
function pidDe(nome) {
  for (const p of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try { if (ehProcesso(fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').split('\0').filter(Boolean), nome)) return Number(p); } catch { /* já saiu */ }
  }
  return 0;
}
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** Troca de uma vez (nunca deixa arquivo pela metade) e tranca. */
function trocar(de, para) {
  fs.mkdirSync(path.dirname(para), { recursive: true });
  const tmp = para + '.novo'; fs.rmSync(tmp, { force: true }); fs.copyFileSync(de, tmp);
  fs.chmodSync(tmp, SOLTOS.has(path.basename(para)) ? 0o600 : /\.sh$/.test(para) ? 0o500 : 0o400);
  fs.renameSync(tmp, para);
}

/** A trava é de um publicador que morreu, ou passou de 20 minutos sem ninguém terminar: pode sair. */
function travaAbandonada(dono, idadeMs, vivoPid) {
  if (idadeMs > 20 * 60000) return true;
  const pid = Number(dono && dono.pid);
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  return !vivoPid(pid);
}

async function principal({ pacote, quem, instalar }) {
  const casa = process.env.HOME, P = path.join(casa, 'ponte'), trava = path.join(casa, 'ponte-work', 'publicando.trava');
  const info = JSON.parse(fs.readFileSync(path.join(pacote, 'PACOTE.json'), 'utf8')), diz = (x) => console.log(`${new Date().toTimeString().slice(0, 8)} ${x}`);
  const parou = (x) => { throw Object.assign(new Error(x), { recusa: true }); };
  // Trava de quem morreu no meio (celular matou, ssh caiu) não pode bloquear a próxima publicação por 20 min (T-0028).
  try {
    const idade = Date.now() - fs.statSync(trava).mtimeMs;
    let dono = null; try { dono = JSON.parse(fs.readFileSync(trava, 'utf8')); } catch { /* formato antigo */ }
    if (travaAbandonada(dono, idade, vivo)) fs.rmSync(trava, { force: true });
  } catch { /* livre */ }
  try { fs.writeFileSync(trava, JSON.stringify({ quem, commit: info.commit, pid: process.pid }), { flag: 'wx' }); } catch { diz(`RECUSADO: já tem uma publicação em andamento: ${fs.readFileSync(trava, 'utf8')}`); return 1; }
  const teste = path.join(casa, 'ponte-work', 'teste-' + info.commit);
  const limpaTeste = () => { try { fs.unlinkSync(path.join(teste, 'node_modules')); } catch { /* sem atalho */ } fs.rmSync(teste, { recursive: true, force: true }); };
  let podeLigar = true;
  try {
    const reinicios = [...new Set(info.reinicios || [])];
    if (reinicios.some((nome) => !['ia', 'zap', 'vigia'].includes(nome)) || (reinicios.length && !info.ok)) {
      parou('os reinícios extras não foram autorizados.');
    }
    const alvos = { ...info.arquivos };
    for (const f of info.removidos || []) {
      if (path.isAbsolute(f) || f.includes('..') || !Object.hasOwn(info.conhecidos, f)) parou('arquivo removido inválido.');
      alvos[f] = null;
    }
    const lerAtual = () => Object.fromEntries(Object.keys(alvos).filter((f) => fs.existsSync(path.join(P, f))).map((f) => [f, digital(fs.readFileSync(path.join(P, f)))]));
    const atual = lerAtual(), { mudam, perdidos } = comparar(atual, alvos, info.conhecidos);
    diz(`muda: ${mudam.join(', ') || 'nada'}`);
    if (perdidos.length) parou(`o celular tem código que não está no git, e ele seria perdido: ${perdidos.join(', ')}. Traga para o master antes.`);
    const est = JSON.parse(fs.readFileSync(path.join(P, 'estado.json'), 'utf8'));
    if (((est.melhorias || {}).itens || []).some((i) => i.estado === 'fazendo')) parou('tem uma melhoria sendo feita agora.');

    limpaTeste(); fs.mkdirSync(teste, { recursive: true });
    for (const f of Object.keys(info.arquivos)) { const d = path.join(teste, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(path.join(pacote, f), d); }
    fs.symlinkSync(path.join(P, 'node_modules'), path.join(teste, 'node_modules'));
    const t = spawnSync('node', ['teste.js'], { cwd: teste, encoding: 'utf8', timeout: 300000, maxBuffer: 5e7 });
    const passou = (t.stdout.match(/^. pass (\d+)$/m) || [])[1]; limpaTeste();
    if (t.status !== 0) parou('os testes falharam no celular:\n' + t.stdout.split('\n').filter((l) => /^✖/.test(l)).slice(0, 8).join('\n'));
    diz(`testes no celular: ${passou} passaram`);
    for (const e of ['ia', 'zap', 'vigia']) {
      if (mudam.includes(e + '.js') && !reinicios.includes(e)) diz(`ATENÇÃO: ${e}.js muda e precisa de reinício autorizado.`);
    }
    if (!instalar) { diz('SÓ CONFERI: nada foi trocado.'); return 0; }

    await new Promise((ok, falha) => { const s = net.connect(443, 'web.whatsapp.com', () => { s.destroy(); ok(); }); s.setTimeout(6000, () => { s.destroy(); falha(new Error()); }); s.on('error', falha); }).catch(() => parou('o celular está sem rede.'));
    const depois = lerAtual(); if (JSON.stringify(depois) !== JSON.stringify(atual)) parou('o código do celular mudou enquanto eu testava.');
    const bk = path.join(casa, 'ponte-backup', `antes-${info.commit}-${Date.now()}`); fs.mkdirSync(bk, { recursive: true, mode: 0o700 });
    for (const f of mudam) if (atual[f]) { fs.mkdirSync(path.dirname(path.join(bk, f)), { recursive: true }); fs.copyFileSync(path.join(P, f), path.join(bk, f)); }

    const parar = async () => {
      const pid = pidDe(PONTE); if (!pid) return true;
      await fetch(`http://127.0.0.1:${PORTA}/parar`, { method: 'POST', signal: AbortSignal.timeout(10000) }).catch(() => {});
      for (let i = 0; i < 40 && vivo(pid); i++) await dorme(1000);
      if (vivo(pid)) { process.kill(pid, 'SIGTERM'); await dorme(5000); }
      return !vivo(pid);
    };
    const estacaoIA = async (rota, modo) => {
      const token = fs.readFileSync(path.join(P, 'ia', 'token.txt'), 'utf8').trim();
      const r = await fetch('http://127.0.0.1:3993/' + rota, {
        headers: { 'x-token': token, 'content-type': 'application/json' },
        ...(modo ? { method: 'POST', body: JSON.stringify({ modo }) } : {}),
        signal: AbortSignal.timeout(4000),
      });
      if (!r.ok) throw new Error('estação de IA ainda indisponível');
      return r.json();
    };
    const modoIA = reinicios.includes('ia') ? (await estacaoIA('status').catch(() => null))?.modo : null;
    async function pararServicos() {
      for (const nome of ['vigia', 'ia', 'zap']) {
        if (!reinicios.includes(nome)) continue;
        const pid = pidDe(nome);
        if (!pid) continue;
        process.kill(pid, 'SIGTERM');
        for (let i = 0; i < 40 && vivo(pid); i += 1) await dorme(250);
        if (vivo(pid)) throw new Error('o serviço ' + nome + ' não parou a tempo');
      }
    }
    async function conferirServicos() {
      if (reinicios.some((nome) => !pidDe(nome))) return false;
      if (!reinicios.includes('ia')) return true;
      try {
        const s = await estacaoIA('status');
        if (modoIA === 'deepseek' && s.modo !== modoIA) await estacaoIA('modo', modoIA);
        return true;
      } catch { return false; }
    }
    /** Liga e só diz que deu certo com o WhatsApp conectado e o mesmo processo de pé 20 s depois. */
    const ligar = async () => {
      for (let vez = 0; vez < 2; vez++) {
        if (!pidDe(PONTE)) spawnSync('bash', ['s20/iniciar.sh'], { cwd: P, stdio: 'ignore', timeout: 60000 });
        for (let i = 0; i < 45; i++) {
          await dorme(2000); const pid = pidDe(PONTE); if (!pid) { if (i > 3) break; continue; }
          const s = await fetch(`http://127.0.0.1:${PORTA}/status`, { signal: AbortSignal.timeout(5000) }).then((r) => r.json()).catch(() => null);
          if (s && s.whatsapp === 'conectado' && await conferirServicos()) {
            await dorme(20000);
            if (vivo(pid) && pidDe(PONTE) === pid && await conferirServicos()) return pid;
            break;
          }
        }
      }
      return 0;
    };
    if (!(await parar())) parou('a ponte não fechou; não troquei nada.');
    await pararServicos();
    fs.copyFileSync(path.join(P, 'estado.json'), path.join(bk, 'estado.json'));
    let pid;
    podeLigar = false;
    try {
      for (const f of Object.keys(info.arquivos)) trocar(path.join(pacote, f), path.join(P, f));
      for (const f of info.removidos || []) fs.rmSync(path.join(P, f), { force: true });
      pid = await ligar();
      if (!pid) throw new Error('a versão nova não subiu');
    } catch (e) {
      diz(e.message + ': voltando para a anterior');
      if (!(await parar())) throw new Error('a ponte nova não parou a tempo de restaurar.');
      await pararServicos();
      for (const f of mudam) { if (atual[f]) trocar(path.join(bk, f), path.join(P, f)); else fs.rmSync(path.join(P, f), { force: true }); }
      podeLigar = true;
      const v = await ligar(); diz(v ? `VOLTEI: a versão anterior está no ar (pid ${v}).` : 'ERRO GRAVE: nem a anterior subiu. Precisa olhar agora.'); return 1;
    }
    podeLigar = true;
    const ficou = comparar(lerAtual(), alvos, {}).mudam;
    if (reinicios.length) diz('Serviços reiniciados e conferidos: ' + reinicios.join(', '));
    fs.writeFileSync(path.join(P, 'VERSAO.json'), JSON.stringify({ commit: info.commit, quem, ok: info.ok, reinicios, em: new Date().toISOString(), guardado: bk }, null, 1));
    diz(ficou.length ? `ATENÇÃO: alguém trocou depois de mim: ${ficou.join(', ')}` : `NO AR: versão ${info.commit}, pid ${pid}, conferida.`);
    return ficou.length ? 1 : 0;
  } catch (e) { if (podeLigar && pidDe(PONTE) === 0 && instalar) { spawnSync('bash', ['s20/iniciar.sh'], { cwd: P, stdio: 'ignore', timeout: 60000 }); } diz((e.recusa ? 'RECUSADO: ' : 'ERRO: ') + e.message); return 1; } finally { limpaTeste(); fs.rmSync(trava, { force: true }); }
}
module.exports = { comparar, digital, ehProcesso, travaAbandonada };
if (require.main === module) principal({ pacote: path.resolve(__dirname, '..'), quem: process.argv[2] || '?', instalar: process.argv[3] === 'instalar' }).then((c) => process.exit(c));
