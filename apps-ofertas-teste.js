'use strict';
const { criarAppsCelular } = require('./marketplaces/apps-celular');
(async () => {
  const apps = criarAppsCelular({});
  const r = await apps.ofertasDoApp('brasilAtacadista');
  console.log('ofertas lidas:', r.ofertas.length);
  console.log(JSON.stringify(r.ofertas.slice(0, 8), null, 1));
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
