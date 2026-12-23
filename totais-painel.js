'use strict';
// f11-0: cada total de dinheiro do painel é calculado UMA vez aqui e usado igual em Hoje, Dinheiro e Casa.
// Reaproveita as contas que já existem (contas.js para "falta pagar", entradas e saldo; extras.gastos para o mês).
//  - Falta pagar: contas em aberto que vencem nos PRÓXIMOS 30 DIAS, com a prestação da casa (a mesma janela do WhatsApp e de "Hoje").
//  - Cartões: o que se paga em cada fatura (compras + parcelas do ciclo + fechada em aberto) que vence na janela ou já venceu.
//    Fatura que vence depois fica em foraDaJanela, para a tela dizer. Valor sem prova fica em aConferir, nunca vira zero.
//  - Total a pagar: Falta pagar + Cartões.
//  - Pode gastar agora: saldo em conta corrente (sem reservas) + próximo salário previsto na janela - Total a pagar.
//    Decisão-do-dono (23/12/2026): conta o próximo salário (um só, sem VR nem bonificação). Recebido, já está no saldo e sai da previsão.
//    O valor e a data dele vêm da folha de pagamento (folha.js) quando ela existe; salario.folha traz a conta.
//    Com conta ou cartão sem valor comprovado: incompleto, com os motivos; o número não é certo.
//  - Mês: Entrou (entradas do controle de contas), Saiu (gastos do mês, mesma base de "gastos por categoria"), Sobra = Entrou - Saiu.
//    mes.entradas: cada entrada que compõe o Entrou (soma = Entrou); null quando não dá para detalhar.
//  - Categorias: os mesmos gastos do mês; categorias + sem categoria = Saiu. Gasto da casa = a categoria "casa".
// Ausência não é zero: sem leitura do saldo, ou com conta sem valor, o total correspondente é null.
const HSP = require('./hora-sp');

const cent = (n) => Math.round(Number(n) * 100) / 100;
const semAcento = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const CATEGORIA_ALIAS = [
  [/^(?:mercado|supermercado|groceries|supermarket)$/, 'mercado'], [/^(?:combustivel|posto|gas stations|gasolina)$/, 'combustivel'],
  [/^(?:comida fora|restaurante|restaurants|eating out|alimentacao|food and drinks)$/, 'comida fora'],
  [/^(?:saude|farmacia|pharmacy|healthcare)$/, 'saude'], [/^(?:casa|moradia|housing)$/, 'casa'],
  [/^(?:carro|veiculo|transporte|transportation)$/, 'carro'], [/^(?:lazer|entretenimento|leisure|entertainment)$/, 'lazer'],
  [/^(?:roupas|vestuario|clothing)$/, 'roupas'], [/^(?:estudo|educacao|education)$/, 'estudo'],
  [/^(?:outros|other|sem categoria)$/, 'outros'],
];
/** Nome único de categoria (a mesma regra da lista de gastos do painel). */
const categoriaNormalizada = (c) => {
  const k = semAcento(String(c || '').trim()).replace(/\s+/g, ' ');
  return (CATEGORIA_ALIAS.find(([re]) => re.test(k)) || [null, k])[1].slice(0, 40);
};
/** Valor de um gasto: número válido ou null (valor ausente não é zero). */
const valorGasto = (v) => (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v.trim()))) &&
  Number.isFinite(Number(v)) && Number.isSafeInteger(Math.round(Number(v) * 100)) ? cent(Number(v)) : null;

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const rotuloDoMes = (mes) => MESES[Number(mes.slice(5, 7)) - 1] + ' de ' + mes.slice(0, 4);
const ateBR = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

/** Gastos do mês, por categoria, na mesma base de "Totais por categoria" da lista de gastos. */
function gastosDoMes(estado, mes) {
  const X = estado.extras || {}, limites = X.limites || {};
  const tetoDe = (cat) => {
    const k = Object.keys(limites).find((x) => categoriaNormalizada(x) === cat);
    const v = k === undefined ? null : Number(limites[k]);
    return Number.isFinite(v) && v > 0 ? cent(v) : null;
  };
  const porCat = new Map(), sem = { quantidade: 0, total: 0 };
  let semValor = 0, saiu = 0;
  for (const g of Array.isArray(X.gastos) ? X.gastos : []) {
    if (!g || typeof g !== 'object' || !String(g.dia || '').startsWith(mes + '-')) continue;
    const v = valorGasto(g.valor);
    if (v === null) { semValor++; continue; }
    const cat = categoriaNormalizada(g.cat) || 'outros';
    saiu = cent(saiu + v);
    // mesma regra do filtro "Sem categoria" da lista de gastos: "outros" que o dono ainda não confirmou
    if (cat === 'outros' && !g.confirmado) { sem.quantidade++; sem.total = cent(sem.total + v); continue; }
    porCat.set(cat, cent((porCat.get(cat) || 0) + v));
  }
  const categorias = [...porCat].map(([nome, total]) => ({ nome, total, teto: tetoDe(nome) })).sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome));
  return { categorias, semCategoria: sem, saiu, semValor };
}

/** De onde veio o Entrou, da maior para a menor. Só detalha quando a soma bate com o total; senão null. */
function entradasDoMes(c, entrou) {
  const lancadas = () => [...(c.aReceber || []), ...(c.feitas || []).filter((x) => x.tipo === 'entrada')]
    .map((x) => ({ nome: x.nome, valor: x.valor, nota: x.pago ? 'recebida' : 'prevista' }));
  const itens = (Array.isArray(c.renda) ? c.renda : lancadas())
    .map((x) => ({ nome: x.nome, valor: valorGasto(x.valor), nota: x.nota || '', ...(x.mov ? { mov: x.mov } : {}) }));
  if (entrou === null || itens.some((x) => x.valor === null) || cent(itens.reduce((s, x) => s + x.valor, 0)) !== entrou) return null;
  return itens.sort((a, b) => b.valor - a.valor);
}

const temValor = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
/** As faturas que entram na janela (ou já venceram), as que ficam fora e as que ainda não têm valor comprovado. */
function cartoesDaJanela(k, ate) {
  if (!k || !Array.isArray(k.lista)) return { lidos: false, total: null, itens: [], foraDaJanela: [], aConferir: [] };
  const itens = [], foraDaJanela = [], aConferir = [];
  const por = (x) => (x.vence && x.vence > ate ? foraDaJanela : itens).push(x); // sem vencimento lido: entra, para não esconder dívida
  for (const c of k.lista) {
    const devido = temValor(c.valorPagar) ? cent(Number(c.valorPagar)) : null, fechada = c.fechada ? cent(Number(c.fechada.falta) || 0) : 0;
    if (fechada > 0) por({ nome: c.nome, valor: fechada, vence: c.fechada.vence || c.vence || null, tipo: 'fechada' });
    if (c.aConferir || devido === null) { aConferir.push(c.nome); continue; }
    const ciclo = cent(devido - fechada);
    if (ciclo > 0) por({ nome: c.nome, valor: ciclo, vence: c.vence || null, tipo: 'aberta' });
  }
  const soma = cent(itens.reduce((s, x) => s + x.valor, 0));
  return { lidos: true, total: aConferir.length && !itens.length ? null : soma, itens, foraDaJanela, aConferir };
}

const brl = (n) => (n < 0 ? '-' : '') + 'R$ ' + Math.abs(Number(n)).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** "Quanto posso gastar?" em uma frase, com a conta inteira. Vazio quando não há número a dizer. */
function frasePodeGastar(t, leitura = '') {
  const pg = t && t.podeGastar;
  if (!pg || !temValor(pg.valor) || !temValor(pg.saldo)) return '';
  const s = pg.salario, ate = ateBR(t.faltaPagar.ate), q = t.faltaPagar.quantidade;
  const conta = `saldo em conta de ${brl(pg.saldo)}${leitura}${s ? ` + salário de ${brl(s.valor)} previsto para ${ateBR(s.data)}${s.folha && (s.folha.situacao || s.folha.menor) ? ` (${s.folha.situacao || s.folha.menor})` : ''}` : ''} − contas até ${ate} (${brl(pg.contas)}, ${q} conta${q === 1 ? '' : 's'}) − cartões (${pg.cartoes === null ? 'sem valor' : brl(pg.cartoes)})`;
  const inicio = pg.incompleto ? `Ainda não dá para dizer um número certo de quanto pode gastar: ${pg.motivos.join('; ')}. Com o que já é conhecido, daria *${brl(pg.valor)}*`
    : pg.valor < 0 ? `Não sobra para gastar agora: faltam *${brl(-pg.valor)}*` : `Você pode gastar agora *${brl(pg.valor)}*`;
  return `${inicio}: ${conta}.${s ? '' : ' Não há salário previsto até lá.'}${pg.antesDoSalario ? ` ⚠️ O dinheiro não cobre até o salário cair em ${ateBR(pg.antesDoSalario.data)}: faltam ${brl(pg.antesDoSalario.falta)}.` : ''} As reservas não entram.`;
}

/**
 * Totais únicos do painel. `agora`: Date ou ms. Sem opcoes, calcula tudo numa cópia do estado (não grava nada).
 * opcoes.contasPainel / opcoes.livre: resultados de contas.doPainel() e contas.livre() já calculados no mesmo pedido
 * (o painel passa os que já tem, para não contar duas vezes).
 */
function calcularTotais(estado, agora = new Date(), opcoes = {}) {
  const quando = agora instanceof Date ? agora : new Date(agora);
  let c = opcoes.contasPainel, livre = opcoes.livre;
  if (!c) {
    const copia = structuredClone(estado || {});
    const motor = require('./contas').criarContas({ estado: copia, salvarEstado() {} });
    c = motor.doPainel(quando);
    livre = motor.livre(c);
  }
  const t30 = (c.totais && c.totais.contasProximos30) || {};
  const lista = (Array.isArray(c.aPagar) ? c.aPagar : []).map((x) => ({ n: x.n, nome: x.nome, valor: x.valor, vence: x.data, fixo: !!x.fixo }))
    .sort((a, b) => String(a.vence).localeCompare(String(b.vence)) || (Number(a.n) || 0) - (Number(b.n) || 0));
  const total = t30.valor === undefined ? null : t30.valor;
  const faltaPagar = { total, quantidade: lista.length, ate: t30.ate || HSP.somarDias(HSP.dia(quando), 30), contas: lista };
  faltaPagar.rotulo = 'até ' + ateBR(faltaPagar.ate);
  const saldo = livre && livre.conta !== undefined && livre.conta !== null ? cent(livre.conta) : null;
  // Os grupos da tela Contas, cada um com o seu total (null quando há conta sem valor)
  const h = HSP.dia(quando), ate10 = HSP.somarDias(h, 10), grupoDe = (x) => (x.vence < h ? 'atrasadas' : x.vence <= ate10 ? 'logo' : 'depois');
  faltaPagar.grupos = [['atrasadas', 'Atrasadas'], ['logo', 'Vence até ' + ateBR(ate10)], ['depois', 'Depois, ' + faltaPagar.rotulo]].map(([chave, titulo]) => {
    const l = lista.filter((x) => grupoDe(x) === chave);
    return { chave, titulo, quantidade: l.length, total: l.every((x) => temValor(x.valor)) ? cent(l.reduce((s, x) => s + Number(x.valor), 0)) : null, contas: l.map((x) => x.n) };
  }).filter((g) => g.quantidade);
  const cartoes = cartoesDaJanela(c.cartoes, faltaPagar.ate), noCartao = cartoes.total || 0;
  const motivos = [
    ...lista.filter((x) => !temValor(x.valor)).map((x) => `${x.nome} sem valor`),
    ...(total === null && lista.every((x) => temValor(x.valor)) ? ['contas sem leitura'] : []),
    ...(cartoes.lidos ? cartoes.aConferir.map((n) => `fatura ${n} a conferir`) : ['faturas dos cartões sem leitura']),
  ];
  const totalAPagar = { contas: total, cartoes: cartoes.total, total: total === null ? null : cent(total + noCartao), ate: faltaPagar.ate, rotulo: faltaPagar.rotulo, incompleto: motivos.length > 0, motivos };
  const salario = c.proximoSalario && c.proximoSalario.valor > 0 ? { nome: c.proximoSalario.nome, valor: cent(c.proximoSalario.valor), data: c.proximoSalario.data, ...(c.proximoSalario.folha ? { folha: c.proximoSalario.folha } : {}), ...(c.proximoSalario.semFolha ? { semFolha: c.proximoSalario.semFolha } : {}) } : null;
  // o que vence antes do dia do salário tem de caber no saldo de hoje
  const vemAntes = (x) => !x.vence || (salario && x.vence < salario.data), somaAntes = (l) => l.filter(vemAntes).reduce((s, x) => s + (Number(x.valor) || 0), 0);
  const ateSalario = saldo === null || !salario ? null : cent(saldo - somaAntes(lista) - somaAntes(cartoes.itens));
  const podeGastar = {
    valor: saldo === null || total === null ? null : cent(saldo + (salario ? salario.valor : 0) - totalAPagar.total), saldo, salario, contas: total, cartoes: cartoes.total,
    incompleto: totalAPagar.incompleto, motivos, antesDoSalario: ateSalario !== null && ateSalario < 0 ? { falta: cent(-ateSalario), data: salario.data } : null,
  };

  const mesAtual = HSP.dia(quando).slice(0, 7);
  const g = gastosDoMes(estado || {}, mesAtual);
  const entrou = Number.isFinite(Number(c.entradas)) ? cent(c.entradas) : null;
  const casa = g.categorias.find((x) => x.nome === 'casa');
  return {
    atualizadoEm: quando.getTime(),
    faltaPagar,
    cartoes,
    totalAPagar,
    podeGastar,
    mes: { mes: mesAtual, rotulo: rotuloDoMes(mesAtual), entrou, saiu: g.saiu, sobra: entrou === null ? null : cent(entrou - g.saiu), gastosSemValor: g.semValor, entradas: entradasDoMes(c, entrou) },
    categorias: g.categorias,
    semCategoria: g.semCategoria,
    gastoCasa: casa ? casa.total : 0,
  };
}

module.exports = { calcularTotais, frasePodeGastar, categoriaNormalizada, valorGasto };
