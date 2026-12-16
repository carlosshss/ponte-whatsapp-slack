'use strict';
// R26 (T-0235): utilidades da casa — energia (Celesc) e água (Casan). Cada leitura tem data de
// leitura, período, consumo (kWh / m³), valor, tarifa e componentes, com medição separada em
// real, estimada e projeção. Relatórios por mês, tendência, comparação com a média e cenários
// de economia. Leitura ausente NUNCA vira zero: o mês aparece como indisponível, com a causa.

const FONTES = { celesc: 'energia', casan: 'agua', manual: null };
const MEDICOES = new Set(['real', 'estimado', 'projecao', 'ausente']);
const UNIDADES = { energia: 'kWh', agua: 'm3' };
const NOMES = { energia: 'Energia (Celesc)', agua: 'Água (Casan)' };
const MESES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const brl = (v) => 'R$ ' + Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

const anoMes = (ano, mes) => Number(ano) + '-' + String(Number(mes)).padStart(2, '0');
const proximoMes = (ym) => (ym.slice(5, 7) === '12' ? anoMes(Number(ym.slice(0, 4)) + 1, 1) : anoMes(ym.slice(0, 4), Number(ym.slice(5, 7)) + 1));
/** Aceita instante ou função relógio. */
const instante = (x) => (typeof x === 'function' ? x() : x);
/** Mês atual no fuso America/Sao_Paulo (UTC-03:00, sem horário de verão desde 2019). */
const mesAtual = (ms = Date.now()) => new Date(ms - 3 * 3600000).toISOString().slice(0, 7);
const mesLegivel = (ym) => MESES_CURTO[Number(ym.slice(5, 7)) - 1] + '/' + ym.slice(0, 4);
const arredonda = (v, casas = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** casas) / 10 ** casas : null);

/** Mês (AAAA-MM) da leitura: aceita AAAA-MM, MM/AAAA (fatura Celesc) ou data. */
function mesDe(dados = {}) {
  const bruto = String(dados.ref || dados.mes || '').trim();
  let m = bruto.match(/^(\d{4})-(\d{2})$/);
  if (m) return anoMes(m[1], m[2]);
  m = bruto.match(/^(\d{2})[/-](\d{4})$/);
  if (m) return anoMes(m[2], m[1]);
  const s = String(dados.periodoFim || dados.leituraEm || '').slice(0, 7);
  return /^\d{4}-\d{2}$/.test(s) ? s : null;
}

function normalizarEstado(U) {
  const alvo = U && typeof U === 'object' ? U : {};
  alvo.leituras = Array.isArray(alvo.leituras) ? alvo.leituras : [];
  return alvo;
}

/** Normaliza a leitura sem inventar número: consumo/valor ausentes continuam ausentes. */
function normalizarLeitura(dados = {}) {
  const fonte = String(dados.fonte || '').toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(FONTES, fonte)) return { ok: false, motivo: 'fonte_desconhecida' };
  const tipo = String(dados.tipo || FONTES[fonte] || '').toLowerCase();
  if (tipo !== 'energia' && tipo !== 'agua') return { ok: false, motivo: 'tipo_invalido' };
  const mes = mesDe(dados);
  if (!mes) return { ok: false, motivo: 'sem_periodo' };
  const numero = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : Number(v));
  const consumo = numero(dados.consumo);
  if (consumo !== null && (!Number.isFinite(consumo) || consumo < 0)) return { ok: false, motivo: 'consumo_invalido' };
  const valor = numero(dados.valor);
  if (valor !== null && (!Number.isFinite(valor) || valor < 0)) return { ok: false, motivo: 'valor_invalido' };
  const pedido = String(dados.medicao || '');
  const medicao = MEDICOES.has(pedido) ? pedido : consumo !== null ? 'real' : 'ausente';
  const compBruto = Array.isArray(dados.componentes) ? dados.componentes : [];
  const componentes = compBruto
    .map((c) => ({ nome: String(c && c.nome ? c.nome : '').slice(0, 40), valor: Number(c && c.valor) }))
    .filter((c) => c.nome && Number.isFinite(c.valor));
  const componentesConhecidos = componentes.length > 0;
  const somaComponentes = componentes.reduce((s, c) => s + c.valor, 0);
  return {
    ok: true, fonte, tipo, unidade: String(dados.unidade || UNIDADES[tipo] || '').slice(0, 10), mes,
    leituraEm: /^\d{4}-\d{2}-\d{2}$/.test(String(dados.leituraEm || '')) ? dados.leituraEm : null,
    periodoInicio: /^\d{4}-\d{2}-\d{2}$/.test(String(dados.periodoInicio || '')) ? dados.periodoInicio : null,
    periodoFim: /^\d{4}-\d{2}-\d{2}$/.test(String(dados.periodoFim || '')) ? dados.periodoFim : null,
    consumo, valor, medicao,
    tarifa: consumo > 0 && valor !== null ? arredonda(valor / consumo, 4) : null,
    componentes, componentesConhecidos,
    divergenciaComponentes: componentesConhecidos && valor !== null ? arredonda(valor - somaComponentes, 2) : null,
    origem: String(dados.origem || 'manual').slice(0, 30),
    em: Number.isFinite(dados.em) ? dados.em : Date.now(),
  };
}

const ordenar = (U) => U.leituras.sort((a, b) => String(a.mes).localeCompare(String(b.mes)) || a.em - b.em);

/**
 * Registra (ou corrige) uma leitura. Idempotente por eventoId; sem eventoId, a chave natural
 * (fonte + unidade + mês) identifica a leitura do período e a repetição vira correção.
 */
function registrarLeitura(U, dados = {}) {
  const alvo = normalizarEstado(U);
  const l = normalizarLeitura(dados);
  if (!l.ok) return { ok: false, aplicar: false, motivo: l.motivo };
  const id = String(dados.eventoId || '').slice(0, 80) || 'nat:' + l.fonte + '|' + l.unidade + '|' + l.mes;
  const existente = alvo.leituras.find((x) => x.id === id);
  if (existente) {
    const campos = ['mes', 'consumo', 'valor', 'medicao', 'leituraEm', 'tarifa'];
    if (campos.every((c) => existente[c] === l[c])) return { ok: true, aplicar: false, motivo: 'ja_aplicado', leitura: { ...existente } };
    Object.assign(existente, l, { id, corrigidoEm: l.em });
    ordenar(alvo);
    return { ok: true, aplicar: true, correcao: true, motivo: 'corrigido', leitura: { ...existente } };
  }
  alvo.leituras.push({ ...l, id });
  if (alvo.leituras.length > 240) alvo.leituras.splice(0, alvo.leituras.length - 220);
  ordenar(alvo);
  return { ok: true, aplicar: true, leitura: { ...l, id } };
}

const leiturasDe = (U, tipo) => normalizarEstado(U).leituras.filter((l) => !tipo || l.tipo === tipo);

/**
 * Consumo por mês: meses sem leitura aparecem como indisponíveis, com a causa — o consumo
 * ausente NUNCA é substituído por zero.
 */
function consumoPorMes(U, { tipo = 'energia', desde = null, ate = null, agora = Date.now } = {}) {
  const ms = instante(agora);
  const ls = leiturasDe(U, tipo);
  const porMes = new Map();
  for (const l of ls) {
    const anterior = porMes.get(l.mes);
    if (!anterior || (l.corrigidoEm || l.em) >= (anterior.corrigidoEm || anterior.em)) porMes.set(l.mes, l);
  }
  const inicio = desde || (ls.length ? ls[0].mes : mesAtual(ms));
  const fim = ate || mesAtual(ms);
  const saida = [];
  for (let m = inicio; m <= fim; m = proximoMes(m)) {
    const l = porMes.get(m);
    if (l && l.consumo !== null) {
      saida.push({ mes: m, consumo: l.consumo, medicao: l.medicao, valor: l.valor, tarifa: l.tarifa, unidade: l.unidade || UNIDADES[tipo], disponivel: true, causa: null, fonte: l.fonte, componentes: l.componentes, componentesConhecidos: l.componentesConhecidos, leituraEm: l.leituraEm });
    } else {
      saida.push({ mes: m, consumo: null, medicao: l ? l.medicao : 'ausente', valor: l ? l.valor : null, tarifa: l ? l.tarifa : null, unidade: UNIDADES[tipo], disponivel: false, causa: l ? 'leitura registrada sem consumo informado' : 'sem leitura registrada', fonte: l ? l.fonte : null, componentes: [], componentesConhecidos: false, leituraEm: l ? l.leituraEm : null });
    }
  }
  return saida;
}

/** Média do consumo: só medições reais entram; estimativa e projeção ficam de fora. */
function mediaConsumo(U, { tipo = 'energia' } = {}) {
  const reais = leiturasDe(U, tipo).filter((l) => l.consumo !== null && l.medicao === 'real');
  if (!reais.length) return { disponivel: false, media: null, amostra: 0, causa: 'sem medição real registrada' };
  const media = reais.reduce((s, l) => s + l.consumo, 0) / reais.length;
  const valores = reais.filter((l) => l.valor !== null);
  return {
    disponivel: true, media: arredonda(media, 2), amostra: reais.length, medicao: 'real',
    tarifaMedia: valores.length ? arredonda(valores.reduce((s, l) => s + (l.valor / l.consumo), 0) / valores.length, 4) : null,
    custoMedioMes: valores.length ? arredonda(valores.reduce((s, l) => s + l.valor, 0) / valores.length, 2) : null,
    causa: null,
  };
}

/** Tendência: último consumo real comparado com a média dos reais anteriores (amostra informada). */
function tendencia(U, { tipo = 'energia' } = {}) {
  const reais = leiturasDe(U, tipo).filter((l) => l.consumo !== null && l.medicao === 'real');
  if (reais.length < 2) return { disponivel: false, causa: 'histórico insuficiente para tendência', amostra: reais.length };
  const ultimo = reais[reais.length - 1];
  const anteriores = reais.slice(0, -1);
  const media = anteriores.reduce((s, l) => s + l.consumo, 0) / anteriores.length;
  const desvio = media > 0 ? (ultimo.consumo - media) / media : null;
  return {
    disponivel: true, amostra: anteriores.length,
    ultimo: { mes: ultimo.mes, consumo: ultimo.consumo, unidade: ultimo.unidade },
    mediaAnterior: arredonda(media, 2), desvioPercentual: desvio === null ? null : arredonda(desvio * 100, 1),
    direcao: desvio === null ? 'estavel' : desvio > 0.05 ? 'subindo' : desvio < -0.05 ? 'descendo' : 'estavel',
    causa: null,
  };
}

/** Cenários de economia sobre a média real. Tudo é estimativa e vem marcado como tal. */
function cenariosEconomia(U, { tipo = 'energia', cenarios = null } = {}) {
  const base = mediaConsumo(U, { tipo });
  const lista = Array.isArray(cenarios) && cenarios.length ? cenarios : [
    { nome: 'reduzir 10%', pct: 0.1 }, { nome: 'reduzir 20%', pct: 0.2 }, { nome: 'reduzir 30%', pct: 0.3 },
  ];
  if (!base.disponivel || base.custoMedioMes === null) return { disponivel: false, causa: base.causa || 'sem valor registrado nas medições reais', cenarios: [] };
  return {
    disponivel: true, marcado: 'estimativa',
    base: { consumoMedio: base.media, tarifaMedia: base.tarifaMedia, custoMedioMes: base.custoMedioMes, amostra: base.amostra },
    cenarios: lista.map((c) => {
      const pct = Number(c.pct);
      const valido = Number.isFinite(pct) && pct > 0 && pct < 1;
      return { nome: String(c.nome || '').slice(0, 40) || (valido ? 'reduzir ' + Math.round(pct * 100) + '%' : 'cenário'), pct: valido ? pct : null, economiaMes: valido ? arredonda(base.custoMedioMes * pct, 2) : null, economiaAno: valido ? arredonda(base.custoMedioMes * pct * 12, 2) : null };
    }),
  };
}

/** Quanto o equipamento consome por mês: dado cadastrado, ou estimativa por potência x horas. */
function estimarConsumoEquipamento(e = {}) {
  const direto = Number(e.consumoMes ?? e.consumoKwhMes ?? NaN);
  if (Number.isFinite(direto) && direto > 0) return { consumo: arredonda(direto, 2), estimativa: false, causa: null };
  const w = Number(e.potenciaW ?? NaN), h = Number(e.horasDia ?? NaN);
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { consumo: arredonda((w * h * 30) / 1000, 2), estimativa: true, causa: null };
  return { consumo: null, estimativa: true, causa: 'sem dados de consumo do equipamento' };
}

/**
 * Custo por equipamento quando os dados permitem: rateia o valor da leitura do mês pela
 * participação estimada de cada equipamento. Sem leitura no mês, o custo é indisponível.
 */
function ratearPorEquipamento(U, { tipo = 'energia', mes = null, equipamentos = [], agora = Date.now } = {}) {
  const alvo = mes || mesAtual(instante(agora));
  const m = consumoPorMes(U, { tipo, desde: alvo, ate: alvo, agora }).find((x) => x.mes === alvo) || null;
  const disponivel = !!(m && m.disponivel);
  const valorMes = m && m.valor !== null ? m.valor : disponivel && m && m.tarifa !== null ? m.tarifa * m.consumo : null;
  const estimativas = equipamentos.map((e) => ({ e, est: estimarConsumoEquipamento(e) }));
  const totalEstimado = estimativas.reduce((s, x) => s + (x.est.consumo || 0), 0);
  return {
    mes: alvo, tipo, disponivel, valorMes: arredonda(valorMes, 2),
    causa: disponivel ? null : (m ? m.causa : 'sem leitura registrada'),
    totalEstimado: arredonda(totalEstimado, 2),
    linhas: estimativas.map(({ e, est }) => {
      const participacao = est.consumo !== null && totalEstimado > 0 ? est.consumo / totalEstimado : null;
      return {
        id: e.id ?? null, nome: String(e.nome || 'equipamento').slice(0, 60),
        consumoEstimado: est.consumo, estimativa: est.estimativa,
        participacao: participacao === null ? null : arredonda(participacao, 4),
        custoEstimado: participacao !== null && valorMes !== null ? arredonda(participacao * valorMes, 2) : null,
        causa: est.consumo === null ? est.causa : valorMes === null ? 'sem valor na leitura do mês' : null,
      };
    }),
  };
}

/** Importa o histórico de faturas de energia que o balcão já lê por e-mail (contas.js). */
function importarDeContas(U, contas = null) {
  const hist = contas && typeof contas.historicoEnergia === 'function' ? contas.historicoEnergia() : [];
  let importadas = 0, ignoradas = 0;
  for (const f of Array.isArray(hist) ? hist : []) {
    const r = registrarLeitura(U, {
      fonte: 'celesc', tipo: 'energia', eventoId: 'contas:' + String(f.ref || ''),
      ref: f.ref, leituraEm: f.venc, consumo: f.kwh, valor: f.valor,
      medicao: f.kwh !== null && f.kwh !== undefined ? 'real' : 'ausente', origem: 'fatura-email',
    });
    if (r.ok && r.aplicar) importadas++; else ignoradas++;
  }
  return { importadas, ignoradas };
}

/** Relatório em texto (WhatsApp e assistente): sem tabela, com origem e estado do dado. */
function textoConsumo(U, { tipo = 'energia', mes = null } = {}) {
  const meses = consumoPorMes(U, { tipo, desde: mes || null, ate: mes || null });
  const vivos = mes ? meses : meses.slice(-6);
  const un = UNIDADES[tipo];
  const linhas = vivos.map((m) => {
    if (!m.disponivel) return '• ' + mesLegivel(m.mes) + ': indisponível (' + m.causa + ')';
    return '• ' + mesLegivel(m.mes) + ': ' + m.consumo + ' ' + un + (m.valor !== null ? ' — ' + brl(m.valor) + (m.tarifa !== null ? ' (' + brl(m.tarifa) + '/' + un + ')' : '') : '') + ' — medição ' + m.medicao;
  });
  const t = tendencia(U, { tipo });
  const extra = [];
  if (t.disponivel) extra.push('📈 Tendência: ' + t.direcao + ' (último ' + t.ultimo.consumo + ' ' + un + ', média anterior ' + t.mediaAnterior + ' ' + un + ', amostra ' + t.amostra + ').');
  else extra.push('📈 Tendência indisponível: ' + t.causa + '.');
  const c = cenariosEconomia(U, { tipo });
  if (c.disponivel) extra.push('💡 ' + c.cenarios.map((x) => x.nome + ': ~' + brl(x.economiaMes) + '/mês').join(', ') + ' (estimativa sobre a média real).');
  return [NOMES[tipo] + ' — consumo por mês', ...linhas, ...extra].join('\n');
}

/** Visão do painel: meses, tendência e cenários das duas utilidades. */
function painel(U, { agora = Date.now } = {}) {
  const alvo = normalizarEstado(U);
  const ver = (tipo) => ({ meses: consumoPorMes(alvo, { tipo, agora }).slice(-12), tendencia: tendencia(alvo, { tipo }), cenarios: cenariosEconomia(alvo, { tipo }) });
  return {
    energia: ver('energia'), agua: ver('agua'),
    ultimaLeitura: alvo.leituras.length ? { ...alvo.leituras[alvo.leituras.length - 1] } : null,
    totalLeituras: alvo.leituras.length,
  };
}

/** Fábrica presa ao estado do dono: cadastro manual e importação com persistência. */
function criarUtilidades({ estado = {}, salvarEstado = () => {}, contas = null, agora = Date.now } = {}) {
  const U = normalizarEstado((estado.utilidades = estado.utilidades || {}));
  const guardar = (fn) => { const r = fn(); salvarEstado(); return r; };
  return {
    registrarLeitura: (dados) => guardar(() => registrarLeitura(U, dados)),
    importarContas: () => guardar(() => importarDeContas(U, contas)),
    consumoPorMes: (opcoes = {}) => consumoPorMes(U, { agora: agora(), ...opcoes }),
    mediaConsumo: (opcoes = {}) => mediaConsumo(U, opcoes),
    tendencia: (opcoes = {}) => tendencia(U, opcoes),
    cenariosEconomia: (opcoes = {}) => cenariosEconomia(U, opcoes),
    ratearPorEquipamento: (opcoes = {}) => ratearPorEquipamento(U, { agora: agora(), ...opcoes }),
    texto: (opcoes = {}) => textoConsumo(U, opcoes),
    painel: () => painel(U, { agora: agora() }),
    comando: (t) => {
      const s = String(t || '').trim().toLowerCase();
      if (/^(energia|consumo de energia|conta de luz|celesc)$/.test(s)) return textoConsumo(U, { tipo: 'energia' });
      if (/^(agua|consumo de agua|conta de agua|casan)$/.test(s)) return textoConsumo(U, { tipo: 'agua' });
      return null;
    },
  };
}

module.exports = {
  criarUtilidades, registrarLeitura, consumoPorMes, mediaConsumo, tendencia, cenariosEconomia,
  ratearPorEquipamento, estimarConsumoEquipamento, importarDeContas, textoConsumo, painel,
  normalizarLeitura, mesDe, mesAtual,
};
