'use strict';
/**
 * Leitor dos apps — o processo que É dono da tela do celular.
 *
 * Tem fila, horários, retomada, fotos dos encartes e resultados próprios em leitor/. Reiniciar a Ponte NÃO para a leitura:
 * ela pede e busca os resultados por HTTP em 127.0.0.1, com token. O leitor não compara preço, não manda mensagem e não
 * escreve em nada da Ponte.
 *
 * Operações (token em leitor/token.txt, no cabeçalho x-token ou em ?token=):
 *   GET  /saude                    vivo?, pid, lendo?, último progresso
 *   GET  /estado                   situação de cada app, fila, horários, fotos à espera, bateria e tela
 *   GET  /fila                     o que está lendo, o que espera e os pedidos em aberto
 *   POST /ler                      { id, dono, alvo } | { id, item, lojas, registrar } | { id, avulso: { acao, loja, termo } }
 *   POST /cancelar                 { id } ou { alvo }
 *   GET  /resultados?desde=N       resultados depois de N (com espera=ms, aguarda novidade; com versao=, manda o estado se mudou)
 *   GET  /evidencia?id=&tipo=      foto (png) ou tela (xml) de uma falha
 *   GET/POST /lista                { hash, itens, folhas }: a lista da Casa, já pronta para procurar, e as folhas que a Ponte já tem
 *   GET/POST /horarios             { grupo, texto }
 *   POST /reiniciar-quando-puder   sai quando a página ou o item em curso terminar; quem vigia liga a versão nova
 *
 * Rode: node leitor.js (só sobe com "leitorSeparado": true no config.json)
 */
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { gravarAtomico } = require('./gravacao-atomica');
const { criarTravaDaTela, nascimento } = require('./tela-trava');
const { criarAppsCelular } = require('./marketplaces/apps-celular');
const { criarFotosEncarte } = require('./marketplaces/fotos-encarte');
const { lerImagemParaApps } = require('./ler-imagem');
const { criarMotor, alvosDe, LOJAS } = require('./leitor-motor');
const { RE_CHAVE } = require('./marketplaces/app-wiipo');
const { criarResultados } = require('./leitor-resultados');

const PORTA_PADRAO = 3992;
const MAX_CORPO = 2 * 1024 * 1024;
const LIMITES = { tique: 60000, semProgresso: 10 * 60000, vigia: 15000, espera: 25000, pontoVale: 3 * 3600000, pontoVezes: 5, pedidoVale: 3 * 3600000, pedidosFeitos: 300 };
const RE_ID = /^[\w:.-]{4,80}$/;
const RE_EVIDENCIA = /^\d{13}-[A-Za-z]{2,30}-[A-Za-z]{2,30}$/;

const lerJson = (arq, padrao) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return padrao; throw e; } };
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();

function tokenDoBase(base) {
  const pasta = path.join(base, 'leitor'), arq = path.join(pasta, 'token.txt');
  try { const t = fs.readFileSync(arq, 'utf8').trim(); if (t) { fs.chmodSync(arq, 0o600); return t; } } catch { /* ainda não existe */ }
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const t = crypto.randomBytes(24).toString('hex');
  gravarAtomico(arq, t + '\n');
  return t;
}

/**
 * Até onde a leitura de cada mercado foi, um arquivo por loja. O ponto inteiro (listas e encartes prontos) só é regravado
 * quando muda; a página atual vai num arquivo pequeno, a cada página.
 */
function criarPontos({ pasta, agora, limites: l }) {
  const arq = (loja) => path.join(pasta, `ponto-${loja}.json`), arqPagina = path.join(pasta, 'pagina.json');
  const marca = (p) => [p.partes.length, p.lista ? 1 : 0, p.encartes?.prontos.length ?? -1, p.vezes].join();
  let gravada = '';
  const ler = (loja) => {
    let p = null;
    try { p = lerJson(arq(loja), null); } catch { /* cortado: começa do zero */ }
    return p && agora() - p.em <= l.pontoVale && p.vezes <= l.pontoVezes ? p : null;
  };
  const gravar = (p) => { gravarAtomico(arq(p.loja), JSON.stringify(p)); gravada = marca(p); };
  function abrir(loja) {
    const p = ler(loja) || { loja, id: crypto.randomBytes(6).toString('hex'), em: agora(), vezes: 0, partes: [], lista: null, encartes: null };
    p.vezes++;
    gravar(p);
  }
  function salvar(p) {
    if (marca(p) !== gravada) return gravar(p);
    try { fs.writeFileSync(arqPagina, JSON.stringify({ loja: p.loja, em: agora(), ...p.encartes?.atual })); } catch { /* só informa */ }
  }
  const limpar = (loja) => { fs.rmSync(arq(loja), { force: true }); fs.rmSync(arqPagina, { force: true }); };
  return { ler, abrir, salvar, limpar };
}

function criarLeitor({ base = __dirname, porta = PORTA_PADRAO, host = '127.0.0.1', token = null, log = () => {}, agora = Date.now, limites = {}, aoSair = (c) => process.exit(c),
  soConferir = false, criarApps = criarAppsCelular, lerImagem = (arq, _loja, opcoes) => lerImagemParaApps(base, arq, opcoes) } = {}) {
  const l = { ...LIMITES, ...limites };
  const pasta = path.join(base, 'leitor'), em = (f) => path.join(pasta, f);
  const desde = agora(), nasceu = nascimento(process.pid);
  let chave = null, dados = null, fila = null, lista = null, resultados = null, apps = null, fotos = null, motor = null;
  let progresso = agora(), versao = crypto.randomInt(1e9), saindo = null, encerrado = false, pronto = false;
  const timers = [];

  // ---------- estado próprio ----------
  function abrirEstado() {
    try { dados = lerJson(em('estado.json'), {}); }
    catch (e) {
      const velho = em(`estado.ilegivel-${agora()}.json`);
      fs.renameSync(em('estado.json'), velho);
      log(`! leitor: estado.json ilegível (${e.message}); guardei como ${path.basename(velho)} e comecei outro`);
      dados = {};
    }
    dados.paginasLidas = dados.paginasLidas || {};
  }
  const parado = () => new Promise(() => {}); // este processo está saindo: o que restou da leitura não marca nem entrega mais nada
  /**
   * Cópia do que era da Ponte (horários, leituras, ciclos, páginas lidas e fotos à espera), sem mexer no original. Uma vez só;
   * de novo apenas se a chave ficou desligada depois disso, porque aí quem leu nesse meio-tempo foi a Ponte.
   * A marca `migrado` é gravada por último: cair no meio repete a cópia, que não duplica nada.
   */
  function migrar() {
    const antigo = lerJson(path.join(base, 'estado.json'), {}).appsLojas || {}; // ilegível: não liga, em vez de começar do zero calado
    if (dados.migrado > (antigo.leitor?.desligadoEm || 0)) return;
    const quando = agora();
    for (const k of ['apps', 'horarios', 'feitos', 'leituras', 'cicloLojas', 'itensParciais']) dados[k] = { ...dados[k], ...antigo[k] };
    for (const [loja, ds] of Object.entries(antigo.paginasLidas || {})) dados.paginasLidas[loja] = { ...ds, ...dados.paginasLidas[loja] };
    const dela = lerJson(path.join(base, 'encartes', 'fila-fotos.json'), null);
    let fotosCopiadas = 0;
    if (dela) {
      const minha = { fotos: [], esperaIa: 0, paginas: {}, capas: {}, ...lerJson(em('fila-fotos.json'), {}) };
      fs.mkdirSync(em('fotos'), { recursive: true });
      for (const f of dela.fotos || []) {
        const arq = path.join(em('fotos'), path.basename(f.arq));
        if (minha.fotos.some((x) => x.arq === arq || (f.digest && x.loja === f.loja && x.digest === f.digest)) || (f.digest && minha.paginas[f.loja]?.[f.digest]?.em >= f.em)) continue;
        try { if (!f.itens) fs.copyFileSync(f.arq, arq); } catch { continue; } // a foto já não está no disco
        minha.fotos.push({ ...f, arq });
        fotosCopiadas++;
      }
      for (const k of ['paginas', 'capas']) for (const [loja, v] of Object.entries(dela[k] || {})) minha[k][loja] = { ...v, ...minha[k][loja] };
      minha.esperaIa = Math.max(minha.esperaIa, dela.esperaIa || 0);
      gravarAtomico(em('fila-fotos.json'), JSON.stringify(minha));
    }
    dados.migrado = quando;
    gravarAtomico(em('estado.json'), JSON.stringify(dados));
    log(`leitor: horários, leituras e páginas copiados da Ponte (${fotosCopiadas} fotos à espera da IA)`);
  }
  function salvar() { if (encerrado) return; gravarAtomico(em('estado.json'), JSON.stringify(dados)); mudou(); }
  const esperando = new Set();
  function mudou() { versao++; for (const acordar of [...esperando]) acordar(); }

  // ---------- pedidos ----------
  const salvarFila = () => gravarAtomico(em('fila.json'), JSON.stringify(fila));
  function concluir(ids) {
    const feitos = fila.abertos.filter((p) => ids.includes(p.id));
    if (!feitos.length) return;
    fila.abertos = fila.abertos.filter((p) => !feitos.includes(p));
    fila.feitos = [...fila.feitos, ...feitos.map((p) => p.id)].slice(-l.pedidosFeitos);
    salvarFila();
  }
  /** O resultado vai para o disco numerado antes de qualquer outra marca. */
  function entregar(ev) {
    if (encerrado) return parado();
    const n = resultados.registrar(ev);
    dados.n = n;
    concluir(ev.pedidos || []);
    mudou();
    return { n };
  }
  const semResposta = (id) => entregar({ tipo: 'pedido', pedidos: [id], ok: false });

  function executar(p, retomada = null) {
    let fim;
    if (p.alvo) fim = retomada ? motor.retomarPedido({ alvo: p.alvo, desde: p.em, pedido: p.id, dono: p.dono, rsAntes: retomada }) : motor.atualizar(p.alvo, { dono: p.dono, pedido: p.id }).fim;
    else if (p.item) fim = motor.pedirItem(p.item, { lojas: p.lojas, dono: p.dono, registrar: p.registrar, pedido: p.id }).promessa;
    else {
      const { acao, loja, termo } = p.avulso;
      fim = motor.pedirAvulso({ chave: [acao, loja, termo || ''].join(':'), rotulo: `Consultando app ${loja}…`, pedido: p.id, rodar: async (job) => {
        const resultado = await (acao === 'pesquisar' ? apps.pesquisar(loja, termo) : apps.pedidos(loja));
        return entregar({ tipo: 'avulso', pedidos: job.pedidos, acao, loja, resultado });
      } }).promessa;
    }
    fim.then((r) => { if (!r && !encerrado && fila.abertos.some((x) => x.id === p.id)) semResposta(p.id); }).catch((e) => log('! leitor: pedido: ' + e.message));
    salvar();
  }
  const texto = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
  function conferirItem(i) {
    const r = i && typeof i === 'object' ? { chave: texto(i.chave, 200), nome: texto(i.nome, 200), termo: texto(i.termo, 200), termoChave: texto(i.termoChave, 200), item: i.item && typeof i.item === 'object' ? i.item : { nome: i.nome } } : {};
    return r.chave && r.nome && r.termo && r.termoChave ? r : null;
  }
  function pedir(c) {
    const p = { id: String(c.id || ''), em: agora(), dono: c.dono !== false };
    if (!RE_ID.test(p.id)) return [400, { erro: 'id do pedido inválido' }];
    if (fila.feitos.includes(p.id)) return [200, { ok: true, repetido: true, situacao: 'feito' }];
    if (fila.abertos.some((x) => x.id === p.id)) return [200, { ok: true, repetido: true, situacao: 'aberto' }];
    if (c.alvo) { if (!alvosDe(c.alvo)) return [400, { erro: 'não conheço esse app' }]; p.alvo = c.alvo; }
    else if (c.item) {
      p.item = conferirItem(c.item);
      p.lojas = LOJAS.filter((x) => !c.lojas || c.lojas.includes(x));
      p.registrar = c.registrar !== false;
      if (!p.item || !p.lojas.length) return [400, { erro: 'item inválido' }];
    } else if (c.avulso) {
      const { acao, loja } = c.avulso, termo = texto(c.avulso.termo, 200);
      if (!LOJAS.includes(loja) || !(acao === 'pedidos' || (acao === 'pesquisar' && termo))) return [400, { erro: 'pedido inválido' }];
      p.avulso = { acao, loja, termo };
    } else return [400, { erro: 'diga o que ler' }];
    if (saindo) p.depois = true;
    fila.abertos.push(p);
    salvarFila(); // só responde "ok" depois de o pedido estar no disco
    if (!saindo) executar(p); // saindo: quem faz é o processo novo
    return [200, { ok: true, situacao: 'aberto' }];
  }

  // ---------- ligar e continuar de onde parou ----------
  function montar() {
    abrirEstado();
    migrar();
    fila = { abertos: [], feitos: [], ...lerJson(em('fila.json'), {}) };
    lista = lerJson(em('lista.json'), null);
    resultados = criarResultados({ pasta: em('resultados'), agora, log });
    resultados.adiantar(dados.n);

    // o que já foi entregue antes de uma queda: não é lido, pedido nem entregue de novo
    const recuperar = [], digests = new Map(), entregues = new Set(), doMercado = [];
    resultados.recentes(agora() - 2 * 86400000, (ev) => {
      if (ev.n > (dados.n || 0)) recuperar.push(ev);
      for (const d of ev.digests || []) digests.set(ev.loja + '|' + d, ev.em);
      for (const id of ev.pedidos || []) entregues.add(id);
      if (['mercado', 'item'].includes(ev.tipo)) doMercado.push({ n: ev.n, em: ev.em, lojas: ev.loja ? [ev.loja] : Object.keys(ev.ciclos), volta: ev.loja ? true : ev.volta });
    });
    dados.n = resultados.ultimo();

    fotos = criarFotosEncarte({ log, agora, arquivo: em('fila-fotos.json'), lerImagem: lerImagem && (async (arq, loja, opcoes) => {
      andou();
      try { return await lerImagem(arq, loja, { log: (t) => { andou(); log(t); }, ...opcoes }); } finally { andou(); }
    }) });
    fotos.confirmarEntregues((loja, d) => digests.get(loja + '|' + d) || 0);
    const pontos = criarPontos({ pasta, agora, limites: l });
    apps = criarApps({ log, agora, fotos, pastaCapturas: em('fotos'), pastaLogs: pasta, arquivoTempoDeTela: em('tempo-de-tela.txt'), paginasLidas: dados.paginasLidas,
      trava: criarTravaDaTela({ arquivo: em('tela.trava'), quem: 'leitor', log }), aoUsar: andou, parar: () => motor.parar(),
      // no fim de cada página, lista ou encarte é seguro sair: o processo novo continua do ponto gravado
      pontos: { ...pontos, salvar: async (p) => { pontos.salvar(p); await pausaParaSair(); } } });
    const pontosDoMotor = { ...pontos, limpar: (loja) => { if (!encerrado) pontos.limpar(loja); } };
    const aoMudar = () => { andou(); mudou(); if (saindo && motor.ocioso()) setTimeout(() => sair(0), 50); };
    motor = criarMotor({ dados, salvar, apps, fotos, log, agora, pontos: pontosDoMotor, recuperar, entregar, aoMudar, antesDeCada: pausaParaSair, lista: () => lista?.itens || null, folhas: () => lista?.folhas || null, querSair: () => !!saindo });
    salvar();
    fila.abertos = fila.abertos.filter((p) => !entregues.has(p.id) && agora() - p.em < l.pedidoVale);
    for (const p of [...fila.abertos]) {
      const quais = p.alvo && alvosDe(p.alvo);
      const novo = p.depois;
      delete p.depois;
      executar(p, quais && !novo ? doMercado.filter((x) => x.em >= p.em && x.volta && x.lojas.some((loja) => quais.mercados.includes(loja) || quais.lojas.includes(loja))).map(({ n }) => ({ n })) : null);
    }
    salvarFila();
    pronto = true;
  }
  function tique() {
    try { if (!saindo) motor.tique(); } catch (e) { log('! leitor: ' + e.message); }
  }

  // ---------- vigia de travamento e saída ----------
  function andou() { progresso = agora(); }
  function vigiar() {
    if (motor.ocioso() || agora() - progresso < l.semProgresso) return;
    log(`! leitor: ${Math.round((agora() - progresso) / 60000)} min sem progresso em ${motor.situacao().atual?.chave}; saindo para continuar de onde parou`);
    sair(1);
  }
  /** Devolve brilho e tempo de tela, solta a trava e sai. Nunca passa de 10 segundos. */
  async function sair(codigo) {
    if (encerrado) return;
    encerrado = true;
    timers.forEach(clearInterval);
    await Promise.race([apps ? apps.largarTela().catch(() => {}) : null, new Promise((ok) => setTimeout(ok, 10000).unref())]);
    await fechar();
    aoSair(codigo);
  }
  async function pausaParaSair() {
    if (!saindo && !encerrado) return;
    log('leitor: reiniciando a pedido, num ponto seguro');
    sair(0);
    await parado();
  }
  function reiniciarQuandoPuder(motivo) {
    const jaIa = !!saindo;
    saindo = saindo || { em: agora(), motivo: texto(motivo, 80) || 'versão nova' };
    const ocioso = motor.ocioso();
    if (ocioso && !jaIa) setTimeout(() => sair(0), 50);
    mudou();
    return { ok: true, agora: ocioso, lendo: motor.situacao().atual?.rotulo || null };
  }

  // ---------- respostas ----------
  const anterior = path.basename(__dirname) === 'anterior'; // rodando da cópia guardada: a versão nova não ligou (leitor-troca.js)
  const saude = () => ({ ok: pronto, anterior, pid: process.pid, nasceu, desde, lendo: motor?.situacao().atual || null, ocioso: motor?.ocioso() ?? true, progresso, saindo });
  function estado() {
    const leituras = Object.fromEntries(Object.entries(dados.leituras).map(([k, { ultima, ultimaBoa, repetir }]) => [k, { ultima, ultimaBoa, repetir }]));
    return { serie: resultados.serie, n: resultados.ultimo(), desde, saindo, anterior, apps: dados.apps, horarios: motor.horarios(), feitos: dados.feitos, leituras, situacao: motor.situacao(),
      lista: lista ? { em: lista.em, hash: lista.hash, itens: lista.itens.length } : null, fotos: fotos.resumo() };
  }
  let aparelho = { em: 0 };
  async function verAparelho() {
    if (agora() - aparelho.em > 60000) aparelho = { em: agora(), ...(await apps.aparelho().catch(() => ({ bateria: null, naTomada: null, tela: null }))) };
    return aparelho;
  }
  async function verResultados(q, req) {
    const n = Number(q.get('desde')) || 0, vista = q.get('versao'), ate = agora() + Math.min(l.espera, Number(q.get('espera')) || 0);
    const tem = () => resultados.ultimo() > n || (vista !== null && vista !== String(versao));
    while (!tem() && agora() < ate && !encerrado && !req.destroyed) await new Promise((ok) => {
      const t = setTimeout(fim, Math.max(1, ate - agora()));
      function fim() { clearTimeout(t); esperando.delete(fim); ok(); }
      esperando.add(fim);
      req.once('close', fim);
    });
    return { serie: resultados.serie, n: resultados.ultimo(), resultados: resultados.desde(n), versao, ...(vista !== null && vista !== String(versao) ? { estado: estado() } : {}) };
  }
  function guardarLista(c) {
    if (!Array.isArray(c.itens) || c.itens.length > 500) return [400, { erro: 'lista inválida' }];
    const itens = c.itens.map(conferirItem).filter(Boolean); // um item estranho não impede a lista inteira
    // as folhas de pagamento que a Ponte já tem (só nome e resumo, sem valor); sem este campo, ela não guarda folhas
    const folhas = Array.isArray(c.folhas) ? c.folhas.filter((f) => f && RE_CHAVE.test(f.chave) && /^[0-9a-f]{16}$/.test(f.marca)).slice(0, 500).map((f) => ({ chave: f.chave, marca: f.marca })) : null;
    lista = { em: agora(), hash: texto(c.hash, 80), itens, ...(folhas ? { folhas } : {}) };
    gravarAtomico(em('lista.json'), JSON.stringify(lista));
    mudou();
    return [200, { ok: true, itens: itens.length }];
  }

  const rotas = {
    'GET /saude': () => [200, saude()],
    'GET /estado': async () => [200, { ...estado(), aparelho: await verAparelho() }],
    'GET /fila': () => [200, { ...motor.situacao(), pedidos: fila.abertos.map(({ id, em: quando, dono, alvo, item, avulso }) => ({ id, em: quando, dono, alvo, item: item?.nome, avulso })) }],
    'POST /ler': (_q, c) => pedir(c),
    'POST /cancelar': (_q, c) => {
      const n = c.id ? motor.cancelar({ pedido: String(c.id) }) : c.alvo ? motor.cancelar({ alvo: String(c.alvo) }) : 0;
      return [200, { ok: n > 0, parados: n }];
    },
    'GET /resultados': async (q, _c, req) => [200, await verResultados(q, req)],
    'GET /evidencia': (q) => {
      const id = q.get('id') || '', tipo = q.get('tipo') === 'xml' ? 'xml' : 'png';
      if (!RE_EVIDENCIA.test(id)) return [400, { erro: 'id inválido' }];
      try { return [200, fs.readFileSync(path.join(pasta, 'falhas-apps', id + '.' + tipo)), tipo === 'xml' ? 'application/xml; charset=utf-8' : 'image/png']; }
      catch { return [404, { erro: 'evidência não encontrada' }]; }
    },
    'GET /lista': () => [200, lista || { em: null, hash: null, itens: [] }],
    'POST /lista': (_q, c) => guardarLista(c),
    'GET /horarios': () => [200, motor.horarios()],
    'POST /horarios': (_q, c) => { const r = motor.configurar(String(c.grupo || ''), c.texto); return [r.ok ? 200 : 400, r]; },
    'POST /reiniciar-quando-puder': (_q, c) => [200, reiniciarQuandoPuder(c.motivo)],
  };
  function lerCorpo(req) {
    return new Promise((ok, erro) => {
      let n = 0; const partes = [];
      req.on('data', (d) => { n += d.length; if (n > MAX_CORPO) { erro(Object.assign(new Error('corpo grande demais'), { status: 413 })); req.pause(); } else partes.push(d); });
      req.on('end', () => {
        try { const j = partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {}; if (!j || typeof j !== 'object') throw new Error('objeto esperado'); ok(j); }
        catch { erro(Object.assign(new Error('JSON inválido'), { status: 400 })); }
      });
      req.on('error', erro);
    });
  }
  function responder(res, status, corpo, tipo = 'application/json; charset=utf-8') {
    const b = Buffer.isBuffer(corpo) ? corpo : Buffer.from(JSON.stringify(corpo));
    res.writeHead(status, { 'content-type': tipo, 'content-length': b.length, 'cache-control': 'no-store', ...(encerrado || status === 413 ? { connection: 'close' } : {}) });
    res.end(b);
  }
  async function atender(req, res) {
    const url = new URL(req.url, 'http://x');
    if (!crypto.timingSafeEqual(digest(req.headers['x-token'] || url.searchParams.get('token') || ''), digest(chave))) return responder(res, 401, { erro: 'token inválido' });
    const rota = rotas[req.method + ' ' + url.pathname];
    if (!rota) return responder(res, 404, { erro: 'não conheço esse endereço' });
    if (!pronto && url.pathname !== '/saude') return responder(res, 503, { erro: 'o leitor ainda está ligando' });
    responder(res, ...(await rota(url.searchParams, req.method === 'POST' ? await lerCorpo(req) : {}, req)));
  }

  let servidor = null;
  /** A porta é a prova de que só existe um leitor: é tomada antes de abrir qualquer arquivo. */
  async function iniciar() {
    chave = token || tokenDoBase(base);
    servidor = http.createServer((req, res) => atender(req, res).catch((e) => {
      if (!e.status) log('! leitor: ' + req.method + ' ' + String(req.url).split('?')[0] + ': ' + e.message);
      if (!res.headersSent) responder(res, e.status || 500, { erro: e.message }); else res.destroy();
    }));
    await new Promise((ok, falha) => { servidor.once('error', falha); servidor.listen(porta, host, ok); });
    try { montar(); } catch (e) { await fechar(); throw e; }
    const real = servidor.address().port;
    if (soConferir) return { porta: real, token: chave };
    gravarAtomico(em('processo.json'), JSON.stringify({ pid: process.pid, nasceu, porta: real })); // para o vigia saber quem é, mesmo travado
    apps.restaurarTela().catch((e) => log('! leitor: ' + e.message));
    tique();
    timers.push(setInterval(tique, l.tique), setInterval(vigiar, l.vigia));
    return { porta: real, token: chave };
  }
  async function fechar() {
    encerrado = true;
    timers.forEach(clearInterval);
    for (const acordar of [...esperando]) acordar();
    const s = servidor;
    servidor = null;
    if (s) await new Promise((ok) => { s.close(ok); s.closeIdleConnections(); setTimeout(() => s.closeAllConnections(), 300).unref(); });
  }
  return { iniciar, fechar, sair, reiniciarQuandoPuder, motor: () => motor };
}
module.exports = { criarLeitor, tokenDoBase, PORTA_PADRAO };

/** A chave no config.json. Sem conseguir ler, não muda nada (null). */
function chaveLigada(base) {
  try { return JSON.parse(fs.readFileSync(path.join(base, 'config.json'), 'utf8')).leitorSeparado === true; } catch (e) { return e.code === 'ENOENT' ? false : null; }
}
/** node leitor.js conferir: liga numa pasta temporária, sem celular nem IA, responde e sai. O publicador usa antes de trocar. */
async function conferir() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'leitor-conferir-'));
  const semCelular = async () => { throw new Error('conferência: sem celular'); };
  const s = criarLeitor({ base, porta: 0, soConferir: true, lerImagem: null, criarApps: (o) => criarAppsCelular({ ...o, rodar: semCelular, capturarPng: semCelular }) });
  try {
    const { porta, token } = await s.iniciar();
    const r = await fetch(`http://127.0.0.1:${porta}/resultados?desde=0&versao=0`, { headers: { 'x-token': token } });
    if (!r.ok || !(await r.json()).estado) throw new Error('a API respondeu ' + r.status);
  } finally { await s.fechar(); fs.rmSync(base, { recursive: true, force: true }); }
}
if (require.main === module && process.argv[2] === 'conferir') {
  conferir().then(() => { console.log('leitor: liga e responde'); process.exit(0); }, (e) => { console.error('leitor: ' + e.message); process.exit(1); });
} else if (require.main === module) {
  const base = process.env.LEITOR_BASE || __dirname;
  const log = (t) => console.log(new Date().toISOString() + ' ' + t);
  if (chaveLigada(base) !== true) { console.log('Leitor separado desligado ("leitorSeparado" no config.json). Quem lê é a Ponte.'); process.exit(0); }
  const s = criarLeitor({ base, log });
  s.iniciar().then(({ porta }) => log('Leitor dos apps em http://127.0.0.1:' + porta + ' (token em leitor/token.txt)')).catch((e) => {
    if (e.code === 'EADDRINUSE') { log('leitor: já tem um rodando.'); process.exit(0); }
    log('! leitor: não subiu: ' + e.message);
    process.exit(1);
  });
  setInterval(() => { if (chaveLigada(base) === false) s.reiniciarQuandoPuder('leitor desligado no config.json'); }, 60000).unref();
  for (const sinal of ['SIGTERM', 'SIGINT']) process.on(sinal, () => s.sair(0));
  process.on('uncaughtException', (e) => { log('! leitor: ' + (e.stack || e)); s.sair(1); });
  process.on('unhandledRejection', (e) => log('! leitor: ' + (e?.stack || e)));
}
