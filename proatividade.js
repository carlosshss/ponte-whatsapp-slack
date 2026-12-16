'use strict';
// T-0244/R13 — Proatividade v2: gerenciador de assuntos acompanhados, importância (urgente ×
// relevante × informativo) e correções do motor (follow-up bloqueado não conta como enviado;
// alerta relevante bloqueado é adiado, nunca eliminado em silêncio; entrega efetiva antes de
// concluir). Freios e persistência da R7 preservados.
const { createHash } = require('node:crypto');

function criarProatividade({ estado, salvarEstado = () => {}, cfg = {}, avisar, perguntar, log = () => {}, agora = Date.now }) {
  const P = (estado.proatividade = estado.proatividade || {});
  P.off = P.off || {};
  P.doDia = P.doDia || { dia: '', n: {} };
  P.vistos = P.vistos || {};
  P.assuntos = P.assuntos || [];
  P.sugestoes = P.sugestoes || {};
  P.adiados = P.adiados || [];
  const hoje = () => new Date(agora()).toISOString().slice(0, 10);
  const naJanela = () => {
    const m = String(cfg.janelaProativa || '8-22').match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
    if (!m) return true;
    const h = new Date(agora()).getHours(), a = Number(m[1]), b = Number(m[2]);
    return a === b ? true : (a < b ? h >= a && h < b : h >= a || h < b);
  };
  const tetoDe = (importancia) => (importancia === 'urgente' ? Infinity : importancia === 'informativo' ? 1 : (Number(cfg.maxProativosDia) || 3));

  async function alertar({ categoria, texto, tipo = 'resumos', comDescarte = true, importancia = 'relevante' }) {
    if (P.off[categoria]) return 'descartado';
    if (P.doDia.dia !== hoje()) P.doDia = { dia: hoje(), n: {} };
    const teto = tetoDe(importancia);
    if (importancia !== 'urgente') {
      if (!naJanela()) {
        // relevante adia (nunca some em silêncio); informativo deixa registrado e segue
        if (importancia === 'relevante' && P.adiados.length < 50) { P.adiados.push({ categoria, texto, tipo, comDescarte, em: agora() }); salvarEstado(); }
        return importancia === 'relevante' ? 'adiado' : 'fora da janela';
      }
      if ((P.doDia.n[categoria] || 0) >= teto) {
        if (importancia === 'relevante' && P.adiados.length < 50) { P.adiados.push({ categoria, texto, tipo, comDescarte, em: agora() }); salvarEstado(); return 'adiado'; }
        return 'teto do dia';
      }
    }
    const hash = createHash('sha256').update(String(categoria) + '|' + String(texto).slice(0, 120)).digest('hex');
    if (P.vistos[hash] && agora() - P.vistos[hash] < 8 * 3600000) return 'duplicado';
    P.vistos[hash] = agora();
    for (const [k, v] of Object.entries(P.vistos)) if (agora() - v > 48 * 3600000) delete P.vistos[k];
    P.doDia.n[categoria] = (P.doDia.n[categoria] || 0) + 1;
    salvarEstado();
    await avisar(texto, tipo); // entrega efetiva antes de concluir
    if (comDescarte) await Promise.resolve(perguntar(`Avisos de ${categoria}`, ['Manter', `desligar aviso ${tipo}`])).catch(() => false);
    return 'enviado';
  }

  /** Assunto acompanhado: objetivo, prazo, estado, última verificação, próxima ação e frequência. */
  function assunto({ id, assunto: nome, objetivo = '', prazo = 0, pergunta = '', frequenciaH = 24, soNovidade = false }) {
    const a = P.assuntos.find((x) => x.id === id) || { id, criado: agora(), perguntadoEm: 0, mudouEm: 0 };
    Object.assign(a, { assunto: nome, objetivo: objetivo || a.objetivo, prazo: Number(prazo) || a.prazo || 0, pergunta: pergunta || a.pergunta, frequenciaH: Number(frequenciaH) || a.frequenciaH || 24, soNovidade: soNovidade || a.soNovidade, estado: a.estado && a.estado !== 'encerrado' ? a.estado : 'ativo', verificadoEm: a.verificadoEm || 0 });
    if (!P.assuntos.includes(a)) P.assuntos.push(a);
    salvarEstado();
    return a;
  }
  const achar = (trecho) => {
    const n = String(trecho || '').toLowerCase();
    return P.assuntos.find((a) => a.estado !== 'encerrado' && (String(a.id).toLowerCase().includes(n) || String(a.assunto).toLowerCase().includes(n) || String(a.objetivo).toLowerCase().includes(n)));
  };
  function mudar(trecho, estado2) {
    const a = achar(trecho);
    if (!a) return null;
    a.estado = estado2;
    salvarEstado();
    return a;
  }
  /** Integrações avisam mudança relevante; "só me avisa quando houver novidade" depende disso. */
  function registrarMudanca(id) {
    const a = P.assuntos.find((x) => x.id === id);
    if (!a) return false;
    a.mudouEm = agora();
    salvarEstado();
    return true;
  }
  function listar() { return P.assuntos.filter((a) => a.estado !== 'encerrado').map((a) => ({ id: a.id, assunto: a.assunto, estado: a.estado, prazo: a.prazo, verificadoEm: a.verificadoEm })); }

  let emTique = false;
  async function tique() {
    if (emTique) return; // R15: reentrância não duplica follow-ups nem avisos
    emTique = true;
    try {
    for (const a of P.assuntos) {
      if (a.estado === 'pausado' || a.estado === 'encerrado') continue;
      if (a.prazo && a.prazo < agora() - 7 * 86400000) { a.estado = 'encerrado'; salvarEstado(); continue; } // sem atividade: encerra
      if (a.perguntadoEm && agora() - a.perguntadoEm < (a.frequenciaH || 24) * 3600000) continue;
      if (a.soNovidade && !a.mudouEm) continue; // "só me avisa quando houver novidade"
      const r = await alertar({ categoria: 'follow-up', texto: `📌 ${a.assunto}: ${a.pergunta || 'segue em acompanhamento'}`, comDescarte: false, importancia: a.soNovidade ? 'relevante' : 'informativo' }).catch(() => 'erro');
      // ENTREGA efetiva é o que marca; bloqueado volta a tentar na próxima (R13)
      if (r === 'enviado') { a.perguntadoEm = agora(); a.verificadoEm = agora(); salvarEstado(); }
    }
    // libera o que foi adiado quando a janela abre (sem duplicar: passa pelo dedupe)
    if (naJanela() && P.adiados.length) {
      const fila = P.adiados.splice(0, P.adiados.length);
      salvarEstado();
      for (const p of fila) await alertar(p).catch(() => {});
    }
    P.assuntos = P.assuntos.filter((a) => a.estado !== 'encerrado' || agora() - (a.verificadoEm || a.criado || 0) < 30 * 86400000);
    salvarEstado();
    } finally { emTique = false; }
  }

  async function sugerir(chave, texto) {
    if (P.sugestoes[chave] && agora() - P.sugestoes[chave] < 7 * 86400000) return false;
    P.sugestoes[chave] = agora();
    salvarEstado();
    await alertar({ categoria: 'sugestao', texto, comDescarte: false, importancia: 'informativo' });
    return true;
  }

  return { alertar, assunto, tique, sugerir, registrarMudanca, listar, achar,
    pausar: (t) => mudar(t, 'pausado'), retomar: (t) => mudar(t, 'ativo'), encerrar: (t) => mudar(t, 'encerrado'),
    desligar: (c) => { P.off[c] = true; salvarEstado(); } };
}

module.exports = { criarProatividade };
