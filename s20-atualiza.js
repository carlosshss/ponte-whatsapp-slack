// Atualiza as ofertas conferidas manualmente (12/12) nos itens de mercado. Apagar depois.
const fs = require('fs');
const p = 'estado.json';
fs.copyFileSync(p, 'estado.json.bak-' + Date.now());
const e = JSON.parse(fs.readFileSync(p, 'utf8'));
const M = e.mercadoProd;
const now = Date.now();
const achar = (nome) => (M.itens || []).find((i) => String(i.nome).toLowerCase().includes(nome));

const k = achar('ketchup');
if (k) {
  k.ofertas = [{
    loja: 'Mercado Livre', titulo: 'Ketchup Heinz Tradicional 397g', preco_total: 11.9, preco_unit: 11.9,
    quantidade_total: 1, unidade: 'un', link: 'https://www.mercadolivre.com.br/ketchup-heinz-tradicional-397g/p/MLB18409265',
    similar: false, obs: 'conferido em 12/12',
  }];
  k.ultimoCheck = now; k.busca = { tentativa: now, sucesso: now, erro: '', proxima: now + 86400000 };
  k.filtro = { vieram: 0, outraUnidade: 0, ficaram: 1 };
  console.log('ketchup: oferta do Mercado Livre gravada');
}
const r = achar('racao');
if (r) {
  r.ofertas = [
    { loja: 'Mercado Livre', titulo: 'Ração Golden Premium Especial Gatos Adultos Castrados Carne 10,1kg', preco_total: 158.31, preco_unit: 15.67, quantidade_total: 10.1, unidade: 'kg', link: 'https://www.mercadolivre.com.br/racao-golden-premium-especial-gatos-adultos-castrados-carne-101kg/p/MLB10481561', similar: true, obs: '10,1 kg (similar ao de 15 kg)' },
    { loja: 'Petlove', titulo: 'Ração Origens Carne para Gatos Castrados 10,1kg', preco_total: 169.92, preco_unit: 16.82, quantidade_total: 10.1, unidade: 'kg', link: 'https://www.petlove.com.br/racao-seca-origens-premium-especial-carne-para-gatos-castrados/p', similar: true, obs: '10,1 kg' },
  ].sort((a, b) => a.preco_unit - b.preco_unit);
  r.ultimoCheck = now; r.busca = { tentativa: now, sucesso: now, erro: '', proxima: now + 86400000 };
  r.filtro = { vieram: 0, outraUnidade: 0, ficaram: 2 };
  console.log('racao: 2 similares gravadas');
}
fs.writeFileSync(p, JSON.stringify(e));
