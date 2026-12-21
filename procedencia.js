'use strict';
// Procedência de um valor mostrado no painel (P1/M02): nunca apresentar zero presumido, estimativa ou dado velho como definitivo.
//   real          valor lido da fonte, dentro do prazo de validade
//   estimado      calculado ou projetado pela Ponte (não vem direto da fonte)
//   desconhecido  a fonte não informou (ausente, vazio ou ilegível): não vira zero
//   desatualizado valor real, mas a leitura passou do prazo de validade da fonte
// Sem rede e sem estado: testado em teste-p1.js.

const ESTADOS = ['real', 'estimado', 'desconhecido', 'desatualizado'];

/** Número finito vindo de número ou texto simples ("12.5"). Qualquer outra coisa é null, nunca 0. */
function numeroOuNull(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^\s*-?\d+(?:\.\d+)?\s*$/.test(v)) { const n = Number(v); return Number.isFinite(n) ? n : null; }
  return null;
}

/**
 * @param {{valor?:any, em?:number|string|null, estimado?:boolean, maxIdadeMs?:number|null, agora?:number}} o
 * @returns {{estado:string, valor:number|null, em:number|null, idadeMs:number|null}}
 */
function classificarValor({ valor, em = null, estimado = false, maxIdadeMs = null, agora = Date.now() } = {}) {
  const n = numeroOuNull(valor);
  const t = em == null || em === '' ? null : (typeof em === 'number' ? em : Date.parse(em));
  const instante = Number.isFinite(t) ? t : null;
  const idadeMs = instante == null ? null : Math.max(0, agora - instante);
  if (n === null) return { estado: 'desconhecido', valor: null, em: instante, idadeMs };
  if (estimado) return { estado: 'estimado', valor: n, em: instante, idadeMs };
  if (maxIdadeMs != null && idadeMs != null && idadeMs > maxIdadeMs) return { estado: 'desatualizado', valor: n, em: instante, idadeMs };
  return { estado: 'real', valor: n, em: instante, idadeMs };
}

/** Estado de uma fonte inteira (banco, contas…): sem leitura = desconhecido; leitura velha = desatualizado; falha recente com dado antigo também. */
function estadoDaFonte({ em = null, tentativaEm = null, motivo = null, maxIdadeMs = null, agora = Date.now() } = {}) {
  const base = classificarValor({ valor: 0, em, maxIdadeMs, agora });
  const estado = em == null ? 'desconhecido' : base.estado === 'desatualizado' ? 'desatualizado' : 'real';
  return { estado, em: base.em, idadeMs: base.idadeMs, tentativaEm: tentativaEm || null, motivo: motivo ? String(motivo).slice(0, 120) : null,
    falhouDepoisDaUltimaLeitura: !!(motivo && tentativaEm && (em == null || tentativaEm > em)) };
}

/**
 * Estado de uma leitura gravada (saldo, faturas, extrato): última leitura válida, última tentativa e motivo.
 * Regra única do painel, do assistente e das contas: atual | desatualizado (tentou depois e falhou) | erro (nunca leu e falhou) | nunca_lido.
 */
function leituraDeFonte({ validaEm = null, tentativaEm = null, motivo = null, agora = Date.now() } = {}) {
  const valida = Number(validaEm) || null, tentou = Number(tentativaEm) || valida, porque = motivo ? String(motivo).replace(/\s+/g, ' ').slice(0, 120) : null;
  const estado = valida ? (porque && tentou > valida ? 'desatualizado' : 'atual') : (porque ? 'erro' : 'nunca_lido');
  return { validaEm: valida, tentativaEm: tentou, motivo: porque, idadeMs: valida ? Math.max(0, agora - valida) : null, estado, status: estado, ultimaTentativaEm: tentou || null };
}

/** Pior estado entre vários (para o rótulo de um total que junta fontes): desconhecido > desatualizado > estimado > real. */
function piorEstado(lista) {
  const ordem = ['real', 'estimado', 'desatualizado', 'desconhecido'];
  let pior = 'real';
  for (const e of lista) if (ordem.indexOf(e) > ordem.indexOf(pior)) pior = e;
  return pior;
}

module.exports = { ESTADOS, numeroOuNull, classificarValor, estadoDaFonte, leituraDeFonte, piorEstado };
