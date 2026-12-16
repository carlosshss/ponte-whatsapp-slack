'use strict';
// R20 — acompanhamentos ponta a ponta: pedido em linguagem natural pelo agente de produção →
// proatividade.js (motor real) → acompanhamento-verificadores.js (os MESMOS verificadores do ponte.js)
// com fontes controladas no formato real (painel de preços, Gmail com id, estoque, contas.js).
const test = require('node:test');
const assert = require('node:assert/strict');

function montar({ estoque, precos, emails = null, estado = {} }) {
  const { criarProatividade } = require('./proatividade');
  const { registrarVerificadores } = require('./acompanhamento-verificadores');
  const avisos = [];
  const prog = criarProatividade({ estado, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, avisar: async (t) => { avisos.push(String(t)); return 'avisos'; }, perguntar: async () => true });
  const google = emails ? { configurado: () => true, emails: async () => emails.lista } : null;
  registrarVerificadores({ proatividade: prog, estado, google: () => google, precosEstoque: () => ({ painel: () => precos.map((p) => ({ ...p })) }), extras: () => ({ listaEstoque: () => estoque }), contas: () => null });
  const { criarAgente } = require('./agente');
  const agente = criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    proatividade: () => prog, listaEstoque: () => estoque,
  });
  const ditas = [];
  const pedir = async (t) => { await agente.pedidoLivre(t, async (x) => { ditas.push(String(x)); return true; }); return ditas.at(-1); };
  return { prog, avisos, pedir, estado };
}

test('R20 acompanhamentos: café do estoque — confirma com o preço real, não duplica, só avisa queda relevante', async () => {
  const estoque = [{ nome: 'Café Melitta 500g', estado: 'pouco' }, { nome: 'Ração gatos', estado: '' }];
  const precos = [{ nome: 'Café Melitta 500g', preco: 30 }];
  const t = montar({ estoque, precos });
  const r1 = await t.pedir('Acompanha o preço do café do meu estoque e me avisa quando baixar');
  assert.match(r1, /^Vou acompanhar o preço de Café Melitta 500g e te aviso quando o preço baixar\./, r1);
  assert.match(r1, /produto cadastrado no seu estoque/);
  assert.match(r1, /Hoje está em R\$ 30,00/, 'confirmação com verificação real');
  assert.doesNotMatch(r1, /meu estoque e me avisa/, 'sem eco do pedido');
  const r2 = await t.pedir('me avisa quando o café baixar de preço');
  assert.match(r2, /Já estou acompanhando/);
  assert.equal(t.prog.listar().length, 1, 'mesmo assunto, sem duplicata');

  await t.prog.tique(); assert.equal(t.avisos.length, 0, 'sem mudança, sem mensagem');
  precos[0].preco = 29.5;
  t.estado.proatividade.assuntos[0].proximaEm = 0; await t.prog.tique();
  assert.equal(t.avisos.length, 1); assert.match(t.avisos[0], /baixou para R\$ 29,50 \(era R\$ 30,00\)/);
  t.estado.proatividade.assuntos[0].proximaEm = 0; await t.prog.tique();
  assert.equal(t.avisos.length, 1, 'mesma queda não é avisada de novo');

  const r3 = await t.pedir('Altera o acompanhamento do café para me avisar somente quando baixar 10%');
  assert.match(r3, /ajustei: te aviso só quando baixar 10% ou mais/);
  precos[0].preco = 28.5; t.estado.proatividade.assuntos[0].proximaEm = 0; await t.prog.tique();
  assert.equal(t.avisos.length, 1, '5% não basta depois da alteração');
  precos[0].preco = 26.9; t.estado.proatividade.assuntos[0].proximaEm = 0; await t.prog.tique();
  assert.equal(t.avisos.length, 2); assert.match(t.avisos[1], /baixou 10%/);

  const l = await t.pedir('O que você está acompanhando para mim?');
  assert.match(l, /Café Melitta 500g.*ativo; última verificação/);
  assert.match(await t.pedir('Para de acompanhar o café'), /Parei de acompanhar o preço de Café Melitta/);
  assert.equal(t.prog.listar().length, 0);
});

test('R20 acompanhamentos: e-mails por id real do Gmail; Gmail fora = estado real, retomada sozinha', async () => {
  const caixa = { lista: [{ id: 'a1', assunto: 'Sua fatura fechou', enviado: false }] };
  const t = montar({ estoque: [], precos: [], emails: caixa });
  const r = await t.pedir('Acompanha os e-mails do Nubank');
  assert.match(r, /^Vou acompanhar os e-mails do Nubank e te aviso quando chegar algo novo\./);
  await t.prog.tique(); assert.equal(t.avisos.length, 0, 'a mensagem que já existia é a base, não novidade');
  caixa.lista = [{ id: 'a2', assunto: 'Sua fatura fechou', enviado: false }, ...caixa.lista]; // mesmo texto, outro id
  t.estado.proatividade.assuntos[0].proximaEm = 0; await t.prog.tique();
  assert.equal(t.avisos.length, 1, 'id novo com assunto igual É novidade (o hash de texto da R19 perdia)');
  t.estado.proatividade.assuntos[0].proximaEm = 0; await t.prog.tique();
  assert.equal(t.avisos.length, 1, 'sem repetição');

  const semGmail = montar({ estoque: [], precos: [] });
  const r2 = await semGmail.pedir('Me avisa quando chegar alguma resposta do Banco do Brasil');
  assert.match(r2, /não ativei.*Gmail não conectado/, 'nunca confirma algo que não roda (R31: diz que não está ativo)');
  assert.equal(semGmail.prog.listar()[0].estado, 'sem_fonte');
});

test('R20 acompanhamentos: migração funde duplicados antigos e pedido sem fonte não é prometido', async () => {
  const estado = { proatividade: { assuntos: [
    { id: 'x1', assunto: 'preço do café', objetivo: 'café — quando baixar', estado: 'ativo', criado: 1 },
    { id: 'x2', assunto: 'Acompanha o preço do café do meu estoque e me avisa quando baixar', objetivo: '', estado: 'ativo', criado: 2 },
  ] } };
  const { criarProatividade } = require('./proatividade');
  const p = criarProatividade({ estado, salvarEstado() {}, avisar: async () => 'avisos', perguntar: async () => true });
  const AP = require('./acompanhamento-pedido');
  assert.equal(p.migrar((txt) => AP.interpretar(txt, { estoque: [{ nome: 'Café Melitta 500g' }] })), 1);
  assert.equal(p.listar().length, 1); assert.equal(p.listar()[0].id, 'x1', 'fica o mais antigo');
  assert.match(p.listar()[0].assunto, /Café Melitta/, 'nome curto, não a frase inteira');

  const t = montar({ estoque: [], precos: [] });
  const r = await t.pedir('acompanha a previsão do tempo');
  assert.doesNotMatch(r || '', /Vou acompanhar/, 'sem verificador real, não promete');
});
