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

const FUSO_MS = -3 * 3600000; // America/Sao_Paulo (sem horário de verão desde 2019)

const centavos = (v) => Math.round((Number(v) || 0) * 100);
const reais = (c) => c / 100;
const somaC = (lista, campo = 'valor') => (lista || []).reduce((s, x) => s + centavos(x[campo]), 0);
const brl = (v) => (v < 0 ? '-' : '') + 'R$ ' + Math.abs(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Dia de hoje em São Paulo, AAAA-MM-DD. */
function hojeSP(agora = Date.now()) { return new Date(agora + FUSO_MS).toISOString().slice(0, 10); }

/** "16/12 07:40" em São Paulo, a partir de epoch/ISO. */
function quando(em) {
  const t = typeof em === 'number' ? em : Date.parse(em);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t + FUSO_MS), z = (n) => String(n).padStart(2, '0');
  return `${z(d.getUTCDate())}/${z(d.getUTCMonth() + 1)} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}`;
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
    if (c.aVista || parcelasDoCiclo.length) {
      out.push({ cartao: c.nome, estado: 'aberta', valor: c.aVista || 0, parcelasNoCiclo: reais(somaC(parcelasDoCiclo)), fecha: c.fecha || null, vence: c.vence || null,
        conferencia: c.conferencia && !c.conferencia.bate ? { diferenca: c.conferencia.diferenca, nota: 'diferença entre o que o banco mostra e as compras listadas; não é gasto a mais' } : undefined });
    }
    for (const p of parcelasDoCiclo.filter((x) => x.faltam > 1)) {
      out.push({ cartao: c.nome, estado: 'futura', valor: p.valor, descricao: p.nome, parcela: `${p.numero + 1}/${p.total} em diante`, restante: reais(centavos(p.resta) - centavos(p.valor)), termina: p.fim || null, contaNoCompromisso: false });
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
    previsoes: { aReceberEsteMes: [], totalAReceber: null, proximoMes: fora }, mes: fora, alertas: ['finanças fora do ar: ' + motivo] };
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
  const atualizacao = leituras ? {
    saldo: leituras.saldo.validaEm ? { lidoEm: quando(leituras.saldo.validaEm), ha: idade(leituras.saldo.validaEm, agora) } : { status: 'sem leitura' },
    faturas: leituras.faturas.validaEm ? { lidoEm: quando(leituras.faturas.validaEm), ha: idade(leituras.faturas.validaEm, agora) } : { status: 'sem leitura' },
    falhas: [leituras.saldo.motivo && `saldo: ${leituras.saldo.motivo}`, leituras.faturas.motivo && `faturas: ${leituras.faturas.motivo}`].filter(Boolean),
  } : null;

  // ---- dinheiro que existe hoje (lido do banco)
  const disponivel = v ? {
    status: 'ok',
    emConta: v.conta,
    porConta: v.contas.map((c) => ({ conta: c.nome, valor: c.valor })),
    reservas: v.guardado, // guardado/investido; só a parte não comprometida com o cartão do mesmo banco conta como livre
    reservasLivres: v.composicao.saldo.guardadoLivre,
    total: v.composicao.saldo.total,
  } : { status: 'indisponivel', motivo: 'saldo do banco ainda não lido' + (atualizacao && atualizacao.falhas.length ? ` (${atualizacao.falhas.join('; ')})` : '') };

  // ---- compromissos já conhecidos deste mês (contas em aberto + faturas + parcelas do ciclo)
  const faturas = estadosDasFaturas(p.cartoes, hoje);
  const contasEmAberto = (p.aPagar || []).filter((x) => x.data.slice(0, 7) === p.mes).map((x) => ({ nome: x.nome, valor: x.valor, vence: x.data, vencida: x.data < hoje, previsto: !!x.previsto }));
  const compromissos = v ? {
    status: 'ok',
    contasEmAberto,
    casa: p.cartoes && p.cartoes.casa && !p.cartoes.casa.paga ? { nome: 'Prestação da casa', valor: p.cartoes.casa.valor } : null,
    faturasACobrir: v.cartoes, // já descontadas as cobertas pelas reservas do próprio banco do cartão
    total: v.composicao.compromisso.total,
    conferencia: v.detalheCompromissos ? { confere: v.detalheCompromissos.confere, diferenca: v.detalheCompromissos.diferenca } : null,
  } : { status: 'indisponivel', motivo: 'sem saldo lido, o painel não fecha o compromisso' };

  // ---- o que sobra (definição do painel: disponível − compromissos; previsão de entradas fica de fora)
  const livre = v ? { status: 'ok', valor: v.livre, regra: 'saldo em conta + reservas livres − contas em aberto do mês − faturas e parcelas do ciclo; o que ainda vai entrar NÃO conta' } : { status: 'indisponivel', motivo: disponivel.motivo };

  const previsoes = {
    aReceberEsteMes: (p.aReceber || []).map((x) => ({ nome: x.nome, valor: x.valor, data: x.data })),
    totalAReceber: reais(somaC(p.aReceber || [])),
    proximoMes: proj ? { mes: proj.mes, saldoPrevistoFim: proj.saldo, entra: proj.totais.entra, contas: proj.totais.contas, faturas: proj.totais.cartoes, seGastarNoRitmo: proj.noRitmo ? proj.noRitmo.saldo : null } : { status: 'indisponivel' },
  };

  const mes = { mes: p.mes, entradasLancadas: p.entradas, despesasLancadas: p.despesas, nota: 'lançamentos do controle de contas; NÃO são saldo do banco' };
  const atrasadas = (p.atrasadas || []).map((x) => ({ nome: x.nome, valor: x.valor, venceu: x.data }));

  const alertas = [];
  if (livre.status === 'ok' && livre.valor < 0) alertas.push(`faltam ${brl(-livre.valor)} para cobrir os compromissos do mês com o que há hoje`);
  for (const f of faturas.filter((x) => x.estado === 'vencida')) alertas.push(`fatura ${f.cartao} vencida em ${diaBR(f.vence)}: falta ${brl(f.valor)}`);
  for (const c of contasEmAberto.filter((x) => x.vencida)) alertas.push(`conta ${c.nome} venceu em ${diaBR(c.vence)} e segue em aberto (${brl(c.valor)})`);
  if (compromissos.conferencia && !compromissos.conferencia.confere) alertas.push(`os itens do compromisso diferem do total em ${brl(compromissos.conferencia.diferenca)} (conferir no painel)`);
  if (atualizacao && atualizacao.falhas.length) alertas.push('última leitura falhou — ' + atualizacao.falhas.join('; '));

  return { ...base, status: v ? 'ok' : 'parcial', atualizacao, disponivel, compromissos, livre, faturas, atrasadas, previsoes, mes, alertas };
}

/** Linha curta e determinística para perguntas diretas ("quanto tenho livre?"). */
function textoCurto(s) {
  if (!s || !s.livre || s.livre.status !== 'ok' || !s.disponivel || !s.compromissos) return `Não consigo dizer quanto sobra agora: ${(s && ((s.livre && s.livre.motivo) || s.motivo)) || 'sem dados do banco'}.`;
  const at = s.atualizacao && s.atualizacao.saldo.lidoEm ? ` (saldo lido em ${s.atualizacao.saldo.lidoEm})` : '';
  return `Sobram *${brl(s.livre.valor)}* depois das contas e faturas deste mês${at}. Em conta: ${brl(s.disponivel.emConta)}; compromissos: ${brl(s.compromissos.total)}.`;
}

module.exports = { situacaoFinanceira, indisponivel, estadosDasFaturas, textoCurto, hojeSP, quando, brl };
