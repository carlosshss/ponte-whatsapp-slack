// Coordenação multi-agente: cada tarefa tem uma branch e um worktree fora do repositório.
// criar <id> [descrição] grava tarefa.txt. Sem descrição, usa <id>.txt em multiPasta, se existir.
// deepseek lê <id>.arq em multiPasta. Os logs do Codex e do DeepSeek ficam em <id>.log.
// aplicar mescla a tarefa. Em conflito, Opus ou o dono resolve em outro worktree.
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const BASE = __dirname;
// Só dado de produção e a maquinaria de instalação ficam fora do alcance das IAs; o código é todo delas (T-0031).
const PROIBIDOS = new Set(['senha-painel.js', 'painel-senha.json', 'coordenador.js', 'segredos.json', 'estado.json', 'config.json', 'tarefa.txt']);
const ACOES = new Set(['criar', 'importar', 'codex', 'deepseek', 'testar', 'diff', 'aplicar', 'aceitar', 'rejeitar', 'descartar']);
const WINDOWS = process.platform === 'win32';
const [acao, id, ...descricao] = process.argv.slice(2);
const conflitoPendente = (texto) => Object.assign(new Error(texto), { conflitoPendente: true });

function lerConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(BASE, 'config.json'), 'utf8')) || {}; }
  catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}

function rodarGit(cwd, args, codigos = [0]) {
  const r = cp.spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (!codigos.includes(r.status)) throw new Error((r.stderr || r.stdout || 'git falhou').trim());
  return r;
}

function git(cwd, args, codigos) {
  return rodarGit(cwd, args, codigos).stdout;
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
  return r.status ?? 1;
}

async function comTrava(arquivo, tarefa) {
  let fd;
  try { fd = fs.openSync(arquivo, 'wx'); }
  catch (e) { if (e.code === 'EEXIST') throw new Error('Já existe uma operação nesta tarefa: ' + arquivo); throw e; }
  try {
    fs.writeFileSync(fd, String(process.pid));
    return await tarefa();
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(arquivo);
  }
}

async function integrar({ cop, multi, cfg, principal }) {
  const lerHead = (cwd, ref = 'HEAD') => git(cwd, ['rev-parse', '--verify', ref]).trim();
  const alvo = lerHead(BASE);
  const origem = lerHead(cop);
  const ramoAlvo = git(BASE, ['symbolic-ref', 'HEAD']).trim();
  const caminhoGit = (cwd, ref) => path.resolve(cwd, git(cwd, ['rev-parse', '--git-path', ref]).trim());
  function conferirDestino() {
    if (lerHead(BASE) !== alvo || git(BASE, ['symbolic-ref', 'HEAD']).trim() !== ramoAlvo || lerHead(cop) !== origem) {
      throw new Error('O branch de destino ou da tarefa avançou. Rode aplicar novamente para revisar os commits atuais.');
    }
    if (fs.existsSync(caminhoGit(BASE, 'MERGE_HEAD')) || git(BASE, ['status', '--porcelain'])) {
      throw new Error('O destino tem um merge em andamento ou mudanças locais. Preserve esse trabalho antes de aplicar.');
    }
  }
  conferirDestino();
  if (git(cop, ['status', '--porcelain', '--', '.', ':(exclude)tarefa.txt'])) {
    throw new Error('Faça o commit das mudanças da tarefa antes de aplicar.');
  }
  const protegidos = git(BASE, ['diff', '--name-only', '--no-renames', '-z', alvo + '...' + origem, '--', ...[...PROIBIDOS].map((f) => ':(icase)' + f)]);
  if (protegidos) throw new Error('Arquivos protegidos na tarefa: ' + protegidos.split('\0').filter(Boolean).join(', '));

  const travaDestino = caminhoGit(BASE, 'ponte-integracao.lock');
  if (acao === 'aplicar' && rodarGit(BASE, ['merge-tree', '--write-tree', '--quiet', alvo, origem], [0, 1]).status === 0) {
    return comTrava(travaDestino, () => {
      conferirDestino();
      try { process.stdout.write(git(BASE, ['-c', 'merge.autostash=false', 'merge', '--no-ff', '--no-edit', origem])); }
      catch (e) {
        const mergeHead = caminhoGit(BASE, 'MERGE_HEAD');
        if (fs.existsSync(mergeHead) && lerHead(BASE, 'MERGE_HEAD') === origem) git(BASE, ['merge', '--abort']);
        throw e;
      }
    });
  }

  const nome = id + '-' + alvo.slice(0, 12) + '-' + origem.slice(0, 12);
  const pasta = path.join(multi, 'revisoes');
  const revisao = path.join(pasta, nome);
  const rejeitada = revisao + '.rejeitada';
  const pendente = 'Revisão em ' + revisao + '. Para aceitar os trechos da tarefa, rode aceitar ' + id +
    ' tarefa. Para manter os trechos atuais, rode aceitar ' + id + ' atual. Você também pode resolver no worktree e rodar aceitar ' + id +
    ', rejeitar ' + id + ' ou tentar o Opus outra vez com aplicar ' + id + '.';
  fs.mkdirSync(pasta, { recursive: true });
  return comTrava(revisao + '.lock', async () => {
    if (fs.existsSync(rejeitada)) throw new Error('Esta combinação de commits foi rejeitada. O branch da tarefa está preservado.');
    if (!fs.existsSync(revisao)) {
      if (acao !== 'aplicar') throw new Error('Não há revisão para esses commits. Rode aplicar ' + id + ' primeiro.');
      git(BASE, ['worktree', 'add', '-b', 'revisao/' + nome, revisao, alvo]);
      fs.symlinkSync(path.join(principal, 'node_modules'), path.join(revisao, 'node_modules'), WINDOWS ? 'junction' : 'dir');
    }
    if (acao === 'rejeitar') {
      fs.writeFileSync(rejeitada, origem + '\n', { flag: 'wx' });
      console.log('Revisão rejeitada. O branch e os arquivos de revisão foram preservados.');
      return;
    }
    const mergeHead = caminhoGit(revisao, 'MERGE_HEAD');
    const headRevisao = lerHead(revisao);
    if (headRevisao === alvo && !fs.existsSync(mergeHead) && acao === 'aplicar') {
      git(revisao, ['-c', 'merge.conflictStyle=diff3', '-c', 'merge.autostash=false', 'merge', '--no-commit', '--no-ff', origem], [0, 1]);
    }
    if (fs.existsSync(mergeHead)) {
      if (headRevisao !== alvo || lerHead(revisao, 'MERGE_HEAD') !== origem) throw new Error('A revisão pertence a outro merge.');
      const arquivos = git(revisao, ['diff', '--name-only', '--diff-filter=U', '-z']).split('\0').filter(Boolean);
      const escolha = acao === 'aceitar' ? descricao[0] : null;
      if (acao === 'aplicar' || escolha) {
        if (!arquivos.length || git(revisao, ['diff', 'AUTO_MERGE', '--'])) throw conflitoPendente(pendente);
        try {
          const { consultarConflito, resolverTrechos } = require('./conflitos-git');
          await resolverTrechos({ pasta: revisao, arquivos, escolha, decidir: (entrada) => consultarConflito(entrada, cfg, BASE) });
          git(revisao, ['--literal-pathspecs', 'add', '--', ...arquivos]);
        } catch (e) {
          const motivo = escolha ? 'A escolha exige resolução manual.' : 'A decisão do Opus ficou pendente.';
          throw conflitoPendente(motivo + ' ' + e.message + '\n' + pendente);
        }
      } else if (arquivos.length) {
        throw conflitoPendente('Ainda há arquivos em conflito. ' + pendente);
      }
      if (rodarGit(revisao, ['diff', '--quiet'], [0, 1]).status !== 0) throw new Error('Adicione os arquivos resolvidos. ' + pendente);
      git(revisao, ['-c', 'core.whitespace=cr-at-eol', 'diff', '--cached', '--check']);
      const alterados = git(revisao, ['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean);
      if (process.env.PONTE_TESTES_NO_S20 !== '1' && testar(revisao, alterados)) {
        throw conflitoPendente('A resolução falhou nos testes. ' + pendente);
      }
      git(revisao, ['commit', '-m', 'Resolve conflito da tarefa ' + id + (acao === 'aplicar' ? ' pela cadeia de IA' : ' por decisão do dono')]);
    }
    const candidato = lerHead(revisao);
    const pais = git(revisao, ['show', '-s', '--format=%P', candidato]).trim();
    if (pais !== alvo + ' ' + origem) throw new Error('A revisão ainda não tem um commit de merge válido. ' + pendente);
    return comTrava(travaDestino, () => {
      conferirDestino();
      process.stdout.write(git(BASE, ['merge', '--ff-only', candidato]));
    });
  });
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
    const resp = await ia.deepseek(msgs, { maxTokens: 8000, erroSeTruncar: true });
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
    throw new Error('uso: node coordenador.js criar|importar|codex|deepseek|testar|diff|aplicar|aceitar|rejeitar|descartar <id> [descrição ou patch]');
  }
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id)) throw new Error('ID inválido: ' + id);
  if (acao === 'aceitar' && descricao.length && (descricao.length !== 1 || !['atual', 'tarefa'].includes(descricao[0]))) {
    throw new Error('uso: node coordenador.js aceitar <id> [atual|tarefa]');
  }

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

  if (acao === 'criar' || acao === 'importar') {
    if (fs.lstatSync(cop, { throwIfNoEntry: false })) throw new Error('Pasta da tarefa já existe: ' + cop);
    const roteiro = path.join(multi, id + '.txt');
    let pedido = '';
    let de = 'HEAD', patch;
    if (acao === 'importar') {
      if (descricao.length !== 1) throw new Error('uso: node coordenador.js importar <id> <arquivo.patch>');
      patch = path.resolve(descricao[0]);
      const stat = fs.statSync(patch);
      if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error('Tamanho ou tipo de patch inválido.');
      const ref = fs.readFileSync(patch, 'utf8').match(/^Ponte-base: ([a-f0-9]{10,64})\r?\n/);
      if (!ref) throw new Error('O patch não identifica a versão da Ponte em que foi criado.');
      de = git(BASE, ['rev-parse', '--verify', ref[1] + '^{commit}']).trim();
      if (rodarGit(BASE, ['merge-base', '--is-ancestor', de, 'HEAD'], [0, 1]).status !== 0) {
        throw new Error('A versão de origem do patch não é antepassada do branch atual.');
      }
      pedido = 'Edição importada do painel da Ponte.\n';
    } else if (descricao.length) pedido = descricao.join(' ') + '\n';
    else if (fs.existsSync(roteiro)) pedido = fs.readFileSync(roteiro, 'utf8');
    fs.mkdirSync(multi, { recursive: true });
    git(BASE, ['worktree', 'add', '-b', ramo, cop, de]);
    try {
      fs.symlinkSync(path.join(principal, 'node_modules'), path.join(cop, 'node_modules'), WINDOWS ? 'junction' : 'dir');
      fs.writeFileSync(tarefa, pedido, { flag: 'wx' });
      if (patch) {
        git(cop, ['apply', '--index', '--', patch]);
        const arquivos = git(cop, ['diff', '--cached', '--name-only', '-z']).split('\0');
        if (arquivos.some((nome) => PROIBIDOS.has(path.basename(nome).toLowerCase()))) throw new Error('O patch contém arquivos protegidos.');
        git(cop, ['commit', '-m', 'Importa edição do chat da Ponte']);
      }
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
  const travaTarefa = path.join(multi, id + '.lock');

  if (acao === 'descartar') {
    return comTrava(travaTarefa, () => {
      removerWorktree(cop);
      git(BASE, ['branch', '-D', ramo]);
      console.log('Worktree removido de ' + cop + ' (branch ' + ramo + ' removida).');
    });
  }

  if (acao === 'aplicar' || acao === 'aceitar' || acao === 'rejeitar') {
    return comTrava(travaTarefa, () => integrar({ cop, multi, cfg, principal }));
  }

  if (acao === 'deepseek') return comTrava(travaTarefa, () => deepseek(cop, multi, tarefa, cfg));

  const base = git(cop, ['merge-base', git(BASE, ['rev-parse', 'HEAD']).trim(), 'HEAD']).trim();
  const novos = () => git(cop, ['ls-files', '--others', '--exclude-standard', '-z', '--', '.', ':(exclude)tarefa.txt']).split('\0').filter(Boolean);
  const mudados = () => [...new Set([...git(cop, ['diff', '--name-only', '-z', base, '--']).split('\0').filter(Boolean), ...novos()])];
  if (acao === 'codex') {
    return comTrava(travaTarefa, () => {
      const r = cp.spawnSync(WINDOWS ? 'codex.cmd' : 'codex', ['exec', '--sandbox', 'workspace-write', '-'], {
        cwd: cop, input: fs.readFileSync(tarefa, 'utf8'), encoding: 'utf8', shell: WINDOWS, timeout: 40 * 60000, maxBuffer: 20 * 1024 * 1024,
      });
      const log = path.join(multi, id + '.log');
      fs.writeFileSync(log, (r.stdout || '') + '\n--- stderr ---\n' + (r.stderr || ''));
      if (r.error) throw r.error;
      console.log('codex terminou (código ' + r.status + '); veja ' + log + '. Mudados: ' + (mudados().join(', ') || 'nenhum'));
      process.exitCode = r.status ?? 1;
    });
  } else if (acao === 'testar') {
    process.exitCode = testar(cop, mudados());
  } else if (acao === 'diff') {
    const diffs = [git(cop, ['diff', '--no-ext-diff', base, '--'])];
    for (const f of novos()) diffs.push(git(cop, ['diff', '--no-index', '--no-ext-diff', '--', '/dev/null', f], [0, 1]));
    process.stdout.write(diffs.join('') || 'Nenhuma alteração.\n');
  }
}

executar().catch((e) => {
  console.error('ERRO ' + (acao || 'coordenador') + ': ' + e.message);
  process.exitCode = e.conflitoPendente ? 3 : 1;
});
