'use strict';
// T-0235/UX24 — gate de homologação: contrato Casa (painel, WhatsApp e planejamento) e regressões C01–C14.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarPainelCasa } = require('./painel-casa');
const { criarPrecosEstoque, resumirErro } = require('./precos-estoque');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');

function cenario() {
  const estado = { extras: { estoque: {} } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const nomes = [
    ['Ovo', { estado: 'acabou' }],
    ['Ketchup 1kg', { marca: 'Heinz', estado: 'acabou' }],
    ['Peito de frango', { estado: 'acabou' }],
    ['Suco em pó', { estado: 'acabou' }],
    ['Papel higiênico 4 rolos', { estado: 'acabou' }],
    ['Sacos de lixo 100 L', { estado: 'acabou' }],
    ['Arroz 1kg', { estado: 'acabou' }],
    ['Café', { estado: 'acabou' }],
    ['Toalha', { estado: 'acabou' }],
    ['Feijão 1kg', { estado: 'acabou' }],
    ['Açúcar 1kg', { estado: 'acabou' }],
  ];
  for (const [nome, dados] of nomes) extras.marcarEstoque(nome, dados.estado, { criar: true });
  for (const [nome, dados] of nomes) {
    const k = Object.keys(estado.extras.estoque).find((x) => x.toLowerCase() === nome.toLowerCase());
    if (k && dados.marca) estado.extras.estoque[k].marca = dados.marca;
  }
  const agora = Date.now();
  const titulos = {
    ovo: { titulo: 'Macarrão Com Ovos Espaguete 500g', preco: 4.8 },
    'ketchup 1kg': { titulo: 'Ketchup Arrifana 1kg', preco: 12.5 },
    'peito de frango': { titulo: 'Frango Desfiado Cozido Vapza 400g', preco: 27.98 },
    'suco em po': { titulo: 'Suco Verde com Psyllium 30 Doses', preco: 170.9 },
    'papel higienico 4 rolos': { titulo: 'Papel Higiênico 96 rolos 20m', preco: 124.1 },
    'sacos de lixo 100 l': { titulo: 'Saco de Lixo REFORÇADO 100 Litros 75 x 105 cm – Suporta até 20 kg (Pacote com 25 Unidades)', preco: 23.65, kit: true },
    arroz: { titulo: 'Arroz Tipo 1 1kg', preco: 24.9, erro: 'A tela do celular estava bloqueada. A tela do celular estava bloqueada.' },
    cafe: { titulo: 'Café Torrado e Moído 500g', preco: 22.9 },
    toalha: { titulo: 'Toalha umedecida kit 24', preco: 45.9, kit: true },
  };
  const nomesEstoque = extras.listaEstoque().map((i) => i.nome);
  const acharNome = (re) => nomesEstoque.find((n) => re.test(n));
  const itens = {};
  const mapaNomes = {
    ovo: acharNome(/^Ovo$/i), 'ketchup 1kg': acharNome(/ketchup/i), 'peito de frango': acharNome(/peito de frango/i),
    'suco em po': acharNome(/suco/i), 'papel higienico 4 rolos': acharNome(/papel/i), 'sacos de lixo 100 l': acharNome(/sacos/i),
    arroz: acharNome(/arroz/i), cafe: acharNome(/^Café$/i), toalha: acharNome(/toalha/i),
  };
  for (const [nome, t] of Object.entries(titulos)) {
    const { erro, ...dados } = t;
    itens[nome.replace(/[^a-z0-9]+/g, '_')] = { nome: mapaNomes[nome], atual: { loja: 'amazon', ...dados, em: agora }, hist: [], ...(erro ? { erro } : {}) };
  }
  // um item que só falhou e outro sem leitura nenhuma
  itens.feijao = { nome: 'Feijão 1kg', erro: 'Os apps das lojas não responderam', hist: [] };
  itens.acucar = { nome: 'Açúcar 1kg', hist: [] };
  estado.precosEstoque = { migracaoCentavos1512: true, itens };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => extras.listaEstoque(), buscar: async () => null });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado, precosDaLista: () => P.painel() });
  return { estado, extras, P, painel };
}

test('UX24 contrato: painel, WhatsApp e planejamento veem o mesmo preço e estado permitido', () => {
  const { P, painel } = cenario();
  const lista = P.painel();
  const porNome = new Map(lista.map((i) => [i.nome.toLowerCase(), i]));
  // incompatíveis: nenhum preço em nenhuma saída
  for (const nome of ['ovo', 'ketchup 1kg', 'peito de frango', 'suco em pó', 'papel higiênico 4 rolos']) {
    const i = porNome.get(nome);
    assert.ok(i, nome);
    assert.equal(i.estadoCotacao, 'incompativel', nome);
    assert.equal(i.preco, null, nome);
    assert.equal(i.precoUsavel, false, nome);
  }
  // C06: preço por saco correto e sem R$/kg
  const saco = porNome.get('sacos de lixo 100 l');
  assert.equal(saco.estadoCotacao, 'compativel');
  assert.equal(saco.unitario.valor, 0.95);
  assert.match(saco.precoReferencia, /R\$ 0,95 cada/);
  assert.doesNotMatch(saco.precoReferencia, /kg|litro/i);
  // válido, anterior, kit e falha
  // Decisão do dono (21/12/2026, "Perguntar antes"): café sem tamanho × anúncio de 500 g fica a confirmar, sem preço usável
  assert.equal(porNome.get('café').estadoCotacao, 'a_confirmar');
  assert.equal(porNome.get('café').preco, null);
  assert.equal(porNome.get('café').precoUsavel, false);
  const arroz = porNome.get('arroz 1kg');
  assert.equal(arroz.estadoCotacao, 'anterior');
  assert.equal(arroz.preco, 24.9);
  assert.match(arroz.situacao, /Preço anterior/);
  assert.doesNotMatch(arroz.situacao, /Preço encontrado/);
  assert.equal((arroz.erro.match(/bloqueada/g) || []).length, 1, 'falha repetida aparece uma vez');
  assert.equal(porNome.get('toalha').kit, true);
  assert.match(porNome.get('toalha').situacao, /kit/i);
  assert.equal(porNome.get('feijão 1kg').estadoCotacao, 'falha');
  assert.equal(porNome.get('feijão 1kg').preco, null);
  assert.equal(porNome.get('açúcar 1kg').estadoCotacao, 'nao_pesquisado');
  assert.equal(porNome.get('açúcar 1kg').preco, null);
  // mesma cotação no payload do painel (é a mesma fonte injetada)
  const d = painel.dados();
  assert.deepEqual(d.precosDaLista.map((i) => [i.nome, i.estadoCotacao, i.preco]), lista.map((i) => [i.nome, i.estadoCotacao, i.preco]));
  // WhatsApp: lista não mostra preço incompatível e avisa o anterior
  const textoLista = P.textoLista();
  for (const valor of ['R$ 4,80', 'R$ 12,50', 'R$ 27,98', 'R$ 170,90', 'R$ 124,10']) assert.ok(!textoLista.includes(valor), valor + ' não pode aparecer');
  assert.match(textoLista, /Café.*tamanho do pacote a confirmar/);
  assert.ok(!/Café.*R\$ 22,90/.test(textoLista), 'sem confirmar o tamanho, o preço de 500 g não aparece como do café');
  assert.match(textoLista, /Arroz.*R\$ 24,90.*preço anterior/);
  assert.match(textoLista, /Toalha.*kit/i);
  // planejamento: só preço compatível/anterior válido vira custo; incompatível e falha ficam nulos
  const plano = P.planoMensal({ dias: 30 });
  const itemPlano = (n) => plano.itens.find((i) => i.nome.toLowerCase() === n);
  assert.equal(itemPlano('ovo').preco, null);
  assert.equal(itemPlano('ketchup 1kg').preco, null);
  assert.equal(itemPlano('café').preco, null, 'a confirmar não vira custo do plano');
  assert.equal(itemPlano('arroz 1kg').preco, 24.9);
  assert.equal(itemPlano('feijão 1kg').preco, null);
  assert.ok(!JSON.stringify(plano).includes('4.8'), 'plano não carrega preço incompatível');
  // texto do plano também não exibe os preços incompatíveis
  const textoPlano = P.textoPlanoMensal();
  assert.ok(!/R\$ 4,80|R\$ 12,50|R\$ 27,98|R\$ 170,90|R\$ 124,10/.test(textoPlano));
});

test('UX24 C01–C14: regressões de comportamento seguem verdes nos módulos compartilhados', () => {
  const M = require('./medida-preco');
  const A = require('./apps-casa');
  const O = require('./orcamento');
  const LC = require('./links-compra');
  // C01–C05, C07 identidade/marca/tipo/medida
  assert.equal(A.motivoIncompativel({ nome: 'Ovo' }, 'Macarrão Com Ovos Espaguete 500g'), 'produto diferente');
  assert.equal(A.motivoIncompativel({ nome: 'Ketchup 1kg', marca: 'Heinz' }, 'Ketchup Arrifana 1kg'), 'marca diferente');
  assert.match(A.motivoIncompativel({ nome: 'Peito de frango' }, 'Frango Desfiado Cozido 400g'), /processado/);
  assert.match(A.motivoIncompativel({ nome: 'Suco em pó' }, 'Suco Verde com Psyllium 30 Doses'), /suplemento/);
  assert.match(A.motivoIncompativel({ nome: 'Papel higiênico 4 rolos' }, 'Papel Higiênico 96 rolos 20m'), /medida|kit|tamanho/);
  assert.match(A.motivoIncompativel({ nome: 'Leite em pó ou leite líquido 4 L' }, 'Leite em pó ou leite líquido 4 L'), /produto diferente/);
  // C06 e C08 aritmética
  assert.equal(M.precoPorMedida(23.65, 'Saco de Lixo 100 Litros 75 x 105 cm Suporta até 20 kg (Pacote com 25 Unidades)').valor, 0.946);
  assert.match(M.precoComMedida(28.72, 'Kit 2 Cafés 500g'), /R\$ 14,36 cada/);
  assert.match(M.precoComMedida(28.72, 'Kit 2 Cafés 500g'), /R\$ 28,72 o kg/);
  // C09 e C23 falha única
  assert.equal(resumirErro('A tela do celular estava bloqueada. A tela do celular estava bloqueada. A tela do celular estava bloqueada.'), 'A tela do celular estava bloqueada.');
  // C12 link seguro e busca rotulada
  assert.equal(LC.linkDoProduto('amazon', { produto: 'Café 500g' }).tipo, 'busca');
  assert.equal(LC.linkDoProduto('amazon', { produto: '' }), null);
  assert.equal(LC.urlDaLoja('https://golpe.example.com/amazon.com.br'), null);
  // C13/C14 orçamento e ausência explícita
  const orc = O.resumo({}, '2026-12', { gastos: [{ dia: '2026-12-01', valor: 10, id: 'x' }, { dia: '2026-12-02', id: 'y' }] });
  assert.equal(orc.total.conhecido, 10);
  assert.equal(orc.semValor, 1);
});

test('UX24: telas preservam navegação/contexto e não há rota quebrada para a Casa', () => {
  const a = app();
  const DEST = a.slice(a.indexOf('const DESTINOS = {'), a.indexOf('};', a.indexOf('const DESTINOS = {')));
  for (const rota of ['lista', 'lotes', 'recorrencia', 'estoque', 'precos', 'ofertas', 'compras', 'carrinho', 'links', 'encomendas', 'orcamento', 'economia']) assert.ok(DEST.includes("'" + rota + "'"), rota);
  for (const fn of ['estoqueDaCasa', 'lotesDaCasa', 'recorrenciaDaCasa', 'ofertasDaCasa', 'precosDaCasa', 'abaCarrinho', 'linksParaComprar', 'entregasDaCasa', 'orcamentoDaCasa', 'economiaDaCasa']) assert.match(a, new RegExp('function ' + fn + '\\('), fn);
  // volta ao item e filtro preservados
  assert.match(a, /rascunhos\.set\('precos-busca', e\.nome\)/);
  assert.match(a, /rascunhos\.set\('estoque-busca', i\.nome\)/);
  assert.match(a, /rascunhos\.set\('ofertas-busca', nome\)/);
});
