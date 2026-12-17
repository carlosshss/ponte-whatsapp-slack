'use strict';
// T-0235/UX33 — pedidos, Gmail, encomendas e pós-compra: status honesto e navegação com contexto.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { etapaDe, unificar } = require('./compras-entregas');
const { criarSugestoesPedidos } = require('./compras-gmail');

const app = () => fs.readFileSync(path.join(__dirname, 'painel-web', 'app.js'), 'utf8');

test('UX33: pedido anotado sem leitura não vira pago nem a caminho; pagamento explícito e envio são separados', () => {
  const agora = Date.now(), dia = 86400000;
  const semLeitura = { id: 'r1', loja: 'shopee', numero: 'S1', situacao: 'anotado', em: agora - dia, entregaPrevista: '2020-01-01' };
  assert.equal(etapaDe(semLeitura, agora).etapa, 'desconhecida');
  assert.equal(etapaDe(semLeitura, agora).pagamento, null);
  const pago = { ...semLeitura, numero: 'S2', leituraLoja: { situacao: 'confirmed', envio: null, pagamentos: ['approved'], em: agora - 60000 } };
  assert.equal(etapaDe(pago, agora).etapa, 'pago');
  assert.equal(etapaDe(pago, agora).pagamento, 'aprovado');
  const enviado = { ...semLeitura, numero: 'S3', leituraLoja: { situacao: 'confirmed', envio: 'shipped', pagamentos: ['approved'], em: agora - 60000 } };
  assert.equal(etapaDe(enviado, agora).etapa, 'enviado');
  const pedido = { id: 'p', itens: [], registros: [semLeitura, pago, enviado,
    { id: 'r2', loja: 'shopee', numero: 'S4', situacao: 'anotado', em: agora }, // mesmo dia, pedido diferente
  ] };
  const u = unificar({ pedidos: [pedido], agora });
  assert.equal(u.entregas.length, 4, 'mesmo dia/pedidos distintos preservados');
  assert.equal(u.aCaminho.length, 1, 'só o enviado entra em a caminho');
  assert.equal(u.aCaminho[0].numero, 'S3');
  const desconhecido = u.entregas.find((e) => e.numero === 'S1');
  assert.equal(desconhecido.etapa, 'desconhecida');
  assert.ok(desconhecido.atrasoDias >= 1, 'prazo passado sem entrega confirmada aparece como atraso');
});

test('UX33: Gmail informa tentativa, sucesso, falha, novas x conhecidas e deduplica por identificador', async () => {
  const msg = (numero, em) => ({ internalDate: String(em), payload: { headers: [
    { name: 'From', value: 'Shopee <no-reply@shopee.com.br>' },
    { name: 'Authentication-Results', value: 'mx.google.com; dmarc=pass header.from=shopee.com.br' },
    { name: 'Subject', value: 'Pedido #' + numero },
  ] } });
  let agora = 1700000000000, falhar = false, chamadas = 0;
  const google = { configurado: () => true, metadadosPedidos: async () => {
    chamadas++;
    if (falhar) throw new Error('Gmail respondeu 503');
    return [msg('261209D35P4D20', 1700000000000), msg('261209D35P4D20', 1700000000001), msg('261209D35P4D21', 1700000000002)];
  } };
  const g = criarSugestoesPedidos({ google, jaRegistrado: (loja, numero) => numero === '261209D35P4D21', agora: () => agora });
  const r = await g.listar();
  assert.equal(r.length, 1, 'duplicado do mesmo pedido vira um; já registrado sai da lista');
  let e = g.resumo();
  assert.equal(e.ultimaTentativa, agora);
  assert.equal(e.ultimoSucesso, agora);
  assert.equal(e.mensagens, 2);
  assert.equal(e.novas, 1);
  assert.equal(e.jaConhecidas, 1);
  assert.equal(e.itensSemValorNoEmail, true);
  // cache: não relê a cada consulta, mas recalcula o que é novo
  agora += 1000;
  await g.listar();
  assert.equal(chamadas, 1);
  agora += 70000;
  assert.equal(await g.listar().then((x) => x.length), 1);
  assert.equal(chamadas, 2);
  agora += 70000;
  falhar = true;
  await assert.rejects(g.listar(), /503/);
  e = g.resumo();
  assert.match(e.ultimoErro, /503/);
  assert.equal(g.selecionar('nao-existe'), null);
});

test('UX33: telas mostram status separado, número do pedido, Gmail detalhado e voltar com contexto', () => {
  const a = app();
  const ent = a.slice(a.indexOf('function entregasDaCasa'), a.indexOf('function resumoEntregas'));
  for (const texto of ['Situação desconhecida', 'Pagamento confirmado', "aprovado: 'confirmado'", 'pagamento indefinido',
    'sem leitura atual da loja', 'prazo não informado', 'rascunhos.set(\'voltar-pedido\', \'casa/encomendas\')']) assert.ok(ent.includes(texto), texto);
  const gmail = a.slice(a.indexOf('function sugestoesDoGmail'), a.indexOf('function conciliarPedido'));
  for (const texto of ['Última tentativa', 'último sucesso', 'falha:', 'mensagem lida', 'já conhecida', 'Registrar pedido do e-mail',
    'não marca como pago nem mexe no estoque', 'nº ']) assert.ok(gmail.includes(texto), texto);
  const rev = a.slice(a.indexOf('function revisoesDeCompra'), a.indexOf('function consultaDaOferta'));
  for (const texto of ["pedido_anotado: 'Pedido anotado'", 'r.numero ? \' · nº \' + r.numero',
    "rascunhos.get('voltar-pedido') || 'casa/compras'", 'Voltar às encomendas', 'Voltar para carrinho e compras']) assert.ok(rev.includes(texto), texto);
  const pos = a.slice(a.indexOf('function conciliarPedido'), a.indexOf('function leituraDoMarketplace'));
  for (const texto of ['Data da cobrança', 'Valor cobrado', 'Busca lançamentos existentes', 'escolha humana', 'não cria nem altera transações']) assert.ok(pos.includes(texto), texto);
  const cash = a.slice(a.indexOf('function cashbackPedidoP3'), a.indexOf('function textoSimples'));
  for (const texto of ['Valor do cashback (R$)', 'previsto (não efetivado)', 'não é valor efetivado nem entrada bancária', 'não é subtraído da compra']) assert.ok(cash.includes(texto), texto);
});
