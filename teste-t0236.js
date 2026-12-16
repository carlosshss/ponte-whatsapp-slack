'use strict';
// T-0232/R5 — Respostas padronizadas + catálogo único: guia nos prompts, registro único de ações
// sensíveis e consistência entre o catálogo da IA e o que o balcão responde.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { TEXTO, permitido, ACAES_SENSIVEIS, GUIA_RESPOSTA } = require('./catalogo-comandos');

test('catálogo único: registro de ações sensíveis é um só e o agente o consome', () => {
  assert.deepEqual([...ACAES_SENSIVEIS].sort(), ['apagar', 'apagar_perfil', 'entregar', 'parar']);
  const ag = fs.readFileSync(path.join(__dirname, 'agente.js'), 'utf8');
  assert.ok(ag.includes("acoesComConfirmacao = new Set(require('./catalogo-comandos').ACAES_SENSIVEIS)"), 'agente consome o registro único');
  assert.ok(!ag.includes("new Set(['apagar'"), 'a lista duplicada foi embora');
});

test('guia de resposta está nos dois prompts da IA e se adapta à complexidade', () => {
  assert.ok(GUIA_RESPOSTA.includes('complexidade'), 'tamanho acompanha o pedido');
  assert.ok(GUIA_RESPOSTA.includes('JSON'), 'contexto de saída estruturada');
  assert.ok(GUIA_RESPOSTA.includes('TERCEIROS'), 'contexto de mensagem para terceiros');
  assert.ok(!GUIA_RESPOSTA.includes('600'), 'sem limite rígido de caracteres');
  assert.ok(!GUIA_RESPOSTA.includes('emoji de status'), 'sem emoji obrigatório');
  const ag = require('./agente');
  assert.ok(ag.INSTRUCOES_PEDIDO.includes('GUIA DE RESPOSTA'), 'pedido tem o guia');
  assert.ok(ag.INSTRUCOES_CONVERSA.includes('GUIA DE RESPOSTA'), 'conversa tem o guia');
});

test('consistência: os comandos anunciados no catálogo da IA existem de verdade', () => {
  const exemplos = ['balanco', 'saldo', 'extrato', 'agenda', 'resumo do dia', 'agua', 'calorias',
    'lista de compras', 'lista add arroz; feijao', 'lista de compras local', 'estoque', 'avisos lista',
    'status', 'ajuda', 'memoria', 'memorizar pagar a luz dia 10', 'contatos', 'lojas', 'pesquisas',
    'emails', 'produtos', 'carrinho', 'uso', 'relatorio', 'tomei', 'remedio', 'pedidos whatsapp'];
  for (const c of exemplos) assert.ok(permitido(c), 'catálogo anuncia mas não aceita: ' + c);
  for (const c of ['apaga 3', 'apagar gasto 2', 'cobra acme', 'avisos desligar']) assert.equal(permitido(c), 'confirmar', c);
  assert.ok(TEXTO.includes('DINHEIRO:'), 'domínio dinheiro');
  assert.ok(TEXTO.includes('MELHORIAS:'), 'domínio melhorias');
});

test('balcão: "não entendi" sempre oferece o próximo passo (nunca recusa seca)', async () => {
  const { executar } = require('./roteador-avisos');
  const responder = Object.assign((t) => Promise.resolve(true), { autorizado: () => true, origemPesquisa: 'teste', arquivo: null });
  const deps = {
    responderDireto: responder, gravavel: true, temAgente: true, temMenu: false, temEmail: false,
    claudePrimeiro: false, operacoesAtivas: false, log: () => {}, acompanhar: (r) => r,
  };
  const r = await executar({ type: 'chat', body: 'qualquer coisa que ele falar' }, deps);
  assert.ok(r.includes('ajuda'), 'oferece mandar *ajuda*');
  assert.ok(r.length <= 220, 'resposta curta');
});
