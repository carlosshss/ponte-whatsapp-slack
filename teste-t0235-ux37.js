'use strict';
// T-0235/UX37 — catálogo canônico real e marca: a ficha que a tela mostra é a mesma que valida o preço.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarPainelCasa } = require('./painel-casa');
const { criarPrecosEstoque } = require('./precos-estoque');
const A = require('./apps-casa');
const { ofertasParaCasa, classificarOferta } = require('./ofertas');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const montar = (estoque, vigia = null, preco = null) => {
  const estado = { extras: { estoque }, mercadoProd: { itens: vigia ? [vigia] : [], seq: vigia ? 1 : 0, compras: [] } };
  if (preco) estado.precosEstoque = { migracaoCentavos1512: true, itens: preco };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  return { estado, extras, mercado, painel };
};

test('UX37: estoque sem marca + vigia Heinz recusa Cepera em estoque, preços, ofertas e apps', () => {
  const agora = Date.now();
  const ketchup = { estado: 'acabou' };
  const vigia = { id: 1, nome: 'Ketchup 1kg', marca: 'Heinz', qtd: 1, un: 'kg', ofertas: [], historicoPrecos: [], ultimoCheck: agora };
  const precoCepera = { ketchup: { nome: 'Ketchup 1kg', hist: [], atual: { loja: 'mercadoLivre', titulo: 'Molho Ketchup Tradicional Cepera Frasco 1,01kg', preco: 13.99, em: agora } } };
  const { estado, extras } = montar({ 'Ketchup 1kg': ketchup }, vigia, precoCepera);
  const [item] = extras.listaEstoque();
  assert.equal(item.marca, 'Heinz', 'a ficha canônica usa a marca do vigia quando o estoque não tem marca');
  assert.equal(item.fichaFonte?.marca, 'vigia');
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => extras.listaEstoque(), buscar: async () => null });
  const [p] = P.painel();
  assert.equal(p.estadoCotacao, 'incompativel', 'Cepera não é preço do Ketchup Heinz');
  assert.equal(p.preco, null);
  assert.match(p.motivo, /marca/);
  const of = ofertasParaCasa({ ofertasMercado: { hist: [{ loja: 'Fort Atacadista', produto: 'MOLHO KETCHUP TRADICIONAL CEPERA 1,01KG', preco: 13.99, quando: agora }] } }, extras.listaEstoque(), agora).ofertas[0];
  assert.deepEqual(of.itens, [], 'oferta local não recomenda Cepera para Ketchup Heinz');
  assert.ok(of.itensDetalhe.every((x) => x.grau === 'incompativel'));
  assert.equal(classificarOferta('MOLHO KETCHUP TRADICIONAL CEPERA 1,01KG', item).grau, 'incompativel');
  const produtos = [{ loja: 'mercadoLivre', produto: 'Ketchup Cepera 1,01kg', preco: 13.99 }, { loja: 'amazon', produto: 'Ketchup Heinz 1,01kg', preco: 18.9 }];
  assert.equal(A.melhorPara('Ketchup 1kg', produtos, { item }).produto, 'Ketchup Heinz 1,01kg');
  assert.equal(A.melhorPara('Ketchup 1kg', produtos.slice(0, 1), { item }), null);
});

test('UX37: marca explícita do estoque vence vigia vazio; conflito real não recomenda e pede correção', () => {
  const ok = montar({ 'Ketchup 1kg': { estado: 'acabou', marca: 'Heinz' } }, { id: 1, nome: 'Ketchup 1kg', marca: '', qtd: 1, un: 'kg' });
  const [itemOk] = ok.extras.listaEstoque();
  assert.equal(itemOk.marca, 'Heinz');
  assert.equal(A.motivoIncompativel(itemOk, 'Ketchup Heinz 1,01kg'), null);
  assert.ok(A.motivoIncompativel(itemOk, 'Ketchup Cepera 1,01kg'));
  const conflito = montar({ 'Ketchup 1kg': { estado: 'acabou', marca: 'Heinz' } }, { id: 1, nome: 'Ketchup 1kg', marca: 'Cepera', qtd: 1, un: 'kg' });
  const [item] = conflito.extras.listaEstoque();
  assert.ok(Array.isArray(item.conflitos) && item.conflitos.some((c) => c.campo === 'marca'), 'conflito de marca é explícito');
  assert.match(A.motivoIncompativel(item, 'Ketchup Heinz 1kg'), /conflito/i);
  const P = criarPrecosEstoque({ estado: conflito.estado, salvarEstado() {}, listar: () => conflito.extras.listaEstoque(), buscar: async () => null });
  assert.equal(P.painel()[0].preco, null);
  assert.equal(P.painel()[0].compativel, false);
});

test('UX37: quantidade disponível não vira tamanho de pacote; sem tamanho não inventa 1 un', () => {
  const { extras } = montar({ 'Arroz': { estado: 'tem', qtd: 3, min: 1 } });
  const [item] = extras.listaEstoque();
  assert.equal(item.qtd, 3);
  assert.equal(item.qtdPacote, undefined, 'quantidade disponível não é o conteúdo do pacote');
  assert.equal(A.dadosDoItem(item).qtd, null);
  assert.equal(A.tamanhoServe(item, 'Arroz 1kg'), true, 'sem tamanho cadastrado o item ainda mostra opções para conferir');
});

test('UX37: editar a ficha invalida a cotação sem apagar o histórico e mantém estoque e vigia juntos', () => {
  const agora = Date.now();
  const { estado, extras, mercado, painel } = montar({ 'Ketchup 1kg': { estado: 'acabou', marca: 'Heinz' } }, null,
    { ketchup: { nome: 'Ketchup 1kg', atual: { loja: 'amazon', titulo: 'Ketchup Heinz 1kg', preco: 18.9, em: agora }, hist: [{ dia: '2026-12-15', preco: 17.9, titulo: 'Ketchup Heinz 1kg', loja: 'amazon' }] } });
  const v = mercado.acompanhar('Ketchup 1kg', { marca: 'Heinz', qtd: 1, un: 'kg' });
  const r = painel.acao({ acao: 'editarProduto', id: v.id, nomeAtual: 'Ketchup 1kg', nome: 'Ketchup 1kg', marca: 'Heinz', qtd: '1', un: 'kg' });
  assert.equal(r.ok, true);
  const registro = Object.values(estado.precosEstoque.itens).find((x) => x && /ketchup/i.test(x.nome || ''));
  assert.equal(registro.hist.length, 1, 'histórico preservado');
  assert.equal(registro.atual, undefined, 'cotação antiga invalidada');
  assert.equal(extras.listaEstoque()[0].marca, 'Heinz');
  assert.equal(mercado.listaPainel()[0].marca, 'Heinz');
  assert.equal(estado.mercadoProd.itens[0].nome, 'Ketchup 1kg');
});

test('UX37: item genérico sem variante e tela sem fallback externo', () => {
  const arroz = { nome: 'Arroz' };
  const m = A.motivoIncompativel(arroz, 'Arroz Integral 1kg');
  assert.match(m, /variante/);
  assert.equal(classificarOferta('Arroz Integral 1kg', arroz).grau, 'conferir', 'variante indefinida fica como alternativa a conferir, não como erro do anúncio');
  assert.equal(classificarOferta('Café Solúvel 40g', { nome: 'Café' }).grau, 'conferir');
  const cafe = { nome: 'Café torrado 500g' };
  assert.equal(A.motivoIncompativel(cafe, 'Café Solúvel 500g'), 'variante diferente');
  const leite = { nome: 'Leite em pó ou leite líquido 4l' };
  assert.ok(A.motivoIncompativel(leite, 'Leite em Pó Integral 400g'));
  assert.equal(A.motivoIncompativel(leite, 'Leite em Pó Integral 400g Rende 4L'), null);
  const a = app();
  const trecho = a.slice(a.indexOf('function itemDoEstoque'), a.indexOf('function estoqueDaCasa'));
  assert.doesNotMatch(trecho, /\(vigia && vigia\.marca\)/);
  assert.doesNotMatch(trecho, /vigia\?\.resultado/);
  assert.match(trecho, /e\.conflitos|conflitos/);
  assert.doesNotMatch(trecho, /String\(qtdPacote\)[^\n]*\|\|\s*1/);
});
