'use strict';
// R25 — Contrato de cada fonte do balcão: o formato que a análise espera, conferido na hora.
//
// A R19 quebrou porque o resumo lia campos que financas.saldos() não tem; a R20 descobriu que
// "contas em aberto" vinha de transações a classificar. Para isso não voltar em silêncio, cada fonte
// tem um contrato verificável: se a origem mudar de formato, a fonte aparece como INDISPONÍVEL com o
// motivo ("formato inesperado: falta livre.status"), em vez de virar zero, vazio ou dado errado.
// O teste teste-r25-contratos.js confere os contratos contra os módulos REAIS (contas.js, extras.js,
// compras.js, prioridades.js, ofertas.js…).

// R32: versão dos contratos — muda quando o formato de uma fonte muda (a Casa e o balcão conferem a mesma)
const VERSAO = '2026-12-16.r32';
const ehObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const ehLista = Array.isArray;
const num = (x) => typeof x === 'number' && Number.isFinite(x);

/** Cada contrato devolve null (ok) ou o motivo do problema. */
const CONTRATOS = {
  financas: (v) => {
    if (!ehObj(v)) return 'não é objeto';
    if (!['ok', 'parcial', 'indisponivel'].includes(v.status)) return 'status inválido';
    for (const k of ['livre', 'disponivel', 'compromissos']) if (!ehObj(v[k]) || typeof v[k].status !== 'string') return `falta ${k}.status`;
    if (v.livre.status === 'ok' && !num(v.livre.valor)) return 'livre.valor não é número';
    if (!ehLista(v.faturas)) return 'faturas não é lista';
    return null;
  },
  gastos: (v) => {
    if (!ehObj(v) || !ehObj(v.periodo) || typeof v.periodo.de !== 'string') return 'sem período';
    if (!num(v.total)) return 'total não é número';
    if (!ehObj(v.porCategoria)) return 'sem porCategoria';
    if (!ehLista(v.itens)) return 'itens não é lista';
    return null;
  },
  contas: (v) => {
    if (!ehObj(v)) return 'não é objeto';
    if (typeof v.mes !== 'string') return 'falta mes';
    for (const k of ['aPagar', 'aReceber']) if (!ehLista(v[k])) return `${k} não é lista`;
    for (const x of v.aPagar) if (typeof x.nome !== 'string' || !num(x.valor) || typeof x.data !== 'string') return 'conta a pagar sem nome/valor/data';
    return null;
  },
  agenda: (v) => {
    if (!ehLista(v)) return 'não é lista';
    for (const x of v) if (!ehObj(x) || !(x.quando || x.data || x.em)) return 'compromisso sem data';
    return null;
  },
  estoque: (v) => (ehLista(v) && v.every((g) => ehObj(g) && typeof g.categoria === 'string' && ehLista(g.linhas)) ? null : 'grupos de estoque inválidos'),
  encomendas: (v) => {
    if (!ehObj(v)) return 'não é objeto';
    if (!ehLista(v.correios) || !ehLista(v.lojas)) return 'faltam correios/lojas';
    for (const e of v.lojas) if (!e.loja || !e.pedido) return 'entrega de loja sem loja/pedido';
    return null;
  },
  precos: (v) => {
    if (!ehObj(v) || !ehLista(v.lista) || !ehLista(v.ofertasLocais)) return 'faltam lista/ofertasLocais';
    for (const i of v.lista) if (!['atualizado', 'antigo', 'inexistente', 'indisponivel', 'nao_pesquisado'].includes(i.dado)) return 'preço sem estado do dado';
    return null;
  },
  emails: (v) => {
    if (!ehObj(v) || !ehLista(v.itens) || typeof v.consulta !== 'string') return 'faltam itens/consulta';
    for (const m of v.itens) if (!ehObj(m) || typeof m.assunto !== 'string' || typeof m.enviado !== 'boolean') return 'e-mail sem assunto/enviado';
    return null;
  },
  cesta: (v) => (ehObj(v) && ehLista(v.etapas) && v.etapas.every((e) => typeof e.etapa === 'string' && typeof e.status === 'string') && ehLista(v.itens) && ehLista(v.mercados) && (v.chegando === undefined || ehLista(v.chegando)) ? null : 'cesta sem etapas/itens/mercados'),
  acompanhamentos: (v) => (ehLista(v) && v.every((a) => ehObj(a) && typeof a.assunto === 'string' && typeof a.estado === 'string') ? null : 'acompanhamento sem assunto/estado'),
  cruzamentos: (v) => (ehLista(v) && v.every((c) => ehObj(c) && typeof c.tipo === 'string' && typeof c.titulo === 'string' && typeof c.porque === 'string') ? null : 'cruzamento sem tipo/título/motivo'),
  pendencias: (v) => (ehLista(v) && v.every((g) => ehObj(g) && typeof g.faixa === 'string' && ehLista(g.itens) && g.itens.every((i) => typeof i.titulo === 'string')) ? null : 'grupos de pendência inválidos'),
};

/** null se o valor cumpre o contrato da fonte; senão o motivo. Fonte sem contrato passa. */
function conferir(nome, valor) {
  const c = CONTRATOS[nome];
  if (!c) return null;
  try { return c(valor); } catch (e) { return 'contrato falhou: ' + e.message; }
}

module.exports = { CONTRATOS, conferir, VERSAO };
