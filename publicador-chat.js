'use strict';
/**
 * O publicador ÚNICO da ponte (T-0044). Consome a fila comum (fila-publicacao.js) e os pedidos do Chat em lotes:
 * junta os commits sobre o master, resolve conflito num worktree separado, testa uma vez o conjunto e instala pelo publicar.js.
 * A trava vale do começo da junção ao fim da instalação. Item sem ok do dono é testado e fica esperando o toque dele.
 * Se o master andar no meio, o novo master entra no trabalho já feito: nada é descartado.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const { ID, SHA, AUTORIZACAO } = require('./publicacoes-chat');
const { criarFila, marca } = require('./fila-publicacao');

const SERVICOS = ['ia', 'zap', 'vigia', 'leitor'];
// O leitor dos apps troca de versão sozinho, numa pausa dele: não derruba nada e não precisa de autorização à parte.
const TROCA_SOZINHO = 'leitor';
const CONTROLE = new Set(['AGENTS.md', 'publicar.js', 'publicador-chat.js', 'publicacoes-chat.js', 'fila-publicacao.js', 'conflitos-git.js', 'coordenador.js',
  's20/aplicar.js', 's20/iniciar.sh', 's20/parar.sh', 's20/sincronizar-github.sh', 's20/espelhar-github.sh', 'senha-painel.js']);
/** Não é defeito da mudança: o item continua na fila e tenta de novo sozinho. */
const PASSAGEIRO = /já tem uma publicação|master mudou|master precisa estar limpo|não está no master|sem salvar no git|sem rede|melhoria sendo feita|mudou enquanto eu testava|não respondeu|a ponte não fechou/i;
const FALHA_DE_TESTE = /os testes falharam no celular/i;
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
  executar = rodar, agora = Date.now, local = LOCAL, fila: comum = criarFila({ raiz: pasta }), decidir = null } = {}) {
  let chave = ''; // a trava que este ciclo segura, repassada ao publicar.js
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
  const publicar = (...args) => executar(process.execPath, [path.join(base, 'publicar.js'), ...args], { cwd: base, timeout: 850000, env: { ...process.env, PONTE_TRAVA: chave } });
  const conferirMaster = async () => {
    if ((await git(base, 'symbolic-ref', '--short', 'HEAD')).trim() !== 'master' || (await git(base, 'status', '--porcelain')).trim()) {
      throw new Error('O master precisa estar limpo para integrar com segurança.');
    }
    return (await git(base, 'rev-parse', 'HEAD')).trim();
  };

  /** Transforma a edição do Chat num commit de branch (t/chat-<id>). Quem junta é o lote, como qualquer outro commit. */
  async function commitDoChat(p, master) {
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
      await git(base, 'worktree', 'add', '--detach', integra, master);
    }
    try {
      const coord = (...args) => executar(process.execPath, [path.join(integra, 'coordenador.js'), ...args], {
        cwd: integra, env: { ...process.env, PONTE_MULTI: multi }, timeout: 220000,
      });
      const patch = path.join(pasta, task + '.patch');
      if (!(await temRamo())) {
        fs.writeFileSync(patch, await noS20('patch', p.edicao || p.id), { encoding: 'utf8', mode: 0o600 });
        await coord('importar', task, patch);
      }
      const mudou = (await git(integra, 'diff', '--name-only', '--no-renames', '-z', 't/' + task + '^', 't/' + task)).split('\0').filter(Boolean);
      if (mudou.some((f) => CONTROLE.has(f))) throw new Error('Essa edição toca os controles de publicação ou autenticação. A versão em uso foi preservada.');
      return (await git(integra, 'rev-parse', 't/' + task)).trim();
    } finally { await git(base, 'worktree', 'remove', '--force', integra).catch(() => {}); }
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
    const doPacote = alterados.includes('package.json') || alterados.includes('package-lock.json') ? SERVICOS.filter((s) => s !== TROCA_SOZINHO) : []; // o leitor não usa dependência de fora
    return [...new Set([...doPacote, ...await analisar(atual), ...await analisar(candidato)])];
  }

  const contem = (dentroDe, commit) => git(base, 'merge-base', '--is-ancestor', commit, dentroDe).then(() => true, () => false);
  /**
   * Cartão que falhou (ou ficou em conflito) mas cujo commit já entrou no ar por outra publicação
   * deixa de dizer "não subiu": vira publicada, com o nome de quem o levou. Antes ficava "falhou"
   * para sempre, mesmo com o código rodando no S20 (16/12: Casa R12, R13 e R14).
   */
  async function resolverAntigos(versao, levou) {
    for (const i of comum.todos().filter((x) => ['falhou', 'conflito'].includes(x.situacao) && x.commit)) {
      try {
        if (await contem(versao, i.commit)) comum.atualizar(i.id, { situacao: 'publicada', versao, texto: 'Já está no ar: entrou junto com ' + levou + '.' });
      } catch (e) { console.error(new Date().toISOString(), 'não conferi o cartão ' + i.id + ': ' + e.message); }
    }
  }
  /** Worktree solto em `ponta`, apagado no fim. */
  async function naArvore(ponta, f) {
    const onde = path.join(pasta, 'junta-' + ponta.slice(0, 10) + '-' + Math.random().toString(36).slice(2, 8));
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    await git(base, 'worktree', 'add', '--detach', onde, ponta);
    try { return await f(onde); } finally {
      await git(base, 'worktree', 'remove', '--force', onde).catch(() => { fs.rmSync(onde, { recursive: true, force: true }); });
    }
  }
  const emMerge = (cwd) => git(cwd, 'rev-parse', '--verify', '--quiet', 'MERGE_HEAD').then(() => true, () => false);

  /** Junta `commit` em cima de `ponta` com merge normal. Devolve o commit resultante; em conflito sem solução, erro com `conflito: true`. */
  async function juntar(ponta, commit, { titulo = '', escolha = null, quem = 'publicador' } = {}) {
    if (await contem(ponta, commit)) return ponta;
    if (await contem(commit, ponta)) return commit;
    const texto = 'Junta: ' + (titulo || commit.slice(0, 10));
    const limpo = await naArvore(ponta, async (cwd) => {
      try { await git(cwd, 'merge', '--no-ff', '-m', texto, commit); return (await git(cwd, 'rev-parse', 'HEAD')).trim(); }
      catch (e) { if (!(await emMerge(cwd))) throw e; await git(cwd, 'merge', '--abort'); return ''; }
    });
    if (limpo) return limpo;
    // Conflito: outro worktree, com a versão de origem à mostra, para o Opus decidir só os trechos em disputa.
    const semSaida = (motivo) => Object.assign(new Error('conflito sem solução automática: ' + motivo), { conflito: true });
    const resolvido = await naArvore(ponta, async (cwd) => {
      await git(cwd, '-c', 'merge.conflictStyle=diff3', 'merge', '--no-commit', '--no-ff', commit).catch(() => {});
      const arquivos = (await git(cwd, 'diff', '--name-only', '--diff-filter=U', '-z')).split('\0').filter(Boolean);
      if (!arquivos.length) throw semSaida('o Git não disse em que arquivos');
      try {
        const { consultarConflito, resolverTrechos } = require('./conflitos-git');
        const producao = path.join(os.homedir(), 'ponte'); // é lá que mora o token da estação de IA
        await resolverTrechos({ pasta: cwd, arquivos, escolha, decidir: decidir || ((entrada) => consultarConflito(entrada, {}, local ? producao : base)) });
        await git(cwd, '--literal-pathspecs', 'add', '--', ...arquivos);
        await git(cwd, '-c', 'core.whitespace=cr-at-eol', 'diff', '--cached', '--check', '--', ...arquivos);
        for (const f of arquivos.filter((x) => x.endsWith('.js'))) await executar(process.execPath, ['--check', f], { cwd });
      } catch (e) { throw semSaida(String(e.message).slice(0, 400)); }
      await git(cwd, 'commit', '-m', texto + ' (conflito em ' + arquivos.join(', ') + ')');
      return (await git(cwd, 'rev-parse', 'HEAD')).trim();
    });
    // A resolução só vale com a suíte inteira passando.
    try { await testar(resolvido, quem); }
    catch (e) { if (FALHA_DE_TESTE.test(e.message)) throw semSaida('a versão resolvida não passou nos testes. ' + e.message); throw e; }
    return resolvido;
  }

  /** Cada commit é testado uma vez: o aplicar.js guarda o resultado pelo hash. */
  async function testar(commit, quem) {
    if (comum.passou(commit)) return;
    await publicar('--quem', quem, '--candidato', commit);
  }

  /** Item da fila comum e pedido do Chat com a mesma cara para o lote. */
  function deFila(item) {
    let i = item;
    return {
      quem: i.quem, titulo: i.titulo || i.commit.slice(0, 10), ok: i.ok, reinicios: i.reinicios || [], item: () => i,
      commit: async () => i.integrado || i.commit,
      marcar: async (situacao, texto, campos = {}) => { i = comum.atualizar(i.id, { situacao, texto, ...campos }); return i; },
      async conflito(e) {
        const ramo = 'conflito-' + marca(new Date(agora())) + '-' + i.commit.slice(0, 6);
        await git(base, 'branch', ramo, i.commit);
        comum.avisar('⚠️ *' + this.titulo + '* (' + i.quem + ') bate de frente com outra mudança e não consegui juntar as duas. Nada mudou na ponte. O trabalho ficou guardado em *' + ramo + '*.');
        return this.marcar('conflito', e.message, { ramo });
      },
      async falhou(e) {
        const falhouTeste = FALHA_DE_TESTE.test(e.message);
        // O aplicador já devolve os nomes dos testes, não a saída bruta (que pode conter dados).
        const nomes = falhouTeste ? String(e.message).split(/\r?\n/).filter(l=>/^✖\s+/.test(l))
          .slice(0,5).map(l=>l.replace(/^✖\s+/,'').replace(/[\u0000-\u001f\u007f]/g,'').slice(0,150)) : [];
        const detalhe = falhouTeste ? (nomes.length ? '\nTestes que falharam:\n'+nomes.map(n=>'• '+n).join('\n') :
          '\nO relatório não trouxe nomes de testes. Confira os detalhes da fila de publicação.') : '';
        comum.avisar('⚠️ *' + this.titulo + '* (' + i.quem + ') não entrou no ar: ' + (falhouTeste ? 'quebrou testes que funcionavam' : 'a instalação não deu certo') + '. O trabalho continua guardado no Git.'+detalhe);
        return this.marcar('falhou', String(e.message).slice(0, 1400));
      },
      esperar() { return this.marcar('fila', 'Aguardando o repositório ou outra publicação ficar disponível.', { tentarEm: agora() + 60000 }); },
      publicada(texto) { return this.marcar('publicada', texto, this.levou?.length ? { levou: this.levou } : {}); },
    };
  }
  function deChat(pedido) {
    let p = pedido;
    const tarefa = {
      quem: p.ia, titulo: 'edição do Chat', ok: p.autorizacao, reinicios: SERVICOS, item: () => p, chat: true,
      escolha: (master) => (p.alvo === master && ['tarefa', 'atual'].includes(p.decisao) ? p.decisao : null),
      commit: (master) => commitDoChat(p, master),
      marcar: async (situacao, texto, campos) => { p = await marcar(p, situacao, texto, campos); return p; },
      conflito: () => tarefa.marcar('conflito', 'A edição conflita com outra mudança. O Opus tentará resolver quando estiver disponível. Você também pode decidir aqui.',
        { limparDecisao: true, tentarEm: agora() + 10 * 60000 }),
      async falhou(e) {
        if (FALHA_DE_TESTE.test(e.message) && !p.reparou) {
          if (p.situacao !== 'testando') await tarefa.marcar('testando', 'Rodando os testes no S20.');
          await tarefa.marcar('testando', 'A IA está corrigindo uma falha encontrada nos testes do S20.');
          try {
            const nova = JSON.parse(await noS20('reparar', p.id, e.message));
            return await tarefa.marcar('fila', 'A IA salvou uma correção. Os testes e a publicação serão retomados.', { edicao: nova.id, reparou: true, tentarEm: 0 });
          } catch (falha) {
            if (conflitoFila(falha)) throw falha;
            return tarefa.marcar('falhou', 'A IA não conseguiu corrigir a falha dos testes. ' + falha.message);
          }
        }
        return tarefa.marcar('falhou', e.message);
      },
      esperar: () => tarefa.marcar('fila', 'Aguardando o repositório ou outra publicação ficar disponível.', { tentarEm: agora() + 30000 }),
      publicada: (texto, versao) => tarefa.marcar('publicada', texto, versao ? { versao } : {}),
    };
    return tarefa;
  }

  /** O problema é desta tarefa: registra nela e segue com as outras. O que é passageiro volta para a fila. */
  async function tratar(tarefa, e) {
    if (conflitoFila(e)) { tarefa.perdeu = e; return; }
    if (e.conflito) await tarefa.conflito(e);
    else if (!FALHA_DE_TESTE.test(e.message) && PASSAGEIRO.test(e.message)) await tarefa.esperar();
    else await tarefa.falhou(e);
  }

  /** Junta e testa as tarefas sobre o master. Devolve { candidato, master, dentro }. */
  async function montar(tarefas, partida = '') {
    let master = await conferirMaster();
    let candidato = partida ? await juntar(master, partida, { titulo: 'lote anterior' }) : master;
    const inicio = candidato;
    let dentro = [];
    for (const t of tarefas) {
      try {
        await t.marcar('integrando', 'Salvando a edição no Git e conferindo conflitos com o trabalho atual.', t.chat ? { alvo: master, versao: null, limparDecisao: !!t.item().alvo && t.item().alvo !== master } : {});
        t.tip = await t.commit(master);
        // o que esta mudança leva de novo: uma publicação pode carregar vários commits, e a Árvore mostra todos
        t.levou = String(await git(base, 'log', '--no-merges', '--format=%h %s', candidato + '..' + t.tip)).split('\n').filter(Boolean).slice(0, 60).map((l) => l.slice(0, 180));
        candidato = await juntar(candidato, t.tip, { titulo: t.titulo, quem: t.quem, escolha: t.escolha ? t.escolha(master) : null });
        dentro.push(t);
      } catch (e) { await tratar(t, e); }
    }
    for (const t of dentro) await t.marcar('testando', 'Rodando os testes no S20.', t.chat ? { limparDecisao: true } : {}).catch(async (e) => { if (!conflitoFila(e)) throw e; t.perdeu = e; });
    if (dentro.some((t) => t.perdeu)) throw dentro.find((t) => t.perdeu).perdeu; // pedido mudou no meio: remonta no próximo ciclo
    const quem = dentro.length === 1 ? dentro[0].quem : 'publicador';
    if (!dentro.length) return { candidato: inicio, master, dentro };
    try { await testar(candidato, quem); } catch (e) {
      if (!FALHA_DE_TESTE.test(e.message)) { for (const t of dentro) await tratar(t, e); return { candidato: inicio, master, dentro: [] }; }
      if (dentro.length === 1) { await tratar(dentro[0], e); return { candidato: inicio, master, dentro: [] }; }
      // O conjunto falhou: junta uma de cada vez para achar a culpada, e as boas seguem.
      const boas = []; candidato = inicio;
      for (const t of dentro) {
        try { const c = await juntar(candidato, t.tip, { titulo: t.titulo, quem: t.quem }); await testar(c, t.quem); candidato = c; boas.push(t); }
        catch (f) { await tratar(t, f); }
      }
      dentro = boas;
    }
    // O master andou durante os testes: traz o novo para dentro do que já foi feito e testa a soma.
    for (let vez = 0; dentro.length; vez++) {
      const agoraMaster = await conferirMaster();
      if (agoraMaster === master) break;
      if (vez === 5) { for (const t of dentro) await t.esperar(); return { candidato: inicio, master, dentro: [] }; }
      try { candidato = await juntar(candidato, agoraMaster, { titulo: 'master atual', quem }); await testar(candidato, quem); master = agoraMaster; }
      catch (e) { for (const t of dentro) await tratar(t, e); return { candidato: inicio, master, dentro: [] }; }
    }
    return { candidato, master, dentro };
  }

  /** Lote com ok do dono: junta, testa, leva ao master e instala. */
  async function publicarLote(tarefas) {
    const atual = JSON.parse(await noS20('versao')).commit || '';
    let montado;
    try { montado = await montar(tarefas); }
    catch (e) {
      if (conflitoFila(e)) throw e;
      for (const t of tarefas) await tratar(t, e);
      return;
    }
    const { candidato, dentro } = montado;
    if (!dentro.length) return;
    const noAr = async (versao) => !!versao && (candidato.startsWith(versao) || await contem(versao, candidato));
    if (await noAr(atual)) { for (const t of dentro) await t.publicada('Essa edição já está integrada no Git e no S20.', candidato); await resolverAntigos(candidato, dentro.map((t) => t.titulo).join('; ')); return; }
    try {
      const podem = new Set([TROCA_SOZINHO, ...dentro.flatMap((t) => t.reinicios)]);
      const afetados = await reiniciosPara(atual, candidato), reinicios = afetados.filter((s) => podem.has(s)), faltou = afetados.filter((s) => !podem.has(s)), outros = reinicios.filter((s) => s !== TROCA_SOZINHO);
      for (const t of dentro) await t.marcar('publicando', 'Edição testada. Publicando e reiniciando os processos afetados.', { versao: candidato });
      await git(base, 'merge', '--ff-only', candidato);
      await publicar('--quem', dentro.length === 1 ? dentro[0].quem : 'publicador', '--esperado', candidato,
        '--ok-do-dono', [...new Set(dentro.map((t) => t.ok))].join(' | ').slice(0, 600), '--reiniciar-servicos', reinicios.join(','));
      if (!(await noAr(JSON.parse(await noS20('versao')).commit))) throw new Error('O S20 não confirmou a versão publicada.');
      for (const t of dentro) await t.publicada('Edição salva no Git, publicada e conferida no S20.' + (outros.length ? ' Serviços também reiniciados: ' + outros.join(', ') + '.' : '') + (reinicios.includes(TROCA_SOZINHO) ? ' O leitor dos apps passa para a versão nova na próxima pausa dele.' : ''), candidato);
      await resolverAntigos(candidato, dentro.map((t) => t.titulo).join('; '));
      const doGit = dentro.filter((t) => !t.chat);
      if (doGit.length) comum.avisar('✅ No ar: ' + doGit.map((t) => t.titulo).join('; ') + '.' + (faltou.length ? ' Parte só vale depois de reiniciar: ' + faltou.join(', ') + '.' : ''));
    } catch (e) {
      if (conflitoFila(e)) throw e;
      for (const t of dentro) await tratar(t, e);
    }
  }

  /** Lote sem ok: junta com o que já esperava, testa e deixa pronto para o dono decidir com um toque. */
  async function prepararLote(itens) {
    const anterior = comum.lote();
    let antigos = anterior ? anterior.itens : [], tarefas = itens.map(deFila), m;
    try {
      try { m = await montar(tarefas, anterior ? anterior.candidato : ''); }
      catch (e) {
        if (!e.conflito || !anterior) throw e;
        // O lote que esperava não combina mais com o master: remonto item por item.
        tarefas = [...antigos.map((id) => deFila(comum.pegar(id))), ...tarefas]; antigos = [];
        m = await montar(tarefas);
      }
    } catch (e) { for (const t of tarefas) await tratar(t, e); return; }
    if (!m.dentro.length) return;
    const atual = JSON.parse(await noS20('versao')).commit || '';
    const novos = [];
    for (const t of m.dentro) { if (atual && await contem(atual, t.tip)) await t.publicada('Já está no ar.'); else novos.push(t); }
    if (!novos.length) return;
    const reinicios = await reiniciosPara(atual, m.candidato);
    const l = comum.guardarLote({ itens: [...antigos, ...novos.map((t) => t.item().id)], candidato: m.candidato, base: m.master, reinicios }, anterior);
    if (!l) { for (const t of novos) await t.marcar('fila', 'O lote anterior foi autorizado; entro no próximo.'); return; }
    await git(base, 'update-ref', 'refs/ponte/lote', m.candidato); // o candidato não some na limpeza do Git
  }

  const conferirPedido = (p) => {
    if (!ID.test(p.id) || p.autorizacao !== AUTORIZACAO || !['claude', 'codex', 'deepseek'].includes(p.ia) || !SHA.test(p.base)) {
      throw new Error('Pedido de publicação sem autorização válida.');
    }
  };
  /** Um pedido do Chat sozinho (o lote de um). */
  async function processar(p) {
    conferirPedido(p);
    const t = deChat(p);
    await publicarLote([t]);
    if (t.perdeu) throw t.perdeu;
    return t.item();
  }

  async function fila() { return JSON.parse(await noS20('fila')); }
  /** Uma volta do publicador. Devolve quantos itens andaram. */
  async function ciclo() {
    const doChat = [];
    for (const p of await fila()) { try { conferirPedido(p); doChat.push(p); } catch (e) { console.error(p.id, e.message); } }
    const meus = comum.pendentes(), comOk = meus.filter((i) => i.ok), semOk = meus.filter((i) => !i.ok);
    if (!doChat.length && !meus.length) return 0;
    const trava = comum.pegarTrava('publicador');
    if (!trava) return 0; // alguém está publicando: a fila espera, nada se perde
    chave = trava.chave;
    try {
      if (doChat.length || comOk.length) { await publicarLote([...doChat.map(deChat), ...comOk.map(deFila)]); return doChat.length + comOk.length; }
      await prepararLote(semOk);
      return semOk.length;
    } finally { chave = ''; trava.soltar(); }
  }
  return { fila, processar, ciclo, juntar, conferirMaster };
}

/** Assinatura do código que este processo está rodando: quando muda no master, o laço se troca sozinho. */
const PROPRIOS = ['publicador-chat.js', 'fila-publicacao.js', 'publicacoes-chat.js', 'conflitos-git.js'];
const assinatura = () => PROPRIOS.map((f) => { try { return fs.readFileSync(path.join(__dirname, f), 'utf8'); } catch { return ''; } }).join('\0');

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
  const publicador = criarPublicador({ pasta: PASTA_PADRAO, fila: criarFila() });
  const inicial = assinatura();
  try {
    do {
      try {
        const n = await publicador.ciclo();
        if (n) console.log(new Date().toISOString(), n + ' item(ns) processado(s)');
        if (!umaVez && assinatura() !== inicial) {
          console.log(new Date().toISOString(), 'meu código mudou: subo de novo com a versão nova');
          process.removeListener('exit', libertar); libertar();
          spawn(process.execPath, [__filename], { cwd: __dirname, detached: true, stdio: ['ignore', 'inherit', 'inherit'] }).unref();
          process.exit(0);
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