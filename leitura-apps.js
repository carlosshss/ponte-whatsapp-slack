'use strict';
/**
 * Medição das leituras dos apps: o que foi visto, o que foi lido e por que parou, por app e por leitura.
 * Não conhece o estado da Ponte: recebe `dados` (um objeto que quem chama grava) e o relógio.
 * O registro daqui é o que o leitor separado vai entregar pela API.
 *
 * dados[app] = { ultima, ultimaBoa, historico: [até 10], repetir: { em, tentativa } | null }
 * registro   = { app, tipo, pedido, horario, tentativa, inicio, fim, situacao, parou, codigo, motivo, evidencia,
 *                promocoes: { lidas, total, partes }, encartes: { vistos, lidos, paginas: { vistas, lidas, total, novas, esperandoIa }, lista },
 *                itens: { procurados, total } }
 * total null = o app não informa: "não dá para saber", nunca 100%.
 */
const horaSp = require('./hora-sp');

const MIN = 60000, HORA = 3600000;
/** Falhas que passam sozinhas: tenta de novo em 10 minutos, até 3 vezes por horário. */
const PASSAGEIRAS = new Set(['telaApagada', 'naoAbriu', 'celular', 'semCaminho']);
const REPETIR = { espera: 10 * MIN, vezes: 3, validade: 3 * HORA };
const MAX_HISTORICO = 10;

const PORQUE = {
  terminou: 'terminou',
  limite: 'chegou ao limite de telas',
  telaApagada: 'a tela do celular apagou',
  appSaiu: 'o app fechou no meio',
  appNaoPronto: 'o app não ficou pronto',
  naoCarregou: 'o app parou de carregar',
  semCelular: 'o celular não respondeu',
  semOfertas: 'não achei produto com preço na tela',
  precisaDeVoce: 'o app pediu algo que só você resolve',
  reinicio: 'o robô reiniciou no meio',
  iaLimite: 'as fotos dos encartes esperam a IA voltar',
  cancelado: 'você cancelou',
  erro: 'deu erro',
};
const DO_CODIGO = { telaApagada: 'telaApagada', semCaminho: 'appNaoPronto', celular: 'semCelular', semProduto: 'semOfertas', parouDeCarregar: 'naoCarregou',
  login: 'precisaDeVoce', atualizar: 'precisaDeVoce', verificacao: 'precisaDeVoce', bloqueado: 'precisaDeVoce', semLoja: 'precisaDeVoce', aviso: 'precisaDeVoce', teto: 'limite', cancelado: 'cancelado', erro: 'erro' };
/** Código do leitor -> motivo da medição. `abriu`: o app chegou a abrir, então "não abriu" quer dizer que saiu no meio. */
const parouDoCodigo = (codigo, { abriu = false } = {}) => (codigo === 'naoAbriu' ? (abriu ? 'appSaiu' : 'appNaoPronto') : DO_CODIGO[codigo] || 'erro');

/** Motivo curto para quem só mostra uma linha (conexões, avisos). */
const frasePorque = (m) => m.motivo || `A leitura parou porque ${PORQUE[m.parou] || PORQUE.erro}`;

const num = (v) => (Number.isFinite(v) ? v : null);
function medirEncartes(e, { esperandoIa = 0 } = {}) {
  if (!e) return null;
  const por = Array.isArray(e.porEncarte) ? e.porEncarte : [];
  const novas = e.paginas || 0, vistas = novas + (e.puladas || 0) + (e.esperando || 0);
  const totais = por.map((x) => num(x.total));
  return { vistos: num(e.vistos) ?? e.encartes ?? 0, lidos: e.encartes || 0,
    paginas: { vistas, lidas: Math.max(0, vistas - esperandoIa), total: totais.length && totais.every((t) => t !== null) ? totais.reduce((s, t) => s + t, 0) : null, novas, esperandoIa },
    lista: por.map((x) => ({ nome: x.nome || null, paginas: (x.paginas || 0) + (x.puladas || 0) + (x.esperando || 0), total: num(x.total), parou: x.parou || null })) };
}
/** Por que a leitura de um mercado parou. O pior vence; sem nenhum problema, 'terminou'. Devolve { parou, codigo }. */
function motivoDoMercado(r, encartes) {
  if (r.codigo) return { parou: parouDoCodigo(r.codigo, { abriu: !!r.abriu }), codigo: r.codigo };
  const l = r.lista;
  if (l && l.parou && l.parou !== 'fim') return { parou: parouDoCodigo(l.parou, { abriu: true }), codigo: l.parou };
  if (encartes) {
    if (r.encartes.parou === 'erro') { const codigo = r.encartes.codigo || 'erro'; return { parou: parouDoCodigo(codigo, { abriu: true }), codigo }; }
    if (r.encartes.parou === 'teto' || encartes.lidos < encartes.vistos) return { parou: 'limite', codigo: 'teto' };
    if (encartes.paginas.total !== null && encartes.paginas.vistas < encartes.paginas.total) return { parou: 'naoCarregou', codigo: 'parouDeCarregar' };
    if (encartes.paginas.esperandoIa > 0) return { parou: 'iaLimite', codigo: null };
  }
  // sem nenhuma oferta e sem ter chegado ao fim da lista, foto de encarte não salva: em 23/12 um aviso por cima do app virou 2 "encartes"
  if (!(r.produtos || []).length && !(encartes && encartes.paginas.vistas && l && l.parou === 'fim')) return { parou: 'semOfertas', codigo: 'semProduto' };
  return { parou: 'terminou', codigo: null };
}
/** Campos da medição de um mercado a partir do que o leitor devolveu. */
function medirMercado(r, { esperandoIa = 0 } = {}) {
  const encartes = medirEncartes(r.encartes, { esperandoIa });
  const { parou, codigo } = motivoDoMercado(r, encartes);
  const lidas = r.lista ? r.lista.lidas : (r.produtos || []).length;
  return { parou, codigo, motivo: r.motivo || null, evidencia: r.evidencia || null,
    promocoes: { lidas, total: r.lista ? num(r.lista.total) : null, ...(r.lista?.partes ? { partes: r.lista.partes } : {}), ...(r.lista?.semPreco ? { semPreco: r.lista.semPreco } : {}) }, encartes, itens: null };
}
/**
 * Medição das promoções de uma loja, página por página. O limite de telas é escolha nossa (essas listas não têm fim), então
 * parar nele não é falha: fica dito na página. Página que não abriu ou veio sem preço é, e só ela é tentada de novo.
 */
function medirPromocoes(r) {
  const paginas = (r.paginas || []).map(({ nome, lidas, telas, parou, segundos }) => ({ nome, lidas, telas, parou, segundos }));
  const lidas = (r.produtos || []).length, codigo = r.codigo || (lidas ? null : 'semProduto');
  return { parou: codigo ? parouDoCodigo(codigo, { abriu: lidas > 0 }) : 'terminou', codigo, motivo: r.motivo || null, evidencia: r.evidencia || null, promocoes: { lidas, total: null, paginas }, encartes: null, itens: null };
}
const leuAlgo = (m) => !!((m.promocoes && m.promocoes.lidas) || (m.encartes && m.encartes.paginas.vistas) || (m.itens && m.itens.procurados));
const situacaoDe = (m) => (m.parou === 'terminou' ? 'completa' : m.parou !== 'semOfertas' && leuAlgo(m) ? 'parcial' : 'falhou');

function criarDiarioDeLeituras({ dados = {}, agora = Date.now } = {}) {
  const de = (app) => (dados[app] = dados[app] || { ultima: null, ultimaBoa: null, historico: [], repetir: null });
  /** Abre o registro da leitura. Se havia nova tentativa marcada, esta é ela. */
  function comecar(app, { tipo = 'mercado', pedido = 'horario', horario = null } = {}) {
    const d = de(app), r = d.repetir;
    d.ultima = { app, tipo, pedido: r && r.tentativa > 1 ? 'repeticao' : pedido, horario, tentativa: r ? r.tentativa : 1, inicio: agora(), fim: null, situacao: 'lendo', parou: null, codigo: null, motivo: null };
    d.repetir = null;
    return d.ultima;
  }
  function guardar(d) {
    if (d.ultima.situacao === 'completa') d.ultimaBoa = d.ultima;
    d.historico = [d.ultima, ...(d.historico || []).filter((x) => x.inicio !== d.ultima.inicio)].slice(0, MAX_HISTORICO);
  }
  /** Fecha o registro com a medição e marca a nova tentativa quando a falha passa sozinha. */
  function terminar(app, medida) {
    const d = de(app);
    if (!d.ultima) comecar(app);
    Object.assign(d.ultima, medida, { fim: agora(), situacao: situacaoDe(medida) });
    if (d.ultima.situacao !== 'completa' && PASSAGEIRAS.has(medida.codigo)) marcarRepeticao(app, agora() + REPETIR.espera);
    guardar(d);
    return d.ultima;
  }
  /** `tentativa`: 1 quando a leitura nem chegou a começar; sem ela, é a seguinte à última. */
  function marcarRepeticao(app, em, tentativa = (de(app).ultima?.tentativa || 1) + 1) {
    const d = de(app);
    d.repetir = tentativa <= REPETIR.vezes + 1 ? { em, tentativa } : null;
    return d.repetir;
  }
  /** Muda a medição de uma leitura já fechada (foto que esperava a IA e agora foi lida). */
  function corrigir(app, mudar) {
    const d = de(app);
    if (!d.ultima || d.ultima.situacao === 'lendo') return null;
    mudar(d.ultima);
    d.ultima.situacao = situacaoDe(d.ultima);
    guardar(d);
    return d.ultima;
  }
  /** Ao ligar: leitura que ficou aberta foi cortada pelo reinício. Devolve os apps cortados. */
  function fecharCortadas() {
    const cortadas = [];
    for (const [app, d] of Object.entries(dados)) {
      if (!d || !d.ultima || d.ultima.situacao !== 'lendo') continue;
      Object.assign(d.ultima, { fim: agora(), parou: 'reinicio', codigo: 'reinicio' });
      d.ultima.situacao = leuAlgo(d.ultima) ? 'parcial' : 'falhou';
      guardar(d);
      cortadas.push(app);
    }
    return cortadas;
  }
  /** Apps cuja nova tentativa já venceu a espera. Tentativa esquecida há mais de 3 horas é descartada. */
  function paraRepetir() {
    const t = agora(), saida = [];
    for (const [app, d] of Object.entries(dados)) {
      if (!d?.repetir || d.repetir.em > t) continue;
      if (t - d.repetir.em > REPETIR.validade) d.repetir = null; else saida.push(app);
    }
    return saida;
  }
  const quando = (ms) => {
    const [d, h] = horaSp.legivel(ms).split(' ');
    return horaSp.dia(ms) === horaSp.dia(agora()) ? `às ${h}` : `em ${d} às ${h}`;
  };
  const dasQuando = (ms) => quando(ms).replace(/^às /, 'das ').replace(/^em (\S+) às /, 'de $1 às ');
  /** Texto simples para o painel. `sucessoAntigo`: última leitura boa anterior a esta medição. */
  function resumo(app, { sucessoAntigo = 0 } = {}) {
    const d = dados[app], u = d?.ultima;
    if (!u) return null;
    const boa = d.ultimaBoa?.fim || sucessoAntigo || 0;
    const porque = u.parou === 'precisaDeVoce' && u.motivo ? u.motivo.replace(/^O /, 'o ') : PORQUE[u.parou] || PORQUE.erro;
    let frase;
    if (u.situacao === 'lendo') frase = `Lendo desde ${quando(u.inicio).replace(/^às |^em /, '')}.` + (boa ? ` Última leitura boa ${quando(boa)}.` : '');
    else if (u.situacao === 'completa') frase = `Última leitura boa ${quando(u.fim)}.`;
    else frase = boa ? `Última leitura boa ${quando(boa)}; a ${dasQuando(u.inicio)} parou porque ${porque}.` : `A leitura ${dasQuando(u.inicio)} parou porque ${porque}. Ainda não houve leitura completa.`;
    if (d.repetir) frase += ` Tento de novo ${quando(d.repetir.em)}.`;
    return { frase, detalhes: u.situacao === 'lendo' ? [] : detalhes(u) };
  }
  return { comecar, terminar, corrigir, marcarRepeticao, fecharCortadas, paraRepetir, resumo, de };
}
const n = (v, um, varios) => `${v} ${v === 1 ? um : varios}`;
/** "lidas 399 de 808 promoções", "7 de 7 encartes", "9 de 9 páginas". Sem total, diz que não dá para saber. */
function detalhes(r) {
  const saida = [];
  const p = r.promocoes, e = r.encartes, i = r.itens;
  if (i) saida.push(`procurados ${i.procurados} de ${n(i.total, 'item', 'itens')} da lista`);
  if (p && (!i || p.lidas)) saida.push(p.total !== null && p.total !== undefined ? `lidas ${p.lidas} de ${n(p.total, 'promoção', 'promoções')}${p.semPreco ? ` (${p.semPreco} sem preço no app)` : ''}` : `${n(p.lidas, 'promoção lida', 'promoções lidas')} (o app não diz o total)`);
  if (e && e.vistos) {
    saida.push(`lidos ${e.lidos} de ${n(e.vistos, 'encarte', 'encartes')}`);
    saida.push(e.paginas.total !== null ? `lidas ${e.paginas.lidas} de ${n(e.paginas.total, 'página', 'páginas')} de encarte` : `${n(e.paginas.lidas, 'página de encarte lida', 'páginas de encarte lidas')} (o app não diz o total)`);
    if (e.paginas.esperandoIa) saida.push(n(e.paginas.esperandoIa, 'página espera a IA', 'páginas esperam a IA'));
  }
  return saida;
}

module.exports = { criarDiarioDeLeituras, medirMercado, medirPromocoes, medirEncartes, parouDoCodigo, detalhes, frasePorque, PASSAGEIRAS, REPETIR, PORQUE };
