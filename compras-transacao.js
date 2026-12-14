'use strict';
/**
 * C09–C11: estado transacional de uma compra e revalidação imediatamente antes de executar.
 *
 * rascunho → preparado → aguardando_autorizacao → autorizado → executando →
 *   aguardando_pagamento | confirmado | falha | estado_desconhecido;  cancelado a qualquer momento antes de confirmar.
 *
 * Regras:
 *  - a autorização é ato do dono (origem validada), vale uma vez, expira e fica presa ao conteúdo exato (hash);
 *  - estado_desconhecido (timeout depois de enviar) bloqueia qualquer nova tentativa automática: só consulta o pedido;
 *  - "confirmado" exige evidência da loja (número do pedido), nunca inferência;
 *  - mudança relevante de preço, estoque, vendedor, quantidade, endereço ou pagamento exige nova autorização.
 * Módulo puro: quem chama grava o resultado no disco antes de agir.
 */

const { createHash, randomBytes } = require('node:crypto');

const ESTADOS = ['rascunho', 'preparado', 'aguardando_autorizacao', 'autorizado', 'executando',
  'aguardando_pagamento', 'confirmado', 'falha', 'estado_desconhecido', 'cancelado'];
const TRANSICOES = {
  rascunho: ['preparado', 'cancelado'],
  preparado: ['aguardando_autorizacao', 'cancelado'],
  aguardando_autorizacao: ['autorizado', 'preparado', 'cancelado'],
  autorizado: ['executando', 'aguardando_autorizacao', 'cancelado'],
  executando: ['aguardando_pagamento', 'confirmado', 'falha', 'estado_desconhecido'],
  aguardando_pagamento: ['confirmado', 'falha', 'estado_desconhecido', 'cancelado'],
  estado_desconhecido: ['confirmado', 'falha', 'cancelado'], // só depois de consultar a loja
  falha: ['preparado', 'cancelado'],
  confirmado: [], cancelado: [],
};
const VALIDADE_AUTORIZACAO = 10 * 60000;
const TOLERANCIA_PRECO = 0.01; // 1% ou R$ 1,00 (o maior)

const hashDe = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const erro = (codigo, texto) => Object.assign(new Error(texto), { codigo });

/** Conteúdo que a autorização cobre. Qualquer mudança aqui invalida a aprovação. */
function conteudoAutorizavel(t) {
  return { itens: t.itens.map((i) => ({ id: i.id, loja: i.loja, qtd: i.qtd, preco: i.preco, vendedor: i.vendedor ?? null })),
    total: t.total, enderecoHash: t.enderecoHash ?? null, pagamento: t.pagamento ?? null };
}

function criar({ itens, total, enderecoHash = null, pagamento = null }, agora = Date.now()) {
  if (!Array.isArray(itens) || !itens.length) throw erro('SEM_ITENS', 'A compra não tem itens.');
  if (itens.some((i) => !i.loja || !Number.isSafeInteger(i.preco) || i.preco <= 0 || !Number.isInteger(i.qtd) || i.qtd < 1)) {
    throw erro('ITEM_INVALIDO', 'Cada item precisa de loja, preço e quantidade válidos.');
  }
  if (!Number.isSafeInteger(total) || total <= 0) throw erro('TOTAL_INVALIDO', 'O total da compra é desconhecido.');
  return { id: randomBytes(6).toString('hex'), estado: 'rascunho', itens: itens.map((i) => ({ ...i })), total, enderecoHash, pagamento,
    criadoEm: agora, historico: [{ estado: 'rascunho', em: agora }], autorizacao: null, evidencia: null };
}

function transitar(t, para, { agora = Date.now(), evidencia = null, motivo = null } = {}) {
  if (!ESTADOS.includes(para)) throw erro('ESTADO_INVALIDO', 'Estado inexistente.');
  if (!TRANSICOES[t.estado].includes(para)) throw erro('TRANSICAO_INVALIDA', `Não é possível ir de ${t.estado} para ${para}.`);
  if (para === 'confirmado' && !(evidencia && typeof evidencia.pedido === 'string' && evidencia.pedido && evidencia.fonte)) {
    throw erro('SEM_EVIDENCIA', 'Confirmação exige o número do pedido informado pela loja.');
  }
  const proximo = { ...t, estado: para, historico: [...t.historico, { estado: para, em: agora, ...(motivo ? { motivo } : {}) }] };
  if (para === 'confirmado') proximo.evidencia = { ...evidencia, em: agora };
  if (para === 'preparado' || para === 'aguardando_autorizacao') proximo.autorizacao = null; // volta a exigir aprovação
  return proximo;
}

/** Pede a autorização do dono: gera o código de uso único preso ao conteúdo atual. */
function pedirAutorizacao(t, { origem, agora = Date.now() }) {
  if (!origem) throw erro('SEM_ORIGEM', 'A autorização precisa de um solicitante validado.');
  let p = t;
  if (p.estado === 'rascunho') p = transitar(p, 'preparado', { agora });
  if (p.estado === 'preparado') p = transitar(p, 'aguardando_autorizacao', { agora });
  if (p.estado !== 'aguardando_autorizacao') throw erro('TRANSICAO_INVALIDA', 'Esta compra não pode pedir autorização agora.');
  return { ...p, autorizacao: { codigo: randomBytes(4).toString('hex'), conteudo: hashDe(conteudoAutorizavel(p)), origem, expira: agora + VALIDADE_AUTORIZACAO, usada: false } };
}

/** O dono autoriza. Vale uma vez, só para quem pediu, só dentro do prazo e só para o mesmo conteúdo. */
function autorizar(t, { codigo, origem, agora = Date.now() }) {
  const a = t.autorizacao;
  if (t.estado !== 'aguardando_autorizacao' || !a) throw erro('SEM_PEDIDO', 'Não há autorização pendente.');
  if (a.usada) throw erro('JA_USADA', 'Esta autorização já foi usada.');
  if (agora > a.expira) throw erro('EXPIRADA', 'Autorização vencida. Prepare a compra de novo.');
  if (!origem || origem !== a.origem) throw erro('ORIGEM', 'Só quem pediu pode autorizar.');
  if (codigo !== a.codigo) throw erro('CODIGO', 'Código de autorização incorreto.');
  if (a.conteudo !== hashDe(conteudoAutorizavel(t))) throw erro('CONTEUDO_MUDOU', 'A compra mudou depois do pedido. Peça uma nova autorização.');
  return transitar({ ...t, autorizacao: { ...a, usada: true, autorizadaEm: agora } }, 'autorizado', { agora });
}

const mudouPreco = (antes, depois) => Math.abs(depois - antes) > Math.max(100, Math.round(antes * TOLERANCIA_PRECO));

/**
 * Compara o que foi autorizado com o que a loja mostra agora. `atual` = { itens:[{id,preco,vendedor,disponivel}], total, enderecoHash, pagamento }.
 * Qualquer diferença relevante volta a compra para aguardando_autorizacao.
 */
function revalidar(t, atual) {
  const mudancas = [];
  for (const i of t.itens) {
    const a = (atual.itens || []).find((x) => x.id === i.id);
    if (!a) { mudancas.push({ campo: 'item', id: i.id, motivo: 'anúncio não encontrado' }); continue; }
    if (a.disponivel === false) mudancas.push({ campo: 'estoque', id: i.id, motivo: 'indisponível' });
    if (!Number.isSafeInteger(a.preco)) mudancas.push({ campo: 'preco', id: i.id, motivo: 'preço desconhecido' });
    else if (mudouPreco(i.preco, a.preco)) mudancas.push({ campo: 'preco', id: i.id, de: i.preco, para: a.preco });
    if ((i.vendedor ?? null) !== (a.vendedor ?? null)) mudancas.push({ campo: 'vendedor', id: i.id, de: i.vendedor ?? null, para: a.vendedor ?? null });
  }
  if (Number.isSafeInteger(atual.total) && mudouPreco(t.total, atual.total)) mudancas.push({ campo: 'total', de: t.total, para: atual.total });
  if (!Number.isSafeInteger(atual.total)) mudancas.push({ campo: 'total', motivo: 'total desconhecido' });
  if ((t.enderecoHash ?? null) !== (atual.enderecoHash ?? null)) mudancas.push({ campo: 'endereco' });
  if ((t.pagamento ?? null) !== (atual.pagamento ?? null)) mudancas.push({ campo: 'pagamento' });
  return { ok: mudancas.length === 0, mudancas };
}

/** Pode executar agora? Só autorizado, autorização usada e dentro do prazo. Nunca em estado desconhecido. */
function podeExecutar(t, agora = Date.now()) {
  if (t.estado === 'estado_desconhecido') return { ok: false, motivo: 'Resultado anterior desconhecido: consulte a loja antes de tentar de novo.' };
  if (t.estado !== 'autorizado') return { ok: false, motivo: 'Compra não autorizada.' };
  const a = t.autorizacao;
  if (!a?.usada || !a.autorizadaEm || agora - a.autorizadaEm > VALIDADE_AUTORIZACAO) return { ok: false, motivo: 'Autorização vencida.' };
  return { ok: true };
}

/** Começa a execução: revalida e só então entra em "executando" (a chave de idempotência acompanha a tentativa). */
function iniciarExecucao(t, atual, agora = Date.now()) {
  const p = podeExecutar(t, agora);
  if (!p.ok) throw erro('NAO_EXECUTAR', p.motivo);
  const r = revalidar(t, atual);
  if (!r.ok) return { t: transitar(t, 'aguardando_autorizacao', { agora, motivo: 'mudança antes de executar' }), mudancas: r.mudancas, executar: false };
  return { t: transitar({ ...t, chaveIdempotencia: hashDe([t.id, t.autorizacao.codigo]) }, 'executando', { agora }), mudancas: [], executar: true };
}

/** Timeout depois de enviar: não repete, não presume sucesso nem falha. */
const marcarDesconhecido = (t, agora = Date.now()) => transitar(t, 'estado_desconhecido', { agora, motivo: 'sem resposta da loja' });

module.exports = { ESTADOS, TRANSICOES, criar, transitar, pedirAutorizacao, autorizar, revalidar, podeExecutar, iniciarExecucao, marcarDesconhecido };
