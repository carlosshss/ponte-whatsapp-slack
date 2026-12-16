'use strict';
// Ofertas e preços pelos apps do celular. As telas são gravações reais (testes/telas-apps),
// sem dado pessoal: nenhum teste fala com o celular.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('./marketplaces/apps-leitores');
const M = require('./medida-preco');

const tela = (nome) => L.nosDoXml(fs.readFileSync(path.join(__dirname, 'testes', 'telas-apps', nome + '.xml'), 'utf8'));
const achar = (lista, re) => lista.find((p) => re.test(p.produto));
const AGORA = Date.parse('2026-12-16T15:00:00Z');

test('app do Fort: nome, preço de, preço por, medida e exclusiva do clube', () => {
  const r = L.lerOfertas('fort', tela('fort-ofertas'));
  assert.deepEqual(r.map((p) => [p.produto, p.preco, p.de]), [
    ['Maçã Pink Lady', 8.98, 9.98],
    ['Aguardente 51 Ouro 965ml', 24.9, 27.9],
    ['Vinho Chileno Paso Grande Cab Sauvignon 750ml', 24.9, 29.9],
    ['Absorvente Externo Always Noites Tranquilas Cobertura Seca Com Abas Com 32 Unidades', 17.9, 39.89],
  ]);
  assert.ok(r.every((p) => p.loja === 'fort' && p.exclusiva));
  assert.deepEqual([r[1].quantidade, r[1].medida], [965, 'ml']);
  assert.deepEqual([r[3].quantidade, r[3].medida, r[3].pacote], [32, 'un', 32]);
  assert.equal(achar(L.lerOfertas('fort', tela('fort-ofertas-2')), /Sococo/).preco, 9.9);
  assert.equal(L.lerOfertas('fort', tela('fort-clube')).length, 4);
  assert.deepEqual(L.lerOfertas('fort', tela('fort-abertura')), []);
  assert.deepEqual(L.lerOfertas('fort', tela('fort-escolher-loja')), []);
});

test('app do Catarinão: inclui o que está fora da parte visível e separa de e por', () => {
  const r = L.lerOfertas('catarinao', tela('catarinao-ofertas'));
  assert.equal(r.length, 30);
  assert.deepEqual([r[0].produto, r[0].preco, r[0].de, r[0].quantidade, r[0].medida, r[0].exclusiva], ['Pipoca Ki-pipoca Doce Pc 30g', 1.29, 1.99, 30, 'g', true]);
  assert.equal(achar(r, /Sal Ref\. Zizo Pc 1kg/).preco, 1.79);
  assert.equal(achar(r, /Achoc\. Pirakids/).quantidade, 200);
  const mais = L.lerOfertas('catarinao', tela('catarinao-ofertas-2'));
  assert.equal(mais.length, 50);
  assert.equal(new Set(mais.map((p) => p.produto + p.preco)).size, 50);
  assert.deepEqual(L.lerOfertas('catarinao', tela('catarinao-inicio')), []);
});

test('app do Brasil Atacadista: ofertas exclusivas com a validade do cartão', () => {
  const r = L.lerOfertas('brasilAtacadista', tela('brasilAtacadista-ofertas'), { agora: AGORA });
  assert.deepEqual(r.map((p) => [p.produto, p.preco, p.de, p.validade]), [
    ['Lava Roupas Girando Sol 4Kg Pó', 22.99, 24.99, '20/12'],
    ['Linguiça Sadia 700g Churrasco', 12.99, 15.99, '20/12'],
    ['Maionese Hellmanns 750gr Squeeze', 13.99, 14.99, null],
    ['BEB LACTEA VENEZA 510G BDJA', 2.99, 3.69, null],
  ]);
  assert.ok(r.every((p) => p.exclusiva));
  assert.equal(achar(L.lerOfertas('brasilAtacadista', tela('brasilAtacadista-ofertas-2'), { agora: AGORA }), /Barra Nuts/).validade, '24/12');
});

test('app da Amazon: busca com preço, preço de, kit e frete', () => {
  const r = L.lerBusca('amazon', tela('amazon-busca'));
  assert.equal(r.length, 7);
  const tres = achar(r, /3 Corações Café Torrado e Moído Tradicional/);
  assert.deepEqual([tres.preco, tres.de, tres.frete, tres.kit, tres.quantidade], [22.9, 24.79, 5.93, false, 500]);
  const kit = achar(r, /kit com 03 unidades/);
  assert.deepEqual([kit.preco, kit.frete, kit.kit, kit.pacote, kit.quantidade], [121.5, 0, true, 3, 1500]);
  assert.ok(!/patrocinado/i.test(kit.produto));
  assert.equal(achar(r, /Melitta/).frete, null);
});

test('app do Mercado Livre: busca casa cada preço com o nome do mesmo cartão', () => {
  const r = L.lerBusca('mercadoLivre', tela('mercadoLivre-busca'));
  assert.deepEqual(r.map((p) => [p.produto, p.preco, p.de]), [
    ['Café Caldense 500g - Torrado E Moído - Especial Gourmet', 42.1, 71.7],
    ['Café Pilão Torrado E Moído Extra Forte Vácuo 500g', 24.99, 39.99],
    ['Café Torrado E Moído Pilão Tradicional 500 G TS', 23.9, 36.22],
    ['Café Torrado e Moído a Vácuo Tradicional Pilão Pacote 500g', 24.63, 30.79],
  ]);
});

test('app da Shopee: busca lê preço no Pix e com cupom como condição', () => {
  const r = L.lerBusca('shopee', tela('shopee-busca'));
  assert.equal(r.length, 6);
  assert.deepEqual([r[0].preco, r[0].de], [28.9, 45.9]);
  assert.deepEqual([achar(r, /kit de 5 pacotes/).condicao, achar(r, /kit de 5 pacotes/).pacote], ['no Pix', 5]);
  assert.equal(achar(r, /Alfari/).condicao, 'com cupom');
  assert.ok(r.every((p) => !p.produto.startsWith('!')));
});

test('páginas de promoção das três lojas', () => {
  const a = L.lerPromocoes('amazon', tela('amazon-ofertas'));
  assert.deepEqual([a[0].produto, a[0].preco, a[0].de], ['Whisky Johnnie Walker Red Label, 1L', 74.2, 115.9]);
  const m = L.lerPromocoes('mercadoLivre', tela('mercadoLivre-ofertas'));
  assert.deepEqual(m.map((p) => [p.produto, p.preco]), [
    ['Azeite De Oliva Extra Virgem Cocinero 500ml', 25.58],
    ['Papel Higiênico Familiar Folha Dupla Kit 24 Rolos de 30 m', 35.54],
    ['Leite Uht Integral Italac Edge 1L', 5.52],
  ]);
  const s = L.lerPromocoes('shopee', tela('shopee-ofertas'));
  assert.deepEqual([s.length, s[1].preco, s[1].de], [3, 69.99, 100]);
});

test('tela que pede conta, atualização ou verificação dá o motivo certo e nenhum produto', () => {
  const so = (...t) => L.nosDoXml(t.map((x) => `<node text="${x}" content-desc="" bounds="[0,0][100,100]" />`).join(''));
  const casos = [
    ['shopee', so('Entrar', 'Cadastre-se'), 'O app da Shopee pediu para entrar na conta'],
    ['mercadoLivre', so('Nova versão disponível', 'Atualizar agora'), 'O app do Mercado Livre pediu para atualizar'],
    ['amazon', so('Digite os caracteres que você vê abaixo'), 'O app da Amazon pediu uma verificação de segurança'],
    ['fort', so('Informe seu CPF', 'Continuar'), 'O app do Fort pediu para entrar na conta'],
    ['catarinao', so('Atualize o aplicativo para continuar'), 'O app do Catarinão pediu para atualizar'],
    ['brasilAtacadista', so('Fazer login'), 'O app do Brasil Atacadista pediu para entrar na conta'],
  ];
  for (const [loja, nos, frase] of casos) {
    assert.equal(L.fraseDoMotivo(loja, L.pedidoDaTela(nos)), frase);
    assert.deepEqual(L.NOMES[loja].mercado ? L.lerOfertas(loja, nos) : L.lerBusca(loja, nos), []);
  }
  for (const nome of ['fort-ofertas', 'catarinao-ofertas', 'brasilAtacadista-ofertas', 'amazon-busca', 'mercadoLivre-busca', 'shopee-busca']) assert.equal(L.pedidoDaTela(tela(nome)), null, nome);
});

test('as telas gravadas não trazem dado pessoal', () => {
  const pasta = path.join(__dirname, 'testes', 'telas-apps');
  for (const f of fs.readdirSync(pasta)) {
    const x = fs.readFileSync(path.join(pasta, f), 'utf8');
    assert.ok(!/\d{3}\.\d{3}\.\d{3}-\d{2}|[\w.]+@[\w.]+\.com/.test(x), f);
  }
});

test('tela de escolha do Fort guarda os nomes sem a distância do aparelho', () => {
  const x = fs.readFileSync(path.join(__dirname, 'testes', 'telas-apps', 'fort-escolher-loja.xml'), 'utf8');
  assert.match(x, /Rio do Sul - 255/);
  assert.doesNotMatch(x, /\d(?:[.,]\d+)?\s*km\b/i);
});

test('medida no nome: kg, litro, pacote e kit', () => {
  assert.deepEqual(M.lerMedida('Ketchup Heinz 743g'), { qtd: 743, base: 'g', pacote: null, kit: false });
  assert.deepEqual(M.lerMedida('Lã de aço Assolan 60 g com 8'), { qtd: 60, base: 'g', pacote: 8, kit: false });
  assert.deepEqual(M.lerMedida('Kit com 3 café 500g'), { qtd: 1500, base: 'g', pacote: 3, kit: true });
  assert.deepEqual(M.lerMedida('Água de coco 1,5 L'), { qtd: 1500, base: 'ml', pacote: null, kit: false });
  assert.equal(M.lerMedida('Maçã Pink Lady').base, null);
});
