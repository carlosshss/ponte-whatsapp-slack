'use strict';
/**
 * Checagem diária de coerência (f06a, etapa 3). Só LÊ os dados e grava o resultado do dia em estado.coerencia:
 *   { dia: 'AAAA-MM-DD', ok: boolean, divergencias: [{ numero, onde, valores }], naoConferidos: [texto], avisadoEm: instante|null }
 * Confere:
 *   1. o mesmo número no payload, na fonte recalculada e no texto do WhatsApp, pelas mesmas funções que a Ponte usa (sem cópia):
 *      saldo livre (saldo-livre.calcularSaldo), contas dos 30 dias (contas.contasDaJanela / aPagar) e os totais do commit J;
 *   2. totais iguais à soma das partes: orçamento (por fonte, por categoria, a classificar e o total bruto dos gastos), fatura = soma
 *      dos lançamentos (cartoes.js) e compromissos = soma dos itens;
 *   3. lançamentos duplicados nos gastos (mesmo id, ou mesmo pluggyId com o mesmo valor, dia e descrição: itens de uma nota dividem o pluggyId) e no extrato (mesmo id).
 * Só avisa no WhatsApp quando há divergência: uma mensagem por dia, com número, onde e valores. Tudo ok não avisa.
 * Sem dado para conferir um número: ele vai em naoConferidos, nunca conta como "conferido".
 * Roda como rotina do agendador (ponte.js), uma vez por dia, de manhã, pelo dia de São Paulo.
 */
const HSP = require('./hora-sp');
const { calcularSaldo } = require('./saldo-livre');
const { calcularTotais } = require('./totais-painel');

const HORA_INICIO = 7, HORA_FIM = 12; // "de manhã": das 7h às 12h (São Paulo)
const cent = (n) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? null : Math.round(Number(n) * 100 + (Number(n) < 0 ? -1e-9 : 1e-9)));
const reais = (c) => (c === null ? null : c / 100);
const brl = (n) => 'R$ ' + Number(n).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const valorOk = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const somaCent = (lista, f = (x) => x.valor) => (lista.every((x) => valorOk(f(x))) ? lista.reduce((s, x) => s + cent(f(x)), 0) : null);
/** "R$ 1.234,56" -> centavos; qualquer outra coisa ("não disponível") -> null. */
const centavosDoTexto = (t) => { const m = /^R\$\s*(-?[\d.]+,\d{2})$/.exec(String(t || '').trim()); return m ? cent(Number(m[1].replace(/\./g, '').replace(',', '.'))) : null; };

const SEP = '\u0001';
/** Chaves de duplicidade de um gasto: o id; e o pluggyId junto com valor, dia e descrição (uma nota com vários itens reparte o mesmo pluggyId: banco.js:55). */
const chavesDoGasto = (g) => [
  g.id != null ? 'id ' + g.id : null,
  g.pluggyId ? ['pluggyId ' + g.pluggyId, cent(g.valor), String(g.dia || ''), String(g.estab || '').trim().toLowerCase(), String(g.desc || g.descricao || '').trim().toLowerCase()].join(SEP) : null,
].filter(Boolean);

function criarCoerencia({ estado, salvarEstado = () => {}, agora = Date.now, enviar = async () => null, contas, orcamento = require('./orcamento'), extrato = async () => null, semExtrato = 'sem leitura', log = () => {} }) {
  const divergencias = [], naoConferidos = [];

  /** Todas as fontes de um mesmo número têm de dar o mesmo valor (null só combina com null). */
  function comparar(numero, valores) {
    const nomes = Object.keys(valores);
    if (nomes.every((n) => valores[n] === null)) return;
    const base = valores[nomes[0]];
    const fora = nomes.filter((n) => valores[n] !== base);
    if (!fora.length) return;
    const mostra = {}; for (const n of nomes) mostra[n] = reais(valores[n]);
    divergencias.push({ numero, onde: nomes.join(' x '), valores: mostra });
  }

  function duplicados(numero, onde, lista, chaveDe) {
    const por = new Map();
    for (const x of lista) for (const k of chaveDe(x)) por.set(k, [...(por.get(k) || []), x]); // cada chave vale sozinha: o mesmo id OU o mesmo pluggyId com o mesmo valor, dia e descrição
    for (const [composta, itens] of por) if (itens.length > 1) divergencias.push({ numero, onde, valores: { chave: composta.split(SEP)[0], quantidade: itens.length, valoresDosLancamentos: itens.map((x) => Number(x.valor ?? x.amount ?? null)) } });
  }

  function saldoLivre(hoje, p, v) {
    const s = estado.banco && estado.banco.saldos;
    if (!v || !s) { naoConferidos.push('saldo livre (sem leitura do saldo do banco)'); return; }
    const lista = (Array.isArray(s.contas) ? s.contas : []).map((c) => ({ valor: valorOk(c && c.valor) ? Number(c.valor) : null }));
    const recalculado = calcularSaldo({ contas: lista, totalInformado: s.total == null ? null : Number(s.total) }).centavos.conta;
    const m = /Disponível agora: ([^*\n]+)\*/.exec(contas.textoLivre());
    comparar('saldo livre (disponível agora)', { payload: cent(v.disponivelAgora), 'saldo-livre.js': recalculado, whatsapp: m ? centavosDoTexto(m[1]) : null });
  }

  function contasDosTrintaDias(hoje, p, v) {
    const t = p.totais;
    if (!t) { naoConferidos.push('totais de contas (payload sem totais)'); return; }
    const janela = somaCent(contas.contasDaJanela(hoje));
    const texto = contas.aPagar(hoje);
    const m = /^Total: (R\$ [^\s(]+)/m.exec(texto);
    const doTexto = /Nenhuma conta em aberto/.test(texto) ? 0 : m ? centavosDoTexto(m[1]) : null;
    // um número só, com a prestação da casa: payload, janela, "Falta pagar" único do painel e WhatsApp
    const T = calcularTotais(estado, hoje, { contasPainel: p, livre: v }), tp = T.totalAPagar, pg = T.podeGastar;
    comparar('contas dos próximos 30 dias', { payload: cent(t.contasProximos30.valor), 'contas.contasDaJanela': janela, 'totais-painel.faltaPagar': cent(T.faltaPagar.total), whatsapp: doTexto });
    // Total a pagar = contas + cartões; Pode gastar = saldo + próximo salário - Total a pagar (refeito aqui a partir das partes)
    if (T.cartoes.lidos) {
      const devido = somaCent((p.cartoes.lista || []).filter((c) => !c.aConferir), (c) => c.valorPagar);
      const fechadaAConferir = somaCent((p.cartoes.lista || []).filter((c) => c.aConferir), (c) => (c.fechada ? Number(c.fechada.falta) || 0 : 0));
      if (devido !== null) comparar('cartões a pagar', { 'fatura de cada cartão': devido + fechadaAConferir, 'totais-painel (na janela + fora dela)': somaCent([...T.cartoes.itens, ...T.cartoes.foraDaJanela]) });
      if (tp.incompleto) naoConferidos.push(`total a pagar (${tp.motivos.join('; ')})`);
      const m2 = /^🧮 Contas \+ cartões [^:]*: (R\$ [^\s(]+)/m.exec(texto);
      if (tp.total !== null) comparar('total a pagar (contas + cartões)', { 'totais-painel': cent(tp.total), 'contas + cartões': cent(t.contasProximos30.valor) + somaCent(T.cartoes.itens), ...(/💳 Faturas/.test(texto) ? { whatsapp: m2 ? centavosDoTexto(m2[1]) : null } : {}) }); // sem cartões no texto do WhatsApp não há soma a conferir lá
    }
    if (pg.valor !== null) comparar('pode gastar agora', { 'totais-painel': cent(pg.valor), 'saldo + salário - contas - cartões': cent(v.conta) + (p.proximoSalario ? cent(p.proximoSalario.valor) : 0) - cent(t.contasProximos30.valor) - somaCent(T.cartoes.itens) });
    const partes = somaCent(p.aPagar.filter((x) => String(x.data).slice(0, 7) === p.mes));
    comparar('contas deste mês', { payload: cent(t.contasMes.valor), 'soma das contas do mês': partes });
    const soDaLista = somaCent(p.aPagar);
    comparar('contas dos próximos 30 dias (soma da lista)', { payload: cent(t.contasProximos30.valor), 'soma das contas': soDaLista });
  }

  function compromissos(p, v) {
    if (!v) return;
    const d = v.detalheCompromissos;
    // a casa conta uma vez só: na lista de contas ou, sem lançamento, como item à parte; nunca nos dois
    const daCasa = p.cartoes && p.cartoes.casa && !p.cartoes.casa.paga ? p.cartoes.casa : null, naLista = !!daCasa && p.aPagar.some((x) => x.n === daCasa.n);
    const casa = daCasa && !naLista ? cent(daCasa.valor) || 0 : 0;
    if (p.totais) comparar('contas em aberto do mês (livre)', { 'livre.abertas': cent(v.abertas) - casa, 'totais.contasMes': cent(p.totais.contasMes.valor) });
    if (d) {
      comparar('compromissos do mês = soma dos itens', { total: cent(d.total), 'soma dos itens': cent(d.somaItens) });
      const doCartao = d.itens.filter((x) => ['fatura_aberta', 'fatura_fechada', 'parcela'].includes(x.tipo));
      comparar('faturas e parcelas a pagar', { payload: d.totalFaturasParcelas === undefined ? null : cent(d.totalFaturasParcelas), 'soma dos itens': d.cartoesLidos ? somaCent(doCartao) : null });
    }
  }

  function orcamentoDoMes(mes, agoraMs) {
    const X = estado.extras || {};
    const o = orcamento.doPainel(estado, mes, agoraMs, { comPorMes: false });
    if (!o || o.mesInvalido) return;
    const conhecido = cent(o.total.conhecido);
    const porFonte = somaCent(Object.values(o.porFonte || {}), (f) => f.total);
    comparar('orçamento: total da Casa = soma por fonte', { total: conhecido, 'soma por fonte': porFonte });
    comparar('orçamento: total da Casa = soma por categoria', { total: conhecido, 'soma por categoria': somaCent(o.linhas, (l) => l.conhecido) });
    comparar('orçamento: a classificar = soma dos itens', { 'a classificar': cent(o.aClassificar.total), 'soma dos itens': somaCent(o.aClassificar.itens) });
    // identificado + a classificar = total bruto dos gastos do mês (só quando não há repetido, ambíguo nem divergência a descontar)
    if (!o.duplicadosIgnorados && !(o.ambiguos || []).length && !(o.divergencias || []).length) {
      const gastos = (X.gastos || []).filter((g) => g && typeof g === 'object' && String(g.dia || '').startsWith(mes + '-') && valorOk(g.valor));
      const doEscopo = gastos.filter((g) => { const e = orcamento.escopoDoGasto(g, X.escopoCasa); return e.elegivel || e.motivo === 'sem_escopo_domestico'; });
      const identificadoGastos = somaCent(Object.entries(o.porFonte || {}).filter(([k]) => k !== 'pedido').map(([, f]) => f), (f) => f.total);
      comparar('orçamento: identificado + a classificar = total dos gastos', { 'identificado + a classificar': identificadoGastos === null ? null : identificadoGastos + cent(o.aClassificar.total), 'total dos gastos do mês': somaCent(doEscopo) });
    }
  }

  function faturas(p) {
    const k = p.cartoes;
    if (!k || !Array.isArray(k.lista)) { naoConferidos.push('faturas dos cartões (sem leitura)'); return; }
    for (const c of k.lista) {
      if (c.parcial || !valorOk(c.aVista) || !Array.isArray(c.compras)) continue; // fatura não comprovada já aparece como "a conferir"
      const soma = somaCent(c.compras);
      // "sem detalhe" (cartoes.js:245 e :280): sem compras listadas, ou o próprio cartoes.js já diz que não bate (conferencia.bate === false) com a diferença igual à que vemos aqui
      const cf = c.conferencia;
      const semDetalhe = c.compras.length === 0 || (soma !== null && !!cf && cf.bate === false && valorOk(cf.diferenca) && cent(cf.diferenca) === cent(c.aVista) - soma);
      if (semDetalhe && soma !== cent(c.aVista)) { naoConferidos.push(`fatura de ${c.nome} (o banco não detalhou as compras)`); continue; }
      if (soma !== null && Math.abs(cent(c.aVista) - soma) > 0) divergencias.push({ numero: `fatura de ${c.nome} = soma dos lançamentos`, onde: 'cartoes.js (fatura aberta x compras listadas)', valores: { fatura: Number(c.aVista), 'soma dos lançamentos': reais(soma), diferenca: reais(cent(c.aVista) - soma) } });
    }
  }

  /** Confere tudo e devolve o resultado do dia, sem gravar nem avisar. */
  async function checar() {
    divergencias.length = 0; naoConferidos.length = 0;
    const t = Number(agora()), hoje = new Date(t), dia = HSP.dia(t);
    const etapa = (nome, f) => { try { f(); } catch (e) { naoConferidos.push(`${nome} (erro: ${String(e.message || e).slice(0, 80)})`); log(`! coerência: ${nome}: ${e.message}`); } };
    let p = null, v = null;
    etapa('contas', () => { p = contas.doPainel(hoje); v = contas.livre(p); });
    if (p) {
      etapa('saldo livre', () => saldoLivre(hoje, p, v));
      etapa('contas dos 30 dias', () => contasDosTrintaDias(hoje, p, v));
      etapa('compromissos', () => compromissos(p, v));
      etapa('faturas', () => faturas(p));
    }
    etapa('orçamento', () => orcamentoDoMes(dia.slice(0, 7), t));
    etapa('gastos duplicados', () => duplicados('lançamento duplicado nos gastos', 'extras.gastos', ((estado.extras || {}).gastos || []).filter((g) => g && typeof g === 'object'), chavesDoGasto));
    let trs = null;
    try { trs = await extrato(); } catch (e) { log(`! coerência: extrato: ${e.message}`); }
    if (Array.isArray(trs)) duplicados('lançamento duplicado no extrato', 'extrato do banco', trs.filter((x) => x && typeof x === 'object'), (x) => (x.id != null ? ['id ' + x.id] : []));
    else naoConferidos.push(`extrato do banco (${semExtrato})`);
    return { dia, ok: divergencias.length === 0, divergencias: divergencias.map((d) => ({ ...d })), naoConferidos: [...naoConferidos] };
  }

  const valorTexto = (x) => (typeof x === 'number' ? brl(x) : Array.isArray(x) ? x.map(valorTexto).join(', ') : String(x));
  function texto(r) {
    const linhas = r.divergencias.map((d) => `• ${d.numero} (${d.onde}): ${Object.entries(d.valores).map(([k, x]) => `${k} ${x === null ? 'sem dado' : valorTexto(x)}`).join('; ')}`);
    return `🔎 Checagem de coerência de ${r.dia.slice(8)}/${r.dia.slice(5, 7)}: ${r.divergencias.length} divergência${r.divergencias.length > 1 ? 's' : ''}\n${linhas.join('\n')}`;
  }

  /** Já rodou hoje? */
  const feitaHoje = () => !!(estado.coerencia && estado.coerencia.dia === HSP.dia(Number(agora())));
  /** Para o agendador: de manhã (7h-12h, São Paulo) e só se ainda não rodou hoje. */
  function devida() {
    const h = HSP.partes(Number(agora()));
    return !!h && h.hora >= HORA_INICIO && h.hora < HORA_FIM && !feitaHoje();
  }

  /** Roda a checagem do dia (uma vez por dia), grava o resultado e avisa só se falhou. */
  async function executar() {
    if (feitaHoje()) return { repetida: true, ...estado.coerencia };
    const r = await checar();
    const gravado = estado.coerencia = { ...r, avisadoEm: null };
    salvarEstado();
    if (!r.ok) {
      try { await enviar(texto(r)); gravado.avisadoEm = Number(agora()); salvarEstado(); }
      catch (e) { log(`! coerência: aviso não saiu (${e.message}); o resultado do dia fica gravado sem aviso`); }
    }
    return gravado;
  }

  const painel = () => (estado.coerencia ? { dia: estado.coerencia.dia, ok: estado.coerencia.ok, divergencias: estado.coerencia.divergencias || [], naoConferidos: estado.coerencia.naoConferidos || [] } : null);

  return { checar, executar, devida, painel, texto };
}

/**
 * Simulação só de leitura (`node coerencia.js --simular <estado.json>`): roda a checagem real (checar) sobre uma cópia em memória do estado.
 * Não grava o arquivo (salvarEstado não faz nada), não envia mensagem (enviar falha se for chamado) e não chama a API do banco
 * (o extrato vira naoConferidos: "simulação sem API"). Usa as mesmas funções da Ponte: contas.js, saldo-livre.js e orcamento.js (e cartoes.js, via contas).
 * O que só existe com a Ponte rodando é fake explícito e vai em `fakes` (financiamentos, e-mails, avisos e o extrato do banco).
 */
async function simular(caminho, { agora = Date.now, fs = require('fs') } = {}) {
  const estado = JSON.parse(fs.readFileSync(caminho, 'utf8')); // cópia em memória: nada volta para o arquivo
  const fakes = ['salvarEstado: não grava', 'enviar: bloqueado (simulação não manda mensagem)', 'financiamentos e e-mails: sem leitura (precisam da Ponte)', 'extrato do banco: sem API'];
  const enviados = [];
  const contas = require('./contas').criarContas({ estado, salvarEstado() {}, enviar: async (t) => { enviados.push(t); throw new Error('simulação não envia mensagem'); } });
  const c = criarCoerencia({ estado, salvarEstado() {}, agora, contas, extrato: async () => null, semExtrato: 'simulação sem API', enviar: async (t) => { enviados.push(t); throw new Error('simulação não envia mensagem'); } });
  const r = await c.checar();
  return { ...r, fakes, enviados };
}

function imprimirSimulacao(r, escrever = (t) => process.stdout.write(t + '\n')) {
  escrever(`Simulação da checagem de coerência de ${r.dia} (só leitura: nada gravado, nada enviado)`);
  escrever('Fakes: ' + r.fakes.join('; '));
  escrever(`Divergências: ${r.divergencias.length}`);
  for (const d of r.divergencias) escrever(`  - ${d.numero} (${d.onde}): ${JSON.stringify(d.valores)}`);
  escrever(`Não conferidos: ${r.naoConferidos.length}`);
  for (const n of r.naoConferidos) escrever(`  - ${n}`);
}

if (require.main === module) {
  const i = process.argv.indexOf('--simular'), caminho = i >= 0 ? process.argv[i + 1] : null;
  if (!caminho) { process.stderr.write('uso: node coerencia.js --simular <caminho do estado.json>\n'); process.exit(2); }
  simular(caminho).then((r) => imprimirSimulacao(r), (e) => { process.stderr.write('! simulação falhou: ' + e.message + '\n'); process.exit(1); });
}

module.exports = { criarCoerencia, simular, imprimirSimulacao };
