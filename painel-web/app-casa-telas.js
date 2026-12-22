'use strict';
// ---------- Casa em 3 telas (f08 etapa 3): O que falta, Onde comprar, Compras ----------
// Estas funções só COMPÕEM as que já existem (itemDoEstoque, estoqueDaCasa, ofertasDaCasa, precosDaCasa, orcamentoDaCasa...):
// os números vêm do payload (contagens, porItem) e a tela não recalcula nada. Cada tela é uma página, com o principal aberto
// no topo e o resto em blocos recolhidos (dobra) que abrem com um toque.

/** Bloco recolhido da Casa. O título do bloco substitui o título da seção que ele guarda (escondido por CSS). */
function blocoCasa(chave, titulo, ...conteudo) {
  const bloco = dobra(chave, titulo, ...conteudo);
  bloco.classList.add('casa-bloco');
  return bloco;
}
/**
 * Abre o bloco uma única vez quando o hash antigo que o contém foi o que trouxe o dono até aqui (ex.: #casa/carrinho abre "Lista para comprar").
 * Depois disso o dono fecha e abre como quiser; sair do hash reinicia.
 */
function abrirBlocoPeloApelido(chave, apelidos, apelido) {
  const marca = 'casa-abriu-' + chave;
  if (apelidos.includes(apelido)) {
    if (!rascunhos.get(marca)) { rascunhos.set(marca, '1'); abertos.add(chave); }
  } else rascunhos.delete(marca);
}

/** Uma linha por item: nome, situação em texto e a ação principal. Fonte, quantidade, pacote e edição ficam no bloco "Detalhes". */
function linhaDoItemFalta(e, chave, opcoes) {
  const nome = maiuscula(e.nome);
  const falta = estoqueEmFalta(e);
  const ofertas = opcoes.ofertas || 0;
  const abrirPrecos = (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    rascunhos.set('precos-busca', e.nome); rascunhos.delete('precos-filtro'); rascunhos.set('precos-pagina', '1');
  };
  let principal;
  if (falta && ofertas) { principal = abrirOfertasDoItem(e.nome, ofertas); principal.textContent = 'Ver onde comprar'; principal.classList.add('on'); }
  else if (falta) principal = el('a', { href: '#casa/onde-comprar', class: 'bt on', onclick: abrirPrecos }, 'Ver preços');
  else principal = botao('Buscar preço online', { acao: 'procurarNome', nome: e.nome }, { rotuloLongo: 'Buscar preço de ' + nome, depois: '#casa/onde-comprar',
    aoDar: () => { rascunhos.set('precos-busca', e.nome); rascunhos.delete('precos-filtro'); rascunhos.set('precos-pagina', '1'); } });
  return el('article', { class: 'casa-linha-item', 'data-estado': e.estado || null },
    el('div', { class: 'casa-linha-topo' }, el('h3', { class: 'nome' }, nome), estadoDoEstoque(e)),
    el('div', { class: 'botoes casa-linha-acao' }, principal),
    dobra('casa-detalhe-' + chave, 'Detalhes', itemDoEstoque(e, chave, opcoes)));
}

/** "O que falta": a lista compacta (filtro padrão: para repor) e, recolhidos, validade, compras recorrentes e manutenção. */
function telaFalta(d, { estoque, precos, local, cc, apelido }) {
  const x = d.dia || {};
  const listaPrecos = x.precosDaLista || [];
  // #casa/lista abre filtrada para repor; #casa/estoque mostra tudo. Muda de filtro só quando muda o hash de entrada.
  const entrada = 'falta:' + (apelido === 'estoque' ? 'tudo' : 'repor');
  if (rascunhos.get('casa-pagina') !== entrada) {
    rascunhos.set('casa-pagina', entrada);
    rascunhos.set('estoque-filtro', apelido === 'estoque' ? '' : 'repor');
  }
  const opcoes = [['', 'Todas as situações'], ['repor', 'Para repor'], ['acabou', 'Em falta'], ['acabando', 'Acabando'], ['tem', 'Em estoque'], ['sem', 'Sem situação']];
  const linhas = [...estoque].sort(ordemDaCasa).map((e) => ({ termo: [e.nome, e.marca].filter(Boolean).join(' '),
    tipo: [e.estado === 'pouco' ? 'acabando' : e.estado || 'sem', estoqueEmFalta(e) ? 'repor' : ''],
    no: linhaDoItemFalta(e, 'estoque-' + e.nome, { precos, listaPrecos, jaComprei: estoqueEmFalta(e),
      ofertas: estoqueEmFalta(e) ? (local.ofertas || []).filter((o) => Array.isArray(o.itens) && o.itens.includes(e.nome)).length : 0 }) }));
  const faltam = cc ? cc.emFalta.acabou : null, acabando = cc ? cc.emFalta.acabando + cc.emFalta.pouco : null;
  const cartao = (filtro, titulo, n, detalhe) => el('button', { type: 'button', class: 'resumo-area', 'data-foco': 'estoque-cartao-' + (filtro || 'todos'),
    'aria-pressed': String((rascunhos.get('estoque-filtro') || '') === filtro),
    onclick: (ev) => {
      rascunhos.set('estoque-filtro', filtro); rascunhos.set('estoque-pagina', '1');
      const sel = document.querySelector('[data-foco="estoque-filtro"]');
      if (sel) { sel.value = filtro; sel.dispatchEvent(new Event('input')); }
      for (const b of ev.currentTarget.parentNode.querySelectorAll('button.resumo-area')) b.setAttribute('aria-pressed', String(b === ev.currentTarget));
    } },
    el('span', { class: 'suave' }, titulo), el('strong', { class: 'indicador-valor' }, n == null ? '—' : quantidade(n, 'item', 'itens')), el('span', { class: 'suave' }, detalhe));
  const novo = novaEntradaEstoque();
  const venc = x.vencimentosCasa || null;
  const alertas = venc ? venc.garantiasVencendo.length + venc.garantiasVencidas.length + venc.preventivasVencidas.length : 0;
  abrirBlocoPeloApelido('casa-bloco-lotes', ['lotes'], apelido);
  abrirBlocoPeloApelido('casa-bloco-recorrencia', ['recorrencia'], apelido);
  abrirBlocoPeloApelido('casa-bloco-manutencao', ['equipamentos'], apelido);
  return [
    secao('estoque', 'O que falta',
      el('p', { class: 'suave' }, 'Cada item em uma linha: a situação e o próximo passo. Toque em Detalhes para ver quantidade, embalagem, fonte do preço e editar.'),
      el('div', { class: 'resumo-areas resumo-reposicao' },
        cartao('acabou', 'Em falta', faltam, 'Comprar primeiro'),
        cartao('acabando', 'Acabando', acabando, 'Próxima compra'),
        cartao('', 'Tudo', cc ? cc.emFalta.universoTotal : null, 'Ver o estoque inteiro')),
      estoque.length ? el('div', { class: 'acao-secao' }, dobra('adicionar-estoque', 'Adicionar item', novo)) : novo,
      filtravel('estoque', 'Buscar no estoque', opcoes, linhas, 'casa-lista-falta', 'Os itens cadastrados aparecem aqui.', 'Nenhum item neste filtro.')),
    blocoCasa('casa-bloco-lotes', 'Lotes e validade', lotesDaCasa(d)),
    blocoCasa('casa-bloco-recorrencia', 'Compras recorrentes', recorrenciaDaCasa(d)),
    blocoCasa('casa-bloco-manutencao', 'Manutenção e garantias' + (alertas ? ' (' + alertas + ' ' + (alertas === 1 ? 'alerta' : 'alertas') + ')' : ''), equipamentosDaCasa(d)),
  ];
}

/** Oferta em duas linhas (nome e preço; loja, unitário e frete); o resto do cartão fica em "Detalhes da oferta". */
function cartaoCompactoDaOferta(o, detalhes, escopo) {
  const unitario = Number.isFinite(o.unitario) && o.unitario > 0 ? reais(o.unitario) + ' por ' + o.un : null;
  const frete = o.frete === 0 ? 'frete grátis' : Number.isFinite(o.frete) ? 'frete ' + reais(o.frete) : 'frete não informado';
  return el('article', { class: 'cartao casa-oferta casa-oferta-compacta', 'data-na-lista': o.itens?.length ? '1' : null, 'data-promocao': o.promocao ? '1' : null },
    el('div', { class: 'linha' }, el('h3', { class: 'nome', title: o.produto }, maiuscula(o.produto)), el('strong', { class: 'preco-principal' }, reais(o.preco))),
    el('p', { class: 'suave' }, [nomeLoja(o.loja), unitario, frete].filter(Boolean).join(' · ')),
    o.promocao ? etiqueta('Promoção', 'bom') : null,
    dobra('casa-oferta-detalhe-' + escopo + '-' + chaveProduto(o.produto).replace(/\s+/g, '-') + '-' + chaveProduto(nomeLoja(o.loja)).replace(/\s+/g, '-'), 'Detalhes da oferta', ...detalhes));
}

/** "Onde comprar": as ofertas dos itens em falta, por item, e, recolhidos, preços online, comparar lojas e atualização dos apps. */
function telaOndeComprar(d, { estoque, precos, local, cc, apelido }) {
  const x = d.dia || {};
  abrirBlocoPeloApelido('casa-bloco-precos', ['precos'], apelido);
  return [
    sugestoesDeNomes(x.sugestoesNomes),
    ofertasDaCasa(local, avisosDeCasa(d), x.precosDaLista || [], x.appsLojas, cc, 'onde', apelido),
    blocoCasa('casa-bloco-precos', 'Preços online dos itens da lista', precosDaCasa(estoque, precos, avisosDeCasa(d), x.precosDaLista || [], cc)),
    blocoCasa('casa-comparar-lojas', 'Comparar lojas nos apps', abaCarrinho('', 'comparar')),
    x.appsLojas ? blocoCasa('casa-bloco-apps', 'Atualizar preços e ofertas', quadroAppsLojas(x.appsLojas)) : null,
  ];
}

/** "Compras": entregas no topo; links dos apps, orçamento, economia, lista para comprar e histórico recolhidos. */
function telaCompras(d, { parte, id, apelido }) {
  const x = d.dia || {};
  // pedido (casa/carrinho/<id>) e encomenda (casa/encomendas/<n>) abertos são registros dentro de Compras
  if (id) return parte === 'encomendas' ? entregasDaCasa(d, id) : abaCarrinho(id);
  const links = x.linksCompra || [];
  const abertosLinks = links.filter((l) => l.situacao === 'aberto').length;
  abrirBlocoPeloApelido('casa-bloco-lista-comprar', ['carrinho'], apelido);
  abrirBlocoPeloApelido('casa-bloco-links', ['links'], apelido);
  abrirBlocoPeloApelido('casa-bloco-orcamento', ['orcamento', 'gestao'], apelido);
  abrirBlocoPeloApelido('casa-bloco-economia', ['economia'], apelido);
  return [
    entregasDaCasa(d),
    blocoCasa('casa-bloco-links', 'Links dos apps' + (abertosLinks ? ' (' + abertosLinks + ' em aberto)' : ''), linksParaComprar(links)),
    blocoCasa('casa-bloco-orcamento', 'Orçamento da casa', orcamentoDaCasa(d)),
    blocoCasa('casa-bloco-economia', 'Economia das compras', economiaDaCasa(d)),
    blocoCasa('casa-bloco-lista-comprar', 'Lista para comprar', abaCarrinho('', 'lista')),
    blocoCasa('casa-bloco-historico', 'Histórico de compras (notas fiscais)', comprasRegistradas(d.maisCompra || [])),
  ];
}

// ---------- f11-3: Casa pelo protótipo — Lista (por loja, por nome, tudo em casa), Pedidos e a janela do item ----------
// Funções expostas para o roteador da casca: desenharCasaLista(d, apelido) e desenharCasaPedidos(d, apelido, id, parte).
// Cada uma devolve a tela inteira (cabeçalho, sub-abas e conteúdo). Os números vêm do payload (contagens, totais, entregas); aqui só se agrupa e se mostra.
// Peças da casca (linhaItem, selo, abrirJanelaDetalhe) são usadas quando existem; antes do merge da f11-1 valem as reservas abaixo, com as mesmas classes.

/** Dados comuns das duas telas: estoque já com a ficha do servidor, preços, contagens e ofertas locais. */
function dadosDaCasa(d) {
  // f04/UX55: contagem, emFalta e a ação "Definir pacote e quantidade" vêm prontos do backend (x.estoqueInfo, por nome); só se juntam ao item aqui.
  const x = d.dia || {}, estoque = (x.estoque || []).map((e) => (x.estoqueInfo && x.estoqueInfo[e.nome] ? { ...e, ...x.estoqueInfo[e.nome] } : e));
  return { x, estoque, precos: x.precos || [], cc: contagensDe(x), local: x.ofertasLocais || { ofertas: [], fontes: [] } };
}

const casaSelo = (texto, tom = 'neutro') => (typeof selo === 'function' ? selo(texto, tom) : el('span', { class: 'selo selo-' + tom }, texto));
function casaLinha(o) {
  if (typeof linhaItem === 'function') return linhaItem(o);
  const texto = el('span', { class: 'item-linha-texto' }, el('span', { class: 'item-linha-nome' }, o.nome), o.apoio ? el('span', { class: 'item-linha-apoio' }, o.apoio) : null);
  const corpo = o.href ? atalho(o.href, texto, 'item-linha-abrir') : o.aoAbrir ? el('button', { type: 'button', class: 'item-linha-abrir', onclick: o.aoAbrir }, texto) : texto;
  return el('div', { class: 'item-linha' }, corpo, el('span', { class: 'item-linha-direita' }, o.selo || null, o.valor ? el('span', { class: 'item-linha-valor' }, o.valor) : null, o.acao || null));
}
/** Janela de detalhe: a da casca; sem ela, uma janela simples com a mesma estrutura. */
function casaJanela(opcoes) {
  if (typeof abrirJanelaDetalhe === 'function') return abrirJanelaDetalhe(opcoes);
  const { titulo, valor = '', apoio = '', corpo = null, acoes = [], aoFechar = null } = opcoes;
  const fundo = el('div', { class: 'janela-fundo' });
  const fechar = () => { fundo.remove(); if (aoFechar) aoFechar(); };
  fundo.append(el('div', { class: 'janela-detalhe', role: 'dialog', 'aria-modal': 'true' },
    el('div', { class: 'janela-cab' }, el('button', { type: 'button', class: 'janela-voltar btn-link', onclick: fechar }, '← Voltar')),
    el('h2', { class: 'janela-titulo' }, titulo), valor ? el('p', { class: 'janela-valor' }, valor) : null, apoio ? el('p', { class: 'janela-apoio suave' }, apoio) : null,
    corpo ? el('div', { class: 'janela-corpo' }, corpo) : null, acoes.length ? el('div', { class: 'janela-acoes' }, acoes) : null));
  document.body.append(fundo);
  return { fundo, fechar };
}

/** O gasto da casa no mês: o número único do servidor (totais.gastoCasa); sem ele, o "total conhecido" do orçamento que já existe. Sem nenhum dos dois: não mostra. */
function gastoDaCasaNoMes(d) {
  const t = d.totais;
  if (t && Number.isFinite(t.gastoCasa)) return { valor: t.gastoCasa, mes: String(t.mes?.rotulo || '').split(' ')[0] || null };
  const o = d.dia?.orcamento;
  if (!o || o.falhou || !o.total || !/^\d{4}-\d{2}$/.test(o.mes || '')) return null;
  return { valor: Math.round((Number(o.total.realizado || 0) + Number(o.total.comprometido || 0)) * 100) / 100, mes: nomeMes(o.mes) };
}
const textoGastoDaCasa = (g) => (g ? 'gasto da casa' + (g.mes ? ' em ' + g.mes : '') + ': ' + reais(g.valor) : null);

/** Pedidos que ainda não chegaram (nem foram cancelados ou reembolsados): a lista de "A caminho". */
const entregasAbertas = (d) => (d.dia?.entregas?.lista || []).filter((e) => !['entregue', 'cancelado', 'reembolsado'].includes(e.etapa));

/** Título, sub-abas (Lista e Pedidos, com contagem) e um espaço para o aviso: sempre três itens, como a casca espera. `acaoCabecalho`: botão à direita do título. */
function cabecalhoDaCasa(d, atual, acaoCabecalho = null) {
  const { cc } = dadosDaCasa(d);
  const faltam = cc ? cc.emFalta.total : null, caminho = entregasAbertas(d).length;
  const gasto = textoGastoDaCasa(gastoDaCasaNoMes(d));
  const resumo = (atual === 'pedidos'
    ? [quantidade(caminho, 'pedido a caminho', 'pedidos a caminho'), gasto]
    : [(faltam == null ? '—' : faltam) + (faltam === 1 ? ' item para repor' : ' itens para repor'),
      cc ? (cc.precos.confirmados + ' com preço') : null, gasto]).filter(Boolean).join(' · ');
  const cab = cabecalho('Casa', resumo); cab.classList.add('casa-cabecalho');
  cab.setAttribute('aria-description', 'O que falta repor e os pedidos a caminho.');
  const ids = typeof SUBABAS !== 'undefined' ? ['lista', 'pedidos'] : ['falta', 'compras'];
  const nav = subsecoes('casa', atual === 'pedidos' ? ids[1] : ids[0], [[ids[0], 'Lista', faltam || 0], [ids[1], 'Pedidos', caminho]]);
  nav.classList.add('casa-nav'); nav.setAttribute('aria-label', 'Telas da Casa');
  return [acaoCabecalho ? el('div', { class: 'casa-cabecalho-linha' }, cab, acaoCabecalho) : cab, nav, null];
}
const casaSemDados = () => [vazio('Os dados domésticos não estão disponíveis nesta leitura. Não interprete isso como estoque vazio ou ausência de contas.'),
  el('div', { class: 'botoes' }, el('button', { type: 'button', class: 'bt on', onclick: () => carregar() }, 'Tentar novamente'))];

// ----- Lista -----
let casaReabrindo = false;
/** O preço confirmado do item (o mesmo que o servidor conta em "com preço"), ou null. */
function precoConfirmadoDoItem(e, listaPrecos) {
  const p = listaPrecos.find((i) => chaveProduto(i.nome) === chaveProduto(e.nome));
  return p && p.preco != null && (p.balde ? p.balde === 'confirmado' : p.estadoCotacao === 'compativel') ? p : null;
}
const apoioDoPreco = (p) => [p.precoReferencia || (p.unitario ? reais(p.unitario.valor) + ' o ' + p.unitario.rotulo : ''), p.quando ? 'preço lido ' + quandoLeitura(p.quando) : ''].filter(Boolean).join(' · ');
const botaoComprei = (e, classe = 'btn-secundario', aoDar = null) => botao('Comprei', { acao: 'estoque', nome: e.nome, estado: 'tem' }, { classe, rotuloLongo: 'Já comprei ' + maiuscula(e.nome), aoDar });

/** Janela do item: preço e loja em cima; quantidade, embalagem, situação, edição e remoção no corpo; "Comprei" como ação principal. Reabre sozinha depois que a tela é refeita. */
function abrirItemDaCasa(e, ctx) {
  const chave = 'casa-item-aberto', p = precoConfirmadoDoItem(e, ctx.listaPrecos), falta = estoqueEmFalta(e);
  let janela = null;
  const fecharDepois = () => { rascunhos.delete(chave); if (janela && janela.fechar) janela.fechar(); };
  const corpo = itemDoEstoque(e, 'casa-janela-' + e.nome, { precos: ctx.precos, listaPrecos: ctx.listaPrecos, jaComprei: falta,
    ofertas: falta ? (ctx.local.ofertas || []).filter((o) => Array.isArray(o.itens) && o.itens.includes(e.nome)).length : 0 });
  const verNaLoja = p && p.link ? linkExterno(p.link, 'Ver na loja', 'btn-secundario') : null;
  rascunhos.set(chave, e.nome);
  casaReabrindo = true; // abrir fecha a janela anterior: isso não pode apagar o marcador
  try {
    janela = casaJanela({ titulo: maiuscula(e.nome), valor: p ? reais(p.preco) : '',
      apoio: p ? [nomeLoja(p.loja, p.lojaNome), apoioDoPreco(p)].filter(Boolean).join(' · ') : 'Sem preço ainda. Anote a quantidade ou busque o preço.',
      corpo, acoes: [falta ? botaoComprei(e, 'btn-principal', fecharDepois) : null, verNaLoja].filter(Boolean),
      aoFechar: () => { if (!casaReabrindo) rascunhos.delete(chave); } });
  } finally { casaReabrindo = false; }
  return janela;
}

/** Linha do item na Lista: nome, apoio (medida e leitura do preço), preço e "Comprei" (só para o que falta). Tocar abre a janela do item. */
function linhaDaListaCasa(e, ctx, { mostrarSituacao = false } = {}) {
  const p = precoConfirmadoDoItem(e, ctx.listaPrecos), falta = estoqueEmFalta(e);
  const situacao = e.estado === 'acabou' ? ['Acabou', 'ruim'] : falta ? ['Acabando', 'aviso'] : e.estado === 'tem' ? ['Em estoque', 'ok'] : ['Sem situação', 'neutro'];
  return casaLinha({ nome: maiuscula(e.nome), apoio: p ? apoioDoPreco(p) : mostrarSituacao ? '' : 'sem preço ainda', valor: p ? reais(p.preco) : '',
    selo: p && p.tom === 'bom' && falta ? casaSelo('Preço bom', 'ok') : mostrarSituacao ? casaSelo(situacao[0], situacao[1]) : null,
    acao: falta ? botaoComprei(e) : null, aoAbrir: () => abrirItemDaCasa(e, ctx) });
}

/** Cartão de uma loja: as 5 primeiras linhas e "Ver os N ›" para o resto (sem refazer a tela). */
function cartaoDaLojaCasa(titulo, itens, ctx, extra = null) {
  const LIMITE = 5, linhas = itens.map((e) => linhaDaListaCasa(e, ctx));
  const resto = linhas.slice(LIMITE);
  resto.forEach((l) => { l.hidden = true; });
  const mais = resto.length ? el('div', { class: 'casa-loja-rodape' }, el('span', { class: 'suave casa-loja-mais' }, '+ ' + quantidade(resto.length, 'item', 'itens')),
    el('button', { type: 'button', class: 'btn-link casa-loja-ver', 'aria-expanded': 'false', onclick: (ev) => {
      const b = ev.currentTarget, abrir = b.getAttribute('aria-expanded') !== 'true';
      resto.forEach((l) => { l.hidden = !abrir; });
      b.setAttribute('aria-expanded', String(abrir)); b.textContent = abrir ? 'Ver menos ›' : 'Ver os ' + itens.length + ' ›';
    } }, 'Ver os ' + itens.length + ' ›')) : null;
  return el('section', { class: 'casa-loja-cartao', 'data-loja': titulo },
    el('div', { class: 'casa-loja-cab' }, el('h2', {}, titulo, el('span', { class: 'contagem' }, quantidade(itens.length, 'item', 'itens'))), extra),
    el('div', { class: 'casa-loja-linhas' }, linhas), mais);
}

/** "Sem preço ainda": uma linha-resumo com os nomes; tocar abre as linhas, cada uma com sua janela. */
function cartaoSemPrecoCasa(itens, ctx) {
  const linhas = el('div', { class: 'casa-loja-linhas', hidden: true }, itens.map((e) => linhaDaListaCasa(e, ctx)));
  const resumo = el('button', { type: 'button', class: 'casa-sem-preco-resumo', 'aria-expanded': 'false', onclick: (ev) => {
    const abrir = ev.currentTarget.getAttribute('aria-expanded') !== 'true';
    linhas.hidden = !abrir; ev.currentTarget.setAttribute('aria-expanded', String(abrir));
  } }, el('span', { class: 'item-linha-texto' }, el('span', { class: 'item-linha-nome' }, itens.map((e) => maiuscula(e.nome)).join(', ')),
    el('span', { class: 'item-linha-apoio' }, 'Toque num item para anotar a quantidade ou o preço')), el('span', { 'aria-hidden': 'true' }, '›'));
  return el('section', { class: 'casa-loja-cartao casa-sem-preco', 'data-loja': 'sem-preco' },
    el('div', { class: 'casa-loja-cab' }, el('h2', {}, 'Sem preço ainda', el('span', { class: 'contagem' }, quantidade(itens.length, 'item', 'itens'))),
      botao('Buscar preços', { acao: 'procurarTudo' }, { classe: 'btn-link', rotuloLongo: 'Buscar o preço de todos os itens sem preço' })),
    resumo, linhas);
}

/** Casa › Lista. Três modos (Por loja, Por nome, Tudo em casa) renderizados juntos; os botões só trocam qual aparece. */
function desenharCasaLista(d, apelido = '') {
  const { x, estoque, precos, cc, local } = dadosDaCasa(d);
  const botaoItem = el('button', { type: 'button', class: 'btn-secundario casa-novo-item', onclick: () => casaJanela({ titulo: 'Novo item', apoio: 'Anote o que tem em casa ou o que quer acompanhar.', corpo: novaEntradaEstoque() }) }, '+ Item');
  const topo = cabecalhoDaCasa(d, 'lista', botaoItem);
  if (!d.dia) return [...topo, ...casaSemDados()];
  const listaPrecos = x.precosDaLista || [], ctx = { listaPrecos, precos, local };
  const faltam = estoque.filter((e) => estoqueEmFalta(e)).sort(ordemDaCasa); // só escolhe o que listar; os números vêm de contagens
  // o que o servidor guardou como aberto pelo hash antigo (#casa/lotes etc.) continua abrindo o bloco certo
  abrirBlocoPeloApelido('casa-bloco-lotes', ['lotes'], apelido);
  abrirBlocoPeloApelido('casa-bloco-recorrencia', ['recorrencia'], apelido);
  abrirBlocoPeloApelido('casa-bloco-manutencao', ['equipamentos'], apelido);
  if (apelido === 'estoque') rascunhos.set('casa-visao', 'tudo');
  const visao = ['loja', 'nome', 'tudo'].includes(rascunhos.get('casa-visao')) ? rascunhos.get('casa-visao') : 'loja';

  // por loja: o servidor já escolheu a loja de cada preço; aqui só se agrupa (maior grupo primeiro)
  const grupos = new Map(), semPreco = [];
  for (const e of faltam) {
    const p = precoConfirmadoDoItem(e, listaPrecos);
    if (!p) { semPreco.push(e); continue; }
    const loja = nomeLoja(p.loja, p.lojaNome);
    grupos.set(loja, [...(grupos.get(loja) || []), e]);
  }
  const lojas = [...grupos.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'pt-BR'));
  const aCaminho = entregasAbertas(d);
  const porLoja = el('div', { class: 'casa-lojas', 'data-visao': 'loja' },
    faltam.length ? [...lojas.map(([nome, itens]) => cartaoDaLojaCasa(nome, itens, ctx)), semPreco.length ? cartaoSemPrecoCasa(semPreco, ctx) : null]
      : el('p', { class: 'estado-vazio' }, estoque.length ? 'Nada para repor agora.' : 'Os itens cadastrados aparecem aqui.'),
    aCaminho.length ? el('div', { class: 'casa-pedidos-aviso' }, casaLinha({ nome: quantidade(aCaminho.length, 'pedido a caminho', 'pedidos a caminho'),
      apoio: [...new Set(aCaminho.map((e) => e.lojaNome || nomeLoja(e.loja)))].slice(0, 3).join(', '),
      acao: atalho(typeof SUBABAS !== 'undefined' ? 'casa/pedidos' : 'casa/compras', 'Pedidos ›', 'btn-link') })) : null);
  const porNome = el('div', { class: 'casa-lista-nome', 'data-visao': 'nome' }, faltam.length
    ? el('div', { class: 'casa-loja-cartao' }, [...faltam].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((e) => linhaDaListaCasa(e, ctx)))
    : el('p', { class: 'estado-vazio' }, 'Nada para repor agora.'));
  const opcoes = [['', 'Todas as situações'], ['repor', 'Para repor'], ['acabou', 'Em falta'], ['acabando', 'Acabando'], ['tem', 'Em estoque'], ['sem', 'Sem situação']];
  const todos = estoque.length ? filtravel('estoque', 'Buscar no estoque', opcoes, [...estoque].sort(ordemDaCasa).map((e) => ({
    termo: [e.nome, e.marca].filter(Boolean).join(' '), tipo: [e.estado === 'pouco' ? 'acabando' : e.estado || 'sem', estoqueEmFalta(e) ? 'repor' : ''],
    no: linhaDaListaCasa(e, ctx, { mostrarSituacao: true }) })), 'casa-lista-falta', 'Os itens cadastrados aparecem aqui.', 'Nenhum item neste filtro.')
    : el('p', { class: 'estado-vazio' }, 'Os itens cadastrados aparecem aqui.');
  const emTudo = el('div', { class: 'casa-lista-tudo', 'data-visao': 'tudo' }, todos);
  const paineis = [porLoja, porNome, emTudo];
  const mostrar = (k) => { for (const p of paineis) p.hidden = p.dataset.visao !== k; };
  const chips = el('div', { class: 'casa-chips', role: 'group', 'aria-label': 'Como mostrar a lista' },
    [['loja', 'Por loja'], ['nome', 'Por nome'], ['tudo', 'Tudo em casa']].map(([k, rotulo]) => el('button', { type: 'button', class: 'casa-chip', 'data-visao': k, 'aria-pressed': String(k === visao),
      onclick: (ev) => {
        rascunhos.set('casa-visao', k); mostrar(k);
        for (const b of ev.currentTarget.parentNode.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === ev.currentTarget));
      } }, rotulo)));
  mostrar(visao);
  const venc = x.vencimentosCasa || null;
  const alertas = venc ? venc.garantiasVencendo.length + venc.garantiasVencidas.length + venc.preventivasVencidas.length : 0;
  // quem estava com a janela de um item aberta quando a tela foi refeita volta para ela, já com os dados novos
  const reabrir = rascunhos.get('casa-item-aberto'), aberto = reabrir && estoque.find((e) => e.nome === reabrir);
  if (aberto) setTimeout(() => abrirItemDaCasa(aberto, ctx), 0);
  return [...topo, chips, porLoja, porNome, emTudo,
    el('p', { class: 'casa-ofertas-atalho' }, atalho('casa/onde-comprar', 'Ofertas e preços online ›', 'btn-link')),
    blocoCasa('casa-bloco-lotes', 'Lotes e validade', lotesDaCasa(d)),
    blocoCasa('casa-bloco-recorrencia', 'Compras recorrentes', recorrenciaDaCasa(d)),
    blocoCasa('casa-bloco-manutencao', 'Manutenção e garantias' + (alertas ? ' (' + alertas + ' ' + (alertas === 1 ? 'alerta' : 'alertas') + ')' : ''), equipamentosDaCasa(d))];
}

// ----- Pedidos -----
const ETAPA_PEDIDO = { desconhecida: ['Sem rastreio', 'neutro'], lido_no_app: ['Lido no app', 'neutro'], pago: ['Pago', 'neutro'], separando: ['Em separação', 'neutro'], enviado: ['Enviado', 'ok'],
  devolucao: ['Em devolução', 'aviso'], aguardando_pagamento: ['Aguardando pagamento', 'aviso'] };
const ORIGEM_PEDIDO = { gmail: 'confirmado por e-mail', comprovante: 'comprovante informado', manual: 'anotado por você', correios: 'código dos Correios', app: 'lido no app' };

/** Janela "Salvar um link": loja e tipo reconhecidos enquanto digita, produto e um botão só. */
function abrirSalvarLinkCasa(inicial = '') {
  const link = campoCasa('casa-link-novo', { type: 'url', placeholder: 'https://…', maxlength: 600, 'aria-label': 'Link da loja' });
  const produto = campoCasa('casa-link-produto', { maxlength: 120, placeholder: 'Ex.: suco em pó', 'aria-label': 'Produto' });
  if (inicial) { link.value = inicial; rascunhos.set('casa-link-novo', inicial); }
  const lojaTxt = el('span', {}, '—'), tipoTxt = el('span', {}, '—');
  const analisar = () => {
    const u = String(link.value || '').trim(), r = u ? reconhecerLinkDeLoja(u) : { loja: null, busca: false };
    lojaTxt.textContent = !u ? '—' : r.loja ? r.loja + ' ✓' : 'Loja não reconhecida';
    tipoTxt.textContent = !u || !r.loja ? '—' : r.busca ? 'busca na loja' : 'link direto do produto';
  };
  link.addEventListener('input', analisar); analisar();
  let janela = null;
  const salvar = botao('Salvar link', () => (String(link.value || '').trim() ? { acao: 'linkColar', link: link.value, produto: produto.value } : null),
    { classe: 'btn-principal', chave: 'casa-link-salvar', aoDar: () => { limparCampos(link, produto); if (janela && janela.fechar) janela.fechar(); } });
  janela = casaJanela({ titulo: 'Salvar um link', apoio: 'Amazon, Mercado Livre ou Shopee',
    corpo: el('div', { class: 'casa-link-janela' }, el('label', {}, 'Link', link),
      el('div', { class: 'item-linha' }, el('span', {}, 'Loja reconhecida'), lojaTxt), el('div', { class: 'item-linha' }, el('span', {}, 'Tipo de link'), tipoTxt),
      el('label', {}, 'Produto', produto),
      el('p', { class: 'suave' }, 'A Ponte acha o preço no app da loja e guarda o link aqui. A compra é sua, no app da loja.')),
    acoes: [salvar] });
  return janela;
}

/** Janela de um link salvo: preço e loja em cima, "Ver na loja", "Comprei" e (em vermelho, com confirmação) "Descartar". */
function abrirLinkSalvoCasa(l) {
  const nome = l.pedido || l.titulo;
  let janela = null;
  const fechar = () => { if (janela && janela.fechar) janela.fechar(); };
  const verNaLoja = linkExterno(l.link, l.tipo === 'produto' ? 'Ver na loja' : 'Ver a busca na loja', 'btn-secundario');
  janela = casaJanela({ titulo: nome, valor: Number.isFinite(l.preco) ? reais(l.preco) : '', apoio: [l.lojaNome || nomeLoja(l.loja), l.unitario ? reais(l.unitario.valor) + ' o ' + l.unitario.rotulo : null].filter(Boolean).join(' · '),
    corpo: el('p', { class: 'suave' }, [l.titulo !== l.pedido ? l.titulo : null, 'salvo em ' + diaMesDe(l.atualizadoEm || l.salvoEm), l.frete === 0 ? 'frete grátis' : Number.isFinite(l.frete) ? 'frete ' + reais(l.frete) : 'frete não informado'].filter(Boolean).join(' · ')),
    acoes: [botao('Comprei', { acao: 'linkMarcar', id: l.id, situacao: 'comprei' }, { classe: 'btn-principal', rotuloLongo: 'Marcar ' + nome + ' como comprado', aoDar: fechar }), verNaLoja,
      botao('Descartar', { acao: 'linkMarcar', id: l.id, situacao: 'descartado' }, { classe: 'btn-perigo', pergunta: 'Descartar o link de ' + nome + '?', rotuloLongo: 'Descartar o link de ' + nome, aoDar: fechar })].filter(Boolean) });
  return janela;
}

/** Casa › Pedidos: A caminho, Links salvos, gasto da casa e, recolhidos, Recebidos e Notas fiscais; o que saiu do meio da leitura fica em blocos no fim. */
function desenharCasaPedidos(d, apelido = '', id = '', parte = 'compras') {
  const topo = cabecalhoDaCasa(d, 'pedidos');
  // um pedido (casa/carrinho/<id>) ou uma encomenda (casa/encomendas/<n>) aberto é um registro dentro de Pedidos
  if (id) return [...topo, parte === 'encomendas' ? entregasDaCasa(d, id) : abaCarrinho(id)];
  if (!d.dia) return [...topo, ...casaSemDados()];
  const x = d.dia, aCaminho = entregasAbertas(d), recebidos = (x.entregas?.lista || []).filter((e) => e.etapa === 'entregue');
  const links = x.linksCompra || [], abertos = links.filter((l) => l.situacao === 'aberto');
  abrirBlocoPeloApelido('casa-bloco-lista-comprar', ['carrinho'], apelido);
  abrirBlocoPeloApelido('casa-bloco-links', ['links'], apelido);
  abrirBlocoPeloApelido('casa-bloco-orcamento', ['orcamento', 'gestao'], apelido);
  abrirBlocoPeloApelido('casa-bloco-economia', ['economia'], apelido);
  const abrirEntrega = (e) => () => casaJanela({ titulo: [e.lojaNome || nomeLoja(e.loja), e.pedidoEm ? 'pedido de ' + diaMesDe(e.pedidoEm) : e.nome || 'Compra'].join(' · '), corpo: entregasDaCasa(d, e.id || e.numero || e.pedido) });
  const linhaEntrega = (e) => {
    const [rotulo, tom] = e.atrasoDias > 0 ? ['Atrasado', 'aviso'] : e.etapa === 'entregue' ? ['Entregue', 'ok'] : e.etapa === 'desconhecida' || !e.rastreio && e.etapa === 'lido_no_app' ? ETAPA_PEDIDO.desconhecida : ETAPA_PEDIDO[e.etapa] || ETAPA_PEDIDO.desconhecida;
    const numero = e.numero ? 'nº ' + (String(e.numero).length > 8 ? '…' + String(e.numero).slice(-4) : e.numero) : null;
    const origem = (e.origens?.length ? e.origens : [e.origem]).map((o) => ORIGEM_PEDIDO[o]).filter(Boolean)[0];
    return casaLinha({ nome: [e.lojaNome || nomeLoja(e.loja), e.pedidoEm ? 'pedido de ' + diaMesDe(e.pedidoEm) : e.nome || 'compra'].join(' · '),
      apoio: [numero, origem].filter(Boolean).join(' · '), selo: casaSelo(rotulo, tom),
      acao: el('button', { type: 'button', class: 'btn-link', onclick: abrirEntrega(e) }, 'Abrir ›'), aoAbrir: abrirEntrega(e) });
  };
  const caminho = el('section', { class: 'casa-loja-cartao casa-a-caminho' }, el('div', { class: 'casa-loja-cab' }, el('h2', {}, 'A caminho', el('span', { class: 'contagem' }, aCaminho.length))),
    aCaminho.length ? [el('div', { class: 'casa-loja-linhas' }, aCaminho.map(linhaEntrega)),
      el('p', { class: 'suave casa-nota' }, 'Quando a loja mandar o rastreio, a situação aparece aqui. Devolução, prazo de entrega e cashback ficam em Abrir pedido.')]
      : el('p', { class: 'estado-vazio' }, 'Nenhum pedido a caminho.'));
  const campoLink = campoCasa('casa-link-rapido', { type: 'url', placeholder: '🔗 Colar o link de um produto', maxlength: 600, 'aria-label': 'Colar o link de um produto' });
  const linhaLink = (l) => casaLinha({ nome: l.pedido || l.titulo, apoio: [l.lojaNome || nomeLoja(l.loja), l.unitario ? reais(l.unitario.valor) + ' o ' + l.unitario.rotulo : null].filter(Boolean).join(' · '),
    valor: Number.isFinite(l.preco) ? reais(l.preco) : 'preço não lido',
    acao: botao('Comprei', { acao: 'linkMarcar', id: l.id, situacao: 'comprei' }, { classe: 'btn-secundario', rotuloLongo: 'Marcar ' + (l.pedido || l.titulo) + ' como comprado' }), aoAbrir: () => abrirLinkSalvoCasa(l) });
  const salvos = el('section', { class: 'casa-loja-cartao casa-links-salvos' }, el('div', { class: 'casa-loja-cab' }, el('h2', {}, 'Links salvos', el('span', { class: 'contagem' }, abertos.length))),
    el('div', { class: 'casa-link-rapido' }, campoLink, el('button', { type: 'button', class: 'btn-secundario', onclick: () => abrirSalvarLinkCasa(campoLink.value) }, 'Salvar')),
    el('div', { class: 'casa-loja-linhas' }, abertos.map(linhaLink)),
    el('p', { class: 'suave casa-nota' }, 'A Ponte acha o preço e guarda o link; a compra é sua, no app da loja. "Ver na loja" e "Descartar" ficam na janela do link.'));
  const gasto = gastoDaCasaNoMes(d);
  const cartaoGasto = gasto ? el('div', { class: 'casa-loja-cartao casa-gasto' }, casaLinha({ nome: 'Gasto da casa' + (gasto.mes ? ' em ' + gasto.mes : ''), apoio: 'o orçamento fica no Dinheiro', valor: reais(gasto.valor),
    acao: atalho('dinheiro', 'Ver ›', 'btn-link') })) : null;
  const caps = typeof painelCompras !== 'undefined' && painelCompras.id === '' && painelCompras.dados ? capacidadesDasLojas(painelCompras.dados) : null;
  if (caps) caps.classList.add('casa-bloco');
  return [...topo,
    el('div', { class: 'casa-pedidos' }, el('div', { class: 'casa-pedidos-col' }, caminho,
      el('div', { class: 'casa-loja-cartao casa-recolhidos' },
        dobra('casa-pedidos-recebidos', 'Recebidos · os já entregues' + (recebidos.length ? ' (' + recebidos.length + ')' : ''),
          recebidos.length ? el('div', { class: 'casa-loja-linhas' }, recebidos.map(linhaEntrega)) : el('p', { class: 'suave' }, 'Nenhum pedido entregue na lista.')),
        blocoCasa('casa-bloco-historico', 'Notas fiscais · histórico das compras com nota', comprasRegistradas(d.maisCompra || [])))),
    el('div', { class: 'casa-pedidos-col' }, salvos, cartaoGasto)),
    blocoCasa('casa-bloco-links', 'Todos os links' + (abertos.length ? ' (' + abertos.length + ' em aberto)' : ''), linksParaComprar(links)),
    blocoCasa('casa-bloco-orcamento', 'Orçamento da casa', orcamentoDaCasa(d)),
    blocoCasa('casa-bloco-economia', 'Economia das compras', economiaDaCasa(d)),
    blocoCasa('casa-bloco-lista-comprar', 'Lista para comprar', abaCarrinho('', 'lista')),
    caps];
}
