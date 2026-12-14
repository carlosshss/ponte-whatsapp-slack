'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');

const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SHA = /^[a-f0-9]{10,64}$/;
const MOTORES = ['claude', 'codex', 'deepseek'];
const ESTADOS = ['fila', 'integrando', 'testando', 'publicando', 'publicada', 'conflito', 'falhou', 'rejeitada'];
const FINAIS = new Set(['publicada', 'rejeitada', 'falhou']);
/** Enquanto o publicador trabalha, pedir de novo não reinicia o item (T-0034). */
const ATIVOS = new Set(['fila', 'integrando', 'testando', 'publicando']);
const AUTORIZACAO = 'Publicar e reiniciar a Ponte e os serviços afetados';
const erro = (texto, status = 400) => Object.assign(new Error(texto), { status });

function criarPublicacoesChat({ pasta = path.join(os.homedir(), 'ponte-work', 'publicacoes-chat'),
  edicoes = path.join(os.homedir(), 'ponte-work', 'edicoes-chat'), agora = Date.now,
  logPublicador = path.join(os.homedir(), 'ponte', 's20', 'logs', 'publicador.log') } = {}) {
  const conferirId = (id) => { if (!ID.test(id)) throw erro('Publicação inválida.'); return id; };
  const arq = (id) => path.join(pasta, conferirId(id) + '.json');
  const pastaEdicao = (id) => path.join(edicoes, conferirId(id));
  const patch = (id) => fs.readFileSync(path.join(pastaEdicao(id), 'alteracoes.patch'));
  const lerEdicao = (id) => JSON.parse(fs.readFileSync(path.join(pastaEdicao(id), 'edicao.json'), 'utf8'));
  const ler = (id) => {
    try { return JSON.parse(fs.readFileSync(arq(id), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  };
  const resumir = (p) => ({ id: p.id, ia: p.ia, situacao: p.situacao, texto: p.texto, em: p.em, versao: p.versao || null });

  function salvar(p) {
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    const arquivo = arq(p.id), tmp = arquivo + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(p), { flag: 'wx', mode: 0o600 });
      fs.renameSync(tmp, arquivo);
    } finally { fs.rmSync(tmp, { force: true }); }
    return p;
  }
  function alterar(id, tarefa) {
    const trava = arq(id) + '.trava';
    let fd;
    try { fd = fs.openSync(trava, 'wx', 0o600); }
    catch (e) {
      if (e.code === 'EEXIST') {
        const stat = fs.statSync(trava, { throwIfNoEntry: false });
        if (stat && agora() - stat.mtimeMs > 60000) fs.rmSync(trava, { force: true });
        throw erro('A publicação está sendo atualizada. Tente novamente.', 409);
      }
      if (e.code === 'ENOENT') throw erro('Publicação não encontrada.', 404);
      throw e;
    }
    try { return tarefa(); } finally { fs.closeSync(fd); fs.rmSync(trava, { force: true }); }
  }

  function solicitar(id, autorizou) {
    conferirId(id);
    if (autorizou !== true) throw erro('Autorize a publicação e o reinício para continuar.');
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    return alterar(id, () => {
      const anterior = ler(id);
      // Publicada continua publicada e o que já está andando não reinicia: só falha/rejeitada/conflito reenviados (T-0031/T-0034).
      if (anterior && (anterior.situacao === 'publicada' || ATIVOS.has(anterior.situacao))) return resumir(anterior);
      if (anterior) {
        return resumir(salvar({ ...anterior, situacao: 'fila', texto: 'Edição reenviada para publicação.',
          em: Math.max(agora(), anterior.em + 1), tentarEm: 0, reparou: false }));
      }
      let edicao;
      try { edicao = lerEdicao(id); }
      catch (e) { if (e.code === 'ENOENT') throw erro('Edição não encontrada.', 404); throw e; }
      if (edicao.id !== id || !MOTORES.includes(edicao.ia) || !SHA.test(edicao.base)) throw erro('A edição precisa de uma versão de origem identificada.');
      if (edicao.incompleta === true) throw erro('Conclua a edição antes de publicar.', 409);
      return resumir(salvar({ id, ia: edicao.ia, base: edicao.base, autorizacao: AUTORIZACAO, situacao: 'fila', em: agora(),
        texto: 'Edição salva. Aguardando o publicador no servidor.' }));
    });
  }

  function atualizar(id, dados) {
    return alterar(id, () => {
      const p = ler(id);
      if (!p) throw erro('Publicação não encontrada.', 404);
      if (!ESTADOS.includes(dados.situacao)) throw erro('Estado de publicação inválido.');
      // A revisão monotônica protege também os desfechos e os reenvios.
      if (dados.recebidoEm !== p.em || FINAIS.has(p.situacao)) throw erro('A publicação mudou. Recarregue a fila.', 409);
      const proxima = { ...p, situacao: dados.situacao, texto: String(dados.texto || '').slice(0, 1400), em: Math.max(agora(), p.em + 1) };
      for (const chave of ['alvo', 'versao']) {
        if (dados[chave] === null) delete proxima[chave];
        else if (SHA.test(dados[chave])) proxima[chave] = dados[chave];
      }
      if (ID.test(dados.edicao || '') && lerEdicao(dados.edicao).ia === p.ia) proxima.edicao = dados.edicao;
      if (dados.reparou === true) proxima.reparou = true;
      if (Number.isFinite(dados.tentarEm)) proxima.tentarEm = dados.tentarEm;
      if (dados.limparDecisao) delete proxima.decisao;
      return salvar(proxima);
    });
  }

  function decidir(id, decisao) {
    return alterar(id, () => {
      const p = ler(id);
      if (!p || p.situacao !== 'conflito') throw erro('A publicação não aguarda uma decisão de conflito.', 409);
      if (!['tentar', 'atual', 'tarefa', 'rejeitar'].includes(decisao)) throw erro('Decisão inválida.');
      return resumir(salvar({ ...p, decisao, situacao: decisao === 'rejeitar' ? 'rejeitada' : 'fila',
        tentarEm: 0, em: Math.max(agora(), p.em + 1), texto: decisao === 'rejeitar' ? 'Edição rejeitada. O código em uso foi preservado.' : 'Decisão registrada. Aguardando o publicador.' }));
    });
  }

  function fila() {
    if (!fs.existsSync(pasta)) return [];
    return fs.readdirSync(pasta).filter((f) => f.endsWith('.json') && ID.test(f.slice(0, -5)))
      .map((f) => ler(f.slice(0, -5))).filter((p) => p && !FINAIS.has(p.situacao) && !(p.tentarEm > agora()))
      .sort((a, b) => a.em - b.em);
  }

  function listar(limite=100) {
    if(!fs.existsSync(pasta))return [];
    const itens=[];
    for(const f of fs.readdirSync(pasta)){
      if(!f.endsWith('.json')||!ID.test(f.slice(0,-5)))continue;
      try{
        const p=ler(f.slice(0,-5));
        if(!p||p.id!==f.slice(0,-5)||!ESTADOS.includes(p.situacao)||!MOTORES.includes(p.ia))continue;
        let titulo='';
        try{titulo=String(lerEdicao(p.edicao||p.id).pedido||'').replace(/\s+/g,' ').slice(0,140);}catch{}
        itens.push({...resumir(p),titulo});
      }catch{/* um registro indisponível não esconde a fila inteira */}
    }
    return itens.sort((a,b)=>Number(FINAIS.has(a.situacao))-Number(FINAIS.has(b.situacao))||b.em-a.em).slice(0,Math.max(1,Math.min(200,Number(limite)||100)));
  }
  function estado(id) { const p = ler(id); return p ? resumir(p) : null; }
  const pulso = path.join(pasta, 'publicador.pulso');
  function registrarPulso() {
    const anterior = fs.statSync(pulso, { throwIfNoEntry: false });
    if (anterior && agora() - anterior.mtimeMs < 30000) return;
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
    fs.writeFileSync(pulso, '', { mode: 0o600 });
  }
  function publicadorAtivo() {
    const stat = fs.statSync(pulso, { throwIfNoEntry: false });
    return !!stat && agora() - stat.mtimeMs < 120000;
  }

  /** Últimas linhas do log do laço do publicador, que roda no próprio S20 desde a T-0024. */
  function logDoPublicador({ linhas = 60 } = {}) {
    try {
      const texto = fs.readFileSync(logPublicador, 'utf8').split('\n').filter((l) => l.trim());
      return texto.slice(-Math.min(Math.max(Math.floor(Number(linhas)) || 60, 1), 400)).join('\n')
        .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z/g, (u) => new Date(u).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }).replace(',', ''));
    } catch { return ''; }
  }

  async function reparar(id, diagnostico) {
    const p = ler(id);
    if (!p || p.situacao !== 'testando' || p.reparou) throw erro('Esta edição não aguarda correção de testes.', 409);
    const edicao = lerEdicao(p.edicao || id);
    const base = __dirname;
    const ia = await require('./ia-cliente').conectarIA({ base });
    const editor = require('./edicoes-chat').criarEdicoesChat({
      base, pasta: edicoes, perguntar: async (motor, entrada, sistema) =>
        (await ia.chat({ ia: motor, entrada, sistema, timeoutMs: 120000 })).texto,
    });
    const pedido = 'Corrija a regressão que apareceu nos testes desta edição. Preserve o objetivo e as demais mudanças do pedido original.\n\n' +
      'Pedido original:\n' + (edicao.pedido || 'Continue a edição registrada.') + '\n\nFalha dos testes no S20:\n' + String(diagnostico).slice(0, 2400);
    const r = await editor.editar(p.ia, pedido, p.edicao || id);
    if (!r.edicao) throw erro('A IA não encontrou uma correção aplicável.', 422);
    return r.edicao;
  }
  return { solicitar, decidir, atualizar, fila, listar, estado, patch, reparar, registrarPulso, publicadorAtivo, logDoPublicador };
}

if (require.main === module) {
  const [acao, id] = process.argv.slice(2);
  (async () => {
    const publicacoes = criarPublicacoesChat();
    if (acao === 'fila') { publicacoes.registrarPulso(); console.log(JSON.stringify(publicacoes.fila().slice(0, 25))); }
    else if (acao === 'patch') process.stdout.write(publicacoes.patch(id));
    else if (acao === 'atualizar') console.log(JSON.stringify(publicacoes.atualizar(id, JSON.parse(fs.readFileSync(0, 'utf8')))));
    else if (acao === 'versao') console.log(JSON.stringify({ commit: require('./VERSAO.json').commit }));
    else if (acao === 'reparar') console.log(JSON.stringify(await publicacoes.reparar(id, fs.readFileSync(0, 'utf8'))));
    else throw erro('Operação de publicação desconhecida.');
  })().catch((e) => { console.error(e.message); process.exitCode = e.status === 409 ? 3 : 1; });
}

module.exports = { criarPublicacoesChat, ID, SHA, AUTORIZACAO };
