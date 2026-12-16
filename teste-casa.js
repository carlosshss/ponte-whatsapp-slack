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
    cafe: { nome: 'cafe', atual: { preco: 12.5, em: Date.now() }, hist: [] },
    arroz: { nome: 'arroz', atual: { preco: 24.9, em: Date.now() }, hist: [] },
  } } };
  const P = criarPrecosEstoque({ estado, salvarEstado() {}, listar: () => [
    { nome: 'cafe', estado: 'acabou', qtd: 0, minimo: 3 },
    { nome: 'arroz', estado: 'acabando', qtd: 1, minimo: 2 },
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
