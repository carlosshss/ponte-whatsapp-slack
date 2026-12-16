'use strict';
// T-0232/R3 — Memória e continuidade da conversa do balcão (número de avisos).
// Rolante de turnos cifrado (PONTE_SENHA, via armazenamento injetado), janela de 40 turnos por
// conversa, TTL de 7 dias, máx. 4 conversas abertas — tudo configurável. Serve ao prompt para o
// balcão lembrar do que foi falado ("o que eu te falei da fatura"); a busca por assunto olha o
// rolante e, na falta, o histórico em disco. Nunca guarda texto sensível (filtro conservador do
// contexto-direto) e NUNCA representa autorização.
const { SENSIVEL } = require('./contexto-direto');

const HORA = 3600000, DIA = 24 * HORA;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tokensDe = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((p) => p.length > 2 && !['com', 'para', 'dos', 'das', 'que', 'uma', 'the'].includes(p));

function criarConversaAvisos({ armazenamento = null, agora = Date.now, janela = 40, ttl = 7 * DIA, limiteConversas = 4, historico = null } = {}) {
  const conversas = new Map(); // canalHash -> [{ em, quem, texto }]
  const hash = (v) => require('node:crypto').createHash('sha256').update(String(v)).digest('hex');
  const idValido = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
  const turnoValido = (t, em) => t && Number.isFinite(t.em) && t.em <= em && t.em > em - ttl
    && (t.quem === 'dono' || t.quem === 'ponte') && typeof t.texto === 'string' && t.texto.trim() && !SENSIVEL.test(t.texto);

  function podar() {
    const em = agora();
    for (const [id, turnos] of conversas) {
      const ok = turnos.filter((t) => turnoValido(t, em)).slice(-janela);
      if (ok.length) conversas.set(id, ok); else conversas.delete(id);
    }
    while (conversas.size > limiteConversas) conversas.delete(conversas.keys().next().value);
    // teto em bytes para o arquivo cifrado nunca estourar a leitura; nunca truncar JSON
    while (conversas.size && Buffer.byteLength(JSON.stringify([...conversas])) > 60000) {
      const id = conversas.keys().next().value;
      const resto = conversas.get(id).slice(1);
      if (resto.length) conversas.set(id, resto); else conversas.delete(id);
    }
  }

  function persistir() {
    podar();
    try {
      if (conversas.size) armazenamento?.gravar({ versao: 1, conversas: [...conversas] });
      else armazenamento?.limpar();
    } catch { /* memória volátil segue funcionando */ }
  }

  try {
    const salvo = armazenamento?.ler();
    const registros = salvo?.versao === 1 && Array.isArray(salvo.conversas) ? salvo.conversas : [];
    for (const par of registros.slice(-limiteConversas)) {
      if (!Array.isArray(par) || !idValido(par[0]) || !Array.isArray(par[1])) continue;
      const turnos = par[1].filter((t) => turnoValido(t, agora())).slice(-janela);
      if (turnos.length) conversas.set(par[0], turnos.map((t) => ({ em: t.em, quem: t.quem, texto: String(t.texto).slice(0, 1200) })));
    }
    podar();
  } catch { /* conteúdo inválido nunca entra no prompt */ }

  function para(canal) {
    const canalId = typeof canal === 'string' && canal ? hash(canal) : null;
    const meu = () => (canalId ? (conversas.get(canalId) || []) : []);
    return Object.freeze({
      registrar(quem, texto) {
        if (!canalId || !['dono', 'ponte'].includes(quem)) return;
        const t = String(texto || '').trim();
        if (!t || t.length > 1200 || SENSIVEL.test(t)) return; // texto sensível nunca entra
        conversas.set(canalId, [...meu(), { em: agora(), quem, texto: t }].slice(-janela));
        persistir();
      },
      resumo(ultimos = 12) {
        const turnos = meu().slice(-ultimos);
        return turnos.length ? turnos.map((t) => (t.quem === 'dono' ? 'dono: ' : 'ponte: ') + t.texto.slice(0, 300)).join('\n') : '';
      },
      /** Busca por assunto ("aquela fatura", "o que combinamos do corte"): rolante primeiro, histórico depois. */
      sobre(termo) {
        const alvo = tokensDe(termo);
        if (!alvo.length) return [];
        const meuAchado = meu().map((t, i) => ({ t, i })).filter(({ t }) => alvo.some((p) => norm(t.texto).includes(p)));
        if (meuAchado.length) return meuAchado.slice(-6).map(({ t }) => ({ fonte: 'conversa', em: t.em, quem: t.quem, texto: t.texto.slice(0, 400) }));
        if (typeof historico === 'function') {
          try {
            const achados = historico(alvo) || [];
            return achados.slice(0, 6).map((x) => ({ fonte: 'historico', em: x.em || 0, quem: x.quem || 'dono', texto: String(x.texto || '').slice(0, 400) }));
          } catch { /* histórico indisponível não derruba a busca */ }
        }
        return [];
      },
      limpar() { if (canalId) conversas.delete(canalId); persistir(); },
      metadados() { return { turnos: meu().length, desde: meu()[0]?.em || 0, atualizadoEm: meu().at(-1)?.em || 0 }; },
    });
  }

  return {
    para, persistir, podar,
    /** Metadados agregados para o painel (nunca conteúdo — regra do painel). */
    resumoGeral() {
      const turnos = [...conversas.values()].reduce((s, t) => s + t.length, 0);
      const atualizadoEm = Math.max(0, ...[...conversas.values()].map((t) => t.at(-1)?.em || 0));
      return { conversas: conversas.size, turnos, atualizadoEm };
    },
    /** Limpa a continuidade de TODAS as conversas (só a conversa; registros e lembretes continuam). */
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
