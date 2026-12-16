'use strict';
// R21 (T-0235): orçamento doméstico e planejamento mensal. Previsto/comprometido/realizado/
// restante por mês e categoria com a MESMA regra de cálculo; despesa que aparece em duas
// fontes conta uma vez (divergência fica visível); plano do mês ordena por urgência e marca
// valor pendente quando não há preço. Nada aqui substitui dinheiro real em conta.

const CATEGORIAS = ['alimentacao', 'higiene', 'limpeza', 'pet', 'manutencao', 'utilidades', 'outros'];
const chaveLanc = (l) => l.pluggyId ? 'p:' + String(l.pluggyId) : String(l.dia || '') + '|' + String(l.valor || 0) + '|' + String(l.estab || '').toLowerCase();

/** Orçamento por mês (AAAA-MM) e categoria, em centavos. */
function definir(X, mes, categoria, valor) {
  if (!/^\d{4}-\d{2}$/.test(String(mes || ''))) return { ok: false, motivo: 'mes_invalido' };
  const cat = CATEGORIAS.includes(categoria) ? categoria : 'outros';
  const v = Number(valor);
  if (!Number.isFinite(v) || v < 0) return { ok: false, motivo: 'valor_invalido' };
  X.orcamentos = X.orcamentos || {};
  X.orcamentos[mes] = X.orcamentos[mes] || {};
  X.orcamentos[mes][cat] = Math.round(v);
  return { ok: true, mes, categoria: cat, previsto: Math.round(v) };
}

/** Deduplica lançamentos vindos de fontes diferentes; divergências do mesmo fato ficam à vista. */
function conciliarLancamentos(listas = []) {
  const vistos = new Map(), duplicados = [], divergencias = [];
  for (const [fonte, itens] of Object.entries(listas)) {
    for (const l of itens || []) {
      const k = chaveLanc(l);
      if (vistos.has(k)) {
        const origem = vistos.get(k);
        if (origem.valor !== l.valor) divergencias.push({ chave: k, fontes: [origem.fonte, fonte], valores: [origem.valor, l.valor] });
        else duplicados.push({ chave: k, fonte });
        continue;
      }
      vistos.set(k, { ...l, fonte });
    }
  }
  return { unicos: [...vistos.values()], duplicados, divergencias };
}

/** Resumo do mês: previsto, comprometido (pedido feito ainda não entregue), realizado e restante. */
function resumo(X, mes, { gastos = [], comprometidos = [] } = {}) {
  const previstos = (X.orcamentos && X.orcamentos[mes]) || {};
  const doMes = (l) => String(l.dia || '').slice(0, 7) === mes;
  const conc = conciliarLancamentos({ banco: (gastos || []).filter(doMes), pedido: comprometidos || [] });
  const porCat = new Map();
  for (const l of conc.unicos) {
    const cat = CATEGORIAS.includes(l.cat) ? l.cat : 'outros';
    const linha = porCat.get(cat) || { categoria: cat, previsto: 0, comprometido: 0, realizado: 0 };
    if (l.fonte === 'pedido') linha.comprometido += Math.abs(l.valor || 0);
    else linha.realizado += Math.abs(l.valor || 0);
    porCat.set(cat, linha);
  }
  const linhas = [...new Set([...Object.keys(previstos), ...porCat.keys()])].map((cat) => {
    const linha = porCat.get(cat) || { categoria: cat, comprometido: 0, realizado: 0 };
    return { ...linha, previsto: previstos[cat] || 0, restante: (previstos[cat] || 0) - linha.comprometido - linha.realizado };
  }).sort((a, b) => a.categoria.localeCompare(b.categoria, 'pt-BR'));
  return { mes, linhas, total: {
    previsto: linhas.reduce((s, l) => s + l.previsto, 0), comprometido: linhas.reduce((s, l) => s + l.comprometido, 0),
    realizado: linhas.reduce((s, l) => s + l.realizado, 0), restante: linhas.reduce((s, l) => s + l.restante, 0) },
    duplicadosIgnorados: conc.duplicados.length, divergencias: conc.divergencias };
}

/** Plano do mês: urgência x prazo x consequência x custo. Item essencial sem preço entra com
 *  valor pendente (nunca some por falta de dado). Cenários: essencial, economico, completo. */
function planoDoMes({ faltantes = [], recorrentes = [], previsao = [], contas = [], precos = new Map() } = {}) {
  const itens = [];
  const ver = (nome) => precos.get(String(nome || '').toLowerCase()) ?? null;
  for (const i of faltantes) itens.push({ nome: i.nome, motivo: 'em falta', qtd: i.sugerido || 1, essencial: !!i.essencial, urgencia: 3 });
  for (const p of previsao) {
    if (p.estimativaDisponivel === false) {
      if (['acabou', 'acabando'].includes(p.estado) || p.essencial) itens.push({ nome: p.nome, motivo: 'sem estimativa (' + (p.motivo || 'sem dado') + ')', qtd: p.sugerido || 1, essencial: !!p.essencial, urgencia: p.essencial ? 3 : 2, valorPendente: ver(p.nome) === null });
    } else if (p.duracaoDias <= 15) itens.push({ nome: p.nome, motivo: 'reposição prevista', qtd: p.sugerido || 1, essencial: !!p.essencial, urgencia: p.essencial ? 3 : Math.max(1, 3 - Math.round(p.duracaoDias / 7)), valorPendente: ver(p.nome) === null });
  }
  for (const r of recorrentes) if (!itens.some((i) => i.nome === r.nome)) itens.push({ nome: r.nome, motivo: 'recorrente', qtd: r.qtd || 1, essencial: !!r.essencial, urgencia: 2, valorPendente: ver(r.nome) === null });
  for (const c of contas) itens.push({ nome: c.nome, motivo: 'conta da casa', qtd: 1, essencial: true, urgencia: 3, preco: c.valor, conta: true });
  for (const i of itens) if (i.preco === undefined) i.preco = ver(i.nome);
  itens.sort((a, b) => b.urgencia - a.urgencia || (a.preco === null) - (b.preco === null) || (a.preco || 0) - (b.preco || 0));
  const total = (sel) => Math.round(sel.reduce((s, i) => s + (i.preco || 0), 0));
  const essenciais = itens.filter((i) => i.essencial);
  return { itens, cenarios: {
    essencial: { itens: essenciais, total: total(essenciais), semPreco: essenciais.filter((i) => i.preco === null).length },
    economico: { itens, total: total(itens), semPreco: itens.filter((i) => i.preco === null).length },
    completo: { itens, total: total(itens), semPreco: itens.filter((i) => i.preco === null).length },
  } };
}

module.exports = { CATEGORIAS, definir, conciliarLancamentos, resumo, planoDoMes };
