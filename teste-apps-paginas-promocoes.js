'use strict';
// As páginas de promoção da Amazon, do Mercado Livre e da Shopee: o que é lido de cada cartão e quando cada página para.
// Os cartões copiam a estrutura das telas do aparelho em 23/12/2026 (ids, descrições, posições), sem dado de ninguém.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./marketplaces/apps-leitores');
const { criarAppsCelular, LOJAS_APP, PROMOCOES } = require('./marketplaces/apps-celular');

const no = (o) => `<node text="${o.t || ''}" resource-id="${o.id || ''}" package="${o.p || 'x'}" content-desc="${o.d || ''}" clickable="false" bounds="[${o.x || 20},${o.y || 600}][${(o.x || 20) + (o.l || 400)},${(o.y || 600) + (o.a || 60)}]" />`;
const reais = (v) => v.toFixed(2).replace('.', ',');
const CARTAO = {
  amazon: (nome, v, y = 600, { de, prime, entrega = [] } = {}) => [{ y, d: `35% off ${prime ? 'Oferta Exclusiva Prime Com oferta especial' : 'Oferta por tempo limitado Preço da Oferta'}: R$ ${reais(v)} ${de ? `De: R$ ${reais(de)} ` : ''}${nome}` },
    { y: y + 60, id: 'title-B000000000', t: nome }, ...entrega.map((t) => ({ y: y + 90, t }))],
  mercadoLivre: (nome, v, y = 600, { de, antes = [], depois = [] } = {}) => [{ y, id: 'polycard_component', a: 400 }, ...antes.map((t) => ({ y, t })), ...(nome ? [{ y: y + 40, t: nome }] : []),
    ...(de ? [{ y: y + 60, id: 'AndesMoneyAmount', t: `R$[gap_currency]${reais(de)}`, d: `Antes: ${reais(de).replace(',', ' Reais e ')} Centavos` }] : []),
    { y: y + 90, id: 'current amount', d: `${reais(v).replace(',', ' Reais e ')} Centavos` }, ...depois.map((d) => ({ y: y + 120, d }))],
  shopee: (nome, v, y = 600, { de, depois = [] } = {}) => [{ y, t: nome }, ...(de ? [{ y: y + 60, id: 'labelOriginalPrice', t: `R$ ${reais(de)}` }] : []), { y: y + 90, t: 'R$' },
    { y: y + 90, id: 'labelActualPrice', t: reais(v) }, ...depois.map((t) => ({ y: y + 95, t })), { y: y + 100, t: 'Comprar', x: 855 }],
};
const ler = (loja, ...cartoes) => L.lerPromocoes(loja, L.nosDoXml(cartoes.flat().map(no).join('')));
const resumo = (ps) => ps.map((p) => [p.produto, p.preco, p.de, p.frete, p.condicao]);

test('Amazon: preço, preço anterior e entrega; preço do Prime vem marcado; faixa de preço não entra', () => {
  const c = CARTAO.amazon;
  const ps = ler('amazon', c('Café Bom 500g', 19.9, 300, { de: 30, entrega: ['Entrega GRÁTIS:', 'no seu primeiro pedido'] }), c('Arroz Bom 5kg', 24.22, 600, { de: 32.9, prime: true, entrega: ['Entrega GRÁTIS:'] }),
    c('Mesa Infantil', 1453.49, 900, { entrega: ['Entrega R$ 106:'] }), [{ d: 'Preço da Oferta: R$ 10,00 - R$ 20,00 Camiseta Básica' }]);
  assert.deepEqual(resumo(ps), [['Café Bom 500g', 19.9, 30, null, null], ['Arroz Bom 5kg', 24.22, 32.9, 0, 'só para assinante Prime'], ['Mesa Infantil', 1453.49, null, 106, null]],
    '"grátis no seu primeiro pedido" não é frete grátis para quem já é cliente');
  assert.deepEqual(ps.map((p) => p.exclusiva), [false, true, false]);
});
test('Mercado Livre: cupom, parcela e "a partir de" não viram preço nem frete; cartão sem nome fica de fora', () => {
  const c = CARTAO.mercadoLivre;
  const ps = ler('mercadoLivre', c('', 33.04, 200, { de: 43.04 }), c('Amaciante Bom 2 litros', 36.9, 400, { de: 49.9, antes: ['OFERTA IMPERDÍVEL', 'Patrocinado'], depois: ['26% OFF', '40 Reais OFF com Cupom', 'Chegará grátis segunda-feira'] }),
    c('Sabão em Pó Bom 4kg', 41.5, 900, { depois: ['35% OFF no Pix', 'ou 52 Reais e 3 centavos em outros meios', 'Chegará segunda-feira'] }), [{ y: 2164, t: 'Frete', d: 'Frete grátis a partir de R$ 249.0' }]);
  assert.deepEqual(resumo(ps), [['Amaciante Bom 2 litros', 36.9, 49.9, 0, null], ['Sabão em Pó Bom 4kg', 41.5, null, null, 'no Pix']]);
});
test('Shopee: a condição vai com o preço certo e a marca de anúncio sai do nome', () => {
  const c = CARTAO.shopee;
  assert.deepEqual(resumo(ler('shopee', c('0 [Ad] Loção Hidratante Corporal Boa 400ml', 65.99, 300, { de: 189.9, depois: ['com cupom'] }), c('0Pano De Prato Bom Kit Com 10 Peças', 39.89, 700, { de: 49.99 }), c('0Sabonete Líquido Bom Refil 1 litro', 12.5, 1100, { depois: ['no Pix'] }))),
    [['Loção Hidratante Corporal Boa 400ml', 65.99, 189.9, null, 'com cupom'], ['Pano De Prato Bom Kit Com 10 Peças', 39.89, 49.99, null, null], ['Sabonete Líquido Bom Refil 1 litro', 12.5, null, null, 'no Pix']]);
});

/**
 * Loja de mentira: cada página é uma lista de `n` produtos que anda 3 a cada gesto. O link (ou a aba, na Shopee) troca de página.
 * `mais`: a lista cresce com o botão da Amazon. `tela`: { nome da página: xml fixo }, para login, link morto e afins.
 */
function lojaFalsa(loja, { n = {}, padrao = 6, tela = {}, repete = {}, mais = 0, aoVer = () => {} } = {}) {
  const c = { comandos: [], pagina: null, topo: 0, visitas: [], extra: 0, vitrine: null, x: 0 };
  const paginas = PROMOCOES[loja].paginas, qtd = () => (n[c.pagina] ?? padrao) + c.extra;
  const entrar = (nome) => { c.pagina = nome; c.topo = 0; c.extra = 0; c.visitas.push(nome); };
  const abas = () => paginas.map((p, i) => ({ t: p.aba, x: 20 + i * 320 - c.x, l: 190, y: 509 }));
  const botao = { d: 'Ver mais ofertas', x: 40, y: 1951, a: 120, l: 1000 };
  const nosDaTela = () => {
    if (tela[c.pagina]) return tela[c.pagina];
    const cartoes = [];
    for (let i = c.topo; i < Math.min(c.topo + 4, qtd()); i++) { const k = repete[c.pagina] ? i % repete[c.pagina] : i; cartoes.push(...CARTAO[loja](`${c.pagina} produto bom número ${k} com 500g`, 10 + k, 650 + (i - c.topo) * 300)); }
    return [...(loja === 'shopee' ? abas() : []), ...cartoes, ...(mais > c.extra / 5 && c.topo + 4 >= qtd() ? [botao] : [])];
  };
  c.rodar = async (args) => {
    const x = args.join(' '); c.comandos.push(x);
    if (/am start/.test(x)) { const p = paginas.find((q) => !q.aba && x.includes(q.url)); entrar(p ? p.nome : loja === 'shopee' ? 'Mais Populares' : 'vitrine'); return ''; }
    if (/uiautomator dump/.test(x)) { aoVer(c); return '<hierarchy>' + nosDaTela().map((o) => no({ ...o, p: LOJAS_APP[loja].pacote })).join(''); }
    if (x.includes(PROMOCOES[loja].gesto)) c.topo = Math.max(0, Math.min(c.topo + 3, qtd() - 4));
    const t = x.match(/input tap (\d+) (\d+)/);
    if (t) {
      const [tx, ty] = [Number(t[1]), Number(t[2])], em = (o) => tx >= o.x && tx <= o.x + o.l && ty >= o.y && ty <= o.y + (o.a || 60);
      const aba = loja === 'shopee' && abas().find(em);
      if (aba) entrar(aba.t); else if (mais && em(botao)) c.extra += 5;
      else if (c.pagina === 'vitrine') entrar('departamento'); else if (c.pagina === 'departamento') entrar('Limpeza'); else c.errado = x;
    }
    return '';
  };
  c.apps = criarAppsCelular({ rodar: c.rodar, esperar: async () => {} });
  return c;
}
const paradas = (r) => Object.fromEntries(r.paginas.map((p) => [p.nome, p.parou]));

for (const loja of Object.keys(PROMOCOES)) {
  test(`${loja}: lê todas as páginas até o fim, sem tocar em produto, e guarda telas e motivo de cada uma`, async () => {
    const c = lojaFalsa(loja, { padrao: 14 });
    const r = await c.apps.promocoesDaLoja(loja);
    const nomes = PROMOCOES[loja].paginas.map((p) => p.nome);
    assert.equal(r.codigo, null, r.motivo);
    assert.deepEqual(r.paginas.map((p) => [p.nome, p.lidas, p.parou]), nomes.map((x) => [x, 14, 'fim']));
    assert.ok(r.paginas.every((p) => p.telas >= 5 && p.telas <= 7 && p.segundos >= 0), JSON.stringify(r.paginas));
    assert.deepEqual([...new Set(r.produtos.map((p) => p.pagina))], nomes);
    assert.equal(r.produtos.length, 14 * nomes.length);
    assert.equal(c.errado, undefined, 'toque fora da aba');
    if (loja !== 'shopee') assert.ok(!c.comandos.some((x) => /input (tap|text)/.test(x)), 'só link e rolagem');
  });
}
test('limite de telas e lista que só repete: cada página para pelo seu motivo', async () => {
  const c = lojaFalsa('amazon', { padrao: 6, n: { Alimentos: 500, Beleza: 500 }, repete: { Beleza: 8 } });
  const r = await c.apps.promocoesDaLoja('amazon');
  assert.deepEqual(paradas(r), { Alimentos: 'teto', 'Limpeza e cuidados pessoais': 'fim', Bebês: 'fim', Beleza: 'semNovidade' });
  assert.equal(r.paginas[0].telas, PROMOCOES.amazon.paginas[0].telas);
  assert.equal(r.paginas[3].lidas, 8);
});
test('Amazon: no fim da lista, "Ver mais ofertas" traz o resto', async () => {
  const c = lojaFalsa('amazon', { padrao: 6, mais: 2 });
  const r = await c.apps.promocoesDaLoja('amazon');
  assert.deepEqual(r.paginas.map((p) => [p.lidas, p.parou]), Array(4).fill([16, 'fim']));
  assert.equal(c.errado, undefined);
});
test('Mercado Livre: se o link não abre a lista, chega pela vitrine; se nem assim, segue para as outras páginas', async () => {
  const vazia = [{ t: 'Algo deu errado' }];
  const icones = [{ id: 'mkt_prox_store_picture', d: 'Limpeza', x: 400, y: 600, l: 180, a: 180 }];
  const dep = [{ t: 'Ofertas', d: 'Ofertas', y: 1100 }, { t: 'Ver mais', d: 'Ver mais', y: 1105, x: 800, l: 200 }];
  // o link de Limpeza morreu: a primeira visita vem vazia; por toque (visita seguinte) a lista aparece
  const tela = { vitrine: icones, departamento: dep, Limpeza: vazia, Mercearia: vazia };
  const c = lojaFalsa('mercadoLivre', { padrao: 6, tela, aoVer: (l) => { if (l.pagina === 'Limpeza' && l.visitas.filter((v) => v === 'Limpeza').length > 1) delete tela.Limpeza; } });
  const r = await c.apps.promocoesDaLoja('mercadoLivre');
  assert.deepEqual(paradas(r), { Limpeza: 'fim', 'Higiene e cuidados pessoais': 'fim', Bebês: 'fim' });
  assert.equal(r.codigo, 'semCaminho');
  assert.ok(r.parcial && r.motivo && r.produtos.length === 18);
});
test('verificação no meio: para a loja ali, sem abrir mais nada, e devolve o que já tinha lido', async () => {
  const c = lojaFalsa('amazon', { padrao: 6, tela: { 'Limpeza e cuidados pessoais': [{ t: 'Digite os caracteres que você vê abaixo' }] } });
  const r = await c.apps.promocoesDaLoja('amazon');
  assert.equal(r.codigo, 'verificacao');
  assert.equal(r.motivo, 'O app da Amazon pediu uma verificação de segurança');
  assert.deepEqual([r.produtos.length, r.parcial], [6, true]);
  assert.deepEqual(c.visitas, ['Alimentos', 'Limpeza e cuidados pessoais']);
});
test('cede no fim da página, guarda o ponto e retoma sem reler o que terminou', async () => {
  const c = lojaFalsa('amazon', { padrao: 6 }), salvos = [], ponto = { loja: 'amazon', partes: [] };
  const apps = criarAppsCelular({ rodar: c.rodar, esperar: async () => {}, pontos: { ler: () => null, salvar: async (p) => { salvos.push(p.partes.length); } } });
  const a = await apps.promocoesDaLoja('amazon', { ponto, ceder: () => true });
  assert.deepEqual([a.codigo, a.motivo, a.produtos.length], ['cedeu', null, 6]);
  const b = await apps.promocoesDaLoja('amazon', { ponto: JSON.parse(JSON.stringify(ponto)) });
  assert.equal(b.codigo, null);
  assert.equal(b.produtos.length, 24);
  assert.deepEqual(c.visitas, PROMOCOES.amazon.paginas.map((p) => p.nome));
  assert.deepEqual(salvos, [1, 2, 3, 4]);
});
