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
const ehPagamento = (d) => /pagamento|pagto|pgto/.test(semAcento(d));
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
  const partes = String(desc || '').split(/\s{2,}/)[0].replace(/^\s*(pg|pdv|pag)\s*\*/i, '').split('*').map((x) => x.trim()).filter(Boolean);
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
  return trs.filter((t) => soDia(t.date) > fechou && Number(t.amount) && !ehParcelada(t) && !ehPagamento(t.description) && !ehFaturaAnterior(t))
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
  for (const c of creditos.filter((c) => ehPagamento(c.desc) && c.data > fechou)) {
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

/** Separa as compras listadas do ajuste: compras + ajuste = o valor que o provedor mostra para a fatura aberta. */
function extratoAberto(itens, aVista) {
  const soma = (a) => cent(a.reduce((s, x) => s + x.valor, 0));
  const ordena = (a) => [...a].sort((x, y) => y.data.localeCompare(x.data) || y.valor - x.valor);
  // crédito sem a compra na lista: uns bancos já descontaram do saldo, outros ainda não. Fica o jeito que chega mais perto do banco.
  const soCompras = itens.filter((x) => x.valor > 0), todas = ordena(itens), compras = Math.abs(aVista - soma(soCompras)) < Math.abs(aVista - soma(todas)) ? ordena(soCompras) : todas;
  const ajuste = cent(aVista - soma(compras));
  return { compras, ajuste: Math.abs(ajuste) < 0.005 ? 0 : ajuste };
}

/** conta = conta CREDIT da Pluggy; faturas = /bills; trs = transações dela. */
function montarCartao({ nome, conta, faturas = [], trs = [], hoje }) {
  const ultima = [...faturas].filter((f) => f.dueDate).sort((a, b) => soDia(b.dueDate).localeCompare(soDia(a.dueDate)))[0] || null;
  let vence = ultima ? soDia(ultima.dueDate) : soDia((conta.creditData || {}).balanceDueDate);
  const fechou = ultima ? soDia(ultima.billClosingDate) || somaDias(soDia(ultima.dueDate), -10) : vence ? somaDias(vence, -10) : somaMeses(hoje, -1);
  const creditos = trs.filter((t) => ehCredito(t)).map((t) => ({ id: t.id, desc: t.description, valor: cent(Math.abs(Number(t.amount))), data: soDia(t.date) }));
  const fechada = lerFechada(ultima, fechou, creditos);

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
    const voltou = creditos.some((c) => c.data >= g.compra && (ehPagamento(c.desc)
      ? c.data <= fechou && Math.abs(c.valor - resta) < 0.05 && faltam < g.total                          // pagou o que faltava antes da hora
      : c.valor >= resta - 1 && semAcento(c.desc).replace(/[^a-z0-9]/g, '').startsWith(g.loja.replace(/[^a-z0-9]/g, '').slice(0, 10)))); // compra cancelada
    if (voltou) continue;
    parcelas.push({ nome: nomeLoja(g.desc), valor, numero: cobradas + 1, total: g.total, faltam, resta, compra: g.compra, fim: vence ? somaMeses(vence, faltam - 1).slice(0, 7) : null, cartao: nome });
  }
  parcelas.sort((a, b) => b.valor - a.valor);

  // ciclo aberto: compras e créditos depois do fechamento, descontando as compras que foram canceladas
  const abertos = itensAbertos(trs, fechou), cancelados = paresCancelados(abertos), restantes = abertos.filter((x) => !cancelados.has(x));
  const somaAberta = cent(restantes.reduce((s, x) => s + x.valor, 0));
  const saldo = cent(conta.balance), restaTudo = cent(parcelas.reduce((s, p) => s + p.resta, 0)), somaParcelas = cent(parcelas.reduce((s, p) => s + p.valor, 0));
  const faltaFechada = fechada ? fechada.falta : 0;
  // dois jeitos de o banco informar o saldo: com todas as parcelas futuras (Caixa) ou só com a fatura aberta. O que
  // chega mais perto do que as transações mostram é o que vale; o resto vira ajuste, para a tela mostrar a diferença.
  const comParcelas = cent(saldo - restaTudo - faltaFechada), semParcelas = cent(saldo - somaParcelas - faltaFechada);
  const aVista = restaTudo > 0 && Math.abs(semParcelas - somaAberta) < Math.abs(comParcelas - somaAberta) ? semParcelas : comParcelas;
  const { compras: lista, ajuste } = extratoAberto(restantes, aVista);
  const somaCompras = cent(lista.reduce((s, x) => s + x.valor, 0));
  const fim = parcelas.map((p) => p.fim).filter(Boolean).sort().pop() || null;

  return {
    nome, aVista, vence: vence || null, fecha, fechada, parcelas, compras: lista, ajuste,
    // a mesma leitura, separada por ciclo, para a tela não misturar fatura aberta, fechada e parceladas
    ciclos: {
      aberta: { valor: aVista, fecha: fecha || null, vence: vence || null, itens: lista.length, ajuste },
      fechada: fechada ? { valor: fechada.falta, total: fechada.total, pago: fechada.pago, fecha: fechada.fecha, vence: fechada.vence } : null,
      parcelas: { valor: somaParcelas, quantidade: parcelas.length, fim },
    },
    // de onde veio o valor da fatura aberta e quanto o banco ainda não detalhou
    conferencia: {
      saldoProvedor: saldo, parcelasFuturas: restaTudo, faturaFechadaEmAberto: faltaFechada,
      faturaAberta: aVista, somaCompras, diferenca: ajuste, bate: Math.abs(ajuste) < 0.005,
      saldoIncluiParcelas: aVista === comParcelas,
    },
  };
}

module.exports = { montarCartao, nomeLoja, somaMeses };
