'use strict';
// Livro consolidado do painel (P1/M03): junta extrato do banco, compras no cartão, gastos anotados e notas
// sem contar o mesmo dinheiro duas vezes. Tudo em CENTAVOS INTEIROS. Cada indicador devolve os ids dos
// lançamentos que o compõem, para o painel abrir o registro de origem.
// Sem rede, sem estado e sem gravação: recebe os dados prontos e devolve novas estruturas. Testado em teste-p1.js.
//
// O que NÃO entra no total de receitas e despesas (e aparece em `fora`, com o motivo):
//   entre-contas  Pix/TED entre as próprias contas (saída e entrada de mesmo valor em outra conta, em até 36 h)
//   aplicacao     aplicação e resgate (dinheiro que só mudou de lugar)
//   fatura        pagamento de fatura de cartão: o gasto já foi contado na compra (regime de competência).
//                 Se o extrato não traz as compras do cartão, o pagamento volta a contar (aviso 'fatura-sem-compras')
//   duplicada     gasto/nota ligado a outro registro que já foi contado (mesmo pluggyId, vínculo ou documento)
//   sem-valor     a fonte não trouxe valor: vira "desconhecido" e marca o total como parcial, nunca zero
const fluxo = require('./fluxo');
const { numeroOuNull, piorEstado } = require('./procedencia');
const rotuloTransferenciaPropria = (t) => /same person transfer|entre contas|mesma titularidade|transferencia entre contas/.test(norm((t.category || '') + ' ' + (t.description || ''))) && !/pagamento|fatura/.test(norm(t.description || ''));

const MS_DIA = 86400000;

/** Reais ("12.5", 12.5) → centavos inteiros. Ausente, vazio ou ilegível → null (nunca 0). */
function paraCentavos(v) {
  const n = numeroOuNull(v);
  if (n === null) return null;
  const c = Math.round(n * 100 + (n < 0 ? -1e-9 : 1e-9));
  return Number.isSafeInteger(c) ? c : null;
}
/** Centavos → texto "R$ 1.234,56" (para mensagens e testes; a tela formata com Intl). */
function formatarCentavos(c) {
  if (c == null) return 'não disponível';
  const neg = c < 0, a = Math.abs(c), reais = Math.trunc(a / 100), cents = String(a % 100).padStart(2, '0');
  return `${neg ? '−' : ''}R$ ${String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${cents}`;
}
const dia = (d) => String(d || '').slice(0, 10);
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Lançamentos do extrato (Pluggy) → entradas do livro. Conta corrente e cartão ficam distintos. */
function doBanco(trs, { meus = [], nossos = [] } = {}) {
  const todas = Array.isArray(trs) ? trs.filter((t) => t && typeof t === 'object') : [];
  // o mesmo ID repetido na leitura é o mesmo lançamento: o primeiro conta, os outros ficam listados como duplicada
  const primeiros = new Set(fluxo.unicosPorId(todas));
  const lista = todas.filter((t) => primeiros.has(t));
  const repetidos = todas.filter((t) => !primeiros.has(t));
  const saques = fluxo.saquesDoCartao(todas);
  // Salário e VR só por evidência de origem (mesma regra do Banco, fluxo.entradaPropria); nome próprio sozinho não classifica.
  const salarioPorEvidencia = (t) => !!fluxo.entradaPropria({ t, em: new Date(t.date).getTime(), v: Math.abs(Number(t.amount) || 0) }, saques);
  const contas = lista.filter((t) => t.contaTipo !== 'CREDIT');
  const classes = new Map(fluxo.classificar(contas, { meus, nossos }).map((x) => [x.t, x.classe]));
  const saida = [...lista.map((t) => [t, false]), ...repetidos.map((t) => [t, true])].map(([t, repetido], i) => {
    const cartao = t.contaTipo === 'CREDIT';
    const bruto = numeroOuNull(t.amount);
    const base = bruto === null ? null : Math.abs(paraCentavos(bruto));
    let entra = t.type === 'CREDIT' || (t.type !== 'DEBIT' && bruto !== null && bruto > 0);
    if (cartao && bruto !== null && bruto < 0 && t.type !== 'DEBIT') entra = true; // crédito/estorno na fatura
    if (cartao && bruto !== null && bruto < 0 && t.type === 'DEBIT') entra = true;
    const texto = fluxo.tipoPorTexto(t);
    let classe = cartao ? (texto === 'estorno' || entra ? 'estorno' : null) : classes.get(t) || null;
    const proprio = rotuloTransferenciaPropria(t);
    const evidenciaSalario = !cartao && entra && salarioPorEvidencia(t);
    if (!cartao && (proprio || fluxo.saqueRecarga({ t, em: new Date(t.date).getTime(), v: Math.abs(Number(t.amount) || 0) }, saques)) && !evidenciaSalario) classe = 'entre';
    else if (!cartao && classe === 'minha' && !evidenciaSalario) classe = 'entre';
    else if (!cartao && classe === 'minha' && entra && evidenciaSalario) classe = 'receita';
    const m = t.creditCardMetadata || {};
    let fora = null;
    if (!cartao) {
      if (classe === 'entre') fora = 'entre-contas';
      else if (classe === 'aplicacao') fora = 'aplicacao';
      else if (classe === 'fatura') fora = 'fatura';
    } else if (texto === 'fatura' || /pagamento recebido(?! via estorno)|\b(pgto|pagto|pagamento)\.? ?(de |via )?boleto|total da fatura anterior/.test(norm(t.description))) fora = 'fatura';
    if (base === null) fora = 'sem-valor';
    if (repetido) fora = 'duplicada';
    const natureza = cartao
      ? (texto === 'estorno' || (entra && classe === 'estorno') ? 'estorno' : fora === 'fatura' ? 'pagamento_fatura' : 'compra_credito')
      : classe === 'entre' ? 'transferencia_propria'
        : classe === 'aplicacao' ? 'aplicacao_resgate'
          : classe === 'fatura' ? 'pagamento_fatura'
            : texto === 'estorno' || classe === 'estorno' ? 'estorno'
              : entra && /pix parcelado|emprestimo|financiamento/.test(norm(t.description + ' ' + (t.category || ''))) && !evidenciaSalario ? 'emprestimo_recebido'
                : entra ? (evidenciaSalario ? 'salario' : 'receita_externa') : 'despesa';
    return {
      id: 'b:' + (t.id || t.pluggyId || i) + (repetido ? '#repetido' + i : ''), fonte: cartao ? 'cartao' : 'banco', pluggyId: repetido ? null : t.id || t.pluggyId || null, duplicaDe: repetido ? 'b:' + t.id : undefined,
      data: dia(t.date), centavos: base === null ? null : (entra ? base : -base),
      descricao: encurtar(t.description).slice(0, 120), conta: encurtar(t.conta || t.accountName).slice(0, 40), contaId: t.accountId || null,
      categoria: categoriaPt(t.category).slice(0, 40), classe: classe || (entra ? 'entrada' : 'saida'), natureza,
      parcela: Number(m.totalInstallments) > 1 ? { n: Number(m.installmentNumber) || null, de: Number(m.totalInstallments), compra: dia(m.purchaseDate) || null } : null,
      fora, procedencia: base === null ? 'desconhecido' : 'real',
    };
  });
  return saida;
}

const CATEGORIAS_PT = { electronics: 'Eletrônicos', pharmacy: 'Farmácia', 'gas stations': 'Posto de combustível', clothing: 'Roupas', shopping: 'Compras', 'online shopping': 'Compras online', groceries: 'Mercado', 'food and drinks': 'Alimentação', 'eating out': 'Restaurantes', 'food delivery': 'Entrega de comida', transportation: 'Transporte', 'taxi and ride-hailing': 'Aplicativo de transporte', 'gas stations': 'Combustível', services: 'Serviços', 'digital services': 'Serviços digitais', 'video streaming': 'Streaming', 'music streaming': 'Streaming', healthcare: 'Saúde', pharmacy: 'Farmácia', utilities: 'Contas de casa', electricity: 'Energia', water: 'Água', telecommunications: 'Telefone e internet', internet: 'Internet', mobile: 'Celular', housing: 'Moradia', rent: 'Aluguel', education: 'Educação', travel: 'Viagem', leisure: 'Lazer', entertainment: 'Lazer', clothing: 'Vestuário', transfers: 'Transferências', 'transfer - pix': 'Pix', 'same person transfer': 'Entre contas', 'credit card payment': 'Pagamento de fatura', investments: 'Investimentos', income: 'Renda', salary: 'Salário', taxes: 'Impostos', 'bank fees': 'Tarifas bancárias', insurance: 'Seguro', 'loans and financing': 'Empréstimos e financiamentos', other: 'Outros' };
const categoriaPt = (c) => CATEGORIAS_PT[String(c || '').trim().toLowerCase()] || String(c || '');
const encurtar = (s) => String(s || '').replace(/^compra (no|de) (d[eé]bito|cr[eé]dito)\s*\|\s*/i, '').replace(/\s*-?\s*[aà] vista sem juros\s*-\s*(visa|master(card)?|elo)\s*$/i, '').replace(/nu pagamentos.*institui.*$/i, 'Nubank').replace(/Nu Pagamentos( S\.?\s?A\.?)?(\s*-\s*Institui[cç][^|]*?(?=$|\s-\s))?/gi, 'Nubank').replace(/\s*-\s*Institui[cç][^-|]*$/i, '');

/** Gastos anotados (estado.extras.gastos): do banco, de nota ou à mão. Valor positivo = saída, como a tela de Gastos mostra. */
function doGastos(gastos) {
  const lista = Array.isArray(gastos) ? gastos.filter((g) => g && typeof g === 'object') : [];
  return lista.map((g, i) => {
    const c = paraCentavos(g.valor);
    return {
      id: 'g:' + (g.id != null ? g.id : i), fonte: g.nota ? 'nota' : g.banco ? 'gasto-banco' : 'manual', pluggyId: g.pluggyId || null,
      vinculo: g.vinculo && typeof g.vinculo === 'object' ? String(g.vinculo.id || '') || null : g.vinculo ? String(g.vinculo) : null,
      documento: g.documento ? String(g.documento) : null,
      data: dia(g.dia), centavos: c === null ? null : -c, descricao: String(g.desc || g.estab || '').slice(0, 120),
      estab: String(g.estab || g.loja || '').slice(0, 80), conta: '', cartao: String(g.cartao || '').slice(0, 30),
      categoria: String(g.cat || '').slice(0, 40), classe: c !== null && c < 0 ? 'estorno' : 'saida', parcela: null,
      fora: c === null ? 'sem-valor' : null, procedencia: c === null ? 'desconhecido' : 'real', confirmado: !!g.confirmado,
    };
  });
}

/**
 * Junta as duas origens sem repetir:
 *  - gasto do banco com o mesmo pluggyId de um lançamento do extrato: conta uma vez (o do extrato manda; o gasto traz a categoria);
 *  - nota ou gasto ligado por vínculo/documento a outro que já entrou: marcado `duplicada`;
 *  - nada é adivinhado por valor parecido: parecidos só ganham `possivelDuplicata` e continuam contando.
 */
function consolidar({ trs = [], gastos = [], meus = [], nossos = [] } = {}) {
  const banco = doBanco(trs, { meus, nossos }), anotados = doGastos(gastos);
  const porPluggy = new Map(banco.filter((b) => b.pluggyId).map((b) => [String(b.pluggyId), b]));
  const vistosVinculo = new Map(), vistosDoc = new Map();
  const avisos = [];
  for (const g of anotados) {
    const par = g.pluggyId ? porPluggy.get(String(g.pluggyId)) : null;
    if (par) {
      g.fora = g.fora || 'duplicada'; g.duplicaDe = par.id;
      if (g.categoria && !par.categoria) par.categoria = g.categoria;
      if (g.estab) par.estab = g.estab;
      par.ligados = [...(par.ligados || []), g.id];
      continue;
    }
    for (const [chave, mapa] of [[g.vinculo, vistosVinculo], [g.documento, vistosDoc]]) {
      if (!chave || g.fora) continue;
      const antes = mapa.get(chave);
      if (antes) { g.fora = 'duplicada'; g.duplicaDe = antes.id; antes.ligados = [...(antes.ligados || []), g.id]; }
      else mapa.set(chave, g);
    }
  }
  const todos = [...banco, ...anotados];
  // O pagamento de fatura só fica fora da competência quando há compras comprovadas do MESMO cartão.
  // Um cartão sem compras lidas (ou um pagamento sem cartão identificável) não pode sumir em silêncio.
  const cartoesComCompras = new Map();
  for (const x of banco) if (x.fonte === 'cartao' && !x.fora && x.centavos !== null && x.centavos !== 0) {
    const nome = norm(x.conta || '');
    if (nome) { const atual = cartoesComCompras.get(nome) || { nome: x.conta, ids: [], datas: [] }; atual.ids.push(x.id); atual.datas.push(x.data); cartoesComCompras.set(nome, atual); }
  }
  const faturas = todos.filter((x) => x.fora === 'fatura');
  const semCompras = [], coberturaParcial = [], semComprasNoPeriodo = [];
  for (const x of faturas) {
    const texto = norm(x.descricao + ' ' + (x.conta || ''));
    // vale por cartão E período: só cobre se o MESMO cartão tem compras até a data do pagamento, nas últimas 9 semanas (um ciclo e a folga do vencimento)
    const noPeriodo = (n) => { const lim = Date.parse(x.data) - 63 * MS_DIA; return cartoesComCompras.get(n).datas.some((d) => d <= x.data && Date.parse(d) >= lim); };
    const nomeados = [...cartoesComCompras.keys()].filter((n) => n.length >= 3 && texto.includes(n)).sort((a, b) => b.length - a.length);
    const cartao = nomeados.find(noPeriodo);
    if (!cartao && nomeados.length) { x.fora = null; x.coberturaFatura = 'sem_compras_no_periodo'; x.cartaoCoberto = null; semComprasNoPeriodo.push(x.id); continue; }
    if (cartao) { x.coberturaFatura = 'compras_do_mesmo_cartao'; x.cartaoCoberto = cartoesComCompras.get(cartao).nome; continue; }
    if (!cartoesComCompras.size) {
      x.fora = null; x.coberturaFatura = 'sem_compras'; semCompras.push(x.id);
    } else {
      // Há compras de outro cartão, mas este pagamento não prova qual cartão cobriu: mantém explícito (cobertura parcial).
      x.fora = null; x.coberturaFatura = 'parcial_incerta'; coberturaParcial.push(x.id);
    }
  }
  if (semCompras.length) avisos.push({ tipo: 'fatura-sem-compras', ids: semCompras, cobertura: 'ausente' });
  if (semComprasNoPeriodo.length) avisos.push({ tipo: 'fatura-cobertura-parcial', ids: semComprasNoPeriodo, cobertura: 'parcial', nota: 'o cartão deste pagamento não tem compras lidas no período; o valor não foi removido da competência' });
  if (coberturaParcial.length) avisos.push({ tipo: 'fatura-cobertura-parcial', ids: coberturaParcial, cobertura: 'parcial', nota: 'não há compras lidas do cartão deste pagamento; o valor não foi removido da competência' });
  // parecidos (mesmo valor e dia, fontes diferentes, sem ligação): avisa, não remove
  const contando = todos.filter((x) => !x.fora && x.centavos !== null);
  const chaves = new Map();
  for (const x of contando) {
    const k = `${x.data}|${x.centavos}`;
    chaves.set(k, [...(chaves.get(k) || []), x]);
  }
  for (const grupo of chaves.values()) {
    const fontes = new Set(grupo.map((x) => x.fonte === 'cartao' ? 'banco' : x.fonte === 'gasto-banco' ? 'banco' : x.fonte));
    if (grupo.length > 1 && fontes.size > 1) {
      for (const x of grupo) x.possivelDuplicata = grupo.filter((y) => y !== x).map((y) => y.id);
      avisos.push({ tipo: 'possivel-duplicata', ids: grupo.map((x) => x.id), centavos: grupo[0].centavos, data: grupo[0].data });
    }
  }
  todos.sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(a.id).localeCompare(String(b.id)));
  return { lancamentos: todos, avisos };
}

/** Os filtros do painel: período, origem, conta/cartão, estabelecimento, categoria, classe e texto. */
function filtrar(lancs, f = {}) {
  const de = /^\d{4}-\d{2}-\d{2}$/.test(String(f.de || '')) ? f.de : '', ate = /^\d{4}-\d{2}-\d{2}$/.test(String(f.ate || '')) ? f.ate : '';
  const q = norm(f.q).slice(0, 60), conta = norm(f.conta).slice(0, 40), cartao = norm(f.cartao).slice(0, 40), estab = norm(f.estab).slice(0, 60), cat = norm(f.categoria).slice(0, 40);
  const ids = f.ids instanceof Set ? f.ids : null;
  return lancs.filter((x) => {
    if (ids && !ids.has(x.id)) return false;
    if (de && x.data < de) return false;
    if (ate && x.data > ate) return false;
    if (f.fonte && x.fonte !== f.fonte) return false;
    if (f.classe && x.classe !== f.classe) return false;
    if (f.fora === 'sim' && !x.fora) return false;
    if (f.fora === 'nao' && x.fora) return false;
    if (conta && !norm(x.conta).includes(conta)) return false;
    if (cartao && !(x.fonte === 'cartao' ? norm(x.conta) : norm(x.cartao)).includes(cartao)) return false;
    if (estab && !norm(x.estab || x.descricao).includes(estab)) return false;
    if (cat && !norm(x.categoria).includes(cat)) return false;
    if (q && !norm([x.descricao, x.estab, x.conta, x.categoria].join(' ')).includes(q)) return false;
    return true;
  });
}

/**
 * Totais do período em centavos, cada um com os ids que o compõem.
 * `parcial` = há lançamentos sem valor: o total existe, mas está incompleto e a tela precisa dizer.
 */
function resumir(lancs) {
  const sub = (fn) => { const ids = [], t = { centavos: 0, ids }; for (const x of lancs) if (!x.fora && x.centavos !== null && fn(x)) { t.centavos += x.centavos; ids.push(x.id); } return t; };
  const emprestimos = sub((x) => x.natureza === 'emprestimo_recebido' && x.centavos > 0);
  const receitas = sub((x) => x.centavos > 0 && x.classe !== 'estorno' && x.natureza !== 'emprestimo_recebido');
  const despesasBrutas = sub((x) => x.centavos < 0 && x.classe !== 'estorno');
  const estornos = sub((x) => x.classe === 'estorno');
  // estorno (compra devolvida) tem o sinal oposto ao da despesa e a reduz; ficam juntos para o painel mostrar a compra e a devolução
  const despesas = { centavos: despesasBrutas.centavos + estornos.centavos, ids: [...despesasBrutas.ids, ...estornos.ids] };
  const semValor = lancs.filter((x) => x.centavos === null).map((x) => x.id);
  const fora = {};
  for (const x of lancs) if (x.fora && x.fora !== 'sem-valor' && x.centavos !== null) { const f = (fora[x.fora] = fora[x.fora] || { centavos: 0, ids: [] }); f.centavos += x.centavos; f.ids.push(x.id); }
  for (const f of Object.values(fora)) f.quantidade = f.ids.length;
  const entradas = receitas.centavos, saidas = despesas.centavos;
  // Visão caixa: dinheiro que efetivamente passou nas contas, incluindo pagamento de fatura (competência só reconhece a compra).
  const caixaItens = lancs.filter((x) => x.centavos !== null && x.fonte === 'banco' && !['entre-contas', 'aplicacao', 'duplicada', 'sem-valor'].includes(x.fora));
  const caixa = {
    entradas: { centavos: caixaItens.filter((x) => x.centavos > 0).reduce((s, x) => s + x.centavos, 0), ids: caixaItens.filter((x) => x.centavos > 0).map((x) => x.id) },
    saidas: { centavos: caixaItens.filter((x) => x.centavos < 0).reduce((s, x) => s + x.centavos, 0), ids: caixaItens.filter((x) => x.centavos < 0).map((x) => x.id) },
  };
  caixa.saldo = { centavos: caixa.entradas.centavos + caixa.saidas.centavos, ids: [...caixa.entradas.ids, ...caixa.saidas.ids] };
  const pagamentosFatura = lancs.filter((x) => x.natureza === 'pagamento_fatura' && x.centavos !== null);
  const comprasCartao = lancs.filter((x) => x.fonte === 'cartao' && x.natureza === 'compra_credito' && x.centavos !== null && !x.fora);
  const ponte = {
    comprasCartao: { centavos: comprasCartao.reduce((s, x) => s + x.centavos, 0), quantidade: comprasCartao.length, ids: comprasCartao.map((x) => x.id) },
    pagamentosFatura: { centavos: pagamentosFatura.reduce((s, x) => s + x.centavos, 0), quantidade: pagamentosFatura.length, ids: pagamentosFatura.map((x) => x.id) },
    nota: 'caixa inclui pagamentos de fatura; competência conta compras do cartão e estornos uma vez; pagamento sem compras do mesmo cartão permanece explícito',
  };
  return {
    receitas, despesas: { centavos: despesas.centavos, ids: despesas.ids }, despesasBrutas, saldo: { centavos: entradas + saidas, ids: [...receitas.ids, ...despesas.ids] },
    estornos, emprestimos, caixa, ponte, fora, parcial: semValor.length > 0, semValor,
    procedencia: piorEstado(lancs.map((x) => x.procedencia)),
  };
}

/** Ids que compõem um indicador do resumo ('receitas', 'despesas', 'estornos', 'saldo', 'fora:<motivo>', 'sem-valor'). null se não existe. */
function idsDoIndicador(resumo, indicador) {
  const k = String(indicador || '');
  if (k === 'sem-valor') return new Set(resumo.semValor);
  if (k.startsWith('fora:')) { const f = resumo.fora[k.slice(5)]; return f ? new Set(f.ids) : new Set(); }
  if (['receitas', 'despesas', 'estornos', 'saldo'].includes(k)) return new Set(resumo[k].ids);
  return null;
}

/** Ordenação e página sobre o resultado já filtrado. */
function paginar(lancs, { ordem = 'data-desc', pagina = 1, por = 50 } = {}) {
  const ord = {
    'data-desc': (a, b) => String(b.data).localeCompare(String(a.data)) || String(a.id).localeCompare(String(b.id)),
    'data-asc': (a, b) => String(a.data).localeCompare(String(b.data)) || String(a.id).localeCompare(String(b.id)),
    'valor-desc': (a, b) => Math.abs(b.centavos ?? -1) - Math.abs(a.centavos ?? -1) || String(a.id).localeCompare(String(b.id)),
    'valor-asc': (a, b) => Math.abs(a.centavos ?? Infinity) - Math.abs(b.centavos ?? Infinity) || String(a.id).localeCompare(String(b.id)),
  }[ordem] || null;
  const lista = [...lancs].sort(ord || ((a, b) => String(b.data).localeCompare(String(a.data))));
  const porPagina = Math.min(200, Math.max(1, Math.trunc(Number(por)) || 50));
  const paginas = Math.max(1, Math.ceil(lista.length / porPagina));
  const p = Math.min(paginas, Math.max(1, Math.trunc(Number(pagina)) || 1));
  return { itens: lista.slice((p - 1) * porPagina, p * porPagina), total: lista.length, pagina: p, paginas, porPagina, ordem: ord ? ordem : 'data-desc' };
}

/**
 * Parcelas futuras de compras parceladas no cartão, a partir de n/de das parcelas já lançadas.
 * São ESTIMATIVAS (procedencia 'estimado'): o banco só confirma a parcela quando ela entra na fatura.
 * Cada compra aparece uma vez (a parcela de maior número lançada manda); não repete parcela que já foi lançada.
 */
function parcelasFuturas(lancs, { ate = null, hoje = new Date().toISOString().slice(0, 10) } = {}) {
  const grupos = new Map();
  for (const x of lancs) {
    if (!x.parcela || x.parcela.n == null || x.centavos === null || x.fora) continue;
    const chave = [x.conta, norm(x.descricao).replace(/\s*\d+\s*\/\s*\d+\s*$/, ''), x.parcela.compra || '', x.parcela.de, Math.abs(x.centavos)].join('|');
    const g = grupos.get(chave) || { itens: [], porN: new Map() };
    g.itens.push(x);
    const n = x.parcela.n, lista = g.porN.get(n) || [];
    lista.push(x); g.porN.set(n, lista);
    grupos.set(chave, g);
  }
  const saida = [];
  for (const g of grupos.values()) {
    const x = g.itens.reduce((a, b) => (b.parcela.n > a.parcela.n ? b : a));
    // duas compras legítimas e idênticas no mesmo dia/cartão aparecem repetidas por ID, não somem por aparência
    const vezes = Math.max(1, ...[...g.porN.values()].map((l) => l.length));
    const [a, m, d] = x.data.split('-').map(Number);
    if (!a || !m) continue;
    for (let k = 1; x.parcela.n + k <= x.parcela.de; k++) {
      const alvo = new Date(Date.UTC(a, m - 1 + k, 1)), ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
      const data = `${alvo.getUTCFullYear()}-${String(alvo.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d || 1, ultimo)).padStart(2, '0')}`;
      if (data <= hoje || (ate && data > ate)) continue;
      for (let copia = 0; copia < vezes; copia++) {
        saida.push({ id: `p:${x.id}:${x.parcela.n + k}${vezes > 1 ? ':' + (copia + 1) : ''}`, fonte: 'projecao', origem: x.id, data, centavos: x.centavos, descricao: x.descricao, conta: x.conta,
          categoria: x.categoria, classe: 'saida', parcela: { n: x.parcela.n + k, de: x.parcela.de, compra: x.parcela.compra || null }, fora: null, procedencia: 'estimado',
          ...(vezes > 1 ? { copia: copia + 1, copias: vezes } : {}) });
      }
    }
  }
  return saida.sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));
}

/**
 * Conciliação: cada conta a pagar/receber (lançamento de contas.js) procura o lançamento do extrato com o mesmo valor
 * e data até `janelaDias` de distância, sem reaproveitar um lançamento já conciliado. Contas não entram nos totais.
 * Resultado por conta: 'conciliada' (com o id do extrato), 'paga-sem-extrato', 'aberta' ou 'sem-valor'.
 */
function conciliarContas(contas, lancs, { janelaDias = 3 } = {}) {
  const livres = lancs.filter((x) => x.fonte === 'banco' && !x.fora && x.centavos !== null);
  const usados = new Set();
  return (Array.isArray(contas) ? contas : []).filter((c) => c && typeof c === 'object').map((c) => {
    const valor = paraCentavos(c.valor);
    const base = { id: 'c:' + (c.id != null ? c.id : c.n), tipo: c.tipo === 'receita' ? 'receita' : 'despesa', nome: String(c.nome || '').slice(0, 80), data: dia(c.data), centavos: valor, pago: !!c.pago, estimado: !!c.estimado };
    if (valor === null) return { ...base, situacao: 'sem-valor', procedencia: 'desconhecido' };
    const alvo = base.tipo === 'receita' ? valor : -valor, t = Date.parse(base.data + 'T12:00:00');
    const par = Number.isFinite(t) ? livres.filter((x) => !usados.has(x.id) && x.centavos === alvo && Math.abs(Date.parse(x.data + 'T12:00:00') - t) <= janelaDias * MS_DIA)
      .sort((a, b) => Math.abs(Date.parse(a.data + 'T12:00:00') - t) - Math.abs(Date.parse(b.data + 'T12:00:00') - t))[0] : null;
    if (par && base.pago) { usados.add(par.id); return { ...base, situacao: 'conciliada', extratoId: par.id, procedencia: c.estimado ? 'estimado' : 'real' }; }
    return { ...base, situacao: base.pago ? 'paga-sem-extrato' : 'aberta', procedencia: c.estimado ? 'estimado' : 'real' };
  });
}

module.exports = { paraCentavos, formatarCentavos, doBanco, doGastos, consolidar, filtrar, resumir, idsDoIndicador, paginar, parcelasFuturas, conciliarContas };
