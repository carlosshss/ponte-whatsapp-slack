'use strict';
// T-0242/R11 — Memória inteligente do balcão: camadas recente × longo prazo, resumo progressivo,
// recuperação por assunto/palavra-chave/data, e controle do dono (consultar, corrigir, esquecer).
// Rolante cifrado (armazenamento injetado), filtro sensível na entrada e na saída, isolamento por
// canal. Limites configuráveis (janela de turnos, TTL, conversas, tamanho do resumo).
const { SENSIVEL } = require('./contexto-direto');

const HORA = 3600000, DIA = 24 * HORA;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tokensDe = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((p) => p.length > 2 && !['com', 'para', 'dos', 'das', 'que', 'uma', 'the', 'sobre', 'aquilo', 'aquela', 'aquele', 'isso', 'conversamos', 'falamos', 'combinamos'].includes(p));
const diaDe = (em) => new Date(em).toISOString().slice(0, 10);

/** Expressões de data na pergunta → janela de tempo (para recuperar "ontem", "semana passada"...). */
function janelaDeDatas(texto, agora) {
  const t = norm(texto), hj = new Date(agora);
  const inicioDoDia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (/\bhoje\b/.test(t)) return [inicioDoDia(hj), agora];
  if (/\bontem\b/.test(t)) return [inicioDoDia(hj) - DIA, inicioDoDia(hj)];
  if (/semana passada/.test(t)) return [inicioDoDia(hj) - 7 * DIA, inicioDoDia(hj) - DIA];
  if (/mes passado|ultimo mes/.test(t)) return [inicioDoDia(hj) - 30 * DIA, inicioDoDia(hj) - 7 * DIA];
  const dm = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (dm) {
    const ano = dm[3] ? (Number(dm[3]) < 100 ? 2000 + Number(dm[3]) : Number(dm[3])) : hj.getFullYear();
    const d = new Date(ano, Number(dm[2]) - 1, Number(dm[1]));
    if (d.getTime() === d.getTime()) return [d.getTime(), d.getTime() + DIA];
  }
  return null;
}

function criarConversaAvisos({ armazenamento = null, agora = Date.now, janela = 40, ttl = 7 * DIA, limiteConversas = 4, resumoApos = 40, idadeResumo = 2 * DIA, historico = null, preferencias = null } = {}) {
  const conversas = new Map(); // canalHash -> { turnos: [{em,quem,texto}], longo: [{em,chaves,linhas}] }
  const hash = (v) => require('node:crypto').createHash('sha256').update(String(v)).digest('hex');
  const idValido = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
  const turnoValido = (t, em) => t && Number.isFinite(t.em) && t.em <= em && t.em > em - ttl
    && (t.quem === 'dono' || t.quem === 'ponte') && typeof t.texto === 'string' && t.texto.trim() && !SENSIVEL.test(t.texto);
  const resumoValido = (r, em) => r && Number.isFinite(r.em) && r.em <= em && r.em > em - ttl && Array.isArray(r.chaves);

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
    const longo = [...porDia.values()].map((e) => ({ em: e.em, chaves: [...e.chaves].slice(0, 12), linhas: e.linhas.slice(0, 6) }));
    c.longo = [...(c.longo || []), ...longo].slice(-24);
    for (const r of c.longo) r.linhas = r.linhas.filter((l) => !SENSIVEL.test(l));
  }

  function podar() {
    const em = agora();
    for (const [id, c] of conversas) {
      c.turnos = (c.turnos || []).filter((t) => turnoValido(t, em));
      c.longo = (c.longo || []).filter((r) => resumoValido(r, em));
      if (!c.turnos.length && !c.longo.length) conversas.delete(id); else condensar(id);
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
        .filter((t) => turnoValido(t, agora())).map((t) => ({ em: t.em, quem: t.quem, texto: String(t.texto).slice(0, 1200) }));
      const longo = (Array.isArray(par[1].longo) ? par[1].longo : []).filter((r) => resumoValido(r, agora()));
      if (turnos.length || longo.length) conversas.set(par[0], { turnos, longo });
    }
    podar();
  } catch { /* conteúdo inválido nunca entra no prompt */ }

  function para(canal) {
    const canalId = typeof canal === 'string' && canal ? hash(canal) : null;
    const meu = () => (canalId ? (conversas.get(canalId) || { turnos: [], longo: [] }) : { turnos: [], longo: [] });
    return Object.freeze({
      registrar(quem, texto) {
        if (!canalId || !['dono', 'ponte'].includes(quem)) return;
        const t = String(texto || '').trim();
        if (!t || t.length > 1200 || SENSIVEL.test(t)) return;
        const c = meu();
        conversas.set(canalId, { turnos: [...(c.turnos || []), { em: agora(), quem, texto: t }].slice(-janela), longo: c.longo || [] });
        persistir();
      },
      /** Prompt curto: últimos turnos (compactos) + o que já foi condensado do longo prazo. */
      resumo(ultimos = 6) {
        const c = meu();
        const recentes = (c.turnos || []).slice(-ultimos).map((t) => (t.quem === 'dono' ? 'dono: ' : 'ponte: ') + t.texto.slice(0, 160));
        const longos = (c.longo || []).slice(-4).map((r) => '• ' + diaDe(r.em) + ': ' + r.chaves.join(', '));
        return [...longos, ...recentes].join('\n');
      },
      /** Recupera por assunto/palavra-chave e, se a pergunta trouxer data, recorta o período. */
      sobre(termo) {
        const alvo = tokensDe(termo);
        if (!alvo.length) return [];
        const janela2 = janelaDeDatas(termo, agora());
        const c = meu();
        const achados = [];
        for (const t of c.turnos || []) {
          if (janela2 && (t.em < janela2[0] || t.em > janela2[1])) continue;
          if (alvo.some((p) => norm(t.texto).includes(p))) achados.push({ fonte: 'conversa', em: t.em, quem: t.quem, texto: t.texto.slice(0, 400) });
        }
        for (const r of c.longo || []) {
          if (janela2 && (r.em < janela2[0] || r.em > janela2[1])) continue;
          if (alvo.some((p) => r.chaves.includes(p) || r.linhas.some((l) => norm(l).includes(p)))) {
            achados.push({ fonte: 'resumo', em: r.em, quem: 'dono', texto: (r.linhas[0] || r.chaves.join(', ')).slice(0, 400) });
          }
        }
        if (achados.length) return achados.slice(-6);
        if (typeof historico === 'function') {
          try {
            return (historico(alvo) || []).slice(0, 6).map((x) => ({ fonte: 'historico', em: x.em || 0, quem: x.quem || 'dono', texto: String(x.texto || '').slice(0, 400) }));
          } catch { /* histórico indisponível não derruba a busca */ }
        }
        return [];
      },
      /** O dono manda esquecer: remove o que casar com o termo (recente e longo prazo). */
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
        conversas.set(canalId, { turnos, longo });
        persistir();
        return n;
      },
      /** O dono corrige: substitui o texto antigo pelo novo onde aparecer. */
      corrigir(velho, novo) {
        const v = String(velho || '').trim(), nv = String(novo || '').trim().slice(0, 400);
        if (!canalId || !v || !nv || SENSIVEL.test(nv)) return 0;
        const c = meu();
        let n = 0;
        const trocar = (s) => { if (norm(s).includes(norm(v))) { n++; return s.split(v).join(nv); } return s; };
        conversas.set(canalId, {
          turnos: (c.turnos || []).map((t) => ({ ...t, texto: trocar(t.texto) })),
          longo: (c.longo || []).map((r) => ({ ...r, linhas: r.linhas.map(trocar) })),
        });
        persistir();
        return n;
      },
      limpar() { if (canalId) conversas.delete(canalId); persistir(); },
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
  return (alvos) => {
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
        const texto = String(m.x || '');
        if (!texto || texto.length > 1200 || SENSIVEL.test(texto)) continue;
        if (alvos.some((p) => norm(texto).includes(p))) achados.push({ em: m.t || 0, quem: String(m.de || '').slice(0, 24), texto });
        if (achados.length >= 6) return achados;
      }
    }
    return achados;
  };
}

module.exports = { criarConversaAvisos, buscaHistorico };
