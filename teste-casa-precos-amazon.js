'use strict';
// Relatório da aba Casa (16/12): preços da Amazon 100x maiores (centavos de 15/12 gravados como
// reais), produto de outro tipo no lugar do item e aviso de queda "era R$ 2257,00".
const test = require('node:test');
const assert = require('node:assert/strict');
const { migrarCentavos1512 } = require('./precos-estoque');
const { outroTipo } = require('./tipo-produto');

test('Casa: preços gravados em centavos em 15/12 voltam a reais; o resto não muda', () => {
  const em = Date.parse('2026-12-15T23:14:56Z'), depois = Date.parse('2026-12-16T00:24:59Z');
  const P = { itens: {
    cafe: { nome: 'Café', atual: { preco: 2257, frete: 0, titulo: 'CAFÉ MELITTA 500g', em }, hist: [{ dia: '2026-12-15', em, preco: 2257, frete: 0, titulo: 'CAFÉ MELITTA 500g' }] },
    soluvel: { nome: 'Café solúvel em refil', atual: { preco: 789, frete: 237, titulo: 'Iguaçu Café Solúvel 40g', em }, hist: [{ em, preco: 789, frete: 237, titulo: 'Iguaçu' }] },
    lenco: { nome: 'Lenços umedecidos', atual: { preco: 12, frete: 0, titulo: 'Toalhinhas Umedecidas', em: depois }, hist: [{ em: depois, preco: 12, titulo: 'Toalhinhas' }] },
    ovo: { nome: 'Ovo', atual: { preco: 19, titulo: 'Suporte para Ovos de 4 Níveis para Geladeira', em: depois }, hist: [{ em: depois, preco: 19, titulo: 'Suporte para Ovos de 4 Níveis' }] },
  } };
  assert.equal(migrarCentavos1512(P), true);
  assert.equal(P.itens.cafe.atual.preco, 22.57); assert.equal(P.itens.cafe.hist[0].preco, 22.57);
  assert.equal(P.itens.soluvel.atual.preco, 7.89); assert.equal(P.itens.soluvel.atual.frete, 2.37);
  assert.equal(P.itens.lenco.atual.preco, 12, 'fora da janela não muda');
  assert.equal(P.itens.ovo.atual, undefined, 'suporte de ovos não é ovo: some e volta a ser pesquisado');
  assert.equal(P.itens.ovo.hist.length, 0); assert.equal(P.itens.ovo.proxima, 0);
  assert.equal(migrarCentavos1512(P), false, 'roda uma vez só');
  assert.equal(P.itens.cafe.atual.preco, 22.57);
});

test('Casa: anúncio de outro tipo de produto não vale para o item', () => {
  for (const [item, titulo] of [['ovo', 'Suporte para Ovos de 4 Níveis para Geladeira'], ['peito de frango', 'JUST Petisco Saudável - Peito de Frango'],
    ['sabao lava loucas', 'Sabão Para Lava-Louças em Pó 1kg'], ['suco em po', 'Suco Detox Blessy Limão em Pó'], ['leite liquido 4l', 'Leite em Pó Integral 400g']]) assert.ok(outroTipo(item, titulo), item);
  for (const [item, titulo] of [['cafe', 'CAFÉ MELITTA 500g'], ['racao gatos castrados', 'Ração Special Cat Castrados 10kg'], ['sabao lava loucas', 'Detergente lava louças Ypê 500ml'],
    ['ketchup 1kg', 'Heinz Ketchup 1,033kg'], ['papel higienico 4 rolos', 'Papel Higiênico 4 rolos']]) assert.equal(outroTipo(item, titulo), null, item);
});

test('Casa: queda de mais de 95% é dado errado — corrige a referência sem avisar', async () => {
  const { criarProatividade } = require('./proatividade');
  const estado = {}, enviados = [];
  const prog = criarProatividade({ estado, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, avisar: async (t) => { enviados.push(t); return 'avisos'; }, perguntar: async () => true });
  let valor = 2257;
  prog.registrarVerificador({ nome: 'precos', palavras: ['preco'], verificar: async () => ({ ok: true, valor, loja: 'Amazon' }) });
  prog.assunto({ id: 'cafe1', assunto: 'o preço do café', condicao: { tipo: 'queda' } });
  await prog.tique();
  enviados.length = 0; // a 1ª leitura só fixa a referência (já gravada errada, como em 15/12)
  valor = 16.99; estado.proatividade.assuntos[0].proximaEm = 0; await prog.tique();
  assert.ok(enviados.every((t) => !/era R\$\s?2257/.test(t)), 'não avisa "era R$ 2257,00": ' + enviados.join(' | '));
  enviados.length = 0;
  assert.equal(estado.proatividade.assuntos[0].referencia, 16.99);
  valor = 15.49; estado.proatividade.assuntos[0].proximaEm = 0; await prog.tique();
  assert.ok(enviados.some((t) => /15,49.*era R\$\s?16,99/.test(t)), enviados.join(' | '));
});

test('Casa/Assistente: janela e limite de alertas do painel valem para a proatividade; uso do dia soma todas as conversas', async () => {
  const { criarProatividade } = require('./proatividade');
  const estado = { assistenteCfg: { janelaProativa: '0-0', maxProativosDia: 1 } }; // painel: "a qualquer hora" (a===b) e 1 por dia
  const env = [];
  const prog = criarProatividade({ estado, salvarEstado() {}, cfg: { janelaProativa: '3-4' }, avisar: async (t) => { env.push(t); return 'avisos'; }, perguntar: async () => true });
  await prog.alertar({ categoria: 'x', texto: 'primeiro' });
  await prog.alertar({ categoria: 'x', texto: 'segundo' });
  assert.deepEqual(env.map((t) => /primeiro|segundo/.exec(t)[0]), ['primeiro'], 'janela do painel liberou e o teto 1/dia do painel valeu');
  const { criarOrcamentoIa } = require('./ia-orcamento');
  const o = criarOrcamentoIa({ estado: {} });
  o.registrar('avisos:5511'); o.registrar('avisos:5511'); o.registrar('meu:grupo');
  assert.equal(o.totalDoDia(), 3);
});
