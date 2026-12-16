'use strict';
// T-0232/R7 — Proatividade com freio: alertas, follow-ups e sugestões sem virar spam.
// Freios: janela do dono (cfg.janelaProativa, padrão 8-22), teto diário por categoria
// (cfg.maxProativosDia, padrão 3), dedupe de assunto (8 h) e sempre com opção de descarte
// (a opção de parar vira comando pelo fluxo normal de enquetes). Follow-up nunca repete a mesma
// pergunta em 24 h. Sugestão igual não volta em 7 dias. Tudo persistido em estado.proatividade.
const { createHash } = require('node:crypto');

function criarProatividade({ estado, salvarEstado = () => {}, cfg = {}, avisar, perguntar, log = () => {}, agora = Date.now }) {
  const P = (estado.proatividade = estado.proatividade || {});
  P.off = P.off || {};
  P.doDia = P.doDia || { dia: '', n: {} };
  P.vistos = P.vistos || {};
  P.assuntos = P.assuntos || [];
  P.sugestoes = P.sugestoes || {};
  const hoje = () => new Date(agora()).toISOString().slice(0, 10);
  const naJanela = () => {
    const m = String(cfg.janelaProativa || '8-22').match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
    if (!m) return true;
    const h = new Date(agora()).getHours(), a = Number(m[1]), b = Number(m[2]);
    return a === b ? true : (a < b ? h >= a && h < b : h >= a || h < b);
  };
  const teto = () => Number(cfg.maxProativosDia) || 3;

  async function alertar({ categoria, texto, tipo = 'resumos', comDescarte = true }) {
    if (P.off[categoria]) return 'descartado';
    if (!naJanela()) return 'fora da janela';
    if (P.doDia.dia !== hoje()) P.doDia = { dia: hoje(), n: {} };
    if ((P.doDia.n[categoria] || 0) >= teto()) return 'teto do dia';
    const hash = createHash('sha256').update(String(categoria) + '|' + String(texto).slice(0, 120)).digest('hex');
    if (P.vistos[hash] && agora() - P.vistos[hash] < 8 * 3600000) return 'duplicado';
    P.vistos[hash] = agora();
    for (const [k, v] of Object.entries(P.vistos)) if (agora() - v > 48 * 3600000) delete P.vistos[k]; // memória finita
    P.doDia.n[categoria] = (P.doDia.n[categoria] || 0) + 1;
    salvarEstado();
    await avisar(texto, tipo);
    if (comDescarte) await Promise.resolve(perguntar(`Avisos de ${categoria}`, ['Manter', `desligar aviso ${tipo}`])).catch(() => false);
    return 'enviado';
  }

  /** Assunto aberto vira follow-up: a ponte retoma com a pergunta quando o prazo chega. */
  function assunto({ id, assunto: nome, prazo, pergunta }) {
    P.assuntos = P.assuntos.filter((a) => a.id !== id && agora() - (a.criado || 0) < 30 * 86400000);
    P.assuntos.push({ id, assunto: nome, prazo: Number(prazo) || 0, pergunta, criado: agora(), perguntadoEm: 0 });
    salvarEstado();
  }

  async function tique() {
    for (const a of P.assuntos) {
      if (!a.prazo || a.prazo > agora()) continue;
      if (a.perguntadoEm && agora() - a.perguntadoEm < 23 * 3600000) continue; // nunca repete a mesma pergunta
      a.perguntadoEm = agora();
      salvarEstado();
      await alertar({ categoria: 'follow-up', texto: `📌 ${a.assunto}: ${a.pergunta}`, comDescarte: false }).catch(() => {});
    }
    P.assuntos = P.assuntos.filter((a) => !a.prazo || a.prazo > agora() - 7 * 86400000);
    salvarEstado();
  }

  /** Sugestão (financeira, orçamento…) só quando muda: a mesma não volta em 7 dias. */
  async function sugerir(chave, texto) {
    if (P.sugestoes[chave] && agora() - P.sugestoes[chave] < 7 * 86400000) return false;
    P.sugestoes[chave] = agora();
    salvarEstado();
    await alertar({ categoria: 'sugestao', texto, comDescarte: false });
    return true;
  }

  return { alertar, assunto, tique, sugerir, desligar: (c) => { P.off[c] = true; salvarEstado(); } };
}

module.exports = { criarProatividade };
