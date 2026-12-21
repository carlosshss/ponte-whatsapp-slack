'use strict';
// R10/R18 (T-0235): previsão de consumo e reposição da Casa. Taxa a partir de eventos datados
// e quantificados (compra não é consumo), janela configurável, amostra e intervalo explícitos.
// Projeção de ruptura considera o que está em trânsito SOMENTE na data estimada de chegada:
// chegada depois da ruptura mostra dias sem estoque e quantidade faltante; sem ETA, marca
// incerteza. Sem histórico suficiente não existe estimativa — o item continua na lista com o
// motivo. Nada aqui compra nem paga.

const { chaveProduto } = require('./util');
const { pacotesPara } = require('./unidades');
const DIA = 86400000;
const H = require('./hora-sp');

/**
 * Taxa de consumo em unidades por dia, só com dados de verdade. Janela configurável;
 * amostra e intervalo (metades da janela) vêm junto; histórico insuficiente é explícito.
 */
function taxaDe(item, { agora = Date.now(), janelaDias = 90 } = {}) {
  const limite = agora - janelaDias * DIA;
  const usos = (Array.isArray(item.usos) ? item.usos : [])
    .filter((u) => u && Number.isFinite(u.em) && Number.isFinite(u.qtd) && u.qtd > 0 && u.em >= limite && u.em <= agora)
    .sort((a, b) => a.em - b.em);
  if (usos.length >= 2) {
    const span = (usos[usos.length - 1].em - usos[0].em) / DIA;
    const total = usos.reduce((s, u) => s + u.qtd, 0);
    if (span > 0 && total > 0) {
      const meio = usos[0].em + (usos[usos.length - 1].em - usos[0].em) / 2;
      const metade1 = usos.filter((u) => u.em <= meio), metade2 = usos.filter((u) => u.em > meio);
      const taxaDeMetade = (m) => m.length >= 2 ? m.reduce((s, u) => s + u.qtd, 0) / Math.max(1, (m[m.length - 1].em - m[0].em) / DIA) : null;
      const t1 = taxaDeMetade(metade1), t2 = taxaDeMetade(metade2);
      const intervalo = t1 !== null && t2 !== null ? [Math.min(t1, t2), Math.max(t1, t2)].map((x) => Math.round(x * 10000) / 10000) : null;
      return { ok: true, taxa: total / Math.max(1, span), amostra: usos.length, span,
        confianca: usos.length >= 4 && span >= 7 ? (intervalo ? 'alta' : 'media') : span >= 2 ? 'media' : 'baixa',
        intervalo, fonte: 'uso' };
    }
    return { ok: false, motivo: 'usos_no_mesmo_dia', amostra: usos.length };
  }
  const compras = (Array.isArray(item.histCompras) ? item.histCompras : []).filter((em) => Number.isFinite(em) && em >= limite).sort((a, b) => a - b);
  if (compras.length >= 2) {
    const span = (compras[compras.length - 1] - compras[0]) / DIA;
    const ciclo = span / (compras.length - 1);
    if (span >= 7 && ciclo >= 1) return { ok: true, taxa: 1 / ciclo, amostra: compras.length, span, intervalo: null,
      confianca: compras.length >= 3 ? 'media' : 'baixa', fonte: 'compras' };
  }
  return { ok: false, motivo: item.usos && item.usos.length ? 'fora_da_janela' : 'sem_historico', amostra: usos.length };
}

/**
 * Projeção de ruptura: simula dia a dia, subtraindo a taxa e somando cada chegada na sua ETA.
 * rupturaEm: quando o disponível chega a zero; se a chegada é depois, mostra dias sem estoque
 * e quanto falta; chegada sem ETA vira incerteza (não conta como salvação garantida).
 */
function projetarRuptura({ disponivel = 0, taxa = 0, chegadas = [], horizonte = 30, agora = Date.now() }) {
  const eventos = (chegadas || []).filter((c) => Number.isFinite(c.qtd) && c.qtd > 0).map((c) => ({
    qtd: c.qtd, dia: /^\d{4}-\d{2}-\d{2}$/.test(String(c.eta || '')) ? Math.max(1, H.diasEntre(H.dia(agora), c.eta)) : null,
  }));
  const incerto = eventos.some((e) => e.dia === null);
  let saldo = Math.max(0, disponivel), rupturaDia = null;
  for (let dia = 1; dia <= horizonte; dia++) {
    saldo -= taxa;
    for (const e of eventos) if (e.dia === dia) saldo += e.qtd;
    if (saldo <= 0 && rupturaDia === null) rupturaDia = dia;
    if (rupturaDia !== null && saldo > 0) break;
  }
  if (rupturaDia === null) return { rupturaEm: null, riscoAntesDaEntrega: false, semEstoqueDias: 0, faltante: 0, incerto };
  const chegadaDepois = eventos.filter((e) => e.dia !== null && e.dia > rupturaDia).sort((a, b) => a.dia - b.dia)[0] || null;
  const semEstoqueDias = chegadaDepois ? chegadaDepois.dia - rupturaDia : Math.min(horizonte, Math.max(1, horizonte - rupturaDia + 1));
  return {
    rupturaEm: H.somarDias(H.dia(agora), rupturaDia),
    riscoAntesDaEntrega: !!chegadaDepois, semEstoqueDias,
    faltante: Math.max(0, Math.ceil(taxa * semEstoqueDias - (chegadaDepois ? 0 : 0))), incerto,
  };
}

/**
 * Estimativa de um item. SEMPRE devolve objeto: com histórico, a estimativa completa; sem,
 * estimativaDisponivel false e o motivo — o item nunca some da lista.
 */
function estimar(item, { agora = Date.now(), aCaminho = 0, chegadas = [], janelaDias = 90, horizonte = 30, diasAlvo = 30 } = {}) {
  const t = taxaDe(item, { agora, janelaDias });
  // f04/UX55: sem contagem (qtd nunca informada) não é zero: não há como calcular o que comprar, e o item fica "a confirmar".
  const semContagem = item.qtd == null;
  const disponivel = (Number.isFinite(item.qtd) ? Math.max(0, item.qtd) : 0);
  const minimo = Number.isFinite(item.minimo) ? item.minimo : 1;
  const hoje = H.dia(agora);
  const confirmadas = chegadas.filter((c) => Number.isFinite(c.qtd) && c.qtd > 0 && /^\d{4}-\d{2}-\d{2}$/.test(c.eta) && c.eta >= hoje && c.eta <= H.somarDias(hoje, horizonte));
  const cobertura = confirmadas.reduce((n, c) => n + c.qtd, 0);
  const base = { cobertura, prazoIncerto: aCaminho > cobertura, nome: item.nome, estado: item.estado || null, essencial: !!item.essencial, aCaminho: Math.max(0, aCaminho) };
  if (semContagem) {
    // Chegada confirmada que já cobre o mínimo basta mesmo com saldo desconhecido (o saldo só pode ser >= 0): nada a comprar.
    if (cobertura >= Math.max(1, minimo)) return { ...base, estimativaDisponivel: false, motivo: 'sem_contagem', amostra: t.amostra || 0, comprar: 0, sugerido: null, sugeridoPacotes: null };
    return { ...base, estimativaDisponivel: false, motivo: 'sem_contagem', amostra: t.amostra || 0, quantidadeAConfirmar: true,
      comprar: null, sugerido: null, sugeridoPacotes: null };
  }
  if (!t.ok) {
    return { ...base, estimativaDisponivel: false, motivo: t.motivo, amostra: t.amostra || 0,
      comprar: Math.max(0, Math.ceil(Math.max(1, minimo - disponivel) - cobertura)), sugerido: Math.max(1, minimo), sugeridoPacotes: pacotesPara(Math.max(1, minimo), 1) };
  }
  const taxa = t.taxa;
  const duracaoDias = disponivel / taxa;
  const ateMinimo = Math.max(0, (disponivel - minimo) / taxa);
  const ruptura = projetarRuptura({ disponivel, taxa, chegadas: confirmadas, horizonte, agora });
  ruptura.incerto = ruptura.incerto || base.prazoIncerto;
  const demanda = taxa * diasAlvo;
  const necessario = Math.max(0, demanda + minimo - disponivel - cobertura);
  return {
    ...base, estimativaDisponivel: true, confianca: t.confianca, fonte: t.fonte, amostra: t.amostra, intervalo: t.intervalo,
    taxaDia: Math.round(taxa * 10000) / 10000,
    duracaoDias: Math.round(duracaoDias * 10) / 10,
    terminaEm: new Date(agora + duracaoDias * DIA).toISOString().slice(0, 10),
    reposicaoEm: new Date(agora + ateMinimo * DIA).toISOString().slice(0, 10),
    ruptura, comprar: Math.max(Math.ceil(necessario), ruptura.riscoAntesDaEntrega ? ruptura.faltante : 0),
    necessario, sugerido: Math.max(1, Math.ceil(necessario)), sugeridoPacotes: pacotesPara(necessario, 1),
  };
}

/** Previsões de todos os itens: estimados primeiro (essenciais e pelo que acaba antes), depois
 *  os sem estimativa (zerados antes dos demais) — ninguém desaparece da lista. */
function prever(itens, { agora = Date.now(), aCaminhoPorNome = new Map(), chegadasPorNome = new Map(), janelaDias = 90, horizonte = 30, diasAlvo = 30 } = {}) {
  const estimados = [], semEstimativa = [];
  for (const item of itens || []) {
    const k = chaveProduto(item.nome);
    const ac = aCaminhoPorNome.get(k);
    const aCaminho = Number.isFinite(ac) ? ac : (ac && ac.qtd) || 0;
    const chegadas = chegadasPorNome.get(k) || (ac && Array.isArray(ac.de) ? ac.de.map((d) => ({ qtd: d.qtd ?? (ac.de.length === 1 ? aCaminho : 0), eta: d.prazo || null })) : []);
    const e = estimar(item, { agora, aCaminho, chegadas, janelaDias, horizonte, diasAlvo });
    (e.estimativaDisponivel ? estimados : semEstimativa).push(e);
  }
  estimados.sort((a, b) => Number(b.essencial) - Number(a.essencial) || a.duracaoDias - b.duracaoDias);
  semEstimativa.sort((a, b) => Number(['acabou', 'acabando'].includes(b.estado)) - Number(['acabou', 'acabando'].includes(a.estado)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  return [...estimados, ...semEstimativa];
}

module.exports = { taxaDe, estimar, prever, projetarRuptura, DIA };
