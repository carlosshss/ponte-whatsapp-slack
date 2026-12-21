'use strict';
// R20 (T-0235): lotes de produto com validade. Data de calendário validada (31/02 é inválido),
// fuso America/Sao_Paulo (UTC-03, sem horário de verão), múltiplos lotes por item, consumo FEFO
// (o que vence primeiro sai primeiro, lote vencido não é consumido) e baixa por vencimento,
// perda ou descarte separada do consumo normal. Lote vencido nunca apaga outro lote válido.

const FUSO_MS = -3 * 3600000; // America/Sao_Paulo
const diaSP = (em = Date.now()) => new Date(em + FUSO_MS).toISOString().slice(0, 10);

/** Data de calendário real no formato AAAA-MM-DD: 2026-02-31 é inválido. */
function dataValida(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return false;
  const [, a, mes, d] = m.map(Number);
  if (mes < 1 || mes > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(a, mes - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === mes - 1 && dt.getUTCDate() === d;
}

/** Situação do lote: sem_validade | desconhecida | vencido | perto (<=7 dias) | ok. */
function estadoDoLote(lote, agora = Date.now()) {
  if (!lote || !lote.validade) return lote && lote.validade === null ? 'sem_validade' : 'desconhecida';
  if (!dataValida(lote.validade)) return 'desconhecida';
  const dias = Math.round((Date.parse(lote.validade + 'T23:59:59') - FUSO_MS - agora) / 86400000);
  return dias < 0 ? 'vencido' : dias <= 7 ? 'perto' : 'ok';
}

function novoLote({ qtd, entrada, validade }) {
  const q = Number(qtd);
  if (!Number.isFinite(q) || q <= 0) return null;
  const ent = entrada === undefined || entrada === null ? diaSP() : entrada;
  if (!dataValida(ent)) return null;
  if (validade !== undefined && validade !== null && !dataValida(validade)) return null;
  return { id: 'l' + Math.abs(Math.round(q * 1000)) + '-' + ent + '-' + (validade || 'sd'), qtd: q, entrada: ent, validade: validade || null };
}

/**
 * Chave de idempotência da entrada (f04/UX55). Com origem+id (nota, pedido, importação) a chave é essa identidade;
 * sem elas, vale quantidade + fonte (a validade e a entrada já identificam o lote). Repetir a mesma entrada não soma de novo.
 */
const chaveDaEntrada = (dados, lote) => (dados && dados.origem && dados.id != null && dados.id !== ''
  ? 'id:' + dados.origem + ':' + dados.id : 'q:' + lote.qtd + '|' + ((dados && dados.fonte) || ''));

/** Adiciona (ou soma a) um lote do item. Datas inválidas são recusadas. A mesma entrada repetida não soma de novo. */
function adicionarLote(X, item, dados) {
  const e = X && X.estoque ? X.estoque[item] : null;
  if (!e) return { ok: false, motivo: 'item_fora_do_estoque' };
  const lote = novoLote(dados);
  if (!lote) return { ok: false, motivo: 'lote_invalido' };
  e.lotes = Array.isArray(e.lotes) ? e.lotes : [];
  const chave = chaveDaEntrada(dados, lote);
  // origem+id já vistos em qualquer lote do item: é a mesma entrada, mesmo que a validade tenha sido editada depois.
  if (chave.startsWith('id:') && e.lotes.some((l) => Array.isArray(l.chaves) && l.chaves.includes(chave))) return { ok: true, lote: e.lotes.find((l) => l.chaves.includes(chave)), somou: false, repetido: true };
  const igual = e.lotes.find((l) => l.validade === lote.validade && l.entrada === lote.entrada);
  if (igual) {
    if (Array.isArray(igual.chaves) && igual.chaves.includes(chave)) return { ok: true, lote: igual, somou: false, repetido: true };
    igual.qtd += lote.qtd; igual.chaves = [...(igual.chaves || []), chave].slice(-20);
    return { ok: true, lote: igual, somou: true };
  }
  // A edição da validade preserva o ID anterior. Uma nova entrada pode reutilizar a data original.
  const baseId = lote.id;
  let sufixo = 1;
  while (e.lotes.some((l) => l.id === lote.id)) lote.id = baseId + "-" + sufixo++;
  lote.chaves = [chave];
  e.lotes.push(lote);
  return { ok: true, lote, somou: false };
}

/** Saldo por natureza: físico (todos os lotes), vencido e apto para uso. */
function saldos(X, item, agora = Date.now()) {
  const e = X && X.estoque ? X.estoque[item] : null;
  const lotes = e && Array.isArray(e.lotes) ? e.lotes : [];
  let fisico = 0, vencido = 0;
  for (const l of lotes) { fisico += l.qtd; if (estadoDoLote(l, agora) === 'vencido') vencido += l.qtd; }
  return { item, fisico, vencido, apto: Math.max(0, fisico - vencido), lotes: lotes.map((l) => ({ ...l, estado: estadoDoLote(l, agora) })) };
}

/** Baixa por vencimento, perda ou descarte: separada do consumo normal (não vira consumo). */
function baixa(X, item, { loteId, qtd, motivo, em = Date.now() } = {}) {
  const e = X && X.estoque ? X.estoque[item] : null;
  if (!e || !['vencimento', 'perda', 'descarte'].includes(motivo)) return { ok: false, motivo: 'baixa_invalida' };
  const lotes = Array.isArray(e.lotes) ? e.lotes : [];
  const lote = loteId ? lotes.find((l) => l.id === loteId) : lotes.find((l) => estadoDoLote(l, em) === 'vencido');
  if (!lote) return { ok: false, motivo: 'lote_nao_encontrado' };
  const q = Number(qtd);
  const tirar = Number.isFinite(q) && q > 0 ? Math.min(q, lote.qtd) : lote.qtd;
  lote.qtd -= tirar;
  e.lotes = lotes.filter((l) => l.qtd > 0);
  try { require('./estoque-ledger').registrarEvento(X, { tipo: motivo === 'vencimento' ? 'vencimento' : 'perda', item, qtd: -tirar, em, origem: 'lote:' + lote.id }); } catch { /* histórico do lote continua valendo */ }
  return { ok: true, baixados: tirar, motivo, lote: lote.id };
}

/** Consumo FEFO: o lote que vence primeiro sai primeiro; vencido não é consumido. */
function consumirFEFO(X, item, qtd, em = Date.now()) {
  const e = X && X.estoque ? X.estoque[item] : null;
  const q = Number(qtd);
  if (!e || !Number.isFinite(q) || q <= 0) return { ok: false, motivo: 'consumo_invalido' };
  const lotes = (Array.isArray(e.lotes) ? e.lotes : []).filter((l) => estadoDoLote(l, em) !== 'vencido')
    .sort((a, b) => (a.validade || '9999-99-99').localeCompare(b.validade || '9999-99-99') || a.entrada.localeCompare(b.entrada));
  let falta = q;
  for (const l of lotes) {
    if (falta <= 0) break;
    const tirar = Math.min(falta, l.qtd);
    l.qtd -= tirar; falta -= tirar;
  }
  e.lotes = (e.lotes || []).filter((l) => l.qtd > 0);
  return { ok: falta <= 0, consumido: q - falta, faltou: falta, ordem: 'FEFO' };
}

module.exports = { diaSP, dataValida, estadoDoLote, novoLote, adicionarLote, saldos, baixa, consumirFEFO };
