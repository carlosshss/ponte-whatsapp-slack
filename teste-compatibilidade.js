'use strict';
// Casa/f01 etapa 4 (UX53) — contrato único de compatibilidade: um item e um anúncio têm UM estado, e todos os
// consumidores (apps-casa, ofertas, precos-estoque, painel) concordam com ele. Dados fictícios.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const A = require('./apps-casa');
const E = require('./embalagem-item');
const C = require('./compatibilidade');
const { classificarOferta, ofertasParaCasa } = require('./ofertas');
const { classificarCotacao, criarPrecosEstoque } = require('./precos-estoque');
const { chaveProduto } = require('./util');

const estadoDe = (item, titulo, emb) => C.compatibilidade(item, titulo, { embalagem: emb }).estado;

test('contrato: cada estado de compatibilidade', () => {
  assert.equal(estadoDe({ nome: 'Arroz 1kg' }, 'Arroz Tio Fulano 1kg'), 'exato');
  assert.equal(estadoDe({ nome: 'Ketchup 1kg' }, 'Ketchup 1,033kg'), 'mesma_base', 'serve (15%), mas não é a mesma embalagem');
  assert.equal(estadoDe({ nome: 'Ketchup 1kg' }, 'Ketchup 500g'), 'mesma_base', 'mesma base, pacote distinto: compara por kg');
  assert.equal(estadoDe({ nome: 'Arroz' }, 'Arroz Parboilizado 1kg'), 'confirmar_medida', 'variante indefinida: conferir');
  assert.equal(estadoDe({ nome: 'Toalha umedecida' }, 'Toalha Umedecida 80 un', { estado: 'a_confirmar' }), 'confirmar_medida');
  assert.equal(estadoDe({ nome: 'Toalha umedecida' }, 'Toalha Umedecida 80 un', { estado: 'preenchida', qtd: 80, un: 'un', fonte: 'nota' }), 'exato');
  assert.equal(estadoDe({ nome: 'Toalha umedecida' }, 'Toalha Umedecida Kit 24', { estado: 'preenchida', qtd: 80, un: 'un', fonte: 'nota' }), 'kit');
  assert.equal(estadoDe({ nome: 'Café' }, 'Tablete Café 5G Cacau Show'), 'incompativel');
  assert.equal(estadoDe({ nome: 'Ketchup 1kg', marca: 'Heinz' }, 'Ketchup Cepera 1kg'), 'incompativel');
  assert.equal(estadoDe({ nome: 'Papel higiênico 4 rolos' }, 'Papel Higiênico 96 rolos'), 'incompativel');
  assert.equal(estadoDe({ nome: 'Ketchup 1kg', conflitos: [{ campo: 'marca', estoque: 'A', vigia: 'B' }] }, 'Ketchup 1kg'), 'incompativel');
  // unidade genérica não é massa nem volume: "1 un" não confirma um item de 1 kg
  assert.notEqual(estadoDe({ nome: 'Arroz 1kg' }, 'Arroz 1 un'), 'exato');
});

test('contrato: estados de leitura (anterior, legado, sem resultado, falha) em cima do contrato', () => {
  const agora = Date.parse('2026-12-21T12:00:00Z');
  const item = { nome: 'Arroz 1kg' };
  const leitura = (extra = {}, raiz = {}) => ({ nome: 'Arroz 1kg', atual: { titulo: 'Arroz Tio Fulano 1kg', preco: 6, loja: 'amazon', em: agora, ...extra }, hist: [], ...raiz });
  const st = (r) => classificarCotacao(item, r, agora);
  assert.equal(st(leitura()).estado, 'compativel');
  assert.equal(st(leitura()).contrato, 'exato');
  assert.equal(st(leitura({ em: agora - 3 * 86400000 })).estado, 'anterior');
  assert.equal(st(leitura({ loja: undefined, url: 'https://loja.example/x' })).estado, 'legado');
  assert.equal(classificarCotacao({ nome: 'Toalha umedecida' }, leitura({ titulo: 'Toalha umedecida kit 24', kit: true }, { nome: 'Toalha umedecida' }), agora).estado, 'kit');
  assert.equal(st({ nome: 'Arroz 1kg', semOferta: true, motivoSemOferta: 'sem_resultado_adequado', hist: [] }).estado, 'sem_resultado');
  assert.equal(st({ nome: 'Arroz 1kg', erro: 'app fora do ar', hist: [] }).estado, 'falha');
  assert.equal(st(leitura({ titulo: 'Macarrão com ovos 500g' })).estado, 'incompativel');
});

// Mesmo item × mesmo anúncio → mesmo estado em apps-casa, ofertas, precos-estoque e painel.
const MATRIZ = [
  [{ nome: 'Ovos 12 un' }, 'Dúzia de ovos', null],
  [{ nome: 'Ovos 12 un' }, 'Bandeja de ovos 12 un', null],
  [{ nome: 'Ração 10 kg' }, 'Ração Gato Teste 10kg', null],
  [{ nome: 'Ração 10 kg' }, 'Ração Gato Teste 1kg', null],
  [{ nome: 'Arroz 1kg' }, 'Arroz Tio Fulano 1kg', null],
  [{ nome: 'Ketchup 1kg' }, 'Ketchup 1,033kg', null],
  [{ nome: 'Ketchup 1kg' }, 'Ketchup 500g', null],
  [{ nome: 'Arroz' }, 'Arroz Parboilizado 1kg', null],
  [{ nome: 'Arroz' }, 'Arroz Tio Fulano 1kg', null],
  [{ nome: 'Toalha umedecida' }, 'Toalha Umedecida 80 un', null],
  [{ nome: 'Toalha umedecida' }, 'Toalha Umedecida 80 un', { qtd: 80, un: 'un' }],
  [{ nome: 'Toalha umedecida' }, 'Toalha Umedecida 400 un', { qtd: 80, un: 'un' }],
  [{ nome: 'Toalha umedecida' }, 'Toalha Umedecida Kit 24', { qtd: 80, un: 'un' }],
  [{ nome: 'Café' }, 'Tablete Café 5G Cacau Show', null],
  [{ nome: 'Café' }, 'Café Torrado e Moído Pilão 500g', null],
  [{ nome: 'Ovo' }, 'Macarrão com ovos 500g', null],
  [{ nome: 'Papel higiênico 4 rolos' }, 'Papel Higiênico 96 rolos', null],
  [{ nome: 'Papel higiênico 4 rolos' }, 'Papel Higiênico 4 rolos Folha Dupla', null],
  [{ nome: 'Ketchup 1kg', marca: 'Heinz' }, 'Ketchup Cepera 1kg', null],
  [{ nome: 'Frango' }, 'Filé de peito de frango 1kg', null],
  [{ nome: 'Sacos de lixo 100 L' }, 'Saco de Lixo 100 Litros Pacote com 25 Unidades', null],
  [{ nome: 'Leite líquido 1L' }, 'Leite em pó integral 400g', null],
];

test('contrato: os consumidores concordam entre si numa matriz de casos', () => {
  const agora = Date.parse('2026-12-21T12:00:00Z');
  const resumo = [];
  for (const [item, titulo, resposta] of MATRIZ) {
    const estado = { precosEstoque: { migracaoCentavos1512: true, itens: {} }, embalagensItens: { respostas: resposta ? { [chaveProduto(item.nome)]: { ...resposta, em: 1 } } : {}, perguntas: {} } };
    const emb = E.embalagemParaItem(item, estado);
    const c = C.compatibilidade(item, titulo, { embalagem: emb });
    const rotulo = `${item.nome} × ${titulo} [${resposta ? 'embalagem ' + resposta.qtd : 'sem embalagem'}]`;
    // ofertas
    const o = classificarOferta(titulo, item, { embalagem: emb });
    assert.equal(o.estado, c.estado, 'ofertas: ' + rotulo);
    assert.equal(o.grau, C.grauDeOferta(c), 'grau: ' + rotulo);
    // apps-casa: serve (motivo null) e melhor preço
    assert.equal(A.motivoIncompativel(item, titulo, { embalagem: emb }) === null, !c.reprovado, 'apps-casa motivo: ' + rotulo);
    const melhor = A.melhorPara(item.nome, [{ loja: 'amazon', produto: titulo, preco: 10 }], { item, marca: item.marca || '', embalagem: emb });
    assert.equal(!!melhor, !c.reprovado, 'apps-casa melhor: ' + rotulo);
    // precos-estoque: classificarCotacao e o payload do painel
    const reg = { nome: item.nome, atual: { titulo, preco: 10, loja: 'amazon', em: agora }, hist: [] };
    const st = classificarCotacao(item, reg, agora, { embalagem: emb });
    assert.equal(st.contrato, c.estado, 'cotação: ' + rotulo);
    assert.equal(st.estado === 'incompativel', !!c.reprovado, 'cotação incompatível: ' + rotulo);
    estado.precosEstoque.itens[chaveProduto(item.nome)] = reg;
    const P = criarPrecosEstoque({ estado, listar: () => [{ ...item, estado: 'acabou' }], agora: () => agora, buscar: async () => null });
    const card = P.painel().find((x) => x.nome === item.nome);
    assert.equal(card.contrato, c.estado, 'painel: ' + rotulo);
    assert.equal(card.estadoCotacao === 'incompativel', !!c.reprovado, 'painel incompatível: ' + rotulo);
    // ofertas locais do painel: o item só aparece como exato/alternativa conforme o contrato
    const { ofertas } = ofertasParaCasa({ ofertasMercado: { hist: [{ produto: titulo, loja: 'Fort Atacadista', preco: 10, quando: agora }] }, ...estado }, [{ ...item, estado: 'acabou' }], agora);
    const det = ofertas[0] ? ofertas[0].itensDetalhe.find((x) => x.nome === item.nome) : null;
    assert.equal(det ? det.estado : 'incompativel', c.estado, 'ofertas locais: ' + rotulo);
    resumo.push(c.estado);
  }
  // a matriz exercita todos os estados do contrato
  for (const e of C.ESTADOS) assert.ok(resumo.includes(e), 'a matriz precisa cobrir ' + e);
});

test('contrato: o painel decide pelo estado do servidor e não recalcula tamanho nem identidade', () => {
  const app = require('./painel-web-fonte').lerAppWeb();
  const codigo = app.slice(app.indexOf('function baseDaMedida'), app.indexOf('function ofertasDaCasa'));
  const ctx = {};
  vm.runInNewContext(codigo + '; this.comparar = comparacaoOnlineDaOferta;', ctx);
  const local = { produto: 'Ketchup Heinz 1kg', unitario: 15, un: 'kg', medida: { base: 'g', qtd: 1000 }, itensDetalhe: [{ nome: 'Ketchup 1kg', estado: 'exato', grau: 'mesma_embalagem' }] };
  const online = { nome: 'Ketchup 1kg', titulo: 'Qualquer texto diferente', preco: 17, estadoCotacao: 'compativel', precoUsavel: true, contrato: 'exato', unitario: { valor: 17, rotulo: 'kg' }, medida: { base: 'g', qtd: 300 } };
  assert.equal(ctx.comparar(local, online).tipo, 'mesma_embalagem', 'título e medida do cliente não pesam: vale o estado do servidor');
  assert.equal(ctx.comparar(local, { ...online, contrato: 'mesma_base' }).tipo, 'mesma_base_embalagem_diferente');
  assert.equal(ctx.comparar(local, { ...online, contrato: 'confirmar_medida' }).tipo, 'conferir');
  assert.equal(ctx.comparar(local, { ...online, contrato: 'incompativel' }).tipo, 'conferir');
  assert.equal(ctx.comparar({ ...local, itensDetalhe: [{ nome: 'Ketchup 1kg', estado: 'confirmar_medida' }] }, online).tipo, 'conferir');
});

test('contrato: um critério só de tamanho (compras-comparacao, melhor preço e lista concordam)', () => {
  const { compativel } = require('./compras-comparacao');
  assert.equal(C.tamanhoDentro(1150, 1000), true);
  assert.equal(C.tamanhoDentro(1160, 1000), false);
  assert.equal(compativel({ base: 'kg', quantidade: 1 }, { base: 'kg', quantidade: 1.1 }).compativel, true);
  assert.equal(compativel({ base: 'kg', quantidade: 1 }, { base: 'kg', quantidade: 1.5 }).compativel, false, 'o antigo "metade a dobro" aceitaria 1,5');
  // "un" genérico nunca vira massa nem volume
  assert.equal(C.medidaDoItemCadastro({ nome: 'Arroz', qtdPacote: 1, unPacote: 'un' }).base, null);
  // tipo-produto não decide mais tamanho: 96 rolos é identidade igual, e quem recusa é o contrato
  assert.equal(require('./tipo-produto').outroTipo('Papel higiênico 4 rolos', 'Papel Higiênico 96 rolos'), null);
  assert.equal(A.casaProduto('Papel higiênico 4 rolos', 'Papel Higiênico 96 rolos'), false);
});

test('L07: lista, cobertura e planejamento respeitam o contrato de cada anúncio', t => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  for (const [item, titulo, resposta] of MATRIZ) {
    const k = chaveProduto(item.nome);
    const estado = { precosEstoque: { migracaoCentavos1512: true, itens: {
      [k]: { nome: item.nome, atual: { titulo, preco: 10, loja: 'amazon', em: now }, hist: [] },
    } }, embalagensItens: { respostas: resposta ? { [k]: { ...resposta, em: now } } : {}, perguntas: {} } };
    const estoque = [{ ...item, estado: 'acabou', recorrente: true, quantidade: 0, minimo: 1 }];
    const P = criarPrecosEstoque({ estado, listar: () => estoque, agora: () => now });
    const [card] = P.painel(), [plano] = P.planoMensal().itens;
    const exato = card.estadoCotacao === 'compativel';
    const mensagem = { incompativel: /incompatível/, kit: /kit, confira/, a_confirmar: /tamanho do pacote a confirmar/, compativel: /10,00/ };
    assert.match(P.textoLista(), mensagem[card.estadoCotacao], titulo);
    assert.equal(plano.preco, exato ? 10 : null, titulo);
    assert.equal(!!plano.calculo, exato && !plano.quantidadeAConfirmar, titulo);
    const { precos } = require('./contagem-casa').contagemCasa({ estoque, precosDaLista: [card], agora: now });
    assert.equal(precos.confirmados, Number(exato), titulo);
  }
});
test.todo('L07: uma dúzia equivale a doze ovos', () => {
  assert.equal(estadoDe({ nome: 'Ovos 12 un' }, 'Dúzia de ovos'), 'exato');
});
