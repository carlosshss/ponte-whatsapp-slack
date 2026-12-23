'use strict';
/**
 * Entrou e saiu de verdade em cada mês, a partir do extrato das contas (Pluggy). Sem rede e sem estado: testado em teste.js.
 *
 * Somar o extrato cru conta o mesmo dinheiro várias vezes: Pix entre as próprias contas, aplicação e resgate, e a compra no
 * cartão mais o pagamento da fatura. Aqui cada lançamento ganha uma classe e vale sempre:
 *   entrou - saiu - guardou = quanto o saldo das contas mudou no mês
 * O cartão entra quando a fatura é PAGA (é quando o dinheiro sai da conta); compra no cartão não é somada aqui.
 */
const cent = (n) => Math.round((Number(n) || 0) * 100) / 100;
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const p2 = (n) => String(n).padStart(2, '0');
/** Mês local. Data sem hora (meia-noite em UTC) vale como está escrita. */
function mesLocal(d) {
  const s = String(d || '');
  if (s.length <= 10 || /T00:00:00/.test(s)) return s.slice(0, 7);
  const x = new Date(s); return isNaN(x) ? s.slice(0, 7) : `${x.getFullYear()}-${p2(x.getMonth() + 1)}`;
}
/** Dia local, pela mesma regra do mês. */
function diaLocal(d) {
  const s = String(d || ''); if (s.length <= 10 || /T00:00:00/.test(s)) return s.slice(0, 10);
  const x = new Date(s); return isNaN(x) ? s.slice(0, 10) : `${mesLocal(s)}-${p2(x.getDate())}`;
}
/** Com quem foi: "Transferência enviada|FULANO" → "FULANO"; "Pix FULANO" → "FULANO". */
const quem = (t) => String(t.description || '').split('|').pop().replace(/^\s*pix( (enviado|recebido)( -)?)? /i, '').replace(/\s+/g, ' ').trim();
const bonito = (s) => { const t = String(s || '').replace(/\s+(ltda|s\.?a\.?|s\/a|s a|me|epp)\.?$/i, ''); return (t === t.toUpperCase() ? t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : t).slice(0, 40); };

/** Por que esse lançamento não é gasto nem ganho: 'aplicacao' | 'fatura' | 'estorno' | null. */
function tipoPorTexto(t) {
  const d = norm(t.description), op = String(t.operationType || '');
  if (op === 'RESGATE_APLIC_FINANCEIRA' || /\brdb\b|\bcdb\b|valor reservado|^(aplicacao|resgate)\b|cofrinho|caixinha/.test(d)) return 'aplicacao';
  if (d === 'outros' && /infinite/.test(norm(t.conta))) return 'aplicacao'; // a InfinitePay chama de "Outros" o dinheiro que vai e volta do rendimento
  if (/(pagamento|pgto\.?|pagto\.?) (de |da )?fatura|fatura de cartao|^pagamento efetuado\|cartoes /.test(d)) return 'fatura';
  if (/estorn/.test(d)) return 'estorno';
  return null;
}

/** Lançamentos com o mesmo ID da fonte são o mesmo lançamento repetido na leitura: fica o primeiro. Sem ID, nada é descartado; IDs distintos com mesmo valor e dia continuam contando. */
function unicosPorId(trs) {
  const vistos = new Set();
  return (Array.isArray(trs) ? trs : []).filter((t) => { const id = t && t.id != null ? String(t.id) : ''; if (!id) return true; if (vistos.has(id)) return false; vistos.add(id); return true; });
}

/**
 * Dá a cada lançamento das CONTAS (cartão fica de fora) uma classe: entre (entre as próprias contas), aplicacao, fatura,
 * estorno, minha (meu nome ou alguém da casa, em conta que não está ligada), ou real. meus/nossos = nomes.
 */
function classificar(trs, { meus = [], nossos = [] } = {}) {
  const l = unicosPorId(trs).filter((t) => t.contaTipo !== 'CREDIT').map((t) => ({ t, v: cent(Math.abs(Number(t.amount) || 0)), entra: t.type === 'CREDIT' || (t.type !== 'DEBIT' && Number(t.amount) > 0), em: new Date(t.date).getTime(), conta: t.accountId || t.conta, classe: tipoPorTexto(t) }));
  const temPar = (x) => !x.classe && x.v > 0;
  const nomes = [...meus, ...nossos].map(norm).filter((n) => n.length >= 5);
  const daCasa = (x) => { const pd = x.t.paymentData || {}, d = norm(x.t.description + ' ' + (x.entra ? (pd.payer || {}).name || '' : (pd.receiver || {}).name || '')); return nomes.some((n) => d.includes(n)); };
  const rotuloProprio = (t) => /same person transfer|entre contas|mesma titularidade|transferencia entre contas/.test(norm((t.category || '') + ' ' + (t.description || ''))) && !/pagamento|fatura/.test(norm(t.description || ''));
  // mesmo valor saindo de uma conta e entrando em OUTRA em até 36 h, com o meu nome ou rótulo de transferência própria num dos lados: é o mesmo dinheiro (o mais próximo ganha)
  for (const s of l.filter((x) => !x.entra)) {
    if (!temPar(s) || !/PIX|TED|DOC|TRANSF/i.test(String(s.t.operationType || '') + ' ' + norm(s.t.description).toUpperCase())) continue;
    const e = l.filter((y) => y.entra && temPar(y) && y.conta !== s.conta && Math.abs(y.v - s.v) < 0.005 && Math.abs(y.em - s.em) <= 36 * 3600000 && (!nomes.length || daCasa(s) || daCasa(y) || rotuloProprio(s.t) || rotuloProprio(y.t))).sort((a, b) => Math.abs(a.em - s.em) - Math.abs(b.em - s.em))[0];
    if (e) { s.classe = e.classe = 'entre'; }
  }
  for (const x of l) if (!x.classe) x.classe = rotuloProprio(x.t) ? 'entre' : daCasa(x) ? 'minha' : 'real';
  return l;
}

const GRUPOS = [
  ['Casa', /gci caixa|habitacao|brocal|materiais de construcao|\bhousing\b/], ['Empréstimos', /cooperativa de credito|sicoob|loans|pix parcelado|financiamento/],
  ['Luz, água e internet', /celesc|casan|catarinense de aguas|unifique|electricity|\bwater\b|telecommunications/], ['Combustível', /\bposto|combustiv|gas stations/],
  ['Mercado', /groceries|atacad|supermercad|mercado zeferino|\btelmo\b/], ['Saúde', /farmac|drogaria|panvel|\botica|optometry|saude|health|pharmacy/], ['Impostos e taxas', /ministerio da fazenda|tribunal|receita federal|detran|prefeitura|\btaxes\b/],
];
/** Saída que já se sabe o que é (luz, imposto, empréstimo, posto...): não precisa perguntar ao dono. */
const identificada = (t) => { const d = norm(t.description + ' ' + (t.category || '')); return (GRUPOS.find(([, rx]) => rx.test(d)) || [''])[0]; };
function grupoDe(t) {
  const d = norm(t.description + ' ' + (t.category || ''));
  const g = GRUPOS.find(([, rx]) => rx.test(d)); if (g) return g[0];
  if (/compra no debito/.test(d) || t.operationType === 'CARTAO') return 'Compras no débito';
  if (t.operationType === 'BOLETO' || t.operationType === 'CONVENIO_ARRECADACAO') return 'Boletos';
  const pd = (t.paymentData || {}).receiver || {};
  if (/\b(ltda|s\/?a|me|epp|eireli|pagamentos?|instituicao|servicos)\b/.test(norm(quem(t) + ' ' + (pd.name || '')))) return 'Pix para empresas';
  return 'Pix para pessoas';
}

/** Soma por mês. meses = ['2026-11', ...]. */
function porMes(trs, meses, nomes = {}) {
  const l = classificar(trs, nomes), saques = saquesDoCartao(trs), proprios = (nomes.meus || []).map(norm).filter((n) => n.length >= 5);
  return meses.map((mes) => {
    const m = l.filter((x) => mesLocal(x.t.date) === mes), entradas = new Map(), saidas = new Map();
    let aplicou = 0, entre = 0, minha = 0, propria = 0; const minhas = new Map();
    const por = (mapa, grupo, nome, v) => { const g = mapa.get(grupo) || { nome: grupo, valor: 0, itens: new Map() }; g.valor += v; g.itens.set(nome, (g.itens.get(nome) || 0) + v); mapa.set(grupo, g); };
    for (const x of m) {
      const s = x.entra ? 1 : -1;
      if (tapRecarga(x.t)) { const n = entradaPropria(x, saques) === 'vr' ? 'Vale-refeição' : 'Saque do cartão (RecargaPay)'; por(entradas, n, n, x.v); }
      else if (x.classe === 'aplicacao') aplicou -= s * x.v;
      else if (x.classe === 'entre') { if (x.entra) entre += x.v; } else if (x.classe === 'minha' && doProprio(x, proprios)) {
        const tipo = x.entra && entradaPropria(x, saques), n = tipo === 'salario' ? 'Salário' : 'Vale-refeição', F = require('./folha');
        const partes = tipo === 'salario' && F.partesDoDeposito(F.atual(), { valor: x.v, data: diaLocal(x.t.date) }); // férias, 13º e reembolso com o nome certo
        if (partes) for (const p of partes) por(entradas, p.nome, p.nome, p.valor); else if (tipo) por(entradas, n, n, x.v); else propria += s * x.v;
      } else if (x.classe === 'minha') { minha += s * x.v; const n = bonito(quem(x.t)).toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()); minhas.set(n, (minhas.get(n) || 0) + s * x.v); }
      else if (x.classe === 'fatura') por(saidas, 'Faturas de cartão', /cartoes caixa/.test(norm(x.t.description)) ? 'Caixa' : bonito(x.t.conta), -s * x.v);
      else if (x.classe === 'estorno') por(saidas, 'Compras no débito', 'Estorno', -s * x.v);
      else if (x.entra) { const n = /^vendas$/i.test(quem(x.t)) ? 'Vendas na maquininha' : /pix parcelado/i.test(x.t.description) ? 'Pix parcelado (empréstimo)' : bonito(quem(x.t)); por(entradas, n, n, x.v); } else por(saidas, grupoDe(x.t), bonito(quem(x.t)), x.v);
    }
    // com as contas suas que não estão ligadas, só a diferença importa: o que veio a mais entrou (é por aí que chega o salário)
    if (minha > 0.005) for (const [n, v] of minhas) por(entradas, 'Da casa', n, v);
    const guardou = cent(aplicou + (minha < 0 ? -minha : 0) + (propria < 0 ? -propria : 0));
    const voltou = cent(propria > 0 ? propria : 0); // veio das suas outras contas: não é ganho
    const lista = (mapa) => [...mapa.values()].map((g) => ({ nome: g.nome, valor: cent(g.valor), itens: [...g.itens].map(([nome, valor]) => ({ nome, valor: cent(valor) })).sort((a, b) => b.valor - a.valor).slice(0, 8) })).filter((g) => Math.abs(g.valor) >= 0.01).sort((a, b) => b.valor - a.valor);
    const E = lista(entradas), S = lista(saidas), soma = (a) => cent(a.reduce((s, g) => s + Math.abs(g.valor), 0)), entrou = soma(E), saiu = soma(S);
    const emprestimos = cent(E.reduce((s, g) => s + (g.itens || []).filter((x) => /pix parcelado|emprestimo|financiamento|saque do cartão/i.test(String(x.nome || ''))).reduce((a, x) => a + Math.abs(x.valor), 0), 0));
    return { mes, entradas: entrou, emprestimos, entradasRecorrentes: cent(entrou - emprestimos), saidas: saiu, guardou, voltou, mudou: cent(entrou + voltou - saiu - guardou), entreContas: cent(entre), deOnde: E, paraOnde: S };
  });
}

/**
 * A renda do mês, pela regra do dono: salário e bonificação = Pix dele mesmo vindo da Ailos/Viacredi; VR = Pix dele mesmo vindo do
 * RecargaPay com a mensagem "VR" ou, se o banco não passar a mensagem, no dia 1 ou nos dois últimos dias do mês (quando ele cai adiantado, é o VR do mês seguinte).
 * Saque de cartão também vem do RecargaPay e NÃO é VR.
 */
/** Nos dois últimos dias do mês, devolve o mês seguinte ("2026-11-30" → "2026-12"); nos outros dias, null. */
function mesSeguinteSeVespera(dia) {
  const [a, m, d] = dia.split('-').map(Number), ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return d >= ultimo - 1 ? new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 7) : null;
}
const ISPB = { ailos: ['82639451', '05463212'], recargapay: ['11275560'] };
/**
 * Com a conta RecargaPay ligada, o VR e o saque do próprio cartão chegam nela iguais, como "Tap to Pay". Aí é essa entrada que
 * decide o que é VR, e o Pix que sai de lá para outra conta só troca de lugar (senão o mesmo VR contaria duas vezes).
 */
const naRecarga = (t) => t.contaTipo !== 'CREDIT' && /recarga ?pay/.test(norm(t.conta));
const tapRecarga = (t) => naRecarga(t) && (t.type === 'CREDIT' || (t.type !== 'DEBIT' && Number(t.amount) > 0)) && /tap to pay/.test(norm(t.description));
const saquesDoCartao = (trs) => Object.assign(trs.filter((t) => t.contaTipo === 'CREDIT' && /recarga ?pay/.test(norm(t.description))).map((t) => ({ v: Math.abs(Number(t.amount)), em: new Date(t.date).getTime() })), { recargaLigada: trs.some(naRecarga) });
/** "Tap to Pay" que não é o VR: dinheiro adiantado do próprio cartão. Não é ganho; a compra já está na fatura. */
const saqueRecarga = (x, saques) => tapRecarga(x.t) && entradaPropria(x, saques) !== 'vr';
/** Entrada vinda dele mesmo: 'salario' (Ailos/Viacredi), 'vr' (RecargaPay) ou null (só trocou de conta). */
function entradaPropria(x, saques) {
  const t = x.t, pd = t.paymentData || {}, p = pd.payer || {}, banco = String(p.routingNumberISPB || ''), msg = norm(pd.reason), texto = norm(t.description + ' ' + (p.name || ''));
  if (ISPB.ailos.includes(banco) || /\b(ailos|viacredi)\b/.test(texto)) return 'salario';
  const saque = saques.some((s) => Math.abs(s.em - x.em) <= 2 * 86400000 && s.v >= x.v - 0.01 && s.v <= x.v * 1.08);
  const nela = tapRecarga(t);
  if (nela && t.recargaDono) return t.recargaDono === 'vr' ? 'vr' : null; // o dono já disse
  if (!nela && saques.recargaLigada) return null;
  if ((nela || ISPB.recargapay.includes(banco) || /recarga ?pay/.test(texto)) && (/\bvr\b/.test(msg + ' ' + norm(t.description)) || (!msg && (diaLocal(t.date).endsWith('-01') || mesSeguinteSeVespera(diaLocal(t.date))) && !saque))) return 'vr';
  return null;
}
/** "Tap to Pay" que conta como VR só pelo dia: pode ser saque de um cartão que não mandou a compra (InfinitePay). Vale perguntar ao dono. */
function recargaEmDuvida(trs) {
  const saques = saquesDoCartao(trs);
  return trs.filter((t) => tapRecarga(t) && !t.recargaDono && !/\bvr\b/.test(norm((t.paymentData || {}).reason) + ' ' + norm(t.description))
    && entradaPropria({ t, em: new Date(t.date).getTime(), v: Math.abs(Number(t.amount) || 0) }, saques) === 'vr');
}
const doProprio = (x, nomes) => { const pd = x.t.paymentData || {}, d = norm(x.t.description + ' ' + (x.entra ? (pd.payer || {}).name || '' : (pd.receiver || {}).name || '')); return nomes.some((n) => d.includes(n)); };

function renda(trs, mes, { meus = [], nossos = [] } = {}) {
  const nomes = meus.map(norm).filter((n) => n.length >= 5), r = { mes, salario: [], vr: [] };
  const saques = saquesDoCartao(trs);
  for (const x of classificar(trs, { meus, nossos })) {
    const t = x.t; if (!x.entra || ['aplicacao', 'fatura', 'estorno'].includes(x.classe)) continue;
    const texto = norm(t.description + ' ' + ((t.paymentData || {}).payer || {}).name);
    if (!tapRecarga(t) && !nomes.some((n) => texto.includes(n))) continue;
    const item = { id: t.id, data: diaLocal(t.date), valor: x.v, conta: String(t.conta || '').slice(0, 40), descricao: String(t.description || '').replace(/\s*\|\s*/g, ' · ').slice(0, 90) };
    const tipo = entradaPropria(x, saques), mesDela = (tipo === 'vr' && mesSeguinteSeVespera(item.data)) || mesLocal(t.date);
    if (mesDela !== mes) continue;
    if (tipo === 'salario') r.salario.push(item); else if (tipo === 'vr') r.vr.push(item);
  }
  return r;
}

/**
 * Saldo no fim de cada mês, por banco: parte do saldo de hoje e desfaz o que veio depois. saldos = financas.saldos().
 * O guardado (RDB, CDB, rendimento) é refeito pelas aplicações e resgates, sem separar o rendimento: por isso é aproximado.
 */
function saldosPorMes(trs, meses, saldos, nomes = {}) {
  const l = classificar(trs, nomes), cs = (saldos && saldos.contas) || []; if (!cs.length || cs.some((c) => !c.id)) return null;
  // em vez de "R$ 0,00" a tela diz o motivo: mês antes do primeiro lançamento lido do banco (sem dado), rendimento que o banco
  // não informa (InfinitePay: o dinheiro vai e volta como "Outros" e a Pluggy não traz o saldo dele) e quantos lançamentos houve no mês
  const RENDIMENTO_NAO_INFORMADO = /infinite ?pay/i;
  const desde = new Map(); for (const x of l) { const m = mesLocal(x.t.date); if (!desde.has(x.conta) || m < desde.get(x.conta)) desde.set(x.conta, m); }
  const marcas = (c, mes) => ({ ...(desde.has(c.id) && mes < desde.get(c.id) ? { semDados: true } : {}), ...(RENDIMENTO_NAO_INFORMADO.test(String(c.nome || '')) ? { guardadoSemDado: true } : {}), movimentos: l.filter((x) => x.conta === c.id && mesLocal(x.t.date) === mes).length, desde: desde.get(c.id) || null });
  const fluxoMes = porMes(trs, meses, nomes);
  const base = meses.map((mes, i) => {
    const atual = i === meses.length - 1;
    const bancos = cs.map((c) => {
      const dep = l.filter((x) => x.conta === c.id && mesLocal(x.t.date) > mes), soma = (a) => a.reduce((s, x) => s + (x.entra ? x.v : -x.v), 0);
      const g0 = (saldos.guardado || []).filter((g) => g.id === c.id).reduce((s, g) => s + g.valor, 0), g = g0 + soma(dep.filter((x) => x.classe === 'aplicacao'));
      const contaRaw = Number(c.valor), contaConhecida = c.valor !== null && c.valor !== undefined && Number.isFinite(contaRaw);
      const conta = contaConhecida ? cent(contaRaw - soma(dep)) : 0;
      const guardado = atual ? (Number.isFinite(g) ? cent(g) : 0) : g < 0 ? cent(g) : Math.abs(g) < 20 ? 0 : cent(g);
      const semDados = !contaConhecida || (desde.has(c.id) && mes < desde.get(c.id)) || (!atual && !desde.has(c.id));
      const estado = !contaConhecida ? 'parcial' : semDados ? 'sem_dado' : atual ? (Math.abs(conta) < 0.005 ? 'zero_confirmado' : conta < 0 ? 'negativo' : 'real') : 'aproximado';
      return {
        nome: c.nome, conta: Math.abs(conta) < 1 && !atual ? (semDados ? 0 : conta) : conta,
        guardado, ...marcas(c, mes), estado, contaConhecida,
        contaEstado: !contaConhecida ? 'parcial' : semDados ? 'sem_dado' : atual ? (Math.abs(conta) < 0.005 ? 'zero_confirmado' : conta < 0 ? 'negativo' : 'real') : 'aproximado',
        guardadoEstado: !contaConhecida ? 'parcial' : RENDIMENTO_NAO_INFORMADO.test(String(c.nome || '')) ? 'aproximado_rendimento_nao_informado' : atual ? 'real' : 'aproximado',
      };
    });
    // FIN06: ausência não é zero. Banco sem dado ou com leitura parcial fica null em emConta/reservas; a conta e as reservas nunca são somadas aqui
    const semValor = (b) => b.estado === 'sem_dado' || b.estado === 'parcial';
    // campos antigos (conta/guardado/total) também ficam null sem dado: ausência não é zero
    const bancosV = bancos.map((b) => semValor(b) ? { ...b, conta: null, guardado: null, total: null, totalEstado: b.estado, emConta: null, reservas: null } : { ...b, total: cent(b.conta + b.guardado), totalEstado: b.estado, emConta: b.conta, reservas: b.guardado });
    const conhecidos = bancosV.filter((b) => !semValor(b));
    // mês corrente: a conta e as reservas vêm da definição única de saldo-livre.js (a mesma de contas.livre()), não de uma soma própria
    const def = atual && conhecidos.length === bancosV.length ? require('./saldo-livre').calcularSaldo({ contas: cs, totalInformado: saldos.total, reservas: saldos.guardado || [], totalGuardadoInformado: saldos.totalGuardado }).reais : null;
    const emConta = !conhecidos.length ? null : def && def.conta !== null ? def.conta : cent(conhecidos.reduce((s, b) => s + b.emConta, 0));
    const reservas = !conhecidos.length ? null : def ? def.reservas : cent(conhecidos.reduce((s, b) => s + b.reservas, 0));
    return { mes, bancos: bancosV, conta: conhecidos.length ? cent(conhecidos.reduce((s, b) => s + b.conta, 0)) : null, guardado: conhecidos.length ? cent(conhecidos.reduce((s, b) => s + b.guardado, 0)) : null, total: conhecidos.length ? cent(conhecidos.reduce((s, b) => s + b.total, 0)) : null, aproximado: !atual, fluxo: fluxoMes[i] || null,
      atual, rotulo: atual ? 'até agora' : null, emConta, reservas, semHistorico: !conhecidos.length, emContaParcial: !!conhecidos.length && conhecidos.length < bancosV.length };
  });
  return base.map((m, i) => {
    const anterior = i > 0 ? base[i - 1] : null;
    const saldoInicial = anterior ? (anterior.bancos.some((b) => b.estado === 'sem_dado' || b.estado === 'parcial') ? null : anterior.total) : null;
    const completo = m.bancos.every((b) => b.estado !== 'sem_dado' && b.estado !== 'parcial');
    const esperado = m.fluxo ? cent(m.fluxo.entradas - m.fluxo.saidas - m.fluxo.guardou + (m.fluxo.voltou || 0) - (m.fluxo.entreContas ? 0 : 0)) : null;
    const variacao = saldoInicial === null || !completo ? null : cent(m.total - saldoInicial);
    const diferenca = saldoInicial === null || esperado === null || !completo ? null : cent(variacao - m.fluxo.mudou);
    return {
      ...m,
      saldoInicial, saldoFinal: m.total, variacao, parcial: !completo,
      ponte: {
        saldoInicial, entradas: m.fluxo ? m.fluxo.entradas : null, saidas: m.fluxo ? m.fluxo.saidas : null,
        aplicacoes: m.fluxo ? m.fluxo.guardou : null, transferencias: m.fluxo ? m.fluxo.entreContas : null,
        emprestimos: m.fluxo ? (m.fluxo.emprestimos || 0) : null,
        entradasRecorrentes: m.fluxo ? m.fluxo.entradasRecorrentes : null,
        saldoFinal: m.total, parcial: !completo,
        diferenca, diferencaDesconhecida: diferenca === null,
        formula: 'saldo inicial + entradas − saídas − aplicações (+ resgates) = saldo final; diferença fica desconhecida quando falta dado',
      },
    };
  });
}

/** Quem manda e recebe bastante e ainda não se sabe se é dinheiro da casa: vira UMA pergunta para o dono. */
function duvidas(trs, { meus = [], nossos = [], outros = [] } = {}) {
  const por = new Map();
  for (const x of classificar(trs, { meus, nossos })) {
    if (x.classe !== 'real' && x.classe !== 'entre') continue;
    const k = norm(quem(x.t)); if (!k || /\b(ltda|s\/?a|caixa|banco|cooperativa|vendas)\b/.test(k) || [...meus, ...nossos, ...outros].some((n) => k.includes(norm(n)))) continue;
    const g = por.get(k) || { nome: bonito(quem(x.t)), entrou: 0, saiu: 0, nE: 0, nS: 0, pares: 0 };
    if (x.classe === 'entre') g.pares++; else if (x.entra) { g.entrou += x.v; g.nE++; } else { g.saiu += x.v; g.nS++; }
    por.set(k, g);
  }
  return [...por.values()].filter((g) => g.nE >= 2 && g.nS >= 2 && Math.min(g.entrou, g.saiu) >= 1000).sort((a, b) => b.entrou + b.saiu - a.entrou - a.saiu).slice(0, 1).map((g) => ({ nome: g.nome, entrou: cent(g.entrou), saiu: cent(g.saiu) }));
}

/** Assinaturas: compra no cartão ou débito, uma vez por mês, valor parecido, em 2 meses ou mais. Parcela e boleto não são. */
function assinaturas(trs) {
  const por = new Map();
  for (const t of trs) {
    const m = t.creditCardMetadata || {}, cartao = t.contaTipo === 'CREDIT';
    if (t.type === 'CREDIT' || (cartao && Number(t.amount) < 0) || Number(m.totalInstallments) > 1 || (!cartao && !/compra no debito/.test(norm(t.description))) || /fatura|pagamento|ajuste|recargapay/.test(norm(t.description))) continue;
    const nome = String(t.description || '').split('|').pop().split(/\s{2,}/)[0].trim(), k = norm(nome).replace(/\d+/g, '').slice(0, 24); if (!k) continue;
    por.set(k, [...(por.get(k) || []), { nome, v: Math.abs(Number(t.amount)), mes: mesLocal(t.date), d: String(t.date).slice(0, 10) }]);
  }
  const hoje = Date.now();
  return [...por.values()].filter((l) => { const ms = new Set(l.map((x) => x.mes)).size, vs = l.map((x) => x.v); return ms >= 2 && l.length <= ms + 1 && Math.max(...vs) <= (ms >= 3 ? 1.15 : 1.02) * Math.min(...vs) && hoje - Math.max(...l.map((x) => new Date(x.d).getTime())) < 45 * 86400000; })
    .map((l) => { const u = l.sort((a, b) => b.d.localeCompare(a.d))[0]; return { nome: bonito(u.nome), valor: cent(u.v), ultima: u.d }; }).sort((a, b) => b.valor - a.valor);
}

module.exports = { classificar, porMes, entradaPropria, saquesDoCartao, saqueRecarga, recargaEmDuvida, unicosPorId, renda, saldosPorMes, identificada, duvidas, assinaturas, tipoPorTexto, mesLocal, quem };
