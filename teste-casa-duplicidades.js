'use strict';
// G2 — nome único e duplicidades: os casos do relatório viram testes. Nada é renomeado sem o
// toque do dono (Juntar/Corrigir/Separar); a tela não repete o mesmo produto.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarPainelCasa } = require('./painel-casa');
const { pareceMesmo, sugerirNome } = require('./casa-produtos');
const { encaixaOferta, ofertasParaCasa } = require('./ofertas');

test('Casa G2: medida extra não separa produto ("alho triturado" × "alho triturado 500g")', () => {
  assert.equal(pareceMesmo('Alho triturado 500g', 'alho triturado'), true);
  assert.equal(pareceMesmo('Café 500g', 'café'), true);
  assert.equal(pareceMesmo('ovo', 'ovos'), true);
  assert.equal(pareceMesmo('sabão de lava-louça', 'sabão lava louças'), true, 'plural e "de" não separam');
  // medidas diferentes dos dois lados continuam diferentes (regra antiga)
  assert.equal(pareceMesmo('Café 500g', 'Café 1kg'), false);
  assert.equal(pareceMesmo('Arroz 5kg', 'Arroz 1kg'), false);
  // nomes de verdade diferentes não casam
  assert.equal(pareceMesmo('alho triturado', 'alho'), false);
  assert.equal(pareceMesmo('mix de temperos', 'tempero lemon pepper'), false);
  assert.equal(pareceMesmo('racao special cat castrados 15kg', 'Ração Special Cat'), false, 'palavra a mais é outro produto');
});

test('Casa G2: casos do relatório — tempero, mix e juntados', () => {
  // o corretor acha o tempero mal escrito, mas só com o toque do dono
  assert.equal(sugerirNome('tempero alho,cebole e salça'), 'Tempero alho, cebola e salsa');
  assert.equal(sugerirNome('Tempero alho, cebola e salsa'), null);
  assert.equal(sugerirNome('mix de temperos'), null, 'fora do dicionário: sem sugestão');
  assert.equal(sugerirNome('Lemon Pepper'), null);
  // genérico não engole específico: oferta de Lemon Pepper não é o item "mix de temperos"
  assert.equal(encaixaOferta('Tempero Lemon Pepper', 'mix de temperos'), false);
  assert.equal(encaixaOferta('Mix de temperos', 'mix de temperos'), false, 'sem medida informada, fica a conferir');
  assert.equal(encaixaOferta('Alho triturado 500g', 'alho triturado'), false, 'sem tamanho desejado fica como alternativa a conferir, não como embalagem exata');
  assert.equal(encaixaOferta('Alho triturado 500g', 'alho'), false);
});

test('Casa G2: ofertas iguais com gênero ou caixa diferente aparecem uma vez só', () => {
  const estado = { ofertasMercado: { hist: [
    { loja: 'Fort Atacadista', produto: 'Ave Blesser Aurora Temperada Congelada kg', preco: 21.9, quando: Date.now() - 1000 },
    { loja: 'Fort Atacadista', produto: 'Ave Blesser Aurora Temperado Congelado kg', preco: 21.9, quando: Date.now() - 500 },
    { loja: 'Fort Atacadista', produto: 'Bebida Láctea Frutirol 480g (Clube Mais)', preco: 2.78, quando: Date.now() - 1000 },
    { loja: 'Fort Atacadista', produto: 'Bebida Láctea Frutirol 480g (Clube MAIS)', preco: 2.78, quando: Date.now() - 500 },
    { loja: 'Fort Atacadista', produto: 'Ovos vermelhos bdj 20 un (clube)', preco: 12.9, quando: Date.now() - 1000 },
    { loja: 'Fort Atacadista', produto: 'Ovos Vermelhos bandeja c/ 20 un.', preco: 12.9, quando: Date.now() - 500 },
  ] } };
  const { ofertas } = ofertasParaCasa(estado, []);
  const nomes = ofertas.map((o) => o.produto);
  assert.equal(nomes.length, 3, 'três produtos distintos: ' + nomes.join(' | '));
  assert.equal(nomes.filter((n) => /Ave Blesser/.test(n)).length, 1);
  assert.equal(nomes.filter((n) => /Frutirol/.test(n)).length, 1);
  assert.equal(nomes.filter((n) => /Ovos/.test(n)).length, 1);
});

test('Casa G2: produto igual pedido de novo não repete na lista nem na tela de preços', () => {
  const estado = {};
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  extras.marcarEstoque('racao special cat castrados 15kg', 'acabou', { criar: true });
  mercado.acompanhar('racao special cat castrados 15kg');
  mercado.acompanhar('Ração special cat castrados 15kg');
  assert.equal(mercado.listaPainel().length, 1, 'mesmo nome não duplica acompanhamento');
  const precos = painel.dados().precos;
  assert.equal(precos.length, 1);
  // o acompanhado com o MESMO nome do estoque não aparece de novo em Preços (filtro da tela)
  const app = fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  const filtro = app.slice(app.indexOf('const itens = [...precos].filter'), app.indexOf('.sort((a, b) => estadoPreco'));
  assert.match(filtro, /!estoque\.some\(\(e\) => chaveProduto\(e\.nome\) === chaveProduto\(p\.nome\)\)/);
  // item juntado ("Molho de tomates, sabão de lava-loça.") some quando as partes estão no estoque
  const juntado = app.slice(app.indexOf('const juntadoResolvido'), app.indexOf('const itens = [...precos].filter'));
  const primeiras = new Set(['molho', 'sabao']);
  const semAc = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const fn = new Function('semAc', 'primeiras', juntado + '; return juntadoResolvido;')(semAc, primeiras);
  assert.equal(fn({ nome: 'Molho de tomates, sabão de lava-loça.' }), true);
  assert.equal(fn({ nome: 'Sabão de coco e detergente' }), false);
  assert.equal(fn({ nome: 'Café 500 g' }), false);
});

test('Casa G2: Juntar aproxima o nome pelo destino do estoque e não inventa nome novo', () => {
  const estado = {};
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  extras.marcarEstoque('alho triturado', 'acabou', { criar: true });
  const item = mercado.acompanhar('Alho triturado 500 g');
  assert.ok(painel.dados().precos.some((p) => p.pareceMesmo === 'alho triturado'), 'tela oferece o Juntar');
  assert.equal(painel.acao({ acao: 'juntarProduto', id: item.id, destino: 'alho triturado' }).ok, true);
  assert.equal(mercado.listaPainel()[0].nome, 'alho triturado', 'adota o nome do estoque, sem renomear sozinho');
  assert.equal(extras.listaEstoque().length, 1);
  // o nome que já existia no estoque continua exatamente como estava
  assert.equal(extras.listaEstoque()[0].nome, 'alho triturado');
});

test('Casa G2: separar o item juntado devolve as partes com as próprias buscas', () => {
  const estado = {};
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  extras.marcarEstoque('molho de tomate', 'acabou', { criar: true });
  extras.marcarEstoque('sabão lava louças', 'acabou', { criar: true });
  const junto = mercado.acompanhar('Molho de tomates, sabão de lava-loça');
  const r = painel.acao({ acao: 'separarProduto', id: junto.id });
  assert.equal(r.ok, true);
  const nomes = extras.listaEstoque().map((e) => e.nome).sort();
  assert.deepEqual(nomes, ['molho de tomate', 'sabão lava louças'], 'as partes que já existiam não viram itens novos');
  assert.equal(mercado.listaPainel().some((p) => /Molho de tomates, sabão/.test(p.nome)), false);
});
