'use strict';
// R18 (T-0235): livro de eventos do estoque. Cada movimento (recebimento, consumo, ajuste,
// perda, vencimento, reserva) vira evento datado e auditável. O recebimento é idempotente por
// evento de entrega (entrega + item): repetir não duplica; correção de quantidade ajusta a
// diferença. Quem grava o saldo é o dono do estoque (extras/compras) — aqui fica a memória e
// a trava de idempotência.

const chaveEvento = (entrega, item) => String(entrega || '') + '|' + String(item || '');

/** Registra o recebimento de uma entrega e diz o que aplicar no saldo. Idempotente por chave. */
function receberEntrega(X, { entrega, item, delta, em = Date.now(), origem = 'pedido' }) {
  const qtd = Number(delta);
  const e = X && X.estoque ? X.estoque[item] : null;
  if (!e || !Number.isFinite(qtd) || qtd === 0) return { ok: false, aplicar: false, motivo: 'evento_invalido' };
  const eventos = (X.estoqueEventos = Array.isArray(X.estoqueEventos) ? X.estoqueEventos : []);
  const chave = chaveEvento(entrega, item);
  const anterior = eventos.find((x) => x.chave === chave);
  // f04/UX55: item sem contagem não tem saldo para somar. O evento fica registrado (idempotente), o saldo continua desconhecido.
  const semContagem = !Number.isFinite(e.qtd);
  const atual = semContagem ? 0 : e.qtd;
  if (semContagem) {
    if (anterior) {
      const mudou = anterior.delta !== qtd;
      if (mudou) { anterior.delta = qtd; anterior.corrigidoEm = em; }
      return { ok: true, aplicar: mudou, semContagem: true, ...(mudou ? { correcao: true } : { motivo: 'ja_aplicado' }), saldoAlvo: null };
    }
    if (eventos.length >= 2000) eventos.splice(0, eventos.length - 1900);
    eventos.push({ id: 'ev' + (eventos.length + 1) + '-' + em, chave, tipo: 'recebimento', item, delta: qtd, em, origem, semContagem: true });
    return { ok: true, aplicar: true, semContagem: true, deltaAplicado: qtd, saldoAlvo: null };
  }
  if (anterior) {
    if (anterior.delta === qtd) return { ok: true, aplicar: false, motivo: 'ja_aplicado', saldoAlvo: atual };
    // Correção de quantidade (entrega parcial conferida depois): aplica só a diferença.
    const diferenca = qtd - anterior.delta;
    anterior.delta = qtd; anterior.corrigidoEm = em;
    return { ok: true, aplicar: true, correcao: true, deltaAplicado: diferenca, saldoAlvo: Math.max(0, atual + diferenca) };
  }
  if (eventos.length >= 2000) eventos.splice(0, eventos.length - 1900);
  eventos.push({ id: 'ev' + (eventos.length + 1) + '-' + em, chave, tipo: 'recebimento', item, delta: qtd, em, origem });
  return { ok: true, aplicar: true, deltaAplicado: qtd, saldoAlvo: Math.max(0, atual + qtd) };
}

/** Evento avulso (consumo, ajuste, perda, vencimento, reserva): memória do histórico. */
function registrarEvento(X, { tipo, item, qtd, em = Date.now(), origem = '', obs = '' }) {
  const eventos = (X.estoqueEventos = Array.isArray(X.estoqueEventos) ? X.estoqueEventos : []);
  if (eventos.length >= 2000) eventos.splice(0, eventos.length - 1900);
  eventos.push({ id: 'ev' + (eventos.length + 1) + '-' + em, chave: chaveEvento(origem, item) + '#' + eventos.length, tipo, item, delta: Number(qtd) || 0, em, origem, obs: String(obs || '').slice(0, 80) });
  return true;
}

/**
 * Saldo por item: físico (o que está na prateleira), reservado, perdido, vencido e
 * disponível para uso. Em trânsito vem de fora (pedidos) e não conta no físico.
 */
function saldos(X, item, { aCaminho = 0 } = {}) {
  const e = X && X.estoque ? X.estoque[item] : null;
  const eventos = (X && Array.isArray(X.estoqueEventos) ? X.estoqueEventos : []).filter((x) => x.item === item);
  const soma = (tipo) => eventos.filter((x) => x.tipo === tipo).reduce((s, x) => s + Math.abs(x.delta || 0), 0);
  const reservada = eventos.filter((x) => x.tipo === 'reserva').reduce((s, x) => s + (x.delta || 0), 0);
  const semContagem = !!e && !Number.isFinite(e.qtd); // f04/UX55: sem contagem o físico é desconhecido (null), não zero
  const fisica = e && Number.isFinite(e.qtd) ? e.qtd : 0;
  const vencida = soma('vencimento'), perdida = soma('perda');
  if (semContagem) return { item, fisica: null, semContagem: true, reservada: Math.max(0, reservada), perdida, vencida, aCaminho: Math.max(0, aCaminho), disponivel: null };
  return { item, fisica, reservada: Math.max(0, reservada), perdida, vencida, aCaminho: Math.max(0, aCaminho), disponivel: Math.max(0, fisica - Math.max(0, reservada) - vencida) };
}

module.exports = { receberEntrega, registrarEvento, saldos, chaveEvento };
