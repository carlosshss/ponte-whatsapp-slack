'use strict';
// T-0235/UX31 — preços online, legados, acompanhar produto e links com contexto.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarPainelCasa } = require('./painel-casa');
const { criarAppsCasa } = require('./apps-casa');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const montar = (comApps = false) => {
  const estado = { extras: { estoque: {}, vigias: [{ id: 1, url: 'https://www.amazon.com.br/dp/B0OLD', alvo: 10, ultimo: 12.5, sucesso: Date.now() }] } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  let apps = null;
  if (comApps) {
    apps = criarAppsCasa({ estado, salvarEstado() {}, apps: { lerMercado: async (loja) => ({ loja, produtos: [] }), buscarNaLoja: async (loja) => ({ loja, produtos: [] }), promocoesDaLoja: async (loja) => ({ loja, produtos: [] }) }, ofertas: { registrarDoApp() {} }, listar: () => extras.listaEstoque() });
  }
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado, appsCasa: () => apps });
  return { estado, extras, mercado, painel, apps };
};

test('UX31: vigia legado fica marcado como histórico externo e não entra como atual nem comparação', () => {
  const { painel } = montar();
  const d = painel.dados();
  const legado = d.precos.find((p) => p.origem === 'link');
  assert.ok(legado);
  assert.equal(legado.resultado.valor, 12.5);
  const a = app();
  const est = a.slice(a.indexOf('function estadoPreco'), a.indexOf('function editarProdutoForm'));
  assert.match(est, /p\.origem === 'link'/);
  assert.match(est, /Histórico externo \(não atualizado pelos apps\)/);
  const card = a.slice(a.indexOf('function cartaoPreco('), a.indexOf('function painelPosCompraP3'));
  assert.match(card, /Origem: histórico externo de site fora dos seis apps/);
  assert.match(card, /Ver link histórico/);
  assert.match(card, /Novo histórico não é buscado aqui/);
  assert.match(card, /legado \? null : botao/);
});

test('UX31: acompanhar produto não mexe no estoque por padrão e só cria situação escolhida', () => {
  const { extras, painel, mercado } = montar();
  const r1 = painel.acao({ acao: 'acompanharProduto', nome: 'Café Pilão 500g', alvo: '25,00', destino: 'acompanhar' });
  assert.equal(r1.ok, true);
  assert.match(r1.texto, /Não alterei a Lista e estoque/);
  assert.equal(extras.listaEstoque().length, 0);
  assert.ok(mercado.listaPainel().some((p) => /Café Pilão/.test(p.nome)));
  const r2 = painel.acao({ acao: 'acompanharProduto', nome: 'Arroz 1kg', alvo: '', destino: 'estoque-acabou' });
  assert.equal(r2.ok, true);
  assert.match(r2.texto, /Também criei na Lista e estoque/);
  const arroz = extras.listaEstoque().find((e) => /Arroz/.test(e.nome));
  assert.ok(arroz);
  assert.equal(arroz.estado, 'acabou', 'não marcou disponível sem evidência');
  const r3 = painel.acao({ acao: 'acompanharProduto', nome: 'Feijão', alvo: 'abc' });
  assert.equal(r3.ok, false);
  const r4 = painel.acao({ acao: 'acompanharProduto', nome: 'Feijão', alvo: '', qtd: 'abc' });
  assert.equal(r4.ok, false);
});

test('UX31: atualizar todos usa a fila única dos apps quando disponível', () => {
  const { painel, apps } = montar(true);
  let chamado = null;
  const orig = apps.atualizar;
  apps.atualizar = (alvo) => { chamado = alvo; return orig(alvo === 'lojas' ? 'lojas' : alvo); };
  const r = painel.acao({ acao: 'procurarTudo' });
  assert.equal(r.ok, true);
  assert.equal(chamado, 'lojas');
});

test('UX31: telas de Preços e Links mostram origem, ação contextual, link ausente e zero versus filtro', () => {
  const a = app();
  const precos = a.slice(a.indexOf('function precosDaCasa'), a.indexOf('function estadoPreco'));
  for (const texto of ['Só acompanhar o preço (não altera Lista e estoque)',
    'Criar na Lista e estoque — acabou', 'em estoque (só se você já tem)', 'acao: \'acompanharProduto\'',
    'Onde guardar', 'Da lista de compras']) assert.ok(a.includes(texto) || precos.includes(texto), texto);
  assert.doesNotMatch(precos, /Atualizar todos os produtos/);
  const lista = a.slice(a.indexOf('function cartaoPrecoDaLista'), a.indexOf('function precosDaListaDeCompras'));
  assert.match(lista, /etiqueta\('Da lista de compras'/);
  assert.match(lista, /Acompanhamento adicional/);
  const links = a.slice(a.indexOf('function linksParaComprar'), a.indexOf('function sugestoesDeNomes'));
  for (const texto of ["'origem: ' + (l.origem || 'painel')", "Abrir anúncio", "Abrir link colado", "Ver busca na loja",
    "frete não informado", "Nenhum link com esse filtro", "Nenhum link salvo ainda"]) assert.ok(links.includes(texto), texto);
  assert.match(a, /link do anúncio indisponível/);
});
