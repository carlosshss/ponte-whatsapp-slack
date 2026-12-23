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
    ['Lava Roupas Girando Sol 4Kg Pó', 22.99, 24.99, '2026-12-20'],
    ['Linguiça Sadia 700g Churrasco', 12.99, 15.99, '2026-12-20'],
    ['Maionese Hellmanns 750gr Squeeze', 13.99, 14.99, null],
    ['BEB LACTEA VENEZA 510G BDJA', 2.99, 3.69, null],
  ]);
  assert.ok(r.every((p) => p.exclusiva));
  assert.equal(achar(L.lerOfertas('brasilAtacadista', tela('brasilAtacadista-ofertas-2'), { agora: AGORA }), /Barra Nuts/).validade, '2026-12-24');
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
    ['catarinao', so('Olá Carlos!', 'Atualização necessária', 'Atualize o', 'Clube Catarinão Super', 'para continuar utilizando o aplicativo.', 'Atualizar', 'Sair'), 'O app do Catarinão pediu para atualizar'], // tela real de 23/12/2026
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

test('casamento do item com o anúncio aceita alternativas e não confunde utensílio com alimento', () => {
  const { casaProduto, melhorPara } = require('./apps-casa');
  assert.equal(casaProduto('Ovo', 'Cozedor de Ovos Aquecedor Portátil para até 7 Ovos Elétrico 220V'), false);
  assert.equal(casaProduto('Sabão roupas líquido refil', 'Brilhante Sabão Liquido Limpeza Total Refil 900 Ml'), true);
  assert.equal(casaProduto('Leite em pó ou leite líquido 4l', 'Leite Integral Italac 4L'), true);
  assert.equal(casaProduto('Leite em pó ou leite líquido 4l', 'Leite UHT Integral Italac 1L'), false);
  const prods = [{ loja: 'amazon', produto: 'Leite em Pó Integral Piracanjuba 25kg', preco: 1089 },
    { loja: 'shopee', produto: 'Leite em Pó Integral Piracanjuba 400g', preco: 18.9 },
    { loja: 'mercadoLivre', produto: 'Leite Integral Italac 4L', preco: 19.9 }];
  assert.equal(melhorPara('Leite em pó ou leite líquido 4l', prods).produto, 'Leite Integral Italac 4L');
});

// Celular de mentira: guarda os comandos e devolve a tela gravada da vez.
function celularFalso(telas, { pacote } = {}) {
  const comandos = [];
  let i = 0;
  const xml = (nome) => fs.readFileSync(path.join(__dirname, 'testes', 'telas-apps', nome + '.xml'), 'utf8').replace(/package="[^"]*"/g, `package="${pacote}"`);
  const rodar = async (args) => {
    const c = args.join(' ');
    comandos.push(c);
    if (/screen_brightness_mode$/.test(c) && /get/.test(c)) return '1\n';
    if (/screen_brightness$/.test(c) && /get/.test(c)) return '77\n';
    if (/uiautomator dump/.test(c)) { const t = telas[Math.min(i++, telas.length - 1)]; return t.startsWith('<') ? t : xml(t); }
    return '';
  };
  return { comandos, rodar };
}
const { criarAppsCelular, LOJAS_APP } = require('./marketplaces/apps-celular');
const semEspera = () => Promise.resolve();

test('leitura acende no brilho mínimo e termina na tela inicial, apagada, com o brilho de antes', async () => {
  const c = celularFalso(['amazon-busca'], { pacote: LOJAS_APP.amazon.pacote });
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).buscarNaLoja('amazon', 'café 500g');
  assert.equal(r.motivo, null);
  assert.equal(r.produtos.length, 7);
  const onde = (re) => c.comandos.findIndex((x) => re.test(x));
  assert.ok(onde(/screen_brightness 1$/) < onde(/KEYCODE_WAKEUP/), 'o brilho baixa antes de acender');
  assert.deepEqual(c.comandos.slice(-4).map((x) => x.replace(/^shell /, '')), ['input keyevent HOME', 'input keyevent SLEEP', 'settings put system screen_brightness 77', 'settings put system screen_brightness_mode 1']);
  assert.ok(c.comandos.some((x) => x.includes("https://www.amazon.com.br/s?k=caf%C3%A9%20500g")));
  assert.ok(!c.comandos.some((x) => /input (tap|text)/.test(x)), 'nas lojas não há toque nem digitação');
});

test('busca nas lojas dos marketplace ordena pelo menor preço', async () => {
  const casos = [
    ['amazon', 'amazon-busca', 'https://www.amazon.com.br/s?k=caf%C3%A9%20500g&s=price-asc-rank'],
    ['mercadoLivre', 'mercadoLivre-busca', 'https://lista.mercadolivre.com.br/caf%C3%A9%20500g_OrderId_PRICE'],
    ['shopee', 'shopee-busca', 'https://shopee.com.br/search?keyword=caf%C3%A9%20500g&sortBy=price&order=asc'],
  ];
  for (const [loja, tela, url] of casos) {
    const c = celularFalso([tela], { pacote: LOJAS_APP[loja].pacote });
    const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).buscarNaLoja(loja, 'café 500g');
    assert.equal(r.motivo, null, loja);
    assert.ok(c.comandos.some((x) => x.includes(url)), loja + ': ' + url);
  }
});

test('erro no meio da leitura também apaga a tela', async () => {
  const comandos = [];
  const rodar = async (args) => {
    const x = args.join(' '); comandos.push(x);
    if (/am start/.test(x)) throw new Error('caiu');
    if (/get system screen_brightness_mode/.test(x)) return '1';
    if (/get system screen_brightness/.test(x)) return '77';
    return '';
  };
  const r = await criarAppsCelular({ rodar, esperar: semEspera }).buscarNaLoja('shopee', 'café');
  assert.equal(r.motivo, 'O celular não respondeu');
  assert.ok(comandos.includes('shell input keyevent SLEEP'));
});

test('celular reiniciado: o adb muda o nome do aparelho e a leitura acha o que está ligado', async () => {
  const comandos = [];
  let falhou = false;
  const rodar = async (args) => {
    const x = args.join(' '); comandos.push(x);
    if (args[0] === 'devices') return 'List of devices attached\nemulator-5554\tdevice product:t2sxxx model:SM_G996B\n\n';
    if (!falhou) {
      falhou = true;
      const e = new Error("Command failed: adb -s 127.0.0.1:5555 shell settings get system screen_brightness_mode\nadb: device '127.0.0.1:5555' not found\n");
      e.stderr = e.message; throw e;
    }
    if (/get system screen_brightness_mode/.test(x)) return '1\n';
    if (/get system screen_brightness$/.test(x)) return '77\n';
    if (/uiautomator dump/.test(x)) return fs.readFileSync(path.join(__dirname, 'testes', 'telas-apps', 'amazon-busca.xml'), 'utf8');
    return '';
  };
  const logs = [];
  const r = await criarAppsCelular({ rodar, esperar: semEspera, log: (m) => logs.push(m) }).buscarNaLoja('amazon', 'café');
  assert.equal(r.motivo, null);
  assert.ok(r.produtos.length > 0);
  assert.ok(comandos.includes('devices'));
  assert.ok(logs.some((m) => /emulator-5554/.test(m)));
});

test('Fort: escolhe a loja de Rio do Sul, abre Promoções e rola sem repetir ofertas', async () => {
  const c = celularFalso(['fort-abertura', 'fort-escolher-loja', 'fort-inicio', 'fort-ofertas', 'fort-ofertas', 'fort-ofertas-2', 'fort-ofertas-2'], { pacote: LOJAS_APP.fort.pacote });
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, agora: () => AGORA }).lerMercado('fort');
  assert.equal(r.motivo, null);
  assert.deepEqual(c.comandos.filter((x) => /input tap/.test(x)), ['shell input tap 540 1283', 'shell input tap 540 1126', 'shell input tap 370 2134', 'shell input tap 145 357', 'shell input tap 573 2134']);
  assert.equal(new Set(r.produtos.map((p) => p.produto)).size, r.produtos.length);
  assert.ok(r.produtos.some((p) => /Sococo/.test(p.produto)));
});

test('a rolagem do mercado para no limite de segurança mesmo com ofertas novas a cada tela', async () => {
  let n = 0;
  const comandos = [];
  const rodar = async (args) => {
    const x = args.join(' '); comandos.push(x);
    if (/uiautomator dump/.test(x)) { n++; return `<hierarchy><node text="" content-desc="Guia 1 de 3" package="${LOJAS_APP.brasilAtacadista.pacote}" bounds="[0,100][500,200]" /><node text="" content-desc="Produto numero ${n} 500g&#10;R$ 9,99&#10;R$ 7,99" package="${LOJAS_APP.brasilAtacadista.pacote}" bounds="[0,600][500,900]" /></hierarchy>`; }
    return /get system/.test(x) ? '1' : '';
  };
  const r = await criarAppsCelular({ rodar, esperar: semEspera }).lerMercado('brasilAtacadista');
  assert.equal(r.produtos.length, require('./marketplaces/apps-celular').MAX_TELAS_MERCADO);
});

test('aviso do Android por cima do app: não toca em nada e diz o motivo', async () => {
  const c = celularFalso(['<hierarchy><node text="Instalar agora" content-desc="" package="com.wssyncmldm" clickable="true" bounds="[500,1900][1000,2050]" /></hierarchy>']);
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).lerMercado('catarinao');
  assert.equal(r.motivo, 'Apareceu um aviso do celular por cima do app do Catarinão');
  assert.ok(!c.comandos.some((x) => /input (tap|swipe|text)|keyevent BACK/.test(x)));
});

test('app pedindo para entrar na conta: nenhum toque, motivo em português', async () => {
  const c = celularFalso([`<hierarchy><node text="Entrar" content-desc="" package="${LOJAS_APP.brasilAtacadista.pacote}" clickable="true" bounds="[100,900][900,1000]" /></hierarchy>`]);
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera }).lerMercado('brasilAtacadista');
  assert.deepEqual([r.produtos.length, r.motivo], [0, 'O app do Brasil Atacadista pediu para entrar na conta']);
  assert.ok(!c.comandos.some((x) => /input tap/.test(x)));
});

test('endereço do anúncio e nota de avaliações não viram nome de produto', () => {
  const no = (texto, desc, id = '') => `<node text="${texto}" resource-id="${id}" content-desc="${desc}" bounds="[0,0][100,100]" />`;
  const link = 'ref=sr_1_1_sspa?ie=UTF8&amp;psc=1&amp;spc=MToyODk4';
  const amazon = L.nosDoXml([no('', 'Café Pilão Tradicional 500g'), no('', 'Café Pilão Tradicional 500g'), no('', link), no('', link), no('', 'R$ 19,90'), no('', 'Adicionar ao carrinho')].join(''));
  assert.deepEqual(L.lerBusca('amazon', amazon).map((p) => p.produto), ['Café Pilão Tradicional 500g']);
  const shopee = L.nosDoXml([no('4.8!287,9mil Aval…', ''), no('Café Extraforte Melitta 500g', ''), no('R$28,90', ''), no('São Paulo', '', 'itemCardLocation_1')].join(''));
  assert.deepEqual(L.lerBusca('shopee', shopee).map((p) => p.produto), ['Café Extraforte Melitta 500g']);
});

const { criarAppsCasa, lerHorarios } = require('./apps-casa');
const aguardarFila = () => new Promise((ok) => setImmediate(ok));
const semProdutos = (loja) => ({ loja, produtos: [], codigo: null });

test('repetir um lote em andamento não refaz o mercado que já terminou', async () => {
  const lidos = [];
  let soltar;
  const travado = new Promise((ok) => { soltar = ok; });
  const casa = criarAppsCasa({ estado: {}, apps: {
    lerMercado: async (loja) => {
      lidos.push(loja);
      if (loja === 'catarinao') await travado;
      return semProdutos(loja);
    },
  } });
  const automatico = casa.atualizar('mercados', { dono: false });
  await aguardarFila();
  assert.deepEqual(lidos, ['fort', 'catarinao']);
  const manual = casa.atualizar('mercados');
  assert.equal(manual.repetido, true);
  assert.equal(manual.fim, automatico.fim);
  soltar();
  await manual.fim;
  assert.deepEqual(lidos, ['fort', 'catarinao', 'brasilAtacadista']);
  assert.equal(casa.ocioso(), true);
});

test('pedido da Casa passa na frente das próximas leituras automáticas', async () => {
  const chamadas = [];
  let soltar;
  const travado = new Promise((ok) => { soltar = ok; });
  const casa = criarAppsCasa({ estado: {}, apps: {
    lerMercado: async (loja) => {
      chamadas.push(loja);
      if (loja === 'fort') await travado;
      return semProdutos(loja);
    },
    buscarNaLoja: async (loja) => {
      chamadas.push(loja);
      if (loja === 'amazon') throw new Error('app fechado');
      if (loja === 'mercadoLivre') return { loja, produtos: [{ loja, produto: 'Café 500g', preco: 24, frete: null }] };
      return semProdutos(loja);
    },
  } });
  const auto = casa.atualizar('mercados', { dono: false });
  await aguardarFila();
  const manual = casa.procurar(['Café 500g']);
  soltar();
  const [texto] = await Promise.all([manual, auto.fim]);
  assert.deepEqual(chamadas, ['fort', 'amazon', 'mercadoLivre', 'shopee', 'catarinao', 'brasilAtacadista']);
  assert.match(texto, /Mercado Livre/);
  assert.match(texto, /frete não informado/);
  assert.match(texto, /Não responderam:.*Amazon/);
});

test('horários dos apps seguem Brasília e só disparam uma vez por horário', async () => {
  let t = Date.parse('2026-12-16T10:00:00Z');
  const casa = criarAppsCasa({
    agora: () => t, estado: {}, apps: { lerMercado: async (loja) => semProdutos(loja) },
  });
  assert.deepEqual(lerHorarios('20, 7 e 12:30'), ['07:00', '12:30', '20:00']);
  assert.equal(lerHorarios('24'), null);
  assert.deepEqual(casa.tique(), ['mercados']);
  assert.deepEqual(casa.tique(), []);
  await casa.atualizar('mercados').fim;
  assert.equal(casa.configurar('mercados', '8, 12 e 18').ok, true);
  t = Date.parse('2026-12-16T11:00:00Z');
  assert.deepEqual(casa.tique(), ['mercados']);
  await casa.atualizar('mercados').fim;
});

test('a tela do celular aceita uma leitura externa de cada vez, mesmo com chamadas internas', async () => {
  const { rodar } = celularFalso(['fort-inicio'], { pacote: LOJAS_APP.fort.pacote });
  const apps = criarAppsCelular({ rodar, esperar: async () => {} });
  const ordem = [];
  let soltar;
  const travado = new Promise((ok) => { soltar = ok; });
  const primeiro = apps.comTela(async () => {
    await apps.comTela(() => ordem.push('interno'));
    await travado;
    ordem.push('primeiro');
  });
  await aguardarFila();
  const segundo = apps.comTela(() => ordem.push('segundo'));
  await aguardarFila();
  assert.deepEqual(ordem, ['interno']);
  soltar();
  await Promise.all([primeiro, segundo]);
  assert.deepEqual(ordem, ['interno', 'primeiro', 'segundo']);
});

test('Casa enfileira os seis alvos do painel e não repete um toque duplo', async () => {
  const chamadas = [];
  const casa = criarAppsCasa({ estado: {}, apps: {
    lerMercado: async (id) => (chamadas.push(id), semProdutos(id)),
    promocoesDaLoja: async (id) => (chamadas.push(id), semProdutos(id)),
  } });
  const { acao } = require('./painel-casa').criarPainelCasa({ estado: {}, salvarEstado() {}, appsCasa: () => casa });
  assert.equal((await acao({ acao: 'appsAtualizar', alvo: 'tudo' })).ok, true);
  assert.match((await acao({ acao: 'appsAtualizar', alvo: 'tudo' })).texto, /Na fila/);
  const fim = casa.atualizar('tudo').fim;
  await fim;
  assert.deepEqual(chamadas, ['fort', 'catarinao', 'brasilAtacadista', 'amazon', 'mercadoLivre', 'shopee']);
  assert.equal((await acao({ acao: 'appsHorarios', grupo: 'lojas', horarios: '8, 13 e 19' })).ok, true);
  assert.deepEqual(casa.horarios().lojas, ['08:00', '13:00', '19:00']);
  assert.equal((await acao({ acao: 'appsAtualizar', alvo: 'outro' })).ok, false);
});

test('ofertas da Casa usam app sem apagar a mesma oferta antiga nem listar grupos', () => {
  const { criarOfertas, ofertasParaCasa } = require('./ofertas');
  const estado = { ofertasMercado: { hist: [], somenteApps: true, grupos: { g: { loja: 'Loja antiga', ultimo: Date.now() } } } };
  const ofertas = criarOfertas({ estado });
  const produto = { produto: 'Café fictício 500g', preco: 19 };
  assert.equal(ofertas.registrarLote('Fort Atacadista', [produto]), 1);
  assert.equal(ofertas.registrarDoApp('fort', [produto, produto]), 1);
  assert.equal(estado.ofertasMercado.hist.length, 2);
  const painel = ofertasParaCasa(estado);
  assert.equal(painel.ofertas.length, 1);
  assert.equal(painel.ofertas[0].origem, 'app do Fort');
  assert.deepEqual(painel.fontes.map((f) => f.loja), ['Fort Atacadista']);
});

test('preço lido nos apps é guardado em reais e mantém seu histórico mesmo se uma loja falhar', async () => {
  const estado = {}, item = { nome: 'Café 500g', estado: 'acabou' };
  const pe = require('./precos-estoque').criarPrecosEstoque({
    estado, listar: () => [item],
    buscarNosApps: () => ({ melhor: { produto: 'Café 500g', preco: 19.9, loja: 'shopee', frete: null }, falharam: ['Amazon'], responderam: 2 }),
  });
  await pe.atualizarAgora();
  const [r] = pe.painel();
  assert.equal(r.preco, 19.9);
  assert.equal(r.frete, null);
  assert.equal(r.loja, 'shopee');
  assert.equal(r.historico.length, 1);
});

test('aviso de preço compara a medida e avisa uma vez pelo mesmo produto e preço', async () => {
  const avisos = [], item = 'Café 500g';
  const casa = criarAppsCasa({
    estado: {}, apps: {}, listar: () => [{ nome: item }],
    compras: () => [{ nome: item, qtd: 1, total: 30 }],
    avisar: async (texto) => (avisos.push(texto), true),
  });
  const p = (loja, produto, preco) => ({ loja, produto, preco });
  assert.equal(casa.avaliar([p('fort', 'Café 500ml', 19)]).length, 0);
  const achou = casa.avaliar([p('fort', item, 19), p('catarinao', item, 19)]);
  assert.equal(await casa.avisarAchados(achou), 1);
  assert.equal(await casa.avisarAchados(achou), 0);
  assert.equal(avisos.length, 1);
  assert.doesNotMatch(avisos[0], /\*/);
});

test('horário automático e pedido manual compartilham achados sem perder o aviso do segundo lote', async () => {
  let soltar;
  const espera = new Promise((ok) => { soltar = ok; });
  const enviados = [];
  const casa = criarAppsCasa({ estado: {}, listar: () => [{ nome: 'Café 500g' }],
    compras: () => [{ nome: 'Café 500g', total: 30, qtd: 1 }],
    avisar: async (t) => (enviados.push(t), true),
    ofertas: { registrarDoApp() {} }, apps: {
      lerMercado: async (loja) => { await espera; return { loja, produtos: [{ loja, produto: 'Café 500g', preco: 19 }], codigo: null }; },
    } });
  const grupo = casa.atualizar('mercados', { dono: false });
  await aguardarFila();
  const um = casa.atualizar('fort');
  soltar();
  await Promise.all([grupo.fim, um.fim]);
  assert.equal(enviados.length, 1);
  assert.equal(casa.ocioso(), true);
});

test('pedido de preço pelos apps não pega frases que são de outros comandos', async () => {
  const { pareceProduto } = require('./apps-casa');
  for (const t of ['café 500g', 'o sabão em pó', 'fralda G', 'Detergente Ypê 500 ml', 'jogo de panelas', 'tempero alho']) assert.equal(pareceProduto(t), true, t);
  for (const t of ['o dólar', 'o e-mail do banco', 'contato do João', '3', 'sobre vacinas', 'café nas 3 lojas', 'café na amazon',
    'ao vivo café', 'o tempo amanhã', 'no google receita de bolo', 'a pesquisa 2']) assert.equal(pareceProduto(t), false, t);
  const casa = criarAppsCasa({ estado: {}, apps: { buscarNaLoja: async (loja) => semProdutos(loja) } });
  for (const frase of ['quanto está o dólar?', 'procura o e-mail do banco', 'pesquisa 3', 'procura contato do João', 'pesquisa café nas 3 lojas'])
    assert.equal(casa.comando(frase), null, frase);
  assert.match(await casa.comando('procura café 500g'), /café 500g/);
});

test('pedido de preço em frase natural vira busca com o termo limpo', async () => {
  const { pedidoDePreco } = require('./apps-casa');
  const viram = {
    'procura 2 litros de leite': 'leite 2 L', 'pesquisa fralda mais barata': 'fralda', 'quanto custa o café?': 'café',
    'Quanto tá o sabão em pó?': 'sabão em pó', 'qual o preço do arroz 5kg': 'arroz 5kg', 'vê o preço de detergente pra mim': 'detergente',
    'me acha café 500g por favor': 'café 500g', 'procura pra mim 1 kg de arroz': 'arroz 1 kg', 'busca 5kg arroz': 'arroz 5 kg',
    'pesquisa um pacote de café': 'café', 'procura duas caixas de leite': 'leite', 'tem promoção de fralda G?': 'fralda G',
    'onde tá mais barato o feijão': 'feijão', 'acha promoção de fralda': 'fralda', 'procura café 500g': 'café 500g',
    'quanto está o sabão': 'sabão', 'procura meio quilo de carne moída': 'carne moída 500 g', 'pesquisa ração gato rapidinho': 'ração gato',
    'Por favor, procura papel higiênico': 'papel higiênico', 'PROCURA DETERGENTE!': 'DETERGENTE',
  };
  for (const [frase, termo] of Object.entries(viram)) assert.equal(pedidoDePreco(frase), termo, frase);
  for (const frase of ['quanto está o dólar?', 'procura o e-mail do banco', 'pesquisa 3', 'procura contato do João', 'pesquisa café nas 3 lojas',
    'pesquisa café na amazon', 'pesquisa ao vivo café', 'procura arroz mais barato de 1kg, 2kg e 5kg', 'quanto tá a fatura', 'quanto custa a conta de luz',
    'busca a Maria às 18h', 'acha que vai chover?', 'quanto está o tempo', 'qual é o meu saldo', 'procura sobre vacinas', 'quanto tá o jogo do Inter',
    'pesquisa a pesquisa 2', 'pesquisa a foto do recibo', 'procura a notícia do dia']) assert.equal(pedidoDePreco(frase), null, frase);
  const termos = [];
  const casa = criarAppsCasa({ estado: {}, apps: { buscarNaLoja: async (loja, termo) => { termos.push(termo); return semProdutos(loja); } } });
  assert.match(await casa.comando('procura 2 litros de leite pra mim por favor'), /leite 2 L/);
  assert.deepEqual([...new Set(termos)], ['leite 2 L']);
});

test('preço buscado pelos preços do estoque é guardado uma vez só', async () => {
  const estado = {}, item = { nome: 'Café 500g', estado: 'acabou' };
  let gravacoes = 0, casa = null;
  const pe = require('./precos-estoque').criarPrecosEstoque({ estado, listar: () => [item],
    buscarNosApps: (i) => casa.buscarItem(i, { registrar: false }) });
  const contado = { ...pe, registrar: (...a) => { gravacoes++; return pe.registrar(...a); } };
  casa = criarAppsCasa({ estado, precos: () => contado, apps: { buscarNaLoja: async (loja) => (loja === 'shopee'
    ? { loja, produtos: [{ loja, produto: 'Café 500g', preco: 19.9, frete: null }] } : semProdutos(loja)) } });
  await pe.atualizarAgora();
  assert.equal(gravacoes, 0);
  assert.equal(pe.painel()[0].historico.length, 1);
  await casa.buscarItem(item);
  assert.equal(gravacoes, 1);
});

test('balcão: pedido de atualizar preços descreve a leitura pelos três apps de loja', async () => {
  const f = require('./fontes-balcao').criarFontes({ estado: {}, precosEstoque: () => ({ painel: () => [], atualizarAgora: async () => ({ relidos: [] }) }) });
  const r = await f.precos({ atualizar: true });
  assert.match(r.escopoReleitura, /Amazon, do Mercado Livre e da Shopee/);
  assert.doesNotMatch(r.escopoReleitura, /somente Amazon/);
});

test('leitura automática das lojas atualiza o produto acompanhado e confere o preço-alvo', async () => {
  const enviados = [], estado = {};
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}',
    enviar: async (t) => { enviados.push(t); return true; }, buscarNosApps: async () => ({ responderam: 0 }) });
  const item = mercado.acompanhar('Café 500g', { alvo: '20', qtd: 500, un: 'g' });
  for (let i = 0; i < 50 && !item.busca?.erro; i++) await new Promise((r) => setTimeout(r, 5));
  const casa = criarAppsCasa({ estado, interesses: () => [{ nome: 'Café 500g' }],
    aoLerItem: (i, r) => mercado.receberDosApps(i.nome, r),
    apps: { buscarNaLoja: async (loja) => (loja === 'shopee' ? { loja, produtos: [{ loja, produto: 'Café 500g', preco: 15, frete: null }] } : semProdutos(loja)) } });
  await casa.atualizar('lojas').fim;
  for (let i = 0; i < 50 && !enviados.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(item.ofertas[0].preco_total, 15);
  assert.equal(item.busca.erro, '');
  assert.equal(enviados.length, 1);
  // pedido do dono (17/12): o aviso leva o link da busca da loja com o título exato
  assert.match(enviados[0], /link da busca na loja: https:\/\/shopee\.com\.br\/search\?keyword=Caf%C3%A9%20500g/);
  assert.doesNotMatch(enviados[0], /— $/m);
  assert.equal(mercado.receberDosApps('Outro produto', { responderam: 3 }), 0);
});

test('app de mercado que demora a abrir ganha uma segunda tentativa, e só uma', async () => {
  const inicio = '<hierarchy><node text="" content-desc="" package="com.sec.android.app.launcher" bounds="[0,0][1080,2400]" /></hierarchy>';
  const c = celularFalso([inicio, 'catarinao-inicio', 'catarinao-ofertas'], { pacote: LOJAS_APP.catarinao.pacote });
  const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, agora: () => AGORA }).lerMercado('catarinao');
  assert.equal(c.comandos.filter((x) => /monkey/.test(x)).length, 2);
  assert.equal(r.motivo, null);
  assert.ok(r.produtos.length > 0);
  const d = celularFalso([inicio]);
  const r2 = await criarAppsCelular({ rodar: d.rodar, esperar: semEspera }).lerMercado('catarinao');
  assert.equal(r2.codigo, 'naoAbriu');
  assert.equal(d.comandos.filter((x) => /monkey/.test(x)).length, 2);
  assert.equal(d.comandos.at(-3), 'shell input keyevent SLEEP');
});

test('quadro das lojas: busca e preço pelos apps, carrinho não por enquanto, pedido e pagamento com você, rastreio por apps e Gmail', () => {
  const { matrizDaLoja } = require('./compras-capacidades');
  const celula = (m, id) => m.find((e) => e.id === id).estado;
  for (const loja of ['amazon', 'mercadoLivre', 'shopee']) {
    // com ou sem sessão guardada do navegador, o quadro é o dos apps (pedido do dono, 17/12)
    for (const m of [matrizDaLoja(loja, false, false, false, false, true), matrizDaLoja(loja, false, false, true, false, true)]) {
      assert.match(celula(m, 'busca'), /^Pelos apps do celular/);
      assert.equal(celula(m, 'carrinho'), 'Não por enquanto; a Ponte salva o link');
      assert.equal(celula(m, 'pedido'), 'Você, no app da loja');
      assert.equal(celula(m, 'pagamento'), 'Você, no app da loja');
      assert.equal(celula(m, 'rastreio'), 'Apps e Gmail');
      assert.doesNotMatch(m.map((e) => e.estado).join(' '), /navegador|checkout assistido|a validar no S20/i);
    }
  }
  assert.equal(celula(matrizDaLoja('google', false, false, false, false, true), 'busca'), 'Link oficial de pesquisa');
});

test('lista de conexões mostra cada app com o motivo quando a leitura falhou', async () => {
  const casa = criarAppsCasa({ estado: {}, apps: { lerMercado: async (loja) => (loja === 'catarinao'
    ? { loja, produtos: [], codigo: 'naoAbriu', motivo: 'O app do Catarinão não abriu' }
    : { loja, produtos: [{ loja, produto: 'Arroz 5kg', preco: 20 }], codigo: null }) } });
  await casa.atualizar('mercados').fim;
  const c = casa.conexoes();
  assert.equal(c.length, 6);
  const cat = c.find((x) => /Catarinão/.test(x.nome));
  assert.deepEqual([cat.estado, cat.falhou], ['O app do Catarinão não abriu', true]);
  assert.equal(c.find((x) => /Fort/.test(x.nome)).estado, 'Leitura feita');
  assert.equal(c.find((x) => /Shopee/.test(x.nome)).estado, 'Ainda não lido');
});

test('procurar agora um produto acompanhado não o põe nos preços do estoque; a leitura das lojas continua gravando', async () => {
  const estado = {};
  let casa = null;
  const pe = require('./precos-estoque').criarPrecosEstoque({ estado, listar: () => [] });
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}', enviar: async () => true,
    buscarNosApps: (i) => casa.buscarItem(i, { registrar: false }) });
  casa = criarAppsCasa({ estado, precos: () => pe, interesses: () => [{ nome: 'Café 500g' }],
    apps: { buscarNaLoja: async (loja) => (loja === 'shopee' ? { loja, produtos: [{ loja, produto: 'Café 500g', preco: 15, frete: null }] } : semProdutos(loja)) } });
  const item = mercado.acompanhar('Café 500g', { qtd: 500, un: 'g' });
  for (let i = 0; i < 100 && !item.busca?.sucesso; i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(item.busca.sucesso, 'a busca pelo mercado terminou');
  assert.equal(Object.keys(estado.precosEstoque.itens).length, 0);
  await casa.atualizar('lojas').fim;
  assert.equal(estado.precosEstoque.itens[require('./util').chaveProduto('Café 500g')]?.atual?.preco, 15);
});

test('verbo "procura/busca/acha/pesquisa" só vira busca nos apps com sinal de produto', async () => {
  const { pedidoDePreco } = require('./apps-casa');
  for (const frase of ['busca a Maria', 'busca as crianças na escola', 'busca o Pedro no aeroporto', 'busca minha mãe', 'procura o Carlos',
    'acha meu celular', 'acha a nota do mercado', 'acha o documento do carro', 'procura o comprovante', 'procura a nota fiscal',
    'procura o rastreio', 'busca a encomenda', 'procura a receita de bolo', 'pesquisa remédio pra dor de cabeça',
    'quanto custa o conserto da geladeira', 'quanto sai a passagem pra SP', 'quanto custa o frete', 'procura Zodrix']) assert.equal(pedidoDePreco(frase), null, frase);
  const viram = {
    'procura 2 litros de leite pra mim por favor': 'leite 2 L', 'me acha fralda mais barata': 'fralda', 'quanto tá o café': 'café',
    'quanto custa o sabão em pó': 'sabão em pó', 'pesquisa dipirona 500mg': 'dipirona 500mg', 'procura arroz': 'arroz',
    'tem promoção de detergente Ypê': 'detergente Ypê',
    // emoji antes e depois do produto: o corte cai no lugar certo e o emoji não vai para a busca
    'procura 🥛 leite pra mim': 'leite', 'procura leite 🥛 mais barato por favor': 'leite', 'procura arroz 🍚 por favor': 'arroz',
  };
  for (const [frase, termo] of Object.entries(viram)) assert.equal(pedidoDePreco(frase), termo, frase);
  // o que já está no estoque ou é acompanhado também conta como produto
  assert.equal(pedidoDePreco('procura Zodrix', { conhecidos: ['Zodrix 1kg'] }), 'Zodrix');
  const termos = [];
  const casa = criarAppsCasa({ estado: {}, listar: () => [{ nome: 'Zodrix 1kg' }], apps: { buscarNaLoja: async (loja, t) => { termos.push(t); return semProdutos(loja); } } });
  assert.equal(casa.comando('busca a Maria'), null);
  assert.match(await casa.comando('procura Zodrix'), /Zodrix/);
});

test('apelido da loja cai no lugar certo com emoji no texto', () => {
  const { comApelido } = require('./casa-produtos');
  assert.equal(comApelido({}, '🧾 nota 🛒 LUCIANE JUMES COELHO CIA LTDA 🥛 ok', 'Luciane Jumes Coelho & Cia Ltda'), '🧾 nota 🛒 Mercado perto de casa 🥛 ok');
});

// ---- abas de promoção e jornal/encarte dos mercados (28/12/2026) ----
const escXml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
const noXml = (pkg, { text = '', desc = '', clickable = false, b = [0, 0, 100, 100] }) =>
  `<node text="${escXml(text)}" content-desc="${escXml(desc)}" package="${pkg}" clickable="${clickable}" bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]" />`;
const telaXml = (pkg, nos) => `<hierarchy rotation="0">${nos.map((n) => noXml(pkg, n)).join('')}</hierarchy>`;

// `paginas`: quantas páginas distintas o visualizador de encarte mostra depois de cada toque; cada gesto
// (swipe) avança uma, e a última se repete. Sem `paginas`, cada print é diferente (documento sem fim).
function celularGuionado(pkg, inicial, telas, { tocar, back, paginas = null } = {}) {
  let estado = inicial, prints = 0, aberturas = 0, pagina = 0;
  const comandos = [];
  const rodar = async (args) => {
    const c = args.join(' ');
    comandos.push(c);
    if (/get system screen_brightness_mode/.test(c)) return '1\n';
    if (/get system screen_brightness$/.test(c)) return '77\n';
    if (/uiautomator dump/.test(c)) return telaXml(pkg, typeof telas === 'function' ? telas(estado) : telas[estado]);
    if (/input swipe/.test(c)) pagina++;
    if (/input tap/.test(c)) { aberturas++; pagina = 0; const m = c.match(/input tap (\d+) (\d+)/); if (tocar) { const n = tocar(estado, Number(m[1]), Number(m[2])); if (n) estado = n; } return ''; }
    if (/input keyevent BACK/.test(c)) { if (back) { const n = back(estado); if (n) estado = n; } return ''; }
    return '';
  };
  return { rodar, comandos, estado: () => estado, capturarPng: async () => Buffer.from(paginas ? `png-${aberturas}-${Math.min(pagina, paginas - 1)}` : 'png-' + (++prints)) };
}

test('Brasil Atacadista lê todas as abas de desconto e o Jornal (imagens)', async () => {
  const pkg = LOJAS_APP.brasilAtacadista.pacote;
  const base = [
    { desc: 'Guia 1 de 3\nMinhas Ofertas Exclusivas', clickable: true, b: [0, 100, 300, 200] },
    { desc: 'Guia 2 de 3\nBanana Brasil 🍌', clickable: true, b: [300, 100, 600, 200] },
    { desc: 'Guia 3 de 3\nPra Você', clickable: true, b: [600, 100, 900, 200] },
  ];
  const rodape = [{ desc: 'Descontos', clickable: true, b: [207, 1998, 361, 2167] }, { desc: 'Jornal', clickable: true, b: [526, 1998, 618, 2167] }];
  const telas = {
    d1: [...base, rodape[0], rodape[1], { desc: 'Café Um 500g\nR$ 10,00\nR$ 8,00', b: [0, 600, 500, 900] }],
    d2: [...base, rodape[0], rodape[1], { desc: 'Arroz Dois 1kg\nR$ 12,00\nR$ 9,00', b: [0, 600, 500, 900] }],
    d3: [...base, rodape[0], rodape[1], { desc: 'Feijão Três 1kg\nR$ 9,00\nR$ 7,00', b: [0, 600, 500, 900] }],
    jornal: [{ desc: 'Jornal de ofertas', b: [45, 113, 578, 206] }, ...rodape],
  };
  const tocar = (est, x, y) => {
    if (est.startsWith('d')) {
      if (y > 1900 && x >= 526 && x <= 618) return 'jornal';
      if (y >= 100 && y <= 200) return x < 300 ? 'd1' : x < 600 ? 'd2' : 'd3';
    }
    return null;
  };
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ponte-jornal-'));
  try {
    const c = celularGuionado(pkg, 'd1', telas, { tocar, paginas: 3 });
    const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: c.capturarPng }).lerMercado('brasilAtacadista');
    assert.equal(r.motivo, null);
    assert.deepEqual(new Set(r.produtos.map((p) => p.produto)), new Set(['Café Um 500g', 'Arroz Dois 1kg', 'Feijão Três 1kg']));
    assert.equal(r.capturas.length, 3, 'as telas roladas do Jornal viram imagens para ler');
    assert.ok(r.capturas.every((f) => fs.existsSync(f)));
    assert.ok(c.comandos.filter((x) => /input tap/.test(x)).some((x) => /tap 450 150/.test(x)), 'toca a aba Guia 2');
    assert.ok(c.comandos.filter((x) => /input tap/.test(x)).some((x) => /tap 750 150/.test(x)), 'toca a aba Guia 3');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Catarinão lê a aba Em Promoção (não só Indicados) e as imagens dos Encartes', async () => {
  const pkg = LOJAS_APP.catarinao.pacote;
  const telas = {
    home: [{ text: 'Promoções', b: [61, 779, 244, 824] }, { text: 'Encartes', b: [838, 779, 984, 824] }],
    promo: [{ text: 'Promoções', b: [143, 126, 360, 180] }, { text: 'Em Promoção', b: [151, 652, 424, 753] }, { text: 'Indicados', b: [444, 652, 694, 753] }],
    em: [{ text: 'Promoções', b: [143, 126, 360, 180] }, { text: 'Em Promoção', b: [151, 652, 424, 753] }, { text: '752 produtos encontrados', b: [0, 748, 1080, 860] },
      { text: 'OFERTA APP', b: [191, 1065, 402, 1108] }, { text: 'Achoc. Pirakids Tp200ml', b: [112, 1510, 365, 1597] }, { text: 'R$ 1,59', b: [106, 1628, 230, 1673] }, { text: 'R$ 1,29', b: [106, 1681, 272, 1738] }],
    encartes: [{ text: 'Encartes', b: [154, 126, 1080, 180] }, { text: 'OFERTAS DE DEZEMBRO', b: [225, 545, 663, 610] }, { text: 'TABLÓIDE', b: [225, 781, 405, 846] }],
    viewer: [{ text: 'OFERTAS DE DEZEMBRO', b: [154, 112, 627, 165] }],
  };
  const tocar = (est, x, y) => {
    if (est === 'home' && y > 700 && y < 900) return x < 500 ? 'promo' : 'encartes';
    if (est === 'promo' && y >= 652 && y <= 753 && x >= 151 && x <= 424) return 'em';
    if (est === 'encartes' && y > 400 && y < 900) return 'viewer';
    return null;
  };
  const back = (est) => (est === 'em' || est === 'promo' || est === 'viewer' || est === 'encartes') ? (est === 'viewer' || est === 'encartes' ? 'home' : 'home') : null;
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ponte-encartes-'));
  try {
    const c = celularGuionado(pkg, 'home', telas, { paginas: 1, tocar, back: (est) => { if (est === 'viewer') return 'encartes'; if (est === 'em' || est === 'promo' || est === 'encartes') return 'home'; return null; } });
    const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: c.capturarPng }).lerMercado('catarinao');
    assert.equal(r.motivo, null);
    assert.equal(achar(r.produtos, /Pirakids/).preco, 1.29);
    assert.equal(r.capturas.length, 2, 'uma imagem por encarte aberto');
    assert.ok(c.comandos.filter((x) => /input tap/.test(x)).some((x) => /tap 288 703/.test(x)), 'toca Em Promoção');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Fort lê Promoções, Clube Mais e os Folhetos (Jornal/encarte) do app', async () => {
  const pkg = LOJAS_APP.fort.pacote;
  const card = 'Clube +\nOferta\nR$ 9,98\n-10%\nR$ 8,98\nMaçã Pink Lady';
  const rodape = [{ desc: 'Início', clickable: true, b: [107, 2054, 236, 2214] }, { desc: '+99\nPromoções', clickable: true, b: [259, 2054, 481, 2214] }, { desc: 'Clube', clickable: true, b: [504, 2054, 641, 2214] }];
  const telas = {
    home: [...rodape, { desc: 'Folheto de Ofertas', clickable: true, b: [56, 948, 281, 1280] }],
    promo: [{ desc: 'Promoções', b: [248, 124, 872, 189] }, { desc: 'Todos', clickable: true, b: [56, 306, 234, 407] }, { desc: card, clickable: true, b: [56, 590, 523, 1540] }, ...rodape],
    clube: [{ desc: 'Clube Mais', b: [248, 124, 1024, 189] }, { desc: 'Folhetos\nConfira as nossas ofertas', clickable: true, b: [56, 924, 595, 1262] }, { desc: card, clickable: true, b: [56, 1810, 518, 2400] }],
    folhetos: [{ desc: 'Encartes disponíveis para a loja: Rio do Sul - 255', b: [56, 851, 1024, 981] }, { desc: '', clickable: true, b: [56, 1037, 523, 1867] }, { desc: '', clickable: true, b: [557, 1037, 1024, 1867] }],
    viewer: [{ desc: '', b: [0, 0, 1080, 2400] }],
  };
  const tocar = (est, x, y) => {
    if (est === 'home' && y > 1900) return x >= 259 && x <= 481 ? 'promo' : null;
    if (est === 'promo' && y > 1900 && x >= 504 && x <= 641) return 'clube';
    if (est === 'clube' && y >= 924 && y <= 1262) return 'folhetos';
    if (est === 'folhetos' && y >= 1037) return 'viewer';
    return null;
  };
  const back = (est) => est === 'viewer' ? 'folhetos' : null;
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ponte-folhetos-'));
  try {
    const c = celularGuionado(pkg, 'home', telas, { tocar, back, paginas: 2 });
    const r = await criarAppsCelular({ rodar: c.rodar, esperar: semEspera, pastaCapturas: tmp, capturarPng: c.capturarPng }).lerMercado('fort');
    assert.equal(r.motivo, null);
    assert.equal(achar(r.produtos, /Maçã Pink Lady/).preco, 8.98);
    assert.equal(r.capturas.length, 4, 'duas páginas de cada um dos dois folhetos');
    assert.ok(c.comandos.filter((x) => /input tap/.test(x)).some((x) => /tap 573 2134/.test(x)), 'abre Clube');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Casa usa a leitura por imagem do Jornal/encarte como oferta do app', async () => {
  const salvas = [];
  const casa = criarAppsCasa({
    estado: {}, apps: { lerMercado: async (loja) => ({ loja, produtos: [], capturas: ['/tmp/jornal.png'], codigo: null, motivo: null }) },
    ofertas: { registrarDoApp: (loja, itens) => { salvas.push([loja, itens]); return itens.length; } },
    lerImagem: async () => [{ produto: 'Café 500g', preco: 19.9 }, { produto: 'Leite 1L', preco: 4.99 }],
  });
  await casa.atualizar('fort').fim;
  assert.equal(salvas.length, 1);
  assert.deepEqual(salvas[0][1].map((p) => [p.produto, p.preco]), [['Café 500g', 19.9], ['Leite 1L', 4.99]]);
  assert.equal(casa.painel().apps.find((a) => a.id === 'fort').produtos, 2);
});
