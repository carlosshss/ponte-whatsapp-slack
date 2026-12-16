'use strict';
// R25 — contratos das fontes do balcão contra os módulos REAIS (contas.js, compras.js, ofertas.js,
// proatividade.js, prioridades.js), períodos aplicados de verdade e acompanhamentos ligados à Casa.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./hora-sp');
const { conferir } = require('./contratos-fontes');
const { criarFontes, gastosDoPeriodo } = require('./fontes-balcao');

function cenario() {
  const agora = Date.now(), hoje = H.dia(agora), mes = H.mes(agora), prox = H.somarMeses(mes, 1);
  const l = (n, nome, valor, tipo, data) => ({ id: 'i' + n, n, tipo, nome, valor, data, pago: false });
  const estado = {
    contas: { lanc: [l(1, 'Salario', 5000, 'entrada', mes + '-05'), l(2, 'Luz', 300, 'despesa', mes + '-28'), l(3, 'Internet', 130, 'despesa', prox + '-10')] },
    banco: { saldos: { em: agora - 600000, contas: [{ id: 'nu', nome: 'Nubank', valor: 2400 }], total: 2400, guardado: [], totalGuardado: 0 } },
    extras: {
      encomendas: [{ id: 1, cod: 'AA123456789BR', nome: 'fone', desde: hoje }],
      gastos: [{ id: 1, dia: hoje, valor: 80, cat: 'mercado', desc: 'Fort' }, { id: 2, dia: hoje, valor: 20, cat: 'farmacia' }, { id: 3, dia: H.somarDias(hoje, -40), valor: 999, cat: 'mercado' }],
    },
    compromissos: { itens: [{ id: 1, texto: 'Dentista', quando: H.somarDias(hoje, 1) + 'T17:00:00Z' }, { id: 2, texto: 'Reunião', quando: H.somarDias(hoje, 3) + 'T13:00:00Z' }] },
    compras: { pedidos: [{ id: 'P1', itens: [{ nome: 'fone', oferta: { loja: 'shopee', referencia: 'fone' } }], registros: [{ id: 'R1', loja: 'shopee', situacao: 'anotado', entregaPrevista: H.somarDias(hoje, 2), leituraLoja: { envio: 'shipped', situacao: 'paid', em: agora - 60000 } }] }] },
    ofertasMercado: { hist: [{ loja: 'Fort Atacadista', produto: 'Café Melitta 500g', preco: 18.9, quando: agora - 3600000, validade: H.somarDias(hoje, 5) }] },
  };
  const estoque = [{ nome: 'Café Melitta 500g', estado: 'pouco' }, { nome: 'Ração gatos', estado: 'acabou' }];
  const contas = require('./contas').criarContas({ estado, salvarEstado() {} });
  const compras = require('./compras').criarCompras({ estado, salvarEstado: () => true, agora: () => agora });
  const proatividade = require('./proatividade').criarProatividade({ estado, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, avisar: async () => 'avisos', perguntar: async () => true });
  const fontes = criarFontes({ estado, contas: () => contas, extras: () => ({ listaEstoque: () => estoque }), compras: () => compras, email: () => ({ comando: async () => '📧 2 e-mails novos' }), google: () => ({ configurado: () => true, emails: async () => [{ id: 'm1', enviado: false, de: 'loja', para: 'eu', assunto: 'Pedido enviado', data: 'hoje', texto: 'seu pedido saiu', pdfs: [] }] }),
    proatividade: () => proatividade, precosEstoque: () => ({ painel: () => [{ nome: 'Café Melitta 500g', preco: 24.5, situacao: 'normal', quando: agora }] }) });
  return { estado, estoque, contas, compras, proatividade, fontes, agora, hoje, mes, prox };
}

test('R25 contratos: toda fonte do balcão, com os módulos reais, cumpre o contrato', async () => {
  const c = cenario();
  for (const [nome, f] of Object.entries(c.fontes)) {
    const v = await f({});
    assert.notEqual(v, null, `${nome} não deveria estar indisponível no cenário`);
    assert.equal(conferir(nome, v), null, `${nome}: ${conferir(nome, v)}`);
  }
  const fin = await c.fontes.financas({});
  assert.equal(fin.disponivel.emConta, 2400, 'saldo lido do banco (formato de financas.saldos)');
});

test('R25 contratos: formato errado vira indisponível com o motivo, não dado errado', async () => {
  const S = require('./sintese-avisos');
  const r = await S.consultarFontes({ financas: async () => ({ status: 'ok', emConta: 100 }), agenda: async () => [{ titulo: 'sem data' }] });
  assert.deepEqual(r.indisponiveis.sort(), ['agenda', 'financas']);
  assert.match(r.motivos.financas, /formato inesperado: falta livre\.status/);
  assert.match(r.motivos.agenda, /compromisso sem data/);
});

test('R25 períodos: agenda, contas e gastos respondem à janela pedida', async () => {
  const c = cenario();
  const amanha = H.periodoDoTexto('amanhã', c.agora);
  assert.deepEqual((await c.fontes.agenda({ periodo: amanha })).map((i) => i.texto), ['Dentista']);
  assert.deepEqual((await c.fontes.agenda({})).map((i) => i.texto), ['Dentista', 'Reunião'], 'sem período: próximos 30 dias');
  const prox = await c.fontes.contas({ periodo: H.periodoDoTexto('próximo mês', c.agora) });
  assert.equal(prox.mes, c.prox, 'contas do próximo mês vêm do painel daquele mês');
  assert.ok(prox.aPagar.some((x) => x.nome === 'Internet'));
  const g = await c.fontes.gastos({});
  assert.equal(g.total, 100); assert.deepEqual(g.porCategoria, { mercado: 80, farmacia: 20 });
  const g40 = gastosDoPeriodo(c.estado.extras.gastos, { de: H.somarDias(c.hoje, -45), ate: H.somarDias(c.hoje, -35), rotulo: 'teste' }, c.agora);
  assert.equal(g40.total, 999); assert.equal(g40.comparacao.total, 0);
  const fin = await c.fontes.financas({ periodo: H.periodoDoTexto('próximo mês', c.agora) });
  assert.match(fin.foco, /previsoes\.proximoMes/, 'pergunta sobre o mês que vem aponta para a projeção');
});

test('R25 Casa: encomendas juntam Correios e pedidos das lojas; preços juntam lista e mercados locais', async () => {
  const c = cenario();
  const e = await c.fontes.encomendas({});
  assert.equal(e.correios[0].codigo, 'AA123456789BR');
  assert.deepEqual([e.lojas[0].loja, e.lojas[0].pedido, e.lojas[0].situacao], ['shopee', 'P1', 'shipped']);
  const p = await c.fontes.precos({});
  assert.equal(p.lista[0].preco, 24.5);
  assert.equal(p.ofertasLocais[0].loja, 'Fort Atacadista'); assert.deepEqual(p.ofertasLocais[0].paraEstoque, ['Café Melitta 500g']);
  const cz = await c.fontes.cruzamentos({});
  assert.ok(cz.some((x) => x.tipo === 'oportunidade' && /Fort Atacadista/.test(x.titulo)), 'café acabando × oferta do Fort');
  const pend = await c.fontes.pendencias({});
  assert.ok(pend.some((g) => g.itens.some((i) => i.tipo === 'oportunidade')), 'o cruzamento entra nas pendências');
  assert.equal(pend[0].faixa, 'emergencia', 'ração dos gatos acabou: emergência');
});

test('R25 Casa: acompanhamento de preço usa as ofertas dos mercados locais; o de encomenda, os pedidos da loja', async () => {
  const c = cenario();
  const { registrarVerificadores } = require('./acompanhamento-verificadores');
  const AP = require('./acompanhamento-pedido');
  const avisos = [];
  const prog = require('./proatividade').criarProatividade({ estado: c.estado, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, avisar: async (t) => { avisos.push(String(t)); return 'avisos'; }, perguntar: async () => true });
  // a lista de preços (Amazon) não tem o café: antes isso era "o produto não está na lista de preços"
  registrarVerificadores({ proatividade: prog, estado: c.estado, precosEstoque: () => ({ painel: () => [] }), extras: () => ({ listaEstoque: () => c.estoque }),
    ofertasCasa: () => require('./ofertas').ofertasParaCasa(c.estado, c.estoque, Date.now()), compras: () => c.compras });
  const i = AP.interpretar('me avisa quando o café baixar', { estoque: c.estoque });
  const a = prog.assunto({ id: 'ac1', assunto: i.rotulo, objetivo: i.chave, pergunta: '', prazo: Date.now() + 86400000, soNovidade: true, entidade: i.entidade, condicao: i.condicao, chave: i.chave });
  const t = await prog.testar(a.id);
  assert.equal(t.ok, true); assert.equal(t.valor, 18.9, 'preço do encarte do Fort');
  c.estado.ofertasMercado.hist.push({ loja: 'Brasil Atacadista', produto: 'Café Melitta 500g', preco: 16.5, quando: Date.now() - 1000, validade: H.somarDias(c.hoje, 3) });
  c.estado.proatividade.assuntos.find((x) => x.id === 'ac1').proximaEm = 0; await prog.tique();
  assert.equal(avisos.length, 1); assert.match(avisos[0], /baixou para R\$ 16,50 em Brasil Atacadista/);

  const ie = AP.interpretar('me avisa quando chegar a encomenda da shopee', { estoque: [] });
  const b = prog.assunto({ id: 'ac2', assunto: ie.rotulo, objetivo: ie.chave, pergunta: '', prazo: Date.now() + 86400000, soNovidade: true, entidade: ie.entidade, condicao: ie.condicao, chave: ie.chave });
  assert.equal((await prog.testar(b.id)).ok, true, 'base marcada pelo pedido registrado, sem depender do Gmail');
  // leitura vencida não é novidade
  c.estado.compras.pedidos[0].registros[0].leituraLoja = { envio: 'shipped', situacao: 'paid', em: c.agora - 2 * 86400000 };
  c.estado.proatividade.assuntos.find((x) => x.id === 'ac2').proximaEm = 0; await prog.tique();
  assert.equal(avisos.length, 1, 'sem aviso falso quando a leitura da loja envelhece');
  c.estado.compras.pedidos[0].registros[0].leituraLoja = { envio: 'delivered', situacao: 'paid', em: c.agora };
  c.estado.proatividade.assuntos.find((x) => x.id === 'ac2').proximaEm = 0; await prog.tique();
  assert.ok(avisos.some((x) => /pedido P1 da Shopee: entregue/.test(x)), avisos.join(' | '));
});
