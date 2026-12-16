'use strict';
// Protótipo rápido do conector de apps (rodar no S20): node apps-prototipo.js pesquisar shopee "cafe pilao"
const { criarAppsCelular } = require('./marketplaces/apps-celular');
(async () => {
  const apps = criarAppsCelular({ log: console.log });
  const [acao = 'pesquisar', loja = 'shopee', ...resto] = process.argv.slice(2);
  console.log('adb disponivel:', await apps.disponivel());
  const r = acao === 'pedidos' ? await apps.pedidos(loja) : await apps.pesquisar(loja, resto.join(' ') || 'cafe pilao');
  console.log(JSON.stringify({ loja: r.loja, motivo: r.motivo, produtos: (r.produtos || r.itens || []).slice(0, 8), tela: (r.tela || []).slice(0, 15) }, null, 1));
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
