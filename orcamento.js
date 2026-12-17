'use strict';
// R21 (T-0235): orçamento doméstico e planejamento mensal. Previsto/comprometido/realizado/
// restante por mês e categoria com a MESMA regra de cálculo; despesa que aparece em duas
// fontes conta uma vez (divergência fica visível); plano do mês ordena por urgência e marca
// valor pendente quando não há preço. Nada aqui substitui dinheiro real em conta.

const moeda = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const CATEGORIAS = ['alimentacao', 'higiene', 'limpeza', 'pet', 'manutencao', 'utilidades', 'outros'];
// Identificadores comprovados: pluggyId ou id. Sem id, a assinatura dia|valor|estabelecimento é só um alerta de possível duplicidade entre fontes.
const chaveLanc = (l) => l.pluggyId ? 'p:' + String(l.pluggyId) : l.id != null ? 'id:' + l.id : null;
const assinaturaLanc = (l) => String(l.dia || '') + '|' + String(Number(l.valor)) + '|' + String(l.estab || '').toLowerCase().trim();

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

/** Deduplica lançamentos comprovadamente iguais; divergências e possíveis repetições sem id ficam à vista. */
function conciliarLancamentos(listas = {}) {
  const vistos = new Map(), duplicados = [], divergencias = [], ambiguos = [];
  let semValor = 0;
  const semIdPorAssinatura = new Map();
  for (const [fonte, itens] of Object.entries(listas || {})) {
    for (const l of itens || []) {
      const valorOk = l && l.valor !== null && l.valor !== undefined && l.valor !== '' && Number.isFinite(Number(l.valor));
      if (!valorOk) { semValor++; continue; }
      const k = chaveLanc(l);
      if (k) {
        if (vistos.has(k)) {
          const origem = vistos.get(k);
          if (Number(origem.valor) !== Number(l.valor)) divergencias.push({ chave: k, fontes: [origem.fonte, fonte], valores: [origem.valor, l.valor] });
          else duplicados.push({ chave: k, fonte });
          continue;
        }
        vistos.set(k, { ...l, fonte });
        continue;
      }
      // Sem id: a mesma compra repetida no mesmo dia e estabelecimento é legítima na mesma fonte,
      // mas entre fontes diferentes vira "a conferir" em vez de somar ou apagar por conta própria.
      const sig = assinaturaLanc(l);
      const anterior = semIdPorAssinatura.get(sig);
      if (anterior && anterior.fonte !== fonte) {
        ambiguos.push({ chave: sig, fontes: [anterior.fonte, fonte], valores: [anterior.valor, l.valor] });
        continue;
      }
      if (!anterior) semIdPorAssinatura.set(sig, { fonte, valor: l.valor });
      vistos.set('sem-id:' + fonte + ':' + sig + ':' + (vistos.size + 1), { ...l, fonte });
    }
  }
  return { unicos: [...vistos.values()], duplicados, divergencias, ambiguos, semValor };
}

/** Resumo do mês: previsto, comprometido (pedido feito ainda não entregue), realizado e restante. */
function resumo(X, mes, { gastos = [], comprometidos = [] } = {}) {
  const previstos = (X.orcamentos && X.orcamentos[mes]) || {};
  const doMes = (l) => String(l.dia || '').slice(0, 7) === mes;
  const conc = conciliarLancamentos({ banco: (gastos || []).filter(doMes), pedido: (comprometidos || []).filter(doMes) });
  const porCat = new Map();
  for (const l of conc.unicos) {
    const cat = CATEGORIAS.includes(l.cat) ? l.cat : 'outros';
    const linha = porCat.get(cat) || { categoria: cat, definido: false, previsto: 0, comprometido: 0, realizado: 0 };
    // Sinal preservado: valor negativo em gasto é devolução/estorno e reduz o realizado;
    // pedido pendente entra como comprometido e pedido já pago entra como realizado pelo chamador.
    if (l.fonte === 'pedido') linha.comprometido += Number(l.valor);
    else linha.realizado += Number(l.valor);
    porCat.set(cat, linha);
  }
  const linhas = [...new Set([...Object.keys(previstos), ...porCat.keys()])].map((cat) => {
    const linha = porCat.get(cat) || { categoria: cat, comprometido: 0, realizado: 0 };
    const pago = moeda(linha.realizado), comprometido = moeda(linha.comprometido);
    const definido = Object.prototype.hasOwnProperty.call(previstos, cat);
    const previsto = definido ? moeda(Number(previstos[cat]) || 0) : 0;
    return { ...linha, definido, previsto, comprometido, realizado: pago,
      pago, conhecido: moeda(pago + comprometido),
      // sem previsto definido não existe "restante"; zero cadastrado é diferente de indefinido
      restante: definido ? moeda(previsto - linha.comprometido - linha.realizado) : 0 };
  }).sort((a, b) => a.categoria.localeCompare(b.categoria, 'pt-BR'));
  const previsto = moeda(linhas.reduce((s, l) => s + l.previsto, 0)), comprometido = moeda(linhas.reduce((s, l) => s + l.comprometido, 0));
  const pago = moeda(linhas.reduce((s, l) => s + l.realizado, 0));
  return { mes, linhas, total: {
    previsto, comprometido, realizado: pago, pago, conhecido: moeda(pago + comprometido),
    restante: moeda(linhas.reduce((s, l) => s + l.restante, 0)) },
    duplicadosIgnorados: conc.duplicados.length, divergencias: conc.divergencias, ambiguos: conc.ambiguos, semValor: conc.semValor || 0 };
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

function doPainel(estado, mes, agora = Date.now(), { comPorMes = true } = {}) {
  const r = doPainelMes(estado, mes, agora);
  if (!comPorMes) return r;
  const meses = new Set([mes]);
  for (const m of Object.keys(estado.extras?.orcamentos || {})) meses.add(m);
  for (const g of estado.extras?.gastos || []) if (/^\d{4}-\d{2}/.test(String(g && g.dia))) meses.add(String(g.dia).slice(0, 7));
  const porMes = {};
  for (const m of [...meses].sort().slice(-12)) if (m !== mes) porMes[m] = doPainelMes(estado, m, agora);
  return { ...r, porMes };
}
function doPainelMes(estado, mes, agora = Date.now()) {
  const X = estado.extras || {}, comprometidos = [];
  const fontes = new Map(require('./compras-financeiro').fontesFinanceiras(estado).map((f) => [f.id, f]));
  let semValor = 0, aConferir = 0, excluidosSemDataOuValor = 0;
  const excluidosPorMotivo = {};
  const gastos = [];
  for (const g of X.gastos || []) {
    if (!g || typeof g !== 'object') { semValor++; excluidosSemDataOuValor++; excluidosPorMotivo.sem_data_ou_valor = (excluidosPorMotivo.sem_data_ou_valor || 0) + 1; continue; }
    const dia = String(g.dia || '');
    const valorOk = g.valor !== null && g.valor !== undefined && g.valor !== '' && Number.isFinite(Number(g.valor));
    const valor = valorOk ? Number(g.valor) : NaN;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !valorOk) {
      semValor++; excluidosSemDataOuValor++;
      const motivo = !/^\d{4}-\d{2}-\d{2}$/.test(dia) ? 'sem_data' : 'sem_valor';
      excluidosPorMotivo[motivo] = (excluidosPorMotivo[motivo] || 0) + 1;
      continue;
    }
    // Escopo Casa: só entra gasto sem área marcada (histórico doméstico) ou marcado explicitamente como casa.
    if (g.area && String(g.area).toLowerCase() !== 'casa') { excluidosPorMotivo.outra_area = (excluidosPorMotivo.outra_area || 0) + 1; continue; }
    if (!dia.startsWith(mes + '-')) continue;
    gastos.push({ ...g, valor });
  }
  const etapas = require('./compras-entregas');
  const pagosDoPedido = [];
  const vistos = new Set();
  for (const pedido of estado.compras?.pedidos || []) for (const r of pedido.registros || []) {
    if (r.situacao !== 'anotado') continue;
    const etapa = etapas.etapaDe(r, agora).etapa;
    const chave = JSON.stringify([r.loja, r.numero || r.id || pedido.id]);
    if (vistos.has(chave)) continue;
    const c = r.comprovantes?.compra;
    const dia = c?.dia || (Number.isFinite(r.em) ? require('./hora-sp').dia(r.em) : null);
    const vinculo = fontes.get(r.vinculos?.compra?.id) || fontes.get(r.vinculos?.nota?.id);
    if (vinculo) {
      vistos.add(chave);
      if (c && vinculo.centavos !== c.centavos) aConferir++;
      continue;
    }
    if (!dia || !/^\d{4}-\d{2}-\d{2}$/.test(dia) || !Number.isFinite(c?.centavos) || c.centavos <= 0) {
      vistos.add(chave);
      semValor++; excluidosSemDataOuValor++;
      excluidosPorMotivo.pedido_sem_data_ou_valor = (excluidosPorMotivo.pedido_sem_data_ou_valor || 0) + 1;
      continue;
    }
    if (dia && !dia.startsWith(mes + '-')) continue;
    if (!['pago', 'separando', 'enviado', 'desconhecida'].includes(etapa)) continue;
    vistos.add(chave);
    const valor = c.centavos / 100;
    if (gastos.some((g) => g.dia === dia && g.valor === valor)) aConferir++;
    if (etapa === 'pago' || etapa === 'desconhecida') pagosDoPedido.push({ id: 'pedido:' + chave, dia, valor, cat: r.cat || 'outros', estab: r.loja });
    else comprometidos.push({ id: 'pedido:' + chave, dia, valor, cat: r.cat || 'outros', estab: r.loja });
  }
  const todosGastos = [...gastos, ...pagosDoPedido];
  const resumoMes = resumo(X, mes, { gastos: todosGastos, comprometidos });
  const ambiguos = (resumoMes.ambiguos || []).length;
  // Rastreabilidade: composição de Outros, por fonte e exclusões sem esconder lançamento.
  const doMes = (x) => String(x.dia || '').startsWith(mes + '-');
  const detalheOutros = [
    ...todosGastos.filter((g) => doMes(g) && (!CATEGORIAS.includes(g.cat) || g.cat === 'outros')).map((g) => ({
      origem: g.nota ? 'nota' : g.banco ? 'banco' : 'manual', fonte: g.nota ? 'nota fiscal' : g.banco ? 'banco' : 'anotado à mão',
      dia: g.dia, valor: moeda(Number(g.valor)), estab: g.estab || g.desc || '', id: g.id ?? null, cat: g.cat || 'outros',
    })),
    ...comprometidos.filter((g) => doMes(g) && (!CATEGORIAS.includes(g.cat) || g.cat === 'outros')).map((g) => ({
      origem: 'pedido', fonte: 'pedido', dia: g.dia, valor: moeda(Number(g.valor)), estab: g.estab || '', id: g.id ?? null, cat: g.cat || 'outros',
    })),
  ].sort((a, b) => a.dia.localeCompare(b.dia));
  const porFonte = {};
  const addFonte = (fonte, valor) => { const f = porFonte[fonte] = porFonte[fonte] || { n: 0, total: 0 }; f.n++; f.total = moeda(f.total + Number(valor)); };
  for (const g of todosGastos.filter(doMes)) addFonte(g.nota ? 'nota' : g.banco ? 'banco' : 'manual', g.valor);
  for (const g of comprometidos.filter(doMes)) addFonte('pedido', g.valor);
  return { ...resumoMes, semValor, aConferir: aConferir + ambiguos, ambiguos: resumoMes.ambiguos || [],
    excluidosSemDataOuValor, excluidosPorMotivo, detalheOutros, porFonte,
    parcial: !!(semValor || aConferir || ambiguos || resumoMes.divergencias.length) };
}

module.exports = { doPainel, CATEGORIAS, definir, conciliarLancamentos, resumo, planoDoMes };
