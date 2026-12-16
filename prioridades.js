'use strict';
// R21 — Priorização de pendências por CONSEQUÊNCIA, não só por data.
// Determinístico: junta itens de finanças, agenda, estoque, encomendas e acompanhamentos numa
// lista única, classifica (emergência / hoje / semana / futuro / conferir / lembrete / oportunidade)
// e explica o motivo de cada posição. A IA recebe a lista pronta e só redige — e o "por quê?"
// seguinte tem a justificativa gravada na análise.

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const H = require('./hora-sp');
// R25: prazo em ISO com hora ("2026-12-17T01:00:00Z" = 16/12 22h em SP) é lido no dia de São Paulo, não cortado em UTC.
const diasAte = (iso, agora) => (iso ? H.diasAte(iso, agora) : null);

// gravidade base por tipo de consequência (0–60); prazo soma até 35; ação exigida soma 5
const GRAVIDADE = {
  saldo_negativo: 60,      // não há dinheiro para os compromissos: juros, cheque especial, conta recusada
  fatura_vencida: 55,      // juros rotativos e multa correndo
  conta_vencida: 50,       // multa/juros, risco de corte (energia, água, internet)
  risco_caixa: 45,         // R25c: contas antes da próxima entrada passam do saldo em conta
  animal_sem_comida: 50,   // bem-estar de um animal da casa
  essencial_em_falta: 35,  // rotina da casa afetada
  fatura_a_vencer: 30,
  conta_a_vencer: 28,
  reposicao_acima_do_livre: 24, // R25c: repor o que falta custa mais do que sobra no mês
  encomenda_atrasada: 22,
  integracao_parada: 20,   // dados ficam velhos e alertas deixam de chegar
  compromisso: 15,         // agenda pessoal (corte de cabelo etc.)
  acompanhamento_novidade: 12,
  acabando: 10,
  conferir: 8,
  gasto_acima_do_normal: 8, // R25c: categoria bem acima do período anterior
  oportunidade: 4,
};
const ESSENCIAL = /arroz|feijao|cafe|leite|papel higienico|sabonete|pasta de dente|agua|gas|oleo|acucar|sabao/;
const ANIMAL = /racao|areia|pet|gato|cachorro|petisco/;

/** Normaliza as fontes reais em itens {tipo, titulo, prazo?, valor?, fonte}. */
function coletar({ financas = null, agenda = null, estoque = null, encomendas = null, acompanhamentos = null, integracoes = null, cruzamentos = null } = {}, agora = Date.now()) {
  const itens = [];
  // R25c: conclusões que só aparecem cruzando fontes (cruzamentos.js) já vêm com tipo, motivo e fontes
  for (const c of Array.isArray(cruzamentos) ? cruzamentos : []) if (c && c.tipo && c.titulo) itens.push({ ...c, fonte: (c.fontes || []).join(' × ') || 'cruzamento' });
  if (financas && financas.status !== 'indisponivel') {
    if (financas.livre && financas.livre.status === 'ok' && financas.livre.valor < 0) itens.push({ tipo: 'saldo_negativo', titulo: `Faltam R$ ${(-financas.livre.valor).toFixed(2)} para cobrir os compromissos do mês`, valor: -financas.livre.valor, fonte: 'finanças' });
    for (const f of financas.faturas || []) {
      if (f.estado === 'vencida') itens.push({ tipo: 'fatura_vencida', titulo: `Fatura ${f.cartao} vencida`, prazo: f.vence, valor: f.valor, fonte: 'cartões' });
      else if (f.estado === 'fechada') itens.push({ tipo: 'fatura_a_vencer', titulo: `Fatura ${f.cartao} fechada`, prazo: f.vence, valor: f.valor, fonte: 'cartões' });
    }
    for (const c of (financas.compromissos && financas.compromissos.contasEmAberto) || []) itens.push({ tipo: c.vencida ? 'conta_vencida' : 'conta_a_vencer', titulo: `Conta ${c.nome}`, prazo: c.vence, valor: c.valor, fonte: 'contas' });
    for (const c of financas.atrasadas || []) itens.push({ tipo: 'conta_vencida', titulo: `Conta ${c.nome} (mês anterior)`, prazo: c.venceu, valor: c.valor, fonte: 'contas' });
  }
  for (const a of Array.isArray(agenda) ? agenda : []) {
    const quando = a.quando || a.data || a.em || null;
    if (!quando) continue;
    const prazo = H.dia(quando);
    if (!prazo) continue;
    if (diasAte(prazo, agora) < 0) continue;
    itens.push({ tipo: 'compromisso', titulo: a.texto || a.titulo || a.nome || 'compromisso', prazo, fonte: 'agenda' });
  }
  for (const i of Array.isArray(estoque) ? estoque : []) {
    const nome = norm(i.nome);
    if (i.estado === 'acabou') itens.push({ tipo: ANIMAL.test(nome) ? 'animal_sem_comida' : ESSENCIAL.test(nome) ? 'essencial_em_falta' : 'acabando', titulo: `${i.nome} acabou`, fonte: 'estoque' });
    else if (i.estado === 'acabando' || i.estado === 'pouco') itens.push({ tipo: ANIMAL.test(nome) ? 'essencial_em_falta' : 'acabando', titulo: `${i.nome} acabando`, fonte: 'estoque' });
  }
  for (const e of Array.isArray(encomendas) ? encomendas : []) {
    const prev = e.previsao || e.prevista || null;
    if (prev && !e.entregue && diasAte(prev, agora) < 0) itens.push({ tipo: 'encomenda_atrasada', titulo: `Encomenda ${e.nome || e.codigo || ''} atrasada`.trim(), prazo: prev, fonte: 'encomendas' });
  }
  for (const a of Array.isArray(acompanhamentos) ? acompanhamentos : []) if (a.novidade) itens.push({ tipo: 'acompanhamento_novidade', titulo: `Novidade: ${a.assunto}`, fonte: 'acompanhamentos' });
  for (const g of Array.isArray(integracoes) ? integracoes : []) if (g && g.ok === false) itens.push({ tipo: 'integracao_parada', titulo: `${g.nome} sem atualizar${g.motivo ? ': ' + g.motivo : ''}`, fonte: 'integrações' });
  return itens;
}

/** Pontua e classifica. Retorna a lista ordenada com faixa e motivo legível. */
function classificar(itens, agora = Date.now()) {
  return (itens || []).map((i) => {
    const g = GRAVIDADE[i.tipo] ?? 10, d = diasAte(i.prazo, agora);
    const prazo = d == null ? 0 : d < 0 ? 35 : d === 0 ? 30 : d <= 2 ? 22 : d <= 7 ? 12 : 3;
    const pontos = g + prazo + (i.valor ? Math.min(10, Math.log10(1 + i.valor) * 3) : 0);
    let faixa;
    if (['saldo_negativo', 'fatura_vencida', 'animal_sem_comida'].includes(i.tipo) || (i.tipo === 'conta_vencida' && i.valor)) faixa = 'emergencia';
    else if (i.tipo === 'risco_caixa') faixa = d != null && d > 7 ? 'semana' : 'hoje'; // aperto de caixa nos próximos dias pede ação já
    else if (d != null && d <= 0) faixa = 'hoje';
    else if (['essencial_em_falta', 'integracao_parada'].includes(i.tipo)) faixa = 'hoje';
    else if (d != null && d <= 7) faixa = 'semana';
    else if (i.tipo === 'conferir' || i.tipo === 'acompanhamento_novidade' || i.tipo === 'gasto_acima_do_normal') faixa = 'conferir';
    else if (i.tipo === 'reposicao_acima_do_livre') faixa = 'semana';
    else if (i.tipo === 'oportunidade') faixa = 'oportunidade';
    else if (i.tipo === 'acabando') faixa = 'semana';
    else faixa = d != null ? 'futuro' : 'lembrete';
    const porque = [
      ({ saldo_negativo: 'falta dinheiro para os compromissos (risco de juros e conta recusada)', fatura_vencida: 'fatura vencida acumula juros e multa todo dia', conta_vencida: 'conta vencida gera multa e pode levar a corte', animal_sem_comida: 'um animal da casa fica sem comida', essencial_em_falta: 'item essencial da rotina em falta', fatura_a_vencer: 'fatura fechada com vencimento marcado', conta_a_vencer: 'conta com vencimento marcado', encomenda_atrasada: 'entrega passou da previsão', risco_caixa: 'o dinheiro em conta não cobre o que vence antes da próxima entrada', integracao_parada: 'os dados deixam de ser atualizados', compromisso: 'compromisso pessoal na agenda; perder tem consequência baixa', acompanhamento_novidade: 'há novidade em algo que você pediu para acompanhar', acabando: 'vai acabar em breve', oportunidade: 'dá para economizar', reposicao_acima_do_livre: 'a reposição não cabe no que sobra do mês', gasto_acima_do_normal: 'gasto fora do padrão' })[i.tipo] || 'pendência',
      d == null ? null : d < 0 ? `venceu há ${-d} dia(s)` : d === 0 ? 'é hoje' : `daqui a ${d} dia(s)`,
      i.porque || null, // R25c: o motivo do cruzamento (quais fontes e quanto) vai junto
    ].filter(Boolean).join('; ');
    return { ...i, faixa, pontos: Math.round(pontos), diasAtePrazo: d, porque };
  }).sort((a, b) => b.pontos - a.pontos);
}

const ORDEM_FAIXAS = ['emergencia', 'hoje', 'semana', 'conferir', 'futuro', 'lembrete', 'oportunidade'];
const ROTULO = { emergencia: 'Emergência', hoje: 'Exige ação hoje', semana: 'Esta semana', conferir: 'Conferir', futuro: 'Compromissos futuros', lembrete: 'Lembretes', oportunidade: 'Oportunidades' };

function agrupar(classificados) {
  const g = {};
  for (const i of classificados) (g[i.faixa] = g[i.faixa] || []).push(i);
  return ORDEM_FAIXAS.filter((f) => g[f]).map((f) => ({ faixa: f, rotulo: ROTULO[f], itens: g[f] }));
}

const GUIA_PRIORIDADE = 'PRIORIDADE: quando houver FONTE PENDENCIAS, ela já vem ordenada pelo sistema por consequência (gravidade + prazo + valor), com o campo "porque". Respeite essa ordem e use o "porque" para justificar. Proximidade de data sozinha NÃO é urgência: um corte de cabelo daqui a 2 dias fica atrás de fatura vencida, saldo insuficiente ou animal sem comida. Separe o que exige ação do que é só lembrete.';

module.exports = { coletar, classificar, agrupar, GUIA_PRIORIDADE, GRAVIDADE };
