'use strict';
/**
 * A fila única de publicação (T-0044). Tudo o que muda o código da ponte passa por aqui como COMMIT:
 * agentes, GitHub, melhorias do grupo Meu e autocorreção. O publicador-chat.js é o único que consome.
 *   node fila-publicacao.js enfileirar --quem codex --commit <branch ou sha> --titulo "o que muda" [--ok-do-dono "palavras"] [--reiniciar-servicos ia]
 *   node fila-publicacao.js listar
 *   node fila-publicacao.js autorizar <lote> --ok-do-dono "palavras do dono"
 * O que o dono pediu leva as palavras dele em --ok-do-dono e é publicado direto. Sem isso, o item é integrado e testado, mas espera o toque dele. Também moram aqui a trava (integrar,
 * testar e instalar usam a mesma) e o resultado dos testes de cada commit.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { randomBytes } = require('crypto');

const SHA = /^[a-f0-9]{40,64}$/;
const SERVICOS = ['ia', 'zap', 'vigia', 'leitor'];
const FINAIS = new Set(['publicada', 'falhou', 'conflito', 'substituida', 'retirada']);
const EM_ANDAMENTO = new Set(['integrando', 'testando', 'publicando']);
const RAIZ = path.join(os.homedir(), 'ponte-work');
const REPO = path.join(os.homedir(), 'src', 'ponte');
const NO_AR = path.join(os.homedir(), 'ponte');
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const marca = (d = new Date()) => { const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; };
const esperar = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** A trava é de um publicador que morreu, ou passou de 20 minutos sem sinal: pode sair. */
function travaAbandonada(dono, idadeMs, vivoPid) {
  if (idadeMs > 20 * 60000) return true;
  const pid = Number(dono && dono.pid);
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  return !vivoPid(pid);
}

function gravar(arquivo, dados) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  const tmp = arquivo + '.' + randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(dados, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, arquivo);
  return dados;
}
const ler = (arquivo) => { try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return null; } };

/** Guarda a hora de cada mudança de etapa: é o que a Árvore do painel mostra. */
function comPasso(antes, depois, nome = depois.situacao) {
  const passos = (antes && antes.passos) || (antes ? [{ s: 'fila', em: antes.criado }, ...(antes.situacao !== 'fila' ? [{ s: antes.situacao, em: antes.em }] : [])] : []);
  return { ...depois, passos: passos.length && passos.at(-1).s === nome ? passos : [...passos, { s: nome, em: depois.em }].slice(-40) };
}
/** Em que etapa está (0 fila, 1 testes, 2 ok do dono, 3 instalação, 4 no ar) e a hora em que chegou a cada uma. */
function etapas(i) {
  const passos = i.passos || [{ s: 'fila', em: i.criado || i.em }, ...(i.situacao !== 'fila' ? [{ s: i.situacao, em: i.em }] : [])];
  let fase = 0, liberada = false; const horas = [null, null, null, null, null];
  for (const p of passos) {
    if (p.s === 'autorizada') liberada = true;
    const nova = { fila: liberada ? 3 : 0, autorizada: 3, integrando: liberada ? 3 : 1, testando: liberada ? 3 : 1, aguardando: 2, publicando: 3, publicada: 4 }[p.s];
    if (p.s === 'aguardando') liberada = false;
    if (nova === undefined) { if (!i.passos && p.s !== 'fila') fase = Math.max(fase, 1); horas[fase] = p.em; continue; } // não subiu: para onde estava
    if (nova !== fase || horas[nova] === null) horas[nova] = p.em;
    fase = nova;
  }
  return { fase, horas };
}

function criarFila({ raiz = RAIZ, agora = Date.now } = {}) {
  const pasta = path.join(raiz, 'fila-publicacao');
  const arqTrava = path.join(raiz, 'publicando.trava');
  const arqLote = path.join(pasta, 'lote.json');
  const arq = (id) => { if (!/^[a-z0-9-]{4,40}$/.test(id)) throw new Error('item inválido'); return path.join(pasta, 'itens', id + '.json'); };

  // ---------------------------------------------------------------- trava única de integrar, testar e instalar
  const donoDaTrava = () => { try { return JSON.parse(fs.readFileSync(arqTrava, 'utf8')); } catch { return null; } };
  const gravarTrava = (dados) => { const tmp = arqTrava + '.' + dados.pid; fs.writeFileSync(tmp, JSON.stringify(dados)); fs.renameSync(tmp, arqTrava); };
  /** Pega a trava ou devolve null. Com `chave` de quem já a tem (o publicador chamando publicar.js), entra junto e devolve no fim. */
  function pegarTrava(quem, { commit = '', chave = '' } = {}) {
    fs.mkdirSync(raiz, { recursive: true });
    const atual = donoDaTrava();
    const herdada = !!chave && !!atual && atual.chave === chave;
    const minha = herdada ? chave : randomBytes(8).toString('hex');
    const dados = { quem, commit, pid: process.pid, chave: minha };
    if (herdada) gravarTrava(dados); // se quem chamou morrer no meio, a trava continua valendo por mim
    else {
      try { if (travaAbandonada(atual, Date.now() - fs.statSync(arqTrava).mtimeMs, vivo)) fs.rmSync(arqTrava, { force: true }); } catch { /* livre */ }
      try { fs.writeFileSync(arqTrava, JSON.stringify(dados), { flag: 'wx' }); } catch (e) { if (e.code === 'EEXIST') return null; throw e; }
    }
    const sinal = setInterval(() => { try { if (donoDaTrava()?.chave === minha) { const t = new Date(); fs.utimesSync(arqTrava, t, t); } } catch { /* já soltou */ } }, 60000);
    sinal.unref();
    let solta = false;
    return { chave: minha, soltar() {
      if (solta) return; solta = true; clearInterval(sinal);
      if (donoDaTrava()?.chave !== minha) return;
      if (herdada && vivo(Number(atual.pid))) gravarTrava(atual); else fs.rmSync(arqTrava, { force: true });
    } };
  }

  // ---------------------------------------------------------------- resultado dos testes por commit
  const arqTeste = (hash) => { if (!SHA.test(hash)) throw new Error('commit inválido'); return path.join(raiz, 'testes', hash + '.json'); };
  const teste = (hash) => (SHA.test(hash || '') ? ler(arqTeste(hash)) : null);
  const passou = (hash) => { const t = teste(hash); return !!t && t.ok === true && t.commit === hash; };
  const gravarTeste = (hash, r) => gravar(arqTeste(hash), { ...r, commit: hash, em: new Date().toISOString() });

  // ---------------------------------------------------------------- itens
  /** Quem mexe na fila espera a vez por até 5 s: ponte, publicador e agentes escrevem aqui. */
  function comVez(f) {
    const t = path.join(pasta, 'vez.trava');
    fs.mkdirSync(path.join(pasta, 'itens'), { recursive: true, mode: 0o700 });
    for (let i = 0; ; i++) {
      try { fs.writeFileSync(t, String(process.pid), { flag: 'wx' }); break; } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        try { if (Date.now() - fs.statSync(t).mtimeMs > 15000) { fs.rmSync(t, { force: true }); continue; } } catch { continue; }
        if (i > 100) throw new Error('a fila de publicação está ocupada; tente de novo');
        esperar(50);
      }
    }
    try { return f(); } finally { fs.rmSync(t, { force: true }); }
  }
  const pegar = (id) => ler(arq(id));
  function todos() {
    let nomes = []; try { nomes = fs.readdirSync(path.join(pasta, 'itens')); } catch { /* vazia */ }
    return nomes.filter((f) => f.endsWith('.json')).map((f) => ler(path.join(pasta, 'itens', f))).filter(Boolean).sort((a, b) => a.criado - b.criado || (a.id < b.id ? -1 : 1));
  }
  /** Põe um commit na fila. O mesmo commit não entra duas vezes: devolve o que já existe. */
  function enfileirar({ commit, quem, titulo = '', origem = 'agente', ok = '', reinicios = [], extra = null }) {
    if (!SHA.test(commit || '')) throw new Error('a fila recebe um commit completo');
    if (!/^[\w-]{2,30}$/.test(quem || '')) throw new Error('diga quem está enfileirando');
    if (reinicios.some((s) => !SERVICOS.includes(s))) throw new Error('serviço desconhecido');
    return comVez(() => {
      const atuais = todos(), igual = atuais.find((i) => i.commit === commit && i.situacao !== 'substituida');
      if (igual) {
        if (!ok || igual.ok || igual.situacao === 'publicada') return igual;
        return gravar(arq(igual.id), comPasso(igual, { ...igual, ok, reinicios, situacao: 'fila', tentarEm: 0, em: agora() }));
      }
      const id = marca(new Date(agora())) + '-' + randomBytes(3).toString('hex');
      return gravar(arq(id), comPasso(null, { id, commit, quem, origem, titulo: String(titulo).replace(/\s+/g, ' ').trim().slice(0, 160), ok: String(ok).trim(), reinicios, extra, situacao: 'fila', texto: '',
        // nunca empata: dois que chegam no mesmo milissegundo ficariam na ordem do sorteio do id
        criado: atuais.reduce((m, i) => Math.max(m, i.criado + 1), agora()), em: agora() }));
    });
  }
  const atualizar = (id, dados) => comVez(() => { const i = pegar(id); if (!i) throw new Error('item não está na fila: ' + id); return gravar(arq(id), comPasso(i, { ...i, ...dados, em: agora() })); });
  /** O que o publicador tem para fazer agora. O que espera o dono fica de fora. */
  const pendentes = () => todos().filter((i) => !FINAIS.has(i.situacao) && !['aguardando', 'pausada'].includes(i.situacao) && !(i.tentarEm > agora()));

  // ---------------------------------------------------------------- o lote testado que espera o toque do dono
  const lote = () => { const l = ler(arqLote); return l && l.situacao === 'aguardando' ? l : null; };
  /** Troca o lote oferecido. Se o dono autorizou o anterior enquanto eu montava este, não troco nada. */
  function guardarLote({ itens, candidato, base, reinicios }, anterior) {
    return comVez(() => {
      const antes = ler(arqLote);
      if ((anterior ? anterior.n : 0) !== (antes && antes.situacao === 'aguardando' ? antes.n : 0)) return null;
      // as perguntas já mandadas continuam valendo: o toque nelas publica o que ele viu
      const anteriores = [...((antes && antes.anteriores) || []), ...(antes && antes.perguntado ? [{ n: antes.n, itens: antes.itens, candidato: antes.candidato, reinicios: antes.reinicios }] : [])].slice(-6);
      const l = gravar(arqLote, { n: ((antes && antes.n) || 0) + 1, itens, candidato, base, reinicios, situacao: 'aguardando', perguntado: false, perguntadoEm: (antes && antes.perguntadoEm) || 0, anteriores, em: agora() });
      for (const id of itens) { const i = pegar(id); gravar(arq(id), comPasso(i, { ...i, situacao: 'aguardando', texto: 'Testada. Falta o ok do dono.', em: agora() })); }
      return l;
    });
  }
  /** O dono disse sim a ESTE lote: vale só para o que ele viu. */
  function autorizarInterno(n, ok) {
    const atual = lote();
    if (!atual) return null;
    const l = atual.n === Number(n) ? atual : (atual.anteriores || []).find((a) => a.n === Number(n) && a.itens.every((id) => pegar(id)?.situacao === 'aguardando'));
    if (!l) return null;
    // o que entrou depois da pergunta não vai junto: volta para a fila e ganha outra pergunta
    for (const id of atual.itens.filter((x) => !l.itens.includes(x))) { const i = pegar(id); gravar(arq(id), comPasso(i, { ...i, situacao: 'fila', texto: 'Chegou depois da pergunta; vai no próximo lote.', tentarEm: 0, em: agora() })); }
    for (const id of l.itens) { const i = pegar(id); gravar(arq(id), comPasso(i, { ...i, ok, reinicios: l.reinicios, integrado: l.candidato, situacao: 'fila', texto: 'Autorizada. A publicação já vai começar.', tentarEm: 0, em: agora() }, 'autorizada')); }
    return gravar(arqLote, { ...atual, n: atual.n, itens: l.itens, candidato: l.candidato, reinicios: l.reinicios, anteriores: [], situacao: 'autorizado', ok });
  }
  function autorizar(n, palavras) {
    const ok = String(palavras || '').trim();
    if (ok.length < 2) throw new Error('copie as palavras do dono');
    return comVez(() => autorizarInterno(n, ok));
  }
  const marcarPerguntado = (n) => comVez(() => { const l = lote(); if (l && l.n === n) gravar(arqLote, { ...l, perguntado: true, perguntadoEm: agora() }); });
  /** "Depois": a mesma pergunta volta daqui a 12 horas (cada enquete vale um toque só). */
  const adiar = (n) => comVez(() => { const l = lote(); if (!l || l.n !== Number(n)) return false; gravar(arqLote, { ...l, perguntado: false, perguntarEm: agora() + 12 * 3600000 }); return true; });
  /** Pergunta com a fila parada há 5 minutos (vários commits seguidos viram uma pergunta só). Se não param de chegar,
   *  não espera para sempre: com a mudança mais antiga parada há 10 minutos, pergunta assim mesmo, no máximo de 10 em 10. */
  const semPergunta = () => {
    const l = lote();
    if (!l || l.perguntado || l.perguntarEm > agora()) return null;
    if (agora() - l.em >= 5 * 60000 && !todos().some((i) => !FINAIS.has(i.situacao) && !['aguardando', 'pausada'].includes(i.situacao))) return l;
    const desde = Math.min(...l.itens.map((id) => { const i = pegar(id); return (i?.passos || []).find((p) => p.s === 'aguardando')?.em ?? i?.em ?? agora(); }));
    return agora() - desde >= 10 * 60000 && agora() - (l.perguntadoEm || 0) >= 10 * 60000 ? l : null;
  };

  // ---------------------------------------------------------------- controle pelo painel: confirmar, pausar, retomar e retirar
  const PALAVRAS_PAINEL = 'Confirmar pelo painel (toque do dono)';
  const achar = (id) => { const i = pegar(id); if (!i) throw new Error('item não está na fila: ' + id); return i; };
  function tirarDoLote(id) {
    const l = lote();
    if (!l) return;
    if (l.itens.includes(id)) {
      for (const x of l.itens.filter((y) => y !== id)) {
        const it = pegar(x); if (!it) continue;
        gravar(arq(x), comPasso(it, { ...it, situacao: 'fila', texto: 'O lote foi refeito porque uma mudança saiu da fila.', tentarEm: 0, integrado: undefined, em: agora() }));
      }
      gravar(arqLote, { ...l, itens: [], situacao: 'refeito', perguntado: false, anteriores: [], em: agora() });
    } else if ((l.anteriores || []).some((a) => a.itens.includes(id))) {
      const anteriores = (l.anteriores || []).map((a) => a.itens.includes(id) ? { ...a, itens: a.itens.filter((x) => x !== id) } : a).filter((a) => a.itens.length);
      gravar(arqLote, { ...l, anteriores, em: agora() });
    }
  }
  function confirmarOk(id) {
    return comVez(() => {
      const i = achar(id);
      if (FINAIS.has(i.situacao)) throw new Error('Essa mudança já saiu da fila.');
      if (i.situacao === 'pausada') throw new Error('Devolva a mudança à fila antes de confirmar o OK.');
      const atual = lote();
      const alvo = atual && (atual.itens.includes(id) ? atual : (atual.anteriores || []).find((a) => a.itens.includes(id) && a.itens.every((x) => pegar(x)?.situacao === 'aguardando')));
      if (alvo) {
        const l = autorizarInterno(alvo.n, PALAVRAS_PAINEL);
        if (!l) throw new Error('Esse lote já foi publicado ou mudou.');
        return { texto: 'OK confirmado para o lote ' + l.n + '. A publicação já vai começar.' };
      }
      if (i.ok) return { texto: 'O OK dessa mudança já está confirmado.' };
      if (EM_ANDAMENTO.has(i.situacao)) throw new Error('A publicação já está em andamento.');
      if (i.situacao === 'aguardando') throw new Error('Esse lote está sendo refeito. Tente confirmar em instantes.');
      if (i.situacao !== 'fila') throw new Error('Essa mudança não está esperando o OK.');
      gravar(arq(id), comPasso(i, { ...i, ok: PALAVRAS_PAINEL, texto: 'OK confirmado pelo painel. Vai testar e publicar.', tentarEm: 0, em: agora() }));
      return { texto: 'OK confirmado. A mudança vai ser testada e publicada.' };
    });
  }
  function confirmarInstalacao(id) {
    return comVez(() => {
      const i = achar(id);
      if (i.situacao === 'publicada') throw new Error('Essa mudança já está no ar.');
      if (i.situacao === 'pausada') throw new Error('Devolva a mudança à fila antes de instalar.');
      if (['substituida', 'retirada', 'conflito'].includes(i.situacao)) throw new Error('Essa mudança não está mais na fila.');
      if (i.situacao === 'aguardando') throw new Error('Falta confirmar o OK dessa mudança antes de instalar.');
      if (i.situacao === 'publicando') return { texto: 'A instalação já está em andamento.' };
      if (EM_ANDAMENTO.has(i.situacao)) throw new Error('A publicação já está em andamento; espere esta etapa.');
      if (!i.ok) throw new Error('Essa mudança ainda não tem o OK do dono.');
      gravar(arq(id), comPasso(i, { ...i, situacao: 'fila', texto: 'Instalação confirmada pelo painel. Vou tentar de novo agora.', tentarEm: 0, em: agora() }));
      return { texto: 'Instalação confirmada. O publicador vai tentar de novo agora.' };
    });
  }
  function pausar(id) {
    return comVez(() => {
      const i = achar(id);
      if (FINAIS.has(i.situacao)) throw new Error('Essa mudança já saiu da fila.');
      if (i.situacao === 'pausada') return { texto: 'Essa mudança já está retirada temporariamente.' };
      if (EM_ANDAMENTO.has(i.situacao)) throw new Error('A publicação está em andamento; tente retirar em instantes.');
      tirarDoLote(id);
      gravar(arq(id), comPasso(i, { ...i, situacao: 'pausada', texto: 'Retirada temporariamente da fila pelo painel. Pode devolver quando quiser.', tentarEm: 0, integrado: undefined, em: agora() }));
      return { texto: 'Mudança retirada temporariamente. A fila segue sem esperar por ela.' };
    });
  }
  function retomar(id) {
    return comVez(() => {
      const i = achar(id);
      if (i.situacao !== 'pausada') throw new Error('Essa mudança não está retirada temporariamente.');
      gravar(arq(id), comPasso(i, { ...i, situacao: 'fila', texto: 'De volta à fila pelo painel.', tentarEm: 0, em: agora() }));
      return { texto: 'Mudança de volta à fila.' };
    });
  }
  function retirar(id) {
    return comVez(() => {
      const i = achar(id);
      if (FINAIS.has(i.situacao)) throw new Error('Essa mudança já saiu da fila.');
      if (EM_ANDAMENTO.has(i.situacao)) throw new Error('A publicação está em andamento; tente retirar em instantes.');
      tirarDoLote(id);
      gravar(arq(id), comPasso(i, { ...i, situacao: 'retirada', texto: 'Retirada da fila pelo painel.', tentarEm: 0, integrado: undefined, em: agora() }));
      return { texto: 'Mudança retirada da fila de vez.' };
    });
  }
  function controlar(id, acao) {
    if (acao === 'confirmar-ok') return confirmarOk(id);
    if (acao === 'confirmar-instalacao') return confirmarInstalacao(id);
    if (acao === 'pausar') return pausar(id);
    if (acao === 'retomar') return retomar(id);
    if (acao === 'retirar' || acao === 'remover') return retirar(id);
    throw new Error('Ação de fila desconhecida.');
  }
  function acoesDe(i) {
    const s = i.situacao;
    if (s === 'pausada') return ['retomar', 'retirar'];
    if (s === 'aguardando') return ['confirmar-ok', 'pausar', 'retirar'];
    if (s === 'falhou') return i.ok ? ['confirmar-instalacao'] : [];
    if (FINAIS.has(s)) return [];
    if (EM_ANDAMENTO.has(s)) return [];
    if (s === 'fila') {
      const acoes = [];
      if (!i.ok) acoes.push('confirmar-ok');
      else acoes.push('confirmar-instalacao');
      acoes.push('pausar', 'retirar');
      return acoes;
    }
    return [];
  }

  // ---------------------------------------------------------------- recados: quem fala com o WhatsApp é a ponte
  const recados = path.join(pasta, 'recados');
  const avisar = (texto) => { gravar(path.join(recados, marca() + '-' + randomBytes(3).toString('hex') + '.json'), { texto }); };
  function recadosPendentes() { let n = []; try { n = fs.readdirSync(recados).filter((f) => f.endsWith('.json')).sort(); } catch { /* nenhum */ } return n.map((f) => ({ arquivo: path.join(recados, f), texto: (ler(path.join(recados, f)) || {}).texto || '' })); }

  // ---------------------------------------------------------------- o que o painel mostra (só leitura)
  /** O publicador está no meio de um trabalho: durante os testes ele não dá pulso, mas segura a trava. */
  function trabalhando() {
    const d = donoDaTrava(); if (!d) return false;
    try { return !travaAbandonada(d, Date.now() - fs.statSync(arqTrava).mtimeMs, vivo); } catch { return false; }
  }
  function acompanhar(limite = 80) {
    const itens = todos().filter((i) => i.situacao !== 'substituida'), l = lote();
    const visiveis = [...itens.filter((i) => !FINAIS.has(i.situacao)), ...itens.filter((i) => FINAIS.has(i.situacao)).sort((a, b) => b.em - a.em).slice(0, limite)];
    return {
      publicadasForaDaLista: itens.filter((i) => i.situacao === 'publicada').length - visiveis.filter((i) => i.situacao === 'publicada').length,
      rejeitadas: todos().filter((i) => i.situacao === 'substituida').sort((a, b) => b.em - a.em).slice(0, 30).map((i) => ({ id: i.id, quem: i.quem, titulo: i.titulo, commit: String(i.commit || '').slice(0, 10), texto: String(i.texto || '').slice(0, 300) })),
      itens: visiveis.map((i) => ({ id: i.id, quem: i.quem, titulo: i.titulo, commit: i.commit.slice(0, 10), situacao: i.situacao, texto: String(i.texto || '').slice(0, 1400), ramo: i.ramo || null, em: i.em, versao: i.situacao === 'publicada' && i.versao ? String(i.versao).slice(0, 10) : null, levou: i.levou || [], acoes: acoesDe(i), ...etapas(i) })),
      lote: l ? { n: l.n, itens: l.itens.length, reinicios: l.reinicios, perguntado: !!l.perguntado } : null,
    };
  }

  return { raiz, trabalhando, acompanhar, enfileirar, atualizar, pegar, todos, pendentes, lote, guardarLote, autorizar, confirmarOk, confirmarInstalacao, pausar, retomar, retirar, controlar, marcarPerguntado, adiar, semPergunta, avisar, recadosPendentes,
    pegarTrava, donoDaTrava, teste, passou, gravarTeste };
}

const rodarGit = (cwd, args, op = {}) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 5e7, stdio: ['pipe', 'pipe', 'pipe'], ...op });
/** Commits do GitHub: as palavras do dono, se TODOS os que ainda não estão no master trazem a linha "Pedido-do-dono:". Senão, ''. */
function pedidoNosCommits(commit, repo = REPO) {
  const linhas = rodarGit(repo, ['log', '--no-merges', '--format=%H%x1f%(trailers:key=Pedido-do-dono,valueonly,separator=%x20)%x1e', 'master..' + commit])
    .split('\x1e').map((l) => l.trim()).filter(Boolean).map((l) => l.split('\x1f')[1].trim());
  return linhas.length && linhas.every((p) => p.length >= 2) ? [...new Set(linhas)].join(' | ').slice(0, 400) : '';
}
/** A versão que está no ar (commit curto), gravada pelo aplicar.js. */
const versaoNoAr = (base = NO_AR) => { const v = ler(path.join(base, 'VERSAO.json')); return v && /^[a-f0-9]{7,64}$/.test(v.commit || '') ? v.commit : ''; };

/** Abre um worktree de `repo` numa branch nova. A branch fica; a pasta sai no `fechar`. */
function abrirArvore({ repo = REPO, de, ramo, pasta }) {
  const onde = path.join(pasta || path.join(RAIZ, 'arvores'), ramo.replace(/[^\w-]/g, '-') + '-' + randomBytes(3).toString('hex'));
  fs.mkdirSync(path.dirname(onde), { recursive: true, mode: 0o700 });
  rodarGit(repo, ['worktree', 'add', '--quiet', '-b', ramo, onde, de]);
  const modulos = path.join(onde, 'node_modules');
  try { fs.symlinkSync(fs.realpathSync(path.join(repo, 'node_modules')), modulos, process.platform === 'win32' ? 'junction' : 'dir'); } catch { /* sem dependências */ }
  let guardou = false;
  return {
    pasta: onde, ramo,
    /** Só os arquivos ditos entram no commit: nada de `add -A`. Devolve o hash, ou '' se não mudou nada. */
    commit(arquivos, mensagem) {
      rodarGit(onde, ['--literal-pathspecs', 'add', '--', ...arquivos]);
      if (!rodarGit(onde, ['diff', '--cached', '--name-only']).trim()) return '';
      rodarGit(onde, ['commit', '--quiet', '-m', mensagem]);
      guardou = true;
      return rodarGit(onde, ['rev-parse', 'HEAD']).trim();
    },
    fechar() {
      try { fs.unlinkSync(modulos); } catch { /* sem atalho */ }
      try { rodarGit(repo, ['worktree', 'remove', '--force', onde]); } catch { fs.rmSync(onde, { recursive: true, force: true }); try { rodarGit(repo, ['worktree', 'prune']); } catch { /* fica para depois */ } }
      if (!guardou) try { rodarGit(repo, ['branch', '-D', ramo]); } catch { /* não existe */ }
    },
  };
}
/** Guarda conteúdos numa branch nova, sem encostar na pasta principal nem no ~/ponte. */
function guardarNaBranch({ repo = REPO, de, ramo, conteudos, mensagem, pasta }) {
  const a = abrirArvore({ repo, de, ramo, pasta });
  try {
    for (const [f, c] of Object.entries(conteudos)) {
      const alvo = path.join(a.pasta, f);
      if (path.isAbsolute(f) || path.relative(a.pasta, alvo).startsWith('..')) throw new Error('caminho inválido: ' + f);
      fs.mkdirSync(path.dirname(alvo), { recursive: true }); fs.writeFileSync(alvo, c);
    }
    return a.commit(Object.keys(conteudos), mensagem);
  } finally { a.fechar(); }
}

/** A ponta da fila que vive dentro da ponte: entrega os recados e pergunta, uma vez por lote, se pode publicar. */
function criarPergunta({ fila, perguntar, avisar, log = () => {} }) {
  let andando = false;
  async function tique() {
    if (andando) return; andando = true;
    try {
      for (const r of fila.recadosPendentes()) { if (r.texto) await avisar(r.texto); fs.rmSync(r.arquivo, { force: true }); }
      const l = fila.semPergunta();
      if (!l) return;
      fila.marcarPerguntado(l.n); // antes de mandar: se a enquete falhar, não vira mensagem repetida
      const itens = l.itens.map((id) => fila.pegar(id)).filter(Boolean);
      const extras = (l.reinicios || []).filter((s) => s !== 'leitor').map((s) => ({ ia: 'a estação de IA', zap: 'a estação do WhatsApp', vigia: 'o vigia' })[s]);
      await avisar(`📦 *Código novo pronto e testado*\n${itens.slice(0, 12).map((i) => `• ${i.titulo || i.commit.slice(0, 10)} (${i.quem})`).join('\n')}${itens.length > 12 ? `\n• e mais ${itens.length - 12}` : ''}\n\nPara valer, eu reinicio a ponte${extras.length ? ' e ' + extras.join(', ') : ''} e fico uns 2 minutos fora do ar.`);
      if (!(await perguntar('Publico agora?', [`Publicar lote ${l.n}`, `Publicar depois ${l.n}`]))) fila.adiar(l.n);
    } catch (e) { log(`! fila de publicação: ${e.message}`); } finally { andando = false; }
  }
  /** Toque do dono. null = não é minha. */
  function tocar(opcao) {
    const m = String(opcao || '').trim().match(/^publicar (lote|depois) (\d+)$/i);
    if (!m) return null;
    if (/depois/i.test(m[1])) return fila.adiar(m[2]) ? '👍 Fica guardado e testado. Pergunto de novo daqui a 12 horas.' : 'Esse lote já foi publicado ou mudou.';
    if (!fila.autorizar(m[2], `${String(opcao).trim()} (toque do dono)`)) return 'Esse lote já foi publicado ou mudou. Se chegou coisa nova, eu pergunto de novo quando estiver testada.';
    return '🚀 Vou publicar. Aviso quando estiver no ar.';
  }
  return { tique, tocar };
}

function cli() {
  const [acao, ...resto] = process.argv.slice(2);
  const arg = (n) => { const i = resto.indexOf('--' + n); return i >= 0 ? String(resto[i + 1] || '') : ''; };
  const fila = criarFila();
  if (acao === 'enfileirar') {
    const commit = rodarGit(__dirname, ['rev-parse', '--verify', '--end-of-options', (arg('commit') || 'HEAD') + '^{commit}']).trim();
    const i = fila.enfileirar({ commit, quem: arg('quem'), origem: arg('origem') || 'agente', ok: arg('ok-do-dono') || (arg('origem') === 'github' ? pedidoNosCommits(commit, __dirname) : ''), reinicios: arg('reiniciar-servicos').split(',').filter(Boolean),
      titulo: arg('titulo') || rodarGit(__dirname, ['log', '-1', '--format=%s', commit]).trim() });
    console.log(`${i.id} ${i.situacao} ${i.commit.slice(0, 10)} ${i.titulo}`);
  } else if (acao === 'listar') {
    for (const i of fila.todos().slice(-30)) console.log(`${i.id} ${i.situacao.padEnd(11)} ${i.commit.slice(0, 10)} ${i.quem}: ${i.titulo}${i.texto ? '\n    ' + i.texto : ''}`);
    const l = fila.lote(); if (l) console.log(`\nlote ${l.n} testado, esperando o ok do dono (${l.itens.length} item(ns))`);
  } else if (acao === 'autorizar') {
    const l = fila.autorizar(resto[0], arg('ok-do-dono'));
    if (!l) throw new Error('esse lote não está esperando o ok (veja: listar)');
    console.log(`lote ${l.n} autorizado`);
  } else if (['confirmar-ok', 'confirmar-instalacao', 'pausar', 'retomar', 'retirar'].includes(acao)) {
    console.log(fila.controlar(resto[0], acao).texto);
  } else throw new Error('use: enfileirar, listar, autorizar, confirmar-ok, confirmar-instalacao, pausar, retomar ou retirar');
}
module.exports = { criarFila, etapas, criarPergunta, travaAbandonada, abrirArvore, guardarNaBranch, pedidoNosCommits, versaoNoAr, marca, vivo, RAIZ, REPO, NO_AR, SERVICOS, SHA };
if (require.main === module) { try { cli(); } catch (e) { console.error('ERRO: ' + e.message); process.exit(1); } }
