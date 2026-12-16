'use strict';
// R21 — Priorização de pendências por CONSEQUÊNCIA, não só por data.
// Determinístico: junta itens de finanças, agenda, estoque, encomendas e acompanhamentos numa
// lista única, classifica (emergência / hoje / semana / futuro / conferir / lembrete / oportunidade)
// e explica o motivo de cada posição. A IA recebe a lista pronta e só redige — e o "por quê?"
// seguinte tem a justificativa gravada na análise.

const DIA = 86400000, FUSO = -3 * 3600000;
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hojeSP = (agora) => new Date(agora + FUSO).toISOString().slice(0, 10);
const diasAte = (iso, agora) => (iso ? Math.round((Date.parse(String(iso).slice(0, 10) + 'T12:00:00Z') - Date.parse(hojeSP(agora) + 'T12:00:00Z')) / DIA) : null);

// gravidade base por tipo de consequência (0–60); prazo soma até 35; ação exigida soma 5
const GRAVIDADE = {
  saldo_negativo: 60,      // não há dinheiro para os compromissos: juros, cheque especial, conta recusada
  fatura_vencida: 55,      // juros rotativos e multa correndo
  conta_vencida: 50,       // multa/juros, risco de corte (energia, água, internet)
  animal_sem_comida: 50,   // bem-estar de um animal da casa
  essencial_em_falta: 35,  // rotina da casa afetada
  fatura_a_vencer: 30,
  conta_a_vencer: 28,
  encomenda_atrasada: 22,
  integracao_parada: 20,   // dados ficam velhos e alertas deixam de chegar
  compromisso: 15,         // agenda pessoal (corte de cabelo etc.)
  acompanhamento_novidade: 12,
  acabando: 10,
  conferir: 8,
  oportunidade: 4,
};
const ESSENCIAL = /arroz|feijao|cafe|leite|papel higienico|sabonete|pasta de dente|agua|gas|oleo|acucar|sabao/;
const ANIMAL = /racao|areia|pet|gato|cachorro|petisco/;

/** Normaliza as fontes reais em itens {tipo, titulo, prazo?, valor?, fonte}. */
function coletar({ financas = null, agenda = null, estoque = null, encomendas = null, acompanhamentos = null, integracoes = null } = {}, agora = Date.now()) {
  const itens = [];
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
    const prazo = typeof quando === 'number' ? new Date(quando + FUSO).toISOString().slice(0, 10) : String(quando).slice(0, 10);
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
    else if (d != null && d <= 0) faixa = 'hoje';
    else if (['essencial_em_falta', 'integracao_parada'].includes(i.tipo)) faixa = 'hoje';
    else if (d != null && d <= 7) faixa = 'semana';
    else if (i.tipo === 'conferir' || i.tipo === 'acompanhamento_novidade') faixa = 'conferir';
    else if (i.tipo === 'oportunidade') faixa = 'oportunidade';
    else if (i.tipo === 'acabando') faixa = 'semana';
    else faixa = d != null ? 'futuro' : 'lembrete';
    const porque = [
      ({ saldo_negativo: 'falta dinheiro para os compromissos (risco de juros e conta recusada)', fatura_vencida: 'fatura vencida acumula juros e multa todo dia', conta_vencida: 'conta vencida gera multa e pode levar a corte', animal_sem_comida: 'um animal da casa fica sem comida', essencial_em_falta: 'item essencial da rotina em falta', fatura_a_vencer: 'fatura fechada com vencimento marcado', conta_a_vencer: 'conta com vencimento marcado', encomenda_atrasada: 'entrega passou da previsão', integracao_parada: 'os dados deixam de ser atualizados', compromisso: 'compromisso pessoal na agenda; perder tem consequência baixa', acompanhamento_novidade: 'há novidade em algo que você pediu para acompanhar', acabando: 'vai acabar em breve' })[i.tipo] || 'pendência',
      d == null ? null : d < 0 ? `venceu há ${-d} dia(s)` : d === 0 ? 'é hoje' : `daqui a ${d} dia(s)`,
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
