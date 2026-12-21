'use strict';
// Casa/f01 etapa 3 — embalagem preenchida: o tamanho do pacote vem da última nota ou compra do item;
// sem dado o item fica "a confirmar" e vira pergunta com botões; nunca palpite. Dados fictícios.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const A = require('./apps-casa');
const E = require('./embalagem-item');
const { criarExtras } = require('./extras');
const { criarPainelCasa } = require('./painel-casa');

const nota = (dia, nome, pacote_qtd, pacote_un) => ({ dia, loja: 'Mercado Teste', nota: 'n|' + dia, nome, qtd: 1, un: 'un', total: 20, cat: 'mercado', pacote_qtd, pacote_un });
function montar(extra = {}) {
  const estado = { extras: { estoque: { 'toalha umedecida': { estado: 'acabou' } } }, mercadoProd: { compras: [] }, precosEstoque: { itens: {} }, ...extra };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  return { estado, extras, item: () => extras.listaEstoque().find((i) => i.nome === 'toalha umedecida') };
}
const R35 = 'Toalha Umedecida 400 un Baby Teste'; // R$ 35,00
const R899 = 'Toalha Umedecida 80 un Baby Teste'; // R$ 8,99
// a embalagem vai explícita para o contrato (nada de marca escondida no item)
const motivo = (item, titulo, estado) => A.motivoEstruturado(item, titulo, { embalagem: E.embalagemParaItem(item, estado) });

test('embalagem: toalha umedecida R$ 35 × R$ 8,99 sem saber o tamanho não é comparação confirmada', () => {
  const { item, estado } = montar(); // sem nota nem compra
  assert.equal(E.embalagemParaItem(item(), estado).estado, 'a_confirmar');
  assert.equal(Object.getOwnPropertyDescriptor(item(), 'embalagemAConfirmar'), undefined, 'sem marca escondida no item');
  for (const titulo of [R35, R899]) {
    const m = motivo(item(), titulo, estado);
    assert.ok(m, 'não pode confirmar sem saber o pacote: ' + titulo);
    assert.equal(m.tipo, 'medida_cadastro_indefinida');
  }
});

test('embalagem: com a última nota (80 un) só o pacote de 80 vale; o de 400 deixa de ser confundido', () => {
  const { item, estado } = montar({ mercadoProd: { compras: [nota('2026-11-01', 'Toalha umedecida', 120, 'un'), nota('2026-12-02', 'Toalha umedecida', 80, 'un')] } });
  assert.equal(item().qtdPacote, 80);
  assert.equal(item().unPacote, 'un');
  assert.equal(item().embalagemFonte, 'nota');
  assert.equal(E.embalagemParaItem(item(), estado).estado, 'preenchida');
  assert.equal(motivo(item(), R899, estado), null, 'o pacote de 80 un é o mesmo');
  assert.ok(motivo(item(), R35, estado), 'o kit de 400 un não é');
});

test('embalagem: ordem das fontes e nada de palpite', () => {
  const nome = 'Toalha umedecida';
  assert.deepEqual(E.embalagemDoItem({ nome }), { estado: 'a_confirmar' });
  const compras = [nota('2026-12-02', nome, 80, 'un'), nota('2026-12-09', 'Outro produto', 500, 'g')];
  assert.equal(E.embalagemDoItem({ nome }, { compras }).qtd, 80);
  // nota de outro item nunca vale
  assert.equal(E.embalagemDoItem({ nome: 'Arroz' }, { compras }).estado, 'a_confirmar');
  // compra por pedido (oferta escolhida) quando não há nota
  const pedidos = [{ id: 'p1', situacao: 'enviado', preparadoEm: 5, registros: [{ loja: 'amazon', numero: 'X1' }], itens: [{ nome, qtd: 1, oferta: { nome: 'Toalha umedecida 100 un Teste' } }] }];
  assert.equal(E.embalagemDoItem({ nome }, { pedidos }).qtd, 100);
  assert.equal(E.embalagemDoItem({ nome }, { pedidos }).fonte, 'compra');
  // pedido sem registro (só revisão) ou cancelado não é compra
  assert.equal(E.embalagemDoItem({ nome }, { pedidos: [{ ...pedidos[0], registros: [] }] }).estado, 'a_confirmar');
  assert.equal(E.embalagemDoItem({ nome }, { pedidos: [{ ...pedidos[0], situacao: 'cancelado' }] }).estado, 'a_confirmar');
  // a resposta do dono vence a nota; o cadastro vence tudo; o nome com medida vale
  const respostas = { [require('./util').chaveProduto(nome)]: { qtd: 120, un: 'un', em: 1 } };
  assert.equal(E.embalagemDoItem({ nome }, { compras, respostas }).fonte, 'dono');
  assert.equal(E.embalagemDoItem({ nome, qtdPacote: 60, unPacote: 'un' }, { compras, respostas }).fonte, 'cadastro');
  assert.equal(E.embalagemDoItem({ nome: 'Arroz 1 kg' }).fonte, 'nome');
  // nota em kg vira gramas
  assert.deepEqual(E.embalagemDoItem({ nome: 'Arroz' }, { compras: [nota('2026-12-03', 'Arroz', 5, 'kg')] }), { estado: 'preenchida', qtd: 5000, un: 'g', fonte: 'nota', em: Date.parse('2026-12-03'), origem: 'n|2026-12-03' });
});

test('embalagem: sem nota nem compra a pergunta sai com botões, uma vez, e a resposta fica guardada', async () => {
  const em = Date.parse('2026-12-20T12:00:00Z');
  const { estado } = montar({ precosEstoque: { itens: { 'toalha umedecida': { nome: 'toalha umedecida', hist: [
    { titulo: R899, preco: 8.99 }, { titulo: R35, preco: 35 }, { titulo: 'Toalha Umedecida 80 un Outra Marca', preco: 9.5 }] } } } });
  const enviadas = [];
  const perguntar = async (titulo, opcoes) => { enviadas.push({ titulo, opcoes }); return true; };
  const args = { estado, lista: [{ nome: 'toalha umedecida', estado: 'acabou' }], perguntar, agora: () => em };
  assert.equal(await E.perguntarPendentes(args), 'toalha umedecida');
  assert.equal(enviadas.length, 1);
  assert.equal(enviadas[0].titulo, 'Qual o tamanho do pacote de toalha umedecida?');
  assert.ok(enviadas[0].opcoes.includes('toalha umedecida: 80 un') && enviadas[0].opcoes.includes('toalha umedecida: 400 un'));
  assert.equal(enviadas[0].opcoes.at(-1), 'toalha umedecida: Não sei agora');
  assert.equal(await E.perguntarPendentes(args), null, 'não repete a pergunta');
  // painel lista a mesma pendência com os mesmos tamanhos
  const pend = E.pendenciasDoPainel(args.lista, estado);
  assert.equal(pend.length, 1);
  assert.deepEqual(pend[0].opcoes.map((o) => o.rotulo).sort(), ['400 un', '80 un']);
  // o dono toca um botão: a resposta fica guardada e o item passa a ter o pacote
  assert.match(E.tocarEmbalagem(estado, 'toalha umedecida: 80 un', em + 1000), /80 un/);
  assert.equal(estado.embalagensItens.respostas['toalha umedecida'].qtd, 80);
  assert.equal(E.embalagemDoItem({ nome: 'toalha umedecida' }, { respostas: estado.embalagensItens.respostas }).fonte, 'dono');
  assert.equal(E.tocarEmbalagem(estado, 'toalha umedecida: 80 un', em + 2000), null, 'pergunta já respondida');
  assert.equal(E.pendenciasDoPainel(args.lista, estado).length, 0);
});

test('embalagem: "Não sei agora" não grava nada e adia; sem tamanho visto não há pergunta (nada de palpite)', async () => {
  const em = Date.parse('2026-12-20T12:00:00Z');
  const estado = { precosEstoque: { itens: { 'toalha umedecida': { nome: 'toalha umedecida', hist: [{ titulo: R899, preco: 8.99 }] } } } };
  const enviadas = [];
  const args = { estado, lista: [{ nome: 'toalha umedecida' }, { nome: 'sabão em pó' }], perguntar: async (t, o) => enviadas.push({ t, o }), agora: () => em };
  assert.equal(await E.perguntarPendentes(args), 'toalha umedecida');
  assert.match(E.tocarEmbalagem(estado, 'toalha umedecida: Não sei agora', em + 10), /mais tarde/);
  assert.equal(estado.embalagensItens.respostas['toalha umedecida'], undefined);
  assert.equal(await E.perguntarPendentes(args), null, 'sabão não tem tamanho visto: sem pergunta; a toalha foi adiada');
  assert.equal(enviadas.length, 1);
});

test('embalagem: o painel confirma com um toque e a lista passa a mostrar o pacote', () => {
  const { estado, extras, item } = montar();
  const casa = criarPainelCasa({ estado, salvarEstado() {}, extras });
  const r = casa.acao({ acao: 'embalagemConfirmar', nome: 'toalha umedecida', qtd: 80, un: 'un' });
  assert.equal(r.ok, true);
  assert.equal(item().qtdPacote, 80);
  assert.equal(item().embalagemFonte, 'dono');
  assert.equal(casa.acao({ acao: 'embalagemConfirmar', nome: 'toalha umedecida', qtd: -1, un: 'un' }).ok, false);
  assert.equal(casa.acao({ acao: 'embalagemConfirmar', nome: 'toalha umedecida', qtd: 3, un: 'caixa' }).ok, false);
});

test('embalagem: o painel de preços da lista leva a pendência com os botões e o ciclo de preços faz a pergunta', async (ctxTeste) => {
  ctxTeste.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T13:00:00Z') });
  const { estado, extras } = montar({ precosEstoque: { itens: { 'toalha umedecida': { nome: 'toalha umedecida', hist: [{ titulo: R899, preco: 8.99, em: 1, dia: '2026-12-01' }] } } } });
  const enviadas = [];
  const hora = Date.parse('2026-12-21T10:00:00-03:00');
  const P = require('./precos-estoque').criarPrecosEstoque({ estado, listar: () => extras.listaEstoque(), agora: () => hora,
    perguntar: async (t, o) => { enviadas.push({ t, o }); return true; }, buscar: async () => null });
  await P.tique();
  assert.equal(enviadas.length, 1);
  assert.deepEqual(enviadas[0].o, ['toalha umedecida: 80 un', 'toalha umedecida: Não sei agora']);
  const card = P.painel().find((i) => i.nome === 'toalha umedecida');
  assert.equal(card.embalagemAConfirmar, true);
  assert.deepEqual(card.embalagemOpcoes, [{ qtd: 80, un: 'un', rotulo: '80 un' }]);
});

test('embalagem: leitura de peso para item sem tamanho fica a confirmar e as opções da pergunta saem dos títulos lidos', async () => {
  // Decisão do dono (21/12/2026, "Perguntar antes"): café sem tamanho × "Café 500g" não é comparado direto
  const estado = { extras: { estoque: { 'café': { estado: 'acabou' } } }, precosEstoque: { itens: {} } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {} });
  const em = Date.parse('2026-12-21T13:00:00Z');
  const P = require('./precos-estoque').criarPrecosEstoque({ estado, listar: () => extras.listaEstoque(), agora: () => em, buscar: async () => null });
  const item = extras.listaEstoque()[0];
  const leitura = { titulo: 'Café Torrado e Moído Pilão 500g', preco: 22.9, loja: 'amazon', em, url: 'https://www.amazon.com.br/dp/B0X' };
  P.registrar(item, { melhor: { produto: leitura.titulo, preco: 22.9, loja: 'amazon', url: leitura.url }, titulos: [leitura.titulo, 'Café Pilão 250g'], porLoja: [] });
  const card = P.painel().find((i) => i.nome === 'café');
  assert.equal(card.estadoCotacao, 'a_confirmar');
  assert.equal(card.preco, null);
  assert.equal(card.embalagemAConfirmar, true);
  assert.deepEqual(card.embalagemOpcoes.map((o) => o.rotulo).sort(), ['250 g', '500 g']);
  const enviadas = [];
  await E.perguntarPendentes({ estado, lista: extras.listaEstoque(), perguntar: async (t, o) => enviadas.push(o), agora: () => em });
  assert.deepEqual(enviadas[0].slice(0, 2).sort(), ['café: 250 g', 'café: 500 g']);
  // o dono escolhe 500 g: a cotação passa a compatível
  assert.match(E.tocarEmbalagem(estado, 'café: 500 g', em + 1000), /500 g/);
  const depois = P.painel().find((i) => i.nome === 'café');
  assert.equal(depois.estadoCotacao, 'compativel');
  assert.equal(depois.preco, 22.9);
});
