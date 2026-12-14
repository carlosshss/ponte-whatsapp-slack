'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { ID, SHA, AUTORIZACAO } = require('./publicacoes-chat');

const SERVICOS = ['ia', 'zap', 'vigia'];
const CONTROLE = new Set(['AGENTS.md', 'publicar.js', 'publicador-chat.js', 'publicacoes-chat.js', 'coordenador.js',
  's20/aplicar.js', 's20/iniciar.sh', 's20/parar.sh', 'senha-painel.js']);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const PASTA_PADRAO = path.resolve(__dirname, '..', 'ponte-work', 'publicador-chat');
// No S20 a fila, a versão no ar e a correção de testes são desta máquina: o laço roda aqui, sem ssh (T-0024).
const LOCAL = process.platform === 'android';

async function rodar(exe, args, { cwd, env = process.env, input, timeout = 30000 } = {}) {
  const tarefa = promisify(execFile)(exe, args, { cwd, env, timeout, encoding: 'utf8', maxBuffer: 15 * 1024 * 1024, windowsHide: true });
  tarefa.child.stdin.on('error', () => {});
  tarefa.child.stdin.end(input);
  try { return (await tarefa).stdout; }
  catch (e) {
    const diagnostico = [e.stdout, e.stderr].filter(Boolean).join('\n').trim();
    const ultimas = diagnostico.split('\n').slice(-9).join('\n');
    throw Object.assign(new Error(ultimas || e.message), { codigo: e.code });
  }
}

function servicosAfetados(alterados, arqs, ler) {
  const mudou = new Set(alterados);
  const disponiveis = new Set(arqs);
  function dependeDeMudanca(arquivo, vistos) {
    if (mudou.has(arquivo)) return true;
    if (vistos.has(arquivo) || !disponiveis.has(arquivo) || !arquivo.endsWith('.js')) return false;
    vistos.add(arquivo);
    const refs = ler(arquivo).matchAll(/\brequire\s*\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g);
    for (const [, ref] of refs) {
      const caminho = path.posix.join(path.posix.dirname(arquivo), ref);
      const modulo = [caminho, caminho + '.js', caminho + '.json', caminho + '/index.js'].find((f) => disponiveis.has(f) || mudou.has(f));
      if (modulo && dependeDeMudanca(modulo, vistos)) return true;
    }
    return false;
  }
  return SERVICOS.filter((nome) => dependeDeMudanca(nome + '.js', new Set()));
}

function criarPublicador({ base = __dirname, pasta = path.resolve(base, '..', 'ponte-work', 'publicador-chat'),
  executar = rodar, agora = Date.now, local = LOCAL } = {}) {
  const multi = path.join(pasta, 'tarefas');
  const git = (cwd, ...args) => executar('git', args, { cwd });
  /** A versão que está no ar, gravada pelo aplicar.js no fim de cada publicação. */
  const versaoNoAr = () => {
    try { return String(JSON.parse(fs.readFileSync(path.join(os.homedir(), 'ponte', 'VERSAO.json'), 'utf8')).commit || ''); } catch { return ''; }
  };
  const noS20 = (acao, id = '', input) => {
    if (!['fila', 'patch', 'atualizar', 'versao', 'reparar'].includes(acao) || (id && !ID.test(id))) throw new Error('Operação do publicador inválida.');
    if (local) {
      // No celular: mesma máquina, mesmos arquivos. O `versao` é só ler o VERSAO.json da ponte no ar.
      if (acao === 'versao') return Promise.resolve(JSON.stringify({ commit: versaoNoAr() }));
      return executar(process.execPath, [path.join(base, 'publicacoes-chat.js'), acao, ...(id ? [id] : [])],
        { cwd: base, input, timeout: acao === 'reparar' ? 980000 : 30000 });
    }
    return executar('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', 's20',
      `cd ~/ponte && node publicacoes-chat.js ${acao}${id ? ' ' + id : ''}`], { cwd: base, input, timeout: acao === 'reparar' ? 980000 : 30000 });
  };
  const conflitoFila = (e) => /A publicação mudou|A publicação está sendo atualizada/.test(String(e?.message || ''));
  const marcar = async (p, situacao, texto, campos = {}) => {
    const dados = { recebidoEm: p.em, situacao, texto, ...campos };
    for (let tentativa = 0; ; tentativa++) {
      try {
        return JSON.parse(await noS20('atualizar', p.id, JSON.stringify(dados)));
      } catch (e) {
        // Trava curta pode ser repetida; revisão alheia nunca pode ser adotada.
        if (!/A publicação está sendo atualizada/.test(e.message) || tentativa >= 3) throw e;
        await sleep(100 * (tentativa + 1));
      }
    }
  };
  const publicar = (...args) => executar(process.execPath, [path.join(base, 'publicar.js'), ...args], { cwd: base, timeout: 850000 });
  const conferirMaster = async () => {
    if ((await git(base, 'symbolic-ref', '--short', 'HEAD')).trim() !== 'master' || (await git(base, 'status', '--porcelain')).trim()) {
      throw new Error('O master precisa estar limpo para integrar com segurança.');
    }
    return (await git(base, 'rev-parse', 'HEAD')).trim();
  };

  async function integrar(p, master) {
    const task = 'chat-' + (p.edicao || p.id);
    const integra = path.join(pasta, task + '-' + master.slice(0, 12));
    const ramo = 't/' + task;
    const temRamo = async () => { try { await git(base, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + ramo); return true; } catch { return false; } };
    // Tentativa anterior que morreu no meio deixa worktree sem branch: é lixo, começa de novo (T-0032).
    if (!(await temRamo())) {
      for (const velho of [integra, path.join(multi, task)]) {
        if (!fs.existsSync(velho)) continue;
        try { await git(base, 'worktree', 'remove', '--force', velho); } catch { fs.rmSync(velho, { recursive: true, force: true }); }
      }
      fs.rmSync(path.join(pasta, task + '.patch'), { force: true });
    }
    if (!fs.existsSync(integra)) {
      await git(base, 'worktree', 'add', '-B', 'publicacao/' + path.basename(integra), integra, master);
    }
    const coord = (...args) => executar(process.execPath, [path.join(integra, 'coordenador.js'), ...args], {
      cwd: integra, env: { ...process.env, PONTE_MULTI: multi, PONTE_TESTES_NO_S20: '1' }, timeout: 220000,
    });
    const patch = path.join(pasta, task + '.patch');
    if (!(await temRamo())) {
      fs.writeFileSync(patch, await noS20('patch', p.edicao || p.id), { encoding: 'utf8', mode: 0o600 });
      await coord('importar', task, patch);
    }
    const mudou = (await git(integra, 'diff', '--name-only', '--no-renames', '-z', 't/' + task + '^', 't/' + task)).split('\0').filter(Boolean);
    if (mudou.some((f) => CONTROLE.has(f))) throw new Error('Essa edição toca os controles de publicação ou autenticação. A versão em uso foi preservada.');
    const tip = (await git(integra, 'rev-parse', 't/' + task)).trim();
    const juntos = (await git(integra, 'merge-base', 'HEAD', tip)).trim() === tip;
    if (!juntos) {
      const decisao = p.alvo === master ? p.decisao : null;
      if (decisao === 'tarefa' || decisao === 'atual') await coord('aceitar', task, decisao);
      else await coord('aplicar', task);
    }
    return (await git(integra, 'rev-parse', 'HEAD')).trim();
  }

  async function reiniciosPara(atual, candidato) {
    if (!SHA.test(atual)) throw new Error('A versão em uso não pôde ser confirmada no S20.');
    const alterados = (await git(base, 'diff', '--name-only', '--no-renames', '-z', atual, candidato)).split('\0');
    async function analisar(ref) {
      const arquivos = (await git(base, 'ls-tree', '-r', '--name-only', '-z', ref)).split('\0').filter((f) => /\.(js|json)$/.test(f));
      const fontes = new Map();
      // As dependências são poucas. Só os módulos alcançáveis pelos processos são carregados.
      const fila = SERVICOS.map((nome) => nome + '.js'), vistos = new Set();
      const disponiveis = new Set(arquivos);
      for (const f of fila) {
        if (vistos.has(f) || !disponiveis.has(f) || !f.endsWith('.js')) continue;
        vistos.add(f);
        const fonte = await git(base, 'show', ref + ':' + f);
        fontes.set(f, fonte);
        for (const [, dep] of fonte.matchAll(/\brequire\s*\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g)) {
          const caminho = path.posix.join(path.posix.dirname(f), dep);
          const modulo = [caminho, caminho + '.js', caminho + '/index.js'].find((x) => disponiveis.has(x));
          if (modulo) fila.push(modulo);
        }
      }
      return servicosAfetados(alterados, arquivos, (f) => fontes.get(f) || '');
    }
    if (alterados.includes('package.json') || alterados.includes('package-lock.json')) return SERVICOS;
    return [...new Set([...await analisar(atual), ...await analisar(candidato)])];
  }

  async function processar(p) {
    if (!ID.test(p.id) || p.autorizacao !== AUTORIZACAO || !['claude', 'codex', 'deepseek'].includes(p.ia) || !SHA.test(p.base)) {
      throw new Error('Pedido de publicação sem autorização válida.');
    }
    const atual = JSON.parse(await noS20('versao')).commit;
    if (p.versao && atual && p.versao.startsWith(atual)) return marcar(p, 'publicada', 'Edição salva no Git e versão conferida no S20.');
    try {
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      const master = await conferirMaster();
      const retomarPublicacao = p.versao === master && p.situacao === 'publicando';
      let candidato = p.versao;
      if (!retomarPublicacao) {
        p = await marcar(p, 'integrando', 'Salvando a edição no Git e conferindo conflitos com o trabalho atual.', { alvo: master, versao: null,
          limparDecisao: !!p.alvo && p.alvo !== master });
        candidato = await integrar(p, master);
        if (candidato === master && atual && candidato.startsWith(atual)) {
          return marcar(p, 'publicada', 'Essa edição já está integrada no Git e no S20.', { versao: candidato });
        }
        p = await marcar(p, 'testando', 'Rodando os testes no S20.', { limparDecisao: true });
        await publicar('--quem', p.ia, '--candidato', candidato);
        if (master !== await conferirMaster()) {
          return marcar(p, 'fila', 'O master avançou durante os testes. A edição será integrada novamente.', { alvo: null, tentarEm: 0 });
        }
      }
      const reinicios = await reiniciosPara(atual, candidato);
      p = await marcar(p, 'publicando', 'Edição testada. Publicando e reiniciando os processos afetados.', { versao: candidato });
      if (!retomarPublicacao) await git(base, 'merge', '--ff-only', candidato);
      await publicar('--quem', p.ia, '--esperado', candidato, '--ok-do-dono', p.autorizacao, '--reiniciar-servicos', reinicios.join(','));
      if (!candidato.startsWith(JSON.parse(await noS20('versao')).commit || '!')) throw new Error('O S20 não confirmou a versão publicada.');
      return marcar(p, 'publicada', 'Edição salva no Git, publicada e conferida no S20.' +
        (reinicios.length ? ' Serviços também reiniciados: ' + reinicios.join(', ') + '.' : ''));
    } catch (e) {
      // 409 da fila é recuperável: o laço relê a fila no próximo ciclo.
      if (conflitoFila(e)) throw e;
      if (e.codigo === 3 && p.situacao === 'integrando') {
        return marcar(p, 'conflito', 'A edição conflita com outra mudança. O Opus tentará resolver quando estiver disponível. Você também pode decidir aqui.',
          { limparDecisao: true, tentarEm: agora() + 10 * 60000 });
      }
      if (p.situacao === 'testando' && !p.reparou && /os testes falharam no celular/i.test(e.message)) {
        p = await marcar(p, 'testando', 'A IA está corrigindo uma falha encontrada nos testes do S20.');
        try {
          const nova = JSON.parse(await noS20('reparar', p.id, e.message));
          return marcar(p, 'fila', 'A IA salvou uma correção. Os testes e a publicação serão retomados.', { edicao: nova.id, reparou: true, tentarEm: 0 });
        } catch (falha) {
          if (conflitoFila(falha)) throw falha;
          return marcar(p, 'falhou', 'A IA não conseguiu corrigir a falha dos testes. ' + falha.message);
        }
      }
      if (/já tem uma publicação|master mudou|master precisa estar limpo/i.test(e.message)) {
        return marcar(p, p.situacao === 'publicando' ? 'publicando' : 'fila', 'Aguardando o repositório ou outra publicação ficar disponível.', { tentarEm: agora() + 30000 });
      }
      return marcar(p, 'falhou', e.message);
    }
  }

  async function fila() { return JSON.parse(await noS20('fila')); }
  return { fila, processar };
}

async function executarFila(umaVez) {
  fs.mkdirSync(PASTA_PADRAO, { recursive: true, mode: 0o700 });
  const trava = path.join(PASTA_PADRAO, 'publicador.pid');
  try {
    const pid = Number(fs.readFileSync(trava, 'utf8'));
    if (Number.isSafeInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); return; } catch (e) { if (e.code !== 'ESRCH') throw e; }
    }
    fs.rmSync(trava, { force: true });
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  try { fs.writeFileSync(trava, String(process.pid), { flag: 'wx', mode: 0o600 }); }
  catch (e) { if (e.code === 'EEXIST') return; throw e; }
  const libertar = () => { try { fs.rmSync(trava, { force: true }); } catch { /* o próximo processo confere o PID */ } };
  process.once('exit', libertar);
  const publicador = criarPublicador();
  try {
    do {
      try {
        const [proxima] = await publicador.fila();
        if (proxima) {
          const r = await publicador.processar(proxima);
          console.log(new Date().toISOString(), r.id, r.situacao);
        }
      } catch (e) {
        console.error(new Date().toISOString(), /A publicação mudou|A publicação está sendo atualizada/.test(e.message) ? 'Fila alterada; releitura automática no próximo ciclo. ' + e.message : e.message);
        if (umaVez) throw e;
      }
      if (!umaVez) await sleep(8000);
    } while (!umaVez);
  } finally { process.removeListener('exit', libertar); libertar(); }
}

if (require.main === module) executarFila(process.argv.includes('--uma-vez')).catch(() => { process.exitCode = 1; });
module.exports = { criarPublicador, servicosAfetados, LOCAL };