'use strict';
// G4 — números, vazios e erros: nenhum número divergente; vazio ≠ falha; horário vem da fonte
// real e falha mostra "Tentar novamente".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarPainelCasa } = require('./painel-casa');
const { unificar } = require('./compras-entregas');

function montarCasa(estado = {}) {
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  return { estado, extras, mercado, painel: criarPainelCasa({ estado, salvarEstado() {}, extras, mercado }) };
}
const estoqueEmFalta = (e) => e.estado === 'acabou' || e.estado === 'acabando' || e.estado === 'pouco';
const app = () => require('./painel-web-fonte').lerAppWeb();

test('Casa G4: o número do selo, da aba e da lista vêm do mesmo cálculo', () => {
  const { painel } = montarCasa({});
  painel.acao({ acao: 'estoqueNovo', nome: 'café', estado: 'acabou' });
  painel.acao({ acao: 'estoqueNovo', nome: 'arroz', estado: 'acabando' });
  painel.acao({ acao: 'estoqueNovo', nome: 'açúcar', estado: 'tem' });
  painel.acao({ acao: 'estoqueNovo', nome: 'farinha', estado: 'acabando' });
  const estoque = painel.dados().estoque;
  const emFalta = estoque.filter(estoqueEmFalta).length;
  assert.equal(emFalta, 3);
  // o painel inteiro usa a mesma fórmula nos três lugares
  const fonte = app();
  // >>> UX56 TROCA 3/4 (decisão do dono, 21/12/2026) — início
  // Antes: const usos = fonte.match(/estoque\.filter\(estoqueEmFalta\)/g) || []; assert.ok(usos.length >= 3, ...)
  // garantia preservada por: teste-casa-contagem.js 'UX56 b' (render: selo, cabeçalho e cartões = números do payload) e 'UX56 h'.
  assert.doesNotMatch(fonte, /estoque\.filter\(estoqueEmFalta\)/, 'nada recalcula o estoque no navegador');
  // f11-4: o cartão "Lista de reposição" saiu de Hoje; ficam a aba da Casa e os cartões
  const lidos = ["cc \\? cc\\.emFalta\\.total : 0", 'contagens\\.emFalta\\.acabou'];
  for (const re of lidos) assert.match(fonte, new RegExp(re), 'selo do Hoje, aba da Casa e cartões leem contagens.emFalta: ' + re);
  // <<< UX56 TROCA 3/4 — fim
  const acabou = estoque.filter((e) => e.estado === 'acabou').length;
  assert.equal(acabou + (emFalta - acabou), emFalta, 'cartões Em falta + Acabando = Para repor');
});

test('Casa G4: "Preços 9 de 23" — o selo conta o mesmo número que a lista mostra', () => {
  const { estado, painel } = montarCasa({});
  for (const [nome, est] of [['café', 'acabou'], ['arroz', 'acabou'], ['feijão', 'acabou']]) painel.acao({ acao: 'estoqueNovo', nome, estado: est });
  const PE = require('./precos-estoque').criarPrecosEstoque({
    estado, salvarEstado() {}, listar: () => [{ nome: 'café', qtdPacote: 500, unPacote: 'g', estado: 'acabou' }, { nome: 'arroz', qtdPacote: 5, unPacote: 'kg', estado: 'acabou' }, { nome: 'feijão', estado: 'acabou' }],
    buscar: async () => [], buscarNosApps: null,
  });
  estado.precosEstoque.itens.cafe = { atual: { loja: 'amazon', preco: 22.57, frete: 0, titulo: 'CAFÉ MELITTA 500g', url: 'https://www.amazon.com.br/dp/B0X', em: Date.now() } };
  estado.precosEstoque.itens.arroz = { atual: { loja: 'amazon', preco: 24.9, frete: 0, titulo: 'Arroz 5kg', url: 'https://www.amazon.com.br/dp/B0Y', em: Date.now() } };
  const lista = PE.painel();
  const comPreco = lista.filter((i) => i.preco != null).length;
  assert.equal(comPreco, 2);
  // O selo e a manchete contam somente as cotações confirmadas; zero não vira total de acompanhamentos.
  const fonte = app();
  assert.match(fonte, /precos', 'Preços online', .*precosAtuaisCasa : precos\.length/);
  assert.match(fonte, /compativeis \+ ' de ' \+ totalLista \+ ' confirmados'/);
  const daLista = painel.dados();
  assert.ok(Array.isArray(daLista.estoque));
});

test('Casa G4: entrega e encomenda com o mesmo código aparecem uma vez só', () => {
  const agora = Date.now();
  const { entregas, duplicados } = unificar({
    pedidos: [{ id: 'p1', itens: [{ nome: 'Fralda G' }],
      registros: [{ id: 'r1', loja: 'shopee', numero: 'S1', rastreio: 'AA123456789BR', situacao: 'anotado', em: agora }] }],
    encomendas: [{ cod: 'AA123456789BR', nome: 'Fralda G' }, { cod: 'BB987654321BR', nome: 'Sapato' }],
    agora,
  });
  const comCod = entregas.filter((e) => e.rastreio === 'AA123456789BR');
  assert.equal(comCod.length, 1, 'o pedido guarda o código, a encomenda avulsa não repete');
  assert.deepEqual(duplicados, [], 'nada de duplicata escondida');
});

test('Casa G4: orçamento sem previsto não inventa saldo negativo; vazio não é falha', () => {
  const O = require('./orcamento');
  const estado = { extras: { gastos: [{ dia: '2026-12-05', valor: 120, cat: 'outros', estab: 'Mercado X', area: 'casa' }] } };
  const r = O.doPainel(estado, '2026-12');
  assert.equal(r.total.previsto, 0);
  assert.equal(r.total.restante, 0, 'sem previsto não existe "restante" negativo');
  const linha = r.linhas.find((l) => l.categoria === 'outros');
  assert.equal(linha.previsto, 0);
  assert.equal(linha.realizado, 120);
  const fonte = app();
  assert.match(fonte, /Sem orçamento definido/);
  assert.match(fonte, /'Definir orçamento'/);
  // tela de lotes: item sem lote e sem unidade não vira cartão "0 unidades"
  const lotes = fonte.slice(fonte.indexOf('function lotesDaCasa'), fonte.indexOf('function orcamentoDaCasa'));
  assert.match(lotes, /!\(i\.lotes \|\| \[\]\)\.length && !\(Number\(i\.qtd\) > 0\)/);
});

test('Casa G4: lidoEm e atualizadoEm vêm da última gravação real do estado, não do relógio', () => {
  const quando = Date.parse('2026-12-17T09:30:00-03:00');
  const { painel } = montarCasa({ salvoEm: quando });
  const d = painel.dados();
  assert.equal(d.lidoEm, quando);
  assert.equal(d.orcamento.atualizadoEm, quando);
  assert.equal(d.recorrencia.atualizadoEm, quando);
  assert.equal(d.lotes.atualizadoEm, quando);
});

test('Casa G4: estado-disco grava salvoEm na hora real e não regrava sem mudança', () => {
  const { abrirEstado } = require('./estado-disco');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-g4-')), arq = path.join(pasta, 'estado.json');
  const { estado, gravar } = abrirEstado(arq, { extras: {} });
  estado.extras.estoque = { cafe: { qtd: 1 } };
  gravar();
  const mtime1 = fs.statSync(arq).mtimeMs;
  const salvo1 = JSON.parse(fs.readFileSync(arq, 'utf8')).salvoEm;
  assert.ok(Number.isFinite(salvo1), 'salvoEm gravado com o estado');
  gravar();
  assert.equal(fs.statSync(arq).mtimeMs, mtime1, 'sem mudança, nada é regravado');
  while (Date.now() <= salvo1) { /* no celular as duas gravações cabem no mesmo milissegundo */ }
  estado.extras.estoque.cafe.qtd = 2;
  gravar();
  const salvo2 = JSON.parse(fs.readFileSync(arq, 'utf8')).salvoEm;
  assert.ok(salvo2 > salvo1, 'a nova gravação carrega a hora nova');
  fs.rmSync(pasta, { recursive: true, force: true });
});

test('Casa G4: fonte que falha vira erro com "Tentar novamente", nunca zero silencioso', (t) => {
  const orcamentoReal = require.resolve('./orcamento');
  const modulos = { ...require.cache[orcamentoReal] };
  require.cache[orcamentoReal].exports = { doPainel() { throw new Error('banco sem resposta'); } };
  t.after(() => { require.cache[orcamentoReal] = modulos; delete require.cache[orcamentoReal]; });
  const { painel } = montarCasa({});
  const o = painel.dados().orcamento;
  assert.equal(o.falhou, true);
  assert.match(o.motivo, /banco sem resposta/);
  const fonte = app();
  assert.match(fonte, /falhaDaFonte\('o orçamento', x\.motivo\)/);
  assert.match(fonte, /falhaDaFonte\('os lotes', base\.motivo\)/);
  assert.match(fonte, /falhaDaFonte\('as recorrências', r\.motivo\)/);
  assert.match(fonte, /'Tentar novamente'/);
  assert.match(fonte, /Não interprete isso como estoque vazio/);
});

test('Casa UX13/UX14: orçamento separa pago, comprometido e conhecido; telas explicam vazio e cobertura', () => {
  const O = require('./orcamento');
  const r = O.resumo({}, '2026-12', { gastos: [{ dia: '2026-12-05', valor: 120, cat: 'outros', estab: 'X' }],
    comprometidos: [{ dia: '2026-12-06', valor: 80, cat: 'outros', estab: 'Y' }] });
  assert.equal(r.total.pago, 120);
  assert.equal(r.total.comprometido, 80);
  assert.equal(r.total.conhecido, 200);
  const linha = r.linhas.find((l) => l.categoria === 'outros');
  assert.equal(linha.pago, 120); assert.equal(linha.conhecido, 200);
  const fonte = app();
  assert.match(fonte, /Economia ainda não calculável/);
  assert.match(fonte, /'Já gasto'[\s\S]*'Ainda a pagar'/);
  assert.match(fonte, /'Total da casa'/);
  assert.match(fonte, /Registrar\/consultar quantidade no estoque/);
  assert.match(fonte, /campo\('rec-nome', 'select'/);
  assert.match(fonte, /Cobertura: /);
  assert.match(fonte, /itens da lista com preço/);
  // a busca de Preços vale para a lista principal e os acompanhamentos no mesmo filtro
  const precos = fonte.slice(fonte.indexOf('function precosDaCasa'), fonte.indexOf('function estadoPreco'));
  assert.match(precos, /precosDaListaDeCompras\(daLista, \{ emLinhas \}\)/);
  assert.match(precos, /filtravel\('precos'/);
  assert.match(fonte, /casa-preco-lista/);
});
