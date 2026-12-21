'use strict';
const u = require('./util');

const P = u.PREFIXO_AGENTE;

// ---------- respostas, decisões e erros (T-0016 W4) ----------
// O detalhe técnico fica no log e no painel; o dono recebe o que aconteceu, se algo foi guardado,
// onde conferir e como tentar de novo.
const ERRO_DE_REDE = /ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EPIPE|fetch failed|network|socket|rede\b|conex[ãa]o/i;
const ERRO_TECNICO = /Cannot read|undefined|null is not|SyntaxError|TypeError|ReferenceError|JSON|stack\b|at [\w./\\-]+:\d+|status ?code|HTTP \d|\bE[A-Z]{3,}\b/i;
/** Por que deu errado, em palavras simples. null = a mensagem já foi escrita para o dono (não é técnica). */
function motivoSimples(e) {
  const m = String((e && e.message) || e || '').trim();
  if (!m) return 'deu um erro inesperado';
  if (e && e.limiteUso) return 'o limite de uso da IA estourou';
  if (/tempo esgotado|timeout|timed? out|demorou/i.test(m)) return 'demorou demais';
  if (ERRO_DE_REDE.test(m)) return 'a conexão falhou';
  if (ERRO_TECNICO.test(m)) return 'deu um erro inesperado';
  return null;
}
/** Erro para o dono: sem stack nem mensagem técnica, dizendo se gravou, onde consultar e como tentar de novo. */
function erroParaDono(e, { oQue = 'fazer isso', gravou = 'Nada foi alterado.', onde = 'Veja o que está pendente em *status*.', tentar = 'Mande o pedido de novo.' } = {}) {
  const simples = motivoSimples(e);
  // a mensagem já foi escrita para o dono (ex.: "só leitura", "não achei X"): não troca por "erro inesperado"
  if (simples === null) return `⚠️ Não consegui ${oQue}: ${String((e && e.message) || e || '').trim()}`;
  return `⚠️ Não consegui ${oQue} (${simples}). ${gravou}${onde ? `\n_${onde}_` : ''}${tentar ? ` ${tentar}` : ''}`;
}

const TIPOS_IGNORADOS = new Set([
  'e2e_notification', 'notification_template', 'notification', 'gp2', 'call_log', 'protocol',
  'ciphertext', 'revoked', 'broadcast_notification', 'reaction', 'pin_message', 'debug',
]);

function agora() {
  return new Date().toLocaleString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function hora(ts) {
  return new Date(ts * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}
function remoto(msg) {
  const r = msg.id && msg.id.remote;
  if (r && typeof r === 'object') return r._serialized;
  return r || (msg.fromMe ? msg.to : msg.from);
}
function dadosDe(m) {
  const encaminhado = !!(m.isForwarded || (m._data && m._data.isForwarded));
  return { fromMe: m.fromMe, type: m.type, body: m.body, dados: m._data, vcards: m.vCards, encaminhado };
}
function ehAudio(m) {
  return m.type === 'ptt' || m.type === 'audio';
}
function idDe(m) {
  return m.id._serialized;
}
function ehDoAgente(m) {
  return String(m.body || '').startsWith(P);
}

module.exports = { P, ERRO_DE_REDE, ERRO_TECNICO, motivoSimples, erroParaDono, TIPOS_IGNORADOS, agora, hora, remoto, dadosDe, ehAudio, idDe, ehDoAgente };
