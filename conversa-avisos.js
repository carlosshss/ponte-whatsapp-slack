'use strict';
// T-0242/R11 — Memória inteligente do balcão: camadas recente × longo prazo, resumo progressivo,
// recuperação por assunto/palavra-chave/data, e controle do dono (consultar, corrigir, esquecer).
// Rolante cifrado (armazenamento injetado), filtro sensível na entrada e na saída, isolamento por
// canal. Limites configuráveis (janela de turnos, TTL, conversas, tamanho do resumo).
const { SENSIVEL } = require('./contexto-direto');
// R20: o filtro antigo (SENSIVEL) descartava o turno INTEIRO quando aparecia "cartão", "pix",
// "código" ou "documento" — conversa sobre fatura nunca entrava na memória e o assistente "perdia"
// o que tinha acabado de responder. Agora: segredo (senha, token, cvv...) descarta; dado
// identificável (e-mail, número longo) é mascarado; o resto do turno fica.
const SEGREDO = /\b(?:senhas?|password|passcode|token|secret|api.?key|credencia\w*|cvv|pin)\b/i;
const MAX_TURNO = 1500;
// R28: a resposta da ponte guarda bem mais (a lista inteira que "a segunda" vai citar); o corte, se
// houver, é anunciado — antes 1500 caracteres e "…" faziam o item 6 de uma lista sumir em silêncio.
const MAX_RESPOSTA = 16000;
function redigir(texto, limite = MAX_TURNO) {
  const t = String(texto || '').trim();
  if (!t || SEGREDO.test(t)) return null;
  const r = t.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[e-mail]')
    .replace(/(?:\d[ .\/-]?){11,}/g, '[número]')
    .replace(/\d{7,}/g, '[número]');
  return r.length > limite ? r.slice(0, limite - 60) + `\n[… ${r.length - limite + 60} caracteres não guardados]` : r;
}

/**
 * R28: o que "a segunda", "o último", "essa" e "por que essa?" podem apontar numa resposta entregue:
 * `itens` = a lista (numerada ou com marcadores) na ordem em que o dono viu; `destaque` = o item que
 * a resposta pôs em evidência (o primeiro *negrito* fora de título, ou o primeiro item).
 */
function referentes(texto) {
  const linhas = String(texto || '').split('\n');
  const itens = [], grupos = [];
  let titulo = '', grupo;
  for (const l of linhas) {
    const m = l.match(/^\s*(?:(\d{1,4})[.)º°]|[•\-–*▪◦])\s+(.+)$/);
    if (!m) {
      if (/^\s*(?:\*.+\*:?|.{1,80}:)\s*$/.test(l)) { titulo = l.replace(/[*:]/g, '').trim(); grupo = null; }
      continue;
    }
    if (!grupo || Number(m[1]) === 1) { grupo = { titulo, itens: [] }; grupos.push(grupo); }
    const item = m[2].replace(/\s+/g, ' ').trim();
    itens.push(item);
    grupo.itens.push(item);
  }
  const negritos = [...String(texto || '').matchAll(/\*([^*\n]{2,120})\*/g)].map((x) => x[1].trim()).filter((x) => !/:$/.test(x));
  const destaque = negritos.find((n) => itens.some((i) => i.includes(n))) || negritos[0] || itens[0] || null;
  return { itens, destaque, grupos: grupos.length > 1 ? grupos : [] };
}

const ORDINAIS = { primeir: 1, '1': 1, segund: 2, '2': 2, terceir: 3, '3': 3, quart: 4, '4': 4, quint: 5, '5': 5, sext: 6, '6': 6, setim: 7, '7': 7, oitav: 8, '8': 8 };
/**
 * R28: resolve a referência do pedido contra o que foi entregue. Devolve { tipo, texto } ou null.
 * "a segunda" → item 2 da última lista; "a última" → o último item; "essa/esse/isso/por que ela" →
 * o destaque da última resposta. Só aponta: a IA continua respondendo com os dados.
 */
function resolverReferencia(pedido, { itens = [], grupos = [], destaque = null } = {}) {
  const t = norm(pedido);
  let m = t.match(/\b(?:a|o|na|no|da|do|pela|pelo)\s+(primeir|segund|terceir|quart|quint|sext|setim|oitav)[oa]\b/) || t.match(/\b(?:item|opcao|numero|n)\s*(\d{1,4})\b/) || t.match(/^(?:e )?(?:a |o )?(\d{1,4})[oaº°]?\s*\??$/);
  if (grupos.length > 1 && (m || /\b(?:a|o)\s+ultim[oa]\b/.test(t))) {
    const candidatos = grupos.filter((g) => norm(g.titulo).split(/\W+/).some((w) => w.length > 3 && t.split(/\W+/).includes(w)));
    if (candidatos.length !== 1) return { tipo: 'ordinal', texto: null, motivo: 'Há várias listas. De qual delas você está falando?' };
    itens = candidatos[0].itens;
  }
  if (m && itens.length) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : ORDINAIS[m[1]];
    if (n && itens[n - 1]) return { tipo: 'ordinal', n, texto: itens[n - 1] };
    if (n) return { tipo: 'ordinal', n, texto: null, motivo: `a última lista tinha só ${itens.length} item(ns)` };
  }
  if (/\b(?:a|o)\s+ultim[oa]\b/.test(t) && itens.length) return { tipo: 'ordinal', n: itens.length, texto: itens[itens.length - 1] };
  if (destaque && /\b(?:essa|esse|isso|ela|ele|dela|dele|nessa|nesse|disso)\b/.test(t)) return { tipo: 'destaque', texto: destaque };
  return null;
}

const HORA = 3600000, DIA = 24 * HORA;
// R25: a análise vigente guarda os dados que a sustentaram INTEIROS (antes 2500 caracteres e 1800 na
// leitura: o "por quê?" seguinte perdia justamente os itens do fim). Teto só contra abuso.
const LIMITE_ANALISE = 24000;
/** Análise guardada acima do limite perde o fim, mas com aviso explícito (o "por quê?" lê isto). */
const guardavel = (resumo) => { const t = String(resumo || ''); return t.length <= LIMITE_ANALISE ? t : t.slice(0, LIMITE_ANALISE - 120) + `\n[análise guardada cortada: ${t.length - LIMITE_ANALISE + 120} caracteres do fim não couberam; para o detalhe, peça a consulta de novo]`; };
const FUSO = -3 * HORA; // America/Sao_Paulo (sem horário de verão desde 2019)
/** Dia do calendário em São Paulo — nunca desloca com UTC. */
const diaSP = (em) => new Date(em + FUSO).toISOString().slice(0, 10);
const inicioDiaSP = (em) => { const d = new Date(em + FUSO); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - FUSO; };
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tokensDe = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((p) => p.length > 2 && !['com', 'para', 'dos', 'das', 'que', 'uma', 'the', 'sobre', 'aquilo', 'aquela', 'aquele', 'isso', 'conversamos', 'falamos', 'combinamos'].includes(p));
const diaDe = (em) => require('./hora-sp').dia(em); // R25: dia de São Paulo (antes UTC)

/** Expressões de data na pergunta → janela de tempo no calendário de São Paulo. */
function janelaDeDatas(texto, agora) {
  const t = norm(texto), em = Number(agora) || Date.now();
  if (/\bhoje\b/.test(t)) return [inicioDiaSP(em), em];
  if (/\bontem\b/.test(t)) return [inicioDiaSP(em) - DIA, inicioDiaSP(em)];
  if (/semana passada/.test(t)) return [inicioDiaSP(em) - 7 * DIA, inicioDiaSP(em) - DIA];
  if (/mes passado|ultimo mes/.test(t)) return [inicioDiaSP(em) - 30 * DIA, inicioDiaSP(em) - 7 * DIA];
  const dm = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (dm) {
    const hj = new Date(em + FUSO);
    const ano = dm[3] ? (Number(dm[3]) < 100 ? 2000 + Number(dm[3]) : Number(dm[3])) : hj.getUTCFullYear();
    const ini = Date.UTC(ano, Number(dm[2]) - 1, Number(dm[1])) - FUSO;
    if (Number.isFinite(ini)) return [ini, ini + DIA];
  }
  return null;
}

function criarConversaAvisos({ armazenamento = null, agora = Date.now, janela = 40, ttl = 7 * DIA, ttlLongo = 30 * DIA, limiteConversas = 4, resumoApos = 40, idadeResumo = 2 * DIA, historico = null, preferencias = null } = {}) {
  const conversas = new Map(); // canalHash -> { turnos: [{em,quem,texto}], longo: [{em,chaves,linhas}] }
  const hash = (v) => require('node:crypto').createHash('sha256').update(String(v)).digest('hex');
  const idValido = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
  const turnoValido = (t, em) => t && Number.isFinite(t.em) && t.em <= em && t.em > em - ttl
    && (t.quem === 'dono' || t.quem === 'ponte') && typeof t.texto === 'string' && t.texto.trim() && !SEGREDO.test(t.texto);
  const resumoValido = (r, em) => r && Number.isFinite(r.em) && r.em <= em && r.em > em - ttlLongo && Array.isArray(r.chaves);
  const diaDe = diaSP;
  /** O que foi esquecido/corrigido NÃO volta — nem pelo histórico original em disco. */
  const bloqueado = (c, texto) => (c.esquecidos || []).some((p) => norm(texto).includes(norm(p)));
  const aplicarCorrecoes = (c, texto) => (c.correcoes || []).reduce((s, [v, nv]) => s.split(v).join(nv), String(texto || ''));

  /** Resumo progressivo: turnos antigos (por idade ou excesso) viram UMA entrada condensada por
   *  dia (palavras-chave + linhas curtas) — sem IA, determinístico, e o rolante não cresce sem fim. */
  function condensar(id) {
    const c = conversas.get(id);
    if (!c) return;
    const em = agora();
    const porIdade = c.turnos.filter((t) => t.em < em - idadeResumo).length;
    const excesso = Math.max(0, c.turnos.length - resumoApos);
    const n = Math.max(0, Math.min(c.turnos.length - 1, Math.max(porIdade, excesso)));
    if (!n) return;
    const antigos = c.turnos.slice(0, n);
    c.turnos = c.turnos.slice(n);
    const porDia = new Map();
    for (const t of antigos) {
      const d = diaDe(t.em);
      const e = porDia.get(d) || { em: t.em, chaves: new Set(), linhas: [] };
      for (const k of tokensDe(t.texto)) e.chaves.add(k);
      e.linhas.push((t.quem === 'dono' ? 'dono: ' : 'ponte: ') + t.texto.slice(0, 90));
      porDia.set(d, e);
    }
    const longo = [...porDia.values()].map((e) => ({ em: e.em, chaves: [...e.chaves].slice(0, 30), linhas: e.linhas.slice(0, 10) }));
    c.longo = [...(c.longo || []), ...longo].slice(-24);
    for (const r of c.longo) r.linhas = r.linhas.filter((l) => !SEGREDO.test(l));
  }

  function podar() {
    const em = agora();
    for (const [id, c] of conversas) {
      c.turnos = (c.turnos || []).filter((t) => turnoValido(t, em));
      c.longo = (c.longo || []).filter((r) => resumoValido(r, em));
      // R17: a conversa só some quando também não guarda esquecidos/correções (senão o
      // "esquecer" se perderia e o conteúdo voltaria pelo histórico).
      if (!c.turnos.length && !c.longo.length && !(c.esquecidos || []).length && !(c.correcoes || []).length && !c.analise && !(c.falhas || []).length) conversas.delete(id);
      else condensar(id);
    }
    while (conversas.size > limiteConversas) conversas.delete(conversas.keys().next().value);
    while (conversas.size && Buffer.byteLength(JSON.stringify([...conversas])) > 60000) {
      const id = conversas.keys().next().value;
      const c = conversas.get(id);
      if (c.turnos.length > 2) c.turnos = c.turnos.slice(2);
      else if (c.longo.length) c.longo = c.longo.slice(1);
      else conversas.delete(id);
    }
  }

  function persistir() {
    podar();
    try {
      if (conversas.size) armazenamento?.gravar({ versao: 2, conversas: [...conversas] });
      else armazenamento?.limpar();
    } catch { /* memória volátil segue */ }
  }

  try {
    const salvo = armazenamento?.ler();
    const regs = salvo?.versao === 2 && Array.isArray(salvo.conversas) ? salvo.conversas
      : salvo?.versao === 1 && Array.isArray(salvo.conversas) // v1: lista de turnos soltos migra
        ? salvo.conversas.map(([id, ts]) => [id, { turnos: ts, longo: [] }]) : [];
    for (const par of regs.slice(-limiteConversas)) {
      if (!Array.isArray(par) || !idValido(par[0]) || !par[1] || typeof par[1] !== 'object') continue;
      const turnos = (Array.isArray(par[1].turnos) ? par[1].turnos : Array.isArray(par[1]) ? par[1] : [])
        .filter((t) => turnoValido(t, agora())).map((t) => ({ em: t.em, quem: t.quem, texto: String(t.texto).slice(0, t.quem === 'ponte' ? MAX_RESPOSTA : MAX_TURNO) }));
      const longo = (Array.isArray(par[1].longo) ? par[1].longo : []).filter((r) => resumoValido(r, agora()));
      const esquecidos = (Array.isArray(par[1].esquecidos) ? par[1].esquecidos : []).slice(-50);
      const correcoes = (Array.isArray(par[1].correcoes) ? par[1].correcoes : []).slice(-50);
      const analise = par[1].analise && typeof par[1].analise === 'object' ? par[1].analise : null;
      const falhas = (Array.isArray(par[1].falhas) ? par[1].falhas : []).filter((f) => f && Number.isFinite(f.em) && typeof f.texto === 'string').slice(-5);
      if (turnos.length || longo.length || esquecidos.length || correcoes.length || analise || falhas.length) conversas.set(par[0], { turnos, longo, esquecidos, correcoes, analise, falhas });
    }
    podar();
  } catch { /* conteúdo inválido nunca entra no prompt */ }

  function para(canal) {
    const canalId = typeof canal === 'string' && canal ? hash(canal) : null;
    const meu = () => (canalId ? (conversas.get(canalId) || { turnos: [], longo: [], esquecidos: [], correcoes: [], analise: null }) : { turnos: [], longo: [], esquecidos: [], correcoes: [], analise: null });
    return Object.freeze({
      registrar(quem, texto) {
        if (!canalId || !['dono', 'ponte'].includes(quem)) return;
        const t = redigir(texto, quem === 'ponte' ? MAX_RESPOSTA : MAX_TURNO);
        if (!t) return;
        const c = meu();
        if (bloqueado(c, t)) return; // informação esquecida não volta
        conversas.set(canalId, { ...c, turnos: [...(c.turnos || []), { em: agora(), quem, texto: aplicarCorrecoes(c, t) }].slice(-janela), longo: c.longo || [], esquecidos: c.esquecidos || [], correcoes: c.correcoes || [] });
        persistir();
      },
      /** Prompt curto: últimos turnos (compactos) + o que já foi condensado do longo prazo. */
      resumo(ultimos = 6) {
        const c = meu();
        const recentes = (c.turnos || []).slice(-ultimos).map((t) => (t.quem === 'dono' ? 'dono: ' : 'ponte: ') + t.texto.slice(0, 160));
        const longos = (c.longo || []).slice(-4).map((r) => '• ' + diaDe(r.em) + ': ' + r.chaves.join(', '));
        return [...longos, ...recentes].join('\n');
      },
      /** Recupera por assunto/palavra-chave e, se a pergunta trouxer data, recorta o período.
       *  O que foi esquecido/corrigido não reaparece — nem vindo do histórico em disco. */
      sobre(termo) {
        const alvo = tokensDe(termo);
        if (!alvo.length) return [];
        const janela2 = janelaDeDatas(termo, agora());
        const c = meu();
        const achados = [];
        for (const t of c.turnos || []) {
          if (janela2 && (t.em < janela2[0] || t.em > janela2[1])) continue;
          if (bloqueado(c, t.texto)) continue;
          if (alvo.some((p) => norm(t.texto).includes(p))) achados.push({ fonte: 'conversa', em: t.em, quem: t.quem, texto: aplicarCorrecoes(c, t.texto).slice(0, 400) });
        }
        for (const r of c.longo || []) {
          if (janela2 && (r.em < janela2[0] || r.em > janela2[1])) continue;
          const linhas = (r.linhas || []).filter((l) => !bloqueado(c, l));
          if (alvo.some((p) => (r.chaves || []).includes(p) || linhas.some((l) => norm(l).includes(p)))) {
            achados.push({ fonte: 'resumo', em: r.em, quem: 'dono', texto: aplicarCorrecoes(c, linhas[0] || (r.chaves || []).join(', ')).slice(0, 400) });
          }
        }
        if (achados.length) return achados.slice(-6);
        if (typeof historico === 'function') {
          try {
            return (historico(alvo, janela2) || [])
              .filter((x) => !bloqueado(c, x.texto) && (!janela2 || ((x.em || 0) >= janela2[0] && (x.em || 0) <= janela2[1])))
              .slice(0, 6).map((x) => ({ fonte: 'historico', em: x.em || 0, quem: x.quem || 'dono', texto: aplicarCorrecoes(c, x.texto).slice(0, 400) }));
          } catch { /* histórico indisponível não derruba a busca */ }
        }
        return [];
      },
      /** O dono manda esquecer: remove do rolante E registra para nunca mais voltar (nem pelo disco). */
      esquecer(termo) {
        const alvo = tokensDe(termo);
        if (!canalId || !alvo.length) return 0;
        const c = meu();
        let n = 0;
        const turnos = (c.turnos || []).filter((t) => { const some = alvo.some((p) => norm(t.texto).includes(p)); if (some) n++; return !some; });
        const longo = (c.longo || []).map((r) => {
          const linhas = r.linhas.filter((l) => { const some = alvo.some((p) => norm(l).includes(p)); if (some) n++; return !some; });
          const chaves = r.chaves.filter((k) => !alvo.includes(k));
          return { ...r, linhas, chaves };
        }).filter((r) => r.linhas.length || r.chaves.length);
        // R20: a análise salva também esquece — senão o "esquece isso" voltava na próxima pergunta
        let analise = c.analise || null;
        if (analise && alvo.some((p) => norm([analise.resumo, analise.resposta, ...(analise.seguimentos || []).map((x) => x.p + ' ' + x.r)].join(' ')).includes(p))) { analise = null; n++; }
        const falhas = (c.falhas || []).filter((f) => { const some = alvo.some((p) => norm(f.texto).includes(p)); if (some) n++; return !some; });
        conversas.set(canalId, { ...c, turnos, longo, analise, falhas, esquecidos: [...(c.esquecidos || []), String(termo).trim().slice(0, 80)].slice(-50), correcoes: c.correcoes || [] });
        persistir();
        return n;
      },
      /** O dono corrige: troca o texto e atualiza as palavras-chave dos resumos. */
      corrigir(velho, novo) {
        const v = String(velho || '').trim(), nv = String(novo || '').trim().slice(0, 400);
        if (!canalId || !v || !nv || SENSIVEL.test(nv)) return 0;
        const c = meu();
        let n = 0;
        const trocar = (s) => { if (norm(s).includes(norm(v))) { n++; return s.split(v).join(nv); } return s; };
        const longo = (c.longo || []).map((r) => {
          const linhas = r.linhas.map(trocar);
          const chaves = [...new Set(linhas.flatMap((l) => tokensDe(l)))].slice(0, 30); // índices atualizados
          return { ...r, linhas, chaves };
        });
        const a = c.analise;
        conversas.set(canalId, {
          ...c,
          turnos: (c.turnos || []).map((t) => ({ ...t, texto: trocar(t.texto) })),
          longo,
          analise: a ? { ...a, resumo: trocar(a.resumo), resposta: trocar(a.resposta), seguimentos: (a.seguimentos || []).map((x) => ({ ...x, p: trocar(x.p), r: trocar(x.r) })) } : null,
          esquecidos: c.esquecidos || [],
          correcoes: [...(c.correcoes || []), [v, nv]].slice(-50),
        });
        persistir();
        return n;
      },
      limpar() { if (canalId) conversas.delete(canalId); persistir(); },
      /** R28: resposta que NÃO chegou ao dono fica separada — não vira "o que eu disse" na continuidade. */
      registrarFalhaEntrega(texto, motivo = '') {
        if (!canalId) return;
        const t = redigir(texto); if (!t) return;
        const c = meu();
        if (bloqueado(c, t)) return;
        conversas.set(canalId, { ...c, turnos: c.turnos || [], longo: c.longo || [], esquecidos: c.esquecidos || [], correcoes: c.correcoes || [],
          falhas: [...(c.falhas || []), { em: agora(), texto: t.slice(0, 400), motivo: String(motivo || '').slice(0, 120) }].slice(-5) });
        persistir();
      },
      /** R28: a referência do pedido ("a segunda", "essa") resolvida contra a última resposta entregue. */
      referencia(pedido) {
        const c = meu(), a = c.analise;
        const ultima = [...(c.turnos || [])].reverse().find((x) => x.quem === 'ponte');
        // vale a resposta MAIS RECENTE entregue: a análise (com seguimentos) ou um turno posterior a ela
        const daAnalise = a && agora() - (a.em || 0) < 7 * DIA && (!ultima || ultima.em <= a.em) ? a : null;
        return resolverReferencia(pedido, daAnalise || referentes(ultima ? ultima.texto : ''));
      },
      /** T-0252/R19: análise persistente do canal — dados, conclusões e a RESPOSTA efetivamente
       *  enviada; sobrevive a reinício/publicação e sustenta "por quê?", "isso", "o primeiro". */
      guardarAnalise(resumo, resposta, conclusoes = [], plano = null) {
        // R20: chamar SÓ depois da entrega confirmada (o agente garante); resposta redigida como os turnos
        if (!canalId) return;
        const c = meu();
        const r = redigir(resposta, MAX_RESPOSTA);
        if (!r) return;
        conversas.set(canalId, { ...c, analise: { em: agora(), resumo: guardavel(resumo), resposta: r, ...referentes(r), conclusoes: (conclusoes || []).slice(0, 8).map((x) => String(x).slice(0, 200)), seguimentos: [],
          // R25b: o plano que gerou esta análise (fontes, período) — a pergunta complementar herda dele
          plano: plano && plano.tipo ? { tipo: plano.tipo, fontes: (plano.fontes || []).map(String).slice(0, 12), periodo: plano.periodo || null, filtros: plano.filtros && typeof plano.filtros === 'object' ? plano.filtros : {}, proximaPagina: plano.proximaPagina || null, via: plano.via || null } : null } });
        persistir();
      },
      /** R20: pergunta complementar respondida ("por quê?") entra na MESMA análise — a cadeia não se perde. */
      complementarAnalise(pergunta, resposta) {
        if (!canalId) return;
        const c = meu(); if (!c.analise) return;
        const p = redigir(pergunta), r = redigir(resposta, MAX_RESPOSTA); if (!p || !r) return;
        // a resposta do seguimento vira o novo destaque ("qual a mais urgente?" → "por que essa?");
        // a lista só muda se o seguimento trouxe uma lista nova
        const ref = referentes(r);
        conversas.set(canalId, { ...c, analise: { ...c.analise, em: agora(), ...(ref.itens.length ? { itens: ref.itens, grupos: ref.grupos } : {}), destaque: ref.destaque || c.analise.destaque || null, seguimentos: [...(c.analise.seguimentos || []), { em: agora(), p: p.slice(0, 1000), r: r.slice(0, 6000) }].slice(-6) } });
        persistir();
      },
      /** R20: contexto ÚNICO de continuidade para qualquer caminho (analítico, explicativo ou normal):
       *  análise vigente + seguimentos + últimos turnos, com a última resposta da ponte inteira. */
      continuidade(ultimos = 8, { semDados = false } = {}) {
        const c = meu(), partes = [];
        const a = c.analise && agora() - (c.analise.em || 0) < 7 * DIA ? c.analise : null;
        if (a) {
          // R25b: numa consulta NOVA (outro período, outro assunto, releitura) os dados brutos da
          // análise anterior ficam de fora — só a resposta dada — para a IA não misturar o dado velho
          // ("hoje") com o novo ("amanhã"). O "por quê?" continua recebendo tudo.
          const quando = require('./hora-sp').legivel(a.em);
          partes.push(semDados ? `RESPOSTA ANTERIOR (${quando}; dados antigos, já substituídos pelas fontes abaixo): ${a.resposta}` : `ANÁLISE VIGENTE (dados lidos em ${quando}):\n${a.resumo}\nRESPOSTA DADA: ${a.resposta}`);
          for (const s of a.seguimentos || []) partes.push(`dono perguntou: ${s.p}\nponte respondeu: ${s.r}`);
        }
        const ts = (c.turnos || []).slice(-ultimos);
        const ultimaPonte = ts.map((t) => t.quem).lastIndexOf('ponte');
        const linhas = ts.map((t, i) => (t.quem === 'dono' ? 'dono: ' : 'ponte: ') + (i === ultimaPonte ? t.texto : t.texto.slice(0, 300)));
        if (linhas.length) partes.push('CONVERSA RECENTE:\n' + linhas.join('\n'));
        const longos = (c.longo || []).slice(-4).map((r) => '• ' + diaDe(r.em) + ': ' + r.chaves.join(', '));
        if (longos.length) partes.push('ASSUNTOS DE DIAS ANTERIORES:\n' + longos.join('\n'));
        const falhas = (c.falhas || []).filter((f) => agora() - f.em < DIA);
        if (falhas.length) partes.push('RESPOSTAS QUE NÃO CHEGARAM AO DONO (ele NÃO viu; não diga "como eu disse"):\n' + falhas.map((f) => '• ' + f.texto.slice(0, 200)).join('\n'));
        return partes.join('\n\n');
      },
      /** Última resposta efetivamente entregue pela ponte (para "por quê?", "isso", "a primeira"). */
      ultimaResposta() {
        const t = [...(meu().turnos || [])].reverse().find((x) => x.quem === 'ponte');
        return t ? t.texto : null;
      },
      lerAnalise() {
        const a = meu().analise;
        return a && agora() - (a.em || 0) < 7 * DIA ? a : null;
      },
      metadados() {
        const c = meu();
        return { turnos: (c.turnos || []).length, longo: (c.longo || []).length, desde: (c.turnos[0] || c.longo[0] || {}).em || 0, atualizadoEm: (c.turnos.at(-1) || {}).em || 0 };
      },
    });
  }

  return {
    para, persistir, podar,
    resumoGeral() {
      const turnos = [...conversas.values()].reduce((s, c) => s + (c.turnos || []).length + (c.longo || []).length, 0);
      const atualizadoEm = Math.max(0, ...[...conversas.values()].map((c) => (c.turnos.at(-1) || {}).em || 0));
      return { conversas: conversas.size, turnos, atualizadoEm };
    },
    limparTudo() { conversas.clear(); persistir(); },
  };
}

/** Busca nos registros mensais de mensagens (historico/AAAA-MM.jsonl): contexto para "o que eu te
 *  falei sobre X". Filtro sensível também na leitura — nada delicado volta para o prompt. */
function buscaHistorico(base, limiteArquivos = 3, limiteLinhas = 4000) {
  const fs = require('node:fs'), path = require('node:path');
  return (alvos, janela = null) => {
    const pasta = path.join(base, 'historico');
    let arquivos = [];
    try { arquivos = fs.readdirSync(pasta).filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort().reverse().slice(0, limiteArquivos); } catch { return []; }
    const achados = [];
    for (const f of arquivos) {
      let linhas = [];
      try { linhas = fs.readFileSync(path.join(pasta, f), 'utf8').trim().split('\n').slice(-limiteLinhas); } catch { continue; }
      for (const l of linhas.reverse()) {
        if (!l.trim()) continue;
        let m; try { m = JSON.parse(l); } catch { continue; }
        if (janela && ((m.t || 0) < janela[0] || (m.t || 0) > janela[1])) continue; // filtro temporal também no disco
        const texto = redigir(m.x);
        if (!texto) continue;
        if (alvos.some((p) => norm(texto).includes(p))) achados.push({ em: m.t || 0, quem: String(m.de || '').slice(0, 24), texto });
        if (achados.length >= 6) return achados;
      }
    }
    return achados;
  };
}

module.exports = { criarConversaAvisos, buscaHistorico, redigir, referentes, resolverReferencia };
