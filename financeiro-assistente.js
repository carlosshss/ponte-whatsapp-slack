'use strict';
// R20 — Situação financeira para o assistente do número de avisos.
//
// Fonte única: os MESMOS cálculos do painel (contas.livre(), contas.projecao(), contas.doPainel()).
// Nada é recalculado aqui a partir de outra fonte: só reorganizado com significado, para a IA
// interpretar sem reconstruir contas. Corrige a R19, que procurava campos que financas.saldos()
// não devolve (emConta/conta/contabil/reservas) e mostrava "não informado" com o saldo lido, e que
// somava banco.pendentes() (transações a classificar) como se fossem contas em aberto.
//
// Regras:
// - dado ausente é { status: 'indisponivel', motivo }, nunca 0; zero lido é 0 com status 'ok';
// - saldo do banco, reservas, compromissos, previsões e gastos são verbas separadas;
// - fatura: aberta / fechada (a pagar) / vencida / paga / futura, cada uma contada uma única vez;
// - toda soma em centavos inteiros; a conferência com o total do painel vai junto.

const HSP = require('./hora-sp'); // fuso único do projeto

const centavos = (v) => Math.round((Number(v) || 0) * 100);
const reais = (c) => c / 100;
const somaC = (lista, campo = 'valor') => (lista || []).reduce((s, x) => s + centavos(x[campo]), 0);
const brl = (v) => (v < 0 ? '-' : '') + 'R$ ' + Math.abs(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Dia de hoje em São Paulo, AAAA-MM-DD. */
function hojeSP(agora = Date.now()) { return HSP.dia(agora); }

/** "16/12 07:40" em São Paulo, a partir de epoch/ISO. */
function quando(em) {
  return HSP.legivel(em);
}
const diaBR = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : null);

function idade(em, agora) {
  const t = typeof em === 'number' ? em : Date.parse(em);
  if (!Number.isFinite(t)) return null;
  const min = Math.round((agora - t) / 60000);
  if (min < 60) return `${Math.max(0, min)} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} dias`;
}

/** Estado de cada fatura de cada cartão, sem contar nada duas vezes. */
function estadosDasFaturas(cartoes, hoje) {
  const out = [];
  for (const c of (cartoes && cartoes.lista) || []) {
    const f = c.fechada;
    if (f && f.total > 0) {
      if (f.falta > 0) out.push({ cartao: c.nome, estado: f.vence && f.vence < hoje ? 'vencida' : 'fechada', valor: f.falta, total: f.total, pago: f.pago, vence: f.vence, fecha: f.fecha });
      else out.push({ cartao: c.nome, estado: 'paga', valor: 0, total: f.total, pago: f.pago, vence: f.vence, fecha: f.fecha, contaNoCompromisso: false });
    }
    const parcelasDoCiclo = ((cartoes && cartoes.parcelas) || []).filter((p) => p.cartao === c.nome);
    const aConferir = !!c.aConferir || c.aVista === null; // sem valor comprovado: null, nunca zero
    if (c.aVista || parcelasDoCiclo.length || aConferir) {
      out.push({ cartao: c.nome, estado: 'aberta', valor: aConferir ? null : c.aVista || 0, parcelasNoCiclo: reais(somaC(parcelasDoCiclo)), totalDoCiclo: aConferir ? null : reais(centavos(c.aVista || 0) + somaC(parcelasDoCiclo)), ...(aConferir ? { aConferir: true } : { valorAPagar: c.valorFatura == null ? undefined : c.valorFatura }), fecha: c.fecha || null, vence: c.vence || null,
        // R29: o total é o do banco; a lista de compras é parcial e NÃO se soma a ele (800 com 300 listados = 800)
        conferencia: c.conferencia && !c.conferencia.bate ? { totalDoBanco: c.conferencia.faturaAberta, comprasListadas: c.conferencia.somaCompras, diferenca: c.conferencia.diferenca, ...(c.conferencia.pagamentoAntecipado ? { pagamentosJaFeitosNestaFatura: c.conferencia.pagamentoAntecipado, comprasQueOBancoNaoEnviou: c.conferencia.comprasNaoDetalhadas } : {}), origemDoTotal: c.conferencia.origem || null, nota: (c.conferencia.origem === 'explicito' ? 'o total da fatura é o do banco' : 'o total da fatura foi calculado pela Ponte a partir do saldo do cartão (estimado: o banco não informou o total)') + '; as compras listadas são só parte do detalhe. Não some as duas coisas e não trate a diferença como gasto a mais nem como fraude' } : undefined });
    }
    for (const p of parcelasDoCiclo.filter((x) => x.faltam > 1)) {
      out.push({ cartao: c.nome, estado: 'futura', valor: p.valor, descricao: p.nome, parcela: `${p.numero + 1}/${p.total} em diante`, restante: reais(centavos(p.resta) - centavos(p.valor)),
        restantesTotal: p.faltam, parcelasDepois: Math.max(0, p.faltam - 1), proximaParcela: p.valor, totalContratualRestante: p.resta, termina: p.fim || null, contaNoCompromisso: false });
    }
  }
  return out;
}

/**
 * R25: a fonte fora do ar devolve a MESMA forma da situação normal, com cada parte marcada
 * 'indisponivel'. Antes vinha só { status, motivo } e quem lia s.livre.status quebrava
 * ("Cannot read properties of undefined") justamente quando o banco ou o painel estavam fora.
 */
function indisponivel(base, motivo) {
  const fora = { status: 'indisponivel', motivo };
  return { ...base, status: 'indisponivel', motivo, atualizacao: null, disponivel: fora, compromissos: fora, livre: fora, faturas: [], atrasadas: [],
    previsoes: { aReceberEsteMes: [], totalAReceber: null, proximoMes: fora }, mes: fora, alertas: ['finanças fora do ar: ' + motivo],
    metricas: Object.fromEntries(Object.keys(DEFINICOES).map((k) => [k, { status: 'indisponivel', valor: null, motivo, definicao: DEFINICOES[k] }])) };
}

/**
 * Situação financeira estruturada. `contas` é o módulo contas.js já criado (o do painel).
 * Nunca lança: ausência de fonte vira status 'indisponivel'.
 */
function situacaoFinanceira({ contas, agora = Date.now() } = {}) {
  const hoje = hojeSP(agora);
  const base = { fonte: 'contas.js (os mesmos cálculos da aba Dinheiro do painel)', hoje };
  if (!contas || typeof contas.livre !== 'function' || typeof contas.doPainel !== 'function') return indisponivel(base, 'módulo de contas não carregado');
  let p, v, proj = null;
  try { p = contas.doPainel(new Date(agora)); } catch (e) { return indisponivel(base, 'painel de contas falhou: ' + e.message); }
  if (!p || typeof p !== 'object') return indisponivel(base, 'painel de contas sem dados');
  try { v = contas.livre(p); } catch (e) { v = null; base.erroLivre = e.message; }
  try { proj = contas.projecao ? contas.projecao(new Date(agora)) : null; } catch { proj = null; }

  const leituras = (v && v.leituras) || null;
  // mesma regra de frescor do painel: o estado (atual, desatualizado, erro, nunca_lido) já vem pronto de contas.livre().leituras
  const leituraDe = (l) => (l && l.validaEm
    ? { em: l.validaEm, lidoEm: quando(l.validaEm), ha: idade(l.validaEm, agora), estado: l.estado || 'atual', tentativaEm: l.tentativaEm || null, motivo: l.motivo || null }
    : { status: 'sem leitura', estado: (l && l.estado) || (l && l.motivo ? 'erro' : 'nunca_lido'), tentativaEm: (l && l.tentativaEm) || null, motivo: (l && l.motivo) || null });
  const atualizacao = leituras ? {
    saldo: leituraDe(leituras.saldo),
    faturas: leituraDe(leituras.faturas),
    extrato: leituraDe(leituras.extrato),
    falhas: [leituras.saldo.motivo && `saldo: ${leituras.saldo.motivo}`, leituras.faturas.motivo && `faturas: ${leituras.faturas.motivo}`, leituras.extrato && leituras.extrato.motivo && `extrato: ${leituras.extrato.motivo}`].filter(Boolean),
    snapshot: v.snapshot || null,
  } : null;

  // ---- dinheiro que existe hoje (lido do banco)
  const disponivel = v ? {
    status: v.status === 'parcial' || v.conta === null ? 'parcial' : 'ok',
    emConta: v.conta === null ? null : v.conta,
    disponivelAgora: v.disponivelAgora == null ? v.conta : v.disponivelAgora,
    porConta: v.contas.map((c) => ({ conta: c.nome, valor: c.valor })),
    reservas: v.guardado,
    reservasLivres: v.reservasLivres == null ? v.composicao.saldo.guardadoLivre : v.reservasLivres,
    reservasBloqueadas: v.reservasBloqueadas || 0,
    patrimonio: v.patrimonio == null ? null : v.patrimonio,
    total: v.patrimonio == null ? null : v.composicao.saldo.total,
  } : { status: 'indisponivel', motivo: 'saldo do banco ainda não lido' + (atualizacao && atualizacao.falhas.length ? ` (${atualizacao.falhas.join('; ')})` : '') };

  // ---- compromissos já conhecidos deste mês (contas em aberto + faturas + parcelas do ciclo)
  const faturas = estadosDasFaturas(p.cartoes, hoje);
  const contasEmAberto = (p.aPagar || []).filter((x) => x.data.slice(0, 7) === p.mes).map((x) => ({ nome: x.nome, valor: x.valor, vence: x.data, vencida: x.data < hoje, previsto: !!x.previsto }));
  const compromissos = v ? {
    status: 'ok',
    contasEmAberto,
    // já está em contasEmAberto quando tem lançamento: aqui só a que o contrato mostra sem conta lançada
    casa: p.cartoes && p.cartoes.casa && !p.cartoes.casa.paga && !(p.aPagar || []).some((x) => x.n != null && x.n === p.cartoes.casa.n) ? { nome: 'Prestação da casa', valor: p.cartoes.casa.valor } : null,
    faturasACobrir: v.cartoes,
    cobertosPorGarantia: v.cobertosPorGarantia || 0,
    liquidoEmConta: v.compromissoLiquidoEmConta == null ? v.composicao.compromisso.total : v.compromissoLiquidoEmConta,
    total: v.composicao.compromisso.total,
    conferencia: v.detalheCompromissos ? { confere: v.detalheCompromissos.confere, diferenca: v.detalheCompromissos.diferenca } : null,
  } : { status: 'indisponivel', motivo: 'sem saldo lido, o painel não fecha o compromisso' };

  // ---- o que sobra em conta depois dos compromissos, sem tocar nas reservas
  const livre = v ? {
    status: v.livre == null ? 'indisponivel' : v.status === 'parcial' ? 'parcial' : 'ok',
    valor: v.livre == null ? null : v.livre,
    disponivelAgora: v.disponivelAgora == null ? v.conta : v.disponivelAgora,
    reservasSeparadas: v.guardado,
    margemSemReservas: v.livre == null ? null : v.livre,
    margemComGarantia: v.margemComGarantia == null ? v.livre : v.margemComGarantia,
    regra: 'saldo em conta corrente − compromissos brutos do mês (contas + casa + cartões); reservas ficam separadas e garantia confirmada é explicada à parte; o que ainda vai entrar NÃO conta',
    ...(v.livre == null ? { motivo: 'saldo em conta corrente indisponível/parcial' } : {}),
  } : { status: 'indisponivel', motivo: disponivel.motivo };

  const previsoes = {
    aReceberEsteMes: (p.aReceber || []).map((x) => ({ nome: x.nome, valor: x.valor, data: x.data })),
    totalAReceber: reais(somaC(p.aReceber || [])),
    proximoMes: proj && !proj.semDados ? { mes: proj.mes, saldoPrevistoFim: proj.saldo, entra: proj.totais.entra, contas: proj.totais.contas, faturas: proj.totais.cartoes, seGastarNoRitmo: proj.noRitmo ? proj.noRitmo.saldo : null } : { status: 'indisponivel' },
  };

  const mes = { mes: p.mes, entradasLancadas: p.entradas, despesasLancadas: p.despesas, nota: 'lançamentos do controle de contas; NÃO são saldo do banco' };
  const atrasadas = (p.atrasadas || []).map((x) => ({ nome: x.nome, valor: x.valor, venceu: x.data }));

  const alertas = [];
  if (livre.status !== 'indisponivel' && livre.valor < 0) alertas.push(`faltam ${brl(-livre.valor)} para cobrir os compromissos do mês com o que há hoje`);
  for (const f of faturas.filter((x) => x.estado === 'vencida')) alertas.push(`fatura ${f.cartao} vencida em ${diaBR(f.vence)}: falta ${brl(f.valor)}`);
  for (const c of contasEmAberto.filter((x) => x.vencida)) alertas.push(`conta ${c.nome} venceu em ${diaBR(c.vence)} e segue em aberto (${brl(c.valor)})`);
  if (compromissos.conferencia && !compromissos.conferencia.confere) alertas.push(`os itens do compromisso diferem do total em ${brl(compromissos.conferencia.diferenca)} (conferir no painel)`);
  if (atualizacao && atualizacao.falhas.length) alertas.push('última leitura falhou — ' + atualizacao.falhas.join('; '));

  if (!v) alertas.push('sem saldo do banco verificado: lançamentos do controle (entradas/despesas) NÃO substituem o saldo em conta');
  else if (v.conta === null) alertas.push('leitura parcial: saldo em conta corrente ausente; não use zero como saldo');
  const saida = { ...base, status: v ? 'ok' : 'parcial', atualizacao, disponivel, compromissos, livre, faturas, atrasadas, previsoes, mes: v ? mes : { ...mes, nota: mes.nota + '; sem saldo lido, não use estes números como saldo' }, alertas };
  // Decisão-do-dono (21/12/2026, "Próximos 30 dias"; 23/12/2026, cartões e próximo salário): Falta pagar, Total a pagar e Pode gastar vêm do cálculo único do painel (totais-painel.js).
  try { const t = require('./totais-painel').calcularTotais({}, new Date(agora), { contasPainel: p, livre: v }); saida.faltaPagar = t.faltaPagar; saida.cartoesAPagar = t.cartoes; saida.totalAPagar = t.totalAPagar; saida.podeGastar = t.podeGastar; if (p.proventos) saida.previsoes.proventosDaEmpresa = p.proventos.itens.slice(0, 16).map((x) => ({ nome: x.nome, valor: x.valor, data: x.data, situacao: x.situacao || 'previsão' })); if (t.mes.entradas) saida.entradasDoMes = t.mes.entradas.map((x) => ({ nome: x.nome, valor: x.valor, nota: x.nota })); } catch { /* sem totais: as métricas ficam indisponíveis */ }
  saida.metricas = metricas(saida, { painel: p, livreDoPainel: v });
  return saida;
}

/**
 * R29 — Dicionário ÚNICO das métricas financeiras. Painel e WhatsApp leem o mesmo número para a
 * mesma métrica, período e leitura (snapshot): cada uma vem dos cálculos do contas.js (livre,
 * doPainel, projecao) já feitos acima — nada é somado de novo aqui com outra regra. Métrica sem
 * fonte é 'indisponivel' com o motivo, nunca 0.
 */
const DEFINICOES = {
  saldo_conta_corrente: 'saldo disponível agora em conta corrente, lido do banco; não inclui reservas, limite ou previsão',
  disponivel_agora: 'saldo em conta corrente disponível agora (sem reservas, cartão, limite ou previsão)',
  reservas: 'guardado/investido no banco; não é saldo livre em conta corrente',
  reservas_livres: 'parte das reservas não bloqueada e sem vínculo de garantia com fatura',
  reservas_vinculadas: 'parte das reservas que serve de garantia a uma fatura (vínculo por ID); não é saldo livre',
  reservas_indisponiveis: 'reservas bloqueadas ou sem resgate imediato; não é saldo livre',
  patrimonio_caixa_reservas: 'saldo em conta corrente + reservas (não é dinheiro livre; transferência/resgate não muda o patrimônio)',
  limite_credito: 'limite do cartão ou cheque especial; nunca é saldo livre',
  compromissos_do_mes: 'compromissos brutos: contas em aberto do mês (com a prestação da casa) + cartões pelo valor devido normalizado',
  cobertos_por_garantia: 'parte das faturas com vínculo de garantia comprovado por ID; não assume liquidação',
  saldo_livre: 'margem após compromissos: saldo em conta corrente − compromissos brutos; não toca nas reservas; previsão de entradas fica de fora',
  margem_apos_compromissos: 'mesma margem do saldo_livre: saldo em conta − compromissos brutos, sem reservas',
  margem_com_garantia: 'margem alternativa se a garantia vinculada por ID cobrir a fatura; explicativa, sem assumir resgate',
  fatura_atual: 'faturas abertas (total informado pelo banco) + parcelas do ciclo; a lista de compras é só detalhe',
  faturas_fechadas_a_pagar: 'faturas já fechadas que faltam pagar (inclui vencidas)',
  proxima_fatura: 'faturas previstas para o mês que vem (parcelas que continuam + compras do ciclo atual)',
  parcelas_futuras: 'o que ainda falta pagar de compras parceladas depois do ciclo atual',
  contas_previstas: 'contas do mês ainda não pagas (lançadas ou recorrentes previstas)',
  a_receber_no_mes: 'entradas previstas para o mês (não entram no saldo livre)',
  falta_pagar_30_dias: 'contas em aberto que vencem nos próximos 30 dias (o mesmo "Falta pagar" do painel, totais-painel.js); inclui a prestação da casa; não inclui faturas de cartão',
  total_a_pagar_30_dias: 'Falta pagar + faturas de cartão que vencem nos próximos 30 dias ou já venceram (compras + parcelas do ciclo + fechada em aberto): o mesmo "Total a pagar" do painel',
  pode_gastar_agora: 'saldo em conta corrente (sem reservas) + próximo salário previsto na janela (pela folha de pagamento, quando há; podeGastar.salario.folha traz a conta e a faixa) − total a pagar dos próximos 30 dias (contas com a casa + cartões); VR e bonificação não entram (o mesmo "Pode gastar agora" do painel). Use esta métrica para "quanto posso gastar?"',
};
function metricas(s, { painel = null, livreDoPainel = null } = {}) {
  const snap = s.atualizacao && s.atualizacao.saldo && s.atualizacao.saldo.em ? s.atualizacao.saldo.em : null;
  const ok = (valor, fonte) => valor === null || valor === undefined || !Number.isFinite(Number(valor))
    ? { status: 'indisponivel', valor: null, motivo: 'valor sem fonte confiável', fonte, snapshot: snap }
    : { status: 'ok', valor: reais(centavos(valor)), fonte, snapshot: snap, estadoFonte: 'real' };
  const fora = (motivo) => ({ status: 'indisponivel', valor: null, motivo, snapshot: null });
  const v = livreDoPainel, k = Array.isArray(painel?.cartoes?.lista) && painel.cartoes.lista.length ? painel.cartoes : null;
  const semSaldo = 'saldo do banco não lido' + (s.disponivel && s.disponivel.motivo ? ` (${s.disponivel.motivo})` : '');
  const somaFat = (estados) => reais((s.faturas || []).filter((f) => estados.includes(f.estado)).reduce((a, f) => a + centavos(f.valor) + (f.estado === 'aberta' ? centavos(f.parcelasNoCiclo || 0) : 0), 0));
  const m = {
    saldo_conta_corrente: v ? ok(v.conta, 'contas.livre().conta') : fora(semSaldo),
    disponivel_agora: v ? ok(v.disponivelAgora == null ? v.conta : v.disponivelAgora, 'contas.livre().disponivelAgora') : fora(semSaldo),
    reservas: v ? ok(v.guardado, 'contas.livre().guardado') : fora(semSaldo),
    reservas_livres: v ? ok(v.reservasLivres == null ? v.composicao.saldo.guardadoLivre : v.reservasLivres, 'contas.livre().reservasLivres') : fora(semSaldo),
    reservas_vinculadas: v ? ok(v.reservasVinculadas || 0, 'contas.livre().reservasVinculadas') : fora(semSaldo),
    reservas_indisponiveis: v ? ok(v.reservasIndisponiveis || 0, 'contas.livre().reservasIndisponiveis') : fora(semSaldo),
    patrimonio_caixa_reservas: v ? ok(v.patrimonio == null ? v.composicao.saldo.total : v.patrimonio, 'contas.livre().patrimonio') : fora(semSaldo),
    limite_credito: fora('o banco não informa limite para a ponte'),
    compromissos_do_mes: v ? ok(v.composicao.compromisso.total, 'contas.livre().composicao.compromisso.total') : fora('sem saldo lido, o painel não fecha o compromisso'),
    cobertos_por_garantia: v ? ok(v.cobertosPorGarantia || 0, 'contas.livre().cobertosPorGarantia') : fora(semSaldo),
    saldo_livre: v ? ok(v.livre, 'contas.livre().livre') : fora(semSaldo),
    margem_apos_compromissos: v ? ok(v.livre, 'contas.livre().livre') : fora(semSaldo),
    margem_com_garantia: v ? ok(v.margemComGarantia == null ? v.livre : v.margemComGarantia, 'contas.livre().margemComGarantia') : fora(semSaldo),
    fatura_atual: k ? ok(somaFat(['aberta']), 'cartões lidos do banco (aVista + parcelas do ciclo)') : fora('faturas do cartão ainda não lidas'),
    faturas_fechadas_a_pagar: k ? ok(somaFat(['fechada', 'vencida']), 'cartões lidos do banco (fechada.falta)') : fora('faturas do cartão ainda não lidas'),
    proxima_fatura: s.previsoes && s.previsoes.proximoMes && s.previsoes.proximoMes.faturas != null ? ok(s.previsoes.proximoMes.faturas, 'contas.projecao().totais.cartoes') : fora('sem projeção do próximo mês (falta saldo lido)'),
    parcelas_futuras: k ? ok((s.faturas || []).filter((f) => f.estado === 'futura').reduce((a, f) => a + (Number(f.restante) || 0), 0), 'parcelas lidas do banco') : fora('faturas do cartão ainda não lidas'),
    contas_previstas: painel ? ok((s.compromissos && s.compromissos.contasEmAberto ? s.compromissos.contasEmAberto : (painel.aPagar || []).filter((x) => x.data.slice(0, 7) === painel.mes)).reduce((a, x) => a + (Number(x.valor) || 0), 0), 'contas.doPainel().aPagar do mês') : fora('painel de contas sem dados'),
    falta_pagar_30_dias: s.faltaPagar && s.faltaPagar.total != null ? ok(s.faltaPagar.total, 'totais-painel.faltaPagar.total (' + s.faltaPagar.quantidade + ' contas, ' + s.faltaPagar.rotulo + ')') : fora('contas dos próximos 30 dias sem total (conta sem valor ou painel sem dados)'),
    pode_gastar_agora: s.podeGastar && s.podeGastar.valor != null ? ok(s.podeGastar.valor, 'totais-painel.podeGastar.valor (saldo' + (s.podeGastar.salario ? ' + salário previsto' : '') + ' − contas − cartões, ' + (s.faltaPagar ? s.faltaPagar.rotulo : '') + ')') : fora(s.podeGastar && s.podeGastar.saldo != null ? 'incompleto: ' + s.podeGastar.motivos.join('; ') : semSaldo),
    total_a_pagar_30_dias: s.totalAPagar && s.totalAPagar.total != null ? ok(s.totalAPagar.total, 'totais-painel.totalAPagar.total') : fora('contas dos próximos 30 dias sem total'),
    a_receber_no_mes: painel ? ok((painel.aReceber || []).reduce((a, x) => a + (Number(x.valor) || 0), 0), 'contas.doPainel().aReceber') : fora('painel de contas sem dados'),
  };
  for (const nome of ['fatura_atual', 'faturas_fechadas_a_pagar', 'parcelas_futuras']) {
    if (m[nome].status === 'ok') m[nome].snapshot = s.atualizacao?.faturas?.em || null;
  }
  // conta ou cartão sem valor comprovado: o número existe, mas não é certo
  if (s.totalAPagar && s.totalAPagar.incompleto) for (const nome of ['total_a_pagar_30_dias', 'pode_gastar_agora']) if (m[nome].status === 'ok') Object.assign(m[nome], { status: 'parcial', motivo: 'incompleto: ' + s.totalAPagar.motivos.join('; ') });
  const semValor = (s.faturas || []).filter((f) => f.aConferir).map((f) => f.cartao);
  if (semValor.length && m.fatura_atual.status === 'ok') Object.assign(m.fatura_atual, { status: 'parcial', motivo: 'incompleto: fatura a conferir de ' + semValor.join(', ') });
  for (const [k2, x] of Object.entries(m)) x.definicao = DEFINICOES[k2];
  return m;
}

/**
 * R27: projeção do PERÍODO pedido ("e em março?"), não sempre do próximo mês. O próximo mês vem da
 * projeção do painel (contas.projecao); os seguintes encadeiam o saldo previsto com os lançamentos
 * previstos de cada mês (contas a pagar e a receber do controle). Mês sem nenhum lançamento previsto
 * fica em `naoCobertos` e o saldo dali em diante vira indisponível: não se inventa mês vazio como zero.
 * Faturas de cartão além do próximo mês só entram se já estiverem lançadas como conta.
 */
function projecaoDoPeriodo({ contas, periodo, agora = Date.now(), maxMeses = 24 } = {}) {
  if (!periodo || !periodo.de) return null;
  const base = { periodo: { de: periodo.de, ate: periodo.ate, rotulo: periodo.rotulo || null } };
  if (!contas || typeof contas.projecao !== 'function' || typeof contas.doPainel !== 'function') return { ...base, status: 'indisponivel', motivo: 'módulo de contas não carregado' };
  let proj;
  try { proj = contas.projecao(new Date(agora)); } catch (e) { return { ...base, status: 'indisponivel', motivo: 'projeção do painel falhou: ' + e.message }; }
  if (!proj) return { ...base, status: 'indisponivel', motivo: 'sem saldo lido do banco, o painel não projeta' };
  const meses = [];
  const ultimo = periodo.ate.slice(0, 7);
  let m = periodo.de.slice(0, 7) < proj.mes ? proj.mes : periodo.de.slice(0, 7);
  for (; m <= ultimo && meses.length < maxMeses; m = HSP.somarMeses(m, 1)) meses.push(m);
  const foraDoLimite = m <= ultimo ? `${m} em diante não foi projetado (limite de ${maxMeses} meses por pergunta)` : null;
  const saida = [], naoCobertos = [];
  let saldo = proj.saldo, confiavel = true;
  // 13º e férias marcadas, pela folha de pagamento; o salário já vem dos lançamentos
  let proventos = []; try { proventos = ((contas.proventosPrevistos && contas.proventosPrevistos(new Date(agora), maxMeses)) || { itens: [] }).itens.filter((x) => x.tipo !== 'salario'); } catch { proventos = []; }
  for (let mm = proj.mes; mm <= (meses[meses.length - 1] || proj.mes); mm = HSP.somarMeses(mm, 1)) {
    let linha;
    if (mm === proj.mes) {
      linha = { mes: mm, entra: proj.totais.entra, sai: reais(centavos(proj.totais.contas) + centavos(proj.totais.cartoes)), contas: proj.totais.contas, faturas: proj.totais.cartoes, saldoPrevistoFim: proj.semDados ? null : proj.saldo, origem: 'projeção do painel (aba Próximo mês)', coberto: !proj.semDados };
      if (proj.semDados) { confiavel = false; naoCobertos.push(mm); }
    } else {
      let p = null;
      try { p = contas.doPainel(new Date(HSP.inicioDoDia(`${mm}-15`))); } catch { p = null; }
      const doMes = (l) => (l || []).filter((x) => x && typeof x.data === 'string' && x.data.slice(0, 7) === mm);
      const entraL = doMes(p && p.aReceber), saiL = doMes(p && p.aPagar);
      const coberto = entraL.length + saiL.length > 0;
      if (!coberto) { naoCobertos.push(mm); confiavel = false; }
      const daFolha = proventos.filter((x) => x.mes === mm), entra = reais(somaC([...entraL, ...daFolha])), sai = reais(somaC(saiL));
      if (confiavel) saldo = reais(centavos(saldo) + centavos(entra) - centavos(sai));
      linha = { mes: mm, entra, sai, contas: sai, faturas: null, saldoPrevistoFim: confiavel ? saldo : null, origem: 'lançamentos previstos do controle de contas', coberto, ...(daFolha.length ? { proventos: daFolha.map((x) => ({ nome: x.nome, valor: x.valor, data: x.data })) } : {}),
        ...(coberto ? {} : { motivo: 'nenhum lançamento previsto para este mês' }), ...(!confiavel && coberto ? { motivo: 'um mês anterior não tem lançamentos previstos: o saldo acumulado não é confiável' } : {}) };
    }
    if (meses.includes(mm)) saida.push(linha);
  }
  return { ...base, status: saida.every((x) => !x.coberto) ? 'indisponivel' : naoCobertos.length || foraDoLimite ? 'parcial' : 'ok', meses: saida, naoCobertos,
    hipoteses: ['parte do saldo de hoje e da projeção do painel para o próximo mês', 'soma só o que está lançado como previsto (salário, contas fixas, parcelas lançadas)', 'faturas de cartão além do próximo mês só se lançadas como conta', 'gasto variável não lançado não entra'],
    ...(foraDoLimite ? { foraDoLimite } : {}) };
}

/** Linha curta e determinística para perguntas diretas ("quanto tenho livre?"). */
function textoCurto(s) {
  if (!s || !s.livre || s.livre.status === 'indisponivel' || s.livre.valor == null || !s.disponivel || s.disponivel.emConta == null || !s.compromissos) return `Não consigo dizer quanto sobra agora: ${(s && ((s.livre && s.livre.motivo) || s.motivo)) || 'sem dados do banco'}.`;
  const at = s.atualizacao && s.atualizacao.saldo.lidoEm ? ` (saldo lido em ${s.atualizacao.saldo.lidoEm})` : '';
  const riscos = [];
  if (s.livre.valor < 0) riscos.push('a margem está negativa');
  if (s.livre.status === 'parcial' || s.disponivel.status === 'parcial') riscos.push('leitura parcial');
  if ((s.atualizacao && s.atualizacao.falhas || []).length) riscos.push('a última leitura falhou');
  return `Disponível agora: *${brl(s.disponivel.emConta)}* em conta corrente${at}. Sobram *${brl(s.livre.valor)}* em conta após os compromissos do mês, sem tocar nas reservas; compromissos: ${brl(s.compromissos.total)}${s.compromissos.cobertosPorGarantia ? `; garantia vinculada: ${brl(s.compromissos.cobertosPorGarantia)}` : ''}; reservas separadas: ${brl(s.disponivel.reservas || 0)}.${riscos.length ? ' Riscos: ' + riscos.join(', ') + '.' : ''}`;
}

/** "Quanto posso gastar?": o "Pode gastar agora" do painel, com a mesma conta (totais-painel.js). */
function textoPodeGastar(s) {
  const at = s && s.atualizacao && s.atualizacao.saldo && s.atualizacao.saldo.lidoEm ? ` (saldo lido em ${s.atualizacao.saldo.lidoEm})` : '';
  return (s && s.faltaPagar && require('./totais-painel').frasePodeGastar(s, at)) || textoCurto(s);
}

module.exports = { textoPodeGastar, situacaoFinanceira, projecaoDoPeriodo, metricas, DEFINICOES, indisponivel, estadosDasFaturas, textoCurto, hojeSP, quando, brl };
