'use strict';
/**
 * Cartões como a pessoa vê: quanto já tem na próxima fatura, sem as parceladas, e cada compra parcelada à parte.
 * Entra o que a Pluggy devolve (conta, faturas, transações) e sai um resumo. Sem rede e sem estado: testado em teste.js.
 *
 * O saldo do cartão na Pluggy é o limite usado: inclui TODAS as parcelas que ainda faltam e a fatura fechada que não foi
 * paga. Por isso: à vista em aberto = saldo - parcelas que faltam - fatura fechada em aberto.
 */
const cent = (n) => Math.round((Number(n) || 0) * 100) / 100;
const soDia = (x) => String(x || '').slice(0, 10);
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const p2 = (n) => String(n).padStart(2, '0');
const ehPagamento = (d) => /pagamento|pagto|pgto/.test(semAcento(d));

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

/** conta = conta CREDIT da Pluggy; faturas = /bills; trs = transações dela. */
function montarCartao({ nome, conta, faturas = [], trs = [], hoje }) {
  const ultima = [...faturas].filter((f) => f.dueDate).sort((a, b) => soDia(b.dueDate).localeCompare(soDia(a.dueDate)))[0] || null;
  let vence = ultima ? soDia(ultima.dueDate) : soDia((conta.creditData || {}).balanceDueDate);
  const fechou = ultima ? soDia(ultima.billClosingDate) || somaDias(soDia(ultima.dueDate), -10) : vence ? somaDias(vence, -10) : somaMeses(hoje, -1);
  const creditos = trs.filter((t) => t.type === 'CREDIT' || Number(t.amount) < 0).map((t) => ({ desc: t.description, valor: Math.abs(Number(t.amount)), data: soDia(t.date) }));

  let fechada = null;
  if (ultima && Number(ultima.totalAmount) > 0) {
    const total = cent(ultima.totalAmount);
    const naFatura = (ultima.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const depois = creditos.filter((c) => ehPagamento(c.desc) && c.data > fechou).reduce((s, c) => s + c.valor, 0); // alguns bancos demoram a ligar o pagamento à fatura
    const falta = cent(Math.max(0, total - Math.max(naFatura, depois)));
    fechada = { total, vence: soDia(ultima.dueDate), falta: falta < 1 ? 0 : falta };
  }
  // a próxima fatura é a que ainda vai fechar
  if (vence) { if (ultima) vence = somaMeses(vence, 1); while (vence < hoje) vence = somaMeses(vence, 1); }
  const fecha = ultima ? somaMeses(fechou, 1) : null;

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

  const saldo = cent(conta.balance), restaTudo = cent(parcelas.reduce((s, p) => s + p.resta, 0));
  let aVista = cent(saldo - restaTudo - (fechada ? fechada.falta : 0));
  if (aVista < 0) { // este banco não põe as parcelas futuras no saldo: soma as compras depois do fechamento
    aVista = cent(Math.max(0, trs.filter((t) => soDia(t.date) > fechou && !(Number((t.creditCardMetadata || {}).totalInstallments) > 1) && !ehPagamento(t.description) && !/fatura anterior/.test(semAcento(t.description)))
      .reduce((s, t) => s + (t.type === 'CREDIT' ? -1 : 1) * Math.abs(Number(t.amount) || 0), 0)));
  }
  return { nome, aVista, vence: vence || null, fecha, fechada, parcelas, ...extratoAberto(trs, fechou, aVista) };
}

/** As compras que formam o valor à vista. ajuste = o que falta (ou sobra) para a soma das compras dar o valor do banco. */
function extratoAberto(trs, fechou, aVista) {
  const l = trs.filter((t) => soDia(t.date) > fechou && Number(t.amount) && !(Number((t.creditCardMetadata || {}).totalInstallments) > 1) && !ehPagamento(t.description) && !/fatura anterior/.test(semAcento(t.description)))
    .map((t) => { const credito = t.type === 'CREDIT' || Number(t.amount) < 0; return { id: t.id, nome: nomeLoja(String(t.description).replace(/\s+BR(\s+-.*)?$/, '')), data: soDia(t.date), valor: cent((credito ? -1 : 1) * Math.abs(Number(t.amount))) }; });
  const fora = new Set(), chave = (s) => semAcento(s).replace(/[^a-z0-9]/g, '').slice(0, 10);
  for (const c of l.filter((x) => x.valor < 0)) { // compra cancelada: some a compra e o crédito
    const d = l.find((x) => !fora.has(x) && Math.abs(x.valor + c.valor) < 0.005 && chave(x.nome) === chave(c.nome));
    if (d) { fora.add(d); fora.add(c); }
  }
  let compras = l.filter((x) => !fora.has(x));
  // crédito sem a compra na lista: uns bancos já descontaram do saldo, outros não. Fica o jeito que chega mais perto do valor do banco
  const soma = (a) => cent(a.reduce((s, x) => s + x.valor, 0)), so = compras.filter((x) => x.valor > 0);
  if (Math.abs(aVista - soma(so)) < Math.abs(aVista - soma(compras))) compras = so;
  compras.sort((a, b) => b.data.localeCompare(a.data) || b.valor - a.valor);
  return { compras, ajuste: cent(aVista - soma(compras)) };
}

module.exports = { montarCartao, nomeLoja, somaMeses };
