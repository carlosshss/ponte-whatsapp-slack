'use strict';
// R21 (T-0235): orçamento doméstico e planejamento mensal. Previsto/comprometido/realizado/
// restante por mês e categoria com a MESMA regra de cálculo; despesa que aparece em duas
// fontes conta uma vez (divergência fica visível); plano do mês ordena por urgência e marca
// valor pendente quando não há preço. Nada aqui substitui dinheiro real em conta.

const moeda = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const CATEGORIAS = ['alimentacao', 'higiene', 'limpeza', 'pet', 'manutencao', 'utilidades', 'outros'];
const chaveLanc = (l) => l.pluggyId ? 'p:' + String(l.pluggyId) : l.id != null ? 'id:' + l.id : String(l.dia || '') + '|' + String(l.valor || 0) + '|' + String(l.estab || '').toLowerCase();

/** Orçamento por mês (AAAA-MM) e categoria, em reais, com duas casas decimais. */
function definir(X, mes, categoria, valor) {
  if (!/^\d{4}-\d{2}$/.test(String(mes || ''))) return { ok: false, motivo: 'mes_invalido' };
  const cat = CATEGORIAS.includes(categoria) ? categoria : 'outros';
  const v = Number(valor);
  if (!Number.isFinite(v) || v < 0) return { ok: false, motivo: 'valor_invalido' };
  X.orcamentos = X.orcamentos || {};
  X.orcamentos[mes] = X.orcamentos[mes] || {};
  X.orcamentos[mes][cat] = moeda(v);
  return { ok: true, mes, categoria: cat, previsto: moeda(v) };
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
  const conc = conciliarLancamentos({ banco: (gastos || []).filter(doMes), pedido: (comprometidos || []).filter(doMes) });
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
    const pago = moeda(linha.realizado), comprometido = moeda(linha.comprometido);
    return { ...linha, previsto: previstos[cat] || 0, comprometido, realizado: pago,
      pago, conhecido: moeda(pago + comprometido),
      // sem previsto não existe "restante" (nem negativo): a tela mostra só o que foi gasto
      restante: previstos[cat] ? moeda((previstos[cat] || 0) - linha.comprometido - linha.realizado) : 0 };
  }).sort((a, b) => a.categoria.localeCompare(b.categoria, 'pt-BR'));
  const previsto = moeda(linhas.reduce((s, l) => s + l.previsto, 0)), comprometido = moeda(linhas.reduce((s, l) => s + l.comprometido, 0));
  const pago = moeda(linhas.reduce((s, l) => s + l.realizado, 0));
  return { mes, linhas, total: {
    previsto, comprometido, realizado: pago, pago, conhecido: moeda(pago + comprometido),
    restante: moeda(linhas.reduce((s, l) => s + l.restante, 0)) },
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
  const total = (sel) => moeda(sel.reduce((s, i) => s + (i.preco || 0) * (i.qtd || 1), 0));
  const essenciais = itens.filter((i) => i.essencial);
  return { itens, cenarios: {
    essencial: { itens: essenciais, total: total(essenciais), semPreco: essenciais.filter((i) => i.preco === null).length },
    economico: { itens, total: total(itens), semPreco: itens.filter((i) => i.preco === null).length },
    completo: { itens, total: total(itens), semPreco: itens.filter((i) => i.preco === null).length },
  } };
}

function doPainel(estado, mes, agora = Date.now()) {
  const X = estado.extras || {}, comprometidos = [];
  const fontes = new Map(require('./compras-financeiro').fontesFinanceiras(estado).map((f) => [f.id, f]));
  let semValor = 0, aConferir = 0;
  const gastos = (X.gastos || []).filter(Boolean);
  const vistos = new Set();
  for (const pedido of estado.compras?.pedidos || []) for (const r of pedido.registros || []) {
    if (r.situacao !== 'anotado' || !['pago','separando','enviado'].includes(require('./compras-entregas').etapaDe(r, agora).etapa)) continue;
    const chave = JSON.stringify([r.loja, r.numero || r.id || pedido.id]);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const c = r.comprovantes?.compra;
    const dia = c?.dia || (Number.isFinite(r.em) ? require('./hora-sp').dia(r.em) : null);
    if (dia && !dia.startsWith(mes + '-')) continue;
    const vinculo = fontes.get(r.vinculos?.compra?.id) || fontes.get(r.vinculos?.nota?.id);
    if (vinculo) {
      if (c && c.centavos !== vinculo.centavos) aConferir++;
      continue;
    }
    if (!dia || !Number.isFinite(c?.centavos) || c.centavos <= 0) { semValor++; continue; }
    const valor = c.centavos / 100;
    if (gastos.some((g) => g.dia === dia && g.valor === valor)) aConferir++;
    comprometidos.push({ id: 'pedido:' + chave, dia, valor, cat: r.cat || 'outros', estab: r.loja });
  }
  const resumoMes = resumo(X, mes, { gastos, comprometidos });
  return { ...resumoMes, semValor, aConferir, parcial: !!(semValor || aConferir || resumoMes.divergencias.length) };
}

module.exports = { doPainel, CATEGORIAS, definir, conciliarLancamentos, resumo, planoDoMes };
