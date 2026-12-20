'use strict';
// T-0235/UX44 — gate de composição: fixture no formato real do estado atravessa extras, vigia, preços, apps, ofertas, painel, compras e planejamento.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarPrecosEstoque } = require('./precos-estoque');
const { criarAppsCasa } = require('./apps-casa');
const { ofertasParaCasa } = require('./ofertas');
const { criarOfertas } = require('./ofertas');
const { criarPainelCasa } = require('./painel-casa');
const { criarCompras } = require('./compras');

const agora = Date.parse('2026-12-17T15:00:00Z');
const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');

function composicao() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-ux44-'));
  const estado = {
    extras: {
      estoque: {
        'Ketchup 1kg': { qtd: null, min: 1, estado: 'acabou' },
        'Arroz 1kg': { qtd: 1, min: 1, estado: 'acabando', qtdPacote: 1, unPacote: 'kg' },
        'Café 500g': { qtd: 0, min: 1, estado: 'acabou', marca: 'Melitta' },
      },
      gastos: [
        { id: 1, dia: '2026-12-01', valor: 100, cat: 'mercado', estab: 'Mercado', area: 'casa' },
        { id: 2, dia: '2026-12-02', valor: 50, cat: 'construção', estab: 'Material', area: 'casa' },
        { id: 3, dia: '2026-12-03', valor: 16.97, cat: 'mercado', nota: true, documento: 'NF-1', estab: 'Mercado' },
        { id: 4, dia: '2026-12-04', valor: 60, cat: 'combustível', estab: 'Posto' },
        { id: 5, dia: '2026-12-05', valor: 70, cat: 'outros', estab: 'Sem escopo' },
      ],
      encomendas: [],
    },
    mercadoProd: { seq: 1, compras: [], itens: [{ id: 1, nome: 'Ketchup 1kg', marca: 'Heinz', qtd: 1, un: 'kg', ofertas: [], historicoPrecos: [], ultimoCheck: agora }] },
    precosEstoque: { migracaoCentavos1512: true, itens: {
      'ketchup 1kg': { nome: 'Ketchup 1kg', hist: [{ dia: '2026-12-15', em: agora - 2 * 86400000, preco: 17.9, titulo: 'Ketchup Heinz 1,01kg', loja: 'amazon' }],
        atual: { loja: 'mercadoLivre', titulo: 'Molho Ketchup Tradicional Cepera Frasco 1,01kg', preco: 13.99, em: agora - 1000 } },
      'café 500g': { nome: 'Café 500g', hist: [],
        atual: { loja: 'amazon', titulo: 'Café Melitta 500g', preco: 22.9, em: agora - 1000 } },
      'arroz 1kg': { nome: 'Arroz 1kg', hist: [{ dia: '2026-12-10', em: agora - 7 * 86400000, preco: 21, titulo: 'Arroz Tipo 1 1kg', loja: 'amazon' }],
        atual: { loja: 'amazon', titulo: 'Arroz Tipo 1 1kg', preco: 24.9, em: agora - 1000 } },
    } },
    ofertasMercado: { hist: [
      { loja: 'Fort Atacadista', produto: 'MOLHO KETCHUP TRADICIONAL CEPERA 1,01KG', preco: 13.99, quando: agora - 1000, origem: 'app' },
      { loja: 'Fort Atacadista', produto: 'Ketchup Heinz 1kg', preco: 18.9, quando: agora - 2000, origem: 'app' },
      { loja: 'Fort Atacadista', produto: 'MOLHO TOMATE HEINZ 240G', preco: 5.49, quando: agora - 3000, origem: 'app' },
    ] },
    compras: { seq: 0, revisao: 1, itens: [], pedidos: [
      { id: 'p1', itens: [], registros: [{ id: 'r1', loja: 'shopee', numero: 'S1', situacao: 'anotado', em: agora - 1000, cat: 'mercado', comprovantes: { compra: { dia: '2026-12-16', centavos: 2500 } } }] },
      { id: 'p2', itens: [], registros: [{ id: 'r2', loja: 'amazon', numero: 'A2', situacao: 'anotado', em: agora - 1000, cat: 'mercado',
        leituraLoja: { situacao: 'processing', envio: null, pagamentos: ['approved'], em: agora - 500 }, comprovantes: { compra: { dia: '2026-12-16', centavos: 3000 } } }] },
    ] },
    linksCompra: [],
  };
  const extras = criarExtras({ base, cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}', agora: () => agora });
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => extras.listaEstoque(), buscar: async () => null, agora: () => agora });
  const appsFake = {
    lerMercado: async (loja) => ({ loja, produtos: [] }),
    buscarNaLoja: async (loja) => ({ loja, produtos: [
      ...(loja === 'mercadoLivre' ? [{ loja, produto: 'Ketchup Cepera 1,01kg', preco: 13.99, frete: 0 }] : []),
      ...(loja === 'amazon' ? [{ loja, produto: 'Ketchup Heinz 1kg', preco: 18.9, frete: 0 }] : []),
    ] }),
    promocoesDaLoja: async (loja) => ({ loja, produtos: [] }),
  };
  const apps = criarAppsCasa({ estado, salvarEstado() {}, apps: appsFake, ofertas: criarOfertas({ base, estado, extras, avisar: async () => false }),
    precos: () => P, listar: () => extras.listaEstoque(), agora: () => agora });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado, appsCasa: () => apps, precosDaLista: () => P.painel() });
  const compras = criarCompras({ estado, salvarEstado() {}, extras, mercado, contas: null, navegador: null, agora: () => agora });
  return { base, estado, extras, mercado, P, apps, painel, compras, fim: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test('UX44: fixture composta mantém a mesma marca/identidade em estoque, preços, apps, ofertas, painel e WhatsApp', async () => {
  const c = composicao();
  try {
    const estoque = c.extras.listaEstoque();
    const ketchup = estoque.find((i) => /ketchup/i.test(i.nome));
    assert.equal(ketchup.marca, 'Heinz');
    assert.equal(ketchup.fichaFonte?.marca, 'vigia');
    const [pk] = c.P.painel().filter((i) => /ketchup/i.test(i.nome));
    assert.equal(pk.estadoCotacao, 'incompativel');
    assert.equal(pk.preco, null);
    assert.match(pk.motivo, /marca/);
    const busca = await c.apps.buscarItem(ketchup, { registrar: false });
    assert.equal(busca.melhor?.produto, 'Ketchup Heinz 1kg');
    assert.ok(busca.porLoja.every((x) => !/Cepera/.test(x.melhor?.produto || '')));
    const { ofertas } = ofertasParaCasa(c.estado, estoque, agora);
    const cepera = ofertas.find((o) => /CEPERA/.test(o.produto));
    assert.deepEqual(cepera.itens, []);
    assert.ok(cepera.itensDetalhe.every((x) => x.grau === 'incompativel'));
    const heinz = ofertas.find((o) => /^Ketchup Heinz/.test(o.produto));
    assert.deepEqual(heinz.itens, ['Ketchup 1kg']);
    const molho = ofertas.find((o) => /MOLHO TOMATE HEINZ/.test(o.produto));
    assert.deepEqual(molho.itens, [], 'molho 240g não é ketchup 1kg');
    const dados = c.painel.dados();
    assert.equal(dados.estoque.find((i) => /ketchup/i.test(i.nome)).marca, 'Heinz');
    assert.equal(dados.precosDaLista.find((i) => /ketchup/i.test(i.nome)).preco, null);
    assert.equal(c.P.textoLista().match(/13,99/g)?.length || 0, 0, 'Cepera não aparece no texto da lista');
    assert.equal(c.P.planoMensal().itens.find((i) => /ketchup/i.test(i.nome)).preco, null);
    assert.doesNotMatch(c.P.textoLocal(), /13,99/);
  } finally { c.fim(); }
});

test('UX44: orçamento, pedidos desconhecidos, importação e links respeitam o contrato na mesma fixture', (t) => {
  // a fixture é de 17/12/2026: o relógio fica nesse dia, senão a leitura da loja "envelhece" e o pedido sai de A caminho
  t.mock.timers.enable({ apis: ['Date'], now: agora });
  const c = composicao();
  try {
    const dados = c.painel.dados();
    const o = dados.orcamento;
    assert.equal(o.total.realizado, 166.97, '100+50+16.97 do doméstico; combustível e sem escopo ficam fora');
    assert.equal(o.aClassificar.quantidade, 1);
    assert.equal(o.aClassificar.total, 70);
    assert.equal(o.excluidosPorMotivo.fora_escopo, 1);
    const soma = Math.round(Object.values(o.porFonte).reduce((s, f) => s + f.total, 0) * 100) / 100;
    assert.equal(soma, o.total.conhecido);
    const unknown = dados.entregas.entregas.find((e) => e.numero === 'S1');
    assert.equal(unknown.etapa, 'desconhecida');
    assert.equal(dados.entregas.aCaminho.length, 1, 'só o pedido em separação com leitura entra a caminho');
    assert.ok(!dados.entregas.aCaminho.some((e) => e.numero === 'S1'));
    const r = c.compras.acao({ acao: 'importar', revisao: c.estado.compras.revisao });
    assert.equal(r.ok, true);
    const itens = c.estado.compras.itens;
    assert.ok(itens.length >= 2);
    assert.ok(itens.every((i) => i.quantidadeAConfirmar === true && i.qtd === null), 'sem histórico fica quantidade a confirmar');
    const salvo = c.painel.acao({ acao: 'linkColar', link: 'https://www.amazon.com.br/s?k=ketchup+heinz', produto: 'Ketchup 1kg' });
    assert.equal(salvo.ok, true);
    assert.equal(c.estado.linksCompra.length, 1);
    assert.equal(c.estado.linksCompra[0].tipo, 'busca');
    assert.match(c.estado.linksCompra[0].tipoRotulo || c.painel.dados().linksCompra[0].tipoRotulo, /busca/i);
  } finally { c.fim(); }
});

test('UX44: gate estático rejeita regressões de falso vínculo, escopo e promessas antigas', () => {
  const a = app();
  assert.doesNotMatch(a, /preço\(s\) atual\(is\)/);
  assert.doesNotMatch(a, /Carrinho \/ Registro/);
  assert.doesNotMatch(a, /Não ponho nada no carrinho das lojas por enquanto.*site da loja/i);
  assert.match(a, /quadroAppsLojas\(x\.appsLojas\)/);
  assert.match(a, /A Ponte faz/);
  assert.match(a, /Você faz no aplicativo/);
  assert.match(a, /Gmail não consultado nesta sessão/);
  assert.match(a, /confirmado pela loja/);
  // a suíte nova cobre composição e não altera produção; relatório/handoff existem no repositório
  // (o pacote instalado no celular não leva tarefas/, então a conferência só roda onde a pasta existe)
  const tarefas = path.join(__dirname, 'tarefas');
  if (fs.existsSync(tarefas)) assert.ok(fs.existsSync(path.join(tarefas, 'T-0235-ux-execucao-ux37-44.md')));
});
