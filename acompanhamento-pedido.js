'use strict';
// R20 — Interpreta um pedido de acompanhamento em linguagem natural e separa:
//   entidade  (o QUE é observado: produto do estoque, encomenda de uma loja, e-mails de um remetente,
//              fatura de um cartão, protocolo, itens da casa)
//   condição  (QUANDO avisar: queda de preço, queda ≥ N%, abaixo de R$ X, novidade, fechamento,
//              resposta, acabando)
//   rótulo    (nome curto e natural, sem repetir a frase do dono)
// A chave semântica (tipo + referência + tipo de condição) é a identidade do acompanhamento:
// "acompanha o café" e "me avisa quando o café baixar" são o MESMO; "baixar 10%" só altera o
// parâmetro. Determinístico; nenhum texto vai para IA aqui.

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const VAZIAS = new Set(['o', 'a', 'os', 'as', 'do', 'da', 'dos', 'das', 'de', 'meu', 'minha', 'meus', 'minhas', 'que', 'e', 'em', 'no', 'na', 'um', 'uma', 'pra', 'para', 'com', 'quando', 'se', 'me', 'avisa', 'avise', 'acompanha', 'acompanhar', 'preco', 'precos', 'estoque', 'casa', 'baixar', 'cair', 'barato', 'mais', 'menos', 'alguma', 'algum', 'sobre', 'por', 'favor', 'somente', 'so', 'apenas']);
const palavras = (s) => norm(s).replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((p) => p.length > 1 && !VAZIAS.has(p));

const LOJAS = [['amazon', /amazon/], ['mercado livre', /mercado ?livre|\bml\b/], ['shopee', /shopee/], ['correios', /correio/]];
const REMETENTES = [['nubank', /nubank|\bnu\b/], ['banco do brasil', /banco do brasil|\bbb\b/], ['caixa', /\bcaixa\b/], ['itau', /itau/], ['bradesco', /bradesco/], ['santander', /santander/], ['inter', /\binter\b/], ['infinitepay', /infinite ?pay/], ['c6', /\bc6\b/]];

function condicaoDe(t) {
  const pct = t.match(/(\d{1,2})\s*%/);
  if (pct && /(baix|cai|desc|redu|menos)/.test(t)) return { tipo: 'queda_pct', pct: Number(pct[1]) };
  const abaixo = t.match(/(?:abaixo de|menos de|por ate|ate|chegar a|chegar em|custar)\s*r?\$?\s*(\d+(?:[.,]\d{1,2})?)/);
  if (abaixo && /pre|r\$|baix|custar|ate/.test(t)) return { tipo: 'abaixo', valor: Number(abaixo[1].replace(',', '.')) };
  if (/(baix|cai|barate|promo|desconto)/.test(t)) return { tipo: 'queda' };
  if (/fech/.test(t) && /fatura/.test(t)) return { tipo: 'fechamento' };
  if (/respost|responder|retorno/.test(t)) return { tipo: 'resposta' };
  if (/acaband|faltand|acabar|em falta/.test(t)) return { tipo: 'acabando' };
  if (/cheg|entreg/.test(t)) return { tipo: 'chegada' };
  return { tipo: 'novidade' };
}

/** Item do estoque mais parecido com o texto (por palavras em comum). */
function itemDoEstoque(texto, estoque = []) {
  const alvo = palavras(texto);
  if (!alvo.length) return null;
  let melhor = null, nota = 0;
  for (const i of estoque || []) {
    const p = palavras(i.nome);
    const comum = alvo.filter((x) => p.some((y) => y === x || (x.length > 3 && (y.startsWith(x) || x.startsWith(y))))).length;
    if (comum > nota) { melhor = i; nota = comum; }
  }
  return nota ? melhor : null;
}

/**
 * @returns {{entidade:{tipo:string,ref:string,nome:string,estoque?:string}, condicao:object, rotulo:string, chave:string}|null}
 */
function interpretar(texto, { estoque = [] } = {}) {
  const bruto = String(texto || '').trim();
  const t = norm(bruto);
  if (!t) return null;
  const condicao = condicaoDe(t);
  const loja = (LOJAS.find(([, rx]) => rx.test(t)) || [])[0] || null;
  const remetente = (REMETENTES.find(([, rx]) => rx.test(t)) || [])[0] || null;
  let entidade;

  if (/fatura/.test(t)) {
    entidade = { tipo: 'fatura', ref: remetente || 'todas', nome: remetente ? `fatura do ${titulo(remetente)}` : 'sua fatura' };
    if (condicao.tipo === 'novidade') condicao.tipo = 'fechamento';
  } else if (/e-?mails?|mensage(?:m|ns) d|resposta d|retorno d/.test(t) && !/encomenda|pedido d[ao] (?:amazon|shopee|mercado)/.test(t)) {
    const de = remetente || (t.match(/(?:e-?mails?|resposta|retorno|mensage(?:m|ns))\s+d[oa]s?\s+([a-z0-9 .]{2,30}?)(?:\s+(?:sobre|quando|e)\b|$)/) || [])[1] || 'importantes';
    entidade = { tipo: 'emails', ref: norm(de), nome: de === 'importantes' ? 'seus e-mails importantes' : `os e-mails do ${titulo(de)}` };
    if (condicao.tipo === 'chegada') condicao.tipo = 'novidade';
  } else if (/portabilidade|protocolo|solicita[cç]ao|chamado/.test(t)) {
    const m = t.match(/(portabilidade|protocolo|solicitacao|chamado)(?:\s+d[eao]s?\s+([a-z0-9 ]{2,30}?))?(?:\s+(?:e|quando|no|na)\b|$)/) || [];
    const ref = m[1] === 'solicitacao' || m[1] === 'chamado' ? (m[2] || m[1]) : m[1] + (m[2] ? ' ' + m[2] : '');
    const nome = m[1] === 'solicitacao' ? `sua solicitação${m[2] ? ' de ' + m[2] : ''}` : m[1] === 'chamado' ? `seu chamado${m[2] ? ' de ' + m[2] : ''}` : `sua ${ref}`;
    entidade = { tipo: 'protocolo', ref: norm(ref), nome };
    if (condicao.tipo === 'chegada') condicao.tipo = 'novidade';
  } else if (/encomenda|rastreio|entrega|pedido d[ao]|compra d[ao]/.test(t) || (loja && !/pre[cç]o/.test(t))) {
    entidade = { tipo: 'encomenda', ref: loja || 'todas', nome: loja ? `sua encomenda da ${titulo(loja)}` : 'suas encomendas' };
    if (condicao.tipo === 'novidade') condicao.tipo = 'chegada';
  } else if (/pre[cç]o|barat|promo|baix|desconto/.test(t) || ['queda', 'queda_pct', 'abaixo'].includes(condicao.tipo)) {
    const item = itemDoEstoque(t, estoque);
    const nomeProduto = item ? item.nome : palavras(t.replace(/\b(\d+\s*%|r\$\s*\d+)/g, ' ')).join(' ');
    if (!nomeProduto) return null;
    entidade = { tipo: 'preco', ref: norm(nomeProduto), nome: `o preço de ${item ? item.nome : nomeProduto}`, ...(item ? { estoque: item.nome } : {}) };
    if (!['queda', 'queda_pct', 'abaixo'].includes(condicao.tipo)) condicao.tipo = 'queda';
  } else if (/acaband|faltand|estoque|em casa|acabar/.test(t)) {
    const item = /produtos|itens|coisas|tudo|que estao/.test(t) ? null : itemDoEstoque(t, estoque);
    entidade = { tipo: 'estoque', ref: item ? norm(item.nome) : 'todos', nome: item ? `o estoque de ${item.nome}` : 'os produtos que estão acabando em casa', ...(item ? { estoque: item.nome } : {}) };
    condicao.tipo = 'acabando';
  } else {
    return null; // sem fonte conhecida: o agente não promete acompanhar
  }
  return { entidade, condicao, rotulo: entidade.nome, chave: chaveDe(entidade, condicao) };
}

const chaveDe = (entidade, condicao) => `${entidade.tipo}:${norm(entidade.ref)}:${condicao.tipo === 'queda_pct' || condicao.tipo === 'abaixo' ? 'queda' : condicao.tipo}`;
function titulo(s) { return String(s).replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\bDo\b/g, 'do').replace(/\bDa\b/g, 'da'); }

/** Frase de confirmação natural (do lado do assistente, sem eco do pedido). */
function confirmacao({ entidade, condicao }, { reaproveitado = false, alterado = false } = {}) {
  const quando = ({
    queda: 'te aviso quando o preço baixar',
    queda_pct: `te aviso só quando baixar ${condicao.pct}% ou mais`,
    abaixo: `te aviso quando ficar abaixo de R$ ${Number(condicao.valor).toFixed(2).replace('.', ',')}`,
    fechamento: 'te aviso quando ela fechar, com o valor',
    resposta: 'te aviso quando chegar uma resposta',
    acabando: 'te aviso quando algo estiver acabando',
    chegada: 'te aviso quando houver movimentação ou atraso',
    novidade: 'te aviso quando chegar algo novo',
  })[condicao.tipo] || 'te aviso quando houver novidade';
  const extra = entidade.estoque ? ' Vou usar o produto cadastrado no seu estoque.' : '';
  if (alterado) return `Pronto, ajustei: ${quando}.${extra}`;
  if (reaproveitado) return `Já estou acompanhando ${entidade.nome}; ${quando}.${extra}`;
  return `Vou acompanhar ${entidade.nome} e ${quando}.${extra}`;
}

module.exports = { interpretar, confirmacao, chaveDe, itemDoEstoque, norm };
