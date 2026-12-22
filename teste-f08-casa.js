'use strict';
// f08 etapa 3 — Casa em 3 telas (O que falta, Onde comprar, Compras): texto e estrutura da tela real (app-*.js) em vm.
// Os números vêm do payload (contagens, porItem); a tela só mostra. Fixtures anonimizadas, relógio fixo, sem rede.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ofertasParaCasa } = require('./ofertas');
const { contagemCasa } = require('./contagem-casa');

const AGORA = Date.parse('2026-12-21T09:30:00-03:00');
const { carregarApp, texto, doTipo, comClasse, clicar, fonteApp } = require('./painel-dom-fixture');

// ---------- fixtures (anonimizadas) ----------
const hist = (lista) => lista.map(([produto, preco, extra = {}], i) => ({ loja: 'Mercado Alfa', produto, preco, quando: AGORA - i * 1000, ...extra }));
const ESTOQUE = [
  { nome: 'Leite 1L', estado: 'acabou', qtd: 0, minimo: 2 },
  { nome: 'Sal', estado: 'pouco', qtd: 1, minimo: 2 },
  { nome: 'Arroz 5kg', estado: 'tem', qtd: 4, minimo: 1 },
  { nome: 'Café', estado: 'tem', qtd: 3, minimo: 1 },
];
const IRRELEVANTES = Array.from({ length: 60 }, (_, i) => ['Produto Aleatorio ' + i + ' 300g', 10 + i]);
function payload() {
  const r = ofertasParaCasa({ ofertasMercado: { hist: hist([...IRRELEVANTES, ['Leite Teste 1L', 4.99], ['Leite 500ml', 2.99]]) } }, ESTOQUE, AGORA);
  const cc = contagemCasa({ estoque: ESTOQUE, ofertas: r, agora: AGORA });
  const dia = { estoque: ESTOQUE, precos: [], precosDaLista: [], contagens: cc, ofertasLocais: { ofertas: r.ofertas, porItem: r.porItem, fontes: r.fontes, ultimaLeitura: 0 },
    entregas: { lista: [], contagem: { total: 0, aCaminho: 0, atrasados: 0, semStatus: 0 } }, linksCompra: [], lidoEm: AGORA };
  return { d: { dia, encomendas: [], maisCompra: [], avisos: [] }, cc, r };
}
const ROTULO_ABA = (arvore) => doTipo(arvore, 'a').filter((a) => a.attrs['aria-current'] === 'page').map((a) => a.textContent);

const rotulos = (arvore) => doTipo(arvore, 'nav').flatMap((n) => doTipo(n, 'a')).map((a) => a.textContent.replace(/\d+$/, ''));
const dobras = (arvore) => doTipo(arvore, 'details');
const tituloDaDobra = (d) => d.children[0].textContent;
const aberta = (d) => d.attrs.open !== undefined;

test('f08 casa a) Lista: uma linha por item (nome, situação em texto, ação "Comprei") e o texto técnico só na janela do item (f11-3)', () => {
  const { d } = payload();
  const app = carregarApp();
  const tela = app.abaCasa(d, 'falta', '', '');
  assert.deepEqual(rotulos(tela), ['Lista', 'Pedidos']);
  assert.deepEqual(ROTULO_ABA(tela).map((t) => t.replace(/\d+$/, '')), ['Lista']);
  const tudo = comClasse(tela, 'casa-lista-tudo')[0];
  const linhas = comClasse(tudo, 'item-linha');
  assert.equal(linhas.length, ESTOQUE.length, 'um elemento por item do estoque em "Tudo em casa"');
  const semPreco = comClasse(tela, 'casa-sem-preco')[0];
  const faltam = comClasse(semPreco, 'item-linha');
  assert.deepEqual(faltam.map((l) => comClasse(l, 'item-linha-nome')[0].textContent).sort(), ['Leite 1L', 'Sal'], 'a lista por loja traz só o que falta repor');
  for (const l of faltam) {
    const acoes = doTipo(comClasse(l, 'item-linha-direita')[0], 'button');
    assert.deepEqual(acoes.map((b) => b.textContent), ['Comprei'], 'uma ação na linha');
    assert.doesNotMatch(l.textContent, /Quantidade disponível|Embalagem|mínimo/, 'sem texto técnico na linha');
  }
  // o texto técnico e a ação "Ver onde comprar"/"Ver preços" moram na janela do item
  app.definir('abrirJanelaDetalhe = (o) => { globalThis.__janela = o; return { fechar() {} }; }');
  const abrirJanela = (nome) => { clicar(doTipo(faltam.find((l) => comClasse(l, 'item-linha-nome')[0].textContent === nome), 'button').find((b) => b.classList.contains('item-linha-abrir'))); return app.ctx.__janela; };
  const leite = abrirJanela('Leite 1L'), sal = abrirJanela('Sal');
  assert.match(texto(leite.corpo), /Quantidade disponível/);
  assert.deepEqual(doTipo(leite.acoes, 'button').map((b) => b.textContent), ['Comprei', 'Buscar preço online'], 'ação principal da janela; sem preço, dá para buscar dali');
  assert.ok(doTipo(leite.corpo, 'a').some((a) => a.textContent === 'Ver onde comprar'), 'item em falta com oferta local');
  assert.ok(doTipo(sal.corpo, 'a').some((a) => a.textContent === 'Ver preços'), 'item em falta sem oferta local');
});

test('f08 casa b) O que falta: Lotes, Compras recorrentes e Manutenção ficam em blocos recolhidos; "Tudo" mostra o estoque inteiro', () => {
  const { d } = payload();
  const tela = carregarApp().abaCasa(d, 'falta', '', '');
  const blocos = dobras(tela).filter((x) => x.classList.contains('casa-bloco'));
  assert.deepEqual(blocos.map(tituloDaDobra), ['Lotes e validade', 'Compras recorrentes', 'Manutenção e garantias']);
  assert.ok(blocos.every((b) => !aberta(b)), 'recolhidos');
  const app = carregarApp();
  const todos = app.abaCasa(d, 'falta', '', 'estoque');
  const tudo = comClasse(todos, 'casa-lista-tudo')[0];
  assert.ok(!tudo.hidden && comClasse(todos, 'casa-lojas')[0].hidden, '#casa/estoque abre "Tudo em casa"');
  assert.equal(comClasse(tudo, 'item-linha').length, ESTOQUE.length, '#casa/estoque abre o filtro Tudo');
  const lotes = carregarApp().abaCasa(d, 'falta', '', 'lotes');
  assert.ok(dobras(lotes).filter((x) => tituloDaDobra(x) === 'Lotes e validade').every(aberta), '#casa/lotes abre o bloco Lotes');
});

test('f08 casa c) Onde comprar: por padrão só as ofertas dos itens em falta, agrupadas por item, melhor primeiro; Ver todas usa a contagem do payload', () => {
  const { d, cc } = payload();
  assert.equal(cc.ofertas.totalOfertas, IRRELEVANTES.length + 2);
  const app = carregarApp('#casa/onde-comprar');
  const tela = app.abaCasa(d, 'onde-comprar', '', '');
  const t = texto(tela);
  assert.deepEqual(ROTULO_ABA(tela).map((x) => x.replace(/\d+$/, '')), ['Lista']);
  assert.match(t, /1 de 2 itens com oferta certa/);
  assert.match(t, /Leite Teste 1L/i, 'a melhor oferta do item em falta');
  assert.match(t, /Sem oferta nos mercados \(1\)Sal/, 'Sal não tem oferta');
  assert.doesNotMatch(t, /Produto Aleatorio/, 'ofertas de itens que não faltam ficam fora do padrão');
  const botao = doTipo(tela, 'button').find((b) => /^Ver todas as ofertas/.test(b.textContent));
  assert.ok(botao, 'botão "Ver todas as ofertas"');
  assert.equal(botao.textContent, 'Ver todas as ofertas (' + cc.ofertas.totalOfertas + ')', 'a contagem é a do payload');
  // a contagem não é recalculada no navegador: muda o número do payload, muda o botão
  const falso = JSON.parse(JSON.stringify(d)); falso.dia.contagens.ofertas.totalOfertas = 777;
  falso.dia.ofertasLocais.ofertas = d.dia.ofertasLocais.ofertas;
  assert.match(texto(carregarApp('#casa/onde-comprar').abaCasa(falso, 'onde-comprar', '', '')), /Ver todas as ofertas \(777\)/);
  clicar(botao);
  assert.equal(botao.attrs['aria-expanded'], 'true');
  const depois = texto(tela);
  assert.match(depois, /Produto Aleatorio/, 'agora todas aparecem');
  assert.match(depois, /\d+ resultados · 1–24/, 'com paginação de 24');
});

test('f08 casa d) Onde comprar: a oferta é uma linha (nome, loja, preço) e o resto (pacote, frete, validade) fica na janela; os blocos de preços e comparar lojas existem', () => {
  const { d } = payload();
  const app = carregarApp('#casa/onde-comprar');
  app.definir('abrirJanelaDetalhe = (o) => { globalThis.__janela = o; return { fechar() {} }; }');
  const tela = app.abaCasa(d, 'onde-comprar', '', '');
  const compactas = comClasse(tela, 'casa-oferta-compacta');
  assert.ok(compactas.length >= 1);
  for (const c of compactas) {
    assert.match(comClasse(c, 'item-linha-apoio')[0].textContent, /Mercado Alfa/);
    assert.match(comClasse(c, 'item-linha-valor')[0].textContent, /R\$/);
    assert.doesNotMatch(c.textContent, /[Ff]rete|[Vv]alidade/, 'frete e validade não ficam na linha');
    clicar(doTipo(c, 'button').find((b) => b.classList.contains('item-linha-abrir')));
    const j = app.ctx.__janela;
    assert.match(j.valor, /R\$/);
    assert.match(texto(j.corpo), /[Ff]rete/);
    assert.match(texto(j.corpo), /[Vv]alidade/);
  }
  const titulos = dobras(tela).map(tituloDaDobra);
  assert.ok(titulos.includes('Preços online dos itens da lista'));
  assert.ok(titulos.includes('Comparar lojas nos apps'));
  const precos = carregarApp('#casa/precos');
  assert.ok(dobras(precos.abaCasa(d, 'onde-comprar', '', 'precos')).filter((x) => tituloDaDobra(x) === 'Preços online dos itens da lista').every(aberta), '#casa/precos abre o bloco de preços');
});

const CARRINHO = () => ({ revisao: 'r1', siteDasLojas: false, capacidade: [{ id: 'amazon', nome: 'Amazon', matriz: [] }], catalogo: [], cenarios: [], grupos: [],
  itens: [{ id: 1, nome: 'Leite 1L', qtd: 2, un: 'un', previsto: null, oferta: null }], semPreco: 1, desatualizados: 0, subtotal: 0, total: null,
  pedidos: [{ id: 'aaaaaaaaaa', situacao: 'aguardando_autorizacao', podeAutorizar: true, origem: 'painel', itens: [{ nome: 'Leite 1L', qtd: 1, oferta: { loja: 'amazon', nome: 'Leite 1L', preco: 500, url: 'https://exemplo.example/leite' } }], registros: [], condicoes: {} }] });

test('f08 casa e) Compras: entregas no topo; Lista para comprar recolhida, sem os botões de checkout em site, com as ações da lista', () => {
  const { d } = payload();
  const app = carregarApp('#casa/compras');
  app.definir('painelCompras = { dados: ' + JSON.stringify(CARRINHO()) + ', erro: false, id: "" }');
  const tela = app.abaCasa(d, 'compras', '', '');
  assert.deepEqual(ROTULO_ABA(tela), ['Pedidos']);
  const t = texto(tela);
  assert.match(t, /A caminho/);
  const lista = dobras(tela).find((x) => tituloDaDobra(x) === 'Planejar uma compra');
  assert.ok(lista, 'bloco "Planejar uma compra"');
  assert.ok(!aberta(lista), 'recolhido');
  const botoes = doTipo(lista, 'button').map((b) => b.textContent);
  assert.ok(botoes.includes('Importar lista de reposição'), 'as ações da lista continuam: ' + botoes.join(' | '));
  assert.ok(botoes.includes('Salvar quantidade') && botoes.includes('Tirar'));
  assert.doesNotMatch(t, /Liberar anúncios para checkout/);
  assert.doesNotMatch(t, /Preparar revisão/);
  const titulos = dobras(tela).filter((x) => x.classList.contains('casa-bloco')).map(tituloDaDobra);
  assert.deepEqual(titulos, ['Recebidos', 'Notas fiscais', 'Links já usados', 'Economia das compras', 'Planejar uma compra', 'O que cada loja permite']);
  // a função continua no código, só saiu da vista
  assert.match(fonteApp(), /fazer\('Liberar anúncios para checkout', 'autorizar'/);
  assert.match(fonteApp(), /fazer\('Preparar revisão', 'preparar'/);
});

test('f08 casa f) #casa/carrinho abre Compras com "Planejar uma compra" aberto; #casa/orcamento e #casa/economia abrem o bloco certo; #casa/links cai em Pedidos, com Links salvos à vista', () => {
  const { d } = payload();
  const abre = (hash) => {
    const app = carregarApp(hash);
    app.definir('painelCompras = { dados: ' + JSON.stringify(CARRINHO()) + ', erro: false, id: "" }');
    const [aba, parte, id, apelido] = app.destinoAtual();
    assert.equal(aba + '/' + parte, 'casa/compras', hash);
    return dobras(app.abaCasa(d, parte, id, apelido)).filter((x) => aberta(x) && x.classList.contains('casa-bloco')).map(tituloDaDobra);
  };
  assert.deepEqual(abre('#casa/carrinho'), ['Planejar uma compra']);
  assert.deepEqual(abre('#casa/links'), [], 'os links em aberto já estão à vista em "Links salvos"');
  assert.deepEqual(abre('#casa/orcamento'), ['Orçamento da casa']);
  assert.deepEqual(abre('#casa/gestao'), ['Orçamento da casa']);
  assert.deepEqual(abre('#casa/economia'), ['Economia das compras']);
  assert.deepEqual(abre('#casa/compras'), []);
});

test('f08 casa g) pedido e encomenda abertos seguem como registros dentro de Compras', () => {
  const { d } = payload();
  const app = carregarApp('#casa/carrinho/aaaaaaaaaa');
  app.definir('painelCompras = { dados: ' + JSON.stringify(CARRINHO()) + ', erro: false, id: "aaaaaaaaaa" }');
  const [aba, parte, id, apelido] = app.destinoAtual();
  assert.deepEqual([aba, parte, id], ['casa', 'carrinho', 'aaaaaaaaaa']);
  const tela = app.abaCasa(d, parte, id, apelido);
  assert.deepEqual(ROTULO_ABA(tela), ['Pedidos']);
  assert.match(texto(tela), /Pedido/);
  const enc = carregarApp('#casa/encomendas/4').abaCasa(d, 'encomendas', '4', '');
  assert.match(texto(enc), /Todas as encomendas|Esta encomenda saiu da lista/);
});

test('f08 casa h) as partes antigas seguem aceitas por quem chama abaCasa direto, e sem dados da casa as telas novas avisam sem quebrar', () => {
  const { d } = payload();
  const app = carregarApp('#casa/lista');
  assert.match(texto(app.abaCasa(d, 'lista')), /Lista e estoque/);
  assert.match(texto(app.abaCasa(d, 'ofertas')), /Todas as ofertas/);
  const sem = { dia: null, encomendas: [], maisCompra: [], avisos: [] };
  for (const parte of ['falta', 'onde-comprar']) assert.match(texto(carregarApp().abaCasa(sem, parte, '', '')), /não estão disponíveis nesta leitura/);
});

test('f08 casa i) o arquivo novo entra no index.html antes do app.js e na lista fixa do painel', () => {
  const fs = require('node:fs'), path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, 'painel-web', 'index.html'), 'utf8');
  assert.ok(html.indexOf('/app-casa-telas.js') > 0 && html.indexOf('/app-casa-telas.js') < html.indexOf('/app.js'));
  assert.match(fs.readFileSync(path.join(__dirname, 'painel.js'), 'utf8'), /casa-telas\|ofertas/);
  for (const arq of fs.readdirSync(path.join(__dirname, 'painel-web')).filter((n) => /^app.*\.js$/.test(n))) {
    assert.ok(fs.readFileSync(path.join(__dirname, 'painel-web', arq), 'utf8').split('\n').length < 900, arq + ' abaixo do limite de linhas');
  }
});

test('Casa compacta reúne itens sem oferta no fim e recolhe a composição do orçamento', () => {
  const { d } = payload();
  const app = carregarApp();
  const tela = app.abaCasa(d, 'onde-comprar', '', '');
  const grupos = comClasse(tela, 'casa-ofertas-por-item')[0];
  assert.ok(grupos.children.at(-1).classList.contains('casa-sem-oferta'));
  assert.match(grupos.children.at(-1).textContent, /Sem oferta nos mercados \(1\)[\s\S]*Sal/i); // 22/12: recolhido, uma linha por item (antes: parágrafo com todos)
  assert.equal(comClasse(grupos, 'casa-oferta-grupo').length, 0);
  assert.equal(comClasse(grupos, 'casa-oferta-compacta').length, 1);
  const dOrc = { dia: { orcamento: { mes: '2026-12', total: {}, parcial: true, semValor: 2 } } }, orc = app.ctx.orcamentoDaCasa(dOrc);
  assert.equal(dobras(orc).length, 0, 'o bloco não tem dobras; o detalhe abre em janela');
  const como = dobras(app.ctx.detalhesDoOrcamento(dOrc)).find(x => tituloDaDobra(x) === 'Como calculamos');
  assert.ok(como && !aberta(como));
  assert.match(como.textContent, /2 compras ficaram fora da conta/);
  assert.match(texto(comClasse(orc, 'casa-valor-texto')), /Não disponível[\s\S]*Sem orçamento definido/);
  const css = require('node:fs').readFileSync(__dirname + '/painel-web/app.css', 'utf8');
  assert.match(css, /\.casa-linha-item \{ display: grid;[^}]+padding: 5px 6px/);
});
