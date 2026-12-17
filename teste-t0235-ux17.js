'use strict';
// T-0235/UX17 — cotação persistida é revalidada contra o cadastro vigente antes de virar preço.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarPrecosEstoque, revalidarPrecos } = require('./precos-estoque');

function montar(itens, estoque, extra = {}) {
  const estado = { precosEstoque: { migracaoCentavos1512: true, itens } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => estoque, buscar: async () => null, ...extra });
  return { estado, P };
}
const agora = Date.now();

test('UX17: anúncio de outro produto, marca errada, processado, suplemento e kit não viram preço', () => {
  const itens = {
    ovo: { nome: 'Ovo', atual: { loja: 'mercadoLivre', titulo: 'Macarrão Com Ovos Espaguete Barilla 500g', preco: 4.8, em: agora, link: 'https://www.mercadolivre.com.br/x' }, hist: [] },
    ketchup: { nome: 'Ketchup 1kg', atual: { loja: 'shopee', titulo: 'Ketchup Arrifana 1kg', preco: 12.5, em: agora }, hist: [] },
    frango: { nome: 'Peito de frango', atual: { loja: 'amazon', titulo: 'Frango Desfiado Cozido Vapza 400g', preco: 27.98, em: agora }, hist: [] },
    suco: { nome: 'Suco em pó', atual: { loja: 'amazon', titulo: 'Suco Verde com Psyllium 30 Doses', preco: 170.9, em: agora }, hist: [] },
    papel: { nome: 'Papel higiênico 4 rolos', atual: { loja: 'shopee', titulo: 'Papel Higiênico 96 rolos 20m', preco: 124.1, em: agora }, hist: [] },
    cafe: { nome: 'Café 500g', atual: { loja: 'shopee', titulo: 'Café Kit 2 x 500g', preco: 28.72, em: agora }, hist: [] },
  };
  const estoque = [
    { nome: 'Ovo', estado: 'acabou' }, { nome: 'Ketchup 1kg', marca: 'Heinz', estado: 'acabou' },
    { nome: 'Peito de frango', estado: 'acabou' }, { nome: 'Suco em pó', estado: 'acabou' },
    { nome: 'Papel higiênico 4 rolos', estado: 'acabou' }, { nome: 'Café 500g', estado: 'acabou' },
  ];
  const { P } = montar(itens, estoque);
  const lista = P.painel();
  for (const i of lista) {
    assert.equal(i.preco, null, i.nome + ' não pode expor preço');
    assert.equal(i.estadoCotacao, 'incompativel', i.nome);
    assert.equal(i.compativel, false, i.nome);
    assert.equal(i.dado, 'incompativel', i.nome);
    assert.doesNotMatch(i.situacao, /Preço encontrado/);
  }
  const ovo = lista.find((i) => i.nome === 'Ovo');
  assert.match(ovo.situacao, /Produto incompatível/);
  assert.equal(ovo.link, '', 'produto incompatível não fornece link de compra');
  assert.equal(P.planoMensal().itens.every((i) => i.preco === null), true, 'plano não usa preço incompatível');
  assert.doesNotMatch(P.textoLista(), /R\$ 4,80|R\$ 12,50|R\$ 27,98|R\$ 170,90|R\$ 124,10|R\$ 28,72/);
});

test('UX17: registro com loja definida e regra antiga é reclassificado sem apagar histórico e entra na fila', () => {
  const itens = { ovo: { nome: 'Ovo', atual: { loja: 'mercadoLivre', titulo: 'Macarrão Com Ovos 500g', preco: 4.8, em: agora }, hist: [{ dia: '2026-12-16', em: agora, preco: 4.5, titulo: 'Macarrão Com Ovos 500g' }] } };
  const { estado, P } = montar(itens, [{ nome: 'Ovo', estado: 'acabou' }]);
  const r = estado.precosEstoque.itens.ovo;
  assert.equal(r.atual.compativel, false);
  assert.equal(r.atual.motivoIncompativel, 'produto diferente');
  assert.equal(r.atual.preco, 4.8, 'o valor antigo fica como evidência, não é destruído');
  assert.equal(r.revalidacaoPendente, true);
  assert.equal(r.proxima, 0, 'entra na fila normal de nova leitura');
  assert.equal(r.hist.length, 1, 'histórico preservado');
  assert.equal(r.hist[0].compativel, false);
  assert.equal(estado.precosEstoque.revalidacao.versao, 'ux17');
  // idempotente: rodar de novo não muda nem duplica
  assert.equal(revalidarPrecos(estado.precosEstoque, () => [{ nome: 'Ovo', estado: 'acabou' }], () => {}), false);
  const [p] = P.painel();
  assert.equal(p.preco, null);
  assert.equal(p.precoAnterior, 4.8);
});

test('UX17: falha posterior mantém o preço apenas como anterior e mudança de cadastro invalida', () => {
  const itens = {
    cafe: { nome: 'Café 500g', atual: { loja: 'amazon', titulo: 'Café Torrado 500g', preco: 22.9, frete: 0, em: agora }, hist: [], erro: 'O celular não respondeu' },
    ketchup: { nome: 'Ketchup 1kg', atual: { loja: 'amazon', titulo: 'Ketchup Heinz 1kg', preco: 18.9, em: agora }, hist: [] },
  };
  let marca = 'Heinz';
  const estado = { precosEstoque: { migracaoCentavos1512: true, itens } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'Café 500g', estado: 'acabou' }, { nome: 'Ketchup 1kg', marca, estado: 'acabou' }], buscar: async () => null });
  let [cafe, ket] = P.painel();
  assert.equal(cafe.estadoCotacao, 'anterior');
  assert.equal(cafe.preco, 22.9, 'estimativa explícita ainda pode ser mostrada');
  assert.match(cafe.situacao, /Preço anterior/);
  assert.doesNotMatch(cafe.situacao, /Preço encontrado/);
  assert.equal(ket.estadoCotacao, 'compativel');
  assert.equal(ket.preco, 18.9);
  marca = 'Arrifana';
  ket = P.painel().find((i) => i.nome === 'Ketchup 1kg');
  assert.equal(ket.estadoCotacao, 'incompativel');
  assert.equal(ket.preco, null, 'mudar a marca do cadastro invalida a cotação antiga sem apagar o histórico');
});
