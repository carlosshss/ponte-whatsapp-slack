'use strict';
// Lista de compras da Casa: preços da Amazon com histórico, cruzamento dos mercados locais e contato do Brasil Atacadista. Só fakes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarPrecosEstoque, avaliar } = require('./precos-estoque');
const { saude } = { saude: require('./saude') };

const DIA = 86400000;
const meioDia = () => { const d = new Date(); d.setHours(12, 0, 0, 0); return d.getTime(); };
const itens = [{ nome: 'arroz 1kg', estado: 'acabou' }, { nome: 'café', estado: 'acabando' }, { nome: 'ovo', estado: 'tem' }];

test('preços do estoque: um item por vez, uma vez por dia, com histórico por dia', async () => {
  let t = meioDia();
  const estado = {}, buscas = [];
  const p = criarPrecosEstoque({ estado, listar: () => itens, agora: () => t,
    buscar: async (termo) => { buscas.push(termo); return { ofertas: [{ nome: termo + ' marca X', preco: 990, frete: 500, url: 'https://www.amazon.com.br/dp/B0TESTE' }] }; } });
  for (let i = 0; i < 5; i++) { await p.tique(); t += 60000; }
  assert.deepEqual([...buscas].sort(), ['arroz 1kg', 'café', 'ovo']);
  assert.equal(buscas[2], 'ovo', 'o que falta em casa vem antes');
  assert.equal(estado.precosEstoque.itens['arroz 1kg'].hist.length, 1);
  t += DIA; await p.tique();
  assert.equal(buscas.length, 4);
  assert.equal(Object.values(estado.precosEstoque.itens).reduce((s, r) => s + r.hist.length, 0), 4);
  const linha = p.painel().find((x) => x.nome === 'arroz 1kg');
  assert.equal(linha.preco, 9.9, 'a Amazon devolve centavos (990) e o preço fica em reais');
  assert.equal(linha.frete, 5);
  assert.match(linha.link, /amazon\.com\.br/);
});

test('preços do estoque: fora do horário não pesquisa; verificação da Amazon pausa 12 h sem insistir', async () => {
  let t = meioDia() - 9 * 3600000; // 3h da manhã
  let n = 0;
  const estado = {};
  const p = criarPrecosEstoque({ estado, listar: () => itens, agora: () => t, buscar: async () => { n++; return { ofertas: [], motivo: 'captcha' }; } });
  await p.tique();
  assert.equal(n, 0);
  t = meioDia();
  await p.tique(); t += 3600000; await p.tique(); await p.tique();
  assert.equal(n, 1, 'depois do bloqueio não tenta os outros itens');
});

test('preços do estoque: kit não entra no histórico; erro e "não achei" aparecem na lista', async () => {
  let t = meioDia();
  const estado = {};
  const respostas = { 'arroz 1kg': { somenteKit: true, ofertas: [{ nome: 'kit 6 arroz', preco: 4000, url: 'https://www.amazon.com.br/dp/B0KIT' }] }, 'café': { ofertas: [] } };
  const p = criarPrecosEstoque({ estado, listar: () => itens, agora: () => t, buscar: async (q) => { if (!respostas[q]) throw new Error('navegador fechou'); return respostas[q]; } });
  for (let i = 0; i < 3; i++) { await p.tique(); t += 60000; }
  assert.equal(estado.precosEstoque.itens['arroz 1kg'].hist.length, 0);
  const txt = p.texto(false);
  assert.match(txt, /Arroz 1kg\*: R\$ 40,00 📦 só achei kit/);
  assert.match(txt, /Café\*: não achei na Amazon/);
  assert.match(txt, /Ovo\*: a busca falhou/);
  assert.match(txt, /lista de compras local/);
});

test('preços do estoque: veredito só depois de 3 dias anteriores; barato, normal e caro', () => {
  const agora = meioDia();
  const com = (preco, antes) => ({ atual: { preco, em: agora }, hist: [...antes.map((x, i) => ({ dia: '2020-01-0' + (i + 1), preco: x })), { dia: saude.dia(new Date(agora)), preco }] });
  assert.equal(avaliar(com(10, [12, 13])).tom, 'juntando');
  assert.equal(avaliar(com(10, [12, 13, 14])).tom, 'bom');
  assert.equal(avaliar(com(13, [12, 13, 14])).tom, 'normal');
  assert.equal(avaliar(com(20, [12, 13, 14])).tom, 'caro');
});

const oferta = (loja, produto, preco) => ({ loja, produto, preco, quando: Date.now() - 1000, validade: '2999-12-31' });
test('lista de compras local: cada item no mercado mais barato, e diz quando vale dividir', () => {
  const estado = { ofertasMercado: { hist: [
    oferta('Fort Atacadista', 'Arroz Realengo 1kg', 4.5), oferta('Catarinão', 'Arroz Tio João 1kg', 20),
    oferta('Catarinão', 'Café moído Ouro 500 g', 16.99), oferta('Fort Atacadista', 'Café moído Bom Jesus 500g', 18.98),
  ] } };
  // A divisão entre mercados exige a mesma embalagem desejada, não apenas o nome do produto.
  const listaLocal = itens.map((i) => i.nome === 'café' ? { ...i, nome: 'café 500g' } : i);
  const p = criarPrecosEstoque({ estado, listar: () => [...listaLocal, { nome: 'ketchup', estado: 'acabou' }], buscar: async () => null });
  const txt = p.texto(true);
  assert.match(txt, /\*Fort Atacadista\* \(1 item, R\$ 4,50\)\n• Arroz 1kg: R\$ 4,50/);
  assert.match(txt, /\*Catarinão\* \(1 item, R\$ 16,99\)\n• Café 500g: R\$ 16,99/);
  assert.match(txt, /E se for em um mercado só/);
  assert.match(txt, /Sem oferta nos mercados agora \(1\):\* ketchup/);
  assert.doesNotMatch(txt, /Ovo/, 'o que tem em casa não entra');
  const semMedida = criarPrecosEstoque({ estado, listar: () => itens, buscar: async () => null }).texto(true);
  assert.match(semMedida, /Sem oferta nos mercados agora \(1\):\* café/, 'café sem tamanho não entra no plano confirmado');
  assert.doesNotMatch(semMedida, /• Café: R\$/, 'não promete a melhor oferta sem tamanho cadastrado');
  // diferença pequena: um mercado só
  estado.ofertasMercado.hist = [oferta('Fort Atacadista', 'Arroz Realengo 1kg', 4.5), oferta('Fort Atacadista', 'Café moído Bom Jesus 500g', 18.98), oferta('Catarinão', 'Café moído Ouro 500 g', 16.99)];
  assert.match(p.texto(true), /Vale ir só no \*Fort Atacadista\*: dividir economizaria só R\$ 1,99/);
  // diferença grande: dividir
  estado.ofertasMercado.hist.push(oferta('Catarinão', 'Arroz Tio João 1kg', 4.4));
  estado.ofertasMercado.hist[1].preco = 40;
  assert.match(p.texto(true), /Vale (dividir|ir só no \*Catarinão\*)/);
});

test('lista de compras: o comando do WhatsApp usa os preços; "estoque" continua como era', async () => {
  const estado = { extras: { estoque: { 'arroz 1kg': { qtd: null, min: 1, estado: 'acabou' } } } };
  const base = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 't0230-'));
  const extras = require('./extras').criarExtras({ base, estado, salvarEstado() {}, log() {} });
  assert.match(await extras.comando('lista de compras'), /^🧺 Estoque:/, 'sem o módulo ligado, segue a resposta antiga');
  extras.definirListaDeCompras((local) => (local ? 'LOCAL' : 'AMAZON'));
  assert.equal(await extras.comando('lista de compras'), 'AMAZON');
  assert.equal(await extras.comando('lista de compras local'), 'LOCAL');
  assert.match(await extras.comando('estoque'), /^🧺 Estoque:/);
});

test('Brasil Atacadista: reconhecido pelo número do contato (telefone ou lid), mesmo sem nome de exibição', () => {
  const o = require('./ofertas').criarOfertas({ estado: {} });
  assert.equal(o.lojaDoContato({ key: { remoteJid: '5548991316757@s.whatsapp.net' } }), 'Brasil Atacadista');
  assert.equal(o.lojaDoContato({ key: { remoteJid: '554891316757@s.whatsapp.net' } }), 'Brasil Atacadista', 'sem o nono dígito');
  assert.equal(o.lojaDoContato({ key: { remoteJid: '272086312456269@lid' } }), 'Brasil Atacadista');
  assert.equal(o.lojaDoContato({ key: { remoteJid: '999@lid', remoteJidAlt: '5548991316757:3@s.whatsapp.net' } }), 'Brasil Atacadista');
  assert.equal(o.lojaDoContato({ key: { remoteJid: '5547988887777@s.whatsapp.net' }, pushName: 'Brasil' }), null);
  assert.equal(o.lojaDoContato({ key: {} }), null);
});
