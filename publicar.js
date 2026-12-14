'use strict';
/**
 * ÚNICO jeito de pôr código no celular, para qualquer IA (AGENTS.md, seção 2c). Roda nas duas pontas:
 *   no S20, que é a fonte da verdade: git, pacote, testes e instalação são locais (sem ssh);
 *   no notebook, que só empacota o master e manda por ssh (como era antes da T-0023).
 *   node publicar.js --quem claude                                   só confere e testa no celular; não troca nada
 *   node publicar.js --quem claude --ok-do-dono "Sim, instala"       troca e reinicia a ponte (copie aqui as palavras do dono)
 * Publica sempre o MASTER, nunca a pasta de alguém: o que não está no master não vai, e o que está nunca some.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomBytes } = require('crypto');
const { execFileSync, spawnSync } = require('child_process');
const { digital } = require('./s20/aplicar');
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? String(process.argv[i + 1] || '') : ''; };
const git = (a, op = {}) => execFileSync('git', a, { cwd: __dirname, maxBuffer: 5e8, ...op });
/** O que vai para o celular: código e scripts. Tarefas, arquivo morto e .bat do Windows ficam. */
const vai = (f) => /^(?:[^/]+\.(?:js|md|json)|painel-web\/.+|s20\/[^/]+|transcritor\/[^/]+\.py)$/.test(f) && !/^(?:fort-|s20-atualiza|config\.json|segredos\.json|slack-manifest)/.test(f);
const sair = (x) => { console.log('RECUSADO: ' + x); process.exit(1); };
// No celular (Termux) o git e o ~/ponte são desta máquina: nada precisa sair por ssh.
const LOCAL = process.platform === 'android';
const CASA = os.homedir();
const aspas = (x) => "'" + String(x).replace(/'/g, "'\\''") + "'";
/** Roda um comando na máquina do celular: aqui (LOCAL) ou por ssh, quando o publicador está no notebook. */
const naMaquina = (cmd, input) => {
  const r = LOCAL
    ? spawnSync('sh', ['-c', cmd], { input, encoding: 'utf8', maxBuffer: 1e8, timeout: 120000 })
    : spawnSync('ssh', ['s20', cmd], { input, encoding: 'utf8', maxBuffer: 1e8, timeout: 120000 });
  if (r.status !== 0) sair((LOCAL ? 'no celular falhou: ' : 'o celular não respondeu: ') + (r.stderr || r.error || '').toString().slice(0, 200));
  return r.stdout;
};
/** A versão que está no ar, gravada pelo aplicar.js no fim de cada publicação. */
const versaoNoAr = () => {
  if (!LOCAL) return naMaquina('cd ~/ponte && node -e \'try { process.stdout.write(require("./VERSAO.json").commit); } catch {}\'').trim();
  try { return String(JSON.parse(fs.readFileSync(path.join(CASA, 'ponte', 'VERSAO.json'), 'utf8')).commit || ''); } catch { return ''; }
};


/** A produção pode ter mudanças legítimas fora do Git: o fluxo de melhorias aplica direto no celular.
 *  Em vez de recusar a publicação, guarda esse conteúdo no histórico antes de sobrescrever (T-0043). */
function resgatarDrift() {
  if (!LOCAL) return [];
  const casa = os.homedir();
  const nomes = git(['ls-tree', '-r', '--name-only', 'master'], { encoding: 'utf8' }).split('\n').filter((f) => f && vai(f));
  const conhecidos = new Set();
  for (const l of git(['log', '--format=', '--raw', '--no-abbrev', '-m', '--root', 'master'], { encoding: 'utf8' }).split('\n')) {
    const m = l.match(/^:\d+ \d+ (\w+) (\w+) \w+\t(.+)$/);
    if (m) for (const b of [m[1], m[2]]) if (!/^0+$/.test(b)) conhecidos.add(b);
  }
  const perdidos = [];
  for (const f of nomes) {
    let conteudo;
    try { conteudo = fs.readFileSync(path.join(casa, 'ponte', f)); } catch { continue; }
    if (!conhecidos.has(digital(conteudo))) perdidos.push([f, conteudo]);
  }
  if (!perdidos.length) return [];
  const lista = perdidos.map(([f]) => f);
  for (const [f, conteudo] of perdidos) fs.writeFileSync(path.join(__dirname, f), conteudo);
  git(['add', '--', ...lista]);
  git(['commit', '-qm', 'resgate: guarda o estado do celular em ' + lista.join(', ')]);
  git(['checkout', 'HEAD^', '--', ...lista]);
  git(['add', '--', ...lista]);
  git(['commit', '-qm', 'volta ao conteúdo do master depois do resgate']);
  console.log('resgatei do celular: ' + lista.join(', '));
  return lista;
}

async function principal() {
  const quem = arg('quem').replace(/[^\w-]/g, ''), ok = arg('ok-do-dono');
  const candidato = arg('candidato'), reinicios = arg('reiniciar-servicos').split(',').filter(Boolean);
  if (!quem) sair('diga quem está publicando: --quem claude');
  // Antes de qualquer checagem: guarda no Git o que o celular tem e o Git não tem.
  resgatarDrift();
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
  if (spawnSync('git', ['merge-base', '--is-ancestor', daqui, 'master'], { cwd: __dirname }).status !== 0) console.log('aviso: esta pasta tem trabalho que não está no master; ele NÃO será publicado.');

  const arquivos = {}, conhecidos = {}, blobs = new Map();
  for (const l of git(['ls-tree', '-r', commit], { encoding: 'utf8' }).split('\n')) { const m = l.match(/^\d+ blob (\w+)\t(.+)$/); if (m && vai(m[2])) { arquivos[m[2]] = m[1]; blobs.set(m[1], null); conhecidos[m[2]] = new Set([m[1]]); } }
  const anterior = versaoNoAr();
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
  const nomes = Object.keys(arquivos), rel = `ponte-work/pub-${commit}-${randomBytes(5).toString('hex')}`;
  const dir = LOCAL ? path.join(CASA, rel) : '~/' + rel;
  const info = JSON.stringify({ commit, ok, reinicios, removidos,
    arquivos: Object.fromEntries(nomes.map((f) => [f, blobs.get(arquivos[f])])),
    conhecidos: Object.fromEntries(Object.entries(conhecidos).map(([f, hashes]) => [f, [...hashes].map((b) => blobs.get(b))])),
  });
  console.log(`${ok ? 'publicando' : 'conferindo'} ${candidato ? 'o candidato' : 'o master'} ${commit} (${nomes.length} arquivos)`);
  if (LOCAL) {
    fs.mkdirSync(dir, { recursive: true });
    naMaquina(`cd ${aspas(__dirname)} && git archive ${commit} ${nomes.map(aspas).join(' ')} | tar -xf - -C ${aspas(dir)}`);
    fs.writeFileSync(path.join(dir, 'PACOTE.json'), info);
  } else {
    naMaquina(`mkdir -p ${dir} && tar xf - -C ${dir}`, git(['archive', commit, ...nomes]));
    naMaquina(`cat > ${dir}/PACOTE.json`, info);
  }
  // solto: se a conexão cair no meio, quem aplica termina (ou volta atrás) sozinho
  naMaquina(`cd ${dir} && (nohup sh -c ${aspas(`node s20/aplicar.js ${quem} ${ok ? 'instalar' : 'conferir'} > saida.log 2>&1; echo "SAIDA $?" >> saida.log`)} > /dev/null 2>&1 < /dev/null &)`);
  let visto = 0;
  for (let i = 0; i < 200; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    let saida;
    if (LOCAL) { try { saida = fs.readFileSync(path.join(dir, 'saida.log'), 'utf8'); } catch { continue; } }
    else { const r = spawnSync('ssh', ['s20', `cat ${dir}/saida.log`], { encoding: 'utf8', timeout: 30000 }); if (r.status !== 0) continue; saida = r.stdout; }
    const fim = saida.match(/^SAIDA (\d+)$/m), txt = saida.replace(/^SAIDA \d+\n?$/m, ''); process.stdout.write(txt.slice(visto)); visto = txt.length;
    if (fim) { if (LOCAL) fs.rmSync(dir, { recursive: true, force: true }); else naMaquina(`rm -rf ${dir}`); process.exit(Number(fim[1])); }
  }
  sair(`não terminou em 13 minutos. Veja ${dir}/saida.log na máquina que aplica.`);
}
module.exports = { vai, LOCAL };
if (require.main === module) principal().catch((e) => sair(e.message));