'use strict';
// T-0235/UX25 — identidade e variantes: reclassificação dos existentes e novos candidatos (A01–A12).
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('./apps-casa');
const M = require('./medida-preco');
const { criarPrecosEstoque } = require('./precos-estoque');

const aceito = (item, titulo) => A.motivoIncompativel(item, titulo) === null;
const recusado = (item, titulo, re) => {
  const m = A.motivoIncompativel(item, titulo);
  assert.ok(m, `deveria recusar: ${JSON.stringify(item)} x ${titulo}`);
  if (re) assert.match(m, re);
};

test('UX25 A01: brinquedo/plástico/Páscoa/molde não é ovo comestível; ovo real passa', () => {
  for (const titulo of ['Ovos de Plástico Kit 12 Ovinhos Caipira', 'Ovo de Páscoa ao Leite 200g', 'Bandeja para Ovos 30 unidades', 'Porta-ovos plástico', 'Ovo de chocolate 100g']) {
    recusado({ nome: 'Ovo' }, titulo, /produto diferente/);
  }
  assert.equal(aceito({ nome: 'Ovo' }, 'Ovos Brancos Tipo A 30 unidades'), true);
  assert.equal(aceito({ nome: 'Ovo' }, 'Ovos Caipiras Vermelhos Dúzia'), true);
  // embalagem plástica de alimento não bane o alimento por si só
  assert.equal(aceito({ nome: 'Feijão 1kg' }, 'Feijão Carioca 1kg Embalagem Plástica'), true);
});

test('UX25 A02: marca Heinz atravessa busca, registro e leitura; Cepera e Arrifana não viram preço', () => {
  recusado({ nome: 'Ketchup 1kg', marca: 'Heinz' }, 'Ketchup Cepera 1,01kg', /marca/);
  recusado({ nome: 'Ketchup 1kg', marca: 'Heinz' }, 'Ketchup Arrifana 1,01kg', /marca/);
  assert.equal(aceito({ nome: 'Ketchup 1kg', marca: 'Heinz' }, 'Ketchup Heinz 1,01kg'), true);
  // integrado: o cadastro do estoque tem Heinz e a leitura do app traz Cepera
  const estoque = [{ nome: 'Ketchup 1kg', marca: 'Heinz', estado: 'acabou' }];
  const estado = { precosEstoque: { migracaoCentavos1512: true, itens: {} } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => estoque, buscar: async () => null });
  P.registrar(estoque[0], { melhor: { loja: 'mercadoLivre', produto: 'Ketchup Cepera 1,01kg', preco: 13.99 }, porLoja: [{ loja: 'mercadoLivre', melhor: { loja: 'mercadoLivre', produto: 'Ketchup Cepera 1,01kg', preco: 13.99 } }], responderam: 1 });
  const r = P.painel()[0];
  assert.equal(r.estadoCotacao, 'sem_resultado');
  assert.equal(r.preco, null);
  assert.match(r.motivo, /marca/);
  assert.equal(estoque[0].marca, 'Heinz', 'cadastro preservado');
});

test('UX25 A03: café solúvel, torrado/moído, grão e cápsula não se misturam', () => {
  recusado({ nome: 'Café' }, 'Nescafé Dolca 40g', /variante indefinida/);
  recusado({ nome: 'Café solúvel em refil' }, 'Café Torrado e Moído 500g', /variante diferente/);
  recusado({ nome: 'Café torrado 500g' }, 'Café em Grãos 500g', /variante diferente/);
  assert.equal(aceito({ nome: 'Café solúvel em refil' }, 'Nescafé Dolca Solúvel 40g'), true, 'título sem refil não prova outra embalagem');
  recusado({ nome: 'Café solúvel em refil' }, 'Café Solúvel Iguaçu Lata 200g', /variante diferente/);
  assert.equal(aceito({ nome: 'Café' }, 'Café Torrado e Moído 500g'), true);
  assert.equal(aceito({ nome: 'Café solúvel em refil' }, 'Café Solúvel 40g Refil'), true);
});

test('UX25 A04: leite em pó ou líquido avalia cada alternativa; pó sem rendimento não vale como líquido', () => {
  const item = { nome: 'Leite em pó ou leite líquido 4l' };
  assert.equal(aceito(item, 'Leite Líquido Integral 4L'), true);
  recusado(item, 'Leite em Pó Integral 400g', /medida|rendimento|produto/);
  assert.equal(aceito(item, 'Leite em Pó Integral 400g Rende 4L'), true);
  recusado(item, 'Leite em pó ou leite líquido 4l', /produto diferente/);
  recusado(item, '', /título ausente/);
});

test('UX25 A05–A08: feijão kit, frango cru/cozido, suco suplemento e sabão pia/máquina', () => {
  recusado({ nome: 'Feijão 1kg' }, 'Kit 2 Feijão Carioca 1kg', /medida|kit/);
  assert.equal(aceito({ nome: 'Feijão 1kg' }, 'Feijão Carioca 1kg'), true);
  recusado({ nome: 'Peito de frango' }, 'Frango Desfiado Cozido 400g', /processado/);
  assert.equal(aceito({ nome: 'Peito de frango' }, 'Peito de Frango Congelado 400g'), true);
  recusado({ nome: 'Suco em pó' }, 'Suplemento Suco Verde 30 doses', /suplemento/);
  recusado({ nome: 'Sabão lava louças líquido' }, 'Sabão Lava Louças em Pó 1kg', /pó/);
  recusado({ nome: 'Sabão lava louças 1kg' }, 'Sabão Lava Louças Máquina Pastilha 1kg', /máquina/);
});

test('UX25 A09–A12: papel, tolerância de ração, saco 100 L e variantes de arroz', () => {
  recusado({ nome: 'Papel higiênico 4 rolos' }, 'Papel Higiênico 96 rolos 20m', /medida|kit|tamanho/);
  recusado({ nome: 'Papel higiênico folha simples 4 rolos' }, 'Papel Higiênico Folha Dupla 4 rolos', /variante/);
  assert.equal(aceito({ nome: 'Ração para cães 10 kg' }, 'Ração Para Cães 10,1 kg'), true);
  recusado({ nome: 'Ração para cães 10 kg' }, 'Ração Para Gatos 10 kg', /produto diferente/);
  assert.equal(aceito({ nome: 'Sacos de lixo 100 L' }, 'Saco de Lixo 100 Litros 75 x 105 cm Suporta até 20 kg (Pacote com 25 Unidades)'), true);
  const u = M.precoPorMedida(23.65, 'Saco de Lixo 100 Litros 75 x 105 cm Suporta até 20 kg (Pacote com 25 Unidades)');
  assert.equal(u.base, 'un'); assert.equal(u.valor, 0.946);
  recusado({ nome: 'Arroz' }, 'Arroz Integral 1kg', /variante/);
  recusado({ nome: 'Arroz Integral 1kg' }, 'Arroz Branco 1kg', /variante/);
  assert.equal(aceito({ nome: 'Arroz 1kg' }, 'Arroz Tipo 1 Subcozido 1kg'), true);
});

test('UX25: revalidação de cotação persistida com variante errada não apaga evidência', () => {
  const agora = Date.now();
  const itens = { cafe: { nome: 'Café', atual: { loja: 'amazon', titulo: 'Nescafé Dolca Solúvel 40g', preco: 6.39, em: agora }, hist: [] } };
  const estoque = [{ nome: 'Café', estado: 'acabou' }, { nome: 'Café solúvel em refil', estado: 'acabou' }];
  const P = criarPrecosEstoque({ estado: { precosEstoque: { migracaoCentavos1512: true, itens } }, salvarEstado() {}, listar: () => estoque, buscar: async () => null });
  const lista = P.painel();
  const cafe = lista.find((i) => i.nome === 'Café');
  assert.equal(cafe.estadoCotacao, 'incompativel');
  assert.equal(cafe.preco, null);
  assert.equal(cafe.precoAnterior, 6.39);
});
