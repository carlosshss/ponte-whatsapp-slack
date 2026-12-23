'use strict';
/**
 * O lado da Ponte do leitor separado (leitor.js). Ocupa em apps-casa.js o lugar do motor: mesma interface, mas aqui não se
 * abre app nenhum. Pede leituras por HTTP e aplica cada resultado uma única vez.
 *
 * O número do último resultado aplicado (n) fica no mesmo estado.json que as mudanças dele e é gravado junto: cair antes de
 * gravar repete os dois; cair depois não repete nenhum. A Ponte pode ficar horas fora: ao voltar, recebe o que perdeu.
 *
 * estado.appsLojas.leitor = { serie, n, visto, resumos: { [n]: o que o fim do ciclo precisa }, precos, compat, aAvisar }
 * O que o leitor informa de cada app vai para os campos de sempre (apps, feitos, horarios, leituras): com ele fora, o painel
 * mostra o último dado, e desligar a chave deixa a Ponte pronta para voltar a ler sozinha.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const horaSp = require('./hora-sp');
const { montarPainel, problemasDe, conexoesDe, horariosDe, validarHorarios, alvosDe, LOJAS } = require('./leitor-motor');

const LIMITES = { espera: 25000, tentar: 5000, fora: 90000, religar: 3 * 60000, passoReligar: 60000, resposta: 45 * 60000, desistir: 3 * 60000, resumos: 300, avisoVale: 12 * 3600000 };

function criarLeitorCliente({ base, url = process.env.LEITOR_URL || 'http://127.0.0.1:3992', log = () => {}, agora = Date.now, limites = {}, podeAvisar = () => true, religar = null }) {
  const l = { ...LIMITES, ...limites };
  const arqToken = path.join(base, 'leitor', 'token.txt');
  const lerToken = () => { try { return fs.readFileSync(arqToken, 'utf8').trim(); } catch { throw new Error('leitor/token.txt não existe'); } };
  let R = null, A = null, casa = null, laco = null, ligado = false;
  let versao = '', situacao = { atual: null, progresso: null, fila: [] }, saindo = null, anterior = false, hashDoLeitor = null, falhou = null, religado = 0, cancelarEspera = null;
  const esperas = new Map(), alvosAbertos = new Map(), horariosAEnviar = new Map();

  async function pedir(rota, corpo, prazo = 8000) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(new Error('sem resposta')), prazo);
    if (!corpo) cancelarEspera = () => ctl.abort(new Error('parado'));
    try {
      const r = await fetch(url + rota, { signal: ctl.signal, headers: { 'x-token': lerToken(), 'content-type': 'application/json' }, ...(corpo ? { method: 'POST', body: JSON.stringify(corpo) } : {}) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.erro || j.mensagem || 'o leitor respondeu ' + r.status), { status: r.status });
      return j;
    } catch (e) { throw e.cause ? new Error(e.cause.code || e.cause.message || e.message) : e; } finally { clearTimeout(t); }
  }

  // ---------- receber ----------
  /** O que o resumo do fim do ciclo usa de cada resultado (o ciclo cita os resultados pelo número). */
  const resumir = (d) => ({ achados: d.achados || [], ...('melhor' in d ? { melhor: !!d.melhor, falharam: d.falharam } : { produtos: { length: (d.produtos || []).length }, motivo: d.motivo || null, codigo: d.codigo || null }) });
  function decidir(ev) {
    if (ev.tipo === 'pedido') return null;
    if (ev.tipo === 'avulso') return ev.resultado;
    if (ev.tipo === 'folha' || ev.tipo === 'folhaFim') return casa.entregar(ev);
    if (ev.tipo === 'lote') {
      const rs = ev.rs.map((x) => (x && R.resumos[x.n]) || null);
      const volta = ev.volta && { procurados: ev.volta.procurados, comPreco: new Set(LOJAS.flatMap((loja) => (R.precos[loja]?.id && R.precos[loja].id === ev.volta.ids[loja] ? R.precos[loja].chaves : []))).size };
      guardarAvisos(ev, rs.flatMap((r) => r?.achados || []));
      return casa.entregar({ ...ev, rs, volta });
    }
    const d = casa.entregar(ev);
    if (ev.tipo === 'fotos') { guardarAvisos(ev, d.achados); return d; }
    R.resumos[ev.n] = resumir(d);
    const lojas = ev.tipo === 'item' ? ev.respostas.slice(0, ev.novas) : [ev.r];
    for (const r of lojas) contarCompat(r.loja || ev.loja, ev.ciclos?.[r.loja] || ev.ciclo || null, r.produtos || []);
    if (ev.volta && d.melhor) for (const [loja, id] of Object.entries(ev.ciclos)) {
      if (R.precos[loja]?.id !== id) R.precos[loja] = { id, chaves: [] };
      if (!R.precos[loja].chaves.includes(ev.itemChave)) R.precos[loja].chaves.push(ev.itemChave);
    }
    return d;
  }
  /** Quantos itens da Casa combinam com o que o app mostrou: só a Ponte sabe comparar. */
  function contarCompat(loja, lote, produtos) {
    const antes = R.compat[loja], n = casa.contarCompativeis(produtos);
    R.compat[loja] = { lote, total: lote && antes?.lote === lote ? antes.total + n : n, ultimo: n };
  }
  function aplicar(ev) {
    let decidido = null;
    try { decidido = decidir(ev); }
    catch (e) { log(`! leitor: resultado ${ev.n} (${ev.tipo}) não foi aplicado: ${e.message}`); } // um resultado ruim não prende os seguintes
    R.n = ev.n;
    for (const n of Object.keys(R.resumos)) if (n <= ev.n - l.resumos) delete R.resumos[n];
    casa.salvar();
    for (const id of ev.pedidos || []) responder(id, decidido);
    if (ev.tipo === 'lote' || ev.tipo === 'fotos') avisarPendentes();
  }
  function receberEstado(e) {
    situacao = e.situacao; saindo = e.saindo; anterior = !!e.anterior; hashDoLeitor = e.lista?.hash || null;
    for (const [id, a] of Object.entries(e.apps)) {
      const c = R.compat[id];
      A.apps[id] = { ...a, ...(c ? { compat: c.total, ...(a.ultimoCiclo ? { ultimoCiclo: { ...a.ultimoCiclo, itensCompativeis: c.ultimo } } : {}) } : {}) };
    }
    Object.assign(A.feitos, e.feitos);
    for (const [g, hs] of Object.entries(e.horarios)) if (!horariosAEnviar.has(g)) A.horarios[g] = hs;
    for (const [id, d] of Object.entries(e.leituras)) A.leituras[id] = { historico: [], ...A.leituras[id], ...d };
    casa.salvar();
  }

  // ---------- avisos de preço bom ----------
  /** Guardados até o WhatsApp estar pronto: a Ponte que acabou de ligar recebe os resultados antes dele. */
  function guardarAvisos(ev, achados) { if (achados.length) R.aAvisar = [...R.aAvisar, { em: ev.em, achados }].slice(-20); }
  let avisando = false;
  async function avisarPendentes() {
    R.aAvisar = R.aAvisar.filter((x) => agora() - x.em < l.avisoVale);
    if (avisando || !R.aAvisar.length || !podeAvisar()) return;
    avisando = true;
    const vez = [...R.aAvisar];
    try { await casa.depoisDasFotos({ achados: vez.flatMap((x) => x.achados) }); R.aAvisar = R.aAvisar.filter((x) => !vez.includes(x)); casa.salvar(); }
    catch (e) { log('! leitor: aviso de preço: ' + e.message); } finally { avisando = false; }
  }

  // ---------- pedir ----------
  function responder(id, valor) { const e = esperas.get(id); if (!e) return; esperas.delete(id); clearTimeout(e.t); e.ok(valor); }
  /** Manda um pedido e devolve a promessa do resultado (null se não deu). Repetir o envio não duplica: o id é o mesmo. */
  function mandar(corpo) {
    const id = randomUUID();
    const promessa = new Promise((ok) => {
      const t = setTimeout(() => { log('! leitor: pedido sem resposta a tempo'); responder(id, null); }, l.resposta);
      t.unref?.();
      esperas.set(id, { ok, t });
    });
    (async () => {
      for (let vez = 1; ; vez++) {
        try { await enviarLista(); await pedir('/ler', { id, ...corpo }); return; }
        catch (e) {
          if (vez < 3 && !e.status) { await new Promise((ok) => setTimeout(ok, l.tentar)); continue; }
          log('! leitor: o pedido não chegou: ' + e.message);
          return responder(id, null);
        }
      }
    })();
    return { id, promessa };
  }
  async function enviarLista() {
    const itens = casa.lista(), folhas = casa.folhas(), hash = createHash('sha1').update(JSON.stringify(folhas ? { itens, folhas } : itens)).digest('hex');
    if (hash === hashDoLeitor) return;
    await pedir('/lista', { hash, itens, ...(folhas ? { folhas } : {}) });
    hashDoLeitor = hash;
  }
  async function enviarHorarios() {
    for (const [grupo, texto] of [...horariosAEnviar]) { await pedir('/horarios', { grupo, texto }); if (horariosAEnviar.get(grupo) === texto) horariosAEnviar.delete(grupo); }
  }

  // ---------- acompanhar ----------
  const hora = (ms) => (horaSp.dia(ms) === horaSp.dia(agora()) ? '' : horaSp.legivel(ms).slice(0, 5) + ' às ') + horaSp.legivel(ms).slice(-5);
  /** Fora há tempo bastante para não ser só um reinício dele. Devolve desde quando, ou null. */
  const foraDesde = () => (falhou && agora() - falhou.em >= l.fora ? falhou.desde : null);
  const fraseFora = () => `leitor fora desde ${hora(falhou.desde)}`;
  async function acompanhar() {
    while (ligado) {
      try {
        const r = await pedir(`/resultados?desde=${R.n}&versao=${versao}&espera=${falhou ? 0 : l.espera}`, null, l.espera + 15000);
        if (!ligado) return;
        if (falhou) { log('leitor: respondendo de novo'); falhou = null; }
        R.visto = agora();
        if (r.serie !== R.serie) {
          const comecar = R.serie && R.n > 0; // o registro dele é outro: os números recomeçaram
          Object.assign(R, { serie: r.serie, n: 0, resumos: {}, precos: {} });
          if (comecar) continue;
        }
        for (const ev of r.resultados) {
          if (ev.n > R.n) aplicar(ev);
          await new Promise((ok) => setImmediate(ok)); // um lote atrasado não prende a Ponte
          if (!ligado) return;
        }
        if (r.estado) { receberEstado(r.estado); versao = r.versao; }
        try { await enviarHorarios(); await enviarLista(); }
        catch (e) { if (!e.status) throw e; log('! leitor: não aceitou a lista ou o horário: ' + e.message); } // recusar não é estar fora
      } catch (e) {
        if (!ligado) return;
        if (!falhou) { falhou = { em: agora(), desde: R.visto || agora() }; log('! leitor: não respondeu: ' + e.message); }
        // reserva do vigia (que cuida dele a cada minuto): fora há mais de 3 minutos, a Ponte também o religa; dois não sobem, a porta é uma só
        if (religar && agora() - falhou.em >= l.religar && agora() - religado >= l.passoReligar) { religado = agora(); await Promise.resolve().then(religar).catch((x) => log('! leitor: não consegui religar: ' + x.message)); }
        if (agora() - falhou.em > l.desistir) for (const id of [...esperas.keys()]) responder(id, null);
        await new Promise((ok) => { const t = setTimeout(ok, l.tentar); cancelarEspera = () => { clearTimeout(t); ok(); }; });
      }
    }
  }

  /** Para apps-casa.js, no lugar de criarMotor. */
  function motorDe({ dados, salvar, lista, folhas = () => null, entregar, contarCompativeis, depoisDasFotos }) {
    A = dados;
    R = A.leitor = { serie: null, n: 0, visto: 0, resumos: {}, precos: {}, compat: {}, aAvisar: [], ...A.leitor };
    casa = { salvar, lista, folhas, entregar, contarCompativeis, depoisDasFotos };
    function atualizar(alvo, { dono = true } = {}) {
      if (!alvosDe(alvo)) return { ok: false, mensagem: 'Não conheço esse app.', fim: Promise.resolve(null) };
      if (alvo === 'folha' && !folhas()) return { ok: false, mensagem: 'A leitura das folhas ainda não está ligada.', fim: Promise.resolve(null) };
      if (falhou) return { ok: false, mensagem: `Não consegui pedir a leitura: ${fraseFora()}. Ele religa sozinho; tente de novo em alguns minutos.`, fim: Promise.resolve(null) };
      const aberto = alvosAbertos.get(alvo);
      if (aberto && !dono) return { ok: true, repetido: true, mensagem: 'Na fila. Essa leitura já foi pedida.', fim: aberto };
      const ocupado = !!situacao.atual || situacao.fila.length > 0;
      const fim = mandar({ alvo, dono }).promessa;
      alvosAbertos.set(alvo, fim);
      fim.finally(() => { if (alvosAbertos.get(alvo) === fim) alvosAbertos.delete(alvo); });
      if (aberto) return { ok: true, repetido: true, mensagem: 'Na fila. Essa leitura já foi pedida.', fim };
      return { ok: true, mensagem: ocupado ? 'Na fila. Começo assim que terminar a leitura de agora.' : 'Começando a leitura dos apps.', fim };
    }
    function configurar(grupo, texto) {
      const r = validarHorarios(grupo, texto);
      if (!r.ok) return r;
      A.horarios[grupo] = r.horarios;
      horariosAEnviar.set(grupo, r.horarios.join(' '));
      salvar();
      enviarHorarios().catch((e) => log('! leitor: horário novo fica para quando ele responder: ' + e.message));
      return { ok: true, mensagem: r.mensagem };
    }
    function painel() {
      const fora = foraDesde(), p = montarPainel(A, fora ? {} : situacao, agora);
      if (fora) for (const app of p.apps) if (app.medicao?.situacao === 'lendo') app.leitura = { frase: 'A leitura parou junto com o leitor e continua quando ele voltar.', detalhes: [] };
      return { ...p, leitor: { fora, texto: fora ? `Leitor fora desde ${hora(fora)}. Estes são os últimos dados que ele mandou.` : saindo ? 'Leitor: versão nova na próxima pausa.' : anterior ? 'Leitor: a versão nova não ligou; estou usando a anterior.' : null } };
    }
    return {
      atualizar, configurar, painel, horarios: () => horariosDe(A), problemas: () => problemasDe(A),
      pedirItem: (item, { lojas = LOJAS, dono = true, registrar = true } = {}) => (falhou ? { promessa: Promise.resolve(null) } : mandar({ item, lojas, dono, registrar })),
      conexoes: () => [{ nome: 'Leitor dos apps', capacidade: 'Abre os apps do celular e lê ofertas e preços', estado: foraDesde() ? `Fora desde ${hora(foraDesde())}` : 'No ar', em: R.visto || null, falhou: !!foraDesde() }, ...conexoesDe(A, agora)],
      tique: () => { avisarPendentes(); if (!falhou && ligado) enviarLista().catch((e) => log('! leitor: lista da Casa: ' + e.message)); return []; },
      lerFotosPendentes: async () => 0, retomarInterrompidas: () => [], ocioso: () => !situacao.atual && !situacao.fila.length, // quem lê e retoma é ele
    };
  }
  async function avulso(corpo) {
    const r = falhou ? null : await mandar({ avulso: corpo }).promessa;
    if (!r) throw new Error('o leitor não respondeu');
    return r;
  }
  /** Para compras-apps.js: as duas consultas que ele faz ao celular. */
  const apps = { pesquisar: (loja, termo) => avulso({ acao: 'pesquisar', loja, termo }), pedidos: (loja) => avulso({ acao: 'pedidos', loja }) };
  function iniciar() { if (!ligado) { ligado = true; laco = acompanhar(); } }
  async function parar() { ligado = false; cancelarEspera?.(); await laco; for (const id of [...esperas.keys()]) responder(id, null); }
  return { motorDe, apps, iniciar, parar };
}
module.exports = { criarLeitorCliente };
