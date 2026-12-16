'use strict';
// T-0247/R17 — correções finais: memória (fuso SP, esquecer definitivo, chaves atualizadas),
// notificações (dedupe pós-entrega, retry, fila com registro) e verificadores reais de assunto.
const test = require('node:test');
const assert = require('node:assert/strict');
const { criarConversaAvisos } = require('./conversa-avisos');
const { criarProatividade } = require('./proatividade');

const DIA = 86400000;
const fakeArmz = () => { let s = null; return { gravar: (d) => { s = JSON.parse(JSON.stringify(d)); }, ler: () => (s ? JSON.parse(JSON.stringify(s)) : null), limpar: () => { s = null; } }; };

test('memória: calendário de São Paulo — 23h de véspera é "ontem", não "hoje"', () => {
  const arq = fakeArmz();
  const turno = Date.UTC(2026, 11, 16, 2, 0); // 23:00 de 15/12 em SP
  const a = criarConversaAvisos({ armazenamento: arq, agora: () => turno });
  a.para('canal').registrar('dono', 'combinamos da ceia de ontem');
  const agoraMs = Date.UTC(2026, 11, 16, 12, 0); // 09:00 de 16/12 em SP
  const depois = criarConversaAvisos({ armazenamento: arq, agora: () => agoraMs }).para('canal');
  assert.match(depois.resumo(), /ceia/, 'o turno sobrevive ao reinício');
  assert.equal(depois.sobre('ceia de hoje').length, 0, 'em UTC seria "hoje"; no calendário de SP é de 15/12');
  assert.ok(depois.sobre('ceia de ontem').length >= 1, 'no calendário de SP é ontem');
});

test('memória: esquecer é definitivo — não volta nem pelo histórico em disco', () => {
  const arq = fakeArmz();
  const historico = () => [{ em: Date.now(), quem: 'dono', texto: 'o apelido era Xablau e a cor favorita era verde' }];
  const a = criarConversaAvisos({ armazenamento: arq, historico });
  const c = a.para('canal');
  c.registrar('dono', 'o apelido era Xablau');
  assert.ok(c.sobre('Xablau').length >= 1);
  c.esquecer('Xablau');
  assert.equal(c.sobre('Xablau').length, 0, 'nem o rolante');
  const depois = criarConversaAvisos({ armazenamento: arq, historico }).para('canal');
  assert.equal(depois.sobre('Xablau').length, 0, 'nem o histórico original (filtro persistido)');
});

test('memória: corrigir atualiza texto, índices e o que vem do histórico', () => {
  const arq = fakeArmz();
  const historico = () => [{ em: Date.now(), quem: 'dono', texto: 'reunião com Xablau na segunda' }];
  const a = criarConversaAvisos({ armazenamento: arq, historico, resumoApos: 10 });
  const c = a.para('canal');
  for (let i = 0; i < 30; i++) c.registrar('dono', 'anotação sobre Xablau numero ' + i); // gera longo prazo
  c.corrigir('Xablau', 'Carlos');
  const r = c.sobre('Carlos');
  assert.ok(r.length >= 1, 'acha pelo nome novo');
  assert.ok(r.every((x) => !/Xablau/.test(x.texto)), 'o nome velho não aparece mais');
  const doDisco = c.sobre('reunião');
  assert.ok(doDisco.every((x) => !/Xablau/.test(x.texto)), 'histórico em disco também vem corrigido');
});

test('notificações: entrega falha não conta como enviada e a notificação é reentregue', async () => {
  let falhar = true, enviados = 0, registrou = 0;
  const p = criarProatividade({
    estado: {}, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, log: () => { registrou++; },
    avisar: async () => { if (falhar) throw new Error('fora do ar'); enviados++; return 'avisos'; },
    perguntar: async () => true, agora: () => Date.now(),
  });
  assert.equal(await p.alertar({ categoria: 'c', texto: 'novidade', importancia: 'relevante' }), 'adiado', 'falha volta para a fila');
  assert.equal(enviados, 0);
  assert.equal(await p.alertar({ categoria: 'c', texto: 'novidade', importancia: 'relevante' }), 'adiado', 'sem duplicar');
  falhar = false;
  await p.tique();
  assert.equal(enviados, 1, 'reentrega quando volta');
  assert.equal(await p.alertar({ categoria: 'c', texto: 'novidade', importancia: 'relevante' }), 'duplicado', 'dedupe só depois da entrega');
});

test('notificações: fila cheia registra e urgente nunca é perdido', async () => {
  const logs = [];
  const p = criarProatividade({ estado: {}, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, log: (t) => logs.push(t), avisar: async () => 'avisos', perguntar: async () => true, agora: () => Date.now() });
  for (let i = 0; i < 60; i++) await p.alertar({ categoria: 'r', texto: 'relevante ' + i, importancia: 'relevante' });
  assert.equal(await p.alertar({ categoria: 'u', texto: 'URGENTE caiu', importancia: 'urgente' }), 'enviado', 'urgente passa sempre');
  assert.ok(logs.length > 0, 'fila cheia registra, não descarta em silêncio');
});

test('acompanhamentos: verificador real — muda, informa e encerra ao atingir o objetivo', async () => {
  let enviados = 0;
  const p = criarProatividade({ estado: {}, salvarEstado() {}, cfg: { janelaProativa: '0-24' }, avisar: async (t) => { enviados++; return 'avisos'; }, perguntar: async () => true, agora: () => Date.now() });
  let preco = 100;
  p.registrarVerificador({ nome: 'precos', palavras: ['preco', 'cafeteira'], verificar: async (a) => {
    const antes = a.dados && a.dados.preco;
    a.dados = { preco };
    if (preco <= 80) return { atingido: true, resumo: `chegou em ${preco}` };
    if (antes != null && preco < antes) return { mudou: true, resumo: `caiu para ${preco}` };
    return { mudou: false };
  } });
  assert.ok(p.verificadorPara('acompanha o preço da cafeteira'));
  p.assunto({ id: 'p1', assunto: 'preço da cafeteira', objetivo: 'comprar por 80', prazo: Date.now() + DIA, soNovidade: true });
  await p.tique();
  assert.equal(enviados, 0, 'sem novidade: não incomoda');
  preco = 90;
  await p.tique();
  assert.equal(enviados, 1, 'novidade relevante é informada');
  preco = 75;
  await p.tique();
  assert.equal(enviados, 2, 'objetivo atingido: avisa e encerra');
  assert.equal(p.listar().some((x) => x.id === 'p1'), false, 'encerrado sai da lista ativa');
  await p.tique();
  assert.equal(enviados, 2, 'encerrado não volta a avisar');
});
