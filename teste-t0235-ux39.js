'use strict';
// T-0235/UX39 — contrato de preço: atual só com fonte/janela válidas, kit exclusivo, legado externo e histórico honesto.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarPrecosEstoque, classificarCotacao, avaliar } = require('./precos-estoque');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarPainelCasa } = require('./painel-casa');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const DIA = 86400000;
const agora = Date.parse('2026-12-17T15:00:00Z'); // 12:00 BRT
const item = { nome: 'Arroz 1kg', estado: 'acabou' };
const base = (extra = {}) => ({ nome: 'Arroz 1kg', atual: { loja: 'amazon', titulo: 'Arroz Tipo 1 1kg', preco: 24.9, em: agora - 3600000, ...extra }, hist: [] });

test('UX39: classificarCotacao valida preço finito, loja reconhecida, data e janela real', () => {
  assert.equal(classificarCotacao(item, base(), agora).estado, 'compativel');
  for (const preco of [0, -1, NaN, Infinity]) {
    const r = classificarCotacao(item, base({ preco }), agora);
    assert.equal(r.estado, 'invalida', String(preco)); assert.equal(r.precoUsavel, false);
  }
  assert.equal(classificarCotacao(item, base({ loja: null, url: 'https://site.example/a' }), agora).estado, 'legado');
  const desconhecida = classificarCotacao(item, base({ loja: 'Paxá', url: 'https://paxa.example/a' }), agora);
  assert.equal(desconhecida.estado, 'legado'); assert.equal(desconhecida.precoUsavel, false);
  assert.equal(classificarCotacao(item, base({ em: null }), agora).estado, 'invalida');
  const velha = classificarCotacao(item, base({ em: agora - 2 * DIA }), agora);
  assert.equal(velha.estado, 'anterior');
  assert.equal(velha.anterior, true);
  assert.notEqual(velha.estado, 'compativel');
  const comErro = classificarCotacao(item, { ...base(), erro: 'A tela do celular estava bloqueada' }, agora);
  assert.equal(comErro.estado, 'anterior');
});

test('UX39: kit é categoria exclusiva, não preço exato nem cobertura da lista', () => {
  const estado = { precosEstoque: { migracaoCentavos1512: true, itens: {
    'creme 10x200g': { nome: 'Creme 10x200g', atual: { loja: 'amazon', titulo: 'Creme 10x200g', preco: 41.97, em: agora - 1000 }, hist: [] },
    'sabao refil 3x900ml': { nome: 'Sabão refil 3x900ml', atual: { loja: 'shopee', titulo: 'Sabão refil 3x900ml', preco: 54.14, em: agora - 1000 }, hist: [] },
    'molho 10x300g': { nome: 'Molho 10x300g', atual: { loja: 'amazon', titulo: 'Molho de Tomate 10x300g', preco: 26.5, em: agora - 1000 }, hist: [], erro: 'falhou' },
  } } };
  const estoque = [{ nome: 'Creme 10x200g', estado: 'acabou' }, { nome: 'Sabão refil 3x900ml', estado: 'acabou' }, { nome: 'Molho 10x300g', estado: 'acabou' }];
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => estoque, buscar: async () => null, agora: () => agora });
  const lista = P.painel();
  for (const r of lista) {
    assert.equal(r.kit, true, r.nome);
    assert.equal(r.estadoCotacao, 'kit', r.nome);
    assert.equal(r.precoUsavel, false, r.nome);
    assert.ok(r.preco > 0, 'kit mostra preço de referência, mas não é preço exato');
    assert.match(r.situacao, /kit/i, r.nome);
  }
  assert.equal(P.planoMensal().itens.every((i) => i.preco === null), true, 'kit não vira custo exato');
  const a = app();
  const precos = a.slice(a.indexOf('function precosDaCasa'), a.indexOf('function estadoPreco'));
  // >>> UX56 TROCA 6 (decisão do dono, 21/12/2026) — início
  // Antes: /estadoCotacao === 'compativel' && i\.preco != null/, /!i\.kit/, /kits/ em precosDaCasa
  // garantia preservada por: teste-casa-contagem.js 'UX56 a'/'a2' (compatível só conta com preço, kit em balde próprio) e 'UX56 b2'.
  assert.match(precos, /cp\.confirmados/);
  assert.match(precos, /cp\.kits/);
  assert.match(precos, /kits/);
  // <<< UX56 TROCA 6 — fim
});

test('UX39: alternativas só usam identidade confirmada e marcam conferir tamanho', () => {
  const estado = { precosEstoque: { migracaoCentavos1512: true, itens: {
    'arroz 1kg': { nome: 'Arroz 1kg', hist: [], atual: { loja: 'amazon', titulo: 'Arroz Tipo 1 1kg', preco: 20, em: agora - 1000,
      alternativas: [
        { loja: 'shopee', lojaNome: 'Shopee', produto: 'Arroz Tipo 1 5kg', preco: 79, kit: false, link: null, tipoLink: null, unitario: { valor: 15.8, rotulo: 'kg' }, em: agora },
        { loja: 'shopee', lojaNome: 'Shopee', produto: 'Feijão Carioca 1kg', preco: 7, kit: false, link: null, tipoLink: null, unitario: { valor: 7, rotulo: 'kg' }, em: agora },
        { loja: 'mercadoLivre', lojaNome: 'Mercado Livre', produto: 'Arroz Tipo 1 1kg', preco: 22, kit: false, link: null, tipoLink: null, unitario: { valor: 22, rotulo: 'kg' }, em: agora },
      ] } } } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'Arroz 1kg', estado: 'acabou' }], buscar: async () => null, agora: () => agora });
  const [r] = P.painel();
  assert.equal(r.alternativas.length, 2, 'feijão fica fora');
  assert.ok(!r.alternativas.some((a) => /Feijão/.test(a.produto)));
  assert.equal(r.alternativas.find((a) => /5kg/.test(a.produto)).estadoAlternativa, 'conferir_tamanho');
  assert.equal(r.alternativas.find((a) => /1kg/.test(a.produto) && a.loja === 'mercadoLivre').estadoAlternativa, 'ok');
});

test('UX39: histórico de preços não mistura outro anúncio, marca ou embalagem na mediana', () => {
  const baseAtual = { atual: { loja: 'amazon', titulo: 'Alho Triturado Akio 1kg', preco: 40, em: agora }, hist: [
    { dia: '2026-12-10', em: agora - 7 * DIA, preco: 30, titulo: 'Alho Triturado Akio 1kg', loja: 'amazon' },
    { dia: '2026-12-11', em: agora - 6 * DIA, preco: 31, titulo: 'Alho Triturado Akio 1kg', loja: 'amazon' },
    { dia: '2026-12-12', em: agora - 5 * DIA, preco: 32, titulo: 'Alho Triturado Akio 1kg', loja: 'amazon' },
    { dia: '2026-12-13', em: agora - 4 * DIA, preco: 5, titulo: 'Alho Triturado OutraMarca 1kg', loja: 'amazon' },
    { dia: '2026-12-14', em: agora - 3 * DIA, preco: 6, titulo: 'Alho Triturado Akio 200g', loja: 'amazon' },
  ] };
  const v = avaliar(baseAtual, { nome: 'Alho triturado' });
  assert.ok(v && v.tom);
  assert.ok(!/R\$ 5,00|R\$ 6,00/.test(v.texto), 'outro anúncio não entra na mediana: ' + v.texto);
});

test('UX39: painel expõe histórico com origem, medida, preço e hora real (ou desconhecida)', () => {
  const estado = { precosEstoque: { migracaoCentavos1512: true, itens: {
    'arroz 1kg': { nome: 'Arroz 1kg', hist: [
      { dia: '2026-12-10', em: agora - 7 * DIA, preco: 22, titulo: 'Arroz Tipo 1 1kg', loja: 'amazon' },
      { dia: '2026-12-11', preco: 23, titulo: 'Arroz Tipo 1 1kg' },
    ], atual: { loja: 'amazon', titulo: 'Arroz Tipo 1 1kg', preco: 24.9, em: agora - 1000 } } } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'Arroz 1kg', estado: 'acabou' }], buscar: async () => null, agora: () => agora });
  const [r] = P.painel();
  assert.equal(r.historico.length, 2);
  const comHora = r.historico.find((h) => h.preco === 22), semHora = r.historico.find((h) => h.preco === 23);
  assert.equal(comHora.origem, 'Amazon');
  assert.equal(comHora.horarioConhecido, true);
  assert.equal(semHora.horarioConhecido, false);
  assert.match(comHora.texto, /R\$ 22,00/);
  assert.ok(comHora.medida && comHora.medida.base === 'g');
  const a = app();
  const card = a.slice(a.indexOf('function cartaoPrecoDaLista'), a.indexOf('function precosDaListaDeCompras'));
  assert.match(card, /\/\^Preço anterior\/\.test/);
  assert.doesNotMatch(card, /'Preço anterior — ' \+ i\.situacao/);
  assert.match(card, /horário não informado|horarioConhecido/);
});

test('UX39: vigia de site antigo vira histórico externo, não preço atual nem recomendação', () => {
  const antiguidade = agora - 2 * DIA;
  const estado = {
    extras: { estoque: { 'bom bril': { qtd: 0, min: 1, estado: 'acabou' } }, vigias: [] },
    mercadoProd: { seq: 1, compras: [], itens: [{ id: 1, nome: 'bom bril', marca: '', qtd: 1, un: 'un', alvo: 0, pago: 0, pagoUnit: 0, base: 'un', criado: antiguidade, ultimoCheck: antiguidade, historicoPrecos: [],
      ofertas: [{ loja: 'Paxá', titulo: 'Bom Bril Paxá Assolan c/ 8', preco_total: 1.99, preco_unit: 0.25, quantidade_total: 8, unidade: 'un', similar: false, conferido: antiguidade, link: 'https://paxa.example/bom-bril' }] }] },
  };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}', agora: () => agora });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  const [p] = mercado.listaPainel();
  assert.equal(p.origemLeitura, 'historico_externo');
  assert.equal(p.legado, true);
  const dados = painel.dados();
  const v = dados.precos.find((x) => x.nome === 'bom bril');
  assert.ok(v);
  assert.equal(v.origemLeitura, 'historico_externo');
  assert.equal(v.legado, true);
  const a = app();
  const est = a.slice(a.indexOf('function estadoPreco'), a.indexOf('function editarProdutoForm'));
  assert.match(est, /origemLeitura/);
  assert.match(est, /Histórico externo/);
  const card = a.slice(a.indexOf('function cartaoPreco('), a.indexOf('function painelPosCompraP3'));
  assert.match(card, /p\.legado|origemLeitura/);
});

test('UX47: anúncio alternativo sem horário não recebe estado OK', () => {
  const estado = { precosEstoque: { migracaoCentavos1512: true, itens: {
    'arroz 1kg': { nome: 'Arroz 1kg', hist: [], atual: { loja: 'amazon', titulo: 'Arroz Tipo 1 1kg', preco: 20, em: agora - 1000,
      alternativas: [{ loja: 'mercadoLivre', produto: 'Arroz Tipo 1 1kg', preco: 19, unitario: { valor: 19, rotulo: 'kg' } }] } },
  } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'Arroz 1kg', estado: 'acabou' }], buscar: async () => null, agora: () => agora });
  assert.equal(P.painel()[0].alternativas[0].estadoAlternativa, 'leitura_nao_confirmada');
});

test('UX48: histórico de embalagem igual não mistura integral com outra variante', () => {
  const { mesmoAnuncio } = require('./precos-estoque');
  assert.equal(mesmoAnuncio('Arroz Branco X 1kg', 'Arroz Integral X 1kg'), false);
  assert.equal(mesmoAnuncio('Arroz X 1kg', 'Arroz Integral X 1kg'), false);
  assert.equal(mesmoAnuncio('Café Nescafé Solúvel Refil 40g', 'Café Nescafé Solúvel 40g'), false);
  assert.equal(mesmoAnuncio('Arroz X 1kg', 'Arroz X 1000g'), true);
});
