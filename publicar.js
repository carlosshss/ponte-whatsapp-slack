'use strict';
/**
 * ÚNICO jeito de pôr código no celular, para qualquer IA (AGENTS.md, seção 2c). Roda no notebook:
 *   node publicar.js --quem claude                                   só confere e testa no celular; não troca nada
 *   node publicar.js --quem claude --ok-do-dono "Sim, instala"       troca e reinicia a ponte (copie aqui as palavras do dono)
 * Publica sempre o MASTER, nunca a pasta de alguém: o que não está no master não vai, e o que está nunca some.
 */
const path = require('path');
const { randomBytes } = require('crypto');
const { execFileSync, spawnSync, spawn } = require('child_process');
const { digital } = require('./s20/aplicar');
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? String(process.argv[i + 1] || '') : ''; };
const git = (a, op = {}) => execFileSync('git', a, { cwd: __dirname, maxBuffer: 5e8, ...op });
/** O que vai para o celular: código e scripts. Tarefas, arquivo morto e .bat do Windows ficam. */
const vai = (f) => /^(?:[^/]+\.(?:js|md|json)|painel-web\/.+|s20\/[^/]+|transcritor\/[^/]+\.py)$/.test(f) && !/^(?:fort-|s20-atualiza|config\.json|segredos\.json|slack-manifest)/.test(f);
const sair = (x) => { console.log('RECUSADO: ' + x); process.exit(1); };

async function principal() {
  const quem = arg('quem').replace(/[^\w-]/g, ''), ok = arg('ok-do-dono');
  const candidato = arg('candidato'), reinicios = arg('reiniciar-servicos').split(',').filter(Boolean);
  if (!quem) sair('diga quem está publicando: --quem claude');
  if (process.argv.includes('--ok-do-dono') && ok.trim().length < 2) sair('copie as palavras do dono em --ok-do-dono "...". Cada reinício precisa de um ok novo.');
  if (candidato && (ok || !/^[a-f0-9]{40,64}$/.test(candidato))) sair('use um commit completo de candidato somente na conferência.');
  if (reinicios.length && (!ok || reinicios.some((nome) => !['ia', 'zap', 'vigia'].includes(nome)))) sair('os reinícios precisam de autorização e nomes válidos.');
  const raiz = git(['worktree', 'list', '--porcelain'], { encoding: 'utf8' }).match(/^worktree (.+)$/m)[1].trim();
  const sujo = git(['-C', raiz, 'status', '--porcelain'], { encoding: 'utf8' }).split('\n').filter((l) => /^[ MARCDU?]{2} .*\.(js|css|html|sh|json)"?$/.test(l));
  if (git(['-C', raiz, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim() !== 'master') sair('a pasta principal não está no master.');
  if (sujo.length) sair(`tem alguém mexendo na pasta principal sem salvar no git:\n${sujo.join('\n')}`);
  const ref = candidato || 'master';
  const commit = git(['rev-parse', '--short=10', ref], { encoding: 'utf8' }).trim();
  const daqui = git(['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (candidato && spawnSync('git', ['merge-base', '--is-ancestor', 'master', candidato], { cwd: __dirname }).status !== 0) sair('o candidato precisa incluir o master atual.');
  const esperado = arg('esperado');
  if (esperado && (!ok || !/^[a-f0-9]{40,64}$/.test(esperado) || daqui !== esperado)) sair('o master mudou antes da publicação.');
  const ssh = (cmd, input) => { const r = spawnSync('ssh', ['s20', cmd], { input, encoding: 'utf8', maxBuffer: 1e8, timeout: 120000 }); if (r.status !== 0) sair('o celular não respondeu: ' + (r.stderr || r.error || '').toString().slice(0, 200)); return r.stdout; };
  if (spawnSync('git', ['merge-base', '--is-ancestor', daqui, 'master'], { cwd: __dirname }).status !== 0) console.log('aviso: esta pasta tem trabalho que não está no master; ele NÃO será publicado.');

  const arquivos = {}, conhecidos = {}, blobs = new Map();
  for (const l of git(['ls-tree', '-r', commit], { encoding: 'utf8' }).split('\n')) { const m = l.match(/^\d+ blob (\w+)\t(.+)$/); if (m && vai(m[2])) { arquivos[m[2]] = m[1]; blobs.set(m[1], null); conhecidos[m[2]] = new Set([m[1]]); } }
  const anterior = ssh('cd ~/ponte && node -e \'try { process.stdout.write(require("./VERSAO.json").commit); } catch {}\'').trim();
  const removidos = [];
  if (/^[a-f0-9]{10,64}$/.test(anterior) &&
      spawnSync('git', ['merge-base', '--is-ancestor', anterior, commit], { cwd: __dirname }).status === 0) {
    for (const linha of git(['ls-tree', '-r', anterior], { encoding: 'utf8' }).split('\n')) {
      const m = linha.match(/^\d+ blob (\w+)\t(.+)$/);
      if (!m || !vai(m[2]) || Object.hasOwn(arquivos, m[2])) continue;
      removidos.push(m[2]);
      conhecidos[m[2]] = new Set([m[1]]);
      blobs.set(m[1], null);
    }
  }
  for (const l of git(['log', '--format=', '--raw', '--no-abbrev', '-m', '--root', commit], { encoding: 'utf8' }).split('\n')) { const m = l.match(/^:\d+ \d+ (\w+) (\w+) \w+\t(.+)$/); if (m && conhecidos[m[3]]) for (const b of [m[1], m[2]]) if (!/^0+$/.test(b)) { conhecidos[m[3]].add(b); blobs.set(b, null); } }
  const bruto = git(['cat-file', '--batch'], { input: [...blobs.keys()].join('\n') + '\n' });
  for (let p = 0; p < bruto.length;) { const f = bruto.indexOf(10, p), [b, , n] = bruto.toString('latin1', p, f).split(' '); blobs.set(b, digital(bruto.subarray(f + 1, f + 1 + Number(n)))); p = f + 2 + Number(n); }
  const nomes = Object.keys(arquivos), dir = `ponte-work/pub-${commit}-${randomBytes(5).toString('hex')}`;
  const info = JSON.stringify({ commit, ok, reinicios, removidos,
    arquivos: Object.fromEntries(nomes.map((f) => [f, blobs.get(arquivos[f])])),
    conhecidos: Object.fromEntries(Object.entries(conhecidos).map(([f, hashes]) => [f, [...hashes].map((b) => blobs.get(b))])),
  });
  console.log(`${ok ? 'publicando' : 'conferindo'} ${candidato ? 'o candidato' : 'o master'} ${commit} (${nomes.length} arquivos)`);
  ssh(`mkdir -p ~/${dir} && tar xf - -C ~/${dir}`, git(['archive', commit, ...nomes]));
  ssh(`cat > ~/${dir}/PACOTE.json`, info);
  // solto do ssh: se a conexão cair no meio, o celular termina (ou volta atrás) sozinho
  ssh(`cd ~/${dir} && (nohup sh -c 'node s20/aplicar.js ${quem} ${ok ? 'instalar' : 'conferir'} > saida.log 2>&1; echo "SAIDA $?" >> saida.log' > /dev/null 2>&1 < /dev/null &)`);
  let visto = 0;
  for (let i = 0; i < 200; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const r = spawnSync('ssh', ['s20', `cat ~/${dir}/saida.log`], { encoding: 'utf8', timeout: 30000 }); if (r.status !== 0) continue;
    const fim = r.stdout.match(/^SAIDA (\d+)$/m), txt = r.stdout.replace(/^SAIDA \d+\n?$/m, ''); process.stdout.write(txt.slice(visto)); visto = txt.length;
    if (fim) { spawnSync('ssh', ['s20', `rm -rf ~/${dir}`], { timeout: 30000 }); process.exit(Number(fim[1])); }
  }
  sair(`não terminou em 13 minutos. Veja ~/${dir}/saida.log no celular.`);
}
module.exports = { vai };
if (require.main === module) principal().catch((e) => sair(e.message));
