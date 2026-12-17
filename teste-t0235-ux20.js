'use strict';
// T-0235/UX20 — leitura nos apps e links: resposta estruturada por loja, preço válido e link seguro.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { criarAppsCasa } = require('./apps-casa');
const LC = require('./links-compra');

const ok = (produto, preco, extra = {}) => ({ loja: 'amazon', produto, preco, frete: null, ...extra });

test('UX20: leitura nos três apps traz sucesso, sem resultado e falha por loja e descarta anúncio inválido', async () => {
  const estado = {};
  const links = LC.criarLinksCompra({ estado, salvarEstado() {} });
  const casa = criarAppsCasa({ estado, links, listar: () => [{ nome: 'Café 500g', estado: 'acabou' }], apps: {
    buscarNaLoja: async (loja) => {
      if (loja === 'amazon') return { loja, produtos: [
        ok('Café Torrado e Moído Pilão 500g', 22.9, { link: 'https://www.amazon.com.br/dp/B0ABCDEF12' }),
        ok('Café com preço quebrado', -1),
        ok('', 10),
        ok('Café sem frete válido', 9, { frete: 'grátis' }),
      ], codigo: null };
      if (loja === 'mercadoLivre') return { loja, produtos: [], codigo: 'login', motivo: 'O app do Mercado Livre pediu para entrar na conta' };
      return { loja, produtos: [], codigo: 'semProduto' };
    },
  } });
  const r = await casa.procurar(['Café 500g'], { estruturado: true });
  const it = r.itens[0];
  assert.equal(it.porLoja.length, 1, 'só anúncio válido entra na comparação');
  assert.equal(it.melhor.produto, 'Café Torrado e Moído Pilão 500g');
  const porLoja = Object.fromEntries(it.lojasResultado.map((l) => [l.loja, l.estado]));
  assert.deepEqual(porLoja, { amazon: 'ok', mercadoLivre: 'falha', shopee: 'sem_resultado' });
  const amz = it.lojasResultado.find((l) => l.loja === 'amazon');
  assert.equal(amz.melhor.preco, 22.9);
  assert.match(it.lojasResultado.find((l) => l.loja === 'mercadoLivre').motivo, /pediu para entrar/);
  // o link direto do anúncio é preservado; a busca só é usada quando não há link real
  const salvo = estado.linksCompra.find((e) => e.loja === 'amazon');
  assert.equal(salvo.tipo, 'produto');
  assert.match(salvo.link, /amazon\.com\.br\/dp\/B0ABCDEF12/);
  assert.equal(salvo.titulo, 'Café Torrado e Moído Pilão 500g');
  assert.equal(salvo.preco, 22.9);
  assert.equal(salvo.frete, null, 'frete desconhecido não vira grátis');
});

test('UX20: sem link direto, a busca na loja é gerada do título real e rotulada como busca', () => {
  const direto = LC.linkDoProduto('amazon', { produto: 'Café Pilão 500g', link: 'https://www.amazon.com.br/dp/B0X' });
  assert.deepEqual(direto, { tipo: 'produto', link: 'https://www.amazon.com.br/dp/B0X' });
  const busca = LC.linkDoProduto('shopee', { produto: 'Café Pilão 500g' });
  assert.equal(busca.tipo, 'busca');
  assert.equal(LC.ehBusca(busca.link), true);
  assert.equal(LC.linkDoProduto('shopee', { produto: '' }), null, 'sem título não inventa link');
  // link de outra loja ou host falso não é aceito como anúncio
  const outro = LC.linkDoProduto('amazon', { produto: 'Café Pilão 500g', link: 'https://shopee.com.br/x' });
  assert.equal(outro.tipo, 'busca');
  assert.equal(LC.urlDaLoja('https://golpe.example.com/amazon.com.br', 'amazon'), null);
  assert.equal(LC.urlDaLoja('http://www.amazon.com.br/dp/B0X', 'amazon'), null);
  assert.equal(LC.urlDaLoja('https://www.amazon.com.br/dp/B0X', 'shopee'), null);
});

test('UX20: gravação de link valida host e loja, rejeita divergência e rotula busca vs produto', () => {
  const estado = {};
  const lc = LC.criarLinksCompra({ estado, salvarEstado() {} });
  assert.equal(lc.salvar({ pedido: 'x', titulo: 'Leite 1L', loja: 'amazon', link: 'https://shopee.com.br/x' }), null);
  assert.equal(lc.salvar({ pedido: 'x', titulo: 'Leite 1L', loja: 'amazon', link: 'http://www.amazon.com.br/s?k=x' }), null);
  assert.equal(lc.salvar({ pedido: 'x', titulo: 'Leite 1L', loja: 'amazon', link: null }), null);
  assert.equal(lc.salvar({ pedido: 'x', titulo: 'Leite 1L', loja: 'desconhecida', link: 'https://www.amazon.com.br/dp/B0' }), null);
  const busca = lc.salvar({ pedido: 'leite', titulo: 'Leite Integral 1L', loja: 'amazon', preco: 5.49, tipo: 'produto', link: 'https://www.amazon.com.br/s?k=Leite' });
  assert.equal(busca.tipo, 'busca', 'link de busca não é rotulado como anúncio direto');
  assert.equal(busca.frete, null);
  assert.equal(lc.colar('https://golpe.example.com/amazon.com.br').ok, false);
  const lista = lc.listar();
  assert.equal(lista[0].lojaNome, 'Amazon');
  assert.equal(lista[0].tipoRotulo, 'link da busca na loja');
});

test('UX20: painel mostra o estado por loja e os nomes padronizados', () => {
  const app = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.match(app, /lojasResultado/);
  assert.match(app, /Mercado Livre/);
  assert.match(app, /preço compatível/);
  assert.match(app, /falha \(/);
  assert.match(app, /Ver busca na loja/);
  assert.match(app, /Ver anúncio/);
});
