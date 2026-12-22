'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { carregarApp, texto, doTipo } = require('./painel-dom-fixture');

// f11-4 (Decisão-do-dono: "Siga o protótipo sempre", 21/12/2026): a linha "N de M fontes com pendência · checagem parcial" saiu de Hoje.
// Hoje mostra só um selo curto ao lado do título, que leva a Robô › Estado; o detalhe da checagem fica no Robô.
test('Hoje mostra um selo curto quando há leitura atrasada e leva ao Robô', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T12:00:00-03:00') });
  const app = carregarApp('#hoje');
  const tela = dados => app.ctx.abaHoje({ hoje: [], ...dados }, '', '');
  assert.doesNotMatch(texto(tela({})), /desatualizado/);
  const vigiaFontes = [{ estado: 'atrasada' }, { estado: 'sem_leitura' }, { estado: 'atualizada' }];
  const parcial = tela({ vigiaFontes, coerencia: { dia: '2026-12-20', ok: true, naoConferidos: ['extrato'] } });
  assert.match(texto(parcial), /2 dados desatualizados/);
  assert.doesNotMatch(texto(parcial), /checagem parcial|fontes com pendência/i);
  assert.ok(doTipo(parcial, 'a').some(n => n.attrs.href === '#robo/estado'));
});

// f11-4 (mesma decisão): "Disponível agora"/"Contas em aberto" viraram os 3 números de dados.totais; saldo zero continua diferente de sem dado.
test('Hoje separa números sem dado de zero', () => {
  const app = carregarApp('#hoje');
  const valores = doTipo(app.ctx.indicadoresHoje({ totais: { podeGastar: { valor: 0, saldo: 0 } } }), 'strong');
  assert.match(valores[0].textContent, /0,00/);
  assert.doesNotMatch(valores[0].textContent, /Não disponível/);
  assert.match(valores[1].textContent, /0,00/); // Saldo atual lido como zero (pedido do dono, 22/12)
  assert.match(valores[2].textContent, /Não disponível/);
  assert.match(valores[3].textContent, /Não disponível/);
});
