'use strict';
// T-0252/R19 — Orquestração de consultas e síntese de respostas (v2).
// - dados financeiros pela fonte CANÔNICA (financas.saldos(), a do painel): conta corrente,
//   contábil, reservas e comprometido são verbas DIFERENTES; ausência de dado ≠ zero.
// - datas sempre em America/Sao_Paulo, sem conversão dupla (datasBR reescreve ISO no contexto).
// - renderWhatsapp: camada final de formatação (tabelas viram listas, ** vira *, cabeçalhos viram
//   negrito, perspectiva dos pronomes corrigida, corte só em limite de palavra).
const FUSO = -3 * HORA_DO_DIA();
function HORA_DO_DIA() { return 3600000; }
const LIMITE_WHATSAPP = 65000;
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Data/hora em São Paulo, sem conversão dupla (recebe ISO, epoch ou Date). */
function fmtDataHora(em, comHora = true) {
  if (em == null || em === '') return 'não informado';
  const t = typeof em === 'number' ? em : Date.parse(em);
  if (!Number.isFinite(t)) return String(em);
  const d = new Date(t + FUSO);
  const z = (n) => String(n).padStart(2, '0');
  const data = z(d.getUTCDate()) + '/' + z(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear();
  return comHora ? data + ' ' + z(d.getUTCHours()) + ':' + z(d.getUTCMinutes()) : data;
}

/** Reescreve datas ISO dentro dos dados para o horário de São Paulo (uma única conversão). */
function datasBR(valor) {
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(valor)) return fmtDataHora(valor);
  if (Array.isArray(valor)) return valor.map(datasBR);
  if (valor && typeof valor === 'object') { const o = {}; for (const [k, v] of Object.entries(valor)) o[k] = datasBR(v); return o; }
  return valor;
}

const CATEGORIAS_ESTOQUE = [
  ['animais', /racao|areia|pet|gato|cachorro/],
  ['limpeza', /sabao|detergente|desinfetante|amaciante|agua sanitaria|esponja|luva|saco de lixo|lustra/],
  ['higiene', /papel higienico|lenco|shampoo|condicionador|sabonete|pasta de dente|creme de barbear|higiene|desodorante|absorvente/],
  ['bebidas', /suco|cafe|cha|refri|cerveja|agua mineral|leite/],
  ['alimentos', /arroz|feijao|macarrao|farinha|acucar|sal|oleo|azeite|molho|extrato|tomate|ovo|pao|queijo|presunto|manteiga|creme de leite|tapioca|alho|tempero|caldo/],
  ['casa', /pilha|lampada|bateria|filtro|saco|plastico|papel toalha|guardanapo/],
];

/**
 * Consulta as fontes em paralelo, cada uma com prazo. R25: cada fonte recebe as opções do plano
 * ({ periodo, atualizar }) e o resultado passa pelo contrato (contratos-fontes.js); formato
 * inesperado vira indisponível COM o motivo, nunca dado errado. `motivos` diz por que cada uma caiu.
 */
/**
 * Lê as fontes em paralelo, cada uma com prazo. R27: cada fonte recebe um `sinal` (AbortSignal) que
 * é abortado no fim do prazo — a fonte que sabe parar (Gmail, apps) para de verdade —, e o resultado
 * traz o ESTADO de cada uma: ok, vazio, nao_configurada, tempo_esgotado, erro, sem_dados ou
 * formato_invalido, com o tempo gasto e a origem. Resultados parciais ficam: uma fonte lenta não
 * derruba as outras.
 */
async function consultarFontes(fontes, timeoutMs = 20000, opcoes = {}) {
  const { conferir } = require('./contratos-fontes');
  const nomes = Object.keys(fontes || {});
  const estados = {};
  const comPrazo = nomes.map((n) => {
    const ctl = new AbortController(), t0 = Date.now();
    let timer;
    const prazo = new Promise((_, falha) => { timer = setTimeout(() => { const e = new Error('não respondeu em ' + Math.round(timeoutMs / 1000) + ' s'); e.tempoEsgotado = true; ctl.abort(e); falha(e); }, timeoutMs); timer.unref && timer.unref(); });
    return Promise.race([Promise.resolve().then(() => fontes[n]({ ...opcoes, sinal: opcoes.sinal ? AbortSignal.any([ctl.signal, opcoes.sinal]) : ctl.signal })), prazo])
      .then((v) => ({ v, ms: Date.now() - t0 }), (e) => Promise.reject(Object.assign(e instanceof Error ? e : new Error(String(e)), { ms: Date.now() - t0 })))
      .finally(() => clearTimeout(timer));
  });
  const resultados = await Promise.allSettled(comPrazo);
  const dados = {}, indisponiveis = [], motivos = {};
  const vazio = (v) => (Array.isArray(v) ? !v.length : v && typeof v === 'object' && Array.isArray(v.itens) ? !v.itens.length : false);
  nomes.forEach((n, i) => {
    const r = resultados[i];
    if (r.status !== 'fulfilled') {
      const e = r.reason || {};
      indisponiveis.push(n); motivos[n] = String(e.message || e || 'falhou').slice(0, 200);
      estados[n] = { estado: e.naoConfigurada ? 'nao_configurada' : e.tempoEsgotado ? 'tempo_esgotado' : 'erro', ms: e.ms || null, motivo: motivos[n] };
      return;
    }
    const { v, ms } = r.value;
    if (v == null) { indisponiveis.push(n); motivos[n] = 'sem dados'; estados[n] = { estado: 'sem_dados', ms, motivo: 'a fonte não tem dado para isso' }; return; }
    const ruim = conferir(n, v);
    if (ruim) { indisponiveis.push(n); motivos[n] = 'formato inesperado: ' + ruim; estados[n] = { estado: 'formato_invalido', ms, motivo: motivos[n] }; return; }
    dados[n] = v;
    estados[n] = { estado: vazio(v) ? 'vazio' : 'ok', ms, origem: (v && typeof v === 'object' && !Array.isArray(v) && (v.fonte || v.consulta)) || n };
  });
  return { dados, indisponiveis, motivos, estados };
}

/** Financeiro determinístico pela fonte canônica (financas.saldos — o mesmo do painel). */
function resumoFinanceiro(dados) {
  // R20: campos REAIS de financas.saldos() — { em, contas, total, guardado, totalGuardado }.
  // (A R19 procurava emConta/conta/contabil/reservas, que não existem, e dizia "não informado".)
  // A produção usa financeiro-assistente.situacaoFinanceira (a conta do painel); isto fica como
  // leitura bruta para quem só tem o retorno de financas.saldos().
  const sd = (dados && dados.saldos) || {};
  const conta = Number.isFinite(sd.total) ? sd.total : null;
  const g = (dados && dados.gastos) || [];
  const mes = new Date(Date.now() + FUSO).toISOString().slice(0, 7); // R24: mês de São Paulo, não de UTC
  const doMes = g.filter((x) => String(x.dia || '').startsWith(mes));
  const porCategoria = {};
  for (const x of doMes) porCategoria[x.cat || 'outros'] = (porCategoria[x.cat || 'outros'] || 0) + Math.abs(Number(x.valor) || 0);
  const v = (x) => (x == null ? 'não informado' : x);
  return {
    'saldo em conta corrente': v(conta), // fonte: financas.saldos() — a mesma do painel
    'saldo por conta': Array.isArray(sd.contas) ? sd.contas.map((c) => ({ conta: c.nome, valor: c.valor })) : 'não informado',
    'reservas (não é dinheiro livre)': v(Number.isFinite(sd.totalGuardado) ? sd.totalGuardado : null),
    'comprometido (contas em aberto)': v(dados && dados.comprometido),
    'entradas do mês': v(dados && dados.entradas),
    'faturas atuais': v(dados && dados.faturasAtuais),
    'gasto lançado no mês': doMes.length ? Math.round(doMes.reduce((s, x) => s + Math.abs(Number(x.valor) || 0), 0) * 100) / 100 : 'sem lançamentos no mês',
    'gastos por categoria': Object.keys(porCategoria).length ? porCategoria : 'sem dados',
    'origem e última atualização': (dados && (dados.sincronizadoEm || sd.em)) ? 'financas.saldos() em ' + fmtDataHora(dados.sincronizadoEm || sd.em) : 'sem sincronização registrada',
  };
}

function resumoEstoque(itens) {
  const grupos = {};
  for (const i of itens || []) {
    const nome = String(i.nome || '');
    const cat = (CATEGORIAS_ESTOQUE.find(([, rx]) => rx.test(norm(nome))) || ['outros'])[0];
    (grupos[cat] = grupos[cat] || []).push(i);
  }
  const saida = [];
  for (const [cat, lista] of Object.entries(grupos)) {
    const emFalta = lista.filter((i) => i.estado === 'acabou').map((i) => i.nome);
    const acabando = lista.filter((i) => i.estado === 'acabando' || i.estado === 'pouco').map((i) => i.nome);
    const linhas = [];
    if (emFalta.length) linhas.push('em falta: ' + emFalta.join(', '));
    if (acabando.length) linhas.push('acabando: ' + acabando.join(', '));
    const outros = lista.filter((i) => !['acabou', 'acabando', 'pouco'].includes(i.estado));
    if (outros.length) linhas.push('ok: ' + outros.map((i) => i.nome).join(', '));
    saida.push({ categoria: cat, linhas });
  }
  return saida;
}

/**
 * R25: compacta uma fonte SEM cortar no meio. Antes era JSON.stringify(...).slice(0, 3500): o JSON
 * saía quebrado e os últimos itens (justamente faturas, contas do fim do mês) sumiam sem aviso.
 * Agora listas longas perdem itens inteiros do fim, com a contagem explícita do que ficou de fora,
 * e só quando a fonte inteira passa do orçamento (bem maior que antes).
 */
function compactar(valor, orcamento = 16000) {
  if (valor?.proximaPagina) { valor = { ...valor }; delete valor.proximaPagina; }
  const v = datasBR(valor);
  let txt = typeof v === 'string' ? v : JSON.stringify(v);
  if (txt.length <= orcamento) return txt;
  if (typeof v === 'string') { const p = v.lastIndexOf('\n', orcamento); return v.slice(0, p > orcamento / 2 ? p : orcamento) + `\n[… mais ${v.length - (p > orcamento / 2 ? p : orcamento)} caracteres desta fonte não couberam; peça o detalhe se precisar]`; }
  // reduz listas, da maior para a menor, até caber; cada corte é anunciado no próprio dado
  const copia = JSON.parse(JSON.stringify(v));
  const listas = [];
  (function achar(o, caminho) {
    if (Array.isArray(o)) { listas.push({ o, caminho }); o.forEach((x, i) => achar(x, caminho + '[' + i + ']')); }
    else if (o && typeof o === 'object') for (const [k, x] of Object.entries(o)) achar(x, caminho ? caminho + '.' + k : k);
  })(copia, '');
  listas.sort((a, b) => JSON.stringify(b.o).length - JSON.stringify(a.o).length);
  for (const l of listas) {
    const total = l.o.length;
    while (l.o.length > 3 && (txt = JSON.stringify(copia)).length > orcamento) l.o.splice(l.o.length - 1, 1);
    if (l.o.length < total) l.o.push(`[+${total - l.o.length} item(ns) desta lista não couberam — peça o detalhe]`);
    if ((txt = JSON.stringify(copia)).length <= orcamento) return txt;
  }
  return txt; // inteiro mesmo acima do orçamento: melhor sobrar que perder dado em silêncio
}

function consolidar(pedido, { dados, indisponiveis, motivos = {}, estados = {} }, extras = {}) {
  const partes = [`PEDIDO DO DONO: ${pedido}`];
  if (extras.anterior) partes.push(`CONVERSA ANTERIOR (contexto; os DADOS válidos são só as fontes abaixo): ${extras.anterior}`);
  if (extras.periodo) partes.push(`PERÍODO DE REFERÊNCIA: ${typeof extras.periodo === 'string' ? extras.periodo : `${extras.periodo.rotulo} (${extras.periodo.de} a ${extras.periodo.ate})`} (horários em America/Sao_Paulo)`);
  if (extras.plano) partes.push(`PLANO DA CONSULTA: ${extras.plano}`);
  for (const [nome, valor] of Object.entries(dados)) {
    partes.push(`FONTE ${nome.toUpperCase()}:\n${compactar(valor)}`);
  }
  const vazias = Object.entries(estados).filter(([, e]) => e.estado === 'vazio').map(([n]) => n);
  if (vazias.length) partes.push(`FONTES CONSULTADAS SEM NENHUM ITEM (diga "não achei nada" para o filtro/período pedido; é diferente de indisponível): ${vazias.join(', ')}`);
  if (extras.naoAcionadas && extras.naoAcionadas.length) partes.push(`FONTES NÃO CONSULTADAS NESTA PERGUNTA (não diga que estão vazias): ${extras.naoAcionadas.join(', ')}`);
  if (indisponiveis.length) partes.push(`FONTES INDISPONÍVEIS (diga isso na resposta, com o motivo; NÃO trate como zero nem como vazio): ${indisponiveis.map((n) => motivos[n] ? `${n} (${motivos[n]})` : n).join(', ')}`);
  return partes.join('\n\n');
}

/** Camada final de formatação para o WhatsApp: sem tabelas, sem ** solto, sem corte de palavra.
 *  R33: tabela sem linha separadora ou com colunas desalinhadas também vira lista; ***x*** e ~~x~~
 *  viram a marcação do WhatsApp; marcadores "-"/"*" viram "•"; [texto](link) vira "texto: link". */
function tabelaParaLista(linhas) {
  const celulas = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((x) => x.trim());
  const separador = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const uteis = linhas.filter((l) => !separador(l));
  if (uteis.length < 2) return uteis.map((l) => '• ' + celulas(l).filter(Boolean).join(' · ')).join('\n');
  const cols = celulas(uteis[0]);
  return uteis.slice(1).map((l) => {
    const vals = celulas(l);
    const pares = vals.map((v, k) => (v === '' ? '' : (cols[k] && cols[k] !== v ? cols[k] + ': ' + v : v))).filter(Boolean);
    return '• ' + pares.join(' · ');
  }).join('\n');
}

function renderWhatsapp(texto) {
  let t = String(texto || '').replace(/\r\n?/g, '\n').trim();
  t = t.replace(/```[\s\S]*?```/g, (m) => m.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '')); // blocos de código viram texto
  t = t.replace(/^#{1,6}\s*(.+?)\s*#*\s*$/gm, (m, x) => '*' + x.replace(/\*+/g, '') + '*'); // cabeçalhos markdown → negrito
  // tabelas markdown (2+ linhas seguidas com "|") → listas organizadas
  const ls = t.split('\n'); const saida = [];
  for (let k = 0; k < ls.length;) {
    if (/^\s*\|.*\|\s*$/.test(ls[k]) || (/\|/.test(ls[k]) && k + 1 < ls.length && /^\s*\|?\s*:?-{2,}/.test(ls[k + 1]))) {
      const bloco = []; while (k < ls.length && /\|/.test(ls[k]) && ls[k].trim()) bloco.push(ls[k++]);
      if (bloco.length >= 2) { saida.push(tabelaParaLista(bloco)); continue; }
      saida.push(bloco[0]); continue;
    }
    saida.push(ls[k++]);
  }
  t = saida.join('\n');
  t = t.replace(/\*{3}([^*\n]+)\*{3}/g, '*$1*').replace(/\*\*([^*\n]+)\*\*/g, '*$1*').replace(/__([^_\n]+)__/g, '*$1*');
  t = t.replace(/~~([^~\n]+)~~/g, '~$1~');
  t = t.replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, (m, txt, url) => (txt === url ? url : txt + ': ' + url));
  t = t.replace(/^(\s*)[-*+]\s+(?=\S)/gm, '$1• ');
  t = t.replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, ''); // linhas horizontais
  t = t.replace(/\*\*+/g, '*').replace(/(^|\s)\*(\s|$)/g, '$1$2'); // asterisco órfão
  t = t.replace(/^\s*\|[-\s|:]+\|\s*$/gm, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

/** Perspectiva do assistente: fala do lado do dono sem virar "meus... me avisa". */
function perspectiva(texto) {
  return String(texto || '')
    .replace(/\bacompanhar meus?\b/gi, 'acompanhar seus')
    .replace(/\bacompanhar minhas?\b/gi, 'acompanhar suas')
    .replace(/\bseus e-mails e me avisa\b/gi, 'seus e-mails e te aviso')
    .replace(/\be me avisa\b/gi, ' e te aviso')
    .replace(/\bme (?:avisas?|avise)\b/gi, 'te aviso');
}

/** Cortesia final: formata para WhatsApp, sem ecoar o pedido e sem cortar palavra. */
function cortesia(texto, pedido = '') {
  let t = renderWhatsapp(perspectiva(texto));
  // R22: sem corte arbitrário em 4000 (cortava dados no meio). Só uma trava de segurança bem acima,
  // sempre no fim de um parágrafo, avisando que há mais.
  // R25: nem a trava de 12000 (o "peça continua" não tinha o resto guardado: era perda). O WhatsApp
  // aceita até 65536 caracteres numa mensagem; só acima disso há corte, no fim de parágrafo.
  if (t.length > LIMITE_WHATSAPP) { const p = t.lastIndexOf('\n\n', LIMITE_WHATSAPP - 200); t = t.slice(0, p > LIMITE_WHATSAPP / 2 ? p : LIMITE_WHATSAPP - 200).trim() + '\n\n(a resposta passou do limite do WhatsApp; peça a parte que faltou)'; }
  const eco = String(pedido || '').trim();
  if (eco.length > 40 && t.includes(eco)) t = t.replace(eco, 'isso');
  return t;
}

module.exports = { consultarFontes, consolidar, compactar, LIMITE_WHATSAPP, resumoFinanceiro, resumoEstoque, cortesia, renderWhatsapp, tabelaParaLista, perspectiva, fmtDataHora, datasBR, CATEGORIAS_ESTOQUE };
