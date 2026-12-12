// Coordenação multi-agente: cada tarefa tem uma branch e um worktree fora do repositório.
// criar <id> [descrição] grava tarefa.txt. Sem descrição, usa <id>.txt em multiPasta, se existir.
// deepseek lê <id>.arq em multiPasta. Os logs do Codex e do DeepSeek ficam em <id>.log.
// aplicar mescla os commits da tarefa com --no-ff. descartar remove o worktree e a branch.
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const BASE = __dirname;
const PROIBIDOS = new Set(['melhorias.js', 'senha-painel.js', 'painel-senha.json', 'ia-externa.js', 'coordenador.js', 'segredos.json', 'estado.json', 'config.json', 'tarefa.txt']);
const ACOES = new Set(['criar', 'codex', 'deepseek', 'testar', 'diff', 'aplicar', 'descartar']);
const WINDOWS = process.platform === 'win32';
const [acao, id, ...descricao] = process.argv.slice(2);

function lerConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(BASE, 'config.json'), 'utf8')) || {}; }
  catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}

function git(cwd, args, codigos = [0]) {
  const r = cp.spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (!codigos.includes(r.status)) throw new Error((r.stderr || r.stdout || 'git falhou').trim());
  return r.stdout;
}

function caminhoReal(alvo) {
  try { return fs.realpathSync.native(alvo); }
  catch (e) {
    const pai = path.dirname(alvo);
    if (e.code !== 'ENOENT' || pai === alvo) throw e;
    return path.join(caminhoReal(pai), path.basename(alvo));
  }
}

function dentro(raiz, alvo) {
  const rel = path.relative(raiz, alvo);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function removerWorktree(cop) {
  const modulos = path.join(cop, 'node_modules');
  if (fs.lstatSync(modulos, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(modulos);
  git(BASE, ['worktree', 'remove', '--force', cop]);
}

function testar(cop, arquivos) {
  for (const f of arquivos.filter((nome) => nome.endsWith('.js') && fs.existsSync(path.join(cop, nome)))) {
    const r = cp.spawnSync(process.execPath, ['--check', '--', f], { cwd: cop, stdio: 'inherit' });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error('Sintaxe com erro em ' + f);
  }
  const r = cp.spawnSync(process.execPath, ['--test', 'teste.js'], { cwd: cop, stdio: 'inherit' });
  if (r.error) throw r.error;
  process.exitCode = r.status ?? 1;
}

async function deepseek(cop, multi, tarefa, cfg) {
  const ia = require('./ia-externa').criarIAExterna({ base: BASE, cfg, log: console.log });
  if (!ia.temDeepseek()) throw new Error('DeepSeek sem chave em segredos.json');
  const pedido = fs.readFileSync(tarefa, 'utf8');
  const lista = fs.readFileSync(path.join(multi, id + '.arq'), 'utf8').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  function arquivo(f) {
    const alvo = path.resolve(cop, f);
    if (!dentro(cop, alvo) || path.relative(alvo, caminhoReal(alvo)) || PROIBIDOS.has(path.basename(alvo).toLowerCase())) {
      throw new Error('Arquivo não permitido: ' + f);
    }
    return alvo;
  }
  const contexto = () => lista.map((f) => '===== ' + f + ' =====\n' + fs.readFileSync(arquivo(f), 'utf8').replace(/\r\n/g, '\n')).join('\n\n');
  const sistema = 'Você é um desenvolvedor Node.js sênior alterando a ponte WhatsApp⇄Slack. Responda SOMENTE neste formato, sem markdown em volta:\n### ARQUIVO: nome.js\n<<<<<<< BUSCAR\ntrecho EXATO que existe hoje (aparece uma única vez; inclua linhas vizinhas)\n=======\ntrecho novo\n>>>>>>> TROCAR\n(repita blocos; arquivo novo: <<<<<<< NOVO ... >>>>>>> FIM). No final: "RESUMO:" com até 3 linhas em português. Regras: estilo e português do projeto; sem segredos, eval, execução de comandos por mensagem; não altere melhorias.js, senha-painel.js, ia-externa.js, coordenador.js; novos testes em teste.js usando test() e assert como os existentes.';
  const msgs = [{ role: 'system', content: sistema }, { role: 'user', content: pedido + '\n\nArquivos atuais:\n' + contexto() }];
  const mudou = new Set(), respostas = [];
  let erros = [];
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const resp = await ia.deepseek(msgs, { maxTokens: 8000 });
    respostas.push(resp);
    fs.writeFileSync(path.join(multi, id + '.log'), respostas.join('\n\n'));
    for (const [, f] of resp.matchAll(/^### ARQUIVO:\s*([^\r\n]+)/gm)) arquivo(f.trim().replace(/['"\x60]/g, ''));
    const resultado = ia.aplicarBlocos(resp, cop);
    resultado.mudou.forEach((f) => mudou.add(f));
    erros = resultado.erros;
    if (!erros.length) break;
    msgs.push({ role: 'assistant', content: resp }, { role: 'user', content: 'Corrija somente os blocos que falharam:\n' + erros.join('\n') + '\n\nArquivos atuais:\n' + contexto() });
  }
  console.log('deepseek: mudou ' + ([...mudou].join(', ') || 'nada') + '; erros: ' + (erros.join(' | ') || 'nenhum'));
  if (erros.length) process.exitCode = 1;
}

async function executar() {
  if (!ACOES.has(acao) || !id) {
    throw new Error('uso: node coordenador.js criar|codex|deepseek|testar|diff|aplicar|descartar <id> [descrição]');
  }
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id)) throw new Error('ID inválido: ' + id);

  const cfg = process.env.PONTE_MULTI && acao !== 'deepseek' ? {} : lerConfig();
  const multi = caminhoReal(path.resolve(BASE, process.env.PONTE_MULTI || cfg.multiPasta || path.join(os.homedir(), 'ponte-work', 'multi')));
  const cop = path.join(multi, id), ramo = 't/' + id, tarefa = path.join(cop, 'tarefa.txt');
  const worktrees = git(BASE, ['worktree', 'list', '--porcelain', '-z']).split('\0\0').filter(Boolean)
    .map((registro) => {
      const [local, ...dados] = registro.split('\0');
      return { local: caminhoReal(local.slice('worktree '.length)), dados };
    });
  const principal = worktrees[0].local;
  if (worktrees.some(({ local }) => dentro(local, multi))) {
    throw new Error('multiPasta deve ficar fora dos worktrees do repositório: ' + multi);
  }

  if (acao === 'criar') {
    if (fs.lstatSync(cop, { throwIfNoEntry: false })) throw new Error('Pasta da tarefa já existe: ' + cop);
    const roteiro = path.join(multi, id + '.txt');
    let pedido = '';
    if (descricao.length) pedido = descricao.join(' ') + '\n';
    else if (fs.existsSync(roteiro)) pedido = fs.readFileSync(roteiro, 'utf8');
    fs.mkdirSync(multi, { recursive: true });
    git(BASE, ['worktree', 'add', '-b', ramo, cop, 'HEAD']);
    try {
      fs.symlinkSync(path.join(principal, 'node_modules'), path.join(cop, 'node_modules'), WINDOWS ? 'junction' : 'dir');
      fs.writeFileSync(tarefa, pedido, { flag: 'wx' });
    } catch (e) {
      removerWorktree(cop);
      git(BASE, ['branch', '-D', ramo]);
      throw e;
    }
    console.log('Worktree criado em ' + cop + ' (branch ' + ramo + ').');
    return;
  }

  const registro = worktrees.find(({ local }) => !path.relative(local, cop));
  if (!registro?.dados.includes('branch refs/heads/' + ramo) || !fs.lstatSync(cop, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Worktree da tarefa não encontrado: ' + cop);

  if (acao === 'descartar') {
    removerWorktree(cop);
    git(BASE, ['branch', '-D', ramo]);
    console.log('Worktree removido de ' + cop + ' (branch ' + ramo + ' removida).');
    return;
  }

  if (acao === 'aplicar') {
    const mergeHead = git(BASE, ['rev-parse', '--git-path', 'MERGE_HEAD']).trim();
    if (fs.existsSync(path.resolve(BASE, mergeHead))) throw new Error('Já existe um merge em andamento no branch atual.');
    if (git(cop, ['status', '--porcelain', '--', '.', ':(exclude)tarefa.txt'])) {
      throw new Error('Faça o commit das mudanças da tarefa antes de aplicar.');
    }
    const protegidos = git(BASE, ['diff', '--name-only', '--no-renames', '-z', 'HEAD...' + ramo, '--', ...[...PROIBIDOS].map((f) => ':(icase)' + f)]);
    if (protegidos) throw new Error('Arquivos protegidos na tarefa: ' + protegidos.split('\0').filter(Boolean).join(', '));
    try {
      process.stdout.write(git(BASE, ['merge', '--no-ff', '--no-edit', ramo]));
    } catch (e) {
      if (!fs.existsSync(path.resolve(BASE, mergeHead))) throw e;
      try { git(BASE, ['merge', '--abort']); }
      catch (aborto) { throw new Error(e.message + '\nFalha ao abortar o merge: ' + aborto.message); }
      throw new Error('Merge abortado. ' + e.message);
    }
    return;
  }

  if (acao === 'deepseek') return deepseek(cop, multi, tarefa, cfg);

  const base = git(cop, ['merge-base', git(BASE, ['rev-parse', 'HEAD']).trim(), 'HEAD']).trim();
  const novos = () => git(cop, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.', ':(exclude)tarefa.txt']).split('\0').filter(Boolean);
  const mudados = () => [...new Set([...git(cop, ['diff', '--name-only', '-z', base, '--']).split('\0').filter(Boolean), ...novos()])];
  if (acao === 'codex') {
    const r = cp.spawnSync(WINDOWS ? 'codex.cmd' : 'codex', ['exec', '--sandbox', 'workspace-write', '-'], {
      cwd: cop, input: fs.readFileSync(tarefa, 'utf8'), encoding: 'utf8', shell: WINDOWS, timeout: 40 * 60000, maxBuffer: 20 * 1024 * 1024,
    });
    const log = path.join(multi, id + '.log');
    fs.writeFileSync(log, (r.stdout || '') + '\n--- stderr ---\n' + (r.stderr || ''));
    if (r.error) throw r.error;
    console.log('codex terminou (código ' + r.status + '); veja ' + log + '. Mudados: ' + (mudados().join(', ') || 'nenhum'));
    process.exitCode = r.status ?? 1;
  } else if (acao === 'testar') {
    testar(cop, mudados());
  } else if (acao === 'diff') {
    const diffs = [git(cop, ['diff', '--no-ext-diff', base, '--'])];
    for (const f of novos()) diffs.push(git(cop, ['diff', '--no-index', '--no-ext-diff', '--', '/dev/null', f], [0, 1]));
    process.stdout.write(diffs.join('') || 'Nenhuma alteração.\n');
  }
}

executar().catch((e) => {
  console.error('ERRO ' + (acao || 'coordenador') + ': ' + e.message);
  process.exitCode = 1;
});
