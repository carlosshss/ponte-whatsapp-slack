'use strict';
/**
 * Roda NO CELULAR, chamado só pelo publicar.js do notebook. Troca o código da ponte de um jeito que não perde o trabalho de ninguém:
 * um por vez (trava), recusa se o celular tem código que não está no git, testa antes numa cópia, guarda a versão anterior,
 * liga, confere e volta sozinho para a anterior se a nova não subir. Os arquivos ficam somente leitura: scp por cima dá "Permission denied".
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), net = require('net');
const { spawnSync } = require('child_process');
const { criarFila, travaAbandonada } = require('../fila-publicacao');
const { criarTroca, arvore, ligado } = require('../leitor-troca');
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
  fs.chmodSync(tmp, /\.sh$/.test(para) ? 0o500 : 0o400);
  fs.renameSync(tmp, para);
}

/** Roda a suíte numa cópia do pacote e guarda o resultado pelo hash. Na instalação, commit que já passou não roda de novo. */
function testarPacote({ fila, info, pacote, teste, modulos, limpaTeste = () => {}, instalar = false, rodar = spawnSync }) {
  const hash = info.hash || '', antes = hash && fila.passou(hash) ? fila.teste(hash) : null;
  if (instalar && antes) return { ...antes, pulou: true };
  limpaTeste(); fs.mkdirSync(teste, { recursive: true });
  for (const f of Object.keys(info.arquivos)) { const d = path.join(teste, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(path.join(pacote, f), d); }
  try { fs.symlinkSync(modulos, path.join(teste, 'node_modules')); } catch { /* sem dependências a suíte acusa */ }
  const env = { ...process.env }; delete env.PONTE_TRAVA; delete env.NODE_TEST_CONTEXT; // a suíte não pode mexer na trava de verdade
  const t = rodar('node', ['teste.js'], { cwd: teste, env, encoding: 'utf8', timeout: 300000, maxBuffer: 5e7 });
  limpaTeste();
  const saida = String(t.stdout || ''), n = (k) => Number((saida.match(new RegExp('^. ' + k + ' (\\d+)$', 'm')) || [])[1] || 0);
  // As fatias filhas têm saída própria; o agregador entrega os nomes já sem stack ou dados de fixtures.
  const nomesFatias = [...saida.matchAll(/^\s*FALHA_FATIA:\s*(fatia \d+: [^\r\n]+)$/gm)]
    .map((m) => '✖ ' + m[1].replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 180));
  const diretas = saida.split('\n').filter((l) => /^✖ .*\(/.test(l)).map((l) => l.replace(/ \([\d.]+ms\)$/, ''));
  const falhas = [...new Set([...nomesFatias, ...diretas.filter((l) => !nomesFatias.length || !/^✖ suíte em \d+ fatias/.test(l))])].slice(0, 24);
  const r = { ok: t.status === 0 && n('pass') > 0, passaram: n('pass'), falharam: n('fail'), desligados: n('skipped'), falhas: t.status === 0 || falhas.length ? falhas : ['a suíte não terminou'] };
  return hash ? fila.gravarTeste(hash, r) : r;
}

async function principal({ pacote, quem, instalar }) {
  const casa = process.env.HOME, P = path.join(casa, 'ponte'), fila = criarFila({ raiz: path.join(casa, 'ponte-work') });
  const info = JSON.parse(fs.readFileSync(path.join(pacote, 'PACOTE.json'), 'utf8')), diz = (x) => console.log(`${new Date().toTimeString().slice(0, 8)} ${x}`);
  const parou = (x) => { throw Object.assign(new Error(x), { recusa: true }); };
  // A mesma trava cobre integrar, testar e instalar: quem me chamou já está com ela e me passa a chave (T-0044).
  const trava = fila.pegarTrava(quem, { commit: info.commit, chave: process.env.PONTE_TRAVA || '' });
  if (!trava) { diz(`RECUSADO: já tem uma publicação em andamento: ${JSON.stringify(fila.donoDaTrava())}`); return 1; }
  const teste = path.join(casa, 'ponte-work', 'teste-' + info.commit);
  const limpaTeste = () => { try { fs.unlinkSync(path.join(teste, 'node_modules')); } catch { /* sem atalho */ } fs.rmSync(teste, { recursive: true, force: true }); };
  let podeLigar = true;
  try {
    // o leitor dos apps não entra nesta lista: ele troca de versão numa pausa dele, depois que a Ponte estiver no ar
    const reinicios = [...new Set(info.reinicios || [])].filter((nome) => nome !== 'leitor');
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

    const r = testarPacote({ fila, info, pacote, teste, modulos: path.join(P, 'node_modules'), limpaTeste, instalar });
    if (!r.ok) parou('os testes falharam no celular:\n' + r.falhas.join('\n'));
    diz(r.pulou ? `testes: o commit ${info.commit} já tinha passado (${r.passaram} testes, ${r.em}); não rodei de novo` : `testes no celular: ${r.passaram} passaram`);
    for (const e of ['ia', 'zap', 'vigia']) {
      if (mudam.includes(e + '.js') && !reinicios.includes(e)) diz(`ATENÇÃO: ${e}.js muda e precisa de reinício autorizado.`);
    }
    const doLeitor = new Set([...arvore(P), ...arvore(pacote)]), leitorMuda = ligado(P) && mudam.some((f) => doLeitor.has(f));
    if (leitorMuda) {
      const c = spawnSync('node', ['leitor.js', 'conferir'], { cwd: pacote, encoding: 'utf8', timeout: 60000 });
      if (c.status !== 0) parou('o leitor novo não liga: ' + String(c.stderr || c.error?.message || 'sem resposta').trim().split('\n').at(-1).slice(0, 200));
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
        // 16/12: a estação do WhatsApp às vezes não sai com SIGTERM (Chromium preso) e a publicação
        // inteira falhava. Depois de 10 s, força — como o vigia já faz com a estação travada — e fecha
        // o Chromium dela, senão o perfil da sessão fica preso e a estação nova não abre.
        if (vivo(pid)) {
          diz('o serviço ' + nome + ' não saiu em 10 s; forçando a parada');
          try { process.kill(pid, 'SIGKILL'); } catch { /* saiu agora */ }
          if (nome === 'zap') spawnSync('pkill', ['-f', 'chromium'], { stdio: 'ignore', timeout: 10000 });
          for (let i = 0; i < 40 && vivo(pid); i += 1) await dorme(250);
        }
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
    const leitor = criarTroca({ base: P, log: diz });
    if (leitorMuda) try { leitor.guardarAnterior(); } catch (e) { diz('ATENÇÃO: não guardei a versão anterior do leitor: ' + e.message); }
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
    if (leitorMuda) diz(await leitor.trocar(info.commit));
    diz(ficou.length ? `ATENÇÃO: alguém trocou depois de mim: ${ficou.join(', ')}` : `NO AR: versão ${info.commit}, pid ${pid}, conferida.`);
    return ficou.length ? 1 : 0;
  } catch (e) { if (podeLigar && pidDe(PONTE) === 0 && instalar) { spawnSync('bash', ['s20/iniciar.sh'], { cwd: P, stdio: 'ignore', timeout: 60000 }); } diz((e.recusa ? 'RECUSADO: ' : 'ERRO: ') + e.message); return 1; } finally { limpaTeste(); trava.soltar(); }
}
module.exports = { comparar, digital, ehProcesso, travaAbandonada, testarPacote };
if (require.main === module) principal({ pacote: path.resolve(__dirname, '..'), quem: process.argv[2] || '?', instalar: process.argv[3] === 'instalar' }).then((c) => process.exit(c));
