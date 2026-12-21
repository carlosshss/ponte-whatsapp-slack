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
