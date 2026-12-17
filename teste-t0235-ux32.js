'use strict';
// T-0235/UX32 — carrinho de planejamento, entregas/reposição e comparar lojas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarCompras } = require('./compras');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const montar = (estado, estoque) => criarCompras({ estado, salvarEstado() {}, extras: { listaEstoque: () => estoque }, mercado: null, contas: null, navegador: null });

test('UX32: adicionar item associa embalagem do cadastro, unidade explícita e soma em centavos', () => {
  const estado = { compras: { seq: 0, revisao: 1, itens: [], pedidos: [] } };
  const estoque = [{ nome: 'Arroz 1kg', estado: 'acabou', qtdPacote: 1, unPacote: 'kg' }];
  const compras = montar(estado, estoque);
  const r = compras.acao({ acao: 'adicionar', nome: 'Arroz 1kg', qtd: 2, un: 'pacote', revisao: 1 });
  assert.equal(r.ok, true);
  assert.match(r.texto, /Pacote do cadastro: 1 kg/);
  estate: {
    const c = compras.carrinho();
    const item = c.itens[0];
    assert.equal(item.un, 'pacote');
    assert.equal(item.qtdPacote, 1);
    assert.equal(item.unPacote, 'kg');
    assert.equal(item.conteudoTotal, 2);
    assert.equal(item.previsto, null, 'sem oferta é a definir, não zero');
  }
  // oferta em centavos com multiplicação exata
  estado.compras.itens[0].oferta = { loja: 'amazon', nome: 'Arroz 1kg', preco: 1999, leitura: Date.now(), url: 'https://www.amazon.com.br/dp/B0X' };
  const c2 = compras.carrinho();
  assert.equal(c2.itens[0].previsto, 3998);
  assert.equal(c2.subtotal, 3998);
  assert.equal(Number.isInteger(c2.subtotal), true);
});

test('UX32: importar não remove itens por causa de pedidos sem item; repetir não duplica', () => {
  const estado = { compras: { seq: 0, revisao: 1, itens: [], pedidos: [
    { id: 'p1', itens: [], registros: [{ id: 'r1', loja: 'shopee', numero: 'S1', situacao: 'anotado', em: Date.now() }] },
  ] } };
  const estoque = [{ nome: 'Café', estado: 'acabou' }, { nome: 'Arroz', estado: 'acabou' }];
  const compras = montar(estado, estoque);
  const r1 = compras.acao({ acao: 'importar', revisao: 1 });
  assert.equal(r1.ok, true);
  assert.deepEqual(estado.compras.itens.map((i) => i.nome).sort(), ['Arroz', 'Café']);
  const r2 = compras.acao({ acao: 'importar', revisao: estado.compras.revisao });
  assert.match(r2.texto, /Nada novo|não trouxe itens novos/);
  assert.equal(estado.compras.itens.length, 2);
});

test('UX32: tela explica vazio, mostra embalagem e certidão de entrega sem chamar desconhecido de a caminho', () => {
  const a = app();
  for (const texto of ["'Sem itens planejados'", 'Nenhum item planejado: não há custo de reposição enquanto o carrinho estiver vazio.',
    'conteúdo total', 'pacote do cadastro', 'Preço do pacote', 'Unidade do cadastro', 'Adicionar novo item',
    'Quantidade a comprar: ', 'Unidade escolhida']) assert.ok(a.includes(texto), texto);
  const pos = a.slice(a.indexOf('function painelPosCompraP3'), a.indexOf('let planoEdicaoP3'));
  for (const texto of ['Entregas e reposição', 'pedidos registrados', 'sem informação de trânsito', 'Situação desconhecida',
    'sem leitura da loja', 'prazo não informado', 'Ver entregas', 'Última atualização']) assert.ok(pos.includes(texto), texto);
  const cap = a.slice(a.indexOf("dobra('compras-capacidades'"), a.indexOf("secao('pesquisar-lojas'"));
  for (const texto of ['Regras comuns a todas as lojas e diferenças reais', 'Comum a todas:', 'casa-matriz-rolagem', 'casa-matriz', 'Regra'])
    assert.ok(cap.includes(texto), texto);
  const comp = a.slice(a.indexOf("secao('pesquisar-lojas'"), a.indexOf('revisoesDeCompra(c, loja, fazer)'));
  for (const texto of ['Comparar lojas', 'mesma busca e a mesma medida para as três lojas', 'rascunhos.set(\'compras-busca\''])
    assert.ok(comp.includes(texto), texto);
});
