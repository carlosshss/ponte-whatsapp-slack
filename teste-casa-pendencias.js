'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sugerirNome, apelidoLoja, definirApelido } = require('./casa-produtos');

test('Casa: corretor local só sugere nomes conhecidos e aceita nomes já escritos corretamente', () => {
  assert.equal(sugerirNome('Tempero alho,cebole e salça'), 'Tempero alho, cebola e salsa');
  assert.equal(sugerirNome('Lenço umedecidos'), 'Lenços umedecidos');
  assert.equal(sugerirNome('heinz'), 'Heinz');
  assert.equal(sugerirNome('Heinz'), null);
  assert.equal(sugerirNome('Tempero alho, cebola e salsa'), null);
  assert.equal(sugerirNome('Zodrix especial'), null);
});
test('Casa: apelido da loja vale para notas antigas e novas sem alterar a origem', () => {
  const estado = {};
  const loja = 'Luciane Jumes Coelho & Cia Ltda';
  assert.equal(apelidoLoja(estado, loja), 'Mercado perto de casa');
  assert.equal(apelidoLoja(estado, 'Outra loja'), 'Outra loja');
  assert.equal(definirApelido(estado, loja, 'Mercado do bairro'), true);
  assert.equal(apelidoLoja(estado, loja), 'Mercado do bairro');
});
test('Casa: resumo mensal conta compras com notas sem inventar economia', () => {
  const estado = { mercadoProd: { compras: [
    { dia: '2026-12-11', loja: 'Loja A' }, { dia: '2026-12-11', loja: 'Loja A' },
    { dia: '2026-12-12', loja: 'Loja A' }, { dia: '2026-12-13', loja: 'Loja B' },
    { dia: '2026-11-01', loja: 'Loja A' },
  ] } };
  const r = require('./compras-economia').resumoDaCasa(estado, Date.parse('2026-12-16T12:00:00-03:00'));
  assert.equal(r.comprasMes, 3);
  assert.equal(r.quantidade, 0);
  assert.equal(r.total, 0);
});
test('Casa: medida compara 1 kg e 743 g, e pacote de oito mostra preço por peça', () => {
  const m = require('./medida-preco');
  assert.equal(m.comparar(15, 'Ketchup 1kg', 13.69, 'Ketchup 743g').pct, 19);
  assert.equal(m.comparar(15, 'Ketchup', 13.69, 'Ketchup 743g'), null);
  assert.match(m.precoComMedida(1.99, 'Lã de aço Assolan 60 g com 8'), /o pacote com 8 \(R\$ 0,25 cada\)/);
});
test('Casa: correção recusada some do painel e mantém o nome no estoque', () => {
  const estado = {};
  const estoque = [{ nome: 'heinz', estado: 'tem', qtd: 3 }];
  const p = require('./painel-casa').criarPainelCasa({ estado, salvarEstado() {}, extras: {
    listaEstoque: () => estoque, previsao: () => [], vigiasPainel: () => [],
  } });
  assert.equal(p.acao({ acao: 'nomeRecusar', nome: 'heinz' }).ok, true);
  assert.deepEqual(estado.nomesRecusados, ['heinz']);
  assert.equal(estoque[0].nome, 'heinz');
});
test('Casa: pedido com erro espera confirmação antes de mudar o nome', () => {
  const { confirmarNome } = require('./casa-produtos');
  const estado = {};
  assert.match(confirmarNome(estado, 'acabou o tempero alho cebole', 'dono').pergunta, /Tempero alho cebola/);
  assert.equal(confirmarNome(estado, 'sim', 'outro'), null);
  assert.equal(confirmarNome(estado, 'sim', 'dono').comando, 'acabou Tempero alho cebola');
  confirmarNome(estado, 'acabou lenço umedecidos', 'dono');
  assert.equal(confirmarNome(estado, 'não', 'dono').comando, 'acabou lenço umedecidos');
  assert.equal(confirmarNome(estado, 'acabou lenço umedecidos', 'dono'), null);
  // sem acento ou sem maiúscula não é erro de digitação: não pergunta
  assert.equal(confirmarNome(estado, 'acabou cafe', 'dono'), null);
  assert.equal(confirmarNome(estado, 'acabou heinz', 'dono'), null);
});
test('Casa: nomes próximos só são unidos depois de um toque do dono', () => {
  const { pareceMesmo } = require('./casa-produtos');
  assert.equal(pareceMesmo('Massa tapioca 1kg', 'Tapioca 1kg'), true);
  assert.equal(pareceMesmo('Papel higiênico folha simples 60 metros 4un', 'Papel higiênico 4 rolos'), true);
  assert.equal(pareceMesmo('Café 500g', 'Café 1kg'), false);
});
test('Casa: renomear conserva os preços anteriores e a quantidade do estoque', () => {
  const estado = { mercadoProd: { itens: [{ id: 1, nome: 'heinz', marca: '', qtd: 1, un: 'un',
    ofertas: [], historicoPrecos: [{ em: 1, centavos: 500 }], ultimoCheck: Date.now() }], seq: 1 },
    precosEstoque: { itens: { heinz: { nome: 'heinz', hist: [{ preco: 5 }] } } },
    extras: { estoque: { heinz: { qtd: 3, min: 1, estado: 'tem' } } } };
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const extras = require('./extras').criarExtras({ base: __dirname, cfg: {}, estado, salvarEstado() {} });
  const painel = require('./painel-casa').criarPainelCasa({ estado, extras, mercado, salvarEstado() {} });
  assert.equal(painel.acao({ acao: 'nomeCorrigir', nome: 'heinz' }).ok, true);
  assert.equal(estado.mercadoProd.itens[0].nome, 'Heinz');
  assert.equal(estado.mercadoProd.itens[0].historicoPrecos.length, 1);
  assert.equal(extras.listaEstoque()[0].qtd, 3);
  assert.equal(estado.precosEstoque.itens.heinz.hist.length, 1);
});
test('Casa: juntar nomes parecidos mantém estoque e pede uma ação explícita', () => {
  const estado = { mercadoProd: { itens: [{ id: 1, nome: 'Massa tapioca 1kg', marca: '', qtd: 1, un: 'kg',
    ofertas: [], historicoPrecos: [{ em: 1 }], ultimoCheck: Date.now() }], seq: 1 },
    extras: { estoque: { 'Tapioca 1kg': { qtd: 2, min: 1, estado: 'tem' } } } };
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}' });
  const extras = require('./extras').criarExtras({ base: __dirname, cfg: {}, estado, salvarEstado() {} });
  const painel = require('./painel-casa').criarPainelCasa({ estado, extras, mercado, salvarEstado() {} });
  assert.equal(estado.mercadoProd.itens[0].nome, 'Massa tapioca 1kg');
  assert.equal(painel.acao({ acao: 'juntarProduto', id: 1, destino: 'Tapioca 1kg' }).ok, true);
  assert.equal(estado.mercadoProd.itens[0].nome, 'Tapioca 1kg');
  assert.equal(extras.listaEstoque()[0].qtd, 2);
});
test('Casa: produto em litro recebe o preço por litro lido no app', async () => {
  const estado = {};
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, claude: async () => '{"ofertas":[]}', enviar: async () => true,
    buscarNosApps: async () => ({ responderam: 3, melhor: { loja: 'amazon', produto: 'Detergente neutro 500 ml', preco: 2.5 } }) });
  const item = mercado.acompanhar('Detergente neutro', { qtd: 500, un: 'ml' });
  for (let i = 0; i < 100 && !item.ofertas?.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(item.ofertas.length, 1);
  assert.equal(item.ofertas[0].unidade, 'L');
  assert.equal(item.ofertas[0].preco_unit, 5);
});
test('Casa: uma nota com três itens conta como uma compra e diz por que não há economia', () => {
  const estado = { mercadoProd: { notas: ['luciane jumes coelho cia ltda|2026-12-11|16.97'], compras: [
    { dia: '2026-12-11', loja: 'Luciane Jumes Coelho & Cia Ltda', total: 8.99 }, { dia: '2026-12-11', loja: 'Luciane Jumes Coelho & Cia Ltda', total: 4.99 },
    { dia: '2026-12-11', loja: 'Luciane Jumes Coelho & Cia Ltda', total: 2.99 },
  ] } };
  const r = require('./compras-economia').resumoDaCasa(estado, Date.parse('2026-12-16T12:00:00-03:00'));
  assert.equal(r.comprasMes, 1);
  assert.equal(r.itensMes, 3);
  assert.equal(r.quantidade, 0);
});
test('Casa: apelido da loja aparece nos gastos e na Economia sem mudar o que foi salvo', () => {
  const { comApelido } = require('./casa-produtos');
  const loja = 'Luciane Jumes Coelho & Cia Ltda', estado = {};
  assert.equal(comApelido(estado, 'nota ' + loja, loja), 'nota Mercado perto de casa');
  assert.equal(comApelido(estado, 'nota Outra Loja', 'Outra Loja'), 'nota Outra Loja');
  estado.compras = { economia: [{ id: 'e1', em: Date.parse('2026-12-11T12:00:00-03:00'), economia: 100, loja, item: 'Café' }] };
  const r = require('./compras-economia').resumoDaCasa(estado, Date.parse('2026-12-16T12:00:00-03:00'));
  assert.equal(r.eventos[0].loja, 'Mercado perto de casa');
  assert.equal(estado.compras.economia[0].loja, loja);
});
test('Casa: compra aparece com produto, loja e data, sem o número interno do pedido', () => {
  const { rotuloEntrega, unificar } = require('./compras-entregas');
  const em = Date.parse('2026-12-08T15:00:00-03:00');
  const { entregas } = unificar({ pedidos: [{ id: 'db188a2cb0', itens: [{ nome: 'Fralda G' }], registros: [{ id: 'r1', loja: 'shopee', numero: '261209D35P4D20', situacao: 'anotado', em }] }] });
  assert.equal(rotuloEntrega(entregas[0], em), 'Fralda G na Shopee, pedido em 08/12');
  assert.equal(rotuloEntrega({ loja: 'mercadoLivre', pedidoEm: em }, em), 'Compra no Mercado Livre, pedido em 08/12');
  assert.equal(rotuloEntrega({ loja: 'shopee', pedidoEm: Date.parse('2025-12-08T15:00:00-03:00') }, em), 'Compra na Shopee, pedido em 08/12/2025');
  assert.equal(rotuloEntrega({ loja: 'shopee', nome: 'Fralda G' }, em), 'Fralda G na Shopee', 'sem data conhecida, nada de data');
  assert.doesNotMatch(rotuloEntrega(entregas[0]), /261209|db188/);
});
test('Casa: corretor acerta acento, medida e marca, e não mexe no que não conhece', () => {
  assert.equal(sugerirNome('Papel higienico folha simples 60 metros 4un'), 'Papel higiênico folha simples 60 metros 4un');
  assert.equal(sugerirNome('Detergente ype 500 ml'), 'Detergente Ypê 500 ml');
  assert.equal(sugerirNome('cafe 500g'), 'Café 500g');
  assert.equal(sugerirNome('arroz'), null);
  assert.equal(sugerirNome('Café 500g'), null);
  assert.equal(sugerirNome('Lã de aço Assolan 60 g com 8'), null);
  assert.equal(sugerirNome('Pão de queijo congelado'), null);
  assert.equal(sugerirNome('cafe 500g', { soErros: true }), null);
});
test('Casa: painel não diz "em dia" para equipamento e explica a Economia zerada', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, 'painel-web', 'app.js'), 'utf8');
  const equip = app.slice(app.indexOf('function equipamentosDaCasa'), app.indexOf('function', app.indexOf('function equipamentosDaCasa') + 10));
  assert.doesNotMatch(equip, /Em dia/);
  assert.match(equip, /Nenhum equipamento cadastrado\./);
  const fonte = app.slice(app.indexOf('function textoDaEconomia'), app.indexOf('function economiaDaCasa'));
  const textoDaEconomia = new Function('quantidade', fonte + '; return textoDaEconomia;')((n, s, p) => n + ' ' + (n === 1 ? s : p));
  assert.equal(textoDaEconomia({ comprasMes: 1, itensMes: 3, quantidade: 0 }), '1 compra este mês, com 3 itens; nenhuma tinha preço pago confirmado com base anterior comparável, então a economia continua não calculável (não é R$ 0 de resultado).');
  assert.match(textoDaEconomia({ comprasMes: 0 }), /^Nenhuma compra registrada este mês\./);
});
test('Casa: números do painel contam o que está listado embaixo', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.match(app, /el\('h3', \{\}, titulo, el\('span', \{ class: 'suave' \}, itens\.length\)\)/);
});
test('Casa: duas notas da mesma loja no mesmo dia são duas compras; nota estornada não conta', () => {
  const quando = Date.parse('2026-12-16T12:00:00-03:00'), loja = 'Mercado X';
  const estado = { mercadoProd: { notas: ['mercado x|2026-12-11|10.00', 'mercado x|2026-12-11|20.00', 'mercado x|2026-12-12|5.00'], compras: [
    { dia: '2026-12-11', loja, nota: 'mercado x|2026-12-11|10.00', total: 4 }, { dia: '2026-12-11', loja, nota: 'mercado x|2026-12-11|10.00', total: 6 },
    { dia: '2026-12-11', loja, nota: 'mercado x|2026-12-11|20.00', total: 20 },
  ] } };
  const r = require('./compras-economia').resumoDaCasa(estado, quando);
  assert.equal(r.comprasMes, 2, 'a nota de 12/12 foi estornada: está nas notas mas não lançou itens');
  assert.equal(r.itensMes, 3);
  // itens antigos, sem a chave da nota: igual a antes (duas notas no mesmo dia e loja contam por dia e loja)
  for (const c of estado.mercadoProd.compras) delete c.nota;
  assert.equal(require('./compras-economia').resumoDaCasa(estado, quando).comprasMes, 1);
});
test('Casa: nota lida grava em cada item a chave da nota', async () => {
  const estado = {};
  const mercado = require('./mercado').criarMercado({ estado, salvarEstado() {}, enviar: async () => true,
    claude: async () => JSON.stringify({ loja: 'Mercado X', data: '11/12/2026', total: 10, itens: [{ nome: 'Arroz', preco_total: 4 }, { nome: 'Feijão', preco_total: 6 }] }) });
  const foto = { downloadMedia: async () => ({ data: Buffer.from('x').toString('base64'), mimetype: 'image/jpeg' }) };
  await mercado.registrarNota(foto, '');
  assert.deepEqual(estado.mercadoProd.compras.map((c) => c.nota), ['mercado x|2026-12-11|10.00', 'mercado x|2026-12-11|10.00']);
});
test('Casa: reembolso parado diz a data do pedido e a da devolução, cada uma com o nome', () => {
  const { reembolsosParados } = require('./alertas-proativos');
  const agora = Date.parse('2026-12-14T12:00:00-03:00');
  const [r] = reembolsosParados([{ itens: [{ nome: 'Fralda G' }], registros: [{ loja: 'shopee', numero: 'X1', situacao: 'devolucao_pendente',
    em: Date.parse('2026-11-28T10:00:00-03:00'), atualizadoEm: Date.parse('2026-12-02T10:00:00-03:00') }] }], agora);
  assert.equal(r.titulo, 'Reembolso ainda não apareceu: Fralda G na Shopee, pedido em 28/11');
  assert.match(r.texto, /^A devolução foi anotada em 02\/12, há 12 dias, e o reembolso não foi registrado\./);
  const [s] = reembolsosParados([{ itens: [], registros: [{ loja: 'amazon', numero: 'A1', situacao: 'devolucao_pendente', atualizadoEm: Date.parse('2026-12-02T10:00:00-03:00') }] }], agora);
  assert.equal(s.titulo, 'Reembolso ainda não apareceu: Compra na Amazon');
  assert.match(s.texto, /anotada em 02\/12/);
});
test('Casa: apelido vale com o nome da loja em maiúsculas, com pontos ou espaços diferentes', () => {
  const { comApelido, definirApelido } = require('./casa-produtos');
  const estado = {}, loja = 'Luciane Jumes Coelho & Cia Ltda';
  assert.equal(comApelido(estado, 'nota LUCIANE JUMES COELHO CIA LTDA', loja), 'nota Mercado perto de casa');
  assert.equal(comApelido(estado, 'nota Luciane Jumes Coelho Cia. Ltda', loja), 'nota Mercado perto de casa');
  assert.equal(comApelido(estado, 'nota Luciane  Jumes, Coelho e Cia. Ltda. de 11/12', loja), 'nota Mercado perto de casa de 11/12');
  assert.equal(comApelido(estado, 'nota LUCIANE JUMES COELHO CIA LTDA', 'LUCIANE JUMES COELHO CIA LTDA'), 'nota Mercado perto de casa');
  definirApelido(estado, 'Sol', 'Padaria da esquina');
  assert.equal(comApelido(estado, 'Compra no Solar Center', 'Sol'), 'Compra no Solar Center', 'pedaço de palavra não troca');
  assert.equal(comApelido(estado, 'nota SÓL.', 'Sol'), 'nota Padaria da esquina.');
});
test('Casa: dicionário do corretor sem palavra repetida nem erro que aponta para si mesmo', () => {
  const { GRAFIA, ERROS, sugerirNome } = require('./casa-produtos');
  const repetidas = GRAFIA.filter((p, i) => GRAFIA.indexOf(p) !== i);
  assert.deepEqual(repetidas, []);
  assert.deepEqual(Object.entries(ERROS).filter(([errado, certo]) => errado === certo), []);
  assert.equal(sugerirNome('Água sanitária 1L'), null);
  assert.equal(sugerirNome('pão integral'), null);
  assert.equal(sugerirNome('Salsinha desidratada'), null, 'palavra fora do dicionário: sem sugestão');
  assert.equal(sugerirNome('tempero salsinha'), null);
});
test('Casa: encomenda chega ao painel com o nome da loja pronto', () => {
  const { unificar } = require('./compras-entregas');
  const { entregas } = unificar({ pedidos: [{ id: 'p', itens: [], registros: [{ id: 'r', loja: 'mercadoLivre', numero: 'N1', situacao: 'anotado', em: Date.now() }] }] });
  assert.equal(entregas[0].lojaNome, 'Mercado Livre');
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.doesNotMatch(app, /mercadoLivre: 'Mercado Livre'/, 'o painel não repete o mapa de nomes das lojas');
});
