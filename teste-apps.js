'use strict';
// T-0235: teste do conector de APPS do celular (Shopee/ML) — parser e faixa de resposta.
// Só lógica: o ADB é mockado; nenhum teste toca no celular de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');

test('Casa R3/R16: o app do celular lê preço (com o formato do ML) e avisa quando pede login', async () => {
  const { criarAppsCompras } = require('./compras-apps');
  const { criarAppsCelular } = require('./marketplaces/apps-celular');
  const apps = criarAppsCelular({ esperar: () => Promise.resolve() });
  const tela = [
    { texto: 'Kit Café Pilão Tradicional Vácuo 500g', desc: '', x: 100, y: 100 },
    { texto: 'R$ 12,90', desc: '', x: 100, y: 300 },
    { texto: 'Arroz Tio João Branco 5kg', desc: '', x: 500, y: 100 },
    { texto: 'R$[space]24[decimals]90', desc: '', x: 500, y: 300 },
  ];
  const p = apps.produtosDaTela(tela);
  assert.deepEqual(p.map((x) => [x.nome, x.preco]), [['Kit Café Pilão Tradicional Vácuo 500g', 1290], ['Arroz Tio João Branco 5kg', 2490]]);
  const fakes = {
    pesquisar: async (loja) => (loja === 'shopee'
      ? { loja, produtos: [{ nome: 'Café Pilão Extra Forte 250g', preco: 1949 }] }
      : { loja, produtos: [], motivo: 'login' }),
    pedidos: async (loja) => ({ loja, itens: [{ nome: 'Kit Café Pilão', situacao: 'a caminho' }] }),
  };
  const c = criarAppsCompras({ apps: fakes });
  const r = await c.precos('cafe pilao', ['shopee', 'mercadoLivre']);
  assert.equal(r[0].produtos.length, 1);
  assert.deepEqual(c.pedidosDeLogin(r), ['mercadoLivre'], 'quem pediu login é avisado, nunca respondido');
  const t = c.textoPrecos(r);
  assert.match(t, /Café Pilão Extra Forte 250g — R\$ 19,49/);
  assert.match(t, /pediu login/);
  const e = await c.entregas(['shopee']);
  assert.equal(e[0].itens[0].situacao, 'a caminho');
});
