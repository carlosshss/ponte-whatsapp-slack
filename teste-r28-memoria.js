'use strict';
// R28 — memória conversacional: "por que essa?" explica o item destacado, "a segunda" aponta a
// segunda opção REAL da resposta entregue (mesmo depois de reinício), resposta não entregue não vira
// "o que eu disse", e outra conversa não enxerga a lista. IA falsa: só sabe o que o agente põe no prompt.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const C = require('./conversa-avisos');

function montar(pasta) {
  const { criarAgente } = require('./agente');
  const { criarArmazenamento } = require('./contexto-direto-disco');
  return criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado: {}, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    armazenamentoConversa: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }),
    fontes: () => ({
      pendencias: async () => [{ faixa: 'emergencia', itens: [{ titulo: 'Fatura Nubank vence amanhã', porque: 'juros e multa' }] }, { faixa: 'semana', itens: [{ titulo: 'Conta de luz', porque: 'vence dia 20' }, { titulo: 'Ração dos gatos', porque: 'acabando' }] }],
    }),
  });
}

const LISTA = 'A mais urgente é a *Fatura Nubank* (vence amanhã).\n\n1. Fatura Nubank — R$ 800, vence 17/12\n2. Conta de luz — R$ 300, vence 20/12\n3. Ração dos gatos — acabando';
function iaFalsa(prompts) {
  return async ({ entrada }) => {
    const e = String(entrada); prompts.push(e);
    if (/PERGUNTA ATUAL DO DONO/.test(e)) {
      const ref = (e.match(/REFERÊNCIA RESOLVIDA: .*?: ([^\n]+)/) || [])[1];
      return ref ? 'Sobre ' + ref.split(' — ')[0] + ': explico com os dados acima.' : 'Não sei a qual item você se refere.';
    }
    if (/FONTE PENDENCIAS/.test(e)) return LISTA;
    if (/Pedido do dono:/.test(e)) return JSON.stringify([{ acao: 'responder', texto: 'ok' }]);
    return 'ok';
  };
}

test('R28: "Qual a mais urgente?" → "Por que essa?" → (reinício) → "e a segunda?" apontam os itens reais', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r28-'));
  const { definirRemoto } = require('./rascunho');
  const prompts = [], ditas = [];
  definirRemoto(iaFalsa(prompts));
  const diz = async (x) => { ditas.push(String(x)); return true; };
  try {
    const a1 = montar(pasta);
    await a1.pedidoLivre('Qual é a mais urgente?', diz);
    assert.match(ditas.at(-1), /Fatura Nubank/);
    await a1.pedidoLivre('Por que essa?', diz);
    assert.match(prompts.at(-1), /REFERÊNCIA RESOLVIDA: .*destacou.*: Fatura Nubank/);
    assert.match(ditas.at(-1), /^Sobre Fatura Nubank/);
    // reinício: nova instância, mesma pasta
    const a2 = montar(pasta);
    await a2.pedidoLivre('e a segunda?', diz);
    assert.match(prompts.at(-1), /item 2 da sua última lista: Conta de luz — R\$ 300/);
    assert.match(ditas.at(-1), /^Sobre Conta de luz/);
    // outro contato/conversa não enxerga a lista
    await a2.pedidoLivre('e a segunda?', diz, 'avisos:outro');
    assert.doesNotMatch(prompts.at(-1) || '', /Conta de luz/);
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R28: resposta não entregue fica à parte e não vira "o que eu disse"', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-r28b-'));
  const { definirRemoto } = require('./rascunho');
  const prompts = [];
  definirRemoto(iaFalsa(prompts));
  try {
    const a = montar(pasta);
    await a.pedidoLivre('Qual é a mais urgente?', async () => false); // transporte não confirmou
    await a.pedidoLivre('por que essa?', async () => true);
    const ult = prompts.at(-1) || '';
    assert.doesNotMatch(ult, /RESPOSTA DADA/, 'nada foi entregue: não há análise vigente');
    const { criarArmazenamento } = require('./contexto-direto-disco');
    const conv = C.criarConversaAvisos({ armazenamento: criarArmazenamento({ pasta, senha: undefined, nome: 'conversa.enc' }) }).para('avisos');
    assert.match(conv.continuidade(), /NÃO CHEGARAM AO DONO[\s\S]*Fatura Nubank/);
  } finally { definirRemoto(null); fs.rmSync(pasta, { recursive: true, force: true }); }
});

test('R28: lista longa inteira na memória; referência por número e limite dito', () => {
  const itens = Array.from({ length: 14 }, (_, i) => `${i + 1}. Item número ${i + 1} com uma descrição comprida para ocupar espaço na resposta do balcão ${'x'.repeat(120)}`);
  const conv = C.criarConversaAvisos().para('avisos');
  conv.registrar('dono', 'lista tudo');
  conv.registrar('ponte', 'Aqui está:\n' + itens.join('\n'));
  conv.guardarAnalise('dados', 'Aqui está:\n' + itens.join('\n'), [], { tipo: 'consultar', fontes: ['pendencias'] });
  assert.match(conv.referencia('e o item 13?').texto, /^Item número 13/, 'o item 13 de uma resposta de 2.500+ caracteres não se perde');
  assert.match(conv.referencia('a última').texto, /^Item número 14/);
  assert.equal(conv.referencia('o 20').texto, null);
  assert.match(conv.referencia('o 20').motivo, /só 14/);
  // seguimento com destaque novo muda "essa", mas mantém a lista
  conv.complementarAnalise('qual a mais cara?', 'A mais cara é a *Item número 7*.');
  assert.equal(conv.referencia('por que essa?').texto, 'Item número 7');
  assert.match(conv.referencia('e a segunda?').texto, /^Item número 2/);
});

test('R28: além de vinte itens e numeração reiniciada em outra seção', () => {
  const c = C.criarConversaAvisos().para('avisos');
  const lista = Array.from({ length: 25 }, (_, i) => (i + 1) + '. Compra ' + (i + 1)).join('\n');
  c.guardarAnalise('dados', lista);
  assert.equal(c.referencia('item 25').texto, 'Compra 25');
  c.guardarAnalise('dados', '*Compras*\n' + lista + '\n*Contas*\n1. Luz\n2. Água');
  assert.equal(c.referencia('a segunda').texto, null);
  assert.equal(c.referencia('a segunda das contas').texto, 'Água');
});
