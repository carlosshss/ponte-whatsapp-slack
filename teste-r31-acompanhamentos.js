'use strict';
// R31 — acompanhamentos: duas formas do mesmo pedido = um só; conector de e-mail fora não vira
// "estou acompanhando"; mesmo evento de entrega depois de reiniciar não avisa duas vezes; "para de
// acompanhar ele" cancela o que acabou de ser criado. Sem envio real: o "avisar" é um outbox simulado.
const test = require('node:test');
const assert = require('node:assert/strict');

function montar({ estoque = [], precos = [], emails = null, estado = {}, compras = null }) {
  const { criarProatividade } = require('./proatividade');
  const { registrarVerificadores } = require('./acompanhamento-verificadores');
  const outbox = [];
  const prog = criarProatividade({ estado, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, avisar: async (t) => { outbox.push(String(t)); return 'avisos'; }, perguntar: async () => true });
  const google = emails ? { configurado: () => emails.ligado !== false, emails: async () => { if (emails.erro) throw new Error(emails.erro); return emails.lista; } } : null;
  registrarVerificadores({ proatividade: prog, estado, google: () => google, precosEstoque: () => ({ painel: () => precos.map((p) => ({ ...p })) }), extras: () => ({ listaEstoque: () => estoque }), contas: () => null, compras: () => compras });
  const { criarAgente } = require('./agente');
  const agente = criarAgente({
    cfg: { claudeCaminho: process.execPath, contatos: [], agenteEsperaSegundos: 1 }, estado, salvarEstado() {}, log() {}, avisarSlack: async () => {},
    canalDoDono: { enviar: async () => true, enquete: async () => true }, perguntar: async () => false, opcaoChat: () => false,
    contatoPorNumero: () => null, contatoPorApelido: () => null, enviar: async () => true,
    proatividade: () => prog, listaEstoque: () => estoque,
  });
  const ditas = [];
  const pedir = async (t) => { await agente.pedidoLivre(t, async (x) => { ditas.push(String(x)); return true; }); return ditas.at(-1); };
  return { prog, outbox, pedir, estado };
}

test('R31: "Acompanha os e-mails do Nubank…" e "me avisa quando chegar e-mail do Nubank" são o MESMO acompanhamento', async () => {
  const emails = { lista: [{ id: 'a1', de: 'Nubank <x@nubank.com.br>', assunto: 'Fatura fechou', enviado: false }] };
  const t = montar({ emails });
  const r1 = await t.pedir('Acompanha os e-mails do Nubank e me avisa quando houver novidades.');
  assert.match(r1, /^Vou acompanhar os e-mails do Nubank/);
  const r2 = await t.pedir('me avisa quando chegar email do nubank');
  assert.match(r2, /Já estou acompanhando os e-mails do Nubank/);
  assert.equal(t.prog.listar().length, 1);
  assert.equal(t.prog.listar()[0].estado, 'ativo');
  // cursor: o e-mail que já existia é base, não novidade; só o novo avisa, e uma vez
  await t.prog.tique(); assert.equal(t.outbox.length, 0);
  emails.lista = [{ id: 'a2', de: 'Nubank <x@nubank.com.br>', assunto: 'Seu Pix chegou', enviado: false }, ...emails.lista];
  t.estado.proatividade.assuntos[0].proximaEm = 0; await t.prog.tique();
  assert.equal(t.outbox.length, 1);
  assert.match(t.outbox[0], /Seu Pix chegou/);
  // "para de acompanhar ele" logo depois: cancela o citado por último
  assert.match(await t.pedir('para de acompanhar ele'), /Parei de acompanhar os e-mails do Nubank/);
  assert.equal(t.prog.listar().length, 0);
});

test('R31: Gmail fora não vira confirmação; ativa sozinho e avisa quando conseguir ler', async () => {
  const emails = { erro: 'HTTP 503', lista: [] };
  const t = montar({ emails });
  const r = await t.pedir('Acompanha os e-mails do Nubank e me avisa quando houver novidades.');
  assert.match(r, /não está ativo/);
  assert.doesNotMatch(r, /^Vou acompanhar/);
  assert.equal(t.prog.listar()[0].estado, 'pendente');
  assert.match(await t.pedir('o que você está acompanhando?'), /ainda não ativo: a primeira leitura falhou/);
  // conector desligado de vez = sem fonte
  const t2 = montar({ emails: { ligado: false, lista: [] } });
  assert.match(await t2.pedir('me avisa quando chegar email do itau'), /não ativei/);
  assert.equal(t2.prog.listar()[0].estado, 'sem_fonte');
  // o Gmail volta: o motor ativa e avisa UMA vez
  delete emails.erro; emails.lista = [{ id: 'b1', de: 'Nubank', assunto: 'x', enviado: false }];
  t.estado.proatividade.assuntos[0].proximaEm = 0; await t.prog.tique();
  assert.equal(t.prog.listar()[0].estado, 'ativo');
  assert.equal(t.outbox.filter((x) => /está ativo/.test(x)).length, 1);
  t.estado.proatividade.assuntos[0].proximaEm = 0; await t.prog.tique();
  assert.equal(t.outbox.filter((x) => /está ativo/.test(x)).length, 1, 'não repete o aviso de ativação');
});

test('R31: mesmo evento de entrega depois de reiniciar não gera aviso duplicado', async () => {
  const estado = {};
  let entregas = [{ loja: 'shopee', pedido: 'P1', envio: 'shipped', situacaoLoja: 'paid' }];
  const compras = { resumoPosCompra: () => ({ entregas }) };
  const a = montar({ estado, compras });
  const r = await a.pedir('acompanha minha encomenda da shopee');
  assert.match(r, /encomenda da Shopee/);
  entregas = [{ ...entregas[0], envio: 'delivered' }];
  a.estado.proatividade.assuntos[0].proximaEm = 0; await a.prog.tique();
  const n = a.outbox.length;
  assert.ok(n >= 1, 'a entrega foi avisada');
  // reinício: novo motor sobre o MESMO estado persistido
  const b = montar({ estado, compras });
  b.estado.proatividade.assuntos[0].proximaEm = 0; await b.prog.tique();
  assert.equal(b.outbox.length, 0, 'o mesmo evento não é avisado de novo depois do reinício');
});

test('R31: "Acompanha o preço do café do meu estoque" → "Para de acompanhar ele"', async () => {
  const t = montar({ estoque: [{ nome: 'Café Melitta 500g', estado: 'pouco' }], precos: [{ nome: 'Café Melitta 500g', preco: 30 }] });
  assert.match(await t.pedir('Acompanha o preço do café do meu estoque.'), /Café Melitta 500g/);
  assert.equal(t.prog.listar().length, 1);
  assert.match(await t.pedir('Para de acompanhar ele.'), /Parei de acompanhar o preço de Café Melitta 500g/);
  assert.equal(t.prog.listar().length, 0);
});

test('R31: falha durante reenvio mantém a fila persistida até confirmação', async () => {
  const estado = {};
  let ok = false;
  const criar = () => require('./proatividade').criarProatividade({ estado, cfg: { janelaProativa: '0-24' },
    avisar: async () => { if (ok) assert.ok(estado.proatividade.adiados.length); return ok; } });
  const a = criar();
  for (const fim of ['a', 'b']) await a.alertar({ categoria: 'teste', texto: 'x'.repeat(130) + fim, comDescarte: false });
  await a.tique();
  assert.equal(estado.proatividade.adiados.length, 2);
  ok = true;
  await criar().tique();
  assert.equal(estado.proatividade.adiados.length, 0);
});
