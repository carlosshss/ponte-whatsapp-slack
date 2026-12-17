'use strict';
// T-0235/UX29 — lista e estoque: quantidade desconhecida ≠ 0, cadastro completo reutilizado e ações contextuais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { criarExtras } = require('./extras');
const { criarMercado } = require('./mercado');
const { criarPainelCasa } = require('./painel-casa');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');
const montar = () => {
  const estado = { extras: { estoque: {} } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const mercado = criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const painel = criarPainelCasa({ estado, salvarEstado() {}, extras, mercado });
  return { estado, extras, painel };
};

test('UX29: cadastro rápido salva marca, embalagem, quantidade disponível e mínimo sem confirmar suposições', () => {
  const { extras, painel } = montar();
  const r = painel.acao({ acao: 'estoqueNovo', nome: 'Arroz 1 kg', estado: 'tem', marca: 'Tio João', qtd: '1', un: 'kg', disponivel: '', minimo: '2' });
  assert.equal(r.ok, true);
  let e = extras.listaEstoque().find((i) => i.nome.toLowerCase() === 'arroz 1 kg');
  assert.equal(e.marca, 'Tio João');
  assert.equal(e.qtdPacote, 1); assert.equal(e.unPacote, 'kg');
  assert.equal(e.qtd, null, 'vazio é desconhecido, não zero');
  assert.equal(e.minimo, 2);
  // 0 é uma quantidade conhecida: vira acabou, não "desconhecido"
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Feijão', estado: 'tem', disponivel: '0', minimo: '1' }).ok, true);
  e = extras.listaEstoque().find((i) => i.nome === 'Feijão');
  assert.equal(e.qtd, 0); assert.equal(e.estado, 'acabou');
  // quantidade positiva vira situação derivada e mínimo é preservado
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Leite 1 L', estado: 'acabou', qtd: '1', un: 'l', disponivel: '3', minimo: '2' }).ok, true);
  e = extras.listaEstoque().find((i) => i.nome === 'Leite 1 L');
  assert.equal(e.qtd, 3); assert.equal(e.estado, 'tem'); assert.equal(e.minimo, 2);
});

test('UX29: validação rejeita fracionado inválido e não deixa item criado pela metade', () => {
  const { extras, painel } = montar();
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Queijo', estado: 'tem', qtd: 'abc', un: 'kg' }).ok, false);
  assert.equal(extras.listaEstoque().some((e) => e.nome === 'Queijo'), false);
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Ovos', estado: 'tem', qtd: '1,5', un: 'un' }).ok, false);
  assert.equal(extras.listaEstoque().some((e) => e.nome === 'Ovos'), false);
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Café 500g', estado: 'tem', qtd: '0,5', un: 'kg', disponivel: '9999' }).ok, false);
  assert.equal(extras.listaEstoque().some((e) => e.nome === 'Café 500g'), false);
  // duplicata continua clara
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'Arroz', estado: 'tem' }).ok, true);
  assert.equal(painel.acao({ acao: 'estoqueNovo', nome: 'arroz', estado: 'tem' }).ok, false);
});

test('UX29: opções de estoque atualizam desconhecido, zero e mínimo; quantidade fora do mínimo mostra comprar', () => {
  const { extras, painel } = montar();
  painel.acao({ acao: 'estoqueNovo', nome: 'Sabão', estado: 'tem', disponivel: '1', minimo: '4' });
  let e = extras.listaEstoque()[0];
  assert.equal(e.qtd, 1); assert.equal(e.minimo, 4);
  assert.equal(painel.acao({ acao: 'estoqueQtd', nome: 'Sabão', disponivel: '6', minimo: '4' }).ok, true);
  e = extras.listaEstoque()[0]; assert.equal(e.qtd, 6); assert.equal(e.minimo, 4); assert.equal(e.estado, 'tem');
  assert.equal(painel.acao({ acao: 'estoqueQtd', nome: 'Sabão', disponivel: '', minimo: '4' }).ok, true);
  e = extras.listaEstoque()[0]; assert.equal(e.qtd, null, 'voltar a desconhecido');
  assert.equal(painel.acao({ acao: 'estoqueQtd', nome: 'Sabão', disponivel: '-1' }).ok, false);
  assert.equal(painel.acao({ acao: 'estoqueQtd', nome: 'Sabão', disponivel: 'abc' }).ok, false);
});

test('UX29: tela usa rótulos inequívocos, mesma ficha no cadastro rápido e ação principal contextual', () => {
  const a = app();
  const novo = a.slice(a.indexOf('function novaEntradaEstoque'), a.indexOf('function botaoBuscarCasa'));
  for (const texto of ['Marca (opcional)', 'Tamanho do pacote (opcional)', 'Unidade do pacote', 'Situação inicial',
    'Quantidade disponível (unidades; vazio = não informada)', 'Mínimo desejado']) assert.ok(novo.includes(texto), texto);
  const item = a.slice(a.indexOf('function itemDoEstoque'), a.indexOf('function estoqueDaCasa'));
  for (const texto of ['Embalagem: ', 'Quantidade disponível: ', 'não informada (diferente de zero)',
    'quantidade a comprar não calculável', 'comprar: ', 'Ver onde comprar', 'Ver preços', 'Já comprei',
    "rascunhos.set('precos-pagina', '1')"]) assert.ok(item.includes(texto), texto);
  assert.match(item, /const marcarComprado = botao\('Já comprei'/);
  assert.match(item, /dobra\('gerir-estoque-' \+ chave, 'Quantidade e opções'/);
  assert.match(item, /rascunhos\.set\('precos-busca', e\.nome\)/);
  const ctr = a.slice(a.indexOf('function controlesDeEstoque'), a.indexOf('function itemDoEstoque'));
  assert.match(ctr, /Quantidade disponível \(unidades; vazio = não informada\)/);
  assert.match(ctr, /Mínimo desejado \(unidades\)/);
  assert.match(ctr, /acao: 'estoqueQtd', nome: e\.nome, disponivel: qtd\.value, minimo: minimo\.value/);
});
