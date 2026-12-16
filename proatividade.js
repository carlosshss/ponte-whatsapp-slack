'use strict';
// T-0244/R13 — Proatividade v2: gerenciador de assuntos acompanhados, importância (urgente ×
// relevante × informativo) e correções do motor (follow-up bloqueado não conta como enviado;
// alerta relevante bloqueado é adiado, nunca eliminado em silêncio; entrega efetiva antes de
// concluir). Freios e persistência da R7 preservados.
const { createHash } = require('node:crypto');
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Entidades de um assunto para dedupe semântico (produto, instituição, condição). */
const tokens2 = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter((p) => p.length > 3 && !['quando', 'para', 'com', 'sem', 'mais', 'isso', 'avisa', 'avisar', 'acompanhar', 'acompanha', 'novidade', 'quero', 'preciso'].includes(p));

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
    const chave = createHash('sha256').update(String(categoria) + '|' + String(texto).slice(0, 120)).digest('hex');
    if (P.vistos[chave] && agora() - P.vistos[chave] < 8 * 3600000) return 'duplicado';
    if (importancia !== 'urgente') {
      if (!naJanela()) {
        if (importancia === 'relevante') { adiar({ categoria, texto, tipo, comDescarte, importancia }); return 'adiado'; }
        return 'fora da janela';
      }
      if ((P.doDia.n[categoria] || 0) >= teto) {
        if (importancia === 'relevante') { adiar({ categoria, texto, tipo, comDescarte, importancia }); return 'adiado'; }
        return 'teto do dia';
      }
    }
    P.doDia.n[categoria] = (P.doDia.n[categoria] || 0) + 1;
    salvarEstado();
    try {
      const r = await avisar(texto, tipo);
      if (r === false) throw new Error('entrega não confirmada');
    } catch (e) {
      // R17: entrega NÃO confirmada não conta como enviada; a notificação volta para a fila.
      P.doDia.n[categoria] = Math.max(0, (P.doDia.n[categoria] || 1) - 1);
      adiar({ categoria, texto, tipo, comDescarte, importancia });
      log('! proatividade: entrega falhou, reagendado (' + String(e && e.message || e).slice(0, 60) + ')');
      return 'adiado';
    }
    P.vistos[chave] = agora(); // dedupe só DEPOIS da entrega confirmada
    for (const [k, v] of Object.entries(P.vistos)) if (agora() - v > 48 * 3600000) delete P.vistos[k];
    salvarEstado();
    if (comDescarte) await Promise.resolve(perguntar(`Avisos de ${categoria}`, ['Manter', `desligar aviso ${tipo}`])).catch(() => false);
    return 'enviado';
  }

  /** Fila de adiados sem duplicação; lotada, registra e preserva o mais antigo relevante. */
  function adiar(item) {
    const h = createHash('sha256').update(String(item.categoria) + '|' + String(item.texto).slice(0, 120)).digest('hex');
    if (P.adiados.some((p) => p.h === h)) return;
    if (P.adiados.length >= 50) {
      const i = P.adiados.findIndex((p) => p.importancia === 'informativo');
      const tirado = i >= 0 ? P.adiados.splice(i, 1)[0] : P.adiados.shift();
      log('! proatividade: fila de adiados cheia; ' + (tirado ? 'o menos importante saiu com registro' : 'registro mantido'));
    }
    P.adiados.push({ ...item, h, em: agora() });
    salvarEstado();
  }

  /** Assunto acompanhado: objetivo, prazo, estado, última verificação, próxima ação e frequência.
   *  T-0252/R19: dedupe SEMÂNTICO — assunto equivalente (mesmas entidades/condição) é reaproveitado
   *  e atualizado, nunca duplicado. */
  function assunto({ id, assunto: nome, objetivo = '', prazo = 0, pergunta = '', frequenciaH = 24, soNovidade = false }) {
    const chave = [...new Set([...tokens2(nome), ...tokens2(objetivo), ...tokens2(pergunta)])].sort().join('|');
    const existente = chave && P.assuntos.find((x) => x.estado !== 'encerrado' && x.chave === chave);
    const a = existente || P.assuntos.find((x) => x.id === id) || { id, criado: agora(), perguntadoEm: 0, mudouEm: 0 };
    Object.assign(a, { chave: a.chave || chave, assunto: nome || a.assunto, objetivo: objetivo || a.objetivo, prazo: Number(prazo) || a.prazo || 0, pergunta: pergunta || a.pergunta, frequenciaH: Number(frequenciaH) || a.frequenciaH || 24, soNovidade: soNovidade || a.soNovidade, estado: a.estado && a.estado !== 'encerrado' && a.estado !== 'com erro' ? a.estado : 'ativo', verificadoEm: a.verificadoEm || 0 });
    if (!P.assuntos.includes(a)) P.assuntos.push(a);
    salvarEstado();
    return existente ? { ...a, reaproveitado: true } : a;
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

  /** Verificadores reais: cada assunto é observado por um módulo (preços, encomendas...).
   *  Sem verificador compatível, o agente NÃO diz que está acompanhando (só oferece lembrete). */
  const verificadores = [];
  function registrarVerificador({ nome, palavras, verificar }) { verificadores.push({ nome, palavras: palavras.map(norm), verificar }); }
  const verificadorPara = (texto) => { const t = norm(String(texto || '')); return verificadores.find((v) => v.palavras.some((p) => t.includes(p))) || null; };

  let emTique = false;
  async function tique() {
    if (emTique) return; // R15: reentrância não duplica follow-ups nem avisos
    emTique = true;
    try {
    for (const a of P.assuntos) {
      if (a.estado === 'pausado' || a.estado === 'encerrado') continue;
      if (a.prazo && a.prazo < agora() - 7 * 86400000) { a.estado = 'encerrado'; salvarEstado(); continue; } // sem atividade: encerra
      // R17: verificação real do assunto (compara estado anterior × atual; encerra se atingiu o objetivo)
      const ver = verificadorPara((a.assunto || '') + ' ' + (a.objetivo || ''));
      if (ver) {
        let r = null;
        try { r = await ver.verificar(a); } catch { r = null; a.estado = 'com erro'; salvarEstado(); }
        if (!r) continue; // verificação indisponível agora: não finge, tenta depois
        a.verificadoEm = agora();
        if (r.atingido) {
          a.estado = 'encerrado';
          salvarEstado();
          await alertar({ categoria: 'follow-up', texto: `✅ ${a.assunto}: ${r.resumo || 'objetivo atingido — acompanhamento encerrado'}`, comDescarte: false, importancia: 'relevante' }).catch(() => {});
          continue;
        }
        if (r.mudou) { a.mudouEm = agora(); a.ultimaNovidade = String(r.resumo || '').slice(0, 300); }
        else if (a.soNovidade) { salvarEstado(); continue; } // "só me avisa quando houver novidade"
        else if (a.perguntadoEm && agora() - a.perguntadoEm < (a.frequenciaH || 24) * 3600000) { salvarEstado(); continue; } // status periódico
        const r2 = await alertar({ categoria: 'follow-up', texto: `📌 ${a.assunto}: ${r.resumo || a.pergunta || 'novidade no assunto'}`, comDescarte: false, importancia: r.mudou ? 'relevante' : 'informativo' }).catch(() => 'erro');
        if (r2 === 'enviado') { a.perguntadoEm = agora(); salvarEstado(); }
        continue;
      }
      if (a.perguntadoEm && agora() - a.perguntadoEm < (a.frequenciaH || 24) * 3600000) continue; // genérico: respeita frequência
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

  return { alertar, assunto, tique, sugerir, registrarMudanca, listar, achar, registrarVerificador, verificadorPara,
    pausar: (t) => mudar(t, 'pausado'), retomar: (t) => mudar(t, 'ativo'), encerrar: (t) => mudar(t, 'encerrado'),
    desligar: (c) => { P.off[c] = true; salvarEstado(); } };
}

module.exports = { criarProatividade };
