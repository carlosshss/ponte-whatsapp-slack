'use strict';
// ---------- Casa: faturas e pedidos das contas de casa ----------
const SITUACAO_FATURA = {
  nao_chegou: ['Ainda não chegou', 'neutro'],
  pedido_enviado: ['Pedido enviado', 'info'],
  falhou_envio: ['O pedido falhou', 'atencao'],
  recebida: ['Chegou, não foi paga', 'atencao'],
  conciliada: ['Na conta do mês', 'bom'],
  sem_fatura: ['Sem fatura em aberto', 'neutro'],
};
/** Quando o pedido saiu: "hoje às 09:12" ou "em 12/12/2026 às 09:12". */
const quandoFatura = (em) => {
  const d = new Date(Number(em));
  if (!Number.isFinite(d.getTime())) return '';
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? 'hoje às ' + hora : 'em ' + d.toLocaleDateString('pt-BR') + ' às ' + hora;
};
function estadoDaFatura(f) {
  if (f.pago) return ['Paga', 'bom'];
  if (f.situacao === 'conciliada') return ['Na conta do mês', 'bom'];
  return SITUACAO_FATURA[f.situacao] || ['Em andamento', 'neutro'];
}
function textoDaFatura(f) {
  if (f.pago) return 'A conta do mês está marcada como paga.';
  if (f.situacao === 'conciliada') return 'A fatura já está ligada a uma conta do mês. Isso não é pagamento: marque a conta como paga quando pagar.';
  if (f.situacao === 'recebida') {
    const c = f.chegou;
    return 'A fatura chegou' + (c ? ' (' + reais(c.valor || 0) + ', vence ' + (c.venc ? diaMes(c.venc) : 'sem data') + ')' : '') + ', mas ainda não está em Contas e não foi paga.';
  }
  if (f.situacao === 'falhou_envio') return (f.detalhe || 'O pedido não saiu.') + ' A conta continua em aberto.';
  if (f.situacao === 'sem_fatura') return (f.detalhe || 'A empresa informou que não há conta em aberto.') + ' Confira em Dinheiro › Contas se o valor ainda vale.';
  if (f.situacao === 'pedido_enviado') return 'Pedi ' + (f.canal === 'chat' ? 'no chat' : 'no WhatsApp') + ' da ' + f.empresa + (f.pedidoEm ? ' ' + quandoFatura(f.pedidoEm) : '') + '.' + (f.vence ? ' Vence perto do dia ' + diaMes(f.vence) + '.' : '') + ' Aviso quando chegar' + (f.rotina ? '; se não vier, tento de novo amanhã' : '') + '.';
  return (f.semContato ? 'Ainda não sei o WhatsApp da ' + f.empresa + '.' : 'A conta deste mês ainda não chegou.') + (f.vence ? ' Vence perto do dia ' + diaMes(f.vence) + '. Posso pedir agora.' : '');
}
/** Pedido que ainda dá para fazer: o mesmo texto e as mesmas ações da tela Hoje do WhatsApp. */
function cartaoPedido(f) {
  const [selo, tom] = estadoDaFatura(f), acoes = [];
  if (f.situacao === 'falhou_envio') acoes.push(botao('Tentar de novo', { acao: 'pedirConta', nome: f.conta }, { classe: 'on', rotuloLongo: 'Tentar de novo: conta de ' + f.conta }));
  else if (f.situacao === 'nao_chegou') acoes.push(botao('Pedir agora', { acao: 'pedirConta', nome: f.conta }, { classe: 'on', rotuloLongo: 'Pedir agora: conta de ' + f.conta }));
  else if (f.situacao === 'sem_fatura') acoes.push(atalho('dinheiro/contas', 'Ver contas', 'bt'));
  acoes.push(botao('Não pedir', { acao: 'naoPedirConta', nome: f.conta }, { rotuloLongo: 'Não pedir a conta de ' + f.conta + ' este mês' }));
  return el('div', { class: 'item' },
    el('div', { class: 'linha' }, el('div', {}, el('span', { class: 'nome' }, 'Conta de ' + f.conta), el('div', { class: 'suave' }, f.empresa)), etiqueta(selo, tom)),
    el('div', { class: 'suave' }, textoDaFatura(f)),
    f.falhaEm ? el('div', { class: 'suave' }, 'Última tentativa ' + quandoFatura(f.falhaEm) + '.') : null,
    el('div', { class: 'botoes' }, acoes));
}
function linhaFatura(f) {
  const [selo, tom] = estadoDaFatura(f);
  const valores = [f.vence ? 'Vence ' + diaMes(f.vence) : '', f.valorConta != null ? 'Valor ' + reais(f.valorConta || 0) : '',
    f.previstoConta != null && f.previstoConta !== f.valorConta ? 'antes ' + reais(f.previstoConta || 0) : '',
    f.chegou ? 'fatura de ' + reais(f.chegou.valor || 0) : ''].filter(Boolean).join(' · ');
  return el('div', { class: 'item' },
    el('div', { class: 'linha' }, el('div', {}, el('span', { class: 'nome' }, 'Conta de ' + f.conta), el('div', { class: 'suave' }, f.empresa)), etiqueta(selo, tom)),
    el('div', { class: 'suave' }, textoDaFatura(f)),
    valores ? el('div', { class: 'suave' }, valores) : null);
}
function faturasDaCasa(casa) {
  if (!casa) return secao('faturas', 'Faturas da casa', vazio('A lista das contas de casa ainda não chegou do robô. Atualize a página em instantes.'));
  const faturas = casa.faturas || [], faltando = casa.faltando || [], recebidas = casa.recebidas || [];
  if (!faturas.length && !faltando.length && !recebidas.length) return secao('faturas', 'Faturas da casa', vazio('Nenhuma conta de casa configurada ainda.'));
  const o = [el('p', { class: 'suave' }, 'Cada conta de casa tem um pedido. Conta recebida ainda não é pagamento: ela só entra em Dinheiro › Contas quando você confirmar. Conta conciliada não vira pendência.')];
  o.push(el('h3', { class: 'casa-titulo' }, 'Pedidos em andamento', el('span', { class: 'suave' }, faltando.length)));
  o.push(faltando.length ? lista(faltando.map(cartaoPedido)) : el('p', { class: 'suave' }, 'Nenhuma conta esperando pedido agora.'));
  if (recebidas.length) {
    o.push(el('h3', { class: 'casa-titulo' }, 'Chegaram e ainda não foram pagas', el('span', { class: 'suave' }, recebidas.length)));
    o.push(lista(recebidas.map((f) => el('div', { class: 'item' },
      el('div', { class: 'linha' }, el('div', {}, el('span', { class: 'nome' }, 'Conta de ' + f.conta), el('div', { class: 'suave' }, f.empresa)), el('span', { class: 'valor' }, reais(f.valor || 0))),
      el('div', { class: 'suave' }, 'Vence ' + (f.venc ? diaMes(f.venc) : 'sem data') + (f.competencia ? ' · competência ' + f.competencia.slice(5, 7) + '/' + f.competencia.slice(0, 4) : '') + '.'),
      el('div', { class: 'suave' }, 'A fatura chegou, mas ainda não está em Contas e não foi paga.'),
      el('div', { class: 'botoes' }, atalho('dinheiro/contas', 'Ver contas', 'bt'))))));
  }
  if (faturas.length) {
    o.push(dobra('todas-faturas', 'Todas as contas da casa (' + faturas.length + ')',
      el('p', { class: 'suave' }, 'O estado de cada conta neste mês. As ações ficam na lista de pedidos acima.'),
      lista(faturas.map(linhaFatura))));
  }
  return secao('faturas', 'Faturas da casa', ...o);
}

function painelBemEstar(d) {
  const b=d.bemEstar, mostra=v=>numeroDisponivel(v)?v.toLocaleString('pt-BR'):'Não disponível';
  return secao('bem-estar','Bem-estar hoje',
    !b?vazio('O módulo de bem-estar não retornou dados.'):el('div',{class:'resumo-areas'},
      el('div',{class:'cartao'},el('p',{class:'suave'},'Água registrada'),el('strong',{class:'g'},mostra(b.aguaMl)+(numeroDisponivel(b.aguaMl)?' ml':'')),b.metaAguaMl>0?el('p',{class:'suave'},'Meta '+mostra(b.metaAguaMl)+' ml'):null,
        b.metaAguaMl>0&&numeroDisponivel(b.aguaMl)?el('meter',{min:0,max:b.metaAguaMl,value:Math.min(b.aguaMl,b.metaAguaMl),'aria-label':'Água registrada em relação à meta'}):null),
      el('div',{class:'cartao'},el('p',{class:'suave'},'Calorias registradas (estimativa)'),el('strong',{class:'g'},mostra(b.kcal)+(numeroDisponivel(b.kcal)?' kcal':'')),b.metaKcal>0?el('p',{class:'suave'},'Meta '+mostra(b.metaKcal)+' kcal'):null,
        el('p',{class:'suave'},mostra(b.refeicoes)+' refeições registradas'))),
    el('p',{class:'suave'},'Mostra somente os registros feitos pelo assistente; não é uma medição completa da ingestão do dia. Registre refeições e água no WhatsApp.'));
}
/** Entregas e encomendas: a lista pronta do backend (uma linha por pedido, sem reagregar), com origem e evidência de cada situação. */
function entregasDaCasa(d, id = '') {
  const u = d.dia?.entregas || {};
  const todas = u.lista || [];
  const filtradas = id ? todas.filter((e) => String(e.id) === String(id) || String(e.pedido) === String(id) || String(e.numero) === String(id)) : todas;
  const ORIGEM_ENTREGA = { gmail: 'Confirmação por e-mail', comprovante: 'Comprovante informado', manual: 'Anotado por você', correios: 'Código dos Correios', app: 'Leitura do app' };
  const ETAPA_ENTREGA = { desconhecida: ['Situação desconhecida', 'neutro'], pago: ['Pagamento confirmado', 'info'],
    separando: ['Em separação', 'info'], enviado: ['Enviado', 'info'], entregue: ['Entregue', 'bom'], devolucao: ['Em devolução', 'atencao'],
    reembolsado: ['Reembolsado', 'bom'], cancelado: ['Cancelado', 'neutro'], aguardando_pagamento: ['Aguardando pagamento', 'atencao'] };
  const PAGAMENTO_ENTREGA = { aprovado: 'confirmado', recusado: 'recusado', pendente: 'indefinido', reembolsado: 'reembolsado' };
  const cartao = (e) => {
    const [status, tomEtapa] = e.etapa === 'lido_no_app' ? [e.situacao || 'Lido no app', 'info']
      : ETAPA_ENTREGA[e.etapa] || [String(e.etapa || 'sem informação').replace(/_/g, ' '), 'neutro'];
    const tom = e.atrasoDias > 0 ? 'atencao' : tomEtapa;
    const quando = e.pedidoEm ? 'pedido em ' + diaMesDe(e.pedidoEm) : e.em ? 'lido em ' + quandoLeitura(e.em) : e.desde ? 'desde ' + diaMes(e.desde) : null;
    const origens = (e.origens?.length ? e.origens : [e.origem]).map((o) => ORIGEM_ENTREGA[o]).filter(Boolean).join(' + ');
    const itens = [e.numero ? 'nº ' + e.numero : null, e.rastreio ? 'rastreio ' + e.rastreio : null, quando].filter(Boolean).join(' · ');
    const prazos = [e.prazo ? 'previsão ' + diaMes(e.prazo) : 'prazo não informado', e.atrasoDias > 0 ? e.atrasoDias + (e.atrasoDias === 1 ? ' dia de atraso' : ' dias de atraso') : null,
      e.pagamento ? 'pagamento ' + (PAGAMENTO_ENTREGA[e.pagamento] || e.pagamento) : 'pagamento indefinido',
      e.leituraAtual ? 'última leitura da loja ' + quandoLeitura(e.leitura) : 'sem leitura atual da loja',
      e.ultimaLeitura ? 'último estado lido em ' + diaMesDe(e.ultimaLeitura.em) : null].filter(Boolean).join(' · ');
    const abrir = e.pedido ? el('a', { href: '#casa/carrinho/' + e.pedido, class: 'bt', onclick: () => rascunhos.set('voltar-pedido', 'casa/encomendas') }, 'Abrir pedido') : null;
    const mudancas = (e.alteracoes || []).map((m) => (m.em ? quandoLeitura(m.em) + ': ' : '') + (m.mudancas || []).join(', ')).filter(Boolean);
    return el('article', { class: 'item', 'data-entrega': e.id || e.numero || e.rastreio || '', 'data-etapa': e.etapa || '' },
      el('div', { class: 'linha' }, el('strong', { class: 'nome' }, [e.lojaNome || nomeLoja(e.loja), e.nome || 'Compra'].filter(Boolean).join(' · ')), etiqueta(status, tom)),
      el('p', { class: 'suave' }, 'Origem: ' + origens + (e.evidencia ? ' · ' + e.evidencia : '')),
      dobra('entrega-' + (e.id || e.numero || e.rastreio), 'Detalhes',
        el('p', { class: 'suave' }, itens || 'Sem número nem rastreio informado'),
        el('p', { class: 'suave' }, prazos),
        (e.lacunas || []).length ? el('p', { class: 'suave' }, 'Falta: ' + e.lacunas.join(', ')) : null,
        mudancas.length ? el('p', { class: 'suave' }, 'Mudanças: ' + mudancas.join(' · ')) : null),
      el('div', { class: 'botoes' }, abrir,
        e.rastreio ? linkExterno('https://rastreamento.correios.com.br/app/index.php?objetos=' + encodeURIComponent(e.rastreio), 'Rastrear nos Correios', 'bt') : null));
  };
  return secao('encomendas', 'Encomendas e entregas',
    el('p', { class: 'suave' }, 'Cada pedido aparece uma vez, com a origem e o que comprova a situação. Sem leitura da loja ou dos Correios, a situação fica desconhecida; a tela não presume envio nem entrega.'),
    id ? atalho('casa/encomendas', 'Todas as encomendas') : null,
    filtradas.length ? lista(filtradas.map(cartao)) : el('p', { class: 'estado-vazio' }, id ? 'Esta encomenda saiu da lista.' : 'Nenhuma encomenda em acompanhamento.'));
}

/** Resumo compacto de entregas na tela principal de Compras (os pedidos ficam em Revisão e pedidos). Mesma contagem do cabeçalho. */
function resumoEntregas(d) {
  const c = d.dia?.entregas?.contagem || {};
  const caminho = c.aCaminho || 0, atrasados = c.atrasados || 0, semInfo = c.semStatus || 0;
  if (!caminho && !atrasados && !semInfo) return null;
  return el('div', { class: 'casa-lista-acoes' },
    el('p', { class: 'suave' }, [caminho ? quantidade(caminho, 'pedido em separação ou enviado', 'pedidos em separação ou enviados') : null,
      atrasados ? quantidade(atrasados, 'atrasado', 'atrasados') : null,
      semInfo ? quantidade(semInfo, 'pedido sem informação de trânsito', 'pedidos sem informação de trânsito') : null].filter(Boolean).join(' · ')),
    atalho('casa/encomendas', 'Ver entregas e encomendas', 'bt'));
}

function abaCasa(d, parte, id, apelido) {
  const { x, estoque, precos, cc, local } = dadosDaCasa(d);
  const casa = x.contasCasa || null;
  // Três abas (combinado com o dono): Lista e estoque, Ofertas e preços, Compras e entregas.
  // Links antigos continuam abrindo: resumo vira a lista; faturas, bem-estar e assistente moram em outra aba.
  const pagina = !parte || parte === 'resumo' ? 'lista' : parte === 'gestao' ? 'orcamento' : parte;
  // resumo, bem-estar e faturas são telas próprias: nenhuma das três abas é a dona delas
  // (antes eram desenhadas como "estoque", com navegação apontando para o lugar errado).
  const grupo = ['ofertas', 'precos'].includes(pagina) ? 'ofertas'
    : ['compras', 'carrinho', 'links', 'encomendas', 'orcamento', 'economia', 'equipamentos'].includes(pagina) ? 'compras'
    : ['faturas', 'bem-estar', 'assistente'].includes(pagina) ? 'fora' : 'estoque';
  const vencCasa = x.vencimentosCasa || null;
  const alertasCasa = vencCasa ? vencCasa.garantiasVencendo.length + vencCasa.garantiasVencidas.length + vencCasa.preventivasVencidas.length : 0;
  const nav = subsecoes('casa', grupo === 'fora' ? '' : grupo, [['estoque', 'Lista e estoque', cc ? cc.emFalta.total : 0], ['ofertas', 'Ofertas e preços'], ['compras', 'Compras e entregas']]);
  nav.classList.add('casa-nav');
  const DESCRICAO_CASA = 'O que falta, onde compensa e o que já foi comprado.';
  const faltamCasa = cc ? cc.emFalta.total : '—';
  const precosAtuaisCasa = cc ? cc.precos.confirmados : '—';
  const semInfoCasa = x.entregas?.contagem?.semStatus || 0;
  const resumoCasa = [faltamCasa + (faltamCasa === 1 ? ' item em falta' : ' itens em falta'),
    precosAtuaisCasa + (precosAtuaisCasa === 1 ? ' preço confirmado' : ' preços confirmados'),
    semInfoCasa ? semInfoCasa + (semInfoCasa === 1 ? ' pedido sem status' : ' pedidos sem status') : null].filter(Boolean).join(' · ');
  const cab = cabecalho('Casa', resumoCasa); cab.classList.add('casa-cabecalho');
  cab.setAttribute('aria-description', DESCRICAO_CASA);
  // f11-1: "Dados da casa lidos…" saiu do cabeçalho; mora em Robô › Estado
  const o = [cab, nav, null];
  // f08: a Casa tem 3 telas (O que falta, Onde comprar, Compras). As partes antigas abaixo seguem aceitas por quem chama abaCasa direto;
  // no painel, destinoAtual() já traduz cada hash antigo para uma das 3 telas (o nome antigo chega em `apelido`).
  if (['falta', 'onde-comprar', 'compras'].includes(parte) || ((parte === 'carrinho' || parte === 'encomendas') && id)) {
    // f11-3: Lista e Pedidos são as duas telas da Casa; "onde-comprar" segue como bloco de ofertas e preços (a casca o junta à Lista).
    if (parte === 'compras' || id) return desenharCasaPedidos(d, apelido, id, parte);
    if (parte === 'falta') return desenharCasaLista(d, apelido);
    const cabecalhoTres = cabecalhoDaCasa(d, 'falta');
    if (!d.dia) return [...cabecalhoTres, vazio('Os dados domésticos não estão disponíveis nesta leitura. Não interprete isso como estoque vazio ou ausência de contas.'),
      el('div', { class: 'botoes' }, el('button', { type: 'button', class: 'bt on', onclick: () => carregar() }, 'Tentar novamente'))];
    return [...cabecalhoTres, telaOndeComprar(d, { estoque, precos, local, cc, apelido })];
  }
  if (grupo === 'fora') {
    const para = { faturas: ['dinheiro/contas', 'As contas da casa ficam em Dinheiro › Contas.'], 'bem-estar': ['hoje/bem-estar', 'Água e refeições ficam em Hoje › Bem-estar.'], assistente: ['robo/assistente', 'O assistente do WhatsApp fica em Robô › Assistente.'] }[pagina];
    return [...o, secao(pagina, NOMES_SECOES[pagina] || pagina, el('p', {}, para[1]), el('div', { class: 'botoes' }, atalho(para[0], 'Abrir', 'bt')))];
  }
  // Compras e entregas: carrinho, entregas e histórico; orçamento, economia e manutenção como sub-abas.
  if (grupo === 'compras') {
    const temEquip = ((x.equipamentos || []).length > 0) || pagina === 'equipamentos';
    const sub = subsecoes('casa', ['carrinho', 'encomendas'].includes(pagina) ? 'compras' : pagina, [['compras', 'Carrinho e entregas'], ['links', 'Links para comprar', (x.linksCompra || []).filter((l) => l.situacao === 'aberto').length], ['orcamento', 'Orçamento'], ['economia', 'Economia'], ...(temEquip ? [['equipamentos', 'Manutenção', alertasCasa]] : [])]);
    sub.classList.add('casa-subnav'); sub.setAttribute('aria-label', 'Dentro de Compras e entregas');
    if (pagina === 'orcamento') return [...o, sub, orcamentoDaCasa(d)];
    if (pagina === 'economia') return [...o, sub, economiaDaCasa(d)];
    if (pagina === 'equipamentos') return [...o, sub, equipamentosDaCasa(d)];
    if (pagina === 'encomendas') return [...o, sub, entregasDaCasa(d, id)];
    if (id) return [...o, sub, abaCarrinho(id)];
    if (pagina === 'links') return [...o, sub, linksParaComprar(x.linksCompra || [])];
    return [...o, sub, abaCarrinho(id), comprasRegistradas(d.maisCompra || [])];
  }
  if (!d.dia) return [...o, vazio('Os dados domésticos não estão disponíveis nesta leitura. Não interprete isso como estoque vazio ou ausência de contas.'),
    el('div', { class: 'botoes' }, el('button', { type: 'button', class: 'bt on', onclick: () => carregar() }, 'Tentar novamente'))];
  if (grupo === 'ofertas') {
    // Preços online é uma aba dentro de Ofertas (pedido do dono): uma tela por vez, sem repetir a outra embaixo.
    // O marcador conta os produtos da lista de compras (o "de N" de "Preços da lista de compras"); sem eles, os acompanhados.
    const sub = subsecoes('casa', pagina, [['ofertas', 'Ofertas locais', cc ? cc.ofertas.comConfirmada : 0], ['precos', 'Preços online', (x.precosDaLista || []).length ? precosAtuaisCasa : precos.length]]);
    sub.classList.add('casa-subnav'); sub.setAttribute('aria-label', 'Dentro de Ofertas');
    return [...o, sub, sugestoesDeNomes(x.sugestoesNomes), quadroAppsLojas(x.appsLojas),
      pagina === 'precos' ? precosDaCasa(estoque, precos, avisosDeCasa(d), x.precosDaLista || [], cc) : ofertasDaCasa(local, avisosDeCasa(d), x.precosDaLista || [], x.appsLojas, cc)];
  }
  // #casa/lista abre já filtrada para repor; #casa/estoque mostra tudo
  if (rascunhos.get('casa-pagina') !== pagina) {
    rascunhos.set('casa-pagina', pagina);
    rascunhos.set('estoque-filtro', pagina === 'lista' ? 'repor' : '');
  }
  // "Para repor" e "Estoque" eram a mesma lista: agora é uma tela só, com os filtros em cima
  const subEstoque = subsecoes('casa', pagina === 'lista' ? 'estoque' : pagina, [['estoque', 'Itens'], ['lotes', 'Lotes e validade'], ['recorrencia', 'Compras recorrentes']]);
  subEstoque.classList.add('casa-subnav'); subEstoque.setAttribute('aria-label', 'Dentro de Lista e estoque');
  if (pagina === 'lotes') return [...o, subEstoque, lotesDaCasa(d)];
  if (pagina === 'recorrencia') return [...o, subEstoque, recorrenciaDaCasa(d)];
  o.push(subEstoque, estoqueDaCasa(estoque, precos, local.ofertas, x.precosDaLista || [], cc));
  return o;
}

/** Data curta de Brasília: "17/12". */
const diaMesDe = (ms) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(new Date(ms));
/** Loja reconhecida e tipo (busca ou link direto) de um link colado; a mesma leitura na lista de links e na janela "Salvar um link" (f11-3). */
function reconhecerLinkDeLoja(u) {
  let loja = null, busca = false;
  try {
    const x = new URL(u);
    const h = x.hostname.toLowerCase();
    loja = /(^|\.)amazon\.com\.br$|(^|\.)amzn\.to$|^a\.co$/.test(h) ? 'Amazon' : /(^|\.)mercadolivre\.com(\.br)?$/.test(h) ? 'Mercado Livre' : /(^|\.)shopee\.com\.br$/.test(h) ? 'Shopee' : null;
    busca = /\/s\?|[?&](?:k|keyword|q)=|lista\.mercadolivre|\/search\b/i.test(u);
  } catch { /* link inválido */ }
  return { loja, busca };
}
/**
 * Links para comprar (pedido do dono, 17/12/2026): a Ponte não põe nada no carrinho das lojas;
 * ela guarda aqui o link do que ele pediu. Comprei e Descartar só marcam (não mexem em estoque nem gasto).
 */
function linksParaComprar(links = [], situacaoInicial = 'aberto') {
  const SIT = { aberto: 'Em aberto', comprei: 'Comprei', descartado: 'Descartado' };
  const lojas = [...new Map(links.map((l) => [l.loja, l.lojaNome || nomeLoja(l.loja)])).entries()];
  const fLoja = campo('links-loja', 'select', { 'aria-label': 'Filtrar por loja' });
  fLoja.append(el('option', { value: '' }, 'Todas as lojas'), ...lojas.map(([id, nome]) => el('option', { value: id }, nome)));
  const fSit = campo('links-situacao', 'select', { 'aria-label': 'Filtrar por situação' });
  fSit.append(el('option', { value: '' }, 'Todas as situações'), ...Object.entries(SIT).map(([id, nome]) => el('option', { value: id }, nome)));
  const fTipo = campo('links-tipo', 'select', { 'aria-label': 'Filtrar por tipo de link' });
  fTipo.append(el('option', { value: '' }, 'Link direto e busca'), el('option', { value: 'produto' }, 'Link direto do produto'), el('option', { value: 'busca' }, 'Busca na loja'), el('option', { value: 'colado' }, 'Colado'));
  fLoja.value = rascunhos.get('links-loja') ?? ''; fSit.value = rascunhos.get('links-situacao') ?? situacaoInicial; fTipo.value = rascunhos.get('links-tipo') ?? '';
  const reais2 = (v) => Number.isFinite(v) ? reais(v) : 'preço não lido';
  const itens = links.map((l) => el('article', { class: 'item', 'data-loja': l.loja, 'data-situacao': l.situacao, 'data-tipo': l.tipo },
    el('div', { class: 'linha' }, el('strong', {}, l.pedido || l.titulo), etiqueta(SIT[l.situacao] || l.situacao, l.situacao === 'aberto' ? 'atencao' : 'neutro')),
    el('p', {}, [l.lojaNome || nomeLoja(l.loja), reais2(l.preco) + (l.unitario ? ' (' + reais(l.unitario.valor) + '/' + l.unitario.rotulo + ')' : ''),
      l.frete === 0 ? 'frete grátis' : Number.isFinite(l.frete) ? 'frete ' + reais(l.frete) : 'frete não informado'].filter(Boolean).join(' · ')),
    el('p', { class: 'suave' }, [l.titulo !== l.pedido ? l.titulo : null, 'salvo em ' + diaMesDe(l.atualizadoEm || l.salvoEm), l.tipoRotulo,
      'origem: ' + (l.origem || 'painel'), l.historico?.length ? 'antes ' + l.historico.slice(-2).map((h) => reais(h.preco)).join(', ') : null].filter(Boolean).join(' · ')),
    el('div', { class: 'botoes' }, linkExterno(l.link, l.tipo === 'produto' ? 'Abrir anúncio' : l.tipo === 'colado' ? 'Abrir link colado' : 'Ver busca na loja', 'bt on'),
      l.situacao !== 'comprei' ? botao('Comprei', { acao: 'linkMarcar', id: l.id, situacao: 'comprei' }, { rotuloLongo: 'Marcar ' + (l.pedido || l.titulo) + ' como comprado' }) : null,
      l.situacao !== 'descartado' ? botao('Descartar', { acao: 'linkMarcar', id: l.id, situacao: 'descartado' }, { rotuloLongo: 'Descartar o link de ' + (l.pedido || l.titulo) }) : null,
      l.situacao !== 'aberto' ? botao('Reabrir', { acao: 'linkMarcar', id: l.id, situacao: 'aberto' }) : null)));
  const filtrar = () => {
    let n = 0;
    for (const a of itens) { const v = (!fLoja.value || a.dataset.loja === fLoja.value) && (!fSit.value || a.dataset.situacao === fSit.value) && (!fTipo.value || a.dataset.tipo === fTipo.value); a.hidden = !v; if (v) n++; }
    vazioFiltro.hidden = n > 0;
  };
  const vazioFiltro = el('div', { class: 'estado-vazio' }, el('p', {}, links.length ? 'Nenhum link com esse filtro.' : 'Nenhum link salvo ainda; ver preços e escolher/guardar um link.'),
    links.length ? null : atalho('casa/precos', 'Ver preços e escolher um link', 'bt'));
  fLoja.addEventListener('input', filtrar); fSit.addEventListener('input', filtrar); fTipo.addEventListener('input', filtrar);
  const link = campoCasa('links-colar', { type: 'url', placeholder: 'https://…', maxlength: 600, 'aria-label': 'Link da loja' });
  const produto = campoCasa('links-colar-produto', { maxlength: 80, placeholder: 'Ex.: fone de ouvido', 'aria-label': 'Produto' });
  const avisoLink = el('p', { class: 'suave', role: 'status' }, 'Cole um link da Amazon, do Mercado Livre ou da Shopee para ver a loja reconhecida, o tipo de link e o contexto.');
  const analisarLink = () => {
    const u = String(link.value || '').trim();
    if (!u) { avisoLink.textContent = 'Cole um link da Amazon, do Mercado Livre ou da Shopee para ver a loja reconhecida, o tipo de link e o contexto.'; return; }
    const { loja, busca } = reconhecerLinkDeLoja(u);
    if (!loja) avisoLink.textContent = 'Loja não reconhecida. Use um link da Amazon, do Mercado Livre ou da Shopee.';
    else avisoLink.textContent = 'Link com loja reconhecida: ' + loja + ' · ' + (busca ? 'link de busca (não garante o anúncio específico)' : 'link direto') + ' · tipo e contexto serão guardados junto.';
  };
  link.addEventListener('input', analisarLink);
  if (link.value) analisarLink();
  const comColar = situacaoInicial === 'aberto'; // na lista de links já usados, colar um link novo fica no cartão "Links salvos"
  const corpo = el('div', {},
    !comColar ? null : el('p', { class: 'suave' }, 'A Ponte não põe nada no carrinho das lojas por enquanto. Ela acha o preço nos apps e guarda o link aqui; a compra é sua, no app da loja.'),
    el('div', { class: 'botoes' }, el('label', {}, 'Loja', fLoja), el('label', {}, 'Situação', fSit), el('label', {}, 'Tipo de link', fTipo)),
    lista(itens), vazioFiltro,
    !comColar ? null : dobra('links-colar', 'Colar um link',
      el('div', { class: 'campos' }, el('label', {}, 'Link', link), el('label', {}, 'Produto', produto)), avisoLink,
      botao('Salvar link', () => (link.value ? { acao: 'linkColar', link: link.value, produto: produto.value } : null), { chave: 'links-colar-salvar', aoDar: () => limparCampos(link, produto) })));
  filtrar();
  return secao('links-compra', 'Links para comprar', corpo);
}

function sugestoesDeNomes(itens = []) {
  return el('div', {}, itens.map((i) => el('article', { class: 'cartao' },
    el('p', {}, 'Corrigir ' + i.nome + ' para “' + i.sugestao + '”?'),
    el('div', { class: 'botoes' },
      botao('Corrigir', { acao: 'nomeCorrigir', nome: i.nome }),
      botao('Deixar como está', { acao: 'nomeRecusar', nome: i.nome })))));
}
function quadroAppsLojas(d) {
  if (!d) return null;
  const apps = Array.isArray(d.apps) ? d.apps : [];
  const mercados = apps.filter((a) => a.mercado), lojas = apps.filter((a) => !a.mercado);
  const statusDe = (app) => STATUS_APP[app.status] || [app.status || 'Sem informação', 'neutro'];
  const ultimoSucessoDe = (lista) => Math.max(0, ...lista.map((a) => Number(a.ultimoSucesso || a.ultima || 0)));
  const ultimaMercado = d.grupos?.mercados?.ultimoSucesso ?? ultimoSucessoDe(mercados);
  const ultimaLoja = d.grupos?.lojas?.ultimoSucesso ?? ultimoSucessoDe(lojas);
  const fila = d.fila || { total: d.naFila || 0, aguardando: d.naFila || 0, lendo: d.atual || null };
  const lendoTxt = d.progresso || fila.lendo?.rotulo || null;
  const grupoOcupado = (lista) => lista.some((a) => a.lendo || a.naFila);
  const filaTxt = lendoTxt ? 'Ciclo em andamento: ' + lendoTxt + (fila.aguardando ? ' · ' + quantidade(fila.aguardando, 'leitura na fila', 'leituras na fila') : '')
    : fila.total ? quantidade(fila.total, 'leitura na fila', 'leituras na fila') : 'Fila real: nada pendente agora';
  const temCompat = apps.some((a) => Number.isFinite(a.itensCompativeis ?? a.compat));
  const dadosApp = (app) => {
    const [selo, tom] = statusDe(app);
    const n = Number(app.produtos || 0);
    const contagem = app.mercado ? quantidade(n, 'oferta lida', 'ofertas lidas') : quantidade(n, 'anúncio lido', 'anúncios lidos');
    const bloqueio = app.status === 'bloqueado' || /bloquead|desbloqueie|tela bloqueada/i.test(String(app.motivo || ''));
    const motivo = bloqueio ? 'Celular bloqueado — desbloqueie e tente novamente.' : app.motivo || (app.status === 'nunca_lido' ? 'Ainda não li este app.' : '');
    const tipo = app.tipoCiclo || app.cicloTipo || null;
    const resultados = app.resultadosCiclo;
    const compat = app.itensCompativeis ?? app.compat;
    const filaFonte = app.lendo ? 'Lendo agora' + (app.itemCorrente ? ': ' + app.itemCorrente : '')
      : app.naFila ? 'Na fila (uma leitura por vez)' + (app.itemCorrente ? ' · próxima: ' + app.itemCorrente : '')
      : 'Nada pendente para esta fonte';
    return el('article', { class: 'cartao casa-app', role: 'listitem', 'data-app': app.id, 'data-grupo': app.grupo || (app.mercado ? 'mercados' : 'lojas'), 'data-status': app.status || '' },
      el('div', { class: 'linha casa-app-topo' }, el('strong', { class: 'nome' }, app.nome || app.origem || app.id), etiqueta(selo, tom)),
      el('dl', { class: 'casa-app-dados' },
        el('dt', {}, 'Última tentativa'), el('dd', {}, app.ultimaTentativa ? quandoLeitura(app.ultimaTentativa) : 'não informada'),
        el('dt', {}, 'Último sucesso'), el('dd', {}, app.ultimoSucesso ? quandoLeitura(app.ultimoSucesso) : 'nenhum'),
        el('dt', {}, 'Leitura'), el('dd', {}, app.ultimoSucesso ? contagem : 'nenhuma leitura concluída'),
        el('dt', {}, 'Tipo do ciclo'), el('dd', {}, tipo ? (TIPO_CICLO[tipo] || tipo) : 'sem ciclo concluído'),
        el('dt', {}, 'Resultados do ciclo'), el('dd', {}, Number.isFinite(resultados) ? quantidade(resultados, app.mercado ? 'oferta' : 'anúncio', app.mercado ? 'ofertas' : 'anúncios') : 'sem ciclo concluído'),
        temCompat ? [el('dt', {}, 'Itens compatíveis'), el('dd', {}, Number.isFinite(compat) ? quantidade(compat, 'item compatível', 'itens compatíveis') : 'não medido neste ciclo')] : null,
        el('dt', {}, 'Próxima leitura'), el('dd', {}, app.proximoEm ? quandoLeitura(app.proximoEm) : 'horário não informado'),
        el('dt', {}, 'Fila do celular'), el('dd', {}, filaFonte)),
      app.leitura ? el('p', { class: 'suave casa-app-leitura', role: 'status' }, [app.leitura.frase, app.leitura.detalhes.join(' · ')].filter(Boolean).join(' ')) : null,
      motivo && (bloqueio || !app.leitura) ? el('p', { class: 'suave erro', role: 'status' }, motivo) : null,
      app.encartes ? el('p', { class: 'suave casa-app-encartes' }, app.encartes) : null,
      app.ultimoSucesso && app.status !== 'atualizado' ? el('p', { class: 'suave' }, 'Último resultado anterior preservado: ' + quandoLeitura(app.ultimoSucesso)) : null,
      el('div', { class: 'botoes' }, botao('Atualizar', { acao: 'appsAtualizar', alvo: app.id }, { rotuloLongo: 'Atualizar ' + (app.nome || app.origem || app.id), extra: { disabled: app.lendo || app.naFila || null } })));
  };
  const grade = (lista) => el('div', { class: 'casa-apps-grade', role: 'list' }, lista.map(dadosApp));
  const horarios = d.horarios || {};
  const ultimo = d.ultima, ciclo = d.ciclo || null; // d.ciclo = contagens.ciclo, calculado no backend
  return secao('apps-lojas', 'Atualização de preços e ofertas',
    el('div', { class: 'casa-apps-resumo' },
      d.leitor?.texto ? el('p', { class: d.leitor.fora ? 'suave erro' : 'suave', role: 'status' }, d.leitor.texto) : null,
      el('p', { class: 'suave', role: 'status' }, 'Mercados: ' + (ultimaMercado ? 'lidos ' + quandoLeitura(ultimaMercado) : 'ainda sem leitura') + ' · Lojas: ' + (ultimaLoja ? 'lidas ' + quandoLeitura(ultimaLoja) : 'ainda sem leitura')),
      folhasDoWiipo(d.folha),
      lendoTxt || fila.total ? el('p', { class: 'suave', role: 'status' }, filaTxt) : null,
      el('div', { class: 'botoes casa-apps-acoes' },
        botao('Atualizar tudo', { acao: 'appsAtualizar', alvo: 'tudo' }, { classe: 'on', rotuloLongo: 'Atualizar todas as fontes de preços uma por vez', extra: { disabled: !!(fila.total || fila.lendo || lendoTxt || grupoOcupado(apps)) || null } }),
        botao('Atualizar mercados', { acao: 'appsAtualizar', alvo: 'mercados' }, { rotuloLongo: 'Atualizar somente as ofertas dos mercados', extra: { disabled: grupoOcupado(mercados) || null } }),
        botao('Atualizar lojas', { acao: 'appsAtualizar', alvo: 'lojas' }, { rotuloLongo: 'Atualizar somente os preços das lojas online', extra: { disabled: grupoOcupado(lojas) || null } }))),
    dobra('casa-apps-detalhe', 'Detalhes das ' + apps.length + ' fontes',
      el('p', { class: 'suave', role: 'status' }, [quantidade(mercados.length, 'mercado', 'mercados'), quantidade(lojas.length, 'loja online', 'lojas online'),
        'mercados: ' + (ultimaMercado ? 'último sucesso ' + quandoLeitura(ultimaMercado) : 'sem leitura concluída'),
        'lojas: ' + (ultimaLoja ? 'último sucesso ' + quandoLeitura(ultimaLoja) : 'sem leitura concluída')].join(' · ')),
      lendoTxt || fila.total ? null : el('p', { class: 'suave' }, filaTxt),
      ultimo ? el('p', { class: 'suave', role: 'status' }, 'Último ciclo concluído' + (ultimo.em ? ' em ' + quandoLeitura(ultimo.em) : '') + ': ' + (ciclo && ciclo.procurados != null ? ciclo.comPreco + ' de ' + ciclo.procurados + ' produtos com preço' + (ciclo.atual ? '' : ' (ciclo anterior: não é a cobertura atual da lista)') : ultimo.texto)) : el('p', { class: 'suave' }, 'Nenhum ciclo concluído ainda.'),
      temCompat ? null : el('p', { class: 'suave' }, 'Itens compatíveis: ainda não medidos neste ciclo; o resumo não repete “não informado” por fonte.'),
      el('p', { class: 'suave' }, 'Uma leitura por vez no celular; cada fonte guarda o último sucesso mesmo quando a tentativa seguinte falha. O horário é de Brasília.'),
      (horarios.mercados || horarios.lojas) ? el('p', { class: 'suave' }, 'Horários configurados: mercados ' + (horarios.mercados || []).join(', ') + ' · lojas ' + (horarios.lojas || []).join(', ') + '.') : null,
      el('div', { class: 'botoes' }, atalho('robo/preferencias', 'Ajustar horários dos avisos', 'bt')),
      el('h3', { class: 'casa-titulo' }, 'Mercados'), grade(mercados),
      el('h3', { class: 'casa-titulo' }, 'Lojas online'), grade(lojas)));
}
const STATUS_APP = {
  atualizado: ['Atualizado', 'bom'], na_fila: ['Na fila', 'info'], lendo: ['Lendo agora', 'info'],
  falhou: ['Falhou', 'atencao'], bloqueado: ['Celular bloqueado', 'atencao'], parcial: ['Lido em parte', 'atencao'], sem_ofertas: ['Sem ofertas', 'neutro'],
  tentou: ['Tentou, sem sucesso', 'atencao'], nunca_lido: ['Nunca lido', 'neutro'],
};
const TIPO_CICLO = { mercado: 'Ofertas do mercado', consulta_item: 'Consulta de item', refresh_lote: 'Atualização em lote', promocoes: 'Promoções' };
function formularioHorariosApps(horarios) {
  if (!horarios) return null;
  return el('div', {},
    el('h3', { class: 'casa-titulo' }, 'Horários de leitura dos apps'),
    ['mercados', 'lojas'].map((grupo) => {
      const id = 'horarios-apps-' + grupo;
      const entrada = campoCasa(id, { type: 'text', placeholder: 'Ex.: 7, 12, 18' });
      entrada.value = rascunhos.get(id) ?? (horarios[grupo] || []).join(', ');
      const nome = grupo === 'mercados' ? 'Mercados' : 'Lojas';
      return formularioCasa(id, 'Salvar horários de ' + nome.toLowerCase(), () => ({
        acao: 'appsHorarios', grupo, horarios: entrada.value,
      }), [nome + ' (horário de Brasília)', entrada]);
    }));
}
/** Base de comparação (kg, L, unidade) de um preço unitário; null sem medida confiável. */
function baseDaMedida(valor, rotulo) {
  if (!(valor > 0)) return null;
  const r = String(rotulo || '').toLowerCase();
  if (/^(kg|quilo)/.test(r)) return 'kg';
  if (/^(l$|l\b|litro)/.test(r)) return 'L';
  if (/^(un|und|unidade)/.test(r)) return 'un';
  return null;
}
/** Identidade das palavras do anúncio (sem medida genérica): marca/variante diferente não é o mesmo anúncio. */
function tokensIdentidadeAnuncio(texto) {
  return String(texto || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|lt|litros?|un|unidades?|rolos?|pacotes?|pct|kit|doses?)\b/g, ' ')
    .replace(/\b(?:de|da|do|das|dos|com|sem|para|e|ou|tipo|sabor|pacote|unidade|clube)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).sort().join(' ');
}
function mesmaIdentidadeAnuncios(a, b) {
  const ta = tokensIdentidadeAnuncio(a), tb = tokensIdentidadeAnuncio(b);
  return !!ta && ta === tb;
}
/** Compara oferta local e cotação online só com identidade compatível e diz o grau: mesma embalagem, mesma base ou conferir. */
function comparacaoOnlineDaOferta(o, p) {
  if (!p || p.preco == null || p.precoUsavel === false || ['incompativel', 'legado', 'conflito'].includes(p.estadoCotacao)) return null;
  if (p.identidadeConfirmada === false || (Array.isArray(p.conflitos) && p.conflitos.length)) return null;
  // O estado vem do servidor (contrato único): a oferta local e a cotação online são comparadas pelo que cada uma
  // é em relação ao MESMO item. Sem esses campos (payload antigo) vale a leitura por palavras do título.
  const detalhe = (o.itensDetalhe || []).find((x) => x.nome === p.nome);
  const doServidor = !!(detalhe && detalhe.estado && p.contrato);
  const serve = (e) => e === 'exato' || e === 'mesma_base';
  if (doServidor ? !(serve(detalhe.estado) && serve(p.contrato)) : !mesmaIdentidadeAnuncios(o.produto, p.titulo || p.produto || '')) return { mesmaMedida: false, tipo: 'conferir' };
  if (p.estadoCotacao === 'anterior') return { mesmaMedida: false, tipo: 'anterior' };
  const local = baseDaMedida(o.unitario, o.un);
  const online = baseDaMedida(p.unitario?.valor, p.unitario?.rotulo || p.unitario?.base);
  if (!local || !online || local !== online) return { mesmaMedida: false, tipo: 'conferir' };
  if (doServidor) {
    if (detalhe.estado === 'exato' && p.contrato === 'exato') return { mesmaMedida: true, tipo: 'mesma_embalagem', base: local };
    return { mesmaMedida: false, mesmaBase: true, tipo: 'mesma_base_embalagem_diferente', base: local,
      comparavel: o.unitario && p.unitario ? { local: o.unitario, online: p.unitario.valor, rotulo: p.unitario.rotulo || local } : null };
  }
  const lm = o.medida || {}, pm = p.medida || {};
  const qtdIgual = lm.base && pm.base && lm.base === pm.base && Math.abs(Number(lm.qtd) - Number(pm.qtd)) <= Math.max(Number(lm.qtd), Number(pm.qtd)) * 0.15;
  const embalagemIgual = (Number(lm.pacote) || 1) === (Number(pm.pacote) || 1) && !!lm.kit === !!pm.kit;
  if (qtdIgual && embalagemIgual) return { mesmaMedida: true, tipo: 'mesma_embalagem', base: local };
  return { mesmaMedida: false, mesmaBase: true, tipo: 'mesma_base_embalagem_diferente', base: local,
    comparavel: o.unitario && p.unitario ? { local: o.unitario, online: p.unitario.valor, rotulo: p.unitario.rotulo || local } : null };
}
/** `modo` 'onde' (f08, tela Onde comprar): oferta compacta com detalhes expansíveis e a lista completa atrás do botão "Ver todas as ofertas". */
function ofertasDaCasa(local, avisos, listaPrecos = [], apps = null, contagens = null, modo = '', apelido = '') {
  const { ofertas = [], fontes = [] } = local;
  const data = (ms) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(ms);
  // Contagem por ITEM em falta (contagens.ofertas, do backend): confirmada e candidata são exclusivas; o selo da aba usa o mesmo número.
  const co = contagens ? contagens.ofertas : null;
  const mercadosDeReposicao = [...new Set(ofertas.filter((o) => (o.itens || []).length).map((o) => nomeLoja(o.loja)))];
  const resumoReposicao = co && co.itensEmFalta ? el('div', { class: 'casa-ofertas-reposicao' },
    el('strong', {}, co.comConfirmada + ' de ' + co.itensEmFalta + ' itens em falta têm oferta local confirmada' + (co.comCandidata ? ' · ' + co.comCandidata + ' com candidata para conferir' : '')),
    el('p', { class: 'suave' }, (co.comConfirmada
      ? 'Onde encontrar: ' + mercadosDeReposicao.join(', ') + '. As ofertas de reposição confirmadas aparecem primeiro; alternativas a conferir e demais promoções ficam separadas.'
      : co.comCandidata ? 'Há ' + co.comCandidata + ' candidata(s) para conferir, mas nenhuma reposição confirmada agora.'
      : 'Nenhum mercado tem oferta compatível para os itens em falta agora.') + ' Anúncios lidos: ' + co.totalOfertas + '.')) : (contagens ? null : el('p', { class: 'suave' }, 'Itens em falta com oferta: — (sem contagem nesta leitura).'));
  // O mesmo cartão serve à seção por item e à lista completa: atributos e corpo são montados aqui, uma vez por oferta.
  const atributosDaOferta = (o) => ({ class: 'cartao casa-oferta', 'data-na-lista': o.itens?.length ? '1' : null, 'data-promocao': o.promocao ? '1' : null, 'data-grau': (o.itensDetalhe || []).map((x) => x.grau).join(' ') || null });
  const corpoDaOferta = (o) => {
    const comps = (o.itens || []).map((nome) => {
      const p = (listaPrecos || []).find((x) => chaveProduto(x.nome) === chaveProduto(nome));
      const cmp = comparacaoOnlineDaOferta(o, p);
      return p && cmp ? { ...p, cmp } : null;
    }).filter(Boolean);
    const mesmoProduto = comps.filter((p) => p.cmp.mesmaMedida);
    const mesmaBase = comps.filter((p) => p.cmp.mesmaBase);
    const anteriores = comps.filter((p) => p.cmp.tipo === 'anterior');
    const conferir = comps.filter((p) => p.cmp.tipo === 'conferir');
    const linksContexto = [...new Set([...(o.itens || []), ...(o.alternativasConferir || []).map((x) => x.nome)])].slice(0, 3).map((nome) => el('a', { href: '#casa/precos', class: 'bt', onclick: (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      rascunhos.set('precos-busca', nome); rascunhos.delete('precos-filtro'); rascunhos.set('precos-pagina', '1');
    } }, 'Ver preços de ' + nome));
    const ref = o.precoReferencia && !(Number(o.medida?.qtd) === 1000 && o.medida?.base && !o.medida?.kit) ? o.precoReferencia : '';
    // UX57: um bloco de preço só. Preço principal (+ referência por unidade, quando houver); pacote sem repetir o preço;
    // total só quando o frete é conhecido e soma algo; frete desconhecido nunca é grátis.
    const unitarioIgual = Number.isFinite(o.unitario) && Math.abs(o.unitario - o.preco) < 0.005;
    const linhaDePreco = ['Pacote: ' + tamanhoDoPacote(o),
      !ref ? (o.unitario ? 'Preço unitário: ' + (unitarioIgual ? 'igual ao do pacote' : reais(o.unitario) + ' por ' + o.un) : 'Preço unitário não informado') : null,
      Number.isFinite(o.frete) && o.frete > 0 ? 'Total: ' + reais(o.preco + o.frete) + ' (com frete)' : null,
      'Frete: ' + (o.frete === 0 ? 'grátis' : Number.isFinite(o.frete) ? reais(o.frete) : 'não informado')].filter(Boolean).join(' · ');
    // "Cálculo:" só quando acrescenta algo além do bloco acima: promoção condicional, kit ou condição da loja
    const c = o.calculo;
    const calculoAcrescenta = !!o.calculoTexto && !!c && (c.condicional || c.kit || (c.condicao && c.condicao.tipo !== 'no_app'));
    return [
      el('p', { class: 'suave' }, nomeLoja(o.loja) + ' · ' + o.origem),
      el('h3', { class: 'nome', title: o.produto }, maiuscula(o.produto)),
      el('div', { class: 'preco-topo' }, el('strong', { class: 'preco-principal' }, reais(o.preco)),
        ref ? el('span', { class: 'preco-referencia' }, ref) : null),
      el('p', { class: 'suave' }, linhaDePreco),
      // preço do pacote, unitário e custo calculados no servidor (ranking.js); frete desconhecido nunca é grátis
      calculoAcrescenta ? el('p', { class: 'suave casa-calculo' }, 'Cálculo: ' + o.calculoTexto) : null,
      ...datasDaOferta(o, data),
      o.usual ? el('p', { class: 'suave' }, 'Preço usual dos mercados: ' + reais(o.usual)) : null,
      ((o.itensDetalhe || []).some((x) => x.grau === 'conferir')) ? el('p', { class: 'suave' },
        'Alternativa a conferir: ' + (o.itensDetalhe || []).filter((x) => x.grau === 'conferir').map((x) => x.nome + (x.motivo ? ' (' + x.motivo + ')' : '')).join(' · ')) : null,
      ((o.itensDetalhe || []).some((x) => x.grau === 'mesma_base')) ? el('p', { class: 'suave' },
        'Mesma base de medida, embalagem diferente: ' + (o.itensDetalhe || []).filter((x) => x.grau === 'mesma_base').map((x) => x.nome).join(' · ') + ' · compare desembolso e preço por ' + ((o.itensDetalhe || []).find((x) => x.grau === 'mesma_base')?.unidade || 'unidade')) : null,
      mesmoProduto.length ? el('p', { class: 'suave' }, 'Online — mesmo produto e embalagem: ' + mesmoProduto.map((p) => maiuscula(p.nome) + ' ' + reais(p.preco) + (p.precoReferencia ? ' (' + p.precoReferencia + ')' : '') + (p.lojaNome ? ' · ' + p.lojaNome : '') + (p.quando ? ' · ' + quandoLeitura(p.quando) : '')).join(' · ')) : null,
      mesmaBase.length ? el('p', { class: 'suave' }, 'Mesma base, embalagem diferente (não é a mesma embalagem; compare total e por unidade): ' + mesmaBase.map((p) => maiuscula(p.nome) + ' ' + reais(p.preco) + (p.unitario ? ' · ' + reais(p.unitario.valor) + '/' + p.unitario.rotulo : '') + (p.frete === 0 ? ' · frete grátis' : Number.isFinite(p.frete) ? ' · frete ' + reais(p.frete) : ' · frete não informado')).join(' · ')) : null,
      anteriores.length ? el('p', { class: 'suave' }, 'Cotação online anterior (referência, não é preço atual nem economia): ' + anteriores.map((p) => maiuscula(p.nome) + ' ' + reais(p.preco)).join(' · ')) : null,
      conferir.length ? el('p', { class: 'suave' }, 'Há cotação online — confira: ' + conferir.map((p) => maiuscula(p.nome) + ' ' + reais(p.preco) + (p.titulo ? ' · ' + p.titulo : '') + (p.estadoCotacao === 'anterior' ? ' · preço anterior' : '')).join(' · ')) : null,
      o.itens?.length ? etiqueta('Na lista de compras', 'bom') : null,
      o.promocao ? etiqueta('Promoção', 'bom') : null,
      linksContexto.length ? el('div', { class: 'botoes' }, linksContexto) : null];
  };
  const linhas = ofertas.map((o) => ({
    termo: [o.produto, o.loja, ...(o.itens || []), ...(o.alternativasConferir || []).map((x) => x.nome)].join(' '), tipo: nomeLoja(o.loja),
    lista: o.itens?.length ? 1 : 0, candidata: !!o.alternativasConferir?.length, promocao: o.promocao ? 1 : 0,
    no: () => el('article', atributosDaOferta(o), corpoDaOferta(o)),
  }));
  // UX57: orientação à compra. Um bloco por item em falta (backend: local.porItem), antes da lista completa.
  const blocoPorItem = modo === 'onde' ? ofertasEmLinhas(local.porItem, ofertas, corpoDaOferta) : secaoPorItem(local.porItem, ofertas, (o) => el('article', atributosDaOferta(o), corpoDaOferta(o)));
  const lojas = [...new Set([...ofertas.map((o) => nomeLoja(o.loja)), ...(apps?.apps || []).filter((a) => a.mercado).map((a) => nomeLoja(a.id))])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const semOfertaNaGrade = lojas.filter((loja) => !ofertas.some((o) => nomeLoja(o.loja) === loja));
  const extras = [{ chave: 'necessidade', rotulo: 'Filtrar por necessidade', opcoes: [['', 'Todas as ofertas'], ['lista', 'Reposição confirmada'], ['candidatas', 'Alternativas a conferir'], ['promocao', 'Promoções']],
    combina: (l, v) => (v === 'lista' ? !!l.lista : v === 'candidatas' ? !!l.candidata : v === 'promocao' ? !!l.promocao : true) }];
  if (modo !== 'onde' && !rascunhos.has('ofertas-necessidade') && ofertas.some((o) => o.itens?.length)) rascunhos.set('ofertas-necessidade', 'lista');
  if (modo === 'onde') {
    // "Ver todas as ofertas": a contagem é a do payload (contagens.ofertas.totalOfertas); a lista só é montada quando o botão é tocado.
    const total = co ? co.totalOfertas : ofertas.length;
    const todas = el('div', { class: 'casa-ofertas-todas', id: 'casa-ofertas-todas', hidden: true });
    const montar = () => todas.replaceChildren(...[filtravel('ofertas', 'Buscar produto ou loja', [['', 'Todas as lojas'], ...lojas.map((loja) => [loja, nomeLoja(loja)])],
      linhas.map((l, i) => ({ ...l, no: () => linhaDaOferta(ofertas[i], corpoDaOferta(ofertas[i])) })),
      'casa-tudo-linhas', 'Nenhuma oferta local disponível. Atualize os mercados para ler os apps.', 'Nenhuma oferta corresponde à busca.', 'Filtrar por loja', extras)].flat(Infinity).filter(Boolean));
    const botaoTodas = el('button', { type: 'button', class: 'bt casa-ver-todas', 'data-foco': 'ofertas-ver-todas', 'aria-expanded': 'false', 'aria-controls': 'casa-ofertas-todas' }, 'Ver todas as ofertas (' + total + ')');
    let mostrando = false;
    const alternar = (abrir) => {
      mostrando = abrir;
      if (abrir && !todas.children.length) montar();
      todas.hidden = !abrir;
      botaoTodas.setAttribute('aria-expanded', String(abrir));
      botaoTodas.textContent = abrir ? 'Esconder todas as ofertas' : 'Ver todas as ofertas (' + total + ')';
      rascunhos.set('ofertas-todas', abrir ? '1' : '');
    };
    botaoTodas.addEventListener('click', () => alternar(!mostrando));
    // chegou por "Ver onde comprar" de um item (#casa/ofertas com a busca preenchida): mostra as ofertas desse item
    if (rascunhos.get('ofertas-todas') === '1' || (apelido === 'ofertas' && rascunhos.get('ofertas-busca'))) alternar(true);
    return secao('ofertas', 'Ofertas para o que falta',
      el('p', { class: 'suave' }, !co ? 'Sem a contagem de ofertas nesta leitura.' : (co.comConfirmada + ' de ' + co.itensEmFalta + ' itens com oferta certa') + (co.comCandidata ? ' · ' + co.comCandidata + ' para conferir' : '')),
      blocoPorItem || el('p', { class: 'suave' }, 'Nenhum item em falta com oferta agora.'),
      semOfertaNaGrade.length ? el('p', { class: 'suave' }, 'Sem oferta lida: ' + semOfertaNaGrade.map((l) => nomeLoja(l)).join(', ') + '. Isso não quer dizer que a loja está sem estoque.') : null,
      el('div', { class: 'botoes' }, botaoTodas), todas,
      apps?.apps?.length ? avisos : dobra('casa-fontes-ofertas', 'Fontes e avisos',
        fontes.length ? el('ul', { class: 'casa-fontes' }, fontes.map((f) => el('li', {}, nomeLoja(f.loja), f.ultima ? ' · ' + data(f.ultima) : ''))) : null, avisos));
  }
  return secao('ofertas', 'Ofertas locais',
    el('p', { class: 'suave' }, 'Ofertas dos mercados nos apps. As que servem para itens em falta aparecem primeiro; o preço comparável, a origem e a validade ficam em cada cartão.'),
    resumoReposicao,
    blocoPorItem,
    semOfertaNaGrade.length ? el('p', { class: 'suave' }, 'Sem oferta válida disponível na grade: ' + semOfertaNaGrade.map((l) => nomeLoja(l)).join(', ') + '. Confira o último sucesso e a tentativa em Detalhes das fontes; leitura sem oferta não significa loja sem estoque.') : null,
    el('h3', { class: 'casa-ofertas-todas' }, 'Todas as ofertas'),
    filtravel('ofertas', 'Buscar produto ou loja', [['', 'Todas as lojas'], ...lojas.map((loja) => [loja, nomeLoja(loja)])], linhas,
      'grade-precos', 'Nenhuma oferta local disponível. Atualize os mercados para ler os apps.', 'Nenhuma oferta corresponde à busca.', 'Filtrar por loja', extras),
    apps?.apps?.length ? avisos : dobra('casa-fontes-ofertas', 'Fontes e avisos',
      fontes.length ? el('ul', { class: 'casa-fontes' }, fontes.map((f) => el('li', {}, nomeLoja(f.loja), f.ultima ? ' · ' + data(f.ultima) : ''))) : null, avisos));
}
/** UX57: tamanho do pacote anunciado (do cálculo do servidor), sem repetir o preço. */
function tamanhoDoPacote(o) {
  const c = o.calculo;
  if (!c || !c.tamanho) return 'tamanho não informado';
  const n = (v) => String(v).replace('.', ',');
  if (c.base === 'g') return c.tamanho >= 1000 ? n(c.tamanho / 1000) + ' kg' : n(c.tamanho) + ' g';
  if (c.base === 'ml') return c.tamanho >= 1000 ? n(c.tamanho / 1000) + ' L' : n(c.tamanho) + ' ml';
  return n(c.tamanho) + ' un' + (c.kit ? ' (kit)' : '');
}
/** UX57: a data em que a oferta foi lida (o `quando`) fica separada da validade anunciada pela loja. */
function datasDaOferta(o, data) {
  return [
    el('p', { class: 'suave' }, 'Lida em ' + data(o.quando)),
    el('p', { class: 'suave' }, o.validade
      ? 'Validade anunciada: até ' + diaMes(o.validade) + '/' + o.validade.slice(0, 4) + ', inclusive · Validade informada na origem'
      : 'Validade não anunciada (fica 48 h). Observada na origem por 48 h — não é validade anunciada.')];
}
/** UX57: "Para os itens em falta" — melhor equivalente confirmado e alternativas a conferir (dobrável, separadas) por item. */
function secaoPorItem(porItem, ofertas, cartao) {
  if (!Array.isArray(porItem) || !porItem.length) return null;
  const rotulo = { acabou: ['Acabou', 'atencao'], acabando: ['Acabando', 'info'], pouco: ['Pouco', 'info'] };
  const semOferta = g => g.semOferta && g.melhor == null && !g.totalAlternativas && !g.alternativas?.length;
  const sem = porItem.filter(semOferta);
  return el('div', { class: 'casa-ofertas-por-item' },
    el('h3', { class: 'casa-ofertas-faltam' }, 'Para os itens em falta'),
    porItem.filter(g => !semOferta(g)).map((g) => {
      const [txt, tom] = rotulo[g.estado] || [g.estado || 'Em falta', 'neutro'];
      const alt = (g.alternativas || []).map((i) => ofertas[i]).filter(Boolean), total = Number.isFinite(g.totalAlternativas) ? g.totalAlternativas : alt.length, melhor = g.melhor != null ? ofertas[g.melhor] : null;
      return el('div', { class: 'cartao casa-oferta-grupo casa-oferta-compacta', 'data-estado': g.estado || null },
        el('div', { class: 'cabeca-preco' }, el('h4', { class: 'nome' }, maiuscula(g.nome)), etiqueta(txt, tom)),
        melhor ? el('div', {}, el('p', { class: 'suave' }, 'Melhor equivalente'), cartao(melhor))
          : el('p', { class: 'suave' }, 'Sem equivalente confirmado; veja as alternativas a conferir.'),
        total ? dobra('casa-oferta-alt-' + chaveProduto(g.nome).replace(/\s+/g, '-'), 'Alternativas a conferir (' + total + ')',
          el('div', { class: 'grade-precos' }, alt.map((o) => cartao(o))),
          total > alt.length ? el('p', { class: 'suave' }, 'Mostrando as ' + alt.length + ' primeiras de ' + total + '; as demais estão em Todas as ofertas, filtro Alternativas a conferir.') : null) : null);
    }),
    // recolhido, uma linha por item (protótipo): a lista inteira não vira um parágrafo
    sem.length ? Object.assign(dobra('casa-sem-oferta', 'Sem oferta local (' + sem.length + ')',
      sem.map((g) => linhaItem({ nome: maiuscula(g.nome), apoio: 'Sem oferta nos mercados lidos' }))), { className: 'casa-sem-oferta' }) : null);
}
function cartaoPrecoDaLista(i) {
  const tom = ['incompativel', 'anterior', 'falha'].includes(i.estadoCotacao) ? 'atencao'
    : ({ bom: 'bom', normal: 'info', caro: 'atencao' }[i.tom] || (i.preco != null ? 'info' : 'neutro'));
  const selo = i.estadoCotacao === 'incompativel' ? 'Produto incompatível'
    : i.estadoCotacao === 'a_confirmar' ? 'Tamanho a confirmar'
    : i.estadoCotacao === 'kit' || i.kit === true ? 'Kit a conferir'
    : i.estadoCotacao === 'anterior' ? (i.tom && i.tom !== 'juntando' && /^Preço anterior/.test(String(i.situacao || '')) ? i.situacao : 'Preço anterior')
    : i.preco != null ? (i.tom && i.tom !== 'juntando' ? i.situacao : (i.situacao || 'Preço encontrado')) : i.situacao;
  const chave = 'preco-lista-' + chaveProduto(i.nome).replace(/\s+/g, '-');
  const link = i.link ? linkExterno(i.link, ['anuncio', 'produto'].includes(i.linkTipo) ? 'Ver anúncio' : 'Ver busca na loja', 'bt' + (i.preco != null ? ' on' : '')) : null;
  const frete = i.frete === 0 ? 'frete grátis' : Number.isFinite(i.frete) ? 'frete ' + reais(i.frete) + ' informado à parte' : 'frete não informado';
  const outras = (i.alternativas || []).filter((a) => a.loja !== i.loja && i.preco != null);
  const cabeca = el('div', { class: 'cabeca-preco' }, etiqueta(selo, tom), el('h3', { class: 'nome' }, maiuscula(i.nome)), i.acompanhamento ? etiqueta('Acompanhamento adicional', 'neutro') : etiqueta('Da lista de compras', 'info'));
  const tituloDiferente = i.titulo && chaveProduto(i.titulo) !== chaveProduto(i.nome) ? i.titulo : null;
  const leitura = el('div', { class: 'leitura-preco' },
    i.preco != null ? el('div', { class: 'preco-topo' }, el('strong', { class: 'preco-principal' }, reais(i.preco)),
      i.precoReferencia ? el('span', { class: 'preco-referencia' }, i.precoReferencia) : null) : null,
    i.preco == null ? el('p', { class: 'suave' }, i.situacao) : null,
    i.calculoTexto ? el('p', { class: 'suave casa-calculo' }, 'Para a necessidade: ' + i.calculoTexto) : null,
    el('p', { class: 'suave' }, ['Pacote: ' + (i.titulo || i.nome), i.unitario ? 'Preço unitário: ' + reais(i.unitario.valor) + ' por ' + i.unitario.rotulo : null,
      i.preco != null && Number.isFinite(i.frete) && i.frete >= 0 ? 'Total: ' + reais(i.preco + i.frete) + ' (produto + frete informado)' : null, 'Frete: ' + frete].filter(Boolean).join(' · ')),
    (nomeLoja(i.loja) !== 'Loja não identificada' || tituloDiferente || i.legado) ? el('p', { class: 'suave' }, [i.loja ? nomeLoja(i.loja) : null, tituloDiferente, i.loja ? frete : null, i.legado ? 'leitura antiga (histórico externo, não atualizado pelos apps)' : null].filter(Boolean).join(' · ')) : null,
    i.preco != null ? el('p', { class: 'suave' }, [i.estadoCotacao === 'anterior' ? (/^Preço anterior/.test(String(i.situacao || '')) ? i.situacao : 'Preço anterior — ' + (i.situacao || '')) : '', 'Leitura ' + (i.quando ? quandoLeitura(i.quando) : 'sem horário'), i.dado === 'lido' ? 'preço publicado' : i.estadoCotacao === 'anterior' ? 'não é preço atual' : ''].filter(Boolean).join(' · ')) : null,
    i.erro && !String(i.situacao || '').includes(i.erro) ? el('p', { class: 'suave erro' }, i.erro) : null,
    outras.length ? el('p', { class: 'suave' }, quantidade(outras.length, 'outra loja com leitura', 'outras lojas com leitura') + ' — compare abaixo por preço, medida, frete e data') : null);
  const relacao = (a) => {
    if (i.estadoCotacao !== 'compativel' || i.kit || a.kit || a.estadoAlternativa !== 'ok' || !a.em || !i.quando || !i.unitario || !a.unitario) return 'Sem comparação confirmada';
    if (Math.abs(a.em - i.quando) > 24 * 3600000 || !(a.contrato ? (a.contrato === 'exato' || a.contrato === 'mesma_base') : mesmaIdentidadeAnuncios(i.titulo, a.produto))) return 'Variante, origem ou data a conferir';
    const base = baseDaMedida(i.unitario.valor, i.unitario.rotulo);
    if (base && base === baseDaMedida(a.unitario.valor, a.unitario.rotulo)) {
      const dif = a.unitario.valor - i.unitario.valor;
      return (dif === 0 ? 'mesmo preço por ' : dif < 0 ? 'menor preço por ' : 'maior preço por ') + a.unitario.rotulo + ' (sem frete)';
    }
    return '';
  };
  const rotuloDoLink = (a) => a.tipoLink === 'produto' ? 'Abrir anúncio' : 'Ver busca na loja';
  const alt = outras.length ? dobra(chave + '-alt', 'Outras lojas (' + outras.length + ')',
    el('div', { class: 'casa-outras-lojas' }, outras.map((a) => el('div', { class: 'casa-outra-loja' },
      el('div', { class: 'linha' }, el('strong', {}, nomeLoja(a.loja, a.lojaNome)), el('span', { class: 'valor' }, reais(a.preco))),
      el('p', { class: 'suave' }, [a.produto, a.unitario ? reais(a.unitario.valor) + ' por ' + a.unitario.rotulo : 'medida não comprovada',
        a.frete === 0 ? 'frete grátis' : Number.isFinite(a.frete) ? 'frete ' + reais(a.frete) + ' (à parte)' : 'frete não informado',
        a.em ? 'lido em ' + quandoLeitura(a.em) : 'horário não informado', a.motivo || '', relacao(a)].filter(Boolean).join(' · ')),
      a.link ? linkExterno(a.link, rotuloDoLink(a), 'bt') : el('p', { class: 'suave' }, 'link do anúncio indisponível'))))) : null;
  const verEstoque = el('a', { href: '#casa/estoque', class: 'bt', onclick: (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    rascunhos.set('estoque-busca', i.nome); rascunhos.delete('estoque-filtro'); rascunhos.set('estoque-pagina', '1');
  } }, 'Voltar ao item');
  const acoes = el('div', { class: 'botoes' }, link,
    i.link && !i.legado ? botao('Guardar link', { acao: 'linkColar', link: i.link, produto: i.nome }, { rotuloLongo: 'Guardar o link de ' + i.nome }) : null,
    botao(i.preco != null ? 'Buscar de novo' : 'Buscar preço', { acao: 'procurarNome', nome: i.nome }, { rotuloLongo: 'Buscar preço de ' + i.nome,
      aoDar: () => { rascunhos.set('precos-busca', i.nome); rascunhos.delete('precos-filtro'); } }), verEstoque, alt);
  const histOk = (i.historico || []).filter((h) => h.compativel !== false && Number.isFinite(h.preco));
  const historico = histOk.length > 1 ? dobra(chave, 'Histórico de referências (' + histOk.length + ')', el('ul', { class: 'casa-fontes' },
    histOk.map((h) => el('li', {}, [diaMes(h.dia) + (h.horarioConhecido !== false && h.em ? ' ' + new Date(h.em).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : ' · horário não informado'),
      h.origem || h.lojaNome || (h.loja ? nomeLoja(h.loja) : 'origem não informada'), h.texto || reais(h.preco), h.titulo].filter(Boolean).join(' · '))))) : null;
  // Embalagem a confirmar: a ação (tamanhos e quantidade) fica só no cartão do item em Lista e estoque; aqui só a referência.
  const pacote = i.embalagemAConfirmar ? el('div', { class: 'casa-embalagem-confirmar' },
    el('p', { class: 'suave' }, 'Tamanho do pacote a confirmar · Definir na Lista e estoque: sem ele não comparo este item com os anúncios.'),
    el('a', { href: '#casa/estoque', class: 'bt', onclick: (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      rascunhos.set('estoque-busca', i.nome); rascunhos.delete('estoque-filtro'); rascunhos.set('estoque-pagina', '1');
    } }, 'Definir na Lista e estoque')) : null;
  return el('article', { class: 'cartao cartao-preco casa-preco-lista' }, cabeca, leitura, pacote, el('div', { class: 'rodape-preco' }, acoes, historico));
}
/** Itens da lista de compras com o preço da Amazon/apps, o veredito e o histórico (precos-estoque.js). */
function precosDaListaDeCompras(itens, { acompanhamento = false, emLinhas = false } = {}) {
  // O balde vem do backend (contagem-casa.js: i.balde), o mesmo que entra na soma da cobertura; aqui só vira o filtro.
  const TIPO_DO_BALDE = { confirmado: 'oferta', anterior: 'conferir', kit: 'conferir', a_confirmar: 'conferir', legado: 'conferir', incompativel: 'sem', sem_resultado: 'sem', falha: 'falhou', pendente: 'busca', outro: 'busca' };
  return itens.map((i) => {
    const tipo = TIPO_DO_BALDE[i.balde] || 'busca';
    return { termo: [i.nome, i.titulo, i.loja].filter(Boolean).join(' '), tipo, origem: acompanhamento ? 'acompanhamento' : 'lista', no: emLinhas ? linhaDoPreco(i, () => cartaoPrecoDaLista(i)) : cartaoPrecoDaLista(acompanhamento ? { ...i, acompanhamento: true } : i) };
  });
}
const horaSP = (em) => (em ? new Date(em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

/** T-0245/R14 — central de controle do assistente: estado real, IA, memória, notificações e
 *  acompanhamentos. Só metadados e ações reais; conteúdo de conversa nunca aparece. */
function assistenteDaCasa(a) {
  const s = a || {}, ia = s.ia || {}, cfgA = s.config || {};
  const seg = (ms) => (ms == null ? '—' : ms < 1000 ? 'menos de 1 s' : (Math.round(ms / 100) / 10).toLocaleString('pt-BR') + ' s');
  const usd = (v) => 'US$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const janela = String(cfgA.janelaProativa || '8-22').split('-');
  const janelaTexto = janela[0] === '0' && janela[1] === '24' ? 'a qualquer hora' : 'só entre ' + janela[0] + 'h e ' + janela[1] + 'h';
  const vezes = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
  return secao('assistente', 'Assistente', null,
    el('p', { class: 'suave' }, 'Como o assistente do WhatsApp está agora. Também dá para ajustar por mensagem: "aviso silêncio", "aviso limite", "acompanha X".'),
    el('ul', { class: 'casa-fontes' },
      el('li', {}, 'Respostas no WhatsApp (número de avisos): ' + (s.whatsapp ? 'ligadas' : 'desligadas')),
      el('li', {}, 'Conversa guardada: ' + (s.conversa && s.conversa.turnos ? vezes(s.conversa.turnos, 'mensagem recente', 'mensagens recentes') + (s.conversa.longo ? ' e ' + vezes(s.conversa.longo, 'resumo', 'resumos') + ' antigos' : '') : 'vazia')),
      el('li', {}, 'Uso de IA hoje: ' + vezes(ia.chamadasHoje || 0, 'pedido', 'pedidos') + (ia.custoDoDia == null ? '' : ' · custo ' + usd(ia.custoDoDia)) + (ia.tetoCustoDia ? ' de ' + usd(ia.tetoCustoDia) + ' por dia' + (ia.custoDoDia >= ia.tetoCustoDia ? ' (teto atingido: usando só o modelo econômico)' : '') : '')),
      el('li', {}, 'Tempo de resposta da IA: ' + (ia.latencia ? 'metade em até ' + seg(ia.latencia.p50) + ', quase todas em até ' + seg(ia.latencia.p95) : 'sem dados ainda')),
      ...Object.entries(ia.modelos || {}).map(([nome, m]) => el('li', {}, 'Modelo ' + nome + ': ' + vezes(m.ok, 'resposta', 'respostas') + (m.erro ? ', ' + vezes(m.erro, 'falha', 'falhas') : '') + (m.fallback ? ', ' + vezes(m.fallback, 'vez', 'vezes') + ' no lugar de outro que falhou' : '')
        + (m.latencia ? ' · tempo típico ' + seg(m.latencia.p50) : '') + (m.foraAte ? ' · em pausa até ' + new Date(m.foraAte).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '')))),
    el('div', { class: 'acao-secao' }, botao(s.whatsapp ? 'Desligar avisos' : 'Ligar avisos', { acao: s.whatsapp ? 'avisosDesligar' : 'avisosLigar' }), botao('Limpar conversa do balcão', { acao: 'limparConversaBalcao' })),
    el('h3', { class: 'casa-titulo' }, 'Configurações'),
    el('ul', { class: 'casa-fontes' },
      el('li', {}, 'Modelo econômico: ' + (cfgA.modeloEconomico || 'padrão') + ' · modelo avançado: ' + (cfgA.modeloAvancado || 'padrão')),
      el('li', {}, 'Limite de IA por conversa: ' + (cfgA.orcamentoIaPorCanal ? cfgA.orcamentoIaPorCanal + ' pedidos por dia' : 'sem limite') + ' · alertas por dia: ' + (cfgA.maxProativosDia || 3)),
      el('li', {}, 'Alertas automáticos: ' + janelaTexto + ' · memória: ' + (cfgA.memoriaTtlDias || 7) + ' dias (recente) / ' + (cfgA.memoriaTtlLongoDias || 30) + ' dias (longo prazo)')),
    el('div', { class: 'acao-secao' },
      botao('IA: sem limite', { acao: 'assistenteConfig', campo: 'orcamentoIaPorCanal', valor: '0' }), botao('IA: até 20 por dia', { acao: 'assistenteConfig', campo: 'orcamentoIaPorCanal', valor: '20' }),
      botao('Alertas: 3/dia', { acao: 'assistenteConfig', campo: 'maxProativosDia', valor: '3' }), botao('Alertas: 10/dia', { acao: 'assistenteConfig', campo: 'maxProativosDia', valor: '10' }),
      botao('Alertas só das 8h às 22h', { acao: 'assistenteConfig', campo: 'janelaProativa', valor: '8-22' }), botao('Alertas a qualquer hora', { acao: 'assistenteConfig', campo: 'janelaProativa', valor: '0-24' }),
      botao('Modelo econômico haiku', { acao: 'assistenteConfig', campo: 'modeloEconomico', valor: 'haiku' }), botao('Modelo econômico sonnet', { acao: 'assistenteConfig', campo: 'modeloEconomico', valor: 'sonnet' }),
      botao('Custo: sem teto', { acao: 'assistenteConfig', campo: 'tetoCustoDiaUsd', valor: '0' }), botao('Custo: US$ 2/dia', { acao: 'assistenteConfig', campo: 'tetoCustoDiaUsd', valor: '2' }), botao('Custo: US$ 5/dia', { acao: 'assistenteConfig', campo: 'tetoCustoDiaUsd', valor: '5' })),
    el('h3', { class: 'casa-titulo' }, 'Acompanhamentos', el('span', { class: 'suave' }, (s.acompanhamentos || []).length)),
    (s.acompanhamentos || []).length
      ? el('div', { class: 'lista' }, s.acompanhamentos.map((x) => el('article', { class: 'item' }, el('strong', {}, x.assunto),
        // R32: o mesmo estado que o balcão diz (pendente/sem fonte/ativo…), última leitura e próximo ciclo
        el('p', { class: 'suave' }, ({ pendente: 'ainda não ativo', sem_fonte: 'sem fonte', indisponivel: 'fonte fora do ar' }[x.estado] || x.estado) + (x.motivo ? ' (' + x.motivo + ')' : '')
          + (x.ultimaVerificacao ? ' · última leitura ' + horaSP(x.ultimaVerificacao.em) : '') + (x.proximaEm ? ' · próxima ' + horaSP(x.proximaEm) : '') + (x.novidade ? ' · ' + x.novidade : '')),
        el('div', { class: 'acao-secao' }, x.estado === 'pausado' ? botao('Retomar', { acao: 'acompanhamentoRetomar', id: x.id }) : botao('Pausar', { acao: 'acompanhamentoPausar', id: x.id }),
          botao('Encerrar', { acao: 'acompanhamentoEncerrar', id: x.id })))))
      : el('p', { class: 'suave' }, 'Nenhum assunto em acompanhamento. Por mensagem: "acompanha X".'),
    formularioHorariosApps(s.horariosApps),
    el('h3', { class: 'casa-titulo' }, 'Saúde das fontes'),
    Object.keys(s.saudeFontes || {}).length
      ? el('ul', { class: 'casa-fontes' }, Object.entries(s.saudeFontes).map(([n, f]) => el('li', {}, (['ok', 'vazio'].includes(f.estado) ? '🟢 ' : '🔴 ') + n + ': ' + f.estado.replace('_', ' ')
        + (f.ms != null ? ' · ' + f.ms + ' ms' : '') + ' · ' + horaSP(f.em) + (f.motivo ? ' · ' + f.motivo : '') + (f.falhasSeguidas > 1 ? ' · ' + f.falhasSeguidas + ' falhas seguidas' : ''))))
      : el('p', { class: 'suave' }, 'Nenhuma consulta feita ainda.'),
    el('h3', { class: 'casa-titulo' }, 'Consultas recentes', el('span', { class: 'suave' }, (s.consultas || []).length)),
    (s.consultas || []).length
      ? el('ul', { class: 'casa-fontes' }, s.consultas.map((c) => el('li', {}, horaSP(c.em) + ' · ' + (c.fontes || []).join(', ') + (c.periodo ? ' · ' + c.periodo : '') + ' · via ' + c.via + ' · ' + c.ms + ' ms'
        + (Object.values(c.estados || {}).some((e) => !['ok', 'vazio'].includes(e)) ? ' · ⚠️ ' + Object.entries(c.estados).filter(([, e]) => !['ok', 'vazio'].includes(e)).map(([n, e]) => n + ' ' + e).join(', ') : ''))))
      : el('p', { class: 'suave' }, 'Sem consultas registradas.'),
    // R35: cada pedido do WhatsApp por ID — estado explícito, entrega, tempos e motivo (sem conteúdo)
    el('h3', { class: 'casa-titulo' }, 'Pedidos do WhatsApp', el('span', { class: 'suave' }, (s.pedidos || []).length)),
    (s.pedidos || []).length
      ? el('ul', { class: 'casa-fontes' }, s.pedidos.map((p) => el('li', {}, ({ concluido: '🟢 ', recebido: '⏳ ', planejado: '⏳ ', processando: '⏳ ', falhou: '🔴 ', interrompido: '🟠 ', cancelado: '⚪ ' }[p.estado] || '• ') + p.id + ' · ' + horaSP(p.criadoEm) + ' · ' + p.estado + ' · entrega ' + p.entrega.replace('_', ' ')
        + (p.primeiraRespostaMs != null ? ' · 1ª resposta ' + Math.round(p.primeiraRespostaMs / 100) / 10 + ' s' : '') + (p.totalMs != null ? ' · total ' + Math.round(p.totalMs / 100) / 10 + ' s' : '')
        + (p.motivo ? ' · ' + p.motivo : '') + (p.etapas && p.etapas.length ? ' · etapas: ' + p.etapas.map((e) => e.etapa).filter((e, i, a) => a.indexOf(e) === i).join(' → ') : ''))))
      : el('p', { class: 'suave' }, 'Nenhum pedido recente.'),
    // f11-1: a versão no ar mora em Robô › Estado
    el('h3', { class: 'casa-titulo' }, 'Notificações'),
    el('p', { class: 'suave' }, (s.tipos || []).map((t) => (t.ligado ? '🔔 ' : '🔕 ') + t.chave).join(' · ') || 'sem tipos'),
    el('div', { class: 'acao-secao' }, botao('Desligar todos os avisos', { acao: 'avisosDesligar' }), botao('Ligar todos os avisos', { acao: 'avisosLigar' })));
}

/** `modo` 'linhas' (Casa › Lista): uma linha por preço, com o cartão completo na janela, e a conta da cobertura recolhida. */
function precosDaCasa(estoque, precos, avisos, daLista = [], contagens = null, modo = '') {
  const emLinhas = modo === 'linhas';
  const nome = campoCasa('novo-produto', { placeholder: 'Ex.: café torrado 500 g', required: true, maxlength: 60 });
  const marca = campoCasa('novo-produto-marca', { placeholder: 'Ex.: Melitta (opcional)', maxlength: 40 });
  const qtd = campoCasa('novo-produto-qtd', { placeholder: 'Ex.: 500 (opcional)', inputmode: 'decimal', maxlength: 12 });
  const un = campo('novo-produto-un', 'select', { 'aria-label': 'Unidade do pacote' });
  un.append(...[['g', 'Grama'], ['kg', 'Quilo'], ['ml', 'Mililitro'], ['l', 'Litro'], ['un', 'Unidade']].map(([k, r]) => el('option', { value: k }, r)));
  const alvo = campoCasa('novo-produto-alvo', { placeholder: 'Ex.: 24,90', inputmode: 'decimal', maxlength: 12 });
  const destino = campo('novo-produto-destino', 'select', { 'aria-label': 'Onde guardar o produto' });
  destino.append(el('option', { value: 'acompanhar' }, 'Só acompanhar o preço (não altera Lista e estoque)'),
    el('option', { value: 'estoque-acabou' }, 'Criar na Lista e estoque — acabou'),
    el('option', { value: 'estoque-acabando' }, 'Criar na Lista e estoque — acabando'),
    el('option', { value: 'estoque-tem' }, 'Criar na Lista e estoque — em estoque (só se você já tem)'));
  destino.value = rascunhos.get('novo-produto-destino') || 'acompanhar';
  // Criar em Preços não marca disponibilidade por padrão: só acompanha, ou cria na lista com situação escolhida.
  const novo = formularioCasa('novo-produto', 'Acompanhar e buscar', () => nome.value.trim() && {
    acao: 'acompanharProduto', nome: nome.value.trim(), marca: marca.value.trim(), ...(qtd.value.trim() ? { qtd: qtd.value.trim(), un: un.value } : {}),
    alvo: alvo.value.trim(), destino: destino.value,
  }, ['Produto, marca e tamanho', nome], ['Marca (opcional)', marca], ['Tamanho do pacote (opcional)', qtd], ['Unidade do pacote', un],
  ['Preço máximo do pacote (opcional)', alvo], ['Onde guardar', destino]);
  const filtros = [['', 'Todas as situações'], ['oferta', 'Com preço confirmado'], ['conferir', 'Conferir'], ['sem', 'Sem resultado adequado'], ['busca', 'Na fila ou buscando'], ['falhou', 'Falha na busca']];
  // item juntado ("Molho de tomates, sabão de lava-loça.") some quando a lista já tem as partes separadas
  const semAc = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const primeiras = new Set(estoque.map((e) => semAc(e.nome).split(' ')[0]));
  const juntadoResolvido = (p) => { const partes = String(p.nome || '').split(/\s*[,;]\s*|\s+e\s+/).map(semAc).filter(Boolean); return partes.length > 1 && partes.every((pt) => primeiras.has(pt.split(' ')[0])); };
  const itens = [...precos].filter((p) => !estoque.some((e) => chaveProduto(e.nome) === chaveProduto(p.nome)) && !juntadoResolvido(p)).sort((a, b) => estadoPreco(a).ordem - estadoPreco(b).ordem).map((p) => ({
    termo: [p.nome, p.marca, p.resultado?.loja].filter(Boolean).join(' '), tipo: estadoPreco(p).filtro, origem: 'acompanhamento',
    no: emLinhas ? casaLinha({ nome: maiuscula(p.nome), apoio: 'fora da lista · ' + estadoPreco(p).selo.toLowerCase(), acao: casaSeta(), aoAbrir: () => casaJanela({ titulo: maiuscula(p.nome), corpo: el('div', { class: 'casa-janela-corpo' }, cartaoPreco(p)) }) }) : cartaoPreco(p),
  }));
  const linhasLista = precosDaListaDeCompras(daLista, { emLinhas }).map((l) => ({ ...l, origem: 'lista' }));
  // Cobertura: todos os números vêm de contagens.precos (backend). Cada item está em um só balde e a soma fecha com o total.
  const cp = contagens ? contagens.precos : null;
  const totalLista = cp ? cp.total : (daLista.length ? '—' : 0);
  const compativeis = cp ? cp.confirmados : '—', anteriores = cp ? cp.anteriores : 0, legados = cp ? cp.legados : 0, incompativeis = cp ? cp.incompativeis : 0;
  const falhas = cp ? cp.falhas : 0, semResultado = cp ? cp.semResultado : 0, pendentes = cp ? cp.pendentes : 0, kits = cp ? cp.kits : 0;
  const aConfirmar = cp ? cp.aConfirmar : 0, outrosEstados = cp ? cp.outros : 0, somaLista = cp ? cp.soma : '—';
  const atualizaveis = precos.some((p) => p.origem !== 'link' && !['fila', 'buscando'].includes(p.tipo));
  const linhas = [...linhasLista, ...itens];
  const vazioOriginal = linhas.length ? 'Nenhum produto corresponde a esses filtros.' : 'Adicione um produto para iniciar uma busca.';
  const cobertura = totalLista
    ? 'Cobertura: ' + compativeis + ' de ' + totalLista + ' itens da lista com preço compatível'
      + (anteriores ? ' · ' + anteriores + ' com preço anterior (conferir)' : '')
      + (legados ? ' · ' + legados + ' de leitura antiga fora dos apps' : '')
      + (incompativeis ? ' · ' + incompativeis + ' com anúncio incompatível' : '')
      + (falhas ? ' · ' + falhas + ' com falha na busca' : '')
      + (semResultado ? ' · ' + semResultado + ' sem resultado adequado' : '')
      + (pendentes ? ' · ' + pendentes + ' na fila ou sem pesquisa' : '')
      + (outrosEstados ? ' · ' + outrosEstados + ' em outro estado' : '')
      + (aConfirmar ? ' · ' + aConfirmar + ' com tamanho do pacote a confirmar' : '')
      + (kits ? ' · ' + kits + ' kit(s) a conferir fora da conta exata' : '')
      + ' · soma: ' + somaLista + ' itens distintos'
    : (precos.length ? quantidade(precos.length, 'acompanhamento', 'acompanhamentos') + ' · preço por item e por loja quando disponível' : '');
  if (emLinhas) return secao('precos', 'Preços online',
    totalLista ? el('p', { class: 'suave' }, compativeis + ' de ' + totalLista + ' itens da lista com preço confirmado') : null,
    linhas.length ? filtravel('precos', 'Buscar produto, marca ou loja', filtros, linhas, 'casa-tudo-linhas', vazioOriginal, 'Nenhum produto corresponde a esses filtros.', 'Filtrar por situação',
      [{ chave: 'origem', rotulo: 'Filtrar por origem', opcoes: [['', 'Lista e acompanhamentos'], ['lista', 'Da lista de compras'], ['acompanhamento', 'Acompanhamentos adicionais']], combina: (l, v) => l.origem === v }]) : null,
    dobra('adicionar-preco', 'Acompanhar outro produto', novo),
    cobertura ? dobra('casa-precos-conta', 'Como esta conta foi feita', el('p', { class: 'suave' }, cobertura)) : null);
  return secao('precos', 'Preços online', avisos,
    el('div', { class: 'casa-precos-acoes' }, precos.length || daLista.length ? el('div', { class: 'acao-secao' }, dobra('adicionar-preco', 'Acompanhar produto', novo)) : novo),
    totalLista ? el('h3', { class: 'casa-titulo' }, 'Preços da lista de compras', el('span', { class: 'suave' }, compativeis + ' de ' + totalLista + ' confirmados')) : null,
    cobertura ? el('p', { class: 'suave', role: 'status' }, cobertura) : null,
    el('p', { class: 'suave' }, 'Preço por loja, data da leitura, histórico e link quando disponível. Preço anterior não é preço novo conferido.'),
    // A lista única de estoque fica em Lista e estoque; aqui ficam os preços e os acompanhamentos.
    (linhas.length ? filtravel('precos', 'Buscar produto, marca ou loja', filtros, linhas, 'grade-precos', vazioOriginal, 'Nenhum produto corresponde a esses filtros.', 'Filtrar por situação',
      [{ chave: 'origem', rotulo: 'Filtrar por origem', opcoes: [['', 'Lista e acompanhamentos'], ['lista', 'Da lista de compras'], ['acompanhamento', 'Acompanhamentos adicionais']], combina: (l, v) => l.origem === v }])
      : el('p', { class: 'suave' }, 'Adicione um produto para iniciar uma busca.')),
    totalLista && itens.length ? el('p', { class: 'suave' }, 'A grade reúne itens da lista e acompanhamentos adicionais; cada cartão diz a origem e o filtro de origem separa os dois.') : null);
}
function estadoPreco(p) {
  if (p.origem === 'link' || p.origemLeitura === 'historico_externo' || p.legado === true) return { filtro: 'conferir', selo: 'Histórico externo (não atualizado pelos apps)', tom: 'neutro', ordem: 9 };
  if (p.tipo === 'alvo') return { filtro: 'oferta', selo: p.resultado?.conferido ? 'Preço-alvo atingido' : 'No alvo, a conferir', tom: p.resultado?.conferido ? 'bom' : 'info', ordem: 0 };
  if (p.tipo === 'barato') return { filtro: 'oferta', selo: p.origem === 'link' ? 'Preço-alvo atingido' : 'Abaixo do preço pago', tom: 'bom', ordem: 1 };
  if (p.tipo === 'acima') return { filtro: 'sem', selo: 'Acima do preço-alvo', tom: 'neutro', ordem: 8 };
  if (p.tipo === 'achou') return { filtro: 'oferta', selo: 'Preço encontrado', tom: 'info', ordem: 2 };
  if (p.tipo === 'conferir') return { filtro: 'conferir', selo: 'Conferir preço e embalagem', tom: 'atencao', ordem: 3 };
  if (p.tipo === 'falhou') return { filtro: 'falhou', selo: 'Falha na busca', tom: 'atencao', ordem: 4 };
  if (p.tipo === 'buscando') return { filtro: 'busca', selo: 'Buscando', tom: 'info', ordem: 5 };
  if (p.tipo === 'fila') return { filtro: 'busca', selo: 'Na fila', tom: 'neutro', ordem: 6 };
  if (p.tipo === 'nunca') return { filtro: 'busca', selo: 'Ainda sem busca', tom: 'neutro', ordem: 7 };
  return { filtro: 'sem', selo: p.alvo || p.origem === 'link' ? 'Aguardando o preço-alvo' : 'Sem oferta melhor', tom: 'neutro', ordem: 8 };
}

function editarProdutoForm(p, chave) {
  const inicial = (id, controle, valor) => {
    if (!rascunhos.has(id)) controle.value = valor;
    return controle;
  };
  const iNome = chave + '-nome', iMarca = chave + '-marca', iQtd = chave + '-qtd', iUn = chave + '-un';
  const nome = inicial(iNome, campoCasa(iNome, { required: true, maxlength: 60 }), p.nome);
  const marca = inicial(iMarca, campoCasa(iMarca, { maxlength: 40 }), p.marca || '');
  const qtd = inicial(iQtd, campoCasa(iQtd, { required: true, inputmode: 'decimal', maxlength: 12, placeholder: 'Ex.: 1' }), p.qtd != null && p.qtd !== '' ? String(p.qtd).replace('.', ',') : '');
  const unidade = campo(iUn, 'select');
  unidade.append(...[['un', 'Unidade'], ['g', 'Grama'], ['kg', 'Quilo'], ['ml', 'Mililitro'], ['l', 'Litro']].map(([k, r]) => el('option', { value: k }, r)));
  inicial(iUn, unidade, String(p.un || 'un').toLowerCase());
  return formularioCasa(chave, 'Salvar produto', () => nome.reportValidity() && qtd.reportValidity() ?
    { acao: 'editarProduto', ...(p.id ? { id: p.id } : {}), nomeAtual: p.nomeAtual || p.nome, nome: nome.value.trim(), marca: marca.value.trim(), qtd: qtd.value.trim(), un: unidade.value } : null,
    ['Nome do produto', nome], ['Marca (opcional)', marca], ['Quantidade do pacote', qtd], ['Unidade', unidade]);
}

/** Mesmo critério do servidor (dividirProduto em painel-casa.js): nome que junta dois produtos ganha aviso e botão para separar. */
function partesDoProduto(nome) {
  const partes = String(nome || '').replace(/[.;,\s]+$/, '').split(/\s*[,;]\s*|\s+\+\s+/).map((x) => x.trim()).filter(Boolean);
  const produto = (x) => x.split(/\s+/).length >= 2 && /\p{L}{4,}/u.test(x) && !/^(tipo|sabor|marca|com|sem|cor|tamanho|pacote|caixa|refil|fardo|kit)\b/i.test(x);
  return partes.length >= 2 && partes.every(produto) ? partes : [];
}
function avisoJunta(p) {
  const partes = partesDoProduto(p.nome);
  if (!partes.length) return null;
  return el('div', { class: 'aviso' }, el('p', {}, 'Este nome junta ' + partes.length + ' produtos (' + partes.join('; ') + '), e a busca mistura os preços deles.'),
    botao('Separar em ' + partes.length + ' produtos', { acao: 'separarProduto', id: p.id }, { classe: 'on', pergunta: 'Separar "' + p.nome + '" em ' + partes.length + ' produtos, cada um com a sua busca de preço?', rotuloLongo: 'Separar ' + p.nome }));
}
function cartaoPreco(p) {
  const s = estadoPreco(p), produto = p.origem !== 'link' && p.origemLeitura !== 'historico_externo' && p.legado !== true, chave = 'preco-' + p.origem + '-' + p.id;
  const preco = p.resultado, ocupado = ['fila', 'buscando'].includes(p.tipo), legado = p.origem === 'link' || p.origemLeitura === 'historico_externo' || p.legado === true;
  const linkEhBusca = (u) => /\/s\?|lista\.mercadolivre|\/search\b|[?&](?:k|keyword|q)=/i.test(String(u || ''));
  const escolha = !legado && p.link && (!produto || s.filtro === 'oferta') ? linkExterno(p.link, linkEhBusca(p.link) ? 'Ver busca na loja' : 'Abrir anúncio', s.filtro === 'oferta' ? 'bt on' : 'bt') : null;
  const conferir = !legado && produto && !escolha && p.link ? linkExterno(p.link, linkEhBusca(p.link) ? 'Ver busca na loja' : 'Conferir anúncio', 'bt') : null;
  const linkHistorico = legado && p.link ? linkExterno(p.link, 'Ver link histórico', 'leve') : null;
  const alvo = campoCasa(chave + '-alvo', { inputmode: 'decimal', placeholder: 'Sem preço-alvo', maxlength: 12 });
  if (!rascunhos.has(chave + '-alvo') && p.alvo != null) alvo.value = String(p.alvo).replace('.', ',');
  const alvoForm = produto ? formularioCasa(chave + '-alvo', 'Salvar preço-alvo', () => ({ acao: 'precoAlvo', id: p.id, alvo: alvo.value.trim() }),
    ['Preço máximo do pacote', alvo]) : null;
  const acaoFicha = produto ? (p.pareceMesmo
    ? botao('Juntar', { acao: 'juntarProduto', id: p.id, destino: p.pareceMesmo }, { pergunta: 'Juntar ' + p.nome + ' ao item ' + p.pareceMesmo + '? Confira a diferença de ficha (marca, tamanho/pacote) antes de confirmar.' })
    : botao('Pôr no estoque', { acao: 'estoqueNovo', nome: p.nome, estado: 'tem' }, { rotuloLongo: 'Pôr ' + p.nome + ' no estoque' })) : null;
  const guardar = produto && p.link ? botao('Guardar link', { acao: 'linkColar', link: p.link, produto: p.nome }, { rotuloLongo: 'Guardar o link de ' + p.nome }) : null;
  return el('article', { class: 'cartao cartao-preco' },
    el('div', { class: 'cabeca-preco' }, etiqueta(s.selo, s.tom), el('h3', { class: 'nome' }, maiuscula(p.nome))), produto ? avisoJunta(p) : null,
    el('div', { class: 'leitura-preco' },
      preco ? el('p', { class: 'preco-medida' }, el('strong', {}, reais(preco.valor)), preco.unidade ? el('span', { class: 'suave' }, 'por ' + (preco.unidade === 'un' ? 'unidade' : preco.unidade)) : null) : null,
      preco ? el('p', { class: 'suave' }, nomeLoja(preco.loja) + (preco.similar ? ' · Similar' : '') + ' · ' + (p.tipo === 'falhou' || ocupado ? 'Resultado anterior' : preco.conferido ? 'Preço conferido' : p.verificando ? 'Conferindo anúncio' : 'Preço publicado')) : null,
      preco?.total && preco.total !== preco.valor ? el('p', { class: 'suave' }, 'Total do anúncio ' + reais(preco.total)) : null,
      legado ? el('p', { class: 'suave' }, 'Origem: histórico externo de site fora dos seis apps; não é preço atual, comparação nem cobertura da lista.') : null,
      p.pago ? el('p', { class: 'preco-referencia' }, p.pago) : null,
      p.alvo ? el('p', { class: 'preco-referencia' }, 'Seu preço-alvo ' + reais(p.alvo)) : null,
      !preco || ['buscando', 'fila', 'falhou', 'conferir'].includes(p.tipo) ? el('p', { class: 'suave' }, p.texto) : null),
    el('div', { class: 'rodape-preco' }, el('div', { class: 'botoes' }, escolha, linkHistorico, guardar, acaoFicha,
      legado ? null : botao(ocupado ? s.selo + '…' : produto ? 'Buscar de novo' : 'Conferir agora', { acao: produto ? 'procurar' : 'conferirVigia', id: p.id }, { extra: { disabled: ocupado }, rotuloLongo: 'Buscar preço de ' + p.nome })),
    produto ? dobra(chave + '-editar', 'Editar produto', editarProdutoForm({ ...p, nomeAtual: p.nome }, chave + '-editar')) : null,
    dobra(chave, legado ? 'Detalhes do histórico externo' : 'Detalhes da busca', legado ? el('p', { class: 'suave' }, 'Preço guardado de uma leitura antiga de site; os apps das lojas não atualizam esta fonte. Novo histórico não é buscado aqui.') : (preco && !['buscando', 'fila', 'falhou', 'conferir'].includes(p.tipo) ? el('p', { class: 'suave' }, p.texto) : null),
      p.historicoPrecos?.length ? dobra(chave + '-historico', 'Preços conferidos',
        lista(p.historicoPrecos.map((h) => el('div', { class: 'item' },
          el('div', { class: 'linha' }, el('strong', {}, h.titulo || p.nome), el('span', {}, reais(h.centavos / 100))),
          el('p', { class: 'suave' }, [h.dia.split('-').reverse().join('/'), nomeLoja(h.loja), reais(h.unitario) + ' por ' + h.unidade,
            h.similar ? 'Similar' : ''].filter(Boolean).join(' · ')))))) : null,
      p.alternativas?.length ? el('ul', { class: 'casa-fontes' }, p.alternativas.map((a) => el('li', {}, nomeLoja(a.loja) + ' · ' + reais(a.valor) + ' por ' + a.unidade + (a.similar ? ' · Similar' : ''), ' ', a.link ? linkExterno(a.link, 'Anúncio') : null))) : null,
      p.outrasEmbalagens?.length ? el('div', {}, el('p', { class: 'suave' }, 'Embalagem de outro tamanho, fora da comparação com o seu pacote de ' + String(p.qtd).replace('.', ',') + ' ' + p.un + ':'),
        el('ul', { class: 'casa-fontes' }, p.outrasEmbalagens.map((a) => el('li', {}, nomeLoja(a.loja) + ' · ' + (a.quantidade ? String(a.quantidade).replace('.', ',') + ' ' + a.unidade + ' · ' : '') + reais(a.total || 0) + ' (' + reais(a.valor) + ' por ' + a.unidade + ')', ' ', a.link ? linkExterno(a.link, 'Anúncio') : null)))) : null,
      alvoForm, el('div', { class: 'botoes' }, conferir,
        produto ? botao(p.pausado ? 'Retomar busca' : 'Pausar busca', { acao: p.pausado ? 'retomarProduto' : 'pausarProduto', id: p.id },
          { classe: 'leve', rotuloLongo: (p.pausado ? 'Retomar a busca de preço de ' : 'Pausar a busca de preço de ') + p.nome }) : null,
        botao('Parar de acompanhar', { acao: produto ? 'pararProduto' : 'pararVigia', id: p.id },
        { classe: 'leve', pergunta: 'Parar de acompanhar ' + p.nome + '?', rotuloLongo: 'Parar de acompanhar ' + p.nome })))));
}

