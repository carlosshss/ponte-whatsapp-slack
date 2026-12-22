'use strict';
// f11-1 — casca do painel: 5 abas e sub-abas, endereços antigos redirecionados, topo único "Atualizado às HH:MM",
// menu ⋯, janela de detalhe modelo, peças comuns (selo, linha de item, cartão de resumo) e tokens do protótipo.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { carregarApp, texto, doTipo, comClasse, clicar } = require('./painel-dom-fixture');
const dados = (app, codigo) => { const v = app.definir(codigo); return v === undefined ? v : JSON.parse(JSON.stringify(v)); }; // traz o valor do contexto isolado
const lerArq = (...p) => fs.readFileSync(path.join(__dirname, ...p), 'utf8');

test('f11-1 a) o menu tem 5 abas e as sub-abas são as do protótipo', () => {
  const app = carregarApp('#hoje');
  assert.deepEqual(dados(app, 'MENU.map((m) => m[2])'), ['Hoje', 'Dinheiro', 'Casa', 'Aspirador', 'Robô']);
  assert.deepEqual(dados(app, 'SUBABAS.dinheiro.map((s) => s[1])'), ['Mês', 'Contas', 'Extrato', 'Longo prazo']);
  assert.deepEqual(dados(app, 'SUBABAS.casa.map((s) => s[1])'), ['Lista', 'Pedidos']);
  assert.deepEqual(dados(app, 'SUBABAS.robo.map((s) => s[1])'), ['Estado', 'Atividade', 'Ajustes']);
  assert.equal(app.definir('SUBABAS.hoje'), undefined);
  assert.equal(app.definir('SUBABAS.aspirador'), undefined);
  app.ctx.montarPainel();
  const lateral = comClasse(app.ctx.document.getElementById('raiz'), 'nav-principal')[0];
  assert.deepEqual(doTipo(lateral, 'a').map((a) => a.attrs.href), ['#hoje', '#dinheiro', '#casa', '#aspirador', '#robo']);
});

test('f11-1 b) endereços antigos viram o endereço novo', () => {
  const app = carregarApp('#hoje');
  const novo = (hash) => { app.ctx.location.hash = hash; return app.definir('rotaPublica(destinoAtual())'); };
  const TABELA = {
    '#arvore': 'robo/atividade', '#arvore/geral': 'robo/atividade', '#robo': 'robo/estado', '#robo/conexao': 'robo/estado', '#robo/diagnostico': 'robo/estado', '#robo/fontes': 'robo/estado',
    '#robo/historico': 'robo/atividade', '#robo/auditoria': 'robo/atividade', '#robo/notificacoes': 'robo/atividade',
    '#robo/configuracoes': 'robo/ajustes', '#robo/memoria': 'robo/ajustes', '#robo/assistente': 'robo/ajustes', '#robo/preferencias': 'robo/ajustes',
    '#dinheiro': 'dinheiro/mes', '#dinheiro/agora': 'dinheiro/mes', '#dinheiro/resumo': 'dinheiro/mes', '#dinheiro/contas': 'dinheiro/contas', '#dinheiro/cartoes': 'dinheiro/contas',
    '#dinheiro/extrato': 'dinheiro/extrato', '#dinheiro/gastos': 'dinheiro/extrato', '#dinheiro/banco': 'dinheiro/extrato',
    '#dinheiro/longo-prazo': 'dinheiro/longo-prazo', '#dinheiro/financiamentos': 'dinheiro/longo-prazo', '#dinheiro/projecao': 'dinheiro/longo-prazo',
    '#casa': 'casa/lista', '#casa/falta': 'casa/lista', '#casa/onde-comprar': 'casa/lista', '#casa/estoque': 'casa/lista', '#casa/ofertas': 'casa/lista',
    '#casa/compras': 'casa/pedidos', '#casa/pedidos': 'casa/pedidos', '#casa/encomendas': 'casa/pedidos', '#casa/links': 'casa/pedidos',
    '#hoje': 'hoje', '#hoje/atalhos': 'hoje', '#hoje/pendencias': 'hoje', '#hoje/agenda': 'hoje/agenda', '#aspirador': 'aspirador', '#busca': 'busca',
  };
  for (const [antigo, alvo] of Object.entries(TABELA)) assert.equal(novo(antigo), alvo, antigo);
  // registros abertos mantêm o endereço
  assert.equal(novo('#casa/carrinho/aaaaaaaaaa'), 'casa/carrinho/aaaaaaaaaa');
  assert.equal(novo('#dinheiro/contas/7'), 'dinheiro/contas/7');
});

test('f11-1 c) normalizarRota reescreve o endereço antigo sem criar histórico e lembra o nome antigo', () => {
  const app = carregarApp('#robo/memoria');
  const trocas = [];
  app.ctx.history.replaceState = (_e, _t, url) => { trocas.push(url); app.ctx.location.hash = url; };
  assert.equal(app.definir('normalizarRota()'), true);
  assert.deepEqual(trocas, ['#robo/ajustes']);
  // o bloco antigo (Memória) continua abrindo
  assert.equal(app.definir('destinoAtual()[3]'), 'memoria');
  assert.equal(app.definir('normalizarRota()'), false, 'endereço já novo não é reescrito');
  assert.equal(trocas.length, 1);
  app.ctx.location.hash = '#dinheiro/mes';
  assert.equal(app.definir('normalizarRota()'), false);
});

test('f11-1 d) o topo é único: busca, estado, "Atualizado às HH:MM", atualizar e menu ⋯; a hora some do resto da tela', () => {
  const app = carregarApp('#dinheiro/mes');
  app.definir('ultimaLeitura = new Date(2026, 11, 21, 18, 8)');
  app.ctx.montarPainel();
  const raiz = app.ctx.document.getElementById('raiz');
  const topo = comClasse(raiz, 'topo')[0];
  assert.ok(comClasse(topo, 'busca-topo').length === 1);
  assert.equal(comClasse(topo, 'menu-mais-botao').length, 1);
  assert.equal(doTipo(topo, 'time').length, 1);
  assert.equal(app.definir('textoAtualizado()'), 'Atualizado às 18:08');
  assert.ok(doTipo(topo, 'time')[0].classList.contains('atualizado-topo'));
  // acabou o caminho de navegação e o texto "Tela atualizada" no topo
  assert.equal(raiz.todos((n) => n.attrs.id === 'local-painel').length, 0);
  assert.doesNotMatch(texto(topo), /Tela atualizada/);
  // sem leitura confirmada, diz isso
  app.definir('ultimaLeitura = null');
  assert.equal(app.definir('textoAtualizado()'), 'Sem leitura confirmada');
  // no celular a hora vem embaixo do título
  const cab = app.definir('cabecalho')('Dinheiro', 'Dezembro');
  assert.equal(comClasse(cab, 'atualizado-titulo').length, 1);
});

test('f11-1 e) menu ⋯: atualizar, tema, ajustes, atividade e sair', () => {
  const app = carregarApp('#hoje');
  const area = app.ctx.menuMais();
  const botao = comClasse(area, 'menu-mais-botao')[0], menu = comClasse(area, 'menu-mais')[0];
  assert.equal(botao.textContent, '⋯');
  assert.equal(menu.hidden, true);
  clicar(botao);
  assert.equal(menu.hidden, false);
  assert.equal(botao.attrs['aria-expanded'], 'true');
  const t = texto(menu);
  for (const rotulo of ['Atualizar agora', 'Ajustes do robô', 'Atividade e publicações', 'Sair do painel']) assert.match(t, new RegExp(rotulo));
  assert.match(t, /Automático|Claro|Escuro/);
  assert.deepEqual(doTipo(menu, 'a').map((a) => a.attrs.href), ['#robo/ajustes', '#robo/atividade']);
  clicar(botao);
  assert.equal(menu.hidden, true);
});

test('f11-1 f) janela de detalhe: título, valor, apoio, ações e um único Voltar; Esc, Voltar e fundo fecham e devolvem o foco', () => {
  const app = carregarApp('#hoje');
  const doc = app.ctx.document, raiz = doc.getElementById('raiz');
  let fechou = 0;
  const acao = app.ctx.el('button', { type: 'button', class: 'btn-principal' }, 'Marcar como paga');
  const j = app.ctx.abrirJanelaDetalhe({ titulo: 'Conta de luz', valor: 'R$ 120,00', apoio: 'vence em 3 dias', corpo: app.ctx.el('p', {}, 'Detalhe'), acoes: [acao], aoFechar: () => { fechou++; } });
  assert.match(texto(j.fundo), /Conta de luz.*R\$ 120,00.*vence em 3 dias.*Detalhe.*Marcar como paga/s);
  assert.equal(texto(j.fundo).match(/← Voltar/g).length, 1);
  assert.equal(j.janela.attrs.role, 'dialog');
  assert.equal(j.janela.attrs['aria-modal'], 'true');
  assert.equal(raiz.attrs.inert, '', 'o resto da tela fica inerte');
  assert.ok(doc.body.classList.contains('janela-aberta'));
  assert.ok(doc.body.children.includes(j.fundo));
  // Esc fecha
  for (const f of j.fundo.listeners.keydown || []) f({ key: 'Escape', preventDefault() {} });
  assert.equal(fechou, 1);
  assert.equal(raiz.attrs.inert, undefined);
  assert.ok(!doc.body.classList.contains('janela-aberta'));
  assert.ok(!doc.body.children.includes(j.fundo));
  // Voltar fecha; abrir outra no lugar da primeira fecha a anterior
  const k = app.ctx.abrirJanelaDetalhe({ titulo: 'Outra' });
  clicar(comClasse(k.fundo, 'janela-voltar')[0]);
  assert.ok(!doc.body.children.includes(k.fundo));
  const m = app.ctx.abrirJanelaDetalhe({ titulo: 'Um' }), n = app.ctx.abrirJanelaDetalhe({ titulo: 'Dois' });
  assert.ok(!doc.body.children.includes(m.fundo) && doc.body.children.includes(n.fundo));
  for (const f of n.fundo.listeners.click || []) f({ target: n.fundo });
  assert.ok(!doc.body.children.includes(n.fundo), 'tocar fora fecha');
});

test('f11-1 g) peças comuns: selo com texto, linha de item e cartão de resumo', () => {
  const app = carregarApp('#hoje');
  const { el } = app.ctx;
  for (const tom of ['ok', 'aviso', 'ruim', 'neutro']) assert.ok(app.definir('selo')('Texto', tom).classList.contains('selo-' + tom));
  assert.ok(app.definir('selo')('x', 'inventado').classList.contains('selo-neutro'));
  const linha = app.ctx.linhaItem({ nome: 'Conta de luz', apoio: 'vence dia 25', valor: 'R$ 120,00', acao: el('button', {}, 'Pagar'), selo: app.definir('selo')('Em dia', 'ok'), href: 'dinheiro/contas/1' });
  assert.ok(linha.classList.contains('item-linha'));
  assert.match(texto(linha), /Conta de luz.*vence dia 25.*Em dia.*R\$ 120,00.*Pagar/s);
  assert.equal(doTipo(linha, 'a')[0].attrs.href, '#dinheiro/contas/1');
  let abriu = 0;
  const botao = comClasse(app.ctx.linhaItem({ nome: 'X', aoAbrir: () => { abriu++; } }), 'item-linha-abrir')[0];
  clicar(botao);
  assert.equal(abriu, 1);
  const cartao = app.definir('cartaoResumo')({ rotulo: 'Falta pagar', valor: 'R$ 500,00', apoio: 'próximos 30 dias', destaque: true });
  assert.ok(cartao.classList.contains('cartao-resumo') && cartao.classList.contains('cartao-resumo-destaque'));
  assert.match(texto(cartao), /Falta pagar.*R\$ 500,00.*próximos 30 dias/s);
});

test('f11-1 h) Robô › Estado reúne as leituras que saíram do cabeçalho; Casa e Robô usam as sub-abas novas', () => {
  const app = carregarApp('#robo/estado');
  app.definir('ultimaLeitura = new Date(2026, 11, 21, 18, 8)');
  const tela = app.ctx.abaRobo({ opcoes: [], avisos: [], auditoria: [], vigiaFontes: [] }, ...app.destinoAtual().slice(1));
  assert.match(texto(tela), /Estado.*Atividade.*Ajustes/s);
  assert.match(texto(tela), /Quando os dados foram lidos/);
  assert.match(texto(tela), /Tela atualizada/);
  assert.deepEqual(doTipo(tela, 'a').filter((a) => a.attrs['aria-current'] === 'page').map((a) => a.textContent), ['Estado']);
});

test('f11-1 i) arquivo novo registrado no index.html, na lista fixa do painel e abaixo do limite de linhas', () => {
  const html = lerArq('painel-web', 'index.html');
  assert.ok(html.indexOf('/app-casca.js') > 0 && html.indexOf('/app-casca.js') < html.indexOf('/app.js'));
  assert.match(lerArq('painel.js'), /\|casca\)\\\.js/);
  assert.ok(lerArq('painel-web', 'app-casca.js').split('\n').length < 900);
});

test('f11-1 j) tokens do protótipo no CSS: escala de letra, três botões, selos, cartão e barra de baixo no celular', () => {
  const css = lerArq('painel-web', 'app.css');
  for (const token of ['--t-titulo: 24px', '--t-secao: 17px', '--t-destaque: 28px', '--t-item: 15px', '--t-apoio: 13px', '--t-min: 12px', '--pn-mint:'])
    assert.ok(css.includes(token), token);
  for (const cls of ['.btn-principal', '.btn-secundario', '.btn-link', '.selo-ok', '.selo-aviso', '.selo-ruim', '.selo-neutro', '.item-linha', '.cartao-resumo', '.janela-detalhe', '.menu-mais'])
    assert.ok(css.includes(cls + ' {') || css.includes(cls + ','), cls);
  assert.match(css, /@media \(max-width: 780px\) \{\s*\.nav-principal \{ grid-template-columns: repeat\(5,/);
});

test('painel: nenhum nome global se repete entre os arquivos da tela (o último a carregar trocaria a função do outro)', () => {
  const fs = require('node:fs'), pasta = require('node:path').join(__dirname, 'painel-web'), donos = new Map(), repetidos = [];
  for (const arquivo of fs.readdirSync(pasta).filter((f) => /^app.*\.js$/.test(f))) {
    for (const [, nome] of fs.readFileSync(require('node:path').join(pasta, arquivo), 'utf8').matchAll(/^(?:async )?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      if (donos.has(nome)) repetidos.push(nome + ': ' + donos.get(nome) + ' e ' + arquivo);
      donos.set(nome, arquivo);
    }
  }
  assert.ok(donos.size > 100, 'leu os arquivos da tela');
  assert.deepEqual(repetidos, []);
});
