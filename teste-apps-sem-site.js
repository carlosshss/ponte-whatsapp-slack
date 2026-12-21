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
  // Decisão do dono (21/12/2026, "Mesma regra"): frete conhecido (Amazon, grátis) vem antes de frete desconhecido (Mercado Livre)
  assert.ok(texto.indexOf('Amazon') < texto.indexOf('Mercado Livre'), 'frete conhecido primeiro, como no ranking');
  assert.match(texto, /Salvei no painel, em Casa › Links para comprar\.$/);
  assert.doesNotMatch(texto, /carrinho/);
  assert.deepEqual(estado.linksCompra.map((e) => [e.loja, e.tipo, e.origem, e.situacao]), [['amazon', 'busca', 'whatsapp', 'aberto'], ['mercadoLivre', 'produto', 'whatsapp', 'aberto']]);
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

const { criarCompras } = require('./compras');
/** Navegador que falha se qualquer coisa for chamada: nenhum caminho de compras pode abrir o site. */
function navegadorProibido() {
  const chamadas = [];
  const nav = new Proxy({}, { get: (_, nome) => { if (nome === 'then') return undefined; return (...a) => { chamadas.push(nome); throw new Error('o site não pode ser usado: ' + String(nome)); }; } });
  return { nav, chamadas };
}
function comprasSemSite(extra = {}) {
  const estado = {};
  const { apps, termos } = appsFalsos(LEITE);
  const links = LC.criarLinksCompra({ estado });
  const casa = criarAppsCasa({ estado, apps, links });
  const { nav, chamadas } = navegadorProibido();
  const compras = criarCompras({ estado, salvarEstado() {}, navegador: nav, procurarNosApps: (t, o) => casa.procurar(t, o), ...extra });
  return { estado, compras, chamadas, termos };
}

test('compras sem site: carrinho, mais barato, três lojas, foto e rotinas não chamam o navegador', async () => {
  const mercado = { listaPainel: () => [], lerFoto: async () => ({ ehProduto: true, produto: 'Leite integral', marca: 'Piracanjuba', quantidade: 1, unidade: 'L' }) };
  const { estado, compras, chamadas, termos } = comprasSemSite({ mercado });
  assert.equal(compras.siteDasLojas(), false);
  assert.ok(!compras.capacidades().some((l) => l.id === 'google'), 'Google Shopping não é fonte de preço no modo apps');
  const carrinho = await compras.comandoAoVivo('poe no carrinho da amazon leite 1l', 'põe no carrinho da Amazon leite 1L', 'avisos:dono');
  assert.match(carrinho, new RegExp(LC.FRASE_CARRINHO.replace(/[.;]/g, '\\$&')));
  assert.match(carrinho, /link da busca na loja: https:\/\/www\.amazon\.com\.br\/s\?k=/);
  assert.deepEqual([...new Set(termos.map((t) => t[0]))], ['amazon'], 'só a Amazon, que ele citou');
  const barato = await compras.comandoAoVivo('o mais barato na amazon leite 1l', 'o mais barato na Amazon leite 1L', 'avisos:dono');
  assert.match(barato, /Amazon: R\$ 5,49/);
  assert.doesNotMatch(barato, /carrinho/);
  termos.length = 0;
  const tres = await compras.comandoAoVivo('pesquisar leite 1l nas tres lojas', 'pesquisar leite 1L nas três lojas', 'avisos:dono');
  assert.deepEqual(termos.map((t) => t[0]).sort(), ['amazon', 'mercadoLivre', 'shopee']);
  assert.match(tres, /Mercado Livre: R\$ 4,99[^\n]*\n {3}link do produto: /);
  assert.match(tres, /Salvei no painel, em Casa › Links para comprar\./);
  const foto = await compras.amazonDaFoto({}, 'coloca no carrinho', 'meu:foto');
  assert.match(foto, /^Vi na foto: Leite integral Piracanjuba 1l/);
  assert.equal(foto.split(LC.FRASE_CARRINHO).length, 2);
  assert.ok(estado.linksCompra.some((e) => e.origem === 'foto'));
  const painel = await compras.buscarAoVivo('leite 1L', 'painel:abc');
  assert.equal(painel.pelosApps, true);
  assert.match(painel.textoApps, /link/);
  assert.ok(estado.linksCompra.some((e) => e.origem === 'painel'));
  assert.deepEqual(await compras.acompanharPedidosNaLoja(), []);
  assert.deepEqual(await compras.rotinaSessoes(), []);
  assert.equal(await compras.amazonPrecos('leite'), null);
  assert.deepEqual(chamadas, [], 'o navegador nunca foi chamado');
  assert.ok(!estado.compras?.itens?.length, 'nada entrou em carrinho nenhum');
});

test('compras sem site: carrinho externo, checkout, cupom, sessão e oferta ao vivo respondem com a frase simples', async () => {
  const { compras, chamadas } = comprasSemSite();
  const frase = 'Por enquanto a Ponte não mexe no carrinho das lojas. Use o link salvo.';
  for (const [nome, args] of [['inspecionarCarrinho', ['amazon', 'painel:x']], ['planejarSincronizacao', ['a', 'amazon', 'painel:x']], ['sincronizarCarrinho', ['a', 'amazon', 'painel:x']],
    ['reconciliarCarrinhoExterno', ['amazon', 'painel:x']], ['prepararCheckoutConferido', ['a', 'amazon', 'painel:x']], ['consultarCuponsExternos', ['amazon', 'painel:x']],
    ['planejarCupom', ['amazon', 'painel:x', 'CUPOM10']], ['executarCupom', ['amazon', 'painel:x']], ['planejarEdicaoExterna', ['amazon', 'painel:x']],
    ['executarEdicaoExterna', ['amazon', 'painel:x']], ['consultarCondicoesExternas', ['amazon', 'painel:x']], ['compararCestaExterna', ['amazon', 'painel:x', '89160-000']],
    ['conferirOfertaAoVivo', ['a'.repeat(24), 'painel:x']], ['verificarRevisao', ['a', 'painel:x']]]) {
    const r = await compras[nome](...args);
    assert.equal(r.ok, false, nome);
    assert.equal(r.texto, frase, nome);
  }
  assert.equal((await compras.verificarSessao('amazon')).texto, frase);
  assert.equal(await compras.amazonCarrinho(['leite'], 'avisos:x'), frase);
  assert.equal(compras.carrinho('painel:x').siteDasLojas, false);
  assert.deepEqual(chamadas, []);
});

test('compras sem site: sem a busca dos apps, carrinho responde sem pôr nada', async () => {
  const { nav, chamadas } = navegadorProibido();
  const compras = criarCompras({ estado: {}, salvarEstado() {}, navegador: nav });
  assert.match(await compras.comandoAoVivo('poe leite no carrinho', 'põe leite no carrinho', 'avisos:dono'), /^Não ponho no carrinho por enquanto/);
  assert.deepEqual(chamadas, []);
});

test('ponte: sem as rotinas que abriam o site; compras procura nos apps e os apps guardam os links', () => {
  const fonte = require('node:fs').readFileSync(require('node:path').join(__dirname, 'ponte.js'), 'utf8');
  assert.doesNotMatch(fonte, /'acompanhar-pedidos-loja'|'sessoes-lojas'|acompanharPedidosNaLoja\(|rotinaSessoes\(/);
  assert.match(fonte, /procurarNosApps: \(termos, opcoes\) => \(appsCasa \? appsCasa\.procurar\(termos, opcoes\)/);
  assert.match(fonte, /links: require\('\.\/links-compra'\)\.criarLinksCompra\(\{ estado, salvarEstado \}\)/);
  assert.doesNotMatch(fonte, /siteDasLojas: true/, 'o site continua desligado por padrão');
});

test('painel: Links para comprar (Abrir, Comprei, Descartar, colar) e operações de carrinho com a frase simples', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { once } = require('node:events');
  const { criarPainel, hashSenha } = require('./painel');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-links-'));
  fs.writeFileSync(path.join(base, 'painel-senha.json'), JSON.stringify(hashSenha('senha-de-teste-123')));
  fs.cpSync(path.join(__dirname, 'painel-web'), path.join(base, 'painel-web'), { recursive: true });
  const estado = { extras: { estoque: {}, gastos: [] } };
  const { nav, chamadas } = navegadorProibido();
  const compras = criarCompras({ estado, salvarEstado() {}, navegador: nav });
  const casa = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {} });
  LC.criarLinksCompra({ estado }).salvar({ pedido: 'leite', titulo: 'Leite Integral 1L', loja: 'amazon', preco: 5.49, tipo: 'busca', link: 'https://www.amazon.com.br/s?k=Leite%20Integral%201L', origem: 'whatsapp' });
  const painel = criarPainel({ base, estado, salvarEstado() {}, log() {}, opcoes: null, extras: null, mercado: null, financas: null, tiposAvisos: {}, host: '127.0.0.1', porta: 0, compras, casa });
  const srv = painel.iniciar();
  if (!srv.listening) await once(srv, 'listening');
  const url = 'http://127.0.0.1:' + srv.address().port;
  try {
    const r0 = await fetch(url + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha: 'senha-de-teste-123' }) });
    const cookie = String(r0.headers.get('set-cookie')).split(';')[0];
    const { csrf } = await fetch(url + '/api/sessao', { headers: { cookie } }).then((x) => x.json());
    const post = (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { cookie, 'x-csrf': csrf, 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
      .then(async (x) => ({ status: x.status, corpo: await x.json() }));
    const [l] = casa.dados().linksCompra;
    assert.equal(l.link, 'https://www.amazon.com.br/s?k=Leite%20Integral%201L', 'Abrir leva ao link salvo');
    assert.equal(l.tipoRotulo, 'link da busca na loja');
    let r = await post('/api/acao', { acao: 'linkMarcar', id: l.id, situacao: 'comprei' });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    assert.match(r.corpo.texto, /Estoque e gastos não mudam/);
    assert.equal(estado.linksCompra[0].situacao, 'comprei');
    assert.deepEqual(estado.extras, { estoque: {}, gastos: [] });
    r = await post('/api/acao', { acao: 'linkMarcar', id: l.id, situacao: 'descartado' });
    assert.equal(estado.linksCompra[0].situacao, 'descartado');
    r = await post('/api/acao', { acao: 'linkColar', link: 'https://produto.mercadolivre.com.br/MLB-999-fone', produto: 'fone de ouvido' });
    assert.equal(r.status, 200);
    assert.equal(estado.linksCompra.at(-1).loja, 'mercadoLivre');
    r = await post('/api/acao', { acao: 'linkColar', link: 'https://exemplo.com/x' });
    assert.equal(r.status, 400);
    for (const [rota, corpo] of [['/api/compras/carrinho-externo', { loja: 'amazon' }], ['/api/compras/checkout-assistido', { loja: 'amazon', pedido: 'aaaaaaaaaa' }],
      ['/api/compras/cupom-externo', { acao: 'planejar', loja: 'amazon', codigo: 'CUPOM10' }], ['/api/compras/cupons-externos', { loja: 'amazon' }],
      ['/api/compras/frete', { id: 'a'.repeat(16), cep: '89160-000' }], ['/api/compras/sessao', { loja: 'amazon' }], ['/api/compras/sincronizar', { acao: 'reconciliar', loja: 'amazon' }]]) {
      r = await post(rota, corpo);
      assert.equal(r.status, 409, rota);
      assert.equal(r.corpo.erro, 'Por enquanto a Ponte não mexe no carrinho das lojas. Use o link salvo.', rota);
    }
    const carrinho = await fetch(url + '/api/compras', { headers: { cookie } }).then((x) => x.json());
    assert.equal(carrinho.siteDasLojas, false, 'o painel esconde os botões do site');
    assert.deepEqual(chamadas, []);
  } finally { srv.close(); fs.rmSync(base, { recursive: true, force: true }); }
});

test('painel web: seção Links para comprar com Abrir, Comprei, Descartar, filtros e colar; botões do site só com o site ligado', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.match(app, /secao\('links-compra', 'Links para comprar'/);
  for (const t of ["linkExterno(l.link, l.tipo === 'produto' ? 'Abrir anúncio'", "botao('Comprei'", "botao('Descartar'", "'links-loja', 'select'", "'links-situacao', 'select'", "acao: 'linkColar'", "'salvo em ' + diaMesDe("])
    assert.ok(app.includes(t), t);
  for (const t of ['c.siteDasLojas ? carrinhosExternos(c)', 'c.siteDasLojas ? painelCestasP3(c)', 'c.siteDasLojas ? painelSincronizacao(p,c)', "c.siteDasLojas && p.podeAutorizar && p.exigeConferencia ? botao('Conferir anúncios ao vivo'",
    'if (!painelCompras?.dados?.siteDasLojas) return null;']) assert.ok(app.includes(t), t);
});

test('produto acompanhado no preço-alvo: o aviso leva o link salvo; nem Claude nem página da loja são consultados', async () => {
  const enviados = [], estado = {}, proibidas = [];
  const links = LC.criarLinksCompra({ estado });
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, links,
    claude: async () => { proibidas.push('claude'); return '{"ofertas":[]}'; },
    consultarPagina: async (u) => { proibidas.push(u); return ''; },
    enviar: async (t) => { enviados.push(t); return true; },
    buscarNosApps: async () => ({ responderam: 3, melhor: { loja: 'amazon', produto: 'Café Pilão 500g', preco: 15, frete: 0 } }) });
  const item = mercado.acompanhar('Café 500g', { alvo: '20', qtd: 500, un: 'g' });
  for (let i = 0; i < 100 && !enviados.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(item.ofertas[0].link, 'https://www.amazon.com.br/s?k=Caf%C3%A9%20Pil%C3%A3o%20500g');
  assert.equal(enviados.length, 1);
  assert.match(enviados[0], /Atingiu o preço-alvo/);
  assert.match(enviados[0], /link da busca na loja: https:\/\/www\.amazon\.com\.br\/s\?k=/);
  assert.match(enviados[0], /Salvei no painel, em Casa › Links para comprar\./);
  assert.deepEqual(estado.linksCompra.map((e) => [e.loja, e.origem, e.preco]), [['amazon', 'leitura automática', 15]]);
  assert.deepEqual(proibidas, []);
});

test('vigia de link: página de loja não é lida; o link vai para o painel', async () => {
  const os = require('node:os'), lidas = [];
  const estado = {};
  const extras = require('./extras').criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => true,
    consultarPagina: async (u) => { lidas.push(u); return '<span>R$ 10,00</span>'; } });
  const r = await extras.comando('vigia https://www.amazon.com.br/dp/b0abcdef12 50', 'vigia https://www.amazon.com.br/dp/B0ABCDEF12 50');
  assert.match(r, /^Por enquanto não leio o site das lojas\. Salvei o link no painel, em Casa › Links para comprar\./);
  assert.equal(estado.linksCompra[0].link, 'https://www.amazon.com.br/dp/B0ABCDEF12');
  // vigia antigo de loja, de antes do pedido: a rotina não lê mais a página
  estado.extras.vigias.push({ id: 99, url: 'https://produto.mercadolivre.com.br/MLB-1-x', alvo: 20 });
  assert.equal(extras.conferirVigia(99), true);
  await new Promise((ok) => setTimeout(ok, 20));
  assert.deepEqual(lidas, []);
});

// As 17 recusas do item 3 (d4dc908): continuam sem ir para os apps.
const RECUSAS_ITEM3 = ['busca a Maria', 'busca as crianças na escola', 'busca o Pedro no aeroporto', 'busca minha mãe', 'procura o Carlos',
  'acha meu celular', 'acha a nota do mercado', 'acha o documento do carro', 'procura o comprovante', 'procura a nota fiscal',
  'procura o rastreio', 'busca a encomenda', 'procura a receita de bolo', 'pesquisa remédio pra dor de cabeça',
  'quanto custa o conserto da geladeira', 'quanto sai a passagem pra SP', 'quanto custa o frete'];

test('palavra de serviço ou documento só barra quando não há palavra de produto antes', () => {
  const { pedidoDePreco } = require('./apps-casa');
  assert.equal(RECUSAS_ITEM3.length, 17);
  const viram = { 'quanto custa tênis de corrida': 'tênis de corrida', 'preço da escova de dente de viagem': 'escova de dente de viagem',
    'procura livro de receitas mais barato': 'livro de receitas', 'quanto custa bloco de notas': 'bloco de notas', 'quanto custa kit viagem': 'kit viagem' };
  for (const [frase, termo] of Object.entries(viram)) assert.equal(pedidoDePreco(frase), termo, frase);
  for (const frase of [...RECUSAS_ITEM3, 'quanto custa a corrida até o centro', 'quanto sai a passagem pra SP', 'quanto custa a consulta', 'acha meu pedido',
    'busca as crianças na escola', 'procura minha mãe no aeroporto']) assert.equal(pedidoDePreco(frase), null, frase);
});

test('pesquisar: produto vai para os apps (ou pergunta antes); receita, notícia e "na internet" seguem para a internet', () => {
  const { pesquisaDeProduto } = require('./apps-casa');
  const tipo = (c) => pesquisaDeProduto(c).tipo;
  for (const c of ['procura cerveja', 'procura pilha AA', 'pesquisa air fryer', 'cerveja', 'fone de ouvido', 'geladeira']) assert.ok(['produto', 'talvez'].includes(tipo(c)), c);
  assert.deepEqual(pesquisaDeProduto('preço da air fryer na Amazon'), { tipo: 'produto', termo: 'air fryer', lojas: ['amazon'] });
  assert.equal(tipo('arroz 5kg'), 'produto');
  assert.equal(tipo('preço de cerveja'), 'produto');
  // preço de produto nunca vai para a internet, mesmo em pergunta ou com "quero" na frente
  for (const c of ['pesquisa preço do pneu?', 'pesquisar preço de arroz?', 'preço da air fryer?', 'quanto custa o arroz?', 'quero pesquisar preço de sabão']) assert.equal(tipo(c), 'produto', c);
  assert.deepEqual(pesquisaDeProduto('pesquisa preço do pneu?').termo, 'pneu');
  assert.deepEqual(pesquisaDeProduto('preço da air fryer na Amazon?'), { tipo: 'produto', termo: 'air fryer', lojas: ['amazon'] });
  for (const c of ['procura a receita de bolo', 'receita de bolo', 'remédio pra dor de cabeça', 'closet modular na internet', 'notícias de hoje', 'o que é air fryer',
    'como trocar pneu', 'previsão do tempo', 'cotação do dólar']) assert.equal(tipo(c), 'internet', c);
  for (const frase of RECUSAS_ITEM3) assert.notEqual(tipo(frase), 'produto', frase);
});

function agenteDeTeste(estado, buscas) {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-apps-agente-'));
  const ditas = [], enquetes = [];
  // Claude falso: anota a pesquisa na internet sem sair do aparelho
  const falso = path.join(pasta, 'claude-falso'), marcas = path.join(pasta, 'pesquisas.txt');
  fs.writeFileSync(falso, '#!/bin/sh\ncat >> "' + marcas + '"\necho \'{"result":"Resultado da web: https://exemplo.com.br"}\'\n', { mode: 0o755 });
  const ag = require('./agente').criarAgente({
    cfg: { claudeCaminho: falso, contatos: [], agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async (t) => { ditas.push(String(t)); return true; }, enquete: async (t, o) => { enquetes.push([t, o]); return true; } },
    perguntar: async () => false, opcaoChat: () => false, contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    armazenamentoConversa: require('./contexto-direto-disco').criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
    procurarNosApps: async (termos, opcoes) => { buscas.push([termos, opcoes]); return 'cerveja, o melhor de cada loja:\n• Amazon: R$ 3,99. Cerveja X 350ml\n   link da busca na loja: https://www.amazon.com.br/s?k=Cerveja%20X%20350ml\nSalvei no painel, em Casa › Links para comprar.'; },
  });
  const pesquisas = () => { try { return fs.readFileSync(marcas, 'utf8'); } catch { return ''; } };
  return { ag, ditas, enquetes, pesquisas, fechar: () => fs.rmSync(pasta, { recursive: true, force: true }) };
}

test('agente: "pesquisar" um produto sem sinal pergunta Sim/Não; "sim" busca nos apps; com sinal busca direto', async () => {
  const estado = {}, buscas = [];
  const x = agenteDeTeste(estado, buscas);
  try {
    await x.ag.executarAcao({ acao: 'pesquisar', consulta: 'cerveja' });
    assert.deepEqual(buscas, [], 'sem certeza, ainda não busca');
    assert.equal(estado.perguntaPrecoApps.termo, 'cerveja');
    const pergunta = [...x.enquetes.map((e) => e[0] + ' ' + e[1].join('/')), ...x.ditas].join('\n');
    assert.match(pergunta, /Quer o preço de \*cerveja\* nos apps das lojas\?/);
    const respostas = [];
    await x.ag.pedidoLivre('sim', async (t) => { respostas.push(String(t)); return true; });
    for (let i = 0; i < 100 && !respostas.length; i++) await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(buscas.map((b) => b[0]), [['cerveja']]);
    assert.match(respostas.join('\n'), /Salvei no painel/);
    assert.equal(estado.perguntaPrecoApps, undefined);
    // com sinal (preço na frase, loja citada): direto nos apps, na loja que ele citou
    await x.ag.executarAcao({ acao: 'pesquisar', consulta: 'preço da air fryer na Amazon' });
    assert.deepEqual(buscas.at(-1), [['air fryer'], { origem: 'whatsapp', lojas: ['amazon'] }]);
    assert.equal(x.pesquisas(), '', 'nada foi pesquisado na internet');
  } finally { x.fechar(); }
});

test('agente: "não" à pergunta e "receita de bolo" seguem para a pesquisa na internet, sem os apps', async () => {
  const estado = {}, buscas = [];
  const x = agenteDeTeste(estado, buscas);
  try {
    await x.ag.executarAcao({ acao: 'pesquisar', consulta: 'pilha AA' });
    assert.equal(estado.perguntaPrecoApps.termo, 'pilha AA');
    const respostas = [];
    await x.ag.pedidoLivre('não', async (t) => { respostas.push(String(t)); return true; });
    for (let i = 0; i < 100 && !respostas.length; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(estado.perguntaPrecoApps, undefined);
    assert.match(x.pesquisas(), /Pesquise na internet: pilha AA/);
    await x.ag.executarAcao({ acao: 'pesquisar', consulta: 'receita de bolo' });
    assert.match(x.pesquisas(), /Pesquise na internet: receita de bolo/);
    assert.deepEqual(buscas, []);
  } finally { x.fechar(); }
});

module.exports = { appsFalsos, LEITE, navegadorProibido, RECUSAS_ITEM3 };
