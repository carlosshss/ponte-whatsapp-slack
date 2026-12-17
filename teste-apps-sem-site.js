'use strict';
// Pedido do dono, 17/12/2026: tudo pelos apps do celular, sem site e sem carrinho das lojas;
// a Ponte manda o link e guarda no painel (Casa › Links para comprar).
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./links-compra');

test('links: link do produto quando o app mostra um, senão busca da loja com o título exato', () => {
  assert.deepEqual(LC.linkDoProduto('amazon', { produto: 'Leite X 1L', link: 'https://www.amazon.com.br/dp/B0ABCDEF12' }),
    { tipo: 'produto', link: 'https://www.amazon.com.br/dp/B0ABCDEF12' });
  assert.deepEqual(LC.linkDoProduto('shopee', { produto: 'Pilha AA', compartilhar: 'Olha isso na Shopee! https://s.shopee.com.br/abc123' }),
    { tipo: 'produto', link: 'https://s.shopee.com.br/abc123' });
  // link de outra loja ou de busca não vale como link do produto
  assert.equal(LC.linkDoProduto('amazon', { produto: 'Leite Piracanjuba Integral 1L', link: 'https://shopee.com.br/x-i.1.2' }).tipo, 'busca');
  assert.deepEqual(LC.linkDoProduto('amazon', { produto: 'Leite  Piracanjuba Integral 1L' }),
    { tipo: 'busca', link: 'https://www.amazon.com.br/s?k=Leite%20Piracanjuba%20Integral%201L' });
  assert.equal(LC.linkDoProduto('mercadoLivre', { produto: 'Leite Integral 1 L' }).link, 'https://lista.mercadolivre.com.br/Leite-Integral-1-L');
  assert.equal(LC.linkDoProduto('shopee', { produto: 'Leite 1L' }).link, 'https://shopee.com.br/search?keyword=Leite%201L');
  assert.equal(LC.linkDoProduto('fort', { produto: 'Leite' }), null);
});

test('links: o mesmo produto na mesma loja atualiza preço e data e guarda o preço antigo; limite de 200', () => {
  let t = Date.parse('2026-12-17T12:00:00Z'), gravou = 0;
  const estado = {};
  const lc = LC.criarLinksCompra({ estado, salvarEstado: () => gravou++, agora: () => t });
  const a = lc.salvar({ pedido: '2 litros de leite', titulo: 'Leite Integral 1L', loja: 'amazon', preco: 5.49, tipo: 'busca', link: LC.linkDoProduto('amazon', { produto: 'Leite Integral 1L' }).link, origem: 'whatsapp' });
  assert.equal(a.situacao, 'aberto');
  t += 3600000;
  const b = lc.salvar({ pedido: '2 Litros de Leite', titulo: 'Leite Integral 1L', loja: 'amazon', preco: 4.99, tipo: 'busca', link: a.link, origem: 'painel' });
  assert.equal(b.id, a.id);
  assert.equal(estado.linksCompra.length, 1);
  assert.equal(b.preco, 4.99);
  assert.equal(b.atualizadoEm, t);
  assert.deepEqual(b.historico.map((h) => h.preco), [5.49]);
  lc.salvar({ pedido: '2 litros de leite', titulo: 'Leite 1L', loja: 'shopee', preco: 6, tipo: 'busca', link: 'https://shopee.com.br/search?keyword=Leite%201L' });
  assert.equal(estado.linksCompra.length, 2, 'outra loja é outra entrada');
  assert.equal(lc.salvar({ pedido: 'x', loja: 'amazon', link: 'http://inseguro' }), null);
  for (let i = 0; i < 205; i++) lc.salvar({ pedido: 'item ' + i, titulo: 'Item ' + i, loja: 'amazon', preco: 1, tipo: 'busca', link: 'https://www.amazon.com.br/s?k=item' + i });
  assert.equal(estado.linksCompra.length, LC.LIMITE);
  assert.ok(!estado.linksCompra.some((e) => e.id === a.id), 'os mais antigos saem');
  assert.ok(gravou > 0);
});

test('links: Comprei e Descartar só marcam; colar link à mão; filtros', () => {
  const estado = { extras: { estoque: { leite: { qtd: 1 } } }, gastos: [] };
  const lc = LC.criarLinksCompra({ estado, agora: () => 1000 });
  const e = lc.salvar({ pedido: 'café', titulo: 'Café Pilão 500g', loja: 'mercadoLivre', preco: 19.9, tipo: 'busca', link: 'https://lista.mercadolivre.com.br/Café-Pilão-500g' });
  assert.equal(lc.marcar(e.id, 'comprei').ok, true);
  assert.equal(lc.listar({ situacao: 'comprei' }).length, 1);
  assert.deepEqual(estado.extras.estoque, { leite: { qtd: 1 } });
  assert.deepEqual(estado.gastos, []);
  assert.equal(lc.marcar(e.id, 'pago').ok, false);
  assert.equal(lc.marcar('nao-existe', 'descartado').ok, false);
  const c = lc.colar('https://www.amazon.com.br/dp/B0ABCDEF12?ref=x', 'Fone de ouvido');
  assert.equal(c.ok, true);
  assert.equal(c.entrada.loja, 'amazon');
  assert.equal(c.entrada.tipo, 'colado');
  assert.equal(c.entrada.origem, 'painel');
  assert.equal(lc.colar('https://golpe.example.com/amazon.com.br').ok, false);
  assert.deepEqual(lc.listar({ loja: 'amazon' }).map((x) => x.tipoRotulo), ['link colado por você']);
  assert.equal(lc.listar({ loja: 'mercadoLivre' })[0].lojaNome, 'Mercado Livre');
  assert.match(LC.linhaDoLink(e), /^Mercado Livre: R\$ 19,90\. Café Pilão 500g\n {3}link da busca na loja: https:/);
});

const { criarAppsCasa } = require('./apps-casa');
/** Apps falsos: cada loja devolve o que a tabela manda; nada fala com o celular. */
function appsFalsos(tabela) {
  const termos = [];
  return { termos, apps: { buscarNaLoja: async (loja, termo) => { termos.push([loja, termo]); return { loja, produtos: (tabela[loja] || []).map((p) => ({ loja, ...p })) }; } } };
}
const LEITE = {
  amazon: [{ produto: 'Leite Integral Piracanjuba 1L', preco: 5.49, frete: 0 }],
  mercadoLivre: [{ produto: 'Leite Integral Italac 1L', preco: 4.99, frete: null, link: 'https://produto.mercadolivre.com.br/MLB-123-leite' }],
  shopee: [],
};

test('apps: o melhor de cada loja com o link, salvo no painel; o tipo do link é dito', async () => {
  const estado = {};
  const { apps } = appsFalsos(LEITE);
  const links = LC.criarLinksCompra({ estado, agora: () => Date.parse('2026-12-17T12:00:00Z') });
  const casa = criarAppsCasa({ estado, apps, links });
  const texto = await casa.procurar(['leite 1L']);
  assert.match(texto, /Mercado Livre: R\$ 4,99.*Italac.*\n {3}link do produto: https:\/\/produto\.mercadolivre\.com\.br\/MLB-123-leite/);
  assert.match(texto, /Amazon: R\$ 5,49.*frete grátis\. Leite Integral Piracanjuba 1L\n {3}link da busca na loja: https:\/\/www\.amazon\.com\.br\/s\?k=Leite%20Integral%20Piracanjuba%201L/);
  assert.ok(texto.indexOf('Mercado Livre') < texto.indexOf('Amazon'), 'o mais barato primeiro');
  assert.match(texto, /Salvei no painel, em Casa › Links para comprar\.$/);
  assert.doesNotMatch(texto, /carrinho/);
  assert.deepEqual(estado.linksCompra.map((e) => [e.loja, e.tipo, e.origem, e.situacao]), [['mercadoLivre', 'produto', 'whatsapp', 'aberto'], ['amazon', 'busca', 'whatsapp', 'aberto']]);
  // de novo: atualiza, não duplica
  await casa.procurar(['leite 1L'], { origem: 'painel' });
  assert.equal(estado.linksCompra.length, 2);
});

test('apps: pedido de carrinho não põe nada, manda o link e diz uma vez que não põe no carrinho', async () => {
  const estado = {};
  const { apps, termos } = appsFalsos(LEITE);
  const links = LC.criarLinksCompra({ estado });
  const casa = criarAppsCasa({ estado, apps: { ...apps, adicionarAoCarrinho: () => { throw new Error('não pode'); } }, links });
  const texto = await casa.procurar(['leite 1L'], { carrinho: true, lojas: ['amazon'] });
  assert.deepEqual(termos.map((t) => t[0]), ['amazon']);
  assert.equal(texto.split(LC.FRASE_CARRINHO).length, 2, 'a frase aparece uma vez');
  assert.match(texto, /link da busca na loja: https:\/\/www\.amazon\.com\.br\/s\?k=/);
  assert.equal(estado.linksCompra.length, 1);
});

module.exports = { appsFalsos, LEITE };
