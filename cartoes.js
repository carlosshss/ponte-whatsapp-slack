'use strict';
/**
 * Cartões como a pessoa vê: quanto já tem na próxima fatura, sem as parceladas, e cada compra parcelada à parte.
 * Entra o que a Pluggy devolve (conta, faturas, transações) e sai um resumo. Sem rede e sem estado: testado em teste.js.
 *
 * O saldo do cartão na Pluggy é o limite usado: inclui TODAS as parcelas que ainda faltam e a fatura fechada que não foi
 * paga. Por isso: à vista em aberto = saldo - parcelas que faltam - fatura fechada em aberto.
 *
 * Cada valor vem com a conta feita (`conferencia`): o que o provedor mostra, o que as compras listadas somam e a
 * diferença. Assim a tela consegue dizer "o banco ainda não detalhou" em vez de esconder o número atrás do outro.
 */
const cent = (n) => Math.round((Number(n) || 0) * 100) / 100;
const soDia = (x) => String(x || '').slice(0, 10);
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const p2 = (n) => String(n).padStart(2, '0');
const ehEstorno = (t) => String((t || {}).operationType || '').toUpperCase() === 'ESTORNO' || /estorno/.test(semAcento((t || {}).description));
const ehPagamentoDeFatura = (t) => {
  if (!t || ehEstorno(t)) return false;
  const d = semAcento(t.description), op = String(t.operationType || '').toUpperCase(), cat = semAcento(t.category);
  if (op === 'PAGAMENTO_FATURA' || /credit card payment/.test(cat)) return true;
  return /(pagamento|pgto\.?|pagto\.?)\s+(de\s+|da\s+)?fatura|fatura de cartao|^pagamento recebido|^pagamento efetuado|total da fatura anterior|pgto\.? ?boleto/.test(d);
};
const ehCredito = (t) => t.type === 'CREDIT' || Number(t.amount) < 0;
const ehParcelada = (t) => Number((t.creditCardMetadata || {}).totalInstallments) > 1;
const ehFaturaAnterior = (t) => /fatura anterior/.test(semAcento(t.description));
const chaveLoja = (s) => semAcento(s).replace(/[^a-z0-9]/g, '').slice(0, 10);

/** "2026-11-30" + 1 mês = "2026-12-30"; dia que não existe vira o último do mês. */
function somaMeses(iso, n) {
  const [a, m, d] = iso.split('-').map(Number);
  const ultimo = new Date(a, m - 1 + n + 1, 0);
  return `${ultimo.getFullYear()}-${p2(ultimo.getMonth() + 1)}-${p2(Math.min(d, ultimo.getDate()))}`;
}
function somaDias(iso, n) {
  const [a, m, d] = iso.split('-').map(Number), x = new Date(a, m - 1, d + n);
  return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`;
}

/** "MERCADOLIVRE*GRANDERIO" → "Mercado Livre · Granderio". */
function nomeLoja(desc) {
  const partes = String(desc || '').split(/\s{2,}/)[0]
    .replace(/^\s*pagamento\s+recebido\s+via\s+estorno\s*[-–—:]?\s*/i, '')
    .replace(/^\s*estorno\s*[-–—:]?\s*/i, '')
    .replace(/^\s*(pg|pdv|pag)\s*\*/i, '').split('*').map((x) => x.trim()).filter(Boolean);
  const bonito = (s) => (/^mercado ?livre$/i.test(s) ? 'Mercado Livre' : s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()));
  return [...new Set(partes.map(bonito))].join(' · ').slice(0, 50) || 'Compra parcelada';
}

/** Junta as parcelas da mesma compra (loja, data da compra, quantidade e valor parecido). */
function compras(trs) {
  const grupos = [];
  for (const t of trs) {
    const m = t.creditCardMetadata || {}, n = Number(m.installmentNumber), total = Number(m.totalInstallments), valor = Math.abs(Number(t.amount) || 0);
    if (!(total > 1) || !(n >= 1) || !valor || t.type === 'CREDIT' || Number(t.amount) < 0) continue;
    const loja = semAcento(t.description).replace(/\s+/g, ' ').trim(), compra = soDia(m.purchaseDate) || somaMeses(soDia(t.date), 1 - n);
    let g = grupos.find((x) => x.loja === loja && x.compra === compra && x.total === total && Math.abs(x.valor - valor) < 1);
    if (!g) { g = { loja, desc: t.description, compra, total, valor, trs: [] }; grupos.push(g); }
    g.trs.push({ n, data: soDia(t.date), valor, certa: t.status === 'POSTED' });
  }
  return grupos;
}

/** As compras e os créditos do ciclo aberto (depois do último fechamento), sem as parceladas e sem pagamento de fatura. */
function itensAbertos(trs, fechou) {
  return trs.filter((t) => soDia(t.date) > fechou && Number(t.amount) && !ehParcelada(t) && !ehPagamentoDeFatura(t) && !ehFaturaAnterior(t))
    .map((t) => {
      const credito = ehCredito(t);
      return { id: t.id, nome: nomeLoja(String(t.description).replace(/\s+BR(\s+-.*)?$/, '')), data: soDia(t.date), valor: cent((credito ? -1 : 1) * Math.abs(Number(t.amount))) };
    });
}

/** Compra cancelada no mesmo ciclo: some a compra e o crédito que a desfez. */
function paresCancelados(itens) {
  const fora = new Set();
  for (const c of itens.filter((x) => x.valor < 0)) {
    const compra = itens.find((x) => !fora.has(x) && x.valor > 0 && Math.abs(x.valor + c.valor) < 0.005 && chaveLoja(x.nome) === chaveLoja(c.nome));
    if (compra) { fora.add(compra); fora.add(c); }
  }
  return fora;
}

/** Pagamentos de fatura que saíram do extrato do banco (ex.: "Fatura de cartão de crédito - Pagamento de fatura"). */
function pagamentosDeFaturaNoExtrato(trs = []) {
  return (trs || []).filter((t) => t && Number(t.amount) < 0 && !ehEstorno(t) && /fatura/.test(semAcento(t.description)) && ehPagamentoDeFatura(t))
    .map((t) => ({ valor: cent(Math.abs(Number(t.amount))), data: soDia(t.date) }))
    .sort((a, b) => a.data.localeCompare(b.data));
}

/**
 * Fatura fechada: total, pago e o que falta. O banco às vezes demora a ligar o pagamento à fatura (aí ele aparece
 * como crédito no extrato); o mesmo pagamento nos dois lugares não conta duas vezes. Estorno não é pagamento: fica
 * no ciclo aberto como crédito, que é onde o banco costuma abater.
 */
function lerFechada(ultima, fechou, creditos) {
  if (!ultima || !(Number(ultima.totalAmount) > 0)) return null;
  const total = cent(ultima.totalAmount);
  const naFatura = (ultima.payments || []).map((p) => cent(Number(p.amount) || 0)).filter((v) => v > 0);
  const repetidos = [...naFatura];
  let avulsos = 0;
  for (const c of creditos.filter((c) => c.pagamento && c.data > fechou)) {
    const i = repetidos.findIndex((v) => Math.abs(v - c.valor) < 0.005);
    if (i >= 0) repetidos.splice(i, 1); else avulsos += c.valor; // o mesmo pagamento nos dois lugares: não soma de novo
  }
  const pago = cent(Math.min(total, cent(naFatura.reduce((s, v) => s + v, 0)) + avulsos)), falta = cent(Math.max(0, total - pago));
  return {
    total, pago, falta: falta < 1 ? 0 : falta,
    fecha: soDia(ultima.billClosingDate) || (ultima.dueDate ? somaDias(soDia(ultima.dueDate), -10) : null),
    vence: soDia(ultima.dueDate) || null,
  };
}

/**
 * Pagamentos feitos na fatura ainda aberta. O pagamento pode aparecer só no extrato da conta (débito) ou só no cartão
 * (Pix vindo de outro banco): junta os dois sem contar o mesmo duas vezes, tira os que a fatura fechada já lista e os que
 * ainda faltavam para quitá-la. O que sobra abateu o ciclo aberto.
 */
function pagamentosAntecipados({ extrato, noCartao, daFatura, fechou, fechada }) {
  if (!fechou || (fechada && fechada.falta !== 0)) return [];
  const perto = (a, b) => Math.abs(a.valor - b.valor) < 0.005 && Math.abs(new Date(a.data) - new Date(b.data)) <= 7 * 86400000;
  const retirar = (lista, p) => {
    const i = lista.map((q, n) => [n, q]).filter(([, q]) => perto(q, p)).sort((a, b) => Math.abs(new Date(a[1].data) - new Date(p.data)) - Math.abs(new Date(b[1].data) - new Date(p.data)))[0];
    if (i) lista.splice(i[0], 1);
    return !!i;
  };
  const soNoCartao = [...noCartao];
  for (const p of extrato) retirar(soNoCartao, p);
  const todos = [...extrato.map((p) => ({ ...p, origem: 'extrato' })), ...soNoCartao.map((p) => ({ ...p, origem: 'cartao' }))].sort((a, b) => a.data.localeCompare(b.data));
  const listados = daFatura.map((q) => ({ ...q }));
  const livres = todos.filter((p) => !retirar(listados, p) && p.data > fechou);
  // a fatura fechada pode estar paga por um pagamento que o provedor ainda não ligou a ela: esse não é antecipado
  let falta = fechada ? cent(fechada.total - fechada.pagoNaFatura) : 0;
  const o = [];
  for (const p of livres) {
    const usa = falta >= 1 ? Math.min(falta, p.valor) : 0;
    falta = cent(falta - usa);
    if (p.valor - usa >= 0.005) o.push({ valor: cent(p.valor - usa), data: p.data, origem: p.origem });
  }
  return o;
}

/** Separa as compras listadas do ajuste: compras + ajuste = o valor que o provedor mostra para a fatura aberta. */
function extratoAberto(itens, aVista, antecipado = 0) {
  const soma = (a) => cent(a.reduce((s, x) => s + x.valor, 0));
  const ordena = (a) => [...a].sort((x, y) => y.data.localeCompare(x.data) || y.valor - x.valor);
  // crédito sem a compra na lista: uns bancos já descontaram do saldo, outros ainda não. Fica o jeito que chega mais perto do banco.
  const soCompras = itens.filter((x) => x.valor > 0), todas = ordena(itens);
  // já bate com o saldo: nada a explicar. Senão, compara com o saldo de antes dos pagamentos antecipados.
  const bate = [soCompras, todas].some((a) => Math.abs(aVista - soma(a)) < 0.005), alvo = bate ? aVista : cent(aVista + antecipado);
  const compras = Math.abs(alvo - soma(soCompras)) < Math.abs(alvo - soma(todas)) ? ordena(soCompras) : todas;
  const ajuste = cent(aVista - soma(compras));
  return { compras, ajuste: Math.abs(ajuste) < 0.005 ? 0 : ajuste };
}

const numero = (v) => (typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'string' && /^\s*-?\d+(?:\.\d+)?\s*$/.test(v) ? Number(v) : null);
const primeiroNumero = (lista) => { for (const x of lista) { const n = numero(x); if (n !== null) return n; } return null; };

/** Valor da fatura aberta informado explicitamente pelo provedor (não inferido por proximidade). */
function totalAbertoExplicito(conta, faturas, hoje) {
  const cd = (conta && conta.creditData) || {};
  const direto = primeiroNumero([conta && conta.faturaAberta, conta && conta.openBillAmount, conta && conta.totalFaturaAberta, conta && conta.balanceDue, cd.faturaAberta, cd.openBillAmount, cd.balanceDue]);
  if (direto !== null) return { valor: cent(direto), origem: 'explicito', fonte: 'conta.faturaAberta/creditData', incluiParcelas: null, asOf: conta && conta.asOf || null };
  // Uma fatura ainda aberta (vencimento e fechamento à frente do dia) traz o total do ciclo; diferente do extrato,
  // ela já inclui as parcelas que entram nessa fatura. O total informado é preservado, sem somar de novo.
  const aberta = (faturas || []).filter((f) => f && f.dueDate && f.totalAmount != null && String(f.status || '').toUpperCase() !== 'CLOSED')
    .filter((f) => {
      const venc = soDia(f.dueDate), fech = soDia(f.billClosingDate);
      if (String(f.status || '').toUpperCase() === 'OPEN') return true;
      return !f.payments && venc >= hoje && (!fech || fech >= hoje);
    })
    .sort((a, b) => soDia(a.dueDate).localeCompare(soDia(b.dueDate)))[0];
  if (aberta) return { valor: cent(aberta.totalAmount), origem: 'explicito', fonte: 'fatura aberta ' + (aberta.id || soDia(aberta.dueDate)), incluiParcelas: true, asOf: aberta.updatedAt || null, fatura: aberta };
  return null;
}

/** conta = conta CREDIT da Pluggy; faturas = /bills; trs = transações dela. */
function montarCartao({ nome, conta, faturas = [], trs = [], hoje, pagamentos = [] }) {
  const contaSegura = conta && typeof conta === 'object' ? conta : {};
  const explicito = totalAbertoExplicito(contaSegura, faturas, hoje);
  const faturasFechadas = explicito && explicito.fatura ? faturas.filter((f) => f !== explicito.fatura) : faturas;
  const ultima = [...faturasFechadas].filter((f) => f && f.dueDate).sort((a, b) => soDia(b.dueDate).localeCompare(soDia(a.dueDate)))[0] || null;
  let vence = ultima ? soDia(ultima.dueDate) : soDia((contaSegura.creditData || {}).balanceDueDate);
  const fechou = ultima ? soDia(ultima.billClosingDate) || somaDias(soDia(ultima.dueDate), -10) : vence ? somaDias(vence, -10) : somaMeses(hoje, -1);
  const creditos = trs.filter((t) => ehCredito(t)).map((t) => ({ id: t.id, desc: t.description, valor: cent(Math.abs(Number(t.amount))), data: soDia(t.date), pagamento: ehPagamentoDeFatura(t) }));
  const fechada = lerFechada(ultima, fechou, creditos);
  const pagamentosFechados = [];
  for (const f of faturas) for (const pg of ((f && f.payments) || [])) {
    const valor = cent(Number(pg.amount) || 0);
    if (valor > 0) pagamentosFechados.push({ valor, data: soDia(pg.paymentDate || f.dueDate) });
  }
  const pagamentosExtrato = (pagamentos || []).map((p) => ({ valor: cent(Number((p && (p.valor ?? p.amount)) || 0)), data: soDia((p && (p.data ?? p.date)) || '') }))
    .filter((p) => p.valor > 0 && p.data).sort((a, b) => a.data.localeCompare(b.data));
  // sem nenhuma fatura lida não dá para saber qual delas o crédito do cartão pagou
  const noCartao = ultima ? creditos.filter((c) => c.pagamento && c.data > fechou && c.valor > 0).map(({ valor, data }) => ({ valor, data })) : [];
  const pagoNaFatura = cent((ultima && ultima.payments || []).reduce((s, p) => s + Math.max(0, cent(p.amount)), 0));
  const antecipados = pagamentosAntecipados({ extrato: pagamentosExtrato, noCartao, daFatura: pagamentosFechados, fechou, fechada: fechada && { ...fechada, pagoNaFatura } });
  const pagamentoAntecipadoBruto = cent(antecipados.reduce((s, p) => s + p.valor, 0));

  // a próxima fatura é a que ainda vai fechar; se a última fatura lida é velha, anda junto com o vencimento
  let avancos = 0;
  if (vence) { if (ultima) vence = somaMeses(vence, 1); while (vence < hoje) { vence = somaMeses(vence, 1); avancos += 1; } }
  const fecha = ultima ? somaMeses(fechou, 1 + avancos) : null;

  const parcelas = [];
  for (const g of compras(trs)) {
    const maior = Math.max(...g.trs.map((t) => t.n)), ult = g.trs.filter((t) => t.n === maior).sort((a, b) => b.data.localeCompare(a.data))[0];
    if (maior >= g.total && ult.data <= fechou) continue;                                   // acabou (ou foi antecipada inteira)
    const cobradas = Math.max(0, ...g.trs.filter((t) => t.data <= fechou).map((t) => t.n)); // já entraram em fatura fechada
    const vezes = Math.max(1, ...[...new Set(g.trs.map((t) => t.n))].map((n) => g.trs.filter((t) => t.n === n && t.certa).length)); // duas compras iguais no mesmo dia
    const faltam = g.total - cobradas, valor = cent(ult.valor * vezes), resta = cent(valor * faltam);
    if (ult.data <= fechou && somaDias(somaMeses(ult.data, 1), 10) < hoje) continue;        // o banco parou de cobrar
    const voltou = creditos.some((c) => c.data >= g.compra && (c.pagamento
      ? c.data <= fechou && Math.abs(c.valor - resta) < 0.05 && faltam < g.total                          // pagou o que faltava antes da hora
      : c.valor >= resta - 1 && semAcento(c.desc).replace(/[^a-z0-9]/g, '').startsWith(g.loja.replace(/[^a-z0-9]/g, '').slice(0, 10)))); // compra cancelada
    if (voltou) continue;
    parcelas.push({
      nome: nomeLoja(g.desc), valor, numero: cobradas + 1, total: g.total, faltam, resta,
      futuras: cent(resta - valor), parcelasRestantes: faltam, parcelasDepois: Math.max(0, faltam - 1), pagas: Math.max(0, cobradas),
      nestaFatura: true, status: 'nesta_fatura', dataCompra: g.compra,
      vencimento: vence || null, fechamento: null, compra: g.compra,
      fim: vence ? somaMeses(vence, faltam - 1).slice(0, 7) : null, cartao: nome,
    });
  }
  parcelas.sort((a, b) => b.valor - a.valor);

  // ciclo aberto: compras e créditos depois do fechamento, descontando as compras que foram canceladas
  const abertos = itensAbertos(trs, fechou), cancelados = paresCancelados(abertos), restantes = abertos.filter((x) => !cancelados.has(x));
  const somaAberta = cent(restantes.reduce((s, x) => s + x.valor, 0));
  const saldoLido = numero(contaSegura.balance), saldo = saldoLido === null ? null : cent(saldoLido);
  const restaTudo = cent(parcelas.reduce((s, p) => s + p.resta, 0)), somaParcelas = cent(parcelas.reduce((s, p) => s + p.valor, 0));
  const faltaFechada = fechada ? fechada.falta : 0;
  // Sem total explícito, o saldo do provedor é usado como DERIVADO só quando há um número positivo confiável.
  // Saldo ausente, zero ambíguo (com parcelas/compras) ou leitura parcial nunca vira crédito fictício.
  const ambiguo = saldo === null || (saldo === 0 && (restaTudo > 0 || somaAberta > 0 || somaParcelas > 0));
  let aVista, ajuste, lista, origemFatura, parcial = false, motivoParcial = null, incluiParcelas = null;
  if (explicito) {
    const total = explicito.valor;
    // Quando a fatura aberta explícita já inclui as parcelas do ciclo, elas ficam só informativas.
    const baseCompras = explicito.incluiParcelas ? cent(total - somaParcelas - faltaFechada) : total;
    origemFatura = 'explicito'; incluiParcelas = explicito.incluiParcelas;
    if (explicito.incluiParcelas && baseCompras < 0) {
      // o total informado é menor que as parcelas que ele deveria conter: a subtração não prova crédito.
      // Preserva o total informado e deixa a parte das compras "a conferir", nunca negativa.
      lista = [...restantes].sort((x, y) => y.data.localeCompare(x.data) || y.valor - x.valor);
      aVista = null; ajuste = null; parcial = true; motivoParcial = 'total informado menor que as parcelas do ciclo';
    } else {
      const r = extratoAberto(restantes, baseCompras);
      lista = r.compras; ajuste = r.ajuste; aVista = baseCompras;
    }
  } else if (ambiguo) {
    lista = [...restantes].sort((x, y) => y.data.localeCompare(x.data) || y.valor - x.valor);
    aVista = null; ajuste = null; origemFatura = 'desconhecido'; parcial = true;
    motivoParcial = saldo === null ? 'saldo do cartão não informado' : (saldo === 0 ? 'saldo zero ambíguo com parcelas/compras' : 'saldo negativo sem crédito comprovado');
  } else {
    // dois jeitos de o banco informar o saldo: com todas as parcelas futuras (Caixa) ou só com a fatura aberta.
    // O que chega mais perto do que as transações mostram é o que vale, mas fica marcado como derivado.
    const comParcelas = cent(saldo - restaTudo - faltaFechada), semParcelas = cent(saldo - somaParcelas - faltaFechada);
    const escolhido = restaTudo > 0 && Math.abs(semParcelas - somaAberta) < Math.abs(comParcelas - somaAberta) ? semParcelas : comParcelas;
    origemFatura = 'derivado'; incluiParcelas = escolhido === comParcelas;
    if (escolhido < 0 && Math.abs(escolhido - saldo) > 0.005) {
      // só o saldo negativo do próprio provedor é crédito; negativo vindo de subtração de parcelas fica "a conferir"
      lista = [...restantes].sort((x, y) => y.data.localeCompare(x.data) || y.valor - x.valor);
      aVista = null; ajuste = null; origemFatura = 'desconhecido'; parcial = true; motivoParcial = 'valor derivado negativo descartado';
    } else {
      const r = extratoAberto(restantes, escolhido, pagamentoAntecipadoBruto);
      lista = r.compras; ajuste = r.ajuste; aVista = escolhido;
    }
  }
  const somaCompras = cent(lista.reduce((s, x) => s + x.valor, 0));
  const pagamentoAntecipado = origemFatura === 'derivado' && !parcial && aVista !== null && ajuste ? pagamentoAntecipadoBruto : 0;
  const pagamentosDoCiclo = pagamentoAntecipado ? antecipados : [];
  const comprasNaoDetalhadas = aVista === null ? null : cent(aVista - somaCompras + pagamentoAntecipado);
  // o que ainda não tem explicação depois de descontar os pagamentos vistos
  const semExplicacao = pagamentoAntecipado ? comprasNaoDetalhadas : ajuste || 0;
  const fim = parcelas.map((p) => p.fim).filter(Boolean).sort().pop() || null;
  const creditoComprovado = saldo !== null && saldo < 0 && origemFatura !== 'desconhecido' ? cent(-saldo) : 0;
  // Quanto pagar deste ciclo. O total explícito que já inclui parcelas entra uma única vez; nos demais casos,
  // a fatura aberta (à vista) + parcelas do ciclo são somadas só porque são verbas diferentes.
  const abertaCiclo = explicito ? explicito.valor : (aVista === null ? null : cent(aVista + somaParcelas));
  const valorPagar = cent(Math.max(0, abertaCiclo || 0) + faltaFechada);
  const totalDevido = valorPagar;
  const origem = explicito ? 'explicito' : parcial ? 'desconhecido' : origemFatura;
  const valores = {
    faturaAberta: { valor: aVista, centavos: aVista === null ? null : Math.round(aVista * 100), origem, fonte: explicito ? explicito.fonte : 'conta.balance (derivado)', asOf: explicito ? explicito.asOf : (contaSegura.asOf || null), incluiParcelas: explicito ? explicito.incluiParcelas : incluiParcelas, parcial, motivo: motivoParcial },
    totalDevido: { valor: totalDevido, origem, moeda: 'BRL', centavos: totalDevido === null ? null : Math.round(totalDevido * 100) },
    valorPagar: { valor: valorPagar, centavos: valorPagar === null || valorPagar === undefined ? null : Math.round(valorPagar * 100), origem, parcial },
    comprasCiclo: { valor: somaAberta, quantidade: restantes.length },
    parcelasCiclo: { valor: somaParcelas, quantidade: parcelas.length, informativo: true },
    parcelasFuturas: { valor: cent(restaTudo - somaParcelas), quantidade: parcelas.reduce((s, p) => s + Math.max(0, p.faltam - 1), 0) },
    faturaFechadaEmAberto: { valor: faltaFechada, total: fechada ? fechada.total : 0, pago: fechada ? fechada.pago : 0 },
    creditoComprovado: { valor: creditoComprovado, abateDoDevido: false },
    pagamentoAntecipado: { valor: pagamentoAntecipado, origem: pagamentosDoCiclo.some((p) => p.origem === 'cartao') ? 'extrato do banco e lançamentos do cartão' : 'extrato do banco', quantidade: pagamentosDoCiclo.length },
    comprasNaoDetalhadas: { valor: comprasNaoDetalhadas },
    diferencaNaoConciliada: { valor: Math.abs(semExplicacao), sinal: semExplicacao < 0 ? 'abatida_sem_prova' : semExplicacao > 0 ? 'nao_detalhada' : 'nenhuma', explicada: !parcial && !semExplicacao },
  };

  return {
    nome, aVista, vence: vence || null, fecha, fechada, parcelas, compras: lista, ajuste,
    valores, totalDevido, valorPagar, parcial, motivoParcial, creditoComprovado: valores.creditoComprovado.valor,
    // a mesma leitura, separada por ciclo, para a tela não misturar fatura aberta, fechada e parceladas
    ciclos: {
      aberta: { valor: aVista, fecha: fecha || null, vence: vence || null, itens: lista.length, ajuste },
      fechada: fechada ? { valor: fechada.falta, total: fechada.total, pago: fechada.pago, fecha: fechada.fecha, vence: fechada.vence } : null,
      parcelas: { valor: somaParcelas, quantidade: parcelas.length, fim, futuras: cent(parcelas.reduce((s, p) => s + (p.futuras || 0), 0)) },
    },
    // de onde veio o valor da fatura aberta e quanto o banco ainda não detalhou
    conferencia: {
      saldoProvedor: saldo, parcelasFuturas: restaTudo, faturaFechadaEmAberto: faltaFechada,
      faturaAberta: aVista, somaCompras, diferenca: ajuste, bate: ajuste !== null && Math.abs(ajuste) < 0.005,
      saldoIncluiParcelas: incluiParcelas === true, origem, parcial, motivo: motivoParcial,
      creditoComprovado: valores.creditoComprovado.valor, diferencaNaoConciliada: valores.diferencaNaoConciliada.valor,
      pagamentoAntecipado, pagamentosAntecipados: pagamentosDoCiclo, comprasNaoDetalhadas,
    },
  };
}

module.exports = { montarCartao, nomeLoja, somaMeses, pagamentosDeFaturaNoExtrato, ehPagamentoDeFatura };
