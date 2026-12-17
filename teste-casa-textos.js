'use strict';
// G5 — textos e limpeza do "só apps": zero termos legados de site/carrinho/navegador/checkout
// nas telas ativas da Casa; botões do site continuam escondidos; rótulos não se repetem.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { matrizDaLoja } = require('./compras-capacidades');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');

test('Casa G5: matriz de capacidades em modo apps não tem site, navegador nem checkout', () => {
  for (const loja of ['amazon', 'mercadoLivre', 'shopee']) {
    for (const m of matrizDaLoja(loja, false, false, false, false, true)) {
      assert.doesNotMatch(m.estado, /site|navegador|checkout|homologa/i, loja + ' › ' + m.nome + ': ' + m.estado);
    }
  }
  assert.equal(matrizDaLoja('amazon', false, false, false, false, true).find((m) => m.id === 'carrinho').estado, 'Não por enquanto; a Ponte salva o link');
  assert.equal(matrizDaLoja('amazon', false, false, false, false, true).find((m) => m.id === 'pagamento').estado, 'Você, no app da loja');
  // quem monta o painel sempre passa o modo apps (o do navegador fica desligado junto do site)
  const compras = fs.readFileSync(path.join(__dirname, 'compras.js'), 'utf8');
  assert.match(compras, /matrizDaLoja\(id, !!api, !!pedidos, temSessao && !!nav, !!nav, !!appsCelular\)/);
});

test('Casa G5: telas ativas da Casa não falam em site, navegador, checkout nem Amazon', () => {
  const a = app();
  // frases antigas trocadas não existem mais
  assert.doesNotMatch(a, /Você conclui a compra, o pagamento e a devolução no site da loja/);
  assert.doesNotMatch(a, /'Ver na Amazon'/);
  assert.doesNotMatch(a, /totais do checkout já com frete/);
  assert.doesNotMatch(a, /Confira o endereço no site/);
  // os restos de site continuam presos atrás da chave do site desligado
  assert.match(a, /c\.siteDasLojas \? carrinhosExternos\(c\) : null/);
  assert.match(a, /c\.siteDasLojas \? painelCestasP3\(c\) : null/);
  assert.match(a, /c\.siteDasLojas \? 'Pesquisar acompanhados' : 'Pesquisar nos apps'/);
  assert.match(a, /buscarCompras\(q\.value, !c\.siteDasLojas\)/);
  assert.match(a, /c\.siteDasLojas \? el\('div', \{ class: 'botoes' \}, \(r\.links \|\| \[\]\)\.map/);
});

test('Casa G5: rótulos de situação e nomes de tela não se repetem nem usam jargão', () => {
  const a = app();
  // Preços online mostra só preço: os botões Tem/Acabando/Acabou são só da Lista e estoque
  const precos = a.slice(a.indexOf('function precosDaCasa'), a.indexOf('function estadoPreco'));
  assert.doesNotMatch(precos, /botoesSituacao|itemDoEstoque/, 'Preços não repete a régua de situação');
  // as duas telas de lista/estoque têm o mesmo título, sem jargão
  assert.match(a, /secao\('estoque', 'Lista e estoque'/);
  assert.doesNotMatch(a, /'Lista de reposição e estoque'|'Estoque e lista de compras'/);
  // a fonte das telas novas usa o nome simples, sem ".js"
  assert.doesNotMatch(a, /Fonte: (lotes|recorrencias)\.js/);
  assert.match(a, /const FONTE_SIMPLES = \{ 'lotes\.js': 'estoque da casa'/);
  // nada de "Em dia" para equipamento (já coberto em teste-casa-pendencias) nem cartão 0 falso
  const equip = a.slice(a.indexOf('function equipamentosDaCasa'), a.indexOf('function', a.indexOf('function equipamentosDaCasa') + 10));
  assert.doesNotMatch(equip, /Em dia/);
});

test('Casa G5: textos do painel da Casa dizem apps e link salvo, sem carrinho das lojas', () => {
  const { criarPainelCasa } = require('./painel-casa');
  const os = require('node:os');
  const { criarExtras } = require('./extras');
  const { criarMercado } = require('./mercado');
  const estado = {};
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  const r = painel.acao({ acao: 'estoqueNovo', nome: 'Café', estado: 'tem', buscar: true });
  assert.match(r.texto, /Buscando preço de Café online/, 'o texto continua o das telas aprovadas');
  const a = app();
  assert.match(a, /Não ponho nada no carrinho|Não ponho no carrinho por enquanto|não põe nada no carrinho das lojas por enquanto/i);
  assert.match(a, /guarda o link aqui/);
});

test('Casa UX03/UX04/UX11/UX12: navegação enxuta, apps sob demanda, carrinho interno e entregas sem duplicar', () => {
  const a = app();
  assert.match(a, /Carrinho de planejamento \(interno\)/);
  assert.match(a, /resultadoPesquisaApps\(r, loja\)/);
  assert.match(a, /'links-tipo', 'select'/);
  assert.match(a, /function entregasDaCasa/);
  assert.doesNotMatch(a, /abaCarrinho\(id\), encomendas\(\)/, 'pedidos não aparecem em duas listas');
  const apps = a.slice(a.indexOf('function quadroAppsLojas'), a.indexOf('function formularioHorariosApps'));
  assert.match(apps, /casa-apps-resumo/);
  assert.match(apps, /dobra\('casa-apps-detalhe'/);
  assert.match(apps, /Atualizar mercados/); assert.match(apps, /Atualizar lojas/); assert.match(apps, /Atualizar tudo/);
  assert.match(apps, /Mercados/); assert.match(apps, /Lojas online/);
  assert.match(a, /O que falta, onde compensa e o que já foi comprado/);
});
