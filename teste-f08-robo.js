'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregarApp, texto, doTipo } = require('./painel-dom-fixture');
for (const [parte, esperado] of [
  ['diagnostico', /WhatsApp.*Banco teste.*Extrato teste/s],
  ['auditoria', /Registro do painel.*Autorizações/s],
  ['memoria', /Assistente.*Memória.*Senha.*Sair do painel/is],
]) test('Robô abre o bloco ' + parte, () => {
  const app = carregarApp('#robo/' + parte);
  const tela = app.ctx.abaRobo({ opcoes: [], avisos: [], auditoria: [], vigiaFontes: [
    { chave: 'banco-saldo', nome: 'Banco teste', estado: 'atrasada' },
    { chave: 'apps', nome: 'Extrato teste', estado: 'sem_leitura' }] }, ...app.destinoAtual().slice(1));
  assert.match(texto(tela), /Conexão.*Histórico.*Configurações/s);
  assert.match(texto(tela), esperado);
  assert.deepEqual(doTipo(tela, 'details').filter(n => n.open).map(n => n.dataset.dobra), ['robo-' + parte]);
});

test('Robô mantém o teste de integração junto ao nome e ao estado', () => {
  const app = carregarApp('#robo/integracoes');
  const tela = app.ctx.abaIntegracoes({ integracoes: [{ nome: 'Serviço exemplo', estado: 'Conectado', testavel: true }] });
  const linha = doTipo(tela, 'article')[0].children[0];
  assert.match(linha.textContent, /Serviço exemplo.*Conectado.*Testar/s);
  assert.equal(doTipo(linha, 'button').length, 1);
});
