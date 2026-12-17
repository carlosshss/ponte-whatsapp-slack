'use strict';
// T-0235/UX42 — detalhes e navegação por tarefa: estoque/recorrência/lotes, cartões, links, carrinho, capacidades, entregas e pedidos.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');

test('UX42: estoque explica falta sem contagem, pacote conhecido x não informado e unidades do estoque', () => {
  const a = app();
  const item = a.slice(a.indexOf('function itemDoEstoque'), a.indexOf('function estoqueDaCasa'));
  for (const texto of ['marcado em falta, sem contagem', 'pacote(s) de', 'não informado', 'edite quantidade e pacote']) assert.ok(item.includes(texto), texto);
  // mantém os rótulos antigos que o dono já conhece
  for (const texto of ['Embalagem: ', 'Quantidade disponível: ', 'quantidade a comprar não calculável', 'Ver preços', 'Já comprei']) assert.ok(item.includes(texto), texto);
});

test('UX42: recorrência usa pacotes do estoque e lotes tem formulário real existente', () => {
  const a = app();
  const rec = a.slice(a.indexOf('function recorrenciaDaCasa'), a.indexOf('const campoCasa'));
  for (const texto of ['Quantidade de pacotes de ', '1 pacote = ', 'Mínimo no estoque (', 'Quantidade (', 'unidades do estoque']) assert.ok(rec.includes(texto), texto);
  const lotes = a.slice(a.indexOf('function lotesDaCasa'), a.indexOf('function orcamentoDaCasa'));
  assert.match(lotes, /acao: 'loteNovo'/);
  for (const texto of ['Quantidade do lote', 'Entrada', 'Validade']) assert.ok(lotes.includes(texto), texto);
  assert.match(lotes, /Cadastrar lote/);
});

test('UX42: ações de acompanhamento ficam dentro do cartão e Juntar alerta diferença de ficha', () => {
  const a = app();
  const card = a.slice(a.indexOf('function cartaoPreco('), a.indexOf('function painelPosCompraP3'));
  for (const texto of ["'Pôr no estoque'", "'Juntar'", 'pareceMesmo', 'Confira a diferença']) assert.ok(card.includes(texto), texto);
  const precos = a.slice(a.indexOf('function precosDaCasa'), a.indexOf('function estadoPreco'));
  assert.doesNotMatch(precos, /botao\('Juntar'/);
  assert.doesNotMatch(precos, /botao\('Pôr no estoque'/);
});

test('UX42: links vazios apontam para Preços, colar mostra loja/tipo/erro e cartões guardam link', () => {
  const a = app();
  const links = a.slice(a.indexOf('function linksParaComprar'), a.indexOf('function sugestoesDeNomes'));
  for (const texto of ['Nenhum link salvo ainda', 'ver preços e escolher/guardar um link', "atalho('casa/precos'", 'loja reconhecida', 'link de busca', 'link direto', 'tipo']) assert.ok(links.includes(texto), texto);
  const card = a.slice(a.indexOf('function cartaoPreco('), a.indexOf('function painelPosCompraP3'));
  assert.match(card, /linkColar/);
  assert.match(card, /Guardar link/);
});

test('UX42: carrinho vazio condensado, importação não supõe 1 pacote e comparar usa item selecionado', async () => {
  const { criarCompras } = require('./compras');
  const estado = { compras: { seq: 0, revisao: 1, itens: [], pedidos: [] } };
  const estoque = [{ nome: 'Arroz 1kg', estado: 'acabou', qtdPacote: 1, unPacote: 'kg' }];
  const compras = criarCompras({ estado, salvarEstado() {}, extras: { listaEstoque: () => estoque }, mercado: null, contas: null, navegador: null });
  const r = compras.acao({ acao: 'importar', revisao: 1 });
  assert.equal(r.ok, true);
  const item = estado.compras.itens[0];
  assert.equal(item.nome, 'Arroz 1kg');
  assert.equal(item.quantidadeAConfirmar, true, 'sem histórico não inventa 1 pacote');
  assert.equal(item.qtd, null);
  const a = app();
  const carrinho = a.slice(a.indexOf('function abaCarrinho'), a.indexOf('function comprasRegistradas'));
  assert.match(carrinho, /quantidade a confirmar/);
  assert.match(carrinho, /Comparar lojas/);
  assert.match(carrinho, /rascunhos\.set\('compras-busca'/);
  assert.doesNotMatch(carrinho, /Sem itens planejados[\s\S]*Sem itens planejados/);
});

test('UX42: capacidades em duas listas curtas, entregas sem triplicar, Gmail honesto e prazo manual', () => {
  const a = app();
  const cap = a.slice(a.indexOf("dobra('compras-capacidades'"), a.indexOf("secao('pesquisar-lojas'"));
  for (const texto of ['A Ponte faz', 'Você faz no aplicativo', 'Regras comuns a todas as lojas e diferenças reais', 'Comum a todas:', 'casa-matriz-rolagem', 'casa-matriz', 'Regra']) assert.ok(cap.includes(texto), texto);
  const pos = a.slice(a.indexOf('function painelPosCompraP3'), a.indexOf('let planoEdicaoP3'));
  assert.doesNotMatch(pos, /registros\.slice\(0,6\)/);
  for (const texto of ['Entregas e reposição', 'pedidos registrados', 'sem informação de trânsito', 'Situação desconhecida', 'sem leitura da loja', 'prazo não informado', 'Ver entregas']) assert.ok(pos.includes(texto), texto);
  const aba = a.slice(a.indexOf('function abaCarrinho'), a.indexOf('function comprasRegistradas'));
  assert.doesNotMatch(aba, /resumoEntregas\(d\)/);
  const gmail = a.slice(a.indexOf('function sugestoesDoGmail'), a.indexOf('function conciliarPedido'));
  assert.match(gmail, /Gmail não consultado nesta sessão/);
  const prazo = a.slice(a.indexOf('function prazoPedido'), a.indexOf('function confirmarRecebimento'));
  assert.match(prazo, /registrado por você/);
  assert.match(prazo, /confirmado pela loja/);
});

test('UX42: breadcrumb do pedido individual e numeral/fonte no cartão principal', () => {
  const a = app();
  const caminho = a.slice(a.indexOf('function caminhoPainel'), a.indexOf('function destinoAtual'));
  assert.match(caminho, /'Encomendas'/);
  assert.match(caminho, /'Pedido'/);
  assert.match(caminho, /casa\/carrinho\/' \+ id, nome: 'Pedido'/);
  const rev = a.slice(a.indexOf('function revisoesDeCompra'), a.indexOf('function consultaDaOferta'));
  assert.match(rev, /Origem:/);
  assert.match(rev, /nº /);
});

test('UX48: interface usa paginação sob demanda e leva produto selecionado à busca', () => {
  const a = app();
  const of = a.slice(a.indexOf('function ofertasDaCasa'), a.indexOf('function cartaoPrecoDaLista'));
  assert.match(of, /no: \(\) => el\('article'/);
  assert.match(of, /Sem oferta válida disponível na grade/);
  assert.match(a, /sobDemanda\) grupo\.replaceChildren/);
  assert.match(a, /q\.value = i\.nome; q\.scrollIntoView/);
  assert.match(a, /fazDe\(lojas\[0\], comuns\)/);
  assert.match(a, /fazDe\(l, diferentes\)/);
  assert.match(a, /Sobra nas categorias com limite/);
});
