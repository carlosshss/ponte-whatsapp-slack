'use strict';
// ---------- Casa: Lista (Para comprar, Tudo em casa, Preços e ofertas) e Pedidos ----------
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
 * Abre o bloco uma única vez quando o hash antigo que o contém foi o que trouxe o dono até aqui (ex.: #casa/carrinho abre "Planejar uma compra").
 * Depois disso o dono fecha e abre como quiser; sair do hash reinicia.
 */
function abrirBlocoPeloApelido(chave, apelidos, apelido) {
  const marca = 'casa-abriu-' + chave;
  if (apelidos.includes(apelido)) {
    if (!rascunhos.get(marca)) {
      rascunhos.set(marca, '1'); abertos.add(chave);
      // os blocos ficam no fim da tela: quem chegou por um link antigo cai direto no bloco que ele abria
      setTimeout(() => { const b = document.querySelector('[data-dobra="' + chave + '"] > summary'); if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'start' }); } }, 0);
    }
  } else rascunhos.delete(marca);
}
/** Um cartão só com vários blocos recolhidos, sem caixa dentro de caixa. */
const grupoCasa = (titulo, ...blocos) => el('section', { class: 'casa-loja-cartao casa-grupo' }, el('div', { class: 'casa-loja-cab' }, el('h2', {}, titulo)), ...blocos);

/** Uma oferta do mercado em uma linha: nome, loja e preço. Pacote, frete, validade e comparação ficam na janela. */
function linhaDaOferta(o, detalhes, { nome = o.produto, extra = null } = {}) {
  const l = casaLinha({ nome: maiuscula(nome), apoio: [nomeLoja(o.loja), nome !== o.produto ? maiuscula(o.produto) : null, o.promocao ? 'promoção' : null].filter(Boolean).join(' · '), valor: reais(o.preco), acao: casaSeta(),
    aoAbrir: () => casaJanela({ titulo: maiuscula(o.produto), valor: reais(o.preco), apoio: nomeLoja(o.loja), corpo: el('div', { class: 'casa-janela-corpo casa-oferta-detalhe' }, detalhes, extra) }) });
  l.classList.add('casa-oferta-compacta');
  return l;
}
/** Ofertas dos mercados para o que falta: uma linha por item. O que ainda precisa ser conferido diz isso e não mostra preço. */
function ofertasEmLinhas(porItem, ofertas, corpoDaOferta) {
  if (!Array.isArray(porItem) || !porItem.length) return null;
  const com = [], sem = [];
  for (const g of porItem) {
    const alt = (g.alternativas || []).map((i) => ofertas[i]).filter(Boolean), total = Number.isFinite(g.totalAlternativas) ? g.totalAlternativas : alt.length, melhor = g.melhor != null ? ofertas[g.melhor] : null;
    if (!melhor && !total) { sem.push(g); continue; }
    const opcoes = () => (total ? el('div', { class: 'casa-oferta-opcoes' }, el('h3', {}, melhor ? 'Outras opções para conferir' : 'Opções para conferir', el('span', { class: 'contagem' }, total)),
      alt.map((o) => dobra('casa-oferta-alt-' + chaveProduto(g.nome + ' ' + o.produto + ' ' + o.loja).replace(/\s+/g, '-'), nomeLoja(o.loja) + ' · ' + maiuscula(o.produto) + ' · ' + reais(o.preco), ...corpoDaOferta(o))),
      total > alt.length ? vazio('Mostrando ' + alt.length + ' de ' + total + '. As demais estão em Ver todas as ofertas.') : null) : null);
    if (melhor) com.push(linhaDaOferta(melhor, corpoDaOferta(melhor), { nome: g.nome, extra: opcoes() }));
    else com.push(casaLinha({ nome: maiuscula(g.nome), apoio: quantidade(total, 'opção para conferir', 'opções para conferir'), acao: casaSeta(),
      aoAbrir: () => casaJanela({ titulo: maiuscula(g.nome), apoio: 'Nenhuma oferta certa. Confira se alguma destas serve.', corpo: el('div', { class: 'casa-janela-corpo casa-oferta-detalhe' }, opcoes()) }) }));
  }
  return el('div', { class: 'casa-ofertas-por-item' }, com.length ? el('div', { class: 'casa-loja-linhas' }, com) : null,
    sem.length ? Object.assign(dobra('casa-sem-oferta', 'Sem oferta nos mercados (' + sem.length + ')', el('p', { class: 'suave' }, sem.map((g) => maiuscula(g.nome)).join(', ') + '.')), { className: 'casa-sem-oferta' }) : null);
}
/** Um preço online em uma linha; situação só quando não é um preço confirmado. O cartão completo (outras lojas, histórico, ações) fica na janela. */
function linhaDoPreco(i, cartao) {
  const certo = i.preco != null && (i.balde ? i.balde === 'confirmado' : i.estadoCotacao === 'compativel');
  return casaLinha({ nome: maiuscula(i.nome), apoio: [i.preco != null ? nomeLoja(i.loja, i.lojaNome) : null, certo ? idadeDoPreco(i.quando) : i.preco != null ? 'conferir' : 'sem preço'].filter(Boolean).join(' · '),
    valor: certo ? reais(i.preco) : '', acao: casaSeta(),
    aoAbrir: () => casaJanela({ titulo: maiuscula(i.nome), corpo: el('div', { class: 'casa-janela-corpo' }, cartao()) }) });
}

/** Promoções lidas nos apps das lojas online: primeiro as da lista do dono; as outras só quando ele pedir. */
const FIM_DA_PAGINA = { fim: 'até o fim', semNovidade: 'até não vir mais novidade', teto: 'parou no limite de telas' };
function promocoesDasLojas(p) {
  if (!p?.lojas) return null;
  const lojas = Object.entries(p.lojas), todas = (campo) => lojas.flatMap(([loja, x]) => (x[campo] || []).map((o) => ({ ...o, loja })));
  const daLista = todas('itens'), outras = todas('outras'), vistas = lojas.reduce((s, [, x]) => s + (x.vistas || 0), 0);
  const linha = (o) => casaLinha({ nome: maiuscula(o.produto), valor: reais(o.preco), apoio: [nomeLoja(o.loja), o.de > o.preco ? 'antes ' + reais(o.de) : null, o.condicao,
    o.frete === 0 ? 'frete grátis' : Number.isFinite(o.frete) ? 'frete ' + reais(o.frete) : null].filter(Boolean).join(' · ') });
  const situacao = ([loja, x]) => el('li', {}, el('strong', {}, nomeLoja(loja)), ': ' + (x.lendo ? 'lendo agora' : x.em ? quantidade(x.vistas, 'promoção vista', 'promoções vistas') + ', ' + quandoLeitura(x.em) : 'ainda não li')
    + (x.paginas?.length ? '. ' + x.paginas.map((g) => g.nome + ' ' + g.lidas + (FIM_DA_PAGINA[g.parou] ? ' (' + FIM_DA_PAGINA[g.parou] + ')' : '')).join(' · ') : '') + '.'
    + (x.leitura && !/^(Última leitura boa|Lendo)[^;]*$/.test(x.leitura.frase) ? ' ' + x.leitura.frase : ''));
  const espaco = el('div', { class: 'casa-promocoes-outras', hidden: true });
  const abrir = (sim) => {
    if (sim && !espaco.children.length) espaco.append(...[filtravel('promocoes-lojas', 'Buscar promoção', [['', 'Todas as lojas'], ...lojas.map(([loja]) => [loja, nomeLoja(loja)])],
      outras.map((o) => ({ termo: o.produto + ' ' + o.pagina, tipo: o.loja, no: () => linha(o) })), 'casa-tudo-linhas', 'Nenhuma outra promoção guardada.', 'Nenhuma promoção corresponde à busca.', 'Filtrar por loja')].flat(Infinity).filter(Boolean));
    espaco.hidden = !sim;
    ver.setAttribute('aria-expanded', String(sim));
    ver.textContent = (sim ? 'Esconder outras promoções' : 'Ver outras promoções') + ' (' + outras.length + ')';
    rascunhos.set('promocoes-outras', sim ? '1' : '');
  };
  const ver = el('button', { type: 'button', class: 'bt', 'data-foco': 'promocoes-outras', onclick: () => abrir(espaco.hidden) });
  abrir(rascunhos.get('promocoes-outras') === '1');
  return el('div', { class: 'casa-promocoes' },
    el('h3', { class: 'casa-titulo' }, 'Da sua lista (' + daLista.length + ')'),
    daLista.length ? el('div', { class: 'casa-loja-linhas' }, daLista.map(linha)) : el('p', { class: 'suave' }, vistas ? 'Nenhuma promoção da sua lista agora.' : 'Ainda não li as promoções das lojas.'),
    outras.length ? el('div', { class: 'botoes' }, ver) : null, espaco,
    el('ul', { class: 'casa-fontes' }, lojas.map(situacao)),
    el('div', { class: 'botoes' }, botao('Ler promoções agora', { acao: 'appsAtualizar', alvo: 'promocoes' }, { extra: { disabled: lojas.some(([, x]) => x.lendo || x.naFila) || null } })));
}

/** Preços e ofertas: um cartão com blocos recolhidos (ofertas, promoções das lojas, preços online, comparar lojas e atualização dos apps). */
function telaOndeComprar(d, { estoque, precos, local, cc, apelido }) {
  const x = d.dia || {}, avisos = avisosDeCasa(d);
  abrirBlocoPeloApelido('casa-bloco-ofertas', ['ofertas'], apelido);
  abrirBlocoPeloApelido('casa-bloco-precos', ['precos'], apelido);
  return [
    sugestoesDeNomes(x.sugestoesNomes),
    grupoCasa('Preços e ofertas',
      blocoCasa('casa-bloco-ofertas', 'Ofertas dos mercados', ofertasDaCasa(local, avisos, x.precosDaLista || [], x.appsLojas, cc, 'onde', apelido)),
      x.appsLojas?.promocoes ? blocoCasa('casa-bloco-promocoes', 'Promoções das lojas online', promocoesDasLojas(x.appsLojas.promocoes)) : null,
      blocoCasa('casa-bloco-precos', 'Preços online dos itens da lista', precosDaCasa(estoque, precos, null, x.precosDaLista || [], cc, 'linhas')),
      blocoCasa('casa-comparar-lojas', 'Comparar lojas nos apps', abaCarrinho('', 'comparar')),
      x.appsLojas ? blocoCasa('casa-bloco-apps', 'Atualizar preços e ofertas', quadroAppsLojas(x.appsLojas)) : null),
  ];
}

// ---------- f11-3: Casa pelo protótipo — Lista (para comprar, tudo em casa), Pedidos e a janela do item ----------
// Funções expostas para o roteador da casca: desenharCasaLista(d, apelido) e desenharCasaPedidos(d, apelido, id, parte).
// Cada uma devolve a tela inteira (cabeçalho, sub-abas e conteúdo). Os números vêm do payload (contagens, totais, entregas); aqui só se agrupa e se mostra.
// Usa as peças da casca (linhaItem, selo, abrirJanelaDetalhe).

/** Dados comuns das duas telas: estoque já com a ficha do servidor, preços, contagens e ofertas locais. */
function dadosDaCasa(d) {
  // f04/UX55: contagem, emFalta e a ação "Definir pacote e quantidade" vêm prontos do backend (x.estoqueInfo, por nome); só se juntam ao item aqui.
  const x = d.dia || {}, estoque = (x.estoque || []).map((e) => (x.estoqueInfo && x.estoqueInfo[e.nome] ? { ...e, ...x.estoqueInfo[e.nome] } : e));
  return { x, estoque, precos: x.precos || [], cc: contagensDe(x), local: x.ofertasLocais || { ofertas: [], fontes: [] } };
}

const casaSelo = (texto, tom = 'neutro') => selo(texto, tom);
const casaLinha = (o) => linhaItem(o);
/** Janela lateral da Casa. Um link para outra tela do painel, dentro dela, fecha a janela antes de seguir. */
const casaJanela = (opcoes) => {
  let janela = null;
  const seguiu = (ev) => { if (!ev.ctrlKey && !ev.metaKey && !ev.shiftKey && ev.target?.closest?.('a[href^="#"]')) setTimeout(() => { if (janela && janela.fechar) janela.fechar(); }, 0); };
  janela = abrirJanelaDetalhe({ ...opcoes, corpo: opcoes.corpo ? el('div', { class: 'casa-janela', onclick: seguiu }, opcoes.corpo) : null });
  return janela;
};
/** Seta de "tem mais aqui": a linha inteira é que abre a janela. */
const casaSeta = () => el('span', { class: 'casa-seta', 'aria-hidden': 'true' }, '›');
/** Pares "rótulo: valor" da janela; o que não tem valor não entra. */
const casaFatos = (pares) => el('dl', { class: 'casa-fatos' }, pares.filter(([, v]) => v).map(([r, v]) => el('div', {}, el('dt', {}, r), el('dd', {}, v))));
/** Só o preço que não é de hoje ganha aviso na linha: preço antigo não pode parecer atual. */
function idadeDoPreco(em) {
  if (!Number.isFinite(em) || em <= 0) return 'preço sem data';
  const dia = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ms)), lido = dia(em), agora = Date.now();
  if (lido === dia(agora)) return '';
  if (lido === dia(agora - 86400000)) return 'preço de ontem';
  return 'preço de ' + diaMesDe(em) + (lido.slice(0, 4) === dia(agora).slice(0, 4) ? '' : '/' + lido.slice(0, 4));
}

/** O gasto da casa no mês: o "total conhecido" do orçamento (realizado + comprometido), o mesmo que o Dinheiro mostra. Sem orçamento válido não mostra número nenhum. */
function gastoDaCasaNoMes(d) {
  const o = d.dia?.orcamento, total = o && !o.falhou ? o.total : null;
  if (!total || !/^\d{4}-(0[1-9]|1[0-2])$/.test(o.mes || '') || (total.realizado == null && total.comprometido == null)) return null;
  const valor = Math.round((Number(total.realizado || 0) + Number(total.comprometido || 0)) * 100) / 100;
  return Number.isFinite(valor) ? { valor, mes: nomeMes(o.mes) } : null;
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
  const ids = ['lista', 'pedidos'];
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
const botaoComprei = (e, classe = 'btn-link', aoDar = null) => botao('Comprei', { acao: 'estoque', nome: e.nome, estado: 'tem' }, { classe: classe + ' casa-comprei', rotuloLongo: 'Já comprei ' + maiuscula(e.nome), aoDar });

/** Janela do item: preço e loja em cima; os fatos (preço por medida, leitura, quantidade, embalagem), a situação e a edição no corpo; "Comprei" como ação principal. Reabre sozinha depois que a tela é refeita. */
function abrirItemDaCasa(e, ctx) {
  const chave = 'casa-item-aberto', p = precoConfirmadoDoItem(e, ctx.listaPrecos), falta = estoqueEmFalta(e);
  let janela = null;
  const fecharDepois = () => { rascunhos.delete(chave); if (janela && janela.fechar) janela.fechar(); };
  const corpo = itemDoEstoque(e, 'casa-janela-' + e.nome, { precos: ctx.precos, listaPrecos: ctx.listaPrecos, jaComprei: falta, janela: { preco: p },
    ofertas: falta ? (ctx.local.ofertas || []).filter((o) => Array.isArray(o.itens) && o.itens.includes(e.nome)).length : 0 });
  const verNaLoja = p && p.link ? linkExterno(p.link, 'Ver na loja', 'btn-secundario') : null;
  rascunhos.set(chave, e.nome);
  casaReabrindo = true; // abrir fecha a janela anterior: isso não pode apagar o marcador
  try {
    janela = casaJanela({ titulo: maiuscula(e.nome), valor: p ? reais(p.preco) : '',
      apoio: p ? [nomeLoja(p.loja, p.lojaNome), idadeDoPreco(p.quando)].filter(Boolean).join(' · ') : 'Sem preço ainda',
      corpo, acoes: [falta ? botaoComprei(e, 'btn-principal', fecharDepois) : null, verNaLoja,
        p ? null : botao('Buscar preço online', { acao: 'procurarNome', nome: e.nome }, { classe: 'btn-secundario', rotuloLongo: 'Buscar preço de ' + maiuscula(e.nome) })].filter(Boolean),
      aoFechar: () => { if (!casaReabrindo) rascunhos.delete(chave); } });
  } finally { casaReabrindo = false; }
  return janela;
}

/** Linha do item em "Para comprar": nome, preço e "Comprei". Embaixo do nome só o que ajuda a decidir: ainda tem um pouco, preço bom ou preço que não é de hoje. */
function linhaDaListaCasa(e, ctx) {
  const p = precoConfirmadoDoItem(e, ctx.listaPrecos), falta = estoqueEmFalta(e), idade = p ? idadeDoPreco(p.quando) : '';
  const notas = [falta && e.estado !== 'acabou' ? 'acabando' : '', p && p.tom === 'bom' && falta ? el('span', { class: 'casa-preco-bom' }, 'Preço bom') : '', idade].filter(Boolean);
  const l = casaLinha({ nome: maiuscula(e.nome), apoio: notas.length ? el('span', {}, notas.flatMap((n, i) => (i ? [' · ', n] : [n]))) : '', valor: p ? reais(p.preco) : '',
    acao: falta ? botaoComprei(e) : null, aoAbrir: () => abrirItemDaCasa(e, ctx) });
  if (idade) l.classList.add('casa-preco-antigo');
  return l;
}
/** Linha do item em "Tudo em casa": nome e situação (ponto de cor e texto). O preço fica em "Para comprar" e na janela. */
function linhaDoEstoqueCasa(e, ctx) {
  const falta = estoqueEmFalta(e), [texto, tom] = e.estado === 'acabou' ? ['Acabou', 'ruim'] : falta ? ['Acabando', 'aviso'] : e.estado === 'tem' ? ['Em estoque', 'ok'] : ['Sem situação', 'neutro'];
  return casaLinha({ nome: maiuscula(e.nome), apoio: el('span', { class: 'casa-situacao casa-situacao-' + tom }, texto + (Number.isFinite(e.qtd) && e.qtd > 0 ? ' · ' + e.qtd : '')),
    acao: falta ? botaoComprei(e) : casaSeta(), aoAbrir: () => abrirItemDaCasa(e, ctx) });
}

/** As primeiras linhas e "Ver os N ›" para o resto (sem refazer a tela). Sobrando uma linha só, ela aparece logo: "+ 1 item" ocuparia o mesmo espaço. */
function linhasComResto(linhas, limite = 5) {
  const resto = linhas.length > limite + 1 ? linhas.slice(limite) : [];
  resto.forEach((l) => { l.hidden = true; });
  return [el('div', { class: 'casa-loja-linhas' }, linhas), resto.length ? el('button', { type: 'button', class: 'btn-link casa-loja-ver', 'aria-expanded': 'false', onclick: (ev) => {
    const b = ev.currentTarget, abrir = b.getAttribute('aria-expanded') !== 'true';
    resto.forEach((l) => { l.hidden = !abrir; });
    b.setAttribute('aria-expanded', String(abrir)); b.textContent = abrir ? 'Ver menos' : 'Ver os ' + linhas.length + ' ›';
  } }, 'Ver os ' + linhas.length + ' ›') : null];
}
const cabDaLoja = (titulo, n, extra = null) => el('div', { class: 'casa-loja-cab' }, el('h2', {}, titulo, el('span', { class: 'contagem' }, n)), extra);
/** Cartão de uma loja (ou de "Sem preço ainda", com o botão que busca os preços). */
const cartaoDaLojaCasa = ({ chave, titulo, itens, extra = null, limite = 5 }, ctx) => el('section', { class: 'casa-loja-cartao' + (chave === 'sem-preco' ? ' casa-sem-preco' : ''), 'data-loja': chave },
  cabDaLoja(titulo, quantidade(itens.length, 'item', 'itens'), extra), ...linhasComResto(itens.map((e) => linhaDaListaCasa(e, ctx)), limite));

/** Casa › Lista. Duas visões: "Para comprar" (o que falta, por loja) e "Tudo em casa" (estoque, com busca e situação); os botões só trocam qual aparece. */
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
  const visao = rascunhos.get('casa-visao') === 'tudo' ? 'tudo' : 'loja'; // a antiga "Por nome" era a mesma lista em outra ordem: abre em Para comprar

  // por loja: o servidor já escolheu a loja de cada preço; aqui só se agrupa (maior grupo primeiro)
  const grupos = new Map(), semPreco = [];
  for (const e of faltam) {
    const p = precoConfirmadoDoItem(e, listaPrecos);
    if (!p) { semPreco.push(e); continue; }
    const loja = nomeLoja(p.loja, p.lojaNome);
    grupos.set(loja, [...(grupos.get(loja) || []), e]);
  }
  const lojas = [...grupos.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'pt-BR'));
  const cartoes = lojas.map(([nome, itens]) => ({ chave: nome, titulo: nome, itens }));
  if (semPreco.length) cartoes.push({ chave: 'sem-preco', titulo: 'Sem preço ainda', itens: semPreco, extra: botao('Buscar preços', { acao: 'procurarTudo' }, { classe: 'btn-link', rotuloLongo: 'Buscar o preço de todos os itens sem preço' }) });
  // Duas colunas no computador, sem buracos: cada cartão vai para a coluna mais curta, e a que sobrar curta mostra a lista inteira em vez de "Ver os N".
  // No celular vale a ordem dos cartões (lojas, depois sem preço).
  const colunas = [[], []], linhas = (c) => (c.itens.length > 6 ? 7 : c.itens.length + 1), altura = (col) => col.reduce((n, c) => n + linhas(c), 0);
  cartoes.forEach((c, i) => { c.ordem = i; colunas[altura(colunas[1]) < altura(colunas[0]) ? 1 : 0].push(c); });
  const alta = altura(colunas[1]) < altura(colunas[0]) ? 0 : 1, sobra = altura(colunas[alta]) - altura(colunas[1 - alta]);
  const cabeInteiro = cartoes.length > 1 && colunas[1 - alta].find((c) => c.itens.length > 6 && c.itens.length - 6 <= sobra);
  if (cabeInteiro) cabeInteiro.limite = cabeInteiro.itens.length;
  const desenharCartao = (c) => { const no = cartaoDaLojaCasa(c, ctx); no.setAttribute('style', 'order:' + c.ordem); return no; };
  const porLoja = el('div', { class: 'casa-lojas' + (cartoes.length > 1 ? '' : ' casa-uma-coluna'), 'data-visao': 'loja' },
    faltam.length ? colunas.filter((c) => c.length).map((c) => el('div', { class: 'casa-coluna' }, c.map(desenharCartao)))
      : el('p', { class: 'estado-vazio' }, estoque.length ? 'Nada para repor agora.' : 'Sua lista está vazia. Toque em + Item para começar.'));
  const opcoes = [['', 'Todas as situações'], ['repor', 'Para repor'], ['acabou', 'Em falta'], ['acabando', 'Acabando'], ['tem', 'Em estoque'], ['sem', 'Sem situação']];
  const todos = estoque.length ? filtravel('estoque', 'Buscar no estoque', opcoes, [...estoque].sort(ordemDaCasa).map((e) => ({
    termo: [e.nome, e.marca].filter(Boolean).join(' '), tipo: [e.estado === 'pouco' ? 'acabando' : e.estado || 'sem', estoqueEmFalta(e) ? 'repor' : ''],
    no: linhaDoEstoqueCasa(e, ctx) })), 'casa-lista-falta casa-tudo-linhas', 'Os itens cadastrados aparecem aqui.', 'Nenhum item neste filtro.')
    : el('p', { class: 'estado-vazio' }, 'Nada anotado ainda. Toque em + Item para começar.');
  const emTudo = el('div', { class: 'casa-lista-tudo', 'data-visao': 'tudo' }, todos);
  const paineis = [porLoja, emTudo];
  const mostrar = (k) => { for (const p of paineis) p.hidden = p.dataset.visao !== k; };
  const chips = el('div', { class: 'casa-chips', role: 'group', 'aria-label': 'Como mostrar a lista' },
    [['loja', 'Para comprar'], ['tudo', 'Tudo em casa']].map(([k, rotulo]) => el('button', { type: 'button', class: 'casa-chip', 'data-visao': k, 'aria-pressed': String(k === visao),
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
  return [...topo, chips, porLoja, emTudo,
    grupoCasa('Estoque e manutenção',
      blocoCasa('casa-bloco-lotes', 'Lotes e validade', lotesDaCasa(d)),
      blocoCasa('casa-bloco-recorrencia', 'Compras recorrentes', recorrenciaDaCasa(d)),
      blocoCasa('casa-bloco-manutencao', 'Manutenção e garantias' + (alertas ? ' (' + alertas + ' ' + (alertas === 1 ? 'alerta' : 'alertas') + ')' : ''), equipamentosDaCasa(d)))];
}

// ----- Pedidos -----
const ETAPA_PEDIDO = { desconhecida: ['Sem rastreio', 'neutro'], pago: ['Pago', 'neutro'], separando: ['Em separação', 'neutro'], enviado: ['Enviado', 'ok'], entregue: ['Entregue', 'ok'],
  devolucao: ['Em devolução', 'aviso'], aguardando_pagamento: ['Falta pagar', 'aviso'] };
const ORIGEM_PEDIDO = { gmail: 'e-mail de confirmação', comprovante: 'comprovante', manual: 'anotado por você', correios: 'código dos Correios', app: 'lido no app' };
const PAGAMENTO_PEDIDO = { aprovado: 'Confirmado', recusado: 'Recusado', pendente: 'Ainda não confirmado', reembolsado: 'Reembolsado' };
/** O que fazer agora com o pedido, em uma frase. */
function proximoPassoDoPedido(e) {
  if (e.etapa === 'entregue') return e.confirmado ? '' : 'Se chegou mesmo, confirme em Abrir pedido.';
  if (e.etapa === 'aguardando_pagamento') return 'Pague no app da loja.';
  if (e.etapa === 'devolucao') return 'Acompanhe a devolução em Abrir pedido.';
  if (e.atrasoDias > 0) return 'Passou do prazo. Confira o pedido no app da loja.';
  if (e.rastreio) return 'Acompanhe a entrega pelos Correios.';
  return 'Nada a fazer agora. Quando a loja mandar o rastreio, a situação aparece aqui.';
}
/** Nome, situação e datas de um pedido, em palavras simples. Sem produto conhecido: "Compra na Shopee". O valor só aparece se há comprovante. */
function dadosDoPedido(e) {
  const loja = e.lojaNome || nomeLoja(e.loja);
  const lidoNoApp = e.etapa === 'lido_no_app' ? String(e.situacao || '').trim() : '';
  const [situacao, tom] = e.atrasoDias > 0 ? ['Atrasado', 'aviso'] : lidoNoApp ? [lidoNoApp.length > 22 ? lidoNoApp.slice(0, 21) + '…' : lidoNoApp, 'neutro'] : ETAPA_PEDIDO[e.etapa] || ETAPA_PEDIDO.desconhecida;
  const pedidos = typeof painelCompras !== 'undefined' && painelCompras.id === '' ? painelCompras.dados?.pedidos || [] : [];
  const registro = e.pedido ? (pedidos.find((p) => p.id === e.pedido)?.registros || []).find((r) => r.id === e.id) : null, centavos = registro?.comprovantes?.compra?.centavos;
  const final = e.numero && !e.nome ? 'final ' + String(e.numero).slice(-4) : null;
  const quando = e.etapa === 'entregue' || !e.prazo ? (e.pedidoEm ? 'pedido em ' + diaMesDe(e.pedidoEm) : e.desde ? 'desde ' + diaMes(e.desde) : null) : (e.atrasoDias > 0 ? 'era para ' : 'chega até ') + diaMes(e.prazo);
  return { loja, situacao, tom, valor: Number.isFinite(centavos) ? reais(centavos / 100) : '', nome: e.nome ? maiuscula(e.nome) : 'Compra ' + (/^Mercado Livre$/.test(loja) ? 'no ' : 'na ') + loja,
    apoio: [e.nome ? loja : null, quando, final].filter(Boolean).join(' · ') };
}
/** Janela do pedido: o que é, onde está, o próximo passo e o resto em pares curtos. */
function abrirPedidoDaCasa(e) {
  const p = dadosDoPedido(e), origens = (e.origens?.length ? e.origens : [e.origem]).map((o) => ORIGEM_PEDIDO[o]).filter(Boolean).join(' e ');
  const mudancas = (e.alteracoes || []).map((m) => (m.em ? quandoLeitura(m.em) + ': ' : '') + (m.mudancas || []).join(', ')).filter(Boolean);
  const passo = proximoPassoDoPedido(e);
  return casaJanela({ titulo: p.nome, valor: p.valor, apoio: p.nome.includes(p.loja) ? '' : p.loja,
    corpo: el('div', { class: 'casa-janela-corpo' }, el('p', { class: 'casa-passo' }, casaSelo(p.situacao, p.tom), passo ? el('span', {}, passo) : null),
      casaFatos([['Chega até', e.prazo ? diaMes(e.prazo) + (e.atrasoDias > 0 ? ' (' + quantidade(e.atrasoDias, 'dia', 'dias') + ' de atraso)' : '') : 'Não disponível'], ['Pedido em', e.pedidoEm ? diaMesDe(e.pedidoEm) : null], ['Desde', e.desde ? diaMes(e.desde) : null],
        ['Valor', p.valor ? null : 'Não disponível'], ['Pagamento', e.pagamento ? PAGAMENTO_PEDIDO[e.pagamento] || e.pagamento : 'Não disponível'], ['Número', e.numero && e.numero !== e.rastreio ? String(e.numero) : null], ['Rastreio', e.rastreio || 'Ainda não veio']]),
      dobra('casa-pedido-fonte', 'De onde veio a informação', el('p', { class: 'suave' }, 'Fonte: ' + origens + (e.evidencia ? '. ' + fraseInicial(e.evidencia) : '') + '.'),
        e.leituraAtual ? el('p', { class: 'suave' }, 'Loja lida ' + quandoLeitura(e.leitura) + '.') : null, e.ultimaLeitura ? el('p', { class: 'suave' }, 'Última leitura da loja: ' + diaMesDe(e.ultimaLeitura.em) + '.') : null,
        (e.lacunas || []).length ? el('p', { class: 'suave' }, 'Falta: ' + e.lacunas.join(', ') + '.') : null, mudancas.length ? el('p', { class: 'suave' }, 'Mudanças: ' + mudancas.join(' · ')) : null),
      e.pedido ? el('div', { class: 'casa-janela-link' }, el('a', { href: '#casa/carrinho/' + e.pedido, class: 'btn-secundario', onclick: () => rascunhos.set('voltar-pedido', 'casa/encomendas') }, 'Abrir pedido'),
        el('p', { class: 'suave' }, 'Confirmar que chegou, devolver, prazo e cashback.')) : null),
    acoes: [e.rastreio ? linkExterno('https://rastreamento.correios.com.br/app/index.php?objetos=' + encodeURIComponent(e.rastreio), 'Rastrear nos Correios', 'btn-principal') : null].filter(Boolean) });
}
function linhaDoPedidoCasa(e) {
  const p = dadosDoPedido(e);
  const l = casaLinha({ nome: p.nome, apoio: p.apoio, valor: p.valor, selo: p.tom === 'neutro' ? el('span', { class: 'casa-pedido-situacao' }, p.situacao) : casaSelo(p.situacao, p.tom), acao: casaSeta(), aoAbrir: () => abrirPedidoDaCasa(e) });
  l.classList.add('casa-pedido-linha');
  return l;
}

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
  const nome = l.pedido || l.titulo, salvoEm = l.atualizadoEm || l.salvoEm;
  let janela = null;
  const fechar = () => { if (janela && janela.fechar) janela.fechar(); };
  const verNaLoja = linkExterno(l.link, l.tipo === 'produto' ? 'Ver na loja' : 'Ver a busca na loja', 'btn-secundario');
  janela = casaJanela({ titulo: nome, valor: Number.isFinite(l.preco) ? reais(l.preco) : '', apoio: [l.lojaNome || nomeLoja(l.loja), Number.isFinite(l.preco) ? idadeDoPreco(salvoEm) : 'preço não lido'].filter(Boolean).join(' · '),
    corpo: el('div', { class: 'casa-janela-corpo' }, casaFatos([['Anúncio', l.titulo !== l.pedido ? l.titulo : null], ['Por medida', l.unitario ? reais(l.unitario.valor) + ' o ' + l.unitario.rotulo : null], ['Frete', l.frete === 0 ? 'Grátis' : Number.isFinite(l.frete) ? reais(l.frete) : 'Não informado'], ['Salvo em', diaMesDe(salvoEm)]]),
      el('p', { class: 'suave' }, 'A compra é sua, no app da loja. "Comprei" só tira o link da lista.')),
    acoes: [botao('Comprei', { acao: 'linkMarcar', id: l.id, situacao: 'comprei' }, { classe: 'btn-principal', rotuloLongo: 'Marcar ' + nome + ' como comprado', aoDar: fechar }), verNaLoja,
      botao('Descartar', { acao: 'linkMarcar', id: l.id, situacao: 'descartado' }, { classe: 'btn-perigo', pergunta: 'Descartar o link de ' + nome + '?', rotuloLongo: 'Descartar o link de ' + nome, aoDar: fechar })].filter(Boolean) });
  return janela;
}

/** Casa › Pedidos: A caminho, Links salvos, atalho do gasto (Dinheiro) e um cartão só com o histórico e o resto, recolhido. */
function desenharCasaPedidos(d, apelido = '', id = '', parte = 'compras') {
  const topo = cabecalhoDaCasa(d, 'pedidos');
  // um pedido (casa/carrinho/<id>) ou uma encomenda (casa/encomendas/<n>) aberto é um registro dentro de Pedidos
  if (id) return [...topo, parte === 'encomendas' ? entregasDaCasa(d, id) : abaCarrinho(id)];
  if (!d.dia) return [...topo, ...casaSemDados()];
  const x = d.dia, aCaminho = entregasAbertas(d), recebidos = (x.entregas?.lista || []).filter((e) => e.etapa === 'entregue');
  const links = x.linksCompra || [], abertos = links.filter((l) => l.situacao === 'aberto'), usados = links.filter((l) => l.situacao === 'comprei').length;
  abrirBlocoPeloApelido('casa-bloco-lista-comprar', ['carrinho'], apelido);
  abrirBlocoPeloApelido('casa-bloco-orcamento', ['orcamento', 'gestao'], apelido);
  abrirBlocoPeloApelido('casa-bloco-economia', ['economia'], apelido);
  const caminho = el('section', { class: 'casa-loja-cartao casa-a-caminho' }, cabDaLoja('A caminho', aCaminho.length),
    aCaminho.length ? linhasComResto(aCaminho.map(linhaDoPedidoCasa), 6) : el('p', { class: 'estado-vazio' }, 'Nenhum pedido a caminho.'));
  const campoLink = campoCasa('casa-link-rapido', { type: 'url', placeholder: 'Colar o link de um produto', maxlength: 600, 'aria-label': 'Colar o link de um produto' });
  const linhaLink = (l) => {
    const idade = Number.isFinite(l.preco) ? idadeDoPreco(l.atualizadoEm || l.salvoEm) : '';
    const linha = casaLinha({ nome: l.pedido || l.titulo, apoio: [l.lojaNome || nomeLoja(l.loja), idade].filter(Boolean).join(' · '), valor: Number.isFinite(l.preco) ? reais(l.preco) : 'sem preço',
      acao: botao('Comprei', { acao: 'linkMarcar', id: l.id, situacao: 'comprei' }, { classe: 'btn-link casa-comprei', rotuloLongo: 'Marcar ' + (l.pedido || l.titulo) + ' como comprado' }), aoAbrir: () => abrirLinkSalvoCasa(l) });
    if (idade) linha.classList.add('casa-preco-antigo');
    return linha;
  };
  const salvos = el('section', { class: 'casa-loja-cartao casa-links-salvos' }, cabDaLoja('Links salvos', abertos.length),
    abertos.length ? linhasComResto(abertos.map(linhaLink)) : el('p', { class: 'estado-vazio' }, 'Nenhum link salvo.'),
    el('div', { class: 'casa-link-rapido' }, campoLink, el('button', { type: 'button', class: 'btn-secundario', onclick: () => abrirSalvarLinkCasa(campoLink.value) }, 'Salvar')));
  const gasto = gastoDaCasaNoMes(d);
  const cartaoGasto = gasto ? el('div', { class: 'casa-loja-cartao casa-gasto' }, casaLinha({ nome: 'Gasto da casa' + (gasto.mes ? ' em ' + gasto.mes : ''), apoio: 'orçamento no Dinheiro', valor: reais(gasto.valor), acao: casaSeta(), href: 'dinheiro' })) : null;
  const caps = typeof painelCompras !== 'undefined' && painelCompras.id === '' && painelCompras.dados ? capacidadesDasLojas(painelCompras.dados) : null;
  if (caps) caps.classList.add('casa-bloco');
  return [...topo,
    el('div', { class: 'casa-pedidos' }, el('div', { class: 'casa-coluna' }, caminho), el('div', { class: 'casa-coluna' }, salvos, cartaoGasto)),
    // o orçamento mora no Dinheiro; aqui ele só abre para quem chegou por um link antigo (#casa/orcamento)
    ['orcamento', 'gestao'].includes(apelido) ? grupoCasa('Orçamento', blocoCasa('casa-bloco-orcamento', 'Orçamento da casa', orcamentoDaCasa(d))) : null,
    grupoCasa('Histórico e mais',
      blocoCasa('casa-pedidos-recebidos', 'Recebidos' + (recebidos.length ? ' (' + recebidos.length + ')' : ''), recebidos.length ? el('div', { class: 'casa-loja-linhas' }, recebidos.map(linhaDoPedidoCasa)) : el('p', { class: 'suave' }, 'Nenhum pedido entregue na lista.')),
      blocoCasa('casa-bloco-historico', 'Notas fiscais', comprasRegistradas(d.maisCompra || [])),
      blocoCasa('casa-bloco-links', 'Links já usados' + (usados ? ' (' + usados + ')' : ''), linksParaComprar(links, 'comprei')),
      blocoCasa('casa-bloco-economia', 'Economia das compras', economiaDaCasa(d)),
      blocoCasa('casa-bloco-lista-comprar', 'Planejar uma compra', abaCarrinho('', 'lista')),
      caps)];
}
