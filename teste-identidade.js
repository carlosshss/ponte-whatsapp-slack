'use strict';
// Casa/f01 UX52 — identidade do produto antes de tamanho e preço: o anúncio só vale se for o MESMO tipo
// de produto do item (café x tablete/chocolate sabor café, variantes de arroz, feijão x salgadinho,
// ovo comestível x ovo de plástico, frango cru x cozido/desfiado). Marca e palavra isolada não decidem.
// Dados fictícios; nenhum estado real.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('./apps-casa');
const T = require('./tipo-produto');
const { classificarOferta, encaixaOferta } = require('./ofertas');
const { classificarCotacao, revalidarPrecos } = require('./precos-estoque');

const serve = (item, titulo) => A.motivoEstruturado({ nome: item }, titulo) === null;
const naoServe = (item, titulo) => A.motivoEstruturado({ nome: item }, titulo) !== null;
// A mesma decisão de identidade em todos os consumidores que decidem "é o mesmo produto".
function todosRecusam(item, titulo) {
  assert.ok(T.outroTipo(item, titulo), `outroTipo deveria recusar: ${item} x ${titulo}`);
  assert.ok(A.motivoEstruturado({ nome: item }, titulo), `motivoEstruturado deveria recusar: ${item} x ${titulo}`);
  assert.equal(A.casaProduto(item, titulo), false, `casaProduto deveria recusar: ${item} x ${titulo}`);
  assert.equal(classificarOferta(titulo, { nome: item }).grau, 'incompativel', `oferta deveria ser incompatível: ${item} x ${titulo}`);
  assert.equal(encaixaOferta(titulo, item), false, `encaixaOferta(texto) deveria recusar: ${item} x ${titulo}`);
  assert.equal(encaixaOferta(titulo, { nome: item }), false, `encaixaOferta(item) deveria recusar: ${item} x ${titulo}`);
}

test('identidade: café não é tablete, barra, bombom nem mistura com sabor de café', () => {
  for (const titulo of ['Tablete Café 5G Cacau Show', 'Tablete de café 5g', 'Barra de Café 20g', 'Bombom sabor café 100g', 'Café em Pó Tablete 5g', 'Chocolate sabor café 90g']) {
    todosRecusam('Café', titulo);
  }
  assert.ok(T.outroTipo('Café', 'Café com leite cappuccino 200g'), 'mistura cappuccino não é o café genérico');
});

test('identidade: café de verdade continua aceito (torrado e moído, solúvel, refil, lata, marca)', () => {
  assert.equal(serve('Café torrado e moído 500g', 'Café Torrado e Moído Pilão 500g Vácuo'), true);
  assert.equal(serve('Café', 'Café Pilão Tradicional 500g'), true, 'marca com a palavra café é café');
  assert.equal(serve('Café', 'Pilão Café Extra Forte 500g'), true);
  assert.equal(serve('Café', 'Café Cacau Show 500g'), true, 'marca não bloqueia o café');
  assert.equal(serve('Café solúvel', 'Café Solúvel Nescafé 200g'), true);
  assert.equal(serve('Café solúvel refil', 'Café Solúvel Nescafé Refil 140g'), true);
  assert.equal(serve('Café refil', 'Café Pilão Refil 400g'), true);
  assert.equal(serve('Café lata 500g', 'Café 3 Corações Lata 500g'), true);
  assert.equal(serve('Café em grão 500g', 'Café em Grãos Pilão 500g'), true);
  assert.equal(A.casaProduto('Café torrado e moído', 'Café Pilão Torrado e Moído 500g'), true);
  assert.equal(T.outroTipo('Café', 'Café Pilão Tradicional 500g'), null);
});

test('identidade: café genérico não aceita solúvel/refil/cápsula/mistura como equivalente', () => {
  for (const titulo of ['Café Solúvel Granulado 200g', 'Café Pilão Refil 400g', 'Café com leite cappuccino 200g']) assert.ok(T.outroTipo('Café', titulo), titulo);
});

test('identidade: arroz de variantes diferentes nunca é o mesmo item', () => {
  // item com variante explícita só aceita a própria variante
  assert.equal(serve('Arroz parboilizado 1 kg', 'Arroz Parboilizado Tio Fulano 1kg'), true);
  for (const titulo of ['Arroz Integral 1kg', 'Arroz Arbóreo 1kg', 'Arroz Carnaroli 1kg', 'Arroz Basmati 1kg', 'Arroz Agulhinha 1kg', 'Arroz Vermelho 1kg', 'Arroz Preto 1kg']) {
    assert.equal(serve('Arroz parboilizado 1 kg', titulo), false, titulo);
    assert.equal(classificarOferta(titulo, { nome: 'Arroz parboilizado 1 kg' }).grau === 'mesma_embalagem', false, titulo);
  }
  assert.equal(serve('Arroz integral 1 kg', 'Arroz Parboilizado 1kg'), false);
  assert.equal(serve('Arroz arbóreo 1 kg', 'Arroz Branco 1kg'), false);
  // cadastro sem variedade: qualquer variedade exige conferir, nunca confirma
  for (const titulo of ['Arroz Parboilizado 1kg', 'Arroz Arbóreo 1kg', 'Arroz Integral 1kg', 'Arroz Carnaroli 1kg', 'Arroz Basmati 1kg', 'Arroz Agulhinha 1kg']) {
    assert.equal(serve('Arroz 1 kg', titulo), false, `não confirma ${titulo}`);
    assert.equal(A.motivoEstruturado({ nome: 'Arroz 1 kg' }, titulo)?.tipo, 'variante_indefinida', titulo);
    assert.equal(classificarOferta(titulo, { nome: 'Arroz 1 kg' }).grau, 'conferir', titulo);
  }
  assert.equal(serve('Arroz 1 kg', 'Arroz Camil Tipo 1 1kg'), true, 'sem variedade no anúncio e no cadastro');
});

test('identidade: feijão não é salgadinho, snack nem biscoito sabor feijão', () => {
  for (const titulo of ['Salgadinho sabor feijão 1kg', 'Snack de Feijão 100g', 'Biscoito de feijão 80g']) todosRecusam('Feijão 1 kg', titulo);
  assert.equal(serve('Feijão 1 kg', 'Feijão Carioca Camil 1kg'), true);
  assert.equal(serve('Feijão preto', 'Feijão Preto Camil 1kg'), true);
});

test('identidade: ovo de chocolate, de plástico ou de brinquedo não é ovo', () => {
  for (const titulo of ['Ovo de chocolate 150g', 'Ovo de plástico decorativo 12 un', 'Ovo plástico 12 un', 'Ovos Plásticos 12 un', 'Ovo de borracha anti-stress']) todosRecusam('Ovos 12 un', titulo);
  assert.equal(serve('Ovos 12 un', 'Ovos Brancos Tipo A 12 un'), true);
  assert.equal(serve('Ovo', 'Ovos Caipiras Vermelhos Dúzia'), true);
  assert.equal(serve('Feijão 1kg', 'Feijão Carioca 1kg Embalagem Plástica'), true, 'embalagem plástica não bane o alimento');
});

test('identidade: frango cozido/desfiado não é frango cru e vice-versa', () => {
  for (const [item, titulo] of [['Frango', 'Frango cozido desfiado 500g'], ['Frango cru', 'Frango cozido 1kg'], ['Frango cozido', 'Frango cru 1kg'],
    ['Frango desfiado', 'Frango cru 1kg'], ['Frango desfiado', 'Frango in natura 1kg'], ['Frango cozido', 'Frango fresco inteiro 1kg']]) {
    todosRecusam(item, titulo);
    assert.ok(T.outroTipo(item, titulo), `${item} x ${titulo}`);
    assert.ok(naoServe(item, titulo), `${item} x ${titulo}`);
  }
  assert.equal(serve('Frango 1 kg', 'Frango inteiro congelado 1kg'), true);
  assert.equal(serve('Frango cozido', 'Frango cozido desfiado 500g'), true);
});

test('identidade: o histórico é preservado e a cotação errada não vira preço atual', () => {
  const em = Date.parse('2026-12-17T20:00:00Z');
  const P = { itens: { cafe: { nome: 'Café', atual: { titulo: 'Tablete Café 5G Cacau Show', preco: 2.89, loja: 'amazon', em },
    hist: [{ titulo: 'Tablete Café 5G Cacau Show', preco: 2.89, em }, { titulo: 'Café Pilão Torrado e Moído 500g', preco: 22.5, em }] } } };
  revalidarPrecos(P, () => [{ nome: 'Café' }]);
  const r = P.itens.cafe;
  assert.equal(r.hist.length, 2, 'nada é apagado');
  assert.equal(r.hist[0].compativel, false);
  assert.equal(r.hist[1].compativel, true);
  assert.equal(r.atual.compativel, false);
  const st = classificarCotacao({ nome: 'Café' }, r, em + 60000);
  assert.equal(st.estado, 'incompativel');
  assert.equal(st.precoUsavel, false);
});

test('identidade: embalagem, quantidade ou corte antes do alimento não faz dele "ingrediente"', () => {
  const casos = [['Café', 'Pacote de Café Pilão 500g'], ['Café', 'Pó de café Melitta 500g'], ['Peito de frango', 'Filé de peito de frango 1kg'],
    ['Ovos', 'Dúzia de ovos brancos'], ['Ovos', 'Meia dúzia de ovos caipiras'], ['Arroz', 'Saco de arroz 5kg'], ['Leite', 'Caixa de leite integral 12x1L'],
    ['Feijão', 'Fardo de feijão 10x1kg'], ['Ovos', 'Bandeja de ovos 30 un'], ['Ovos', 'Cartela de ovos 12 un'], ['Café', 'Lata de café 500g'],
    ['Coxa e sobrecoxa', 'Coxa e sobrecoxa de frango 1kg'], ['Asa de frango', 'Asa de frango 1kg'], ['Café refil', 'Refil de café 400g']];
  for (const [item, titulo] of casos) {
    assert.equal(T.outroTipo(item, titulo), null, `outroTipo: ${item} x ${titulo}`);
    assert.equal(A.casaProduto(item, titulo), true, `casaProduto: ${item} x ${titulo}`);
    // "meia dúzia" tem posição própria na oferta em texto (pendência da etapa 4)
    if (!/^Meia/.test(titulo)) assert.equal(encaixaOferta(titulo, item), true, `encaixaOferta: ${item} x ${titulo}`);
  }
});

test('identidade: ingrediente de verdade continua recusado e a regra é uma só', () => {
  for (const [item, titulo] of [['Arroz', 'Macarrão de arroz 500g'], ['Arroz', 'Bolacha de arroz 100g'], ['Feijão', 'Salgadinho sabor feijão 100g'],
    ['Ovos', 'Macarrão com ovos 500g'], ['Feijão', 'Kit feijoada com feijão preto 1kg'], ['Ovos', 'Bandeja para ovos 30 unidades'], ['Ovos', 'Bandeja de plástico 30 un'],
    ['Ovos', 'Porta-ovos plástico'], ['Café', 'Bolo de café 400g'],
    ['Frango', 'Filé de peito de frango 1kg'], ['Frango', 'Peito de frango 1kg'], ['Frango', 'Coxa e sobrecoxa de frango 1kg'], ['Frango', 'Asa de frango 1kg'], ['Frango', 'Sassami de frango 500g']]) {
    assert.ok(T.outroTipo(item, titulo), `outroTipo: ${item} x ${titulo}`);
    assert.equal(A.casaProduto(item, titulo), false, `casaProduto: ${item} x ${titulo}`);
    assert.equal(encaixaOferta(titulo, item), false, `encaixaOferta: ${item} x ${titulo}`);
  }
  assert.equal(T.ingredienteNoTitulo('cafe', 'Pacote de Café Pilão 500g'), false);
  assert.equal(T.ingredienteNoTitulo('arroz', 'Bolacha de arroz'), true);
  // sem cópia da regra em apps-casa.js
  assert.doesNotMatch(require('node:fs').readFileSync(require('node:path').join(__dirname, 'apps-casa.js'), 'utf8'), /depoisDeLigacao/);
});

test('L04: lista mista conserva os vencedores, o histórico e o universo da cobertura', t => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const estoque = ['Café', 'Café solúvel refil', 'Arroz 1 kg'].map(nome => ({ nome, estado: 'acabou', quantidade: 0 }));
  const P = require('./precos-estoque').criarPrecosEstoque({ estado: {}, listar: () => estoque, agora: () => now });
  const titulos = ['Café torrado e moído 500g', 'Café solúvel refil 50g', 'Arroz Teste 1kg'];
  for (const [i, item] of estoque.entries()) {
    const bom = { produto: titulos[i], preco: 11 + i, frete: 0, loja: 'amazon' };
    const candidatos = [{ ...bom, produto: 'Tablete Café 5G Cacau Show', preco: 2.89 },
      { ...bom, produto: 'Kit 2 ' + bom.produto, kit: true, preco: 4 },
      { ...bom, frete: null, preco: 6 }, bom];
    const melhor = A.melhorPara(item.nome, candidatos, { item });
    assert.equal(melhor.produto, bom.produto);
    assert.equal(melhor.preco, bom.preco);
    P.registrar(item, { melhor }, i === 2 ? now - 3 * 86400000 : now);
  }
  const lista = P.painel(), whatsapp = P.textoLista();
  const cobertura = () => require('./contagem-casa').contagemCasa({ estoque, precosDaLista: P.painel(), agora: now }).precos;
  assert.equal(cobertura().anteriores, 1);
  assert.equal(cobertura().confirmados, 0);
  assert.equal(new Set(lista.map(x => x.nome)).size, 3);
  assert.doesNotMatch(whatsapp, /Tablete|2,89/);
  assert.equal(cobertura().aConfirmar, 2);
  const arroz = estoque[2];
  P.registrar(arroz, { melhor: { produto: titulos[2], preco: 13, frete: 0, loja: 'amazon' } });
  assert.equal(cobertura().confirmados, 1);
  assert.equal(cobertura().soma, 3);
  assert.equal(P.painel().find(x => x.nome === arroz.nome).preco, 13);
  assert.match(P.textoLista(), /Arroz.*13,00/);
});

test('L08: café em grãos sem especificação pede conferência e chocolate é recusado', () => {
  assert.equal(T.outroTipo('Café', 'Café em grãos 500g'), null);
  assert.equal(classificarOferta('Café em grãos 500g', { nome: 'Café' }).estado, 'confirmar_medida');
  todosRecusam('Café', 'Chocolate em tablete sabor café');
});
test.todo('L08: tablete de lava-louças é pastilha de lava-louças', () => {
  assert.equal(serve('Pastilha para lava-louças', 'Tablete Lava Louças Finish 60un'), true);
});
