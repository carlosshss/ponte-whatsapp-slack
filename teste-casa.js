'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dia } = require('./saude');
const { criarOfertas, ofertasParaCasa } = require('./ofertas');
const { criarMercado } = require('./mercado');
const { criarExtras } = require('./extras');
const { criarPainelCasa } = require('./painel-casa');

async function esperar(condicao) {
  for (let n = 0; n < 50 && !condicao(); n++) await new Promise((ok) => setTimeout(ok, 5));
  assert.ok(condicao(), 'O resultado esperado deve aparecer');
}

test('Casa: ofertas recentes de grupo e encarte cruzam tamanho e avisam só com entrega', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-casa-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const estado = { ofertasMercado: { hist: [{ loja: 'Fort Atacadista', produto: 'Leite 1 L', preco: 1, quando: Date.now() - 3 * 86400000 }] } };
  const estoque = [{ nome: 'leite 1 litro', estado: 'acabando' }, { nome: 'arroz 5kg', estado: 'acabou' }];
  const envios = [];
  let falhou = true;
  const ofertas = criarOfertas({ base, estado, extras: { listaEstoque: () => estoque },
    avisar: async (texto) => { if (falhou) throw new Error('sem conexão'); envios.push(texto); return 'avisos'; } });
  fs.mkdirSync(path.join(base, 'grupos'));
  const agora = Date.now() - 100;
  const linha = { n: 'Fort Atacadista Rio do Sul', t: agora, x: 'Leite 500 ml R$ 2,99\nLeite integral 1000 ml R$ 4,99' };
  const outra = { n: 'Conforto da Família', t: agora, x: 'Festa R$ 8,99' };
  fs.writeFileSync(path.join(base, 'grupos', dia(new Date(agora)) + '.jsonl'), [linha, linha, outra].map((l) => JSON.stringify(l)).join('\n'));
  assert.equal(ofertas.registrarLote('Brasil Atacadista', [{ produto: 'Arroz 5 kg', preco: 24.90 }, { produto: 'Arroz 5 kg', preco: 24.90 }]), 1);
  assert.deepEqual(await ofertas.tique(), { novos: 2, alertas: 0 });
  const vista = ofertasParaCasa(estado, estoque);
  assert.equal(vista.ofertas.length, 3);
  assert.deepEqual(vista.ofertas.find((o) => o.produto.includes('500 ml')).itens, []);
  assert.equal(vista.ofertas.find((o) => o.produto.startsWith('Arroz')).origem, 'Encarte');
  assert.equal(vista.fontes.length, 2);
  falhou = false;
  assert.deepEqual(await ofertas.tique(), { novos: 0, alertas: 2 });
  assert.match(envios[0], /leite 1 litro.*4,99/i);
  assert.match(envios[0], /arroz 5kg.*24,90/i);
  assert.doesNotMatch(envios[0], /2,99/);
  assert.deepEqual(await ofertas.tique(), { novos: 0, alertas: 0 });
  assert.equal(envios.length, 1);
});

test('Casa: alvo online usa o total real, espera a conferência e tenta de novo se falhar a entrega', async () => {
  const estado = {}, envios = [];
  let tentativas = 0, liberar;
  const antesDeConfirmar = new Promise((ok) => { liberar = ok; });
  const mock = (id, total, quantidade, unidade = 'g') => ({
    titulo: id, loja: id, link: 'https://loja.example/' + id, preco_total: total, quantidade_total: quantidade, preco_unit: 0.01, unidade,
  });
  const mercado = criarMercado({ estado, salvarEstado() {},
    claude: async () => { tentativas++; return JSON.stringify({ ofertas: [mock('kit', 39, 1000), mock('esgotado', 15, 500), mock('correto', 23, 500), mock('incompativel', 5, 4, 'un')] }); },
    consultarPagina: async (url) => {
      await antesDeConfirmar;
      if (url.endsWith('esgotado')) return '<meta content="https://schema.org/OutOfStock">';
      return '{"price":' + (url.endsWith('kit') ? 39 : 23) + '}';
    },
    enviar: async (texto) => { envios.push(texto); return envios.length === 1 ? false : 'avisos'; },
  });
  assert.equal(mercado.acompanhar('Café 500 g', { alvo: '25reais' }), null);
  const item = mercado.acompanhar('Café 500 g', { alvo: '25,00' });
  assert.equal(mercado.procurarAgora([item.id]), 0);
  await esperar(() => item.busca?.sucesso > 0);
  assert.equal(envios.length, 0);
  liberar();
  await esperar(() => envios.length === 1);
  assert.match(envios[0], /Atingiu o preço-alvo.*Café 500 g/);
  assert.match(envios[0], /correto/);
  assert.doesNotMatch(envios[0], /esgotado|kit/);
  assert.equal(item.avisado, undefined);
  mercado.definirAlvo(item.id, '25,00');
  await esperar(() => !!item.avisado);
  mercado.definirAlvo(item.id, '25,00');
  await new Promise((ok) => setImmediate(ok));
  assert.equal(envios.length, 2);
  assert.equal(tentativas, 1);
  const [p] = mercado.listaPainel();
  assert.equal(p.tipo, 'alvo');
  assert.equal(p.resultado.valor, 46, 'o preço por kg vem do total de R$ 23 para 0,5 kg');
  assert.equal(p.resultado.total, 23);
  assert.ok(p.resultado.conferido);
});

test('Casa: estoque em falta avisa só o que mudou e preserva a atualização por quantidade', async (t) => {
  const RealDate = Date;
  global.Date = class extends RealDate { getHours() { return 12; } getDay() { return 3; } };
  t.after(() => { global.Date = RealDate; });
  const estado = { extras: { estoque: { cafe: { qtd: 0, min: 1 }, arroz: { qtd: 3, min: 1 } } } };
  const envios = [];
  let falhou = true;
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {},
    enviar: async (texto) => { if (falhou) return false; envios.push(texto); return 'avisos'; } });
  const casa = criarPainelCasa({ estado, extras, salvarEstado() {} });
  assert.equal(casa.acao({ acao: 'estoqueNovo', nome: 'Café' }).ok, false);
  assert.equal(casa.acao({ acao: 'estoqueQtd', nome: 'cafe', qtd: '-1' }).ok, false);
  await extras.tique();
  assert.deepEqual(envios, []);
  falhou = false;
  await extras.tique();
  assert.match(envios[0], /Para comprar: cafe/);
  assert.equal(casa.acao({ acao: 'estoqueQtd', nome: 'arroz', qtd: '1' }).ok, true);
  await extras.tique();
  assert.match(envios[1], /Para comprar: arroz/);
  assert.doesNotMatch(envios[1], /cafe/);
  assert.equal(casa.dados().estoque.find((e) => e.nome === 'arroz').estado, 'acabando');
  extras.marcarEstoque('cafe', 'tem');
  await extras.tique();
  extras.marcarEstoque('cafe', 'acabou');
  await extras.tique();
  assert.match(envios[2], /Para comprar: cafe/);
  await extras.tique();
  assert.equal(envios.length, 3);
});

test('Casa R1: encomenda repetida não duplica e "usei cafe" acha o item sem acento', async () => {
  const estado = { extras: { estoque: {}, encomendas: [] } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => 'avisos' });
  assert.match(await extras.comando('rastreia aa123456789br fone'), /Guardei AA123456789BR/);
  assert.match(await extras.comando('rastreia aa123456789br fone novo'), /já está na lista/);
  assert.equal(estado.extras.encomendas.length, 1, 'mesmo código não vira dois itens');
  assert.equal(estado.extras.encomendas[0].nome, 'fone', 'a segunda tentativa completa o nome que faltava');
  extras.marcarEstoque('Café torrado', 'tem', { criar: true });
  extras.marcarEstoque('Café descafeinado', 'tem', { criar: true });
  assert.match(await extras.comando('usei cafe torrado'), /café torrado/, 'sem acento acha o item com acento');
  assert.match(await extras.comando('usei cafe descafeinado'), /café descafeinado/, 'não cai no item parecido');
  assert.equal(await extras.comando('usei coisa que nao existe'), null);
});

test('Casa R4: produtos acompanhados sem teto, com pausa e retomada da busca', async () => {
  const estado = { mercadoProd: { itens: [], seq: 0 } };
  const mercado = criarMercado({ estado, salvarEstado() {}, log() {},
    claude: async () => JSON.stringify({ ofertas: [] }),
    consultarPagina: async () => '<html><body></body></html>' });
  for (let i = 1; i <= 25; i++) assert.ok(mercado.acompanhar('produto ' + i), 'produto ' + i);
  assert.equal(estado.mercadoProd.itens.length, 25, 'não existe mais teto de 20 e nada é descartado');
  const alvo = estado.mercadoProd.itens[0];
  assert.ok(mercado.pausarProduto(alvo.id), 'pausa');
  assert.match(await mercado.comando('produtos'), /pausada/);
  assert.equal(estado.mercadoProd.itens[0].pausado, true);
  assert.ok(mercado.retomarProduto(alvo.id), 'retoma');
  assert.equal(estado.mercadoProd.itens[0].pausado, undefined);
  await mercado.tique(); // não pode estourar com a fila grande
  assert.equal(estado.mercadoProd.itens.length, 25);
});

test('Casa R5: oferta traz preço por unidade e só casa com o item equivalente', () => {
  const { extrairOfertas, ofertasParaCasa } = require('./ofertas');
  const ofertas = extrairOfertas('Arroz Tio João 5 kg R$ 24,90\nLeite integral 1 L R$ 4,99\nFeijão carioca 1kg R$ 8,50');
  assert.equal(ofertas[0].unitario, 4.98, 'R$ 4,98 por kg (24,90 / 5)');
  assert.equal(ofertas[0].un, 'kg');
  assert.equal(ofertas[1].unitario, 4.99, 'R$ 4,99 por litro');
  assert.equal(ofertas[2].unitario, 8.5);
  const estado = { ofertasMercado: { hist: ofertas.map((o) => ({ ...o, loja: 'Fort Atacadista', quando: Date.now(), grupo: 'link' })) } };
  const estoque = [{ nome: 'arroz 5kg', estado: 'acabou' }, { nome: 'arroz integral', estado: 'acabou' }];
  const v = ofertasParaCasa(estado, estoque);
  const achou = v.ofertas.find((o) => o.produto.startsWith('Arroz Tio'));
  assert.deepEqual(achou.itens, ['arroz 5kg'], 'só o item do mesmo produto; arroz integral não rouba a oferta');
});

test('Casa R7: lista de compras sugere quanto comprar e estima o total', () => {
  const { criarPrecosEstoque } = require('./precos-estoque');
  const estado = { precosEstoque: { itens: {
    cafe: { nome: 'cafe', atual: { loja: 'amazon', titulo: 'Café Torrado 500g', preco: 12.5, em: Date.now() }, hist: [] },
    arroz: { nome: 'arroz', atual: { loja: 'amazon', titulo: 'Arroz 1kg', preco: 24.9, em: Date.now() }, hist: [] },
  } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [
    { nome: 'cafe', qtdPacote: 500, unPacote: 'g', estado: 'acabou', qtd: 0, minimo: 3 },
    { nome: 'arroz', qtdPacote: 1, unPacote: 'kg', estado: 'acabando', qtd: 1, minimo: 2 },
    { nome: 'feijao', estado: 'acabou', qtd: null, minimo: 1 },
  ], buscar: async () => null });
  const t = P.textoLista();
  assert.match(t, /sugerido 3/, 'falta 3 para chegar no mínimo');
  assert.match(t, /Estimativa do que já tem preço \(2 de 3\): \*R\$ 62,40\*/, '3 cafés (37,50) + 1 arroz (24,90) = falta do arroz é 1');
});

test('Casa R6: no mercado local o pacote maior só ganha se sair mais barato por unidade', () => {
  const { criarPrecosEstoque } = require('./precos-estoque');
  const estado = { ofertasMercado: { hist: [
    { loja: 'Fort Atacadista', produto: 'Arroz Tio João 1 kg', preco: 6.5, quando: Date.now(), grupo: 'link' },
    { loja: 'Fort Atacadista', produto: 'Arroz Tio João 5 kg', preco: 30, quando: Date.now(), grupo: 'link' },
    { loja: 'Catarinão', produto: 'Arroz Tio João 5 kg', preco: 26, quando: Date.now(), grupo: 'link' },
  ] } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [{ nome: 'arroz 5kg', estado: 'acabou' }], buscar: async () => null });
  const t = P.textoLocal();
  assert.match(t, /Catarinão/, 'o de 5 kg por R$ 26 (5,20/kg) vence o de 30 (6,00/kg) e o de 1 kg (6,50/kg)');
  assert.match(t, /R\$ 5,20\/kg/, 'mostra o preço por unidade');
  assert.doesNotMatch(t, /Vale dividir/, 'não tem o que dividir: só um item');
});

test('Casa R2: "usei arroz integral 5kg" não cai no item errado e a marca conta como palavra', async () => {
  const estado = { extras: { estoque: {}, encomendas: [] } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => 'avisos' });
  extras.marcarEstoque('arroz', 'tem', { criar: true });
  extras.marcarEstoque('arroz integral', 'tem', { criar: true });
  extras.marcarEstoque('café', 'tem', { criar: true });
  extras.editarEstoque('café', { nome: 'café', marca: 'Melitta' });
  assert.match(await extras.comando('usei arroz integral 5kg'), /arroz integral/, 'o item mais específico ganha');
  assert.match(await extras.comando('usei cafe melitta'), /café/, 'a marca do item entra na comparação');
  assert.match(await extras.comando('usei arroz'), /^🧺 arroz:/, 'genérico acha o item genérico');
  assert.equal(await extras.comando('usei produto inexistente'), null);
});

test('Casa R2: nota marca o item certo, preserva a quantidade e anota a compra', () => {
  const estado = { extras: { estoque: { leite: { qtd: 0, min: 1 }, 'leite condensado': { qtd: null, min: 1 } } } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => 'avisos' });
  extras.comprou(['Leite Condensado Moça 395g']);
  const e = Object.fromEntries(extras.listaEstoque().map((i) => [i.nome, i]));
  assert.equal(e['leite condensado'].estado, 'tem', 'o item da nota foi marcado');
  assert.equal(e.leite.estado, 'acabou', 'o item genérico não foi marcado por acidente');
  assert.equal(e.leite.qtd, 0, 'a quantidade contada não é apagada');
  assert.ok(e['leite condensado'].ultimoComprado, 'anota quando ele entrou');
  assert.equal(e['leite condensado'].compras, 1);
});

test('Casa R2: uso e compra ficam no histórico do item e o item novo tem data de criação', async () => {
  const estado = { extras: { estoque: { cafe: { qtd: 5, min: 1 } } } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => 'avisos' });
  await extras.comando('usei cafe');
  const [antes] = extras.listaEstoque();
  assert.ok(antes.ultimoUso, 'usei grava o último uso');
  assert.equal(antes.qtd, 4);
  assert.equal(antes.criado, undefined, 'item antigo não ganha data de criação inventada');
  extras.comprou(['Cafe Melitta 500g']);
  const [depois] = extras.listaEstoque();
  assert.ok(depois.ultimoComprado, 'nota grava a compra');
  assert.equal(depois.compras, 1);
  extras.marcarEstoque('arroz', 'tem', { criar: true });
  const novo = extras.listaEstoque().find((i) => i.nome === 'arroz');
  assert.ok(novo.criado, 'item novo guarda quando nasceu');
});

test('Casa R9: pedidos das três lojas viram uma lista só, com etapa, atraso e duplicata', () => {
  const { unificar, etapaDe, diasDeAtraso } = require('./compras-entregas');
  const agora = Date.now(), dia = 86400000;
  const pedido = {
    id: 'aaaaaa', itens: [{ id: 1, nome: 'Café', qtd: 2, oferta: { loja: 'amazon' } }],
    registros: [
      { id: 'r1', loja: 'amazon', numero: 'AMZ1', rastreio: null, situacao: 'anotado', em: agora - dia,
        entregaPrevista: new Date(agora - 2 * dia).toISOString().slice(0, 10),
        leituraLoja: { situacao: 'processing', envio: null, pagamentos: ['approved'], em: agora - 3600000 } },
      { id: 'r2', loja: 'mercadoLivre', numero: 'MLB1', rastreio: 'AA123456789BR', situacao: 'anotado', em: agora - dia,
        entregaPrevista: new Date(agora + 3 * dia).toISOString().slice(0, 10),
        leituraLoja: { situacao: 'confirmed', envio: 'shipped', pagamentos: ['approved'], em: agora - 3600000 } },
      { id: 'r3', loja: 'shopee', numero: 'SH1', rastreio: null, situacao: 'anotado', em: agora - dia },
      { id: 'r4', loja: 'amazon', numero: 'AMZ1', rastreio: null, situacao: 'anotado', em: agora },
    ],
  };
  const u = unificar({ pedidos: [pedido], encomendas: [{ id: 1, cod: 'BB987654321BR', nome: 'fone', desde: '2026-12-15' }], agora });
  assert.equal(u.entregas.length, 3, 'pedido anotado duas vezes vira uma entrada só');
  assert.equal(u.duplicados.length, 1);
  assert.equal(u.duplicados[0].numero, 'AMZ1');
  const amz = u.entregas.find((e) => e.numero === 'AMZ1');
  assert.equal(amz.etapa, 'separando');
  assert.ok(amz.atrasoDias >= 1, 'prazo vencido conta os dias de atraso');
  const ml = u.entregas.find((e) => e.numero === 'MLB1');
  assert.equal(ml.etapa, 'enviado');
  assert.equal(ml.atrasoDias, 0);
  assert.equal(ml.rastreio, 'AA123456789BR');
  const sh = u.entregas.find((e) => e.numero === 'SH1');
  assert.equal(sh.etapa, 'desconhecida', 'compra anotada sem leitura da loja não é presumida paga');
  assert.equal(u.correios.length, 1, 'encomenda avulsa dos Correios entra na mesma visão');
  assert.equal(u.correios[0].numero, 'BB987654321BR');
  assert.equal(u.atrasados.length, 1);
  assert.equal(diasDeAtraso(new Date(agora + 3 * dia).toISOString().slice(0, 10), agora), 0);
  assert.equal(etapaDe({ situacao: 'recebido' }, agora).confirmado, true);
});

test('Casa R9: atraso e pagamento recusado avisam uma vez só e o histórico mostra o que mudou', () => {
  const { unificar, eventos } = require('./compras-entregas');
  const agora = Date.now(), dia = 86400000;
  const pedido = { id: 'p1', itens: [{ id: 1, nome: 'Ração', qtd: 1, oferta: { loja: 'shopee' } }], registros: [
    { id: 'r1', loja: 'shopee', numero: 'S1', rastreio: null, situacao: 'anotado', em: agora - 10 * dia,
      entregaPrevista: new Date(agora - 3 * dia).toISOString().slice(0, 10),
      leituraLoja: { situacao: 'confirmed', envio: null, pagamentos: ['rejected'], em: agora - 3600000 },
      historicoLojaP3: [
        { situacao: 'confirmed', envio: null, pagamentos: ['pending'], em: agora - 2 * dia },
        { situacao: 'confirmed', envio: null, pagamentos: ['rejected'], em: agora - 3600000 },
      ] },
  ] };
  const u = unificar({ pedidos: [pedido], agora });
  const e = u.entregas[0];
  assert.equal(e.etapa, 'aguardando_pagamento');
  assert.equal(e.pagamento, 'recusado');
  assert.deepEqual(e.alteracoes.at(-1).mudancas, ['pagamento recusado'], 'a mudança aparece no histórico');
  const avisados = {};
  const avisado = (ev, tipo) => !!avisados[ev.id + ':' + tipo];
  const primeira = eventos(u.entregas, { avisado });
  assert.deepEqual(primeira.map((x) => x.tipo).sort(), ['atraso', 'pagamento_recusado']);
  for (const x of primeira) avisados[x.id + ':' + x.tipo] = true;
  assert.deepEqual(eventos(u.entregas, { avisado }), [], 'nada é avisado duas vezes');
});

test('Casa R9: carrinhos das lojas e o plano da casa mostram o que falta, sobra e duplica', () => {
  const { unirCarrinhos } = require('./compras-entregas');
  const r = unirCarrinhos({
    plano: {
      amazon: [
        { id: 'B01', vendedor: 'A', variante: '', qtd: 2, preco: 1000, nome: 'Café 500 g' },
        { id: 'B02', vendedor: 'A', variante: '', qtd: 1, preco: 500, nome: 'Açúcar 1 kg' },
      ],
      shopee: [{ id: '11.22', vendedor: 'S', variante: '2un', qtd: 1, preco: 3000, nome: 'Fone bluetooth' }],
    },
    leituras: {
      amazon: { em: Date.now(), linhas: [
        { id: 'B01', vendedor: 'A', variante: '', qtd: 2, preco: 1000 },
        { id: 'B01', vendedor: 'A', variante: '', qtd: 2, preco: 1000 },
        { id: 'B03', vendedor: 'A', variante: '', qtd: 1, preco: 2000 },
      ] },
    },
  });
  const amz = r.lojas.find((l) => l.loja === 'amazon');
  assert.equal(amz.situacao, 'falta');
  assert.deepEqual(amz.faltando.map((i) => i.id), ['B02'], 'o açúcar não está no carrinho externo');
  assert.equal(amz.duplicados.length, 1, 'linha repetida no carrinho é apontada');
  assert.deepEqual(amz.foraDoPlano.map((i) => i.id), ['B03'], 'item do carrinho fora do plano aparece');
  assert.equal(amz.conferidos.length, 1, 'produto, quantidade, preço e variante conferidos');
  const shp = r.lojas.find((l) => l.loja === 'shopee');
  assert.equal(shp.situacao, 'sem_leitura');
  assert.deepEqual(r.entreLojas, [], 'produto diferente em loja diferente não é duplicata');
});

test('Casa R9: importar reposição não põe no carrinho o que já está a caminho', () => {
  const { criarCompras } = require('./compras');
  const extras = { listaEstoque: () => [
    { nome: 'cafe', estado: 'acabou', qtd: 0, minimo: 1 },
    { nome: 'arroz', estado: 'acabou', qtd: 0, minimo: 1 },
  ] };
  const estado = { extras: { estoque: {} }, compras: { seq: 0, revisao: 0, itens: [], pedidos: [
    { id: 'p1', itens: [{ id: 1, nome: 'cafe', qtd: 2, oferta: { loja: 'amazon', referencia: 'cafe', preco: 1000, url: 'https://www.amazon.com.br/dp/B012345678' } }],
      // Decisão do dono 21/12/2026: pedido sem leitura não é "a caminho"; fixture com leitura de envio (antes: anotado sem leitura)
      registros: [{ id: 'r1', loja: 'amazon', numero: 'AMZ1', situacao: 'anotado', em: Date.now(), leituraLoja: { situacao: 'confirmed', envio: 'shipped', pagamentos: ['approved'], em: Date.now() - 60000 } }] },
  ] } };
  const compras = criarCompras({ estado, salvarEstado() {}, extras, mercado: null, contas: null, navegador: null });
  const r = compras.acao({ acao: 'importar', revisao: 0 });
  assert.equal(r.ok, true);
  assert.match(r.texto, /1 item importado/);
  assert.match(r.texto, /cafe.*está a caminho/, 'o texto explica o que não foi importado');
  assert.equal(estado.compras.itens.length, 1);
  assert.equal(estado.compras.itens[0].nome, 'arroz');
  const lista = compras.itensACaminho();
  assert.equal(lista.length, 1);
  assert.equal(lista[0].nome, 'cafe');
  assert.equal(lista[0].qtd, 2);
});

test('Casa R9: lista de compras sinaliza o que já está a caminho e tira da estimativa', () => {
  const { criarPrecosEstoque } = require('./precos-estoque');
  const estado = { precosEstoque: { itens: {
    cafe: { nome: 'cafe', atual: { loja: 'amazon', titulo: 'Café Torrado 500g', preco: 12.5, em: Date.now() }, hist: [] },
    arroz: { nome: 'arroz', atual: { loja: 'amazon', titulo: 'Arroz 1kg', preco: 24.9, em: Date.now() }, hist: [] },
  } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [
    { nome: 'cafe', qtdPacote: 500, unPacote: 'g', estado: 'acabou', qtd: 0, minimo: 3 },
    { nome: 'arroz', qtdPacote: 1, unPacote: 'kg', estado: 'acabou', qtd: 0, minimo: 1 },
  ], buscar: async () => null, aCaminho: () => [{ nome: 'cafe', qtd: 3, de: [{ prazo: require('./hora-sp').dia(Date.now()) }] }] });
  const t = P.textoLista();
  assert.match(t, /cafe.*já comprado, a caminho/i);
  assert.match(t, /Estimativa do que já tem preço \(1 de 2\): \*R\$ 24,90\*/, 'o que está a caminho não entra na estimativa');
});

test('Casa R10: previsão usa o histórico de uso, conta o que está a caminho e sugere a reposição', () => {
  const { prever, estimar } = require('./consumo-previsao');
  const dia = 86400000, agora = Date.now();
  const itens = [
    { nome: 'cafe', estado: 'tem', qtd: 6, minimo: 2, essencial: true,
      usos: [ { em: agora - 20 * dia, qtd: 1 }, { em: agora - 15 * dia, qtd: 1 }, { em: agora - 10 * dia, qtd: 1 }, { em: agora - 5 * dia, qtd: 1 } ] },
    { nome: 'arroz', estado: 'tem', qtd: 1, minimo: 1,
      usos: [ { em: agora - 6 * dia, qtd: 1 }, { em: agora - 2 * dia, qtd: 1 } ] },
    { nome: 'sabao', estado: 'tem', qtd: 3, minimo: 1, compras: 2, ultimoComprado: agora },
  ];
  const prev = prever(itens, { agora, aCaminhoPorNome: new Map([['arroz', 2]]) });
  assert.deepEqual(prev.filter((p) => p.estimativaDisponivel).map((p) => p.nome), ['cafe', 'arroz'], 'essencial primeiro entre os estimados');
  assert.equal(prev[prev.length - 1].nome, 'sabao', 'sem histórico o item continua na lista, por último');
  assert.equal(prev[prev.length - 1].estimativaDisponivel, false);
  const cafe = prev[0];
  assert.equal(cafe.essencial, true);
  assert.equal(cafe.confianca, 'alta', '4 usos em 15 dias dão confiança alta');
  assert.ok(Math.abs(cafe.taxaDia - 4 / 15) < 0.001, 'taxa diária vem dos usos');
  assert.ok(Math.abs(cafe.duracaoDias - 22.5) < 0.1, '6 unidades na taxa diária');
  const arroz = prev[1];
  assert.equal(arroz.aCaminho, 2, 'em trânsito separado do físico');
  assert.ok(Math.abs(arroz.duracaoDias - 2) < 0.1, '1 unidade física a 0,5/dia');
  assert.equal(arroz.confianca, 'media');
  assert.ok(arroz.sugerido >= 1, 'sempre sugere pelo menos 1');
  assert.ok(arroz.reposicaoEm <= arroz.terminaEm, 'a reposição vem antes de acabar');
  const semHistorico = estimar({ nome: 'x', qtd: 1 }, { agora });
  assert.equal(semHistorico.estimativaDisponivel, false, 'sem histórico não se inventa duração');
  assert.equal(semHistorico.motivo, 'sem_historico');
});

test('Casa R10: padrão de reposição pelas compras vira duração estimada com confiança menor', () => {
  const { prever } = require('./consumo-previsao');
  const dia = 86400000, agora = Date.now();
  const duas = prever([{ nome: 'papel', estado: 'tem', qtd: 2, minimo: 1, histCompras: [agora - 60 * dia, agora - 30 * dia] }], { agora });
  assert.equal(duas.length, 1);
  assert.equal(duas[0].fonte, 'compras');
  assert.equal(duas[0].confianca, 'baixa', 'duas compras ainda é estimativa fraca');
  assert.equal(duas[0].duracaoDias, 60, 'ciclo de 30 dias por unidade: 2 unidades duram 60 dias');
  const tres = prever([{ nome: 'papel', estado: 'tem', qtd: 2, minimo: 1, histCompras: [agora - 60 * dia, agora - 40 * dia, agora - 20 * dia] }], { agora });
  assert.equal(tres[0].confianca, 'media', 'três compras no histórico aumentam a confiança');
  assert.equal(tres[0].duracaoDias, 40, 'ciclo médio de 20 dias por unidade');
});

test('Casa R10: estoque guarda histórico de uso e de compra e marca item essencial', async () => {
  const estado = { extras: { estoque: { cafe: { qtd: 3, min: 1 } } } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => 'avisos' });
  assert.equal(extras.marcarEssencial('cafe', true), true);
  assert.equal(extras.marcarEssencial('inexistente', true), false);
  assert.equal(extras.listaEstoque()[0].essencial, true);
  await extras.comando('usei cafe');
  const depois = extras.listaEstoque()[0];
  assert.equal(depois.usos.length, 1, 'cada uso entra no histórico de consumo');
  assert.equal(depois.usos[0].qtd, 1);
  assert.equal(depois.qtd, 2);
  extras.comprou(['Cafe Melitta 500g']);
  const e = extras.listaEstoque()[0];
  assert.equal(e.histCompras.length, 1, 'a compra entra no histórico de reposição');
  assert.equal(e.compras, 1);
  extras.marcarEssencial('cafe', false);
  assert.equal(extras.listaEstoque()[0].essencial, undefined);
});

test('Casa R10: o comando responde quanto tempo o produto vai durar e o que vai acabar', () => {
  const { criarCompras } = require('./compras');
  const dia = 86400000, agora = Date.now();
  const extras = { listaEstoque: () => [
    { nome: 'cafe', estado: 'tem', qtd: 3, minimo: 1,
      usos: [ { em: agora - 6 * dia, qtd: 1 }, { em: agora - 2 * dia, qtd: 1 } ] },
    { nome: 'arroz', estado: 'tem', qtd: 5, minimo: 1 },
  ] };
  const estado = { extras: { estoque: {} }, compras: { seq: 0, revisao: 0, itens: [] } };
  const compras = criarCompras({ estado, salvarEstado() {}, extras, mercado: null, contas: null, navegador: null });
  assert.match(compras.comando('quanto tempo cafe vai durar'), /cafe: deve durar ~\d+ dias/);
  assert.match(compras.comando('quanto tempo minha arroz vai durar'), /histórico de consumo/);
  assert.match(compras.comando('previsao de consumo'), /Previsão de consumo/);
  assert.match(compras.comando('quanto tempo coisa inexistente vai durar'), /Não achei/);
  assert.deepEqual(compras.preverConsumo('cafe').map((p) => p.nome), ['cafe'], 'visão estruturada para o assistente');
});

test('Casa R11: equipamento tem garantia, preventiva e histórico de manutenção com custo nos gastos', () => {
  const { criarEquipamentos } = require('./equipamentos');
  const estado = {}, gastos = [];
  const extras = { adicionarGasto: (valor, cat, desc, extra) => gastos.push({ valor, cat, desc, extra }) };
  const eq = criarEquipamentos({ estado, salvarEstado() {}, extras, agora: () => Date.parse('2026-12-16T12:00:00') });
  const r = eq.adicionar({ nome: 'Geladeira', marca: 'Consul', compradoEm: '2026-01-10', garantiaMeses: 12, valor: 2500 });
  assert.equal(r.ok, true);
  assert.match(r.texto, /Garantia até 10\/01\/2027/);
  assert.equal(eq.adicionar({ nome: 'geladeira' }).ok, false, 'não duplica pelo nome');
  assert.equal(eq.configurarPreventiva(r.id, { tipo: 'limpeza de traseira', aCadaMeses: 6, ultimaEm: '2026-12-01' }).ok, true);
  const lista = eq.listar();
  assert.equal(lista[0].garantia, 'até 10/01/2027');
  assert.equal(lista[0].preventivas[0].proximaEm, '2027-06-01');
  assert.equal(eq.registrarManutencao(r.id, { tipo: 'limpeza de traseira', em: '2026-12-15', custo: 80, quem: 'Carlos' }).ok, true);
  assert.equal(gastos.length, 1, 'o custo da manutenção vira gasto anotado');
  assert.equal(gastos[0].valor, 80);
  assert.equal(gastos[0].cat, 'casa');
  const depois = eq.listar()[0];
  assert.equal(depois.manutencoes.length, 1, 'a manutenção entra no histórico');
  assert.equal(depois.preventivas[0].proximaEm, '2027-06-15', 'a preventiva avança a partir da manutenção feita');
  assert.match(eq.comando('historico de manutencao geladeira'), /limpeza de traseira/);
});

test('Casa R11: garantias e preventivas vencidas chamam atenção', () => {
  const { criarEquipamentos } = require('./equipamentos');
  const eq = criarEquipamentos({ estado: {}, salvarEstado() {}, agora: () => Date.parse('2026-12-16T12:00:00') });
  eq.adicionar({ nome: 'TV', compradoEm: '2025-01-01', garantiaMeses: 24 });
  eq.adicionar({ nome: 'Fogão', compradoEm: '2024-01-01', garantiaMeses: 24 });
  eq.adicionar({ nome: 'Máquina de lavar', compradoEm: '2026-10-01', garantiaMeses: 12 });
  const v = eq.vencimentos();
  assert.deepEqual(v.garantiasVencendo.map((g) => g.nome), ['TV'], 'vence em 16 dias');
  assert.deepEqual(v.garantiasVencidas.map((g) => g.nome), ['Fogão']);
  eq.configurarPreventiva(v.garantiasVencidas[0].id, { tipo: 'revisão', aCadaMeses: 3, ultimaEm: '2026-09-01' });
  const v2 = eq.vencimentos();
  assert.deepEqual(v2.preventivasVencidas.map((m) => m.tipo), ['revisão'], 'preventiva vencida chama atenção');
  assert.match(eq.comando('manutencoes'), /revisão vencida/);
  assert.match(eq.comando('garantias'), /Garantias/);
  assert.match(eq.comando('equipamentos'), /Equipamentos da casa/);
  assert.equal(eq.comando('coisa qualquer'), null);
});

test('Casa R11: fatura de energia guarda o consumo para ver a tendência', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T12:00:00-03:00') });
  const { criarContas, lerFaturaCelesc } = require('./contas');
  const texto = 'Unidade Consumidora: 4.227.202.011-77 Data de vencimento: 10/01/2027 Valor da fatura: R$ 189,90 Consumo de energia: 245 kWh Mes de referencia: 12/2026 Endereco: Rua das Flores, 100 - Bela Alianca Confira aqui';
  const f = lerFaturaCelesc(texto);
  assert.equal(f.valor, 189.9);
  assert.equal(f.consumo, 245, 'o consumo em kWh sai da fatura');
  const estado = {};
  const contas = criarContas({ estado, salvarEstado() {}, emails: async () => [{ id: 'e1', texto }] });
  const feitas = await contas.lerFaturas();
  assert.equal(feitas.length, 1);
  const h = contas.historicoEnergia();
  assert.equal(h.length, 1);
  assert.equal(h[0].kwh, 245);
  assert.equal(h[0].ref, '12/2026');
  assert.equal(h[0].valor, 189.9);
});

test('Casa R11: painel mostra equipamentos e avisa garantia vencendo em Hoje', () => {
  const { criarEquipamentos } = require('./equipamentos');
  const eq = criarEquipamentos({ estado: {}, salvarEstado() {}, agora: () => Date.parse('2026-12-16T12:00:00') });
  eq.adicionar({ nome: 'TV', compradoEm: '2025-01-01', garantiaMeses: 24 });
  const estado = { extras: { estoque: {}, gastos: [] } };
  const extras = { listaEstoque: () => [], vigiasPainel: () => [] };
  const casa = criarPainelCasa({ estado, salvarEstado() {}, extras, equipamentos: eq });
  const d = casa.dados();
  assert.equal(d.equipamentos.length, 1);
  assert.equal(d.vencimentosCasa.garantiasVencendo.length, 1);
  const cartoes = casa.hoje(d);
  assert.ok(cartoes.some((c) => /Garantia de TV/.test(c.titulo)), 'o vencimento aparece em Hoje');
});

test('Casa R12: o assistente responde as perguntas naturais da Casa', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T12:00:00-03:00') });
  const { criarCasaAssistente } = require('./casa-assistente');
  const { criarPrecosEstoque } = require('./precos-estoque');
  const dia = 86400000, agora = Date.now();
  const extras = { listaEstoque: () => [
    { nome: 'cafe', estado: 'acabou', qtd: 0, minimo: 1 },
    { nome: 'arroz', estado: 'acabando', qtd: 1, minimo: 2 },
    { nome: 'sabao', estado: 'tem', qtd: 3, minimo: 1, usos: [ { em: agora - 4 * dia, qtd: 1 }, { em: agora - 1 * dia, qtd: 1 } ] },
  ], comando: async () => null };
  const compras = {
    itensACaminho: () => [{ nome: 'cafe', qtd: 2, de: [] }],
    comando: () => 'cafe: deve durar ~5 dias',
    resumoPosCompra: () => ({ entregas: [ { loja: 'shopee', etapa: 'enviado', atrasoDias: 0, prazo: '2026-12-20', situacao: 'anotado' } ], correios: [], atrasados: [] }),
  };
  const precosEstoque = criarPrecosEstoque({ estado: { precosEstoque: { itens: {} } }, salvarEstado() {}, listar: () => extras.listaEstoque(), buscar: async () => null, aCaminho: () => compras.itensACaminho() });
  const eq = require('./equipamentos').criarEquipamentos({ estado: {}, salvarEstado() {}, agora: () => agora });
  eq.adicionar({ nome: 'TV', compradoEm: '2025-01-01', garantiaMeses: 24 });
  const casa = criarCasaAssistente({ extras, compras, precosEstoque, equipamentos: eq, agora: () => agora });
  assert.match(await casa.responder('o que está faltando em casa?'), /cafe.*2 a caminho/);
  assert.match(await casa.responder('quanto tempo minha ração vai durar?'), /deve durar/);
  assert.match(await casa.responder('quais encomendas ainda não chegaram?'), /shopee.*enviado/);
  assert.match(await casa.responder('o que preciso comprar nesta semana?'), /Para comprar nesta semana/);
  assert.match(await casa.responder('quanto vou gastar para repor meu estoque?'), /Custo de reposição/);
  assert.match(await casa.responder('quais tarefas domésticas estão pendentes?'), /Garantia de TV/);
  assert.equal(await casa.responder('manda uma mensagem para a minha mãe'), null, 'o que não é da Casa segue para o assistente');
  const vazio = criarCasaAssistente({ extras: { listaEstoque: () => [] }, agora: () => agora });
  assert.match(await vazio.responder('o que está faltando em casa?'), /Nada em falta/);
  assert.match(await vazio.responder('quais encomendas ainda não chegaram?'), /Não tenho pedidos/);
});

test('Casa R12: visão estruturada da semana e do custo de reposição', () => {
  const { criarCasaAssistente } = require('./casa-assistente');
  const { criarPrecosEstoque } = require('./precos-estoque');
  const dia = 86400000, agora = Date.now();
  const extras = { listaEstoque: () => [
    { nome: 'cafe', qtdPacote: 500, unPacote: 'g', estado: 'acabou', qtd: 0, minimo: 1 },
    { nome: 'papel', estado: 'tem', qtd: 1, minimo: 1, usos: [ { em: agora - 6 * dia, qtd: 1 }, { em: agora - 2 * dia, qtd: 1 } ] },
  ] };
  const precosEstoque = criarPrecosEstoque({ estado: { precosEstoque: { itens: {
    cafe: { nome: 'cafe', atual: { loja: 'amazon', titulo: 'Café Torrado 500g', preco: 12.5, em: agora }, hist: [] },
  } } }, salvarEstado() {}, listar: () => extras.listaEstoque(), buscar: async () => null, aCaminho: () => [] });
  const casa = criarCasaAssistente({ extras, precosEstoque, agora: () => agora });
  const sem = casa.semana();
  assert.deepEqual(sem.map((i) => i.nome).sort(), ['cafe', 'papel'], 'o que falta e o que acaba na semana');
  const c = casa.custoReposicao();
  assert.equal(c.total_itens, 2);
  assert.equal(c.comPreco, 1, 'só o cafe tem preço');
  assert.equal(c.itens.find((i) => i.nome === 'cafe').preco, 12.5);
  assert.equal(c.total, 12.5, 'uma unidade sugerida de cafe');
  assert.deepEqual(casa.faltando().map((i) => i.nome), ['cafe']);
});

test('Casa R14: economia real é anotada quando o pedido chega mais barato que o usual', () => {
  const { avaliarCompra, resumo } = require('./compras-economia');
  const { idExterno } = require('./compras-normalizacao');
  const agora = Date.now(), dia = 86400000;
  const url = 'https://www.amazon.com.br/dp/B012345678';
  const id = idExterno(url);
  const historico = [
    { chave: 'amazon:' + id.id, preco: 1000, em: agora - 30 * dia },
    { chave: 'amazon:' + id.id, preco: 1200, em: agora - 20 * dia },
    { chave: 'amazon:' + id.id, preco: 1100, em: agora - 10 * dia },
  ];
  const itens = [
    { nome: 'cafe', qtd: 2, oferta: { loja: 'amazon', url, preco: 800 } },
    { nome: 'sem historico', qtd: 1, oferta: { loja: 'amazon', url: 'https://www.amazon.com.br/dp/B099999999', preco: 500 } },
    { nome: 'de outra loja', qtd: 1, oferta: { loja: 'shopee', url: 'https://shopee.com.br/prod/11.22', preco: 2000 } },
  ];
  const eventos = avaliarCompra(itens, 'amazon', historico, agora);
  assert.equal(eventos.length, 1, 'só o anúncio com histórico e preço abaixo do usual');
  assert.equal(eventos[0].item, 'cafe');
  assert.equal(eventos[0].usual, 1100, 'mediana do histórico');
  assert.equal(eventos[0].economia, 600, '(1100 - 800) × 2');
  const r = resumo(eventos, 0, agora);
  assert.equal(r.total, 600);
  assert.equal(resumo(eventos, agora + 1, agora).total, 0, 'fora do período não conta');
});

test('Casa R14: validade e compra recorrente entram no estoque e a validade avisa em Hoje', () => {
  const estado = { extras: { estoque: { cafe: { qtd: 3, min: 1 }, arroz: { qtd: 3, min: 1 } } } };
  const extras = criarExtras({ base: os.tmpdir(), cfg: {}, estado, salvarEstado() {}, enviar: async () => 'avisos', vigiasPainel: () => [] });
  assert.equal(extras.definirValidade('cafe', '2026-12-18'), true);
  assert.equal(extras.definirValidade('cafe', 'data errada'), false);
  assert.equal(extras.definirValidade('inexistente', '2026-12-18'), false);
  assert.equal(extras.marcarRecorrente('arroz', true), true);
  const lista = extras.listaEstoque();
  assert.equal(lista.find((i) => i.nome === 'cafe').validade, '2026-12-18');
  assert.equal(lista.find((i) => i.nome === 'arroz').recorrente, true);
  const casa = criarPainelCasa({ estado, salvarEstado() {}, extras });
  const cartoes = casa.hoje(casa.dados());
  assert.ok(cartoes.some((c) => /cafe/i.test(c.titulo) && /venc/i.test(c.titulo)), 'validade perto do vencimento avisa em Hoje');
});

test('Casa R14: plano do mês prevê a reposição e a promoção compara com o preço usual', () => {
  const { criarPrecosEstoque } = require('./precos-estoque');
  const { ofertasParaCasa } = require('./ofertas');
  const dia = 86400000, agora = Date.now();
  const estado = { precosEstoque: { itens: { cafe: { nome: 'cafe', atual: { loja: 'amazon', titulo: 'Café Torrado 500g', preco: 10, em: agora }, hist: [] } } },
    ofertasMercado: { hist: [
      { loja: 'Fort Atacadista', produto: 'Café 500 g', preco: 8, quando: agora - 10 * dia },
      { loja: 'Fort Atacadista', produto: 'Café 500 g', preco: 9, quando: agora - 20 * dia },
      { loja: 'Catarinão', produto: 'Café 500 g', preco: 10, quando: agora - 30 * dia },
      { loja: 'Catarinão', produto: 'Café 500 g', preco: 5, quando: agora, grupo: 'link' },
    ] } };
  const itens = [
    { nome: 'cafe', qtdPacote: 500, unPacote: 'g', estado: 'acabando', qtd: 1, minimo: 3,
      usos: [ { em: agora - 4 * dia, qtd: 1 }, { em: agora - 1 * dia, qtd: 1 } ] },
    { nome: 'arroz', estado: 'tem', qtd: 5, minimo: 1, recorrente: true },
  ];
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => itens, buscar: async () => null, aCaminho: () => [], agora: () => agora });
  const plano = P.planoMensal({ dias: 30 });
  assert.deepEqual(plano.itens.map((i) => i.nome).sort(), ['arroz', 'cafe'], 'recorrente entra sempre; cafe tem reposição prevista');
  assert.equal(plano.itens.find((i) => i.nome === 'arroz').motivo, 'recorrente');
  assert.equal(plano.itens.find((i) => i.nome === 'cafe').preco, 10);
  assert.match(P.textoPlanoMensal(), /Plano de compras do mês/);
  const v = ofertasParaCasa(estado, itens, agora);
  const promo = v.ofertas.find((o) => o.preco === 5);
  assert.equal(promo.promocao, true, 'R$ 5 contra mediana de R$ 9 é promoção');
  assert.equal(v.ofertas.filter((o) => o.promocao).length, 1, 'só a oferta bem abaixo do usual é promoção');
});

test('Casa R14: o assistente responde validades, promoções, economia e plano do mês', async () => {
  const { criarCasaAssistente } = require('./casa-assistente');
  const agora = Date.now();
  const extras = { listaEstoque: () => [
    { nome: 'cafe', estado: 'tem', qtd: 3, minimo: 1, validade: '2026-12-19' },
    { nome: 'arroz', estado: 'acabou', qtd: 0, minimo: 1, recorrente: true },
  ], definirValidade: (nome, data) => nome === 'cafe' && data === '2027-01-10' };
  const compras = { economia: () => ({ total: 1200, quantidade: 2, eventos: [{ item: 'cafe', economia: 600, preco: 800, usual: 1100, em: agora }] }) };
  const casa = criarCasaAssistente({ estado: {}, extras, compras, agora: () => agora });
  assert.match(await casa.responder('o que está perto de vencer?'), /cafe.*19\/12\/2026/);
  assert.match(await casa.responder('validade cafe 10/01/2027'), /registrada/);
  assert.match(await casa.responder('quanto eu economizei esse mês?'), /Economia nas compras/);
  assert.match(await casa.responder('o que está em promoção?'), /promoção/i);
  assert.match(await casa.responder('plano de compras do mês'), /previsões|Plano de compras/i);
  assert.equal(await casa.responder('qual é a capital da França'), null);
});

test('Casa R17: o painel expõe a economia e o estoque mostra validade e recorrência', () => {
  const agora = Date.now();
  const estado = { extras: { estoque: {}, gastos: [] },
    compras: { economia: [ { em: agora, item: 'cafe', loja: 'amazon', qtd: 2, preco: 800, usual: 1100, economia: 600 } ] } };
  const extras = { listaEstoque: () => [ { nome: 'cafe', estado: 'tem', qtd: 3, minimo: 1, validade: '2026-12-20', recorrente: true } ], vigiasPainel: () => [] };
  const casa = criarPainelCasa({ estado, salvarEstado() {}, extras });
  const d = casa.dados();
  assert.equal(d.economia.total, 600);
  assert.equal(d.economia.quantidade, 1);
  assert.equal(d.estoque[0].validade, '2026-12-20');
  assert.equal(d.estoque[0].recorrente, true);
});

test('Casa R18: ruptura antes da entrega sinaliza dias sem estoque e quantidade faltante', () => {
  const { estimar, projetarRuptura } = require('./consumo-previsao');
  const dia = 86400000, agora = Date.now();
  const H = require('./hora-sp'), eta = H.somarDias(H.dia(agora), 4);
  const e = estimar({ nome: 'cafe', estado: 'tem', qtd: 2, minimo: 0,
    usos: [ { em: agora - 3 * dia, qtd: 1 }, { em: agora - 1 * dia, qtd: 1 } ] },
    { agora, chegadas: [ { qtd: 5, eta } ] });
  assert.equal(e.estimativaDisponivel, true);
  assert.equal(e.taxaDia, 1, '2 unidades em 2 dias: 1 por dia');
  assert.equal(e.ruptura.riscoAntesDaEntrega, true, 'acaba antes de a entrega chegar');
  assert.equal(e.ruptura.semEstoqueDias, 2, '2 dias entre a ruptura e a chegada');
  assert.equal(e.ruptura.faltante, 2, 'faltam 2 unidades nesse intervalo');
  assert.ok(e.ruptura.rupturaEm < eta, 'a ruptura vem antes da ETA');
  const incerto = projetarRuptura({ disponivel: 2, taxa: 1, chegadas: [ { qtd: 5, eta: null } ], horizonte: 10, agora });
  assert.equal(incerto.incerto, true, 'chegada sem ETA não conta como salvação garantida');
  assert.equal(incerto.rupturaEm, H.somarDias(H.dia(agora), 2));
});

test('Casa R18: dois eventos iguais de entrega não duplicam e a correção ajusta a diferença', () => {
  const { receberEntrega, saldos } = require('./estoque-ledger');
  const { converter, pacotesPara } = require('./unidades');
  const X = { estoque: { arroz: { qtd: 3 } }, estoqueEventos: [] };
  const ev1 = receberEntrega(X, { entrega: 'reg1', item: 'arroz', delta: 2 });
  assert.equal(ev1.aplicar, true);
  assert.equal(ev1.saldoAlvo, 5, 'entrega parcial de 2 atualiza somente o recebido');
  X.estoque.arroz.qtd = ev1.saldoAlvo;
  const ev2 = receberEntrega(X, { entrega: 'reg1', item: 'arroz', delta: 2 });
  assert.equal(ev2.aplicar, false, 'o mesmo evento não aplica de novo');
  X.estoque.arroz.qtd = ev2.saldoAlvo;
  assert.equal(X.estoque.arroz.qtd, 5, 'estoque não duplicou');
  const ev3 = receberEntrega(X, { entrega: 'reg1', item: 'arroz', delta: 5 });
  assert.equal(ev3.correcao, true, 'a conferência depois da entrega parcial aplica só a diferença');
  assert.equal(ev3.deltaAplicado, 3);
  assert.equal(ev3.saldoAlvo, 8);
  X.estoque.arroz.qtd = ev3.saldoAlvo;
  const s = saldos(X, 'arroz', { aCaminho: 4 });
  assert.equal(s.fisica, 8);
  assert.equal(s.aCaminho, 4);
  assert.equal(s.disponivel, 8, 'em trânsito não conta no disponível');
  assert.equal(converter(1, 'kg', 'g'), 1000, 'unidades canônicas convertem');
  assert.equal(pacotesPara(7, 5), 2, 'arredondamento de embalagem: 2 pacotes de 5 cobrem 7');
});

test('Casa R18: item sem consumo ou sem ETA continua na lista com estimativa indisponível', () => {
  const { prever } = require('./consumo-previsao');
  const agora = Date.now();
  const prev = prever([
    { nome: 'arroz', estado: 'acabou', qtd: 0, minimo: 1 },
    { nome: 'sabao', estado: 'tem', qtd: 5, minimo: 1 },
  ], { agora });
  assert.deepEqual(prev.map((p) => p.nome), ['arroz', 'sabao'], 'zerado primeiro entre os sem estimativa');
  for (const p of prev) assert.equal(p.estimativaDisponivel, false);
  assert.equal(prev[0].motivo, 'sem_historico');
  assert.ok(prev[0].sugerido >= 1, 'zerado sem histórico recebe sugestão mesmo assim');
});

test('Casa R19: mediana correta, janela real, evento idempotente e estorno uma única vez', () => {
  const PH = require('./precos-historico');
  assert.equal(PH.mediana([10, 20, 30, 40]).mediana, 25, 'par: média dos dois do meio');
  assert.equal(PH.mediana([10, 20, 30]).mediana, 20);
  assert.equal(PH.mediana([40, 10, 30, 20]).amostra, 4);
  const dia = 86400000, agora = Date.now();
  const evento = PH.eventoDePreco({ produto: 'Café 500 g', variante: 'Original', qtdLiquida: 500, unidade: 'g', loja: 'amazon',
    preco: 1200, tipo: 'pago', em: agora - 3 * dia, origem: 'recebimento', pedido: 'reg1', item: 'cafe',
    custos: { subtotal: 1100, frete: 150, cupom: 50 } });
  assert.equal(evento.precoUnitario, 2.4, 'custo unitário pela quantidade líquida (1200/500 g)');
  assert.equal(evento.custos.frete, 150, 'frete identificável');
  assert.equal(evento.custos.cupom, 50, 'cupom identificável');
  let h = PH.registrar([], evento);
  h = PH.registrar(h, evento);
  assert.equal(h.length, 1, 'evento repetido não duplica');
  const antigo = PH.eventoDePreco({ produto: 'cafe', qtdLiquida: 1, unidade: 'un', loja: 'amazon', preco: 900, tipo: 'pago', em: agora - 40 * dia, pedido: 'p0', item: 'cafe' });
  h = PH.registrar(h, antigo);
  assert.equal(PH.janela(h, 30, agora).length, 1, 'janela real de 30 dias: evento de 40 dias fica de fora');
  assert.equal(PH.janela(h, 90, agora).length, 2);
  assert.equal(PH.referencia(h, { dias: 90, agora }).amostra, 2);
  const e1 = PH.estornar(h, evento.id, agora);
  const e2 = PH.estornar(e1, evento.id, agora);
  assert.equal(e2.filter((x) => x.estornoDe === evento.id).length, 1, 'estorno ajusta uma única vez');
});

test('Casa R19: pedido repetido não aumenta a economia e o preço pago compara à referência', () => {
  const { avaliarCompra, resumo, estornar } = require('./compras-economia');
  const { idExterno } = require('./compras-normalizacao');
  const agora = Date.now(), dia = 86400000;
  const url = 'https://www.amazon.com.br/dp/B012345678';
  const id = idExterno(url);
  const historico = [2000, 1000, 3000, 4000].map((p, n) => ({ chave: 'amazon:' + id.id, preco: p, em: agora - (10 + n * 2) * dia }));
  const itens = [ { nome: 'cafe', qtd: 2, oferta: { loja: 'amazon', url, preco: 1500 } } ];
  const eventos = avaliarCompra(itens, 'amazon', historico, agora, 'reg9');
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].usual, 2500, 'mediana par de 1000/2000/3000/4000 = 2500');
  assert.equal(eventos[0].economia, 2000, '(2500 - 1500) × 2');
  const estado = [...eventos, ...avaliarCompra(itens, 'amazon', historico, agora, 'reg9')];
  const r = resumo(estado, 0, agora);
  assert.equal(r.total, 2000, 'pedido repetido não aumenta a economia');
  assert.equal(r.quantidade, 1);
  const comEstorno = estornar(r.eventos, r.eventos[0].id, agora);
  assert.equal(resumo(comEstorno, 0, agora).total, 0, 'estorno zera o total uma única vez');
  assert.equal(resumo(estornar(comEstorno, r.eventos[0].id, agora), 0, agora).total, 0, 'estorno repetido não muda o total');
});

test('Casa R20: 31/02 é inválido e lote vencido não apaga o lote válido', () => {
  const L = require('./lotes');
  assert.equal(L.dataValida('2026-02-31'), false, '31/02 é data impossível');
  assert.equal(L.dataValida('2026-02-28'), true);
  assert.equal(L.dataValida('2026-13-01'), false);
  const agora = Date.now();
  const X = { estoque: { cafe: { qtd: 5 } } };
  assert.equal(L.adicionarLote(X, 'cafe', { qtd: 2, entrada: '2026-12-01', validade: '2026-12-10' }).ok, true);
  assert.equal(L.adicionarLote(X, 'cafe', { qtd: 3, entrada: '2026-12-01', validade: '2027-06-01' }).ok, true);
  assert.equal(L.adicionarLote(X, 'cafe', { qtd: 2, entrada: '2026-02-31', validade: '2027-06-01' }).ok, false, 'entrada com data inválida é recusada');
  const s = L.saldos(X, 'cafe', agora);
  assert.equal(s.fisico, 5);
  assert.equal(s.vencido, 2, 'o lote de 10/12 já venceu');
  assert.equal(s.apto, 3, 'estoque apto para uso não conta o vencido');
  const b = L.baixa(X, 'cafe', { motivo: 'vencimento', em: agora });
  assert.equal(b.baixados, 2);
  assert.equal(X.estoque.cafe.lotes.length, 1, 'a baixa do vencido não apaga o lote válido');
  assert.equal(L.saldos(X, 'cafe', agora).apto, 3);
  const fe = L.consumirFEFO(X, 'cafe', 1, agora);
  assert.equal(fe.ok, true, 'FEFO consome do lote que vence primeiro');
  assert.equal(L.saldos(X, 'cafe', agora).apto, 2);
});

test('Casa R20: recorrente de 2 a cada 15 dias sugere na data certa e nada duplica ao recalcular', () => {
  const R = require('./recorrencias');
  const dia = 86400000, agora = Date.now();
  const X = { estoque: { arroz: { qtd: 5 } } };
  const proxima = new Date(agora + 2 * dia).toISOString().slice(0, 10);
  assert.equal(R.configurar(X, 'arroz', { qtd: 2, aCadaDias: 15, proximaEm: proxima, diasAntecedencia: 0 }).ok, true);
  assert.deepEqual(R.sugestoes(X, agora), [], 'antes da data não sugere');
  const naData = Date.parse(proxima + 'T12:00:00');
  const s1 = R.sugestoes(X, naData);
  assert.equal(s1.length, 1);
  assert.equal(s1[0].qtd, 2, 'sugere os 2 pacotes');
  const s2 = R.sugestoes(X, naData);
  assert.deepEqual(s2.map((s) => s.id), s1.map((s) => s.id), 'recalcular não duplica sugestão nem alerta');
  const c = R.consumirSugestao(X, 'arroz', s1[0].id);
  assert.equal(c.ok, true);
  assert.deepEqual(R.sugestoes(X, naData), [], 'consumida, a sugestão some');
  assert.equal(R.consumirSugestao(X, 'arroz', s1[0].id).ok, false, 'o mesmo id não avança duas vezes');
  const editada = R.configurar(X, 'arroz', { qtd: 3, aCadaDias: 20 });
  assert.equal(editada.recorrencia.proximaEm, c.proximaEm, 'preferências preservadas ao editar');
  assert.equal(editada.recorrencia.qtd, 3);
  assert.equal(R.pausar(X, 'arroz', false).ok, true);
  assert.deepEqual(R.sugestoes(X, naData), [], 'pausado não sugere');
});

test('Casa R21: orçamento de 300 com cesta de 250 mostra 50 restantes e não duplica despesa', () => {
  const O = require('./orcamento');
  const X = {};
  assert.equal(O.definir(X, '2026-12', 'alimentacao', 30000).ok, true);
  assert.equal(O.definir(X, 'mes-invalido', 'alimentacao', 1).ok, false);
  const r = O.resumo(X, '2026-12', { gastos: [ { dia: '2026-12-05', valor: 25000, cat: 'alimentacao', estab: 'Mercado', pluggyId: 'p1' } ],
    comprometidos: [ { dia: '2026-12-10', valor: 25000, cat: 'alimentacao', estab: 'Mercado', pluggyId: 'p1' } ] });
  const linha = r.linhas.find((l) => l.categoria === 'alimentacao');
  assert.equal(linha.previsto, 30000);
  assert.equal(linha.realizado + linha.comprometido, 25000, 'a mesma despesa em duas fontes conta uma vez');
  assert.equal(linha.restante, 5000, '300 previsto menos 250 = 50 restantes');
  assert.equal(r.duplicadosIgnorados, 1, 'a duplicata fica registrada como ignorada');
  const c = O.conciliarLancamentos({ a: [ { valor: 100, dia: '2026-12-01', estab: 'X', pluggyId: 'z' } ], b: [ { valor: 120, dia: '2026-12-01', estab: 'X', pluggyId: 'z' } ] });
  assert.equal(c.divergencias.length, 1, 'valores diferentes do mesmo fato ficam visíveis');
});

test('Casa R21: essencial zerado e sem preço aparece no plano com valor pendente', () => {
  const O = require('./orcamento');
  const plano = O.planoDoMes({
    faltantes: [ { nome: 'papel', sugerido: 2 } ],
    previsao: [ { nome: 'cafe', estado: 'acabou', sugerido: 3, essencial: true, estimativaDisponivel: false, motivo: 'sem_historico' },
      { nome: 'arroz', estado: 'tem', sugerido: 1, duracaoDias: 5, estimativaDisponivel: true } ],
    recorrentes: [ { nome: 'agua', qtd: 2 } ],
    contas: [ { nome: 'Energia', valor: 18000 } ],
    precos: new Map([['papel', 1000]]),
  });
  const cafe = plano.itens.find((i) => i.nome === 'cafe');
  assert.ok(cafe, 'o essencial zerado entra no plano');
  assert.equal(cafe.valorPendente, true, 'sem preço, o valor fica pendente — não some');
  assert.equal(plano.cenarios.essencial.itens.some((i) => i.nome === 'cafe'), true, 'cenário essencial o inclui');
  assert.ok(plano.itens.findIndex((i) => i.nome === 'cafe') < plano.itens.findIndex((i) => i.nome === 'arroz'), 'essencial vem antes');
  assert.equal(plano.cenarios.essencial.itens.some((i) => i.nome === 'Energia'), true);
});

test('Casa R22: 500 g por 12 equivale a 24/kg e não vence 1 kg por 20', () => {
  const C = require('./cesta-comparador');
  const u1 = C.unitario(1200, 500, 'g');
  assert.equal(u1.valor, 2400, 'R$ 24,00/kg em centavos');
  assert.equal(u1.unidade, 'R$/kg');
  const u2 = C.unitario(2000, 1000, 'g');
  assert.equal(u2.valor, 2000, 'R$ 20,00/kg');
  assert.ok(u2.porUnidadeCanonica < u1.porUnidadeCanonica, 'o quilo por 20 vence o meio quilo por 12');
  assert.equal(C.unitario(1000, 2, 'L').valor, 500, 'R$ 0,50/L comparável por litro');
});

test('Casa R22: frete de pedido múltiplo conta uma vez e variante incompatível não vence', () => {
  const C = require('./cesta-comparador');
  const ofertas = [
    { produto: 'Café torrado 500 g', loja: 'amazon', preco: 1200, qtdLiquida: 500, unidade: 'g', frete: 1500, disponivel: true },
    { produto: 'Café torrado 2 kg', loja: 'amazon', preco: 3800, qtdLiquida: 2000, unidade: 'g', frete: 1500, disponivel: true },
    { produto: 'Café solúvel 100 g', loja: 'shopee', preco: 300, qtdLiquida: 100, unidade: 'g', frete: 0, disponivel: true },
    { produto: 'Açúcar 1 kg', loja: 'amazon', preco: 500, qtdLiquida: 1000, unidade: 'g', frete: 1500, disponivel: true },
  ];
  const r = C.otimizarCesta([ { nome: 'café torrado', qtd: 4, qtdLiquida: 500, unidade: 'g' }, { nome: 'açúcar', qtd: 1 } ], ofertas);
  assert.ok(r.rejeitadas.some((x) => /sol[uú]vel/.test(x.oferta)), 'café solúvel é linha diferente e não entra');
  assert.ok(!r.escolhas.some((e) => /sol[uú]vel/.test(e.produto)), 'a variante incompatível não vence só por ser mais barata');
  const cafe = r.escolhas.find((e) => e.item === 'café torrado');
  assert.equal(cafe.produto, 'Café torrado 2 kg', 'melhor custo unitário equivalente');
  assert.equal(cafe.unitario.valor, 1900, 'R$ 19,00/kg');
  assert.ok(cafe.alternativas.length >= 1, 'alternativas ficam à vista');
  const misto = r.opcoes.menorCusto;
  assert.equal(misto.subtotal, 4300);
  assert.equal(misto.frete, 1500, 'frete de 15 da Amazon conta UMA vez para os dois itens');
  assert.equal(misto.total, 5800);
  assert.equal(r.opcoes.umaLoja.indisponivel, undefined);
  assert.ok(r.explicacao.length > 10, 'a escolha vem explicada');
});

test('Casa R23: pesquisa normalizada nas três lojas e falha de uma não inutiliza as outras', async () => {
  const { criarConectores } = require('./conectores-lojas');
  const nav = {
    pesquisar: async (loja, termo) => {
      if (loja === 'mercadoLivre') throw new Error('bloqueio temporario');
      return { produtos: loja === 'amazon'
        ? [ { nome: 'Café torrado 500 g', preco: 1290, vendedor: 'Loja A', variante: 'Original', url: 'https://www.amazon.com.br/dp/B012345678', frete: 0 } ]
        : [ { nome: 'Fone bluetooth', preco: 8990, vendedor: 'Loja S', variante: '2un', url: 'https://shopee.com.br/prod/11.22' } ] };
    },
  };
  const C = criarConectores({ nav, agora: () => Date.now() });
  const r = await C.pesquisar('cafe', ['amazon', 'mercadoLivre', 'shopee']);
  assert.equal(r.length, 3, 'cada loja responde por si');
  assert.equal(r.find((l) => l.loja === 'amazon').situacao, 'consultada');
  assert.equal(r.find((l) => l.loja === 'mercadoLivre').situacao, 'falhou', 'a falha fica isolada');
  assert.equal(r.find((l) => l.loja === 'shopee').situacao, 'consultada');
  const amz = r.find((l) => l.loja === 'amazon').ofertas[0];
  assert.equal(amz.preco, 1290, 'preço em centavos');
  assert.equal(amz.idExterno, 'B012345678', 'identidade rastreável');
  assert.equal(amz.vendedor, 'Loja A');
  assert.equal(amz.variante, 'Original');
  assert.ok(amz.em > 0, 'momento da coleta registrado');
  assert.equal(C.situacao('amazon').homologado, true, 'só com leitura confirmada');
  assert.equal(C.situacao('amazon').ultimaLeitura > 0, true);
  assert.equal(C.situacao('mercadoLivre').homologado, false, 'não é homologado só por estar no array');
  assert.equal(C.situacao('mercadoLivre').ultimoErro, 'bloqueio temporario');
  const cacheado = await C.pesquisar('cafe', ['amazon']);
  assert.equal(cacheado[0].situacao, 'cache', 'cache com validade evita chamada repetida');
  const forcado = await C.pesquisar('cafe', ['amazon'], { forcar: true });
  assert.equal(forcado[0].situacao, 'consultada', 'atualização sob demanda');
  const vazio = await C.pesquisar('inexistente', ['amazon']);
  assert.ok(vazio, 'resposta existe mesmo sem oferta');
});

test('Casa R23: indisponível é distinto de zero resultados e o contrato não aceita preço lixo', async () => {
  const { criarConectores } = require('./conectores-lojas');
  const nav = { pesquisar: async () => ({ produtos: [] }) };
  const C = criarConectores({ nav, agora: () => Date.now() });
  const r = await C.pesquisar('nada', ['shopee']);
  assert.equal(r[0].situacao, 'sem_resultado', 'zero resultados é diferente de indisponível');
  const s = await criarConectores({ nav: null, agora: () => Date.now() }).pesquisar('x', ['amazon']);
  assert.equal(s[0].situacao, 'indisponivel', 'sem fonte é indisponível');
  assert.equal(s[0].motivo, 'sem_fonte_disponivel');
  const C2 = criarConectores({ nav, agora: () => Date.now() });
  assert.equal(C2.normalizarOferta('amazon', { nome: 'X', preco: 0 }), null, 'preço zero não vira oferta');
  assert.equal(C2.normalizarOferta('amazon', { preco: 100 }), null, 'sem nome não vira oferta');
  assert.equal(C2.normalizarOferta('amazon', { nome: 'Y', preco: 1500 }).preco, 1500);
});

test('Casa R24: promoção 3 por X não vira preço unitário e filiais não se confundem', () => {
  const M = require('./mercados-locais');
  const promo = M.normalizarOferta('Arroz Tio João 5 kg, 3 un por R$ 24,00', { filial: 'Rio do Sul', quando: Date.now() });
  assert.equal(promo.qtdMinima, 3, 'é promoção de 3 unidades');
  assert.equal(promo.preco, 2400, 'preço do pacote promocional em centavos');
  assert.equal(promo.precoUnitario, 800, 'unitário calculado: R$ 8,00 por unidade');
  assert.equal(promo.promocao, true);
  const comum = M.normalizarOferta('Feijão 1 kg R$ 8,50 a unidade', { filial: 'Rio do Sul' });
  assert.equal(comum.qtdMinima, 1);
  assert.equal(comum.precoUnitario, 850, 'preço comum já é unitário');
  assert.equal(comum.promocao, false);
  assert.equal(M.normalizarOferta('   '), null);
  const h1 = M.registrarHistorico([], { ...promo, filial: 'Rio do Sul' });
  const h2 = M.registrarHistorico(h1, { ...promo, filial: 'Ituporanga', preco: 2000, precoUnitario: 667 });
  const filiais = [...new Set(h2.map((e) => e.filial))];
  assert.equal(filiais.length, 2, 'filiais diferentes ficam separadas');
  assert.ok(h2.every((e) => e.chave.startsWith(e.filial + '|')), 'a chave carrega a filial');
});

test('Casa R24: validade passada é identificada e fonte indisponível não trava a comparação', () => {
  const M = require('./mercados-locais');
  const agora = Date.now();
  const vencida = { produto: 'Leite 1 L', preco: 499, precoUnitario: 499, validade: '2026-01-10', quando: agora, filial: 'Rio do Sul' };
  assert.equal(M.ofertaVencida(vencida, agora), true, 'validade passada identificada');
  assert.equal(M.ofertaVencida({ ...vencida, validade: '2027-12-10' }, agora), false);
  assert.deepEqual(M.registrarHistorico([], vencida), [], 'oferta vencida não entra no histórico');
  const r = M.compararEntreRedes([
    vencida,
    { produto: 'Café 500 g', preco: 1200, precoUnitario: 2400, quando: agora, filial: 'Rio do Sul' },
    { produto: 'Café 500 g', preco: 1000, precoUnitario: 2000, clube: true, quando: agora, filial: 'Ituporanga' },
  ], agora);
  assert.equal(r.melhor.precoUnitario, 2000, 'a comparação prossegue com as ofertas vivas');
  assert.deepEqual(r.vencidas, ['Leite 1 L'], 'a vencida fica visível, fora da comparação');
  const s = M.statusFontes({ fort: { ok: false, erro: 'app fora do ar', filial: 'Rio do Sul', quando: agora } });
  const fort = s.find((x) => x.rede === 'fort');
  assert.equal(fort.disponivel, false, 'fonte indisponível aparece no status');
  assert.equal(fort.comparaSemEsta, true);
  assert.equal(s.find((x) => x.rede === 'catarinao').filial, 'Rio do Sul', 'filial padrão registrada');
  assert.equal(s.length, 3);
});

test('Casa R25: pedido entregue não volta a pago e pedidos sem número continuam distintos', () => {
  const P = require('./pedidos-consolidar');
  const agora = Date.now();
  const entregue = P.fundirTransicoes({ etapa: 'entregue', em: agora - 86400000 * 3, fonte: 'app' },
    { etapa: 'pago', em: agora - 86400000 * 2, fonte: 'navegador' });
  assert.equal(entregue.etapa, 'entregue', 'leitura desatualizada não rebaixa etapa confirmada');
  const avancou = P.fundirTransicoes({ etapa: 'enviado', em: agora - 3600000, fonte: 'app' },
    { etapa: 'entregue', em: agora, fonte: 'app' });
  assert.equal(avancou.etapa, 'entregue', 'etapa seguinte avança');
  assert.equal(avancou.transicoes.length, 1, 'o histórico guarda a transição');
  const k1 = P.chavePedido({ loja: 'shopee', numero: '', em: agora, nome: 'fone bluetooth' });
  const k2 = P.chavePedido({ loja: 'shopee', numero: '', em: agora + 1000, nome: 'fone bluetooth' });
  assert.notEqual(k1, k2, 'dois pedidos sem número continuam distintos');
  const k3 = P.chavePedido({ loja: 'shopee', numero: 'BR123', externo: 'x1', item: 'i1' });
  assert.equal(k3, P.chavePedido({ loja: 'shopee', numero: 'BR123', externo: 'x1', item: 'i1' }), 'mesmo pedido, mesma chave');
  const rec = P.reconciliarApps(
    [ { loja: 'shopee', numero: 'BR123', nome: 'fone', em: agora }, { loja: 'shopee', numero: '', nome: 'capa', em: agora + 5 } ],
    [ { numero: 'BR123', item: 'i1' }, { numero: 'SEM-NUM', item: 'i2' } ]);
  assert.equal(rec.pareados.length, 1, 'app e registro local do mesmo pedido se conciliam');
  assert.equal(rec.soApp.length, 1, 'o app sem número vira entrada própria');
  assert.equal(rec.soLocal.length, 1, 'o registro local sem app continua visível');
});

test('Casa R25: múltiplos pacotes com rastreio e recebimento parcial idempotente', () => {
  const P = require('./pedidos-consolidar');
  const { receberEntrega } = require('./estoque-ledger');
  const agora = Date.now();
  const pacotes = P.consolidarPacotes({ numero: 'ML1' }, [
    { rastreio: 'AA123456789BR', etapa: 'enviado', em: agora - 3600000, previsao: '2026-12-20', itens: ['cafe'] },
    { rastreio: 'BB987654321BR', etapa: 'em_transito', em: agora, previsao: '2026-12-22', itens: ['arroz'] },
    { rastreio: 'AA123456789BR', etapa: 'entregue', em: agora, itens: ['cafe'] },
  ]);
  assert.equal(pacotes.length, 2, 'dois pacotes distintos pelo rastreio');
  assert.equal(pacotes.find((p) => p.codigo === 'AA123456789BR').etapa, 'entregue', 'pacote avança sozinho');
  assert.equal(pacotes.find((p) => p.codigo === 'BB987654321BR').previsao, '2026-12-22', 'previsão por pacote');
  const X = { estoque: { cafe: { qtd: 0 } }, estoqueEventos: [] };
  const parcial = receberEntrega(X, { entrega: 'reg1', item: 'cafe', delta: 2 });
  X.estoque.cafe.qtd = parcial.saldoAlvo;
  assert.equal(X.estoque.cafe.qtd, 2, 'recebimento parcial de 2 de 5 atualiza 2');
  const repetido = receberEntrega(X, { entrega: 'reg1', item: 'cafe', delta: 2 });
  X.estoque.cafe.qtd = repetido.saldoAlvo;
  assert.equal(X.estoque.cafe.qtd, 2, 'repetição do evento não altera o total');
});

test('Casa R26: garantia desconhecida não vira zero e fim de mês fecha certo', () => {
  const { criarEquipamentos, somarMeses } = require('./equipamentos');
  assert.equal(somarMeses('2026-01-31', 1), '2026-02-28', '31/01 + 1 mês fecha em 28/02');
  assert.equal(somarMeses('2024-01-31', 1), '2024-02-29', 'ano bissexto fecha em 29/02');
  assert.equal(somarMeses('2026-05-31', 3), '2026-08-31', 'três meses mantém o dia quando existe');
  assert.equal(somarMeses('2026-06-30', 1), '2026-07-30', 'dia comum segue o dia');
  const estado = {};
  const eq = criarEquipamentos({ estado, salvarEstado() {}, agora: () => Date.parse('2026-06-15T21:00:00-03:00') });
  eq.adicionar({ nome: 'Geladeira', compradoEm: '2026-01-31', garantiaMeses: 1 });
  eq.adicionar({ nome: 'TV', compradoEm: '2026-06-10', garantiaMeses: null });
  eq.adicionar({ nome: 'Fogao', compradoEm: '2026-06-10', garantiaMeses: 0 });
  const lista = eq.listar();
  assert.equal(lista.find((i) => i.nome === 'Geladeira').garantiaAte, '2026-02-28', 'garantia do fim de mês fecha no fim do mês alvo');
  const tv = lista.find((i) => i.nome === 'TV');
  assert.equal(tv.garantiaAte, null, 'duração desconhecida não vira zero');
  assert.match(tv.garantia, /desconhecida/);
  assert.doesNotMatch(tv.garantia, /vencid/, 'garantia desconhecida não aparece expirada');
  assert.match(lista.find((i) => i.nome === 'Fogao').garantia, /sem garantia/);
  assert.deepEqual(eq.vencimentos().garantiasVencidas.map((g) => g.nome), ['Geladeira'], 'só a garantia realmente vencida aparece vencida');
});

test('Casa R26: manutenção repetida com o mesmo evento não duplica gasto nem histórico', async () => {
  const { criarEquipamentos } = require('./equipamentos');
  const estado = {};
  const gastos = [];
  const extras = { adicionarGasto: (valor, cat, desc) => { gastos.push({ valor, cat, desc }); return gastos[gastos.length - 1]; } };
  const eq = criarEquipamentos({ estado, salvarEstado() {}, extras, agora: () => Date.parse('2026-06-15T12:00:00-03:00') });
  eq.adicionar({ nome: 'Ar-condicionado', compradoEm: '2025-12-31', garantiaMeses: 3 });
  const a = eq.registrarManutencao(1, { tipo: 'limpeza', em: '2026-06-10', custo: 150, eventoId: 'man-2026-06-10' });
  const b = eq.registrarManutencao(1, { tipo: 'limpeza', em: '2026-06-10', custo: 150, eventoId: 'man-2026-06-10' });
  assert.equal(a.repetido, false);
  assert.equal(b.repetido, true, 'a repetição do evento é reconhecida');
  assert.equal(gastos.length, 1, 'manutenção repetida não anota despesa duas vezes');
  assert.equal(estado.equipamentos.itens[0].manutencoes.length, 1, 'o histórico também não duplica');
  assert.equal(estado.equipamentos.itens[0].manutencoes[0].eventoId, 'man-2026-06-10');
  const nova = eq.registrarManutencao(1, { tipo: 'limpeza', em: '2026-06-11', custo: 80 });
  assert.equal(nova.repetido, false, 'manutenção nova continua contando');
  assert.equal(gastos.length, 2);
  const id = estado.equipamentos.itens[0].id;
  eq.configurarPreventiva(id, { tipo: 'limpeza', aCadaMeses: 6, ultimaEm: '2026-06-10' });
  const r1 = await eq.alertas({ enviar: async () => {}, agora: () => Date.parse('2026-12-15T12:00:00-03:00') });
  assert.ok(r1.novos >= 1, 'a preventiva vencida gera alerta');
  const enviados = [];
  const r2 = await eq.alertas({ enviar: async (t) => enviados.push(t), agora: () => Date.parse('2026-12-15T12:00:00-03:00') });
  assert.equal(r2.novos, 0, 'reexecutar não reenvia o mesmo alerta');
  assert.equal(enviados.length, 0, 'outbox simulado fica em silêncio no segundo ciclo');
});

test('Casa R26: tarefas recorrentes não duplicam alerta nem ciclo após reinício', async () => {
  const { criarTarefasCasa } = require('./tarefas-casa');
  const estado = {};
  const avisos = [];
  const fixo = Date.parse('2026-06-15T12:00:00-03:00');
  const avisar = async (t) => { avisos.push(t); };
  const t1 = criarTarefasCasa({ estado, salvarEstado() {}, agora: () => fixo, avisar });
  const criada = t1.criar({ titulo: 'Trocar filtro do ar', intervaloDias: 7, vencimento: '2026-06-17', checklist: ['desligar', 'trocar filtro', 'ligar'] });
  assert.equal(criada.ok, true);
  assert.equal((await t1.processar()).novos, 1, 'o alerta do vencimento nasce uma vez');
  assert.equal((await t1.processar()).novos, 0, 'reprocessar não duplica o alerta');
  const t2 = criarTarefasCasa({ estado, salvarEstado() {}, agora: () => fixo, avisar });
  assert.equal((await t2.processar()).novos, 0, 'após reinício o alerta persistido não reenvia');
  assert.equal(avisos.length, 1, 'só uma entrega simulada no outbox');
  const c1 = t2.concluir(criada.id, { em: '2026-06-17', eventoId: 'ciclo-2026-06-17' });
  const c2 = t1.concluir(criada.id, { em: '2026-06-17', eventoId: 'ciclo-2026-06-17' });
  assert.equal(c1.repetido, false);
  assert.equal(c2.repetido, true, 'a mesma conclusão não registra duas vezes');
  assert.equal(estado.tarefasCasa.itens[0].historico.length, 1);
  assert.equal(estado.tarefasCasa.itens[0].vencimento, '2026-06-24', 'a recorrência avança um ciclo só');
  assert.equal(estado.tarefasCasa.itens[0].checklist.filter((c) => c.feito).length, 0, 'checklist do próximo ciclo nasce limpo');
  const r = await t2.processar();
  assert.equal(r.novos, 0, 'o novo ciclo com vencimento distante não gera alerta duplicado');
});

test('Casa R26: leitura de energia ausente não é zero e aparece como indisponível', () => {
  const U = require('./utilidades');
  const estado = {};
  const util = U.criarUtilidades({ estado, salvarEstado() {} });
  util.registrarLeitura({ fonte: 'celesc', ref: '2026-08', consumo: 210, valor: 189.9, medicao: 'real' });
  util.registrarLeitura({ fonte: 'celesc', ref: '2026-10', consumo: 190, valor: 175, medicao: 'real' });
  const meses = U.consumoPorMes(estado.utilidades, { tipo: 'energia', desde: '2026-08', ate: '2026-10' });
  assert.equal(meses.length, 3);
  const setembro = meses.find((m) => m.mes === '2026-09');
  assert.equal(setembro.consumo, null, 'o mês sem leitura não vira 0');
  assert.equal(setembro.disponivel, false);
  assert.match(setembro.causa, /sem leitura/);
  const imp = U.importarDeContas(estado.utilidades, { historicoEnergia: () => [{ ref: '11/2026', venc: '2026-12-10', valor: 160, kwh: null }] });
  assert.equal(imp.importadas, 1);
  const novembro = U.consumoPorMes(estado.utilidades, { tipo: 'energia', desde: '2026-11', ate: '2026-11' })[0];
  assert.equal(novembro.consumo, null, 'fatura sem kWh parseado também não vira 0');
  assert.equal(novembro.disponivel, false);
  assert.equal(novembro.valor, 160, 'o valor real da fatura continua visível');
  const texto = U.textoConsumo(estado.utilidades, { tipo: 'energia' });
  assert.match(texto, /indispon[ií]vel/, 'o relatório mostra o mês indisponível, não zero');
});

test('Casa R26: consumo por mês, tendência, tarifa real x estimada e cenários de economia', () => {
  const U = require('./utilidades');
  const estado = {};
  const util = U.criarUtilidades({ estado, salvarEstado() {} });
  util.registrarLeitura({ fonte: 'celesc', ref: '2026-03', consumo: 200, valor: 200, medicao: 'real', componentes: [{ nome: 'energia', valor: 150 }, { nome: 'impostos', valor: 50 }] });
  util.registrarLeitura({ fonte: 'celesc', ref: '2026-04', consumo: 220, valor: 220, medicao: 'real' });
  util.registrarLeitura({ fonte: 'celesc', ref: '2026-05', consumo: 190, valor: 190, medicao: 'estimado' });
  const m03 = U.consumoPorMes(estado.utilidades, { tipo: 'energia', desde: '2026-03', ate: '2026-03' })[0];
  assert.equal(m03.tarifa, 1, 'tarifa = valor / consumo');
  assert.equal(m03.componentesConhecidos, true);
  assert.deepEqual(m03.componentes.map((c) => c.nome), ['energia', 'impostos']);
  const m05 = U.consumoPorMes(estado.utilidades, { tipo: 'energia', desde: '2026-05', ate: '2026-05' })[0];
  assert.equal(m05.medicao, 'estimado', 'a medição estimada fica marcada, sem virar real');
  const t = U.tendencia(estado.utilidades, { tipo: 'energia' });
  assert.equal(t.disponivel, true);
  assert.equal(t.ultimo.mes, '2026-04', 'o estimado não entra na tendência');
  assert.equal(t.direcao, 'subindo');
  const base = U.mediaConsumo(estado.utilidades, { tipo: 'energia' });
  assert.equal(base.amostra, 2, 'a média usa só as medições reais');
  assert.equal(base.custoMedioMes, 210);
  const c = U.cenariosEconomia(estado.utilidades, { tipo: 'energia' });
  assert.equal(c.marcado, 'estimativa');
  assert.equal(c.cenarios[0].economiaMes, 21, '10% de 210 por mês');
  assert.equal(c.cenarios[0].economiaAno, 252);
  const rateio = U.ratearPorEquipamento(estado.utilidades, {
    tipo: 'energia', mes: '2026-04',
    equipamentos: [{ id: 1, nome: 'Chuveiro', consumoMes: 100 }, { id: 2, nome: 'Geladeira', potenciaW: 150, horasDia: 24 }],
  });
  assert.equal(rateio.disponivel, true);
  const chuveiro = rateio.linhas.find((l) => l.nome === 'Chuveiro');
  assert.equal(chuveiro.consumoEstimado, 100);
  assert.equal(chuveiro.estimativa, false);
  assert.ok(Math.abs(chuveiro.custoEstimado - 105.77) < 0.02, 'custo por equipamento quando os dados permitem');
  const geladeira = rateio.linhas.find((l) => l.nome === 'Geladeira');
  assert.equal(geladeira.consumoEstimado, 108, 'estimativa por potência x horas x 30 dias');
  assert.equal(geladeira.estimativa, true);
  const semLeitura = U.ratearPorEquipamento(estado.utilidades, { tipo: 'energia', mes: '2026-06', equipamentos: [{ id: 1, nome: 'Chuveiro', consumoMes: 100 }] });
  assert.equal(semLeitura.disponivel, false);
  assert.equal(semLeitura.linhas[0].custoEstimado, null, 'sem leitura no mês não há custo a ratear');
  assert.match(semLeitura.causa, /sem leitura/);
});

test('Casa R27: acompanhar preço resolve produto e condição e "para de acompanhar" afeta o mesmo registro', async () => {
  const { criarCasaAssistente } = require('./casa-assistente');
  const estado = {};
  const envios = [];
  const chamadas = [];
  const mercado = {
    itens: [],
    acompanhar(nome, opcoes) { chamadas.push({ nome, opcoes }); const item = { id: this.itens.length + 1, nome, ...opcoes }; this.itens.push(item); return item; },
    listaPainel: () => [], procurarAgora: () => true, definirAlvo: () => true,
    pausarProduto: (id) => { chamadas.push({ pausar: id }); return true; }, retomarProduto: () => true,
    parar(id) { this.itens = this.itens.filter((i) => i.id !== id); chamadas.push({ parar: id }); return true; },
    pararPorNome() { return 0; },
  };
  const extras = { listaEstoque: () => [{ nome: 'café', estado: 'tem', qtd: 2, minimo: 1 }] };
  const casa = criarCasaAssistente({ estado, extras, mercado, avisar: async (t) => envios.push(t), agora: () => Date.parse('2026-06-15T12:00:00-03:00') });
  const r1 = await casa.responder('acompanha o preço do café do meu estoque abaixo de R$ 12,50');
  assert.match(r1, /café/);
  assert.doesNotMatch(r1, /café do meu estoque/, 'o acompanhamento não é nomeado pela frase recebida');
  assert.equal(chamadas[0].nome, 'café', 'produto resolvido pelo estoque');
  const reg = casa.monitoramento.listar({ dono: 'dono' });
  assert.equal(reg.length, 1);
  assert.equal(reg[0].condicao, 'abaixo de R$ 12,50', 'a condição foi entendida');
  assert.equal(reg[0].alvo, 12.5);
  const r2 = await casa.responder('para de acompanhar esse café');
  assert.match(r2, /Parei de acompanhar café/);
  assert.equal(casa.monitoramento.listar({ dono: 'dono' }).length, 0, 'o MESMO registro foi cancelado');
  assert.equal(envios.length, 0, 'nenhuma mensagem real foi disparada');
});

test('Casa R27: montar a lista e ver onde fica mais barato junta estoque e preços', async () => {
  const { criarCasaAssistente } = require('./casa-assistente');
  const estado = {};
  const extras = { listaEstoque: () => [
    { nome: 'café', estado: 'acabou', qtd: 0, minimo: 1 },
    { nome: 'arroz 5kg', estado: 'acabando', qtd: 1, minimo: 2 },
    { nome: 'feijão', estado: 'tem', qtd: 3, minimo: 1 },
  ] };
  const precosEstoque = { painel: () => [{ nome: 'café', preco: 12.9 }, { nome: 'arroz 5kg', preco: 24.5 }], textoLista: () => 'lista sem preço' };
  const casa = criarCasaAssistente({ estado, extras, precosEstoque, agora: () => Date.now() });
  const r = await casa.responder('monta a lista e vê onde fica mais barato');
  assert.match(r, /café/, 'traz o que falta do estoque');
  assert.match(r, /arroz/);
  assert.match(r, /12,90/, 'traz preço junto, não só a lista de estoque');
  assert.match(r, /mais barato|em /, 'indica onde comprar');
  assert.doesNotMatch(r, /feijão/, 'o que não falta não entra');
  const soLista = await casa.responder('monta minha lista de compras');
  assert.ok(soLista !== r, 'a lista simples continua existindo como rota própria');
});

test('Casa R27: "e o segundo?" mantém a referência à última resposta e sem contexto pede esclarecimento', async () => {
  const { criarCasaAssistente } = require('./casa-assistente');
  const estado = {};
  const extras = { listaEstoque: () => [
    { nome: 'café', estado: 'acabou', qtd: 0, minimo: 1 },
    { nome: 'açúcar', estado: 'acabando', qtd: 1, minimo: 2 },
    { nome: 'arroz', estado: 'acabou', qtd: 0, minimo: 1 },
  ] };
  const casa = criarCasaAssistente({ estado, extras, agora: () => Date.now() });
  const antes = await casa.responder('e o segundo?');
  assert.match(antes, /não/i, 'sem contexto não adivinha: pede esclarecimento');
  await casa.responder('o que está faltando em casa');
  const r = await casa.responder('e o segundo?');
  assert.match(r, /açúcar/, 'a referência aponta o segundo item da lista anterior');
  const r2 = await casa.responder('e o primeiro?');
  assert.match(r2, /café/);
  const r3 = await casa.responder('esse café');
  assert.match(r3, /café/, 'referência por nome resolve contra o mesmo contexto');
});

test('Casa R27: ferramentas estruturadas seguem o contrato comum e paginam sem esconder itens', async () => {
  const { criarCasaAssistente } = require('./casa-assistente');
  const { validarEnvelope } = require('./casa-ferramentas');
  const estado = { extras: { estoque: { cafe: { qtd: 2 } }, gastos: [] } };
  const extras = { listaEstoque: () => [
    { nome: 'café', estado: 'tem', qtd: 2, minimo: 1 },
    { nome: 'arroz', estado: 'tem', qtd: 5, minimo: 1 },
    { nome: 'feijão', estado: 'acabando', qtd: 1, minimo: 2 },
  ] };
  const casa = criarCasaAssistente({ estado, extras, agora: () => 1770000000000 });
  const ferr = casa.ferramentas;
  for (const { nome } of ferr.catalogo()) {
    const env = await ferr.executar(nome, { porPagina: 2 });
    assert.ok(validarEnvelope(env).ok, nome + ' devolve o envelope do contrato');
    assert.equal(env.horario, 1770000000000, nome + ' traz o horário da leitura');
    assert.ok(Array.isArray(env.erros));
    assert.ok(env.paginacao && Number.isFinite(env.paginacao.total));
    assert.ok(['ok', 'vazio', 'parcial', 'erro'].includes(env.status), nome + ' tem status conhecido');
  }
  const est = await ferr.executar('estoque', { porPagina: 2 });
  assert.equal(est.paginacao.total, 3);
  assert.equal(est.dados.length, 2, 'pagina corta a exibição, nunca o dado');
  assert.equal(est.paginacao.temProxima, true);
  const p2 = await ferr.executar('estoque', { porPagina: 2, pagina: 2 });
  assert.equal(p2.dados.length, 1, 'a página seguinte entrega o resto');
  const desconhecida = await ferr.executar('naoexiste', {});
  assert.equal(desconhecida.status, 'erro', 'ferramenta desconhecida vira erro estruturado, nunca exceção solta');
});

test('Casa R27: acompanhamento único sem duplicar, com alteração, pausa e retomada', async () => {
  const { criarMonitoramentoPrecos } = require('./casa-monitoramento');
  const estado = {};
  const envios = [];
  const mercado = {
    itens: [],
    acompanhar(nome) { const i = { id: this.itens.length + 1, nome }; this.itens.push(i); return i; },
    pausarProduto: () => true, retomarProduto: () => true, definirAlvo: () => true,
    parar(id) { this.itens = this.itens.filter((x) => x.id !== id); return true; },
  };
  const mon = criarMonitoramentoPrecos({ estado, mercado, avisar: async (t) => envios.push(t), agora: () => 1000 });
  const a = mon.acompanhar({ produto: 'Café', condicao: 'abaixo de R$ 12,50', dono: 'dono' });
  const b = mon.acompanhar({ produto: 'cafe', condicao: 'abaixo de R$ 11', dono: 'dono' });
  assert.equal(a.novo, true);
  assert.equal(b.novo, false, 'mesmo produto + dono é o MESMO registro');
  assert.equal(b.alterado, true, 'condição nova vira alteração, não registro novo');
  assert.equal(mon.listar({ dono: 'dono' }).length, 1);
  assert.equal(mon.listar({ dono: 'dono' })[0].alvo, 11);
  assert.equal(mon.pausar(a.registro.id, 'dono').ok, true);
  assert.equal(mon.listar({ dono: 'dono' })[0].estado, 'pausado');
  assert.equal(mon.retomar(a.registro.id, 'dono').ok, true);
  assert.equal(mon.listar({ dono: 'dono' })[0].estado, 'ativo');
  const c = mon.acompanhar({ produto: 'arroz', dono: 'outra-pessoa' });
  assert.equal(mon.listar({ dono: 'dono' }).length, 1, 'o acompanhamento de outro dono não entra na lista');
  assert.equal(c.novo, true, 'dono diferente é registro próprio');
  assert.equal(mon.cancelar(a.registro.id, 'dono').ok, true);
  assert.equal(mon.listar({ dono: 'dono' }).length, 0);
  assert.equal(envios.length, 0, 'nenhuma mensagem real: nada sai do registro');
});

test('Casa R28: telas novas trazem fonte e horário e formulários salvam e aparecem na releitura', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-20T12:00:00-03:00') });
  const { criarPainelCasa } = require('./painel-casa');
  const itens = { cafe: { nome: 'café', qtd: 2, validade: null, estado: 'tem', minimo: 1 } };
  const estado = { extras: { estoque: itens, gastos: [] } };
  const extras = {
    listaEstoque: () => Object.values(itens).map((i) => ({ ...i })),
    definirValidade: (nome, val) => { const k = Object.keys(itens).find((x) => itens[x].nome === nome || x === nome); if (!k) return false; itens[k].validade = val || null; return true; },
    marcarRecorrente: () => true, vigiasPainel: () => [],
  };
  const casa = criarPainelCasa({ estado, salvarEstado() {}, extras });
  const a1 = casa.acao({ acao: 'orcamentoDefinir', mes: '2026-12', categoria: 'alimentacao', valor: 300 });
  assert.equal(a1.ok, true);
  const relido = casa.dados();
  assert.equal(relido.orcamento.linhas.find((l) => l.categoria === 'alimentacao').previsto, 300, 'a releitura mostra o orçamento salvo');
  assert.ok(relido.orcamento.fonte && relido.orcamento.atualizadoEm, 'orçamento com origem e horário visíveis');
  assert.ok(casa.acao({ acao: 'recorrenciaConfigurar', nome: 'café', qtd: 2, aCadaDias: 15, proximaEm: '2026-12-20' }).ok);
  assert.ok(casa.acao({ acao: 'recorrenciaConfigurar', nome: 'café', qtd: 2, aCadaDias: 15, proximaEm: '2026-12-20' }).ok, 'reconfigurar o mesmo produto não duplica');
  const rec = casa.dados().recorrencia;
  assert.equal(rec.configuradas.length, 1, 'uma recorrência só por produto');
  assert.equal(rec.configuradas[0].nome, 'café', 'o nome vem do estoque, não da chave interna');
  assert.equal(rec.configuradas[0].qtd, 2);
  casa.acao({ acao: 'recorrenciaPausar', nome: 'café', ativo: false });
  assert.equal(casa.dados().recorrencia.configuradas[0].ativo, false, 'a pausa aparece na releitura');
  casa.acao({ acao: 'estoqueValidade', nome: 'café', validade: '2027-03-31' });
  assert.equal(casa.dados().lotes.itens.find((i) => i.nome === 'café').validade, '2027-03-31', 'validade editada aparece após atualizar');
  const l1 = casa.acao({ acao: 'loteNovo', nome: 'café', qtd: 3, entrada: '2026-12-10', validade: '2027-06-30' });
  assert.equal(l1.ok, true);
  const lido = casa.dados().lotes.itens.find((i) => i.nome === 'café');
  assert.ok(lido.lotes.some((l) => l.validade === '2027-06-30'), 'o lote novo aparece na releitura');
  assert.ok(lido.lotes.every((l) => l.estado), 'cada lote traz o estado (vencido/perto/ok)');
  assert.ok(casa.dados().lidoEm, 'a visão da casa registra o horário da leitura');
});

test('Casa R28: lista grande mantém busca e paginação e não esconde itens', () => {
  const { criarPainelCasa } = require('./painel-casa');
  const fs2 = require('node:fs');
  const path2 = require('node:path');
  const itens = {};
  for (let n = 1; n <= 50; n++) itens['item' + n] = { nome: 'produto ' + n, qtd: n, estado: 'tem', minimo: 1 };
  const estado = { extras: { estoque: itens, gastos: [] } };
  const extras = { listaEstoque: () => Object.values(itens).map((i) => ({ ...i })), vigiasPainel: () => [] };
  const casa = criarPainelCasa({ estado, salvarEstado() {}, extras });
  assert.equal(casa.dados().estoque.length, 50, 'o servidor envia a lista inteira, sem truncar');
  assert.equal(casa.dados().lotes.itens.length, 50, 'os lotes também vêm completos');
  const app = fs2.readFileSync(path2.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  for (const tela of ['lotes', 'recorrencia', 'orcamento', 'economia']) {
    assert.ok(app.includes(tela + ':'), tela + ' registrado no mapa de seções');
  }
  assert.ok(/casa: \[[^\]]*'lotes'/.test(app) && /casa: \[[^\]]*'economia'/.test(app), 'as telas novas entram nos destinos da Casa');
  assert.ok(app.includes("filtravel('lotes'") && app.includes("filtravel('recorrencia'"), 'as telas novas usam o componente de busca/filtro/paginação');
  assert.ok(app.includes('-pagina') && /Página /.test(app), 'a paginação existe e mostra em que página está');
});

test('Casa R28: formulários confirmam por releitura e o DOM não usa innerHTML', () => {
  const fs2 = require('node:fs');
  const path2 = require('node:path');
  const app = fs2.readFileSync(path2.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.ok(app.includes('CONFERENCIAS'), 'existe veredito de releitura por ação');
  assert.ok(app.includes('Salvo e conferido na releitura'), 'o veredito aparece em texto');
  for (const acao of ['estoqueValidade', 'recorrenciaConfigurar', 'loteNovo', 'orcamentoDefinir']) {
    assert.ok(app.includes(acao + ':'), 'a ação ' + acao + ' é conferida na releitura');
  }
  assert.ok(app.includes('conferencia-releitura'));
  assert.ok(!/\.innerHTML\s*=/.test(app), 'nada entra por innerHTML');
  assert.ok(app.includes('formularioCasa') && app.includes('enviar'), 'os formulários da Casa passam pelo caminho com confirmação');
});

test('Casa R28: economia, preços, entregas e orçamento trazem origem e estado de atualização', () => {
  const { criarPainelCasa } = require('./painel-casa');
  const fs2 = require('node:fs');
  const path2 = require('node:path');
  const estado = { extras: { estoque: {}, gastos: [] }, compras: { economia: [], pedidos: [] } };
  const extras = { listaEstoque: () => [], vigiasPainel: () => [] };
  const casa = criarPainelCasa({ estado, salvarEstado() {}, extras });
  const d = casa.dados();
  assert.ok(d.lidoEm, 'a visão registra o horário da leitura');
  assert.ok(d.orcamento && d.orcamento.fonte && d.orcamento.atualizadoEm, 'orçamento com fonte e horário');
  assert.ok(d.recorrencia && d.recorrencia.fonte, 'recorrência com fonte');
  assert.ok(d.lotes && d.lotes.fonte, 'lotes com fonte');
  assert.ok(d.economia, 'economia segue visível');
  assert.ok(d.entregas, 'entregas presentes na visão');
  assert.ok(Array.isArray(d.monitoramento), 'monitoramento de preços presente');
  assert.ok(d.utilidades && d.tarefasCasa, 'utilidades e tarefas da casa seguem na visão');
  const app = fs2.readFileSync(path2.join(__dirname, 'painel-web', 'app.js'), 'utf8');
  assert.ok(app.includes('fonteLeitura'), 'as telas novas mostram fonte e horário da leitura');
  assert.ok(/[Dd]ados da casa lidos/.test(app), 'o cabeçalho da Casa mostra a origem dos dados');
});

test('Casa R29: falha em uma fonte não bloqueia as demais e a próxima execução retoma', async () => {
  const { criarAutomacaoCasa } = require('./automacao-casa');
  const estado = {};
  const A = criarAutomacaoCasa({ estado, salvarEstado() {}, agora: () => 1000000, log: () => {} });
  const falha = await A.executarRotina({ id: 'loja-a', fonte: 'loja-a', executar: () => { throw new Error('loja fora do ar'); }, timeoutMs: 500 });
  const ok = await A.executarRotina({ id: 'loja-b', fonte: 'loja-b', executar: async () => ({ lidos: 3 }), timeoutMs: 500 });
  assert.equal(falha.ok, false);
  assert.equal(ok.ok, true, 'a falha da loja-a não bloqueou a coleta da loja-b');
  const m = A.metricas();
  assert.equal(m.rotinas.find((r) => r.id === 'loja-b').execucoes, 1);
  assert.ok(m.rotinas.find((r) => r.id === 'loja-a').fila > 0, 'a loja-a entrou em backoff com retomada marcada');
  const cedo = await A.executarRotina({ id: 'loja-a', fonte: 'loja-a', executar: async () => ({ lidos: 1 }) });
  assert.equal(cedo.motivo, 'aguardando_backoff', 'o backoff segura a repetição imediata');
  const depois = criarAutomacaoCasa({ estado, salvarEstado() {}, agora: () => 1000000 + 600000, log: () => {} });
  const retomou = await depois.executarRotina({ id: 'loja-a', fonte: 'loja-a', executar: async () => ({ lidos: 1 }) });
  assert.equal(retomou.ok, true, 'a próxima execução retoma o trabalho da fonte que falhou');
  assert.equal(depois.metricas().agora['loja-a'].falhas, 1, 'o histórico de falhas continua visível');
});

test('Casa R29: reinício durante rotina não duplica evento, pedido nem estoque', async () => {
  const { criarAutomacaoCasa } = require('./automacao-casa');
  const { receberEntrega } = require('./estoque-ledger');
  const estado = {};
  const X = { estoque: { cafe: { qtd: 0 } }, estoqueEventos: [] };
  const A1 = criarAutomacaoCasa({ estado, salvarEstado() {}, agora: () => 1000 });
  const e1 = A1.evento({ tipo: 'pedido_alterado', chave: 'ML1', em: 1000 });
  const e2 = A1.evento({ tipo: 'pedido_alterado', chave: 'ML1', em: 1000 });
  assert.equal(e1.novo, true);
  assert.equal(e2.novo, false, 'mesmo dia e mesma chave: UM evento');
  const A2 = criarAutomacaoCasa({ estado, salvarEstado() {}, agora: () => 2000 });
  const e3 = A2.evento({ tipo: 'pedido_alterado', chave: 'ML1', em: 2000 });
  assert.equal(e3.novo, false, 'após reinício o mesmo evento não é recriado');
  assert.equal(estado.automacaoCasa.eventos.length, 1);
  const r1 = receberEntrega(X, { entrega: 'ent1', item: 'cafe', delta: 2 });
  const r2 = receberEntrega(X, { entrega: 'ent1', item: 'cafe', delta: 2 });
  assert.equal(r1.aplicar, true);
  assert.equal(r2.aplicar, false, 'recebimento idempotente: o estoque não muda duas vezes');
  assert.ok(A2.metricas().duplicadosEvitados >= 1, 'a duplicação evitada fica contada');
  A2.estadoDe('coleta').emAndamento = 1;
  assert.ok(A2.tarefasPresa(0).length === 1, 'a trava perdida vira tarefa presa visível');
  A2.liberarPresas();
  assert.equal(A2.tarefasPresa(0).length, 0, 'liberar a trava marca execução parcial e permite retomar');
  assert.equal(A2.estadoDe('coleta').parcial, true);
});

test('Casa R29: digest agrupa por assunto, respeita pausa e usa outbox simulado', async () => {
  const { criarAutomacaoCasa } = require('./automacao-casa');
  const estado = {};
  const envios = [];
  const A = criarAutomacaoCasa({ estado, salvarEstado() {}, agora: () => 5000, avisar: async (t) => { envios.push(t); return 'avisos'; } });
  A.evento({ tipo: 'ruptura_prevista', chave: 'cafe', assunto: 'estoque', prioridade: 'alta', em: 5000 });
  A.evento({ tipo: 'validade', chave: 'leite', assunto: 'estoque', em: 5000 });
  A.evento({ tipo: 'garantia', chave: 'tv', assunto: 'manutencao', prioridade: 'baixa', em: 5000 });
  A.evento({ tipo: 'oferta_abaixo', chave: 'arroz', assunto: 'precos', em: 5000 });
  A.pausarAssunto('precos');
  const d1 = await A.digest();
  assert.equal(d1.novos, 3, 'o assunto pausado fica de fora');
  assert.equal(envios.length, 1, 'um único envio no outbox simulado');
  assert.match(envios[0], /estoque: 2/);
  assert.doesNotMatch(envios[0], /arroz/);
  const d2 = await A.digest();
  assert.equal(d2.novos, 0, 'reexecutar não reenvia o que já foi entregue');
  A.pausarAssunto('precos', false);
  const d3 = await A.digest();
  assert.equal(d3.novos, 1);
  assert.equal(envios.length, 2);
  assert.match(envios[1], /precos/);
});

test('Casa R29: cache evita chamadas repetidas e as métricas mostram antes/depois', async () => {
  const { criarAutomacaoCasa } = require('./automacao-casa');
  const estado = {};
  const A = criarAutomacaoCasa({ estado, salvarEstado() {}, agora: () => 10000 });
  let chamadas = 0;
  const ler = async () => { chamadas++; return { ofertas: ['oferta-' + chamadas] }; };
  const a = await A.comCache('ofertas:fort', 60000, ler);
  const b = await A.comCache('ofertas:fort', 60000, ler);
  const c = await A.comCache('ofertas:fort', 60000, ler, { forcar: true });
  assert.equal(chamadas, 2, 'a segunda leitura vem do cache; só a forçada consulta de novo');
  assert.equal(b.cache, true);
  assert.equal(c.cache, false);
  assert.deepEqual(a.ofertas, ['oferta-1'], 'os dados do cache vêm completos');
  await A.executarRotina({ id: 'coleta', fonte: 'fort', executar: async () => ({ lidos: 2 }) });
  const antes = A.marcarAntes();
  assert.ok(antes.coleta, 'a linha de base fica guardada');
  await A.executarRotina({ id: 'coleta', fonte: 'fort', executar: async () => ({ lidos: 1 }) });
  const m = A.metricas();
  assert.equal(m.antes.coleta.execucoes, 1, 'comparação antes/depois disponível');
  assert.equal(m.agora.coleta.execucoes, 2, 'o depois mostra o avanço');
  assert.equal(m.rotinas.find((r) => r.id === 'coleta').taxaSucesso, 100);
});

test('Casa R31: eventos estruturados cobrem ruptura, validade, garantia e manutenção sem duplicar', () => {
  const { criarAutomacaoCasa, eventosDaCasa } = require('./automacao-casa');
  const AG = Date.parse('2026-12-15T12:00:00-03:00');
  const estado = {};
  const A = criarAutomacaoCasa({ estado, salvarEstado() {}, agora: () => AG });
  const equipamentos = {
    vencimentos: () => ({
      garantiasVencendo: [{ id: 1, nome: 'TV', garantiaAte: '2026-12-20', dias: 5 }],
      garantiasVencidas: [], preventivasVencidas: [{ id: 2, nome: 'Ar', tipo: 'limpeza', proximaEm: '2026-12-01' }],
      preventivasProximas: [],
    }),
  };
  const evs = eventosDaCasa({
    estoque: [{ nome: 'leite', validade: '2026-12-18' }, { nome: 'arroz', validade: '2027-06-01' }],
    previsao: [{ nome: 'café', estado: 'acabou' }, { nome: 'feijão', estado: 'tem', duracaoDias: 30 }],
    equipamentos, agora: () => AG,
  });
  assert.deepEqual(evs.map((e) => e.tipo).sort(), ['garantia', 'manutencao', 'ruptura_prevista', 'validade']);
  assert.equal(evs.find((e) => e.tipo === 'ruptura_prevista').prioridade, 'alta');
  assert.equal(evs.find((e) => e.tipo === 'validade').chave, 'leite:2026-12-18');
  assert.ok(evs.every((e) => e.assunto && e.prioridade && e.chave), 'todo evento tem assunto, prioridade e chave estável');
  for (const ev of evs) A.evento({ ...ev, em: AG });
  for (const ev of evs) A.evento({ ...ev, em: AG });
  assert.equal(estado.automacaoCasa.eventos.length, evs.length, 'reprocessar não duplica eventos');
});

test('Casa R31: resumo da casa mostra o que está pendente sem enviar mensagem', async () => {
  const { criarCasaAssistente } = require('./casa-assistente');
  const estado = {};
  const envios = [];
  const extras = { listaEstoque: () => [{ nome: 'café', estado: 'acabou', qtd: 0, minimo: 1 }], vigiasPainel: () => [] };
  const casa = criarCasaAssistente({ estado, extras, avisar: async (t) => { envios.push(t); }, agora: () => Date.now() });
  const r = await casa.responder('resumo da casa');
  assert.match(r, /Resumo da casa/);
  assert.match(r, /repor café/);
  assert.equal(envios.length, 0, 'o resumo é local: nenhuma mensagem sai');
  const outro = await casa.responder('o que aconteceu em casa');
  assert.match(outro, /Resumo da casa/);
});

test('Casa R31: automação ligada às rotinas do ponte.js sem quebrar o arquivo compartilhado', () => {
  const fs2 = require('node:fs');
  const path2 = require('node:path');
  const ponte = fs2.readFileSync(path2.join(__dirname, 'ponte.js'), 'utf8');
  assert.ok(ponte.includes('casa-eventos') && ponte.includes('casa-digest'), 'as rotinas da casa entram no agendador');
  assert.ok(ponte.includes('automacao-casa'), 'o modelo comum de automação é reutilizado');
  assert.ok(/disponivel: \(\) => waPronto && avisos && avisos\.pronto\(\) && avisos\.ligado\('mercado'\)/.test(ponte), 'o digest respeita o opt-in dos avisos');
  assert.ok(ponte.split('casaAssistente').length - 1 >= 2, 'a ligação é aditiva sobre a construção existente');
  const { eventosDaCasa } = require('./automacao-casa');
  assert.equal(typeof eventosDaCasa, 'function');
});

test('Casa R32: quantidade, base, frete e opção de loja única independente', () => {
  const C = require('./cesta-comparador');
  const o = { produto: 'Arroz', loja: 'A', qtdLiquida: 1, unidade: 'kg', preco: 500, frete: 0 };
  const r = C.otimizarCesta([{ nome: 'Arroz', qtd: 3, unidade: 'kg' }], [o,
    { ...o, loja: 'B', preco: 400, frete: 700 }, { ...o, unidade: 'l', preco: 1 }]);
  assert.equal(r.opcoes.menorCusto.total, 1500);
  assert.equal(r.escolhas[0].loja, 'A');
  assert.equal(C.otimizarCesta([{ nome: 'Arroz' }], [{ ...o, frete: null }]).opcoes.menorCusto.parcial, true);
});

test('Casa R33: chegada parcial abate somente quantidades com prazo válido', () => {
  const { prever } = require('./consumo-previsao');
  const aCaminhoPorNome = new Map([['arroz', { qtd: 5, de: [{ qtd: 2, prazo: '2026-12-18' }, { qtd: 3 }] }]]);
  const [p] = prever([{ nome: 'arroz', minimo: 5, qtd: 0 }], { agora: Date.parse('2026-12-16T15:00Z'), aCaminhoPorNome });
  assert.equal(p.comprar, 3);
  assert.equal(p.prazoIncerto, true);
});

test('Casa R34: comprovante em centavos, orçamento em reais e pendência sem valor', () => {
  const O = require('./orcamento'), extras = {};
  O.definir(extras, '2026-12', 'outros', 30.99);
  const registros = [{ id: 1, situacao: 'anotado', loja: 'amazon', comprovantes: { compra: { dia: '2026-12-04', centavos: 1990 } } },
    { id: 2, situacao: 'anotado', loja: 'amazon' }];
  const r = O.doPainel({ extras, compras: { pedidos: [{ registros }] } }, '2026-12');
  assert.equal(r.total.restante, 30.99, 'pedido sem etapa comprovada não vira pago');
  assert.equal(r.pedidosSemEtapa.length, 1);
  assert.equal(r.pedidosSemEtapa[0].valor, 19.9);
  assert.equal(r.semData, 1);
  assert.equal(r.parcial, true);
});

test('Casa R35: falha não confirma acompanhamento ou entrega', async () => {
  const m = require('./casa-monitoramento').criarMonitoramentoPrecos({ mercado: { acompanhar: () => null } });
  assert.equal(m.acompanhar({ produto: 'Café' }).ok, false);
  assert.equal(m.listar().length, 0);
  let via = false;
  const A = require('./automacao-casa').criarAutomacaoCasa({ avisar: async () => via });
  A.evento({ tipo: 'validade', chave: 'leite' });
  assert.equal((await A.digest()).falha, true);
  via = 'avisos';
  const r = await Promise.all([A.digest(), A.digest()]);
  assert.equal(r[0].novos + r[1].novos, 1);
  assert.match(r[0].texto, /leite/);
});

test('Casa R37: duas linhas da mesma loja usam o frete uma vez no balcão', async () => {
  const lista = ['Café', 'Arroz'].map((nome) => ({ nome, estado: 'acabou', preco: 10, frete: 5 }));
  const f = require('./fontes-balcao').criarFontes({ estado: {}, extras: () => ({ listaEstoque: () => lista }), precosEstoque: () => ({ painel: () => lista }) });
  assert.equal((await f.cesta()).totalMaisBarato, 25);
});

test('Casa R38: login exigido não é busca vazia nem leitura homologada', async () => {
  let resposta = [{ nome: 'Arroz', preco: 1000 }];
  const c = require('./conectores-lojas').criarConectores({ nav: { pesquisar: async () => resposta } });
  await c.pesquisar('arroz', ['amazon']);
  resposta = { loginNecessario: true, produtos: [] };
  const [r] = await c.pesquisar('arroz', ['amazon'], { forcar: true });
  assert.equal(r.situacao, 'falhou');
  assert.equal(c.situacao('amazon').homologado, false);
  assert.equal((await c.pesquisar('arroz', ['amazon']))[0].situacao, 'falhou');
});

test('Casa R40: aviso entregue ao transporte em espera não sai duas vezes', async () => {
  const estado = {};
  let n = 0;
  const a = require('./automacao-casa').criarAutomacaoCasa({ estado, avisar: async () => { n++; return 'em espera'; } });
  a.evento({ tipo: 'validade', chave: 'café' });
  await a.digest();
  await a.digest();
  assert.equal(n, 1);
  assert.equal(estado.automacaoCasa.eventos[0].entregue, false);
});

test('Casa R40: o balcão lê duas páginas da ferramenta de estoque', async () => {
  const paginas = [];
  const api = require('./casa-ferramentas').criarCasaFerramentas({
    extras: { listaEstoque: () => Array.from({ length: 101 }, (_, i) => ({ nome: 'arroz ' + i, estado: 'acabou' })) },
  });
  const fontes = require('./fontes-balcao').criarFontes({ estado: {}, ferramentasCasa: () => ({
    executar: (nome, op) => { paginas.push(op.pagina); return api.executar(nome, op); },
  }) });
  const r = await fontes.estoque();
  assert.deepEqual(paginas, [1, 2]);
  assert.match(JSON.stringify(r), /arroz 100/);
});

test('Casa: salvar, reler por mês e alterar só o lote escolhido', () => {
  const estado = { extras: { estoque: { cafe: { nome: 'café', qtd: 4 } }, gastos: [] } };
  let gravacoes = 0, salvo;
  const casa = require('./painel-casa').criarPainelCasa({
    estado, salvarEstado(imediato) { assert.equal(imediato, true); gravacoes++; salvo = JSON.parse(JSON.stringify(estado.extras)); },
    extras: { listaEstoque: () => Object.values(estado.extras.estoque), vigiasPainel: () => [] },
  });
  const agir = (acao, dados) => casa.acao({ acao, nome: 'café', ...dados }).ok;
  assert.ok(agir('orcamentoDefinir', { mes: '2030-02', categoria: 'pet', valor: 23.45 }));
  assert.equal(casa.dados().orcamento.previstosPorMes['2030-02'].pet, 23.45);
  assert.ok(agir('recorrenciaConfigurar', { qtd: 1, aCadaDias: 10 }));
  assert.ok(agir('recorrenciaPausar', { ativo: false }));
  assert.equal(salvo.estoque.cafe.recorrencia.ativo, false);
  const entrada = { qtd: 2, entrada: '2026-12-16', validade: '2027-04-01' };
  assert.ok(agir('loteNovo', entrada));
  const lote = salvo.estoque.cafe.lotes[0].id;
  assert.ok(agir('estoqueValidade', { lote, validade: '2027-05-01' }));
  assert.ok(agir('loteNovo', entrada));
  assert.notEqual(salvo.estoque.cafe.lotes[1].id, lote);
  for (const qtd of [0, '', -1, 3]) assert.equal(agir('loteBaixa', { lote, qtd, motivo: 'perda' }), false);
  assert.ok(agir('loteBaixa', { lote, qtd: 1, motivo: 'perda' }));
  assert.equal(gravacoes, 7);
  assert.deepEqual(salvo.estoque.cafe.lotes.map(l => [l.validade, l.qtd]), [['2027-05-01', 1], ['2027-04-01', 2]]);
});

test('Casa UX05/UX10: preço guarda link e alternativas por loja; marca errada não vira cotação válida', async () => {
  const { criarAppsCasa } = require('./apps-casa');
  const { criarPrecosEstoque } = require('./precos-estoque');
  const { criarLinksCompra } = require('./links-compra');
  const estado = { linksCompra: [] };
  const item = { nome: 'Café 500g', estado: 'acabou' };
  const lojas = (loja) => (loja === 'shopee'
    ? { loja, produtos: [{ loja, produto: 'Café 500g', preco: 19.9, frete: 0 }] }
    : loja === 'amazon' ? { loja, produtos: [{ loja, produto: 'Café 500g', preco: 21, frete: null }] } : { loja, produtos: [] });
  let casa = null;
  const pe = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [item], buscarNosApps: (i) => casa.buscarItem(i, { registrar: false }) });
  casa = criarAppsCasa({ estado, precos: () => pe, links: criarLinksCompra({ estado, salvarEstado() {} }), listar: () => [item], apps: { buscarNaLoja: async (loja) => lojas(loja) } });
  await pe.atualizarAgora();
  const [r] = pe.painel();
  assert.equal(r.loja, 'shopee');
  assert.match(r.link, /^https:\/\/shopee\.com\.br\/search\?keyword=/);
  assert.equal(r.linkTipo, 'busca');
  assert.equal(r.frete, 0, 'frete grátis é 0, não desconhecido');
  assert.equal(r.alternativas.length, 2, 'guarda o preço lido por loja');
  assert.ok(r.alternativas.some((a) => a.loja === 'amazon' && a.frete === null));
  assert.equal(r.legado, false);
  // marca exigida: anúncio de outra marca é sem resultado adequado
  const r2 = await casa.buscarItem({ nome: 'Ketchup 1kg', marca: 'Heinz' });
  assert.equal(r2.melhor, null);
  assert.equal(r2.semOfertaAdequada, true);
  // histórico antigo sem loja fica marcado como legado, não como leitura nova confiável
  const pe2 = criarPrecosEstoque({ estado: { precosEstoque: { itens: { 'ketchup 1kg': { nome: 'Ketchup 1kg',
    atual: { preco: 12.5, titulo: 'Ketchup 1kg', url: 'https://www.amazon.com.br/dp/B0X', em: Date.now() }, hist: [] } } } },
    salvarEstado() {}, listar: () => [{ nome: 'Ketchup 1kg', estado: 'tem' }], buscar: async () => null });
  const [antigo] = pe2.painel();
  assert.equal(antigo.legado, true);
  assert.match(antigo.link, /amazon\.com\.br\/dp\/B0X/);
});

test('Casa UX11: busca nos apps devolve saída estruturada por produto e loja, com link', async () => {
  const { criarAppsCasa } = require('./apps-casa');
  const { criarLinksCompra } = require('./links-compra');
  const estado = { linksCompra: [] };
  const casa = criarAppsCasa({ estado, links: criarLinksCompra({ estado, salvarEstado() {} }), apps: {
    buscarNaLoja: async (loja) => (loja === 'amazon'
      ? { loja, produtos: [{ loja, produto: 'Café Pilão 500g', preco: 19.9, frete: 0 }] } : { loja, produtos: [] }),
  } });
  const r = await casa.procurar(['Café Pilão 500g'], { estruturado: true });
  assert.match(r.texto, /link da busca na loja/);
  assert.equal(r.itens.length, 1);
  assert.equal(r.itens[0].porLoja[0].loja, 'amazon');
  assert.match(r.itens[0].porLoja[0].link, /amazon\.com\.br\/s\?k=/);
  assert.equal(r.itens[0].porLoja[0].linkTipo, 'busca');
  assert.equal(r.salvos, 1);
});
