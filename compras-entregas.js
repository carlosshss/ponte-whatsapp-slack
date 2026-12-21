'use strict';
// R9 (T-0235): carrinhos, pedidos e entregas das três plataformas numa visão só.
// Normaliza a etapa de cada compra (pagamento -> separação -> envio -> entrega), encontra
// atrasos e mudanças, aponta duplicidades e junta os carrinhos das lojas com o plano da casa.
// Só leitura e cálculo: este módulo nunca compra, nunca paga e nunca altera pedido nem carrinho.

const { chaveProduto } = require('./util');
const DIA = 86400000;
const TERMINOU = new Set(['entregue', 'reembolsado', 'cancelado']);
const REGISTROS_HISTORICO = new Set(['recebido', 'reembolso_anotado']);

/** Dias de atraso de um prazo ISO (AAAA-MM-DD); 0 = dentro do prazo. */
function diasDeAtraso(prazo, agora = Date.now()) {
  const fim = Date.parse(String(prazo || '') + 'T23:59:59');
  if (!Number.isFinite(fim)) return 0;
  return Math.max(0, Math.ceil((agora - fim) / DIA));
}

/**
 * Etapa normalizada da compra, unificando as três plataformas.
 * A leitura da loja só vale como estado atual quando tem menos de 24 h; leitura mais velha não
 * define etapa ('desconhecida'), e unificar() guarda o último estado lido em `ultimaLeitura`.
 * Compra anotada pelo dono ou vinda de e-mail, sem leitura da loja, é 'desconhecida': não é
 * prova de pagamento nem de envio.
 */
function etapaDe(registro, agora = Date.now()) {
  const r = registro || {};
  const l = r.leituraLoja || null;
  const leituraAtual = !!(l && Number.isFinite(l.em) && l.em <= agora && agora - l.em <= DIA);
  const pagamentos = Array.isArray(l?.pagamentos) ? l.pagamentos : [];
  const pagamento = pagamentos.length && pagamentos.every((p) => p === 'refunded') ? 'reembolsado'
    : pagamentos.includes('rejected') ? 'recusado'
    : pagamentos.includes('pending') ? 'pendente'
    : pagamentos.includes('approved') ? 'aprovado' : null;
  const base = { leitura: l?.em || null, leituraAtual, envio: l?.envio || null, situacaoLoja: l?.situacao || null, pagamento };
  if (r.situacao === 'reembolso_anotado' || (leituraAtual && pagamento === 'reembolsado')) return { ...base, etapa: 'reembolsado' };
  if (r.situacao === 'devolucao_pendente' || (leituraAtual && ['return_requested', 'returned', 'refund_pending'].includes(l?.devolucao))) return { ...base, etapa: 'devolucao' };
  if (leituraAtual && l?.situacao === 'cancelled') return { ...base, etapa: 'cancelado' };
  if (r.situacao === 'recebido') return { ...base, etapa: 'entregue', confirmado: true };
  if (leituraAtual && l?.envio === 'delivered') return { ...base, etapa: 'entregue', confirmado: false };
  if (leituraAtual && (l?.envio === 'shipped' || l?.situacao === 'shipped')) return { ...base, etapa: 'enviado' };
  if (leituraAtual && l?.situacao === 'processing') return { ...base, etapa: 'separando' };
  if (leituraAtual && (pagamento === 'recusado' || pagamento === 'pendente')) return { ...base, etapa: 'aguardando_pagamento' };
  if (leituraAtual && pagamento === 'aprovado') return { ...base, etapa: 'pago' };
  // Anotado no painel ou vindo de e-mail não é prova de pagamento nem de envio.
  return { ...base, etapa: 'desconhecida' };
}

/** O que mudou nas leituras da loja (histórico P3): só as mudanças reais entre um evento e outro. */
function alteracoesDe(registro) {
  const h = Array.isArray(registro?.historicoLojaP3) ? registro.historicoLojaP3 : [];
  const mudancas = [];
  for (let i = 1; i < h.length; i++) {
    const a = h[i - 1], b = h[i];
    const rotulos = [];
    if (a.envio !== b.envio) rotulos.push(b.envio === 'shipped' ? 'envio iniciado' : b.envio === 'delivered' ? 'entrega informada' : 'envio mudou');
    if (a.situacao !== b.situacao && b.situacao === 'cancelled') rotulos.push('cancelado pela loja');
    if (JSON.stringify(a.pagamentos || []) !== JSON.stringify(b.pagamentos || [])) {
      if ((b.pagamentos || []).every((p) => p === 'refunded')) rotulos.push('reembolso informado');
      else if ((b.pagamentos || []).includes('rejected')) rotulos.push('pagamento recusado');
      else rotulos.push('pagamento mudou');
    }
    if (a.devolucao !== b.devolucao && b.devolucao) rotulos.push('devolução mudou');
    if (rotulos.length) mudancas.push({ em: b.em || null, mudancas: rotulos });
  }
  return mudancas.slice(-5);
}

const ROTULO_ETAPA = { desconhecida: 'situação desconhecida', pago: 'pagamento aprovado', separando: 'em separação', enviado: 'enviado',
  entregue: 'entrega informada', devolucao: 'em devolução', reembolsado: 'reembolsado', cancelado: 'cancelado', aguardando_pagamento: 'aguardando pagamento' };
const LACUNAS_CORREIOS = ['sem valor', 'sem itens', 'sem prazo', 'sem leitura atual'];

const nomeDoPedido = (p) => {
  const nomes = (p?.itens || []).map((i) => String(i.nome || '').trim()).filter(Boolean);
  return nomes.length ? nomes[0] + (nomes.length > 1 ? ' +' + (nomes.length - 1) : '') : '';
};

/**
 * Visão unificada de pedidos e entregas das três plataformas + Correios + leituras dos apps.
 * Um pedido anotado duas vezes vira uma entrada só (a duplicata fica apontada, não some em silêncio).
 */
function unificar({ pedidos = [], encomendas = [], appPedidos = null, agora = Date.now() } = {}) {
  const entregas = [], historico = [], duplicados = [], porRegistro = new Map();
  for (const p of pedidos) {
    for (const r of p.registros || []) {
      const e = etapaDe(r, agora);
      const prazo = /^\d{4}-\d{2}-\d{2}$/.test(r.entregaPrevista || '') ? r.entregaPrevista : null;
      // Última leitura da loja já vencida (> 24 h): não define a etapa, mas o último estado lido continua à vista.
      const l = r.leituraLoja;
      const velha = !e.leituraAtual && e.etapa === 'desconhecida' && l && Number.isFinite(l.em) && l.em <= agora;
      const ultimaLeitura = velha ? { etapa: etapaDe(r, l.em).etapa, em: l.em } : null;
      const origem = p.origem === 'gmail' ? 'gmail' : r.origem === 'manual' ? 'manual' : 'comprovante';
      const rotuloEtapa = ROTULO_ETAPA[e.etapa] || String(e.etapa).replace(/_/g, ' ');
      const evidencia = r.situacao === 'recebido' ? 'recebimento confirmado por você'
        : e.leituraAtual ? 'leitura da loja em ' + dataCurta(e.leitura, agora) + ': ' + rotuloEtapa
        : ['reembolso_anotado', 'devolucao_pendente'].includes(r.situacao) ? 'anotado por você: ' + rotuloEtapa
        : ultimaLeitura ? 'último estado lido em ' + dataCurta(ultimaLeitura.em, agora) + ' (' + (ROTULO_ETAPA[ultimaLeitura.etapa] || ultimaLeitura.etapa) + '), sem leitura atual da loja'
        : (origem === 'gmail' ? 'e-mail de confirmação do pedido' : origem === 'manual' ? 'pedido anotado por você' : 'pedido anotado com o comprovante informado') + ', sem leitura da loja';
      const lacunas = [];
      if (!Number.isFinite(r.comprovantes?.compra?.centavos) && !Number.isFinite(r.valor)) lacunas.push('sem valor');
      if (!(p.itens || []).length) lacunas.push('sem itens');
      if (!prazo) lacunas.push('sem prazo');
      if (!e.leituraAtual) lacunas.push('sem leitura atual');
      const item = {
        origem, origens: [origem], evidencia, lacunas, ultimaLeitura,
        id: r.id, pedido: p.id, loja: r.loja, numero: r.numero, lojaNome: NOME_LOJA[r.loja] || String(r.loja || ''), nome: nomeDoPedido(p), pedidoEm: Number.isFinite(r.em) ? r.em : null,
        rastreio: r.rastreio || (e.leituraAtual ? r.leituraLoja?.rastreio : null) || null,
        etapa: e.etapa, pagamento: e.pagamento, confirmado: !!e.confirmado,
        envio: e.envio || null, situacaoLoja: e.situacaoLoja || null,
        leitura: e.leitura, leituraAtual: !!e.leituraAtual, em: r.em || p.preparadoEm || null,
        prazo, atrasoDias: prazo && !TERMINOU.has(e.etapa) ? diasDeAtraso(prazo, agora) : 0,
        falhaConsulta: !!r.falhouLoja, alteracoes: alteracoesDe(r),
      };
      const k = r.loja + '|' + String(r.numero || '').trim().toUpperCase();
      if (porRegistro.has(k)) { duplicados.push({ ...item, mesmoDe: porRegistro.get(k) }); continue; }
      porRegistro.set(k, item.id);
      if (REGISTROS_HISTORICO.has(r.situacao)) historico.push(item);
      else entregas.push(item);
    }
  }
  // Encomenda avulsa dos Correios entra na mesma lista; se o código já é de um pedido, fica no pedido.
  const comRastreio = new Set(entregas.map((e) => e.rastreio).filter(Boolean));
  const correios = [];
  for (const en of encomendas) {
    const cod = String(en.cod || '').toUpperCase();
    if (!/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(cod)) continue;
    if (comRastreio.has(cod)) {
      const dono = entregas.find((e) => e.rastreio === cod);
      if (dono && !dono.origens.includes('correios')) dono.origens.push('correios');
      continue;
    }
    comRastreio.add(cod); // o mesmo código em duas encomendas avulsas vale uma só
    correios.push({ id: 'correios-' + (en.id ?? cod), pedido: null, loja: 'correios', lojaNome: 'Correios', numero: cod,
      nome: String(en.nome || '').slice(0, 60), rastreio: cod, etapa: 'desconhecida', pagamento: null,
      origem: 'correios', origens: ['correios'], evidencia: 'código de rastreio informado, sem leitura dos Correios', lacunas: [...LACUNAS_CORREIOS], ultimaLeitura: null,
      confirmado: false, em: null, prazo: null, atrasoDias: 0, desde: en.desde || null, alteracoes: [] });
  }
  // Leituras dos apps (Shopee/ML) completam o quadro; o que já tem pedido registrado não duplica.
  const apps = [];
  for (const [loja, leitura] of Object.entries(appPedidos || {})) {
    for (const i of (leitura?.itens || []).slice(0, 20)) {
      const nome = String(i.nome || '').slice(0, 120);
      if (!nome) continue;
      const jaRegistrado = entregas.some((e) => e.loja === loja && (nome.includes(String(e.numero)) || String(e.numero).includes(nome.slice(0, 20))));
      if (jaRegistrado) {
        const dono = entregas.find((e) => e.loja === loja && (nome.includes(String(e.numero)) || String(e.numero).includes(nome.slice(0, 20))));
        if (!dono.origens.includes('app')) dono.origens.push('app');
        continue;
      }
      const situacao = String(i.situacao || '').slice(0, 80);
      const chaveApp = loja + '|' + nome.toUpperCase();
      if (apps.some((a) => a.chave === chaveApp)) continue;
      apps.push({ chave: chaveApp, id: 'app-' + loja + '-' + apps.length, loja, lojaNome: NOME_LOJA[loja] || loja, nome, situacao, em: leitura?.em || null,
        etapa: situacao ? 'lido_no_app' : 'desconhecida', origem: 'app', origens: ['app'], pedido: null, numero: null, rastreio: null, atrasoDias: 0, prazo: null, alteracoes: [], confirmado: false,
        evidencia: situacao ? 'leitura do app' + (leitura?.em ? ' em ' + dataCurta(leitura.em, agora) : '') + ': ' + situacao : 'item visto no app, sem situação informada',
        lacunas: ['sem valor', 'sem itens', 'sem prazo', 'sem leitura atual'] });
    }
  }
  const ordenar = (a, b) => (b.atrasoDias - a.atrasoDias) || String(a.prazo || '9999').localeCompare(String(b.prazo || '9999'));
  entregas.sort(ordenar);
  // Lista final, uma linha por pedido: pedidos registrados + encomendas avulsas + itens lidos nos apps. Todos os totais saem dela.
  const lista = [...entregas.slice(0, 100), ...correios, ...apps];
  const contagem = { total: lista.length, aCaminho: lista.filter((e) => ['separando', 'enviado'].includes(e.etapa)).length,
    atrasados: lista.filter((e) => e.atrasoDias > 0).length, semStatus: lista.filter((e) => e.etapa === 'desconhecida').length,
    entregues: lista.filter((e) => e.etapa === 'entregue').length };
  return {
    lista, contagem,
    entregas: entregas.slice(0, 100), historico: historico.slice(-50),
    atrasados: entregas.filter((e) => e.atrasoDias > 0),
    aCaminho: entregas.filter((e) => ['separando', 'enviado'].includes(e.etapa)),
    esperandoConfirmacao: entregas.filter((e) => e.etapa === 'entregue' && !e.confirmado),
    correios, apps, duplicados,
  };
}

/** Pedidos lidos nos apps, no formato de unificar({ appPedidos }), a partir da última leitura gravada (estado.compras.appsLeitura). Só lojas com leitura bem-sucedida. */
function appPedidosDe(estado) {
  const saida = {};
  for (const [loja, l] of Object.entries(estado?.compras?.appsLeitura || {})) {
    if (l && Number.isFinite(l.validaEm) && Array.isArray(l.itens) && l.itens.length) saida[loja] = { itens: l.itens, em: l.validaEm };
  }
  return saida;
}

/**
 * Eventos que pedem aviso: entrega informada, envio, devolução, cancelamento, reembolso,
 * pagamento recusado e atraso. O chamador decide o que já avisou (reserva durável é dele).
 */
function eventos(entregas, { avisado = () => false } = {}) {
  const saida = [];
  for (const e of entregas) {
    const novo = (tipo) => { if (!avisado(e, tipo)) saida.push({ id: e.id, pedido: e.pedido, loja: e.loja, numero: e.numero, tipo, atrasoDias: e.atrasoDias, prazo: e.prazo }); };
    if (e.etapa === 'entregue' && e.leituraAtual && !e.confirmado) novo('entregue');
    if (e.etapa === 'enviado' && e.leituraAtual) novo('enviado');
    if (e.etapa === 'devolucao' && e.leituraAtual) novo('devolvido');
    if (e.etapa === 'cancelado' && e.leituraAtual) novo('cancelado');
    if (e.etapa === 'reembolsado' && e.leituraAtual) novo('reembolso');
    if (e.pagamento === 'recusado' && e.leituraAtual) novo('pagamento_recusado');
    if (e.atrasoDias > 0) novo('atraso');
  }
  return saida;
}

const chaveLinha = (i) => JSON.stringify([String(i.id ?? ''), String(i.vendedor ?? ''), String(i.variante ?? '')]);

/**
 * Junta os carrinhos das três lojas com o plano da casa: o que já está no carrinho externo,
 * o que falta sincronizar, o que está no carrinho sem estar no plano e o que está duplicado.
 * plano: { loja: [{ id, vendedor, variante, qtd, preco, nome }] } · leituras: { loja: { linhas, em } }.
 */
function unirCarrinhos({ plano = {}, leituras = {} } = {}) {
  const lojas = [];
  const nomesFora = new Map(); // chaveProduto do nome -> lojas onde aparece
  for (const [loja, itens] of Object.entries(plano)) {
    for (const i of itens) {
      const k = chaveProduto(i.nome || i.id || '');
      if (k) (nomesFora.get(k) || nomesFora.set(k, new Set()).get(k)).add(loja);
    }
  }
  for (const [loja, itens] of Object.entries(plano)) {
    const leitura = leituras[loja] || null;
    const linhas = leitura && leitura.linhas ? leitura.linhas : null;
    if (!linhas) {
      lojas.push({ loja, situacao: 'sem_leitura', em: leitura?.em || null, plano: itens.length, conferidos: [], faltando: [], foraDoPlano: [], divergentes: [], duplicados: [] });
      continue;
    }
    const noCarrinho = new Map(), duplicados = [];
    for (const l of linhas) {
      const k = chaveLinha(l);
      if (noCarrinho.has(k)) duplicados.push({ ...l, chave: k });
      else noCarrinho.set(k, l);
    }
    const conferidos = [], faltando = [], divergentes = [];
    for (const i of itens) {
      const l = noCarrinho.get(chaveLinha(i));
      if (!l) { faltando.push(i); continue; }
      if (l.qtd !== i.qtd || l.preco !== i.preco) divergentes.push({ plano: i, carrinho: l });
      else conferidos.push(i);
    }
    const foraDoPlano = [...noCarrinho.values()].filter((l) => !itens.some((i) => chaveLinha(i) === chaveLinha(l)));
    const situacao = divergentes.length ? 'divergente' : faltando.length ? 'falta' : foraDoPlano.length ? 'sobra' : 'conferido';
    lojas.push({ loja, situacao, em: leitura.em || null, plano: itens.length, conferidos, faltando, foraDoPlano, divergentes, duplicados });
  }
  const entreLojas = [...nomesFora.entries()].filter(([, ls]) => ls.size > 1)
    .map(([nome, ls]) => ({ nome, lojas: [...ls] }));
  return { lojas, entreLojas };
}

const NOME_LOJA = { amazon: 'Amazon', mercadoLivre: 'Mercado Livre', mercadolivre: 'Mercado Livre', shopee: 'Shopee', correios: 'Correios' };
/** "08/12", ou "08/12/2025" quando não é o ano de agora (horário de Brasília). Sem data: ''. */
function dataCurta(ms, agora = Date.now()) {
  if (!Number.isFinite(ms)) return '';
  const H = require('./hora-sp'), d = H.dia(ms);
  return d.slice(8, 10) + '/' + d.slice(5, 7) + (d.slice(0, 4) !== H.dia(agora).slice(0, 4) ? '/' + d.slice(0, 4) : '');
}
/**
 * Como a compra aparece para o dono: produto, loja e "pedido em <data>", nunca o número interno do
 * pedido nem uma data solta. De onde vem cada data:
 * - pedidoEm: registro.em, gravado quando a compra é anotada (data do e-mail da loja ou do registro
 *   no painel); é a data do pedido. unificar() a põe em pedidoEm.
 * - preparadoEm (do pedido): quando a revisão do carrinho foi montada, antes de comprar; não é a
 *   data da compra e não aparece aqui.
 * - atualizadoEm (do registro): quando a situação mudou (ex.: devolução anotada).
 * - prazo: entrega prevista informada pela loja.
 * Data desconhecida não aparece. Sem produto conhecido: "Compra na Shopee, pedido em 08/12".
 */
function rotuloEntrega(e, agora = Date.now()) {
  const loja = NOME_LOJA[e?.loja] || (e?.loja ? String(e.loja) : '');
  const quando = dataCurta(e?.pedidoEm, agora);
  return [(e?.nome || 'Compra') + (loja ? (loja === 'Mercado Livre' ? ' no ' : ' na ') + loja : ''), quando && 'pedido em ' + quando].filter(Boolean).join(', ');
}

module.exports = { appPedidosDe, rotuloEntrega, dataCurta, etapaDe, alteracoesDe, unificar, eventos, unirCarrinhos, diasDeAtraso, TERMINOU };
